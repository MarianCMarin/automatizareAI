"""Radar Facebook: caută grupuri din România și cereri de servicii, scrie comentariul și trimite lista pe telefon.

    python radar_fb.py logare      o singură dată: se deschide Chrome, Marian intră în contul lui și închide fereastra
    python radar_fb.py ruleaza     caută grupuri + cereri, alege, scrie comentariile, trimite pe telefon
    python radar_fb.py proba       la fel, dar nu trimite nimic; rezultatul rămâne în date/proba.json
    python radar_fb.py verifica    verifică cheia și cloudul, fără Facebook

Nu comentează, nu dă like, nu trimite mesaje și nu cere intrarea în grupuri. Grupurile publice se citesc fără a fi membru;
în cele private se citește doar după ce Marian a intrat și a apăsat „Am intrat” în aplicație.
Dacă Facebook cere logare, verificare sau captcha, se oprește până a doua zi și anunță pe telefon. Nu încearcă să ocolească.
Oprire: fișierul STOP din acest dosar sau operare/STOP din proiect.
Cheia: REGIZOR_AGENT_KEY, din managerul de secrete al proiectului (operare/secrete.py). Cere: pip install playwright, și Chrome.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote, urlsplit

AICI = Path(__file__).resolve().parent
PROIECT = Path(os.environ.get("DIRIJOR_PROIECT") or AICI.parent)
DATE = Path(os.environ.get("RADAR_DATE") or AICI / "date")
PROFIL = Path(os.environ.get("RADAR_PROFIL") or AICI / "ProfilChrome")
FB = "https://www.facebook.com"


class Eroare(RuntimeError):
    pass


class Oprit(Eroare):
    """Facebook a cerut ceva ce poate face doar Marian."""


def config() -> dict:
    return json.loads((AICI / "config.json").read_text(encoding="utf-8"))


def citeste(nume: str, gol):
    p = DATE / nume
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else gol


def scrie(nume: str, d) -> None:
    DATE.mkdir(parents=True, exist_ok=True)
    t = DATE / (nume + ".tmp")
    t.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    t.replace(DATE / nume)


# ---------------------------------------------------------------- cloud ---
def cheie() -> str:
    if os.environ.get("REGIZOR_AGENT_KEY"):
        return os.environ["REGIZOR_AGENT_KEY"]
    sys.path.insert(0, str(PROIECT / "operare"))
    import secrete
    return secrete.ia("REGIZOR_AGENT_KEY")


def api(cale: str, date=None) -> dict:
    req = urllib.request.Request(config()["cloud"].rstrip("/") + "/api" + cale, data=None if date is None else json.dumps(date).encode(),
                                 headers={"Authorization": "Bearer " + cheie(), "User-Agent": "radar-agent", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise Eroare(f"cloud {e.code}: {e.read().decode('utf-8', 'replace')[:200]}") from None
    except urllib.error.URLError as e:
        raise Eroare(f"cloudul nu răspunde: {e.reason}") from None


# ---------------------------------------- citirea datelor din pagină ---
def noduri(x):
    """Toate dicționarele dintr-un JSON, în ordinea din pagină."""
    stiva = [x]
    while stiva:
        n = stiva.pop()
        if isinstance(n, dict):
            yield n
            stiva.extend(reversed(list(n.values())))
        elif isinstance(n, list):
            stiva.extend(reversed(n))


def jsonuri(text: str) -> list:
    """Răspunsurile Facebook au mai multe JSON-uri, câte unul pe rând."""
    out = []
    for rand in text.removeprefix("for (;;);").splitlines():
        rand = rand.strip()
        if rand.startswith(("{", "[")):
            try:
                out.append(json.loads(rand))
            except ValueError:
                pass
    return out


def link_grup(u) -> str | None:
    m = re.match(r"https://(?:www|m|web)\.facebook\.com/groups/([\w.\-]+)", str(u or ""))
    return f"{FB}/groups/{m[1]}/" if m and m[1] not in ("feed", "discover", "joins", "create", "search") else None


def text_din(v) -> str:
    return str(v.get("text") or "") if isinstance(v, dict) else ""


def grupuri_din(date: list) -> list[dict]:
    gasite: dict[str, dict] = {}
    for radacina in date:
        for n in noduri(radacina):
            # rezultatul căutării: {"profile": {Group}, "primary_snippet_text_with_entities": {"text": "Public · 12 K membri"}}
            g = n.get("profile") if isinstance(n.get("profile"), dict) else n
            if g.get("__typename") != "Group" or not g.get("name"):
                continue
            url = link_grup(g.get("url") or g.get("profile_url")) or (f"{FB}/groups/{g['id']}/" if str(g.get("id", "")).isdigit() else None)
            if not url:
                continue
            detalii = " ".join(t for k, v in n.items() if "snippet" in k and (t := text_din(v))) if g is not n else ""
            vechi = gasite.setdefault(url, {"url": url, "nume": g["name"], "detalii": ""})
            vechi["detalii"] = vechi["detalii"] or detalii
    for g in gasite.values():
        g["public"] = bool(re.search(r"\bpublic\b", g["detalii"], re.I))
    return list(gasite.values())


def postari_din(date: list) -> list[dict]:
    gasite: dict[str, dict] = {}
    for radacina in date:
        for n in noduri(radacina):
            pid = n.get("post_id")
            if not pid or not (n.get("__typename") == "Story" or "comet_sections" in n):
                continue
            p = {"id": str(pid), "text": "", "autor": "", "grup": "", "url": "", "data": None}
            grup_url = ""
            for m in noduri(n):
                if m is not n and m.get("post_id") not in (None, pid):
                    continue
                p["text"] = p["text"] or text_din(m.get("message"))
                if not p["data"] and isinstance(m.get("creation_time"), int):
                    p["data"] = datetime.fromtimestamp(m["creation_time"], timezone.utc).isoformat()
                for a in m.get("actors") or []:
                    if isinstance(a, dict) and a.get("name"):
                        p["autor"] = p["autor"] or a["name"]
                if m.get("__typename") == "Group":
                    p["grup"] = p["grup"] or str(m.get("name") or "")
                    grup_url = grup_url or link_grup(m.get("url")) or ""
                for k in ("wwwURL", "permalink_url", "url"):
                    u = str(m.get(k) or "")
                    if not p["url"] and u.startswith("https://www.facebook.com/") and pid in u and re.search(r"/posts/|/permalink/|permalink\.php|story_fbid", u):
                        p["url"] = u
            if not p["url"] and grup_url:
                p["url"] = f"{grup_url}posts/{pid}/"
            if p["text"] and p["url"]:
                vechi = gasite.get(p["id"])
                if not vechi or len(p["text"]) > len(vechi["text"]):
                    gasite[p["id"]] = p
    return list(gasite.values())


# -------------------------------------------------------------- browser ---
class Facebook:
    def __init__(self, cfg: dict):
        self.cfg, self.pagini = cfg, 0

    def __enter__(self):
        from playwright.sync_api import sync_playwright
        if not PROFIL.exists():
            raise Oprit("Contul Facebook nu e conectat pe laptop: rulează «logare».")
        self._pw = sync_playwright().start()
        try:
            self.ctx = self._pw.chromium.launch_persistent_context(str(PROFIL), channel="chrome", headless=False, viewport={"width": 1280, "height": 900}, locale="ro-RO")
        except Exception as e:  # noqa: BLE001
            self._pw.stop()
            raise Eroare(f"Chrome nu pornește (profilul e deschis în altă fereastră?): {str(e)[:150]}") from None
        self.pag = self.ctx.pages[0] if self.ctx.pages else self.ctx.new_page()
        return self

    def __exit__(self, *_):
        try:
            self.ctx.close()
        finally:
            self._pw.stop()

    def mai_poate(self) -> bool:
        return self.pagini < self.cfg["max_pagini_pe_rulare"] and not oprit_manual()

    def deschide(self, url: str) -> list:
        """Deschide o pagină, derulează puțin și întoarce datele trimise de Facebook."""
        self.pagini += 1
        prinse: list = []

        def raspuns(r):
            if "/api/graphql" in r.url:
                try:
                    prinse.extend(jsonuri(r.text()))
                except Exception:  # noqa: BLE001  (răspuns anulat la schimbarea paginii)
                    pass

        self.pag.on("response", raspuns)
        try:
            self.pag.goto(url, wait_until="domcontentloaded", timeout=60_000)
            self.pag.wait_for_timeout(4000)
            self.verifica_cont()
            for t in self.pag.locator('script[type="application/json"]').all_text_contents():
                try:
                    prinse.append(json.loads(t))
                except ValueError:
                    pass
            for _ in range(self.cfg["derulari"]):
                self.pag.mouse.wheel(0, 2500)
                self.pag.wait_for_timeout(2500)
            self.verifica_cont()
        finally:
            self.pag.remove_listener("response", raspuns)
        time.sleep(self.cfg["pauza_secunde"])
        return prinse

    def verifica_cont(self) -> None:
        cale = urlsplit(self.pag.url).path
        if re.match(r"/(login|checkpoint|two_step|recover|captcha)", cale) or self.pag.locator('input[name="pass"]').count():
            raise Oprit("Facebook cere logare sau o verificare. Deschide Facebook pe laptop și rezolv-o tu.")
        if self.pag.get_by_text(re.compile("blocat temporar|temporarily blocked|folosești această funcție prea des", re.I)).count():
            raise Oprit("Facebook a limitat temporar contul. Radarul se oprește până mâine.")


# ------------------------------------------------------------------ AI ---
def intreaba(prompt: str, lista: list[dict], model: str) -> list[dict]:
    """Un apel Claude fără niciun instrument: textele din postări nu pot porni nimic."""
    exe = shutil.which("claude") or str(Path.home() / ".local/bin/claude.exe")
    r = subprocess.run([exe, "-p", "--model", model, "--tools", "", "--strict-mcp-config", "--output-format", "text"],
                       input=(AICI / prompt).read_text(encoding="utf-8") + "\n\n" + json.dumps(lista, ensure_ascii=False),
                       capture_output=True, text=True, encoding="utf-8", timeout=600, cwd=DATE)
    if r.returncode:
        raise Eroare("Claude nu a răspuns: " + (r.stderr or r.stdout)[:200])
    a, b = r.stdout.find("["), r.stdout.rfind("]")
    try:
        rez = json.loads(r.stdout[a:b + 1])
    except ValueError:
        raise Eroare("Claude a răspuns într-un format greșit") from None
    return [x for x in rez if isinstance(x, dict) and isinstance(x.get("n"), int) and 0 <= x["n"] < len(lista)]


def comentariu_bun(t: str) -> bool:
    return 30 <= len(t) <= 900 and not re.search(r"https?://|www\.|#\w|\d+\s*(?:lei|ron|euro|€)", t, re.I)


def alege_postari(brute: list[dict], model: str, intreb=intreaba) -> list[dict]:
    out = []
    for i in range(0, len(brute), 20):
        lot = brute[i:i + 20]
        for r in intreb("prompt.md", [{"n": n, "grup": p["grup"], "text": p["text"][:1200]} for n, p in enumerate(lot)], model):
            c = re.sub(r"\s*[—–]\s*", " - ", str(r.get("comentariu") or "")).strip()
            if r.get("tip") in ("client", "discutie") and comentariu_bun(c):
                p = lot[r["n"]]
                out.append({"url": p["url"], "tip": r["tip"], "autor": p["autor"], "grup": p["grup"], "text": p["text"][:600], "data": p["data"],
                            "vrea": str(r.get("vrea") or ""), "scor": r.get("scor"), "comentariu": c})
    return out


def alege_grupuri(brute: list[dict], model: str, intreb=intreaba) -> list[dict]:
    out = []
    for i in range(0, len(brute), 60):
        lot = brute[i:i + 60]
        for r in intreb("prompt_grupuri.md", [{"n": n, "nume": g["nume"], "detalii": g["detalii"]} for n, g in enumerate(lot)], model):
            if r.get("bun") is True:
                out.append({**lot[r["n"]], "motiv": str(r.get("motiv") or ""), "scor": r.get("scor")})
    return out


# ------------------------------------------------------------- rularea ---
def oprit_manual() -> bool:
    return (AICI / "STOP").exists() or (PROIECT / "operare" / "STOP").exists()


def roteste(st: dict, cheia: str, lista: list, cate: int) -> list:
    """Ia următoarele `cate` din listă și ține minte unde a rămas, ca toate să-și vină rândul."""
    if not lista:
        return []
    i = st.get(cheia, 0) % len(lista)
    cate = min(cate, len(lista))
    st[cheia] = (i + cate) % len(lista)
    return (lista + lista)[i:i + cate]


def recente(postari: list[dict], vazute: set, zile: int, acum=None) -> list[dict]:
    prag = (acum or datetime.now(timezone.utc)) - timedelta(days=zile)
    out, aici = [], set()
    for p in postari:
        if p["id"] in vazute or p["id"] in aici or len(p["text"]) < 15 or not p["data"] or datetime.fromisoformat(p["data"]) < prag:
            continue
        aici.add(p["id"])
        out.append(p)
    return out


def ruleaza(proba: bool = False) -> str:
    cfg, st = config(), citeste("stare.json", {})
    azi = datetime.now().strftime("%Y-%m-%d")
    if oprit_manual():
        raise Eroare("STOP este pus")
    if st.get("oprit_azi") == azi and not proba:
        return "Facebook a cerut o pauză azi; radarul reia mâine."
    DATE.mkdir(parents=True, exist_ok=True)
    stiute = {g["url"]: g for g in api("/lista")["grupuri"]}
    grupuri_brute, postari, oprire = [], [], None
    # o treime din pagini pentru grupuri noi, restul pentru cereri
    max_p = cfg["max_pagini_pe_rulare"]
    try:
        with Facebook(cfg) as fb:
            for q in roteste(st, "i_grupuri", cfg["cauta_grupuri"], max_p // 3):
                if fb.mai_poate():
                    grupuri_brute += grupuri_din(fb.deschide(f"{FB}/search/groups/?q={quote(q)}"))
            for q in roteste(st, "i_cereri", cfg["cauta_cereri"], max_p // 3):
                if fb.mai_poate():
                    postari += postari_din(fb.deschide(f"{FB}/search/posts/?q={quote(q)}"))
            # cele publice se citesc direct; cele private doar dacă Marian a intrat
            de_citit = [g for g in stiute.values() if g["stare"] != "ignorat" and (g["public"] or g["stare"] == "intrat")]
            de_citit.sort(key=lambda g: (g["stare"] != "intrat", -g["scor"], g["url"]))
            termeni = roteste(st, "i_termeni", cfg["cauta_in_grup"], 1)
            for g in roteste(st, "i_citite", de_citit, cfg["grupuri_citite_pe_rulare"]):
                if fb.mai_poate():
                    gasite = postari_din(fb.deschide(f"{g['url']}search/?q={quote(termeni[0])}"))
                    postari += [{**p, "grup": p["grup"] or g["nume"]} for p in gasite]
    except Oprit as e:
        oprire = e
    vazute = list(st.get("vazute", []))
    noi = recente(postari, set(vazute), cfg["zile_maxim"])
    grupuri_noi = list({g["url"]: g for g in grupuri_brute if g["url"] not in stiute and g["url"] not in st.get("grupuri_respinse", [])}.values())
    alese = alege_postari(noi, cfg["model"]) if noi else []
    grupuri = alege_grupuri(grupuri_noi, cfg["model"]) if grupuri_noi else []
    clienti = sum(p["tip"] == "client" for p in alese)
    mesaj = f"{clienti} cereri, {len(alese) - clienti} discuții, {len(grupuri)} grupuri noi (citite {len(postari)} postări)"
    if not oprire and not postari and not grupuri_brute:
        mesaj = "N-am putut citi nimic de pe Facebook: poate s-a schimbat pagina. Trebuie verificat pe laptop."
    if proba:
        scrie("proba.json", {"postari": alese, "grupuri": grupuri, "mesaj": mesaj, "oprire": str(oprire or "")})
        return f"PROBĂ, nimic trimis: {mesaj}. {oprire or ''}".strip()
    for i in range(0, len(grupuri), 300):
        api("/grupuri", {"grupuri": grupuri[i:i + 300]})
    for i in range(0, len(alese), 100):
        api("/postari", {"postari": alese[i:i + 100]})
    bune = {g["url"] for g in grupuri}
    st["vazute"] = (vazute + [p["id"] for p in noi])[-20000:]
    st["grupuri_respinse"] = (st.get("grupuri_respinse", []) + [g["url"] for g in grupuri_noi if g["url"] not in bune])[-5000:]
    if oprire:
        st["oprit_azi"] = azi
        mesaj = f"{oprire} Până acum: {mesaj}"
    scrie("stare.json", st)
    api("/raport", {"ok": not oprire and bool(postari or grupuri_brute), "mesaj": mesaj})
    return mesaj


def logare() -> None:
    from playwright.sync_api import sync_playwright
    PROFIL.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(str(PROFIL), channel="chrome", headless=False, no_viewport=True)
        pag = ctx.pages[0] if ctx.pages else ctx.new_page()
        pag.goto(FB)
        print("Intră în contul tău personal de Facebook, apoi închide fereastra.")
        try:
            ctx.wait_for_event("close", timeout=0)
        except Exception:  # noqa: BLE001
            pass


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    c = sys.argv[1] if len(sys.argv) == 2 else ""
    try:
        if c == "logare":
            logare()
        elif c == "verifica":
            print("Cloudul merge, rol:", api("/lista")["rol"])
        elif c in ("ruleaza", "proba"):
            print(datetime.now().strftime("%Y-%m-%d %H:%M"), ruleaza(c == "proba"))
        else:
            print(__doc__)
            return 2
    except Exception as e:  # noqa: BLE001
        print("EROARE:", e, file=sys.stderr)
        if c == "ruleaza" and not isinstance(e, Oprit):
            try:
                api("/raport", {"ok": False, "mesaj": f"Radarul s-a oprit: {str(e)[:200]}"})
            except Exception:  # noqa: BLE001
                pass
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
