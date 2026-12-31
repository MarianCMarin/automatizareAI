"""Legătura dintre cloudul Regizor și programatorul Dirijor (social_scheduler). Rulează pe laptop, din Visual Code.

    python regizor_cloud.py asteapta                 ce videouri a aprobat Marian (cod 10 = are de lucru, 0 = nimic)
    python regizor_cloud.py ia                       preia tot ce e aprobat: descarcă, pregătește MP4, scrie fișa
    python regizor_cloud.py programeaza ID           pune videoul în coadă, cu textele din dosarul lui
    python regizor_cloud.py programeaza ID --proba   arată ce ar face, fără să scrie nimic
    python regizor_cloud.py sincronizeaza            aduce din coadă ce s-a publicat sau a dat eroare
    python regizor_cloud.py arhiveaza                mută în Google Drive ce s-a publicat (după confirmare, cloudul le șterge)
    python regizor_cloud.py conecteaza-drive         o singură dată: Marian alege contul Google Dirijor în browser
    python regizor_cloud.py elibereaza ID            dă înapoi un video preluat

Reguli: doar videourile aprobate de pe telefon pot fi preluate (cloudul refuză altceva). STOP oprește tot.
Fiecare programare trece prin registrul de aprobări și prin verificarea de text a brandului.
Cheile vin din managerul de secrete (operare/secrete.py): REGIZOR_AGENT_KEY, SOCIAL_SHEET_ID,
google_token_sheets, REGIZOR_DRIVE_CONT (adresa contului Google Dirijor), google_token_drive_regizor.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

AICI = Path(__file__).resolve().parent
PROIECT = Path(os.environ.get("DIRIJOR_PROIECT") or AICI.parent)  # .../automatizare-ai-linkedin
LUCRU = Path(os.environ.get("REGIZOR_LUCRU") or AICI / "videouri")
COLOANE = 8  # text, media_url, tip, status, ora, data_postare, id_extern, eroare
OCUPAT = ("pending", "posting", "posted")
MAX_MBPS = 7.5  # programatorul refuză la Facebook peste 8


class Eroare(RuntimeError):
    pass


def reguli() -> dict:
    return json.loads((AICI / "reguli.json").read_text(encoding="utf-8"))


def _operare():
    p = str(PROIECT / "operare")
    if p not in sys.path:
        sys.path.insert(0, p)
    import garda
    import secrete
    return garda, secrete


def cheie() -> str:
    return os.environ.get("REGIZOR_AGENT_KEY") or _operare()[1].ia("REGIZOR_AGENT_KEY")


# ---------------------------------------------------------------- cloud ---
def api(cale: str, metoda: str = "GET", date=None, brut: bytes | None = None) -> dict:
    corp = brut if brut is not None else (json.dumps(date).encode() if date is not None else None)
    req = urllib.request.Request(reguli()["cloud"].rstrip("/") + "/api/videos" + cale, data=corp, method=metoda, headers={
        "Authorization": "Bearer " + cheie(), "User-Agent": "regizor-agent",
        "Content-Type": "application/octet-stream" if brut is not None else "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            mesaj = json.load(e).get("error")
        except Exception:  # noqa: BLE001
            mesaj = ""
        raise Eroare(f"cloud {e.code}: {mesaj or e.reason}") from None


def stare(vid: str, noua: str, **extra) -> dict:
    return api(f"/{vid}/stare", "POST", {"stare": noua, **extra})


def aprobate() -> list[dict]:
    return sorted(api("?stare=aprobat")["videos"], key=lambda v: v.get("aprobat_la") or v["created"])


def urca_final(vid: str, fisier: Path) -> dict:
    bucata = api(f"/{vid}/upload", "POST")["part"]
    parti = []
    with open(fisier, "rb") as f:
        n = 0
        while date := f.read(bucata):
            n += 1
            parti.append(api(f"/{vid}/upload/{n}", "PUT", brut=date))
    return api(f"/{vid}/upload/gata", "POST", {"parts": parti, "size": fisier.stat().st_size})


# ---------------------------------------------------------- pregătirea MP4 ---
def pregateste(sursa: Path, final: Path) -> float:
    """MP4 curat pentru toate rețelele (H.264 + AAC, sub 7,5 Mbps, pornire rapidă). Întoarce durata."""
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(sursa), "-c:v", "libx264", "-preset", "medium", "-crf", "19",
                    "-maxrate", "6500k", "-bufsize", "6500k", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "192k",
                    "-ar", "48000", "-movflags", "+faststart", str(final)], check=True)
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration,bit_rate:stream=codec_type", "-of", "json", str(final)],
                         capture_output=True, text=True, check=True).stdout
    info = json.loads(out)
    if {s["codec_type"] for s in info["streams"]} != {"video", "audio"}:
        raise Eroare("videoul nu are și imagine, și sunet")
    if float(info["format"]["bit_rate"]) / 1e6 > MAX_MBPS:
        raise Eroare("videoul e peste limita Facebook")
    return float(info["format"]["duration"])


def descarca(url: str, fisier: Path, marime: int) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": "regizor-agent"})
    with urllib.request.urlopen(req, timeout=300) as r, open(fisier, "wb") as f:
        while b := r.read(1 << 20):
            f.write(b)
    if fisier.stat().st_size != marime:
        raise Eroare("descărcare incompletă")


def transcrie(video: Path, iesire: Path) -> str:
    """Videourile urcate direct vin fără transcriere: o face laptopul, local, cu tools/transcribe.py."""
    unealta = PROIECT.parents[1] / "tools" / "transcribe.py"
    subprocess.run([sys.executable, str(unealta), str(video), "--out", str(iesire), "--json-out", str(iesire.with_suffix(".json")),
                    "--language", "ro", "--model", "medium"], check=True, stdout=subprocess.DEVNULL)
    text = iesire.read_text(encoding="utf-8").strip() if iesire.exists() else ""
    if not text:
        raise Eroare("nu s-a auzit vorbire, deci nu am din ce scrie textul postării")
    return text


def ia() -> list[str]:
    luate = []
    for v in aprobate():
        vid = v["id"]
        try:
            stare(vid, "preluat")
        except Eroare as e:  # altă rulare l-a luat deja
            print(f"{vid}: sărit ({e})")
            continue
        try:
            dosar = LUCRU / vid
            dosar.mkdir(parents=True, exist_ok=True)
            sursa, final = dosar / ("sursa." + v["ext"]), dosar / "video.mp4"
            descarca(v["url"], sursa, v["files"]["src"])
            v["dur"] = round(pregateste(sursa, final), 1)
            if not v.get("text"):
                v["text"] = transcrie(final, dosar / "transcriere.txt")
            v["final_url"] = urca_final(vid, final)["final_url"]
            (dosar / "fisa.json").write_text(json.dumps(v, ensure_ascii=False, indent=2), encoding="utf-8")
            (dosar / "transcriere.txt").write_text(v.get("text", ""), encoding="utf-8")
            luate.append(vid)
            print(f"{vid}: pregătit în {dosar} ({v['dur']} s) - {v.get('title') or v['name']}")
        except Exception as e:  # noqa: BLE001  un video stricat nu le oprește pe celelalte
            print(f"{vid}: EROARE {e}")
            stare(vid, "eroare", nota=f"Pregătirea a eșuat: {e}")
    return luate


# ------------------------------------------------------------ programarea ---
def ore_ocupate(randuri: list[list[str]]) -> set[str]:
    out = set()
    for r in randuri[1:]:
        r = list(r) + [""] * (COLOANE - len(r))
        if r[3].strip().lower() in OCUPAT and r[4].strip():
            out.add(r[4].strip())
    return out


def urmatoarea_ora(ore: list[str], ocupate: set[str], acum: datetime, tampon_min: int = 30) -> str:
    """Prima oră liberă din program. Numărul de ore pe zi e și plafonul zilnic."""
    for zi in range(120):
        d = acum + timedelta(days=zi)
        for o in sorted(ore):
            h, m = map(int, o.split(":"))
            t = d.replace(hour=h, minute=m, second=0, microsecond=0)
            s = t.strftime("%Y-%m-%d %H:%M")
            if t >= acum + timedelta(minutes=tampon_min) and s not in ocupate:
                return s
    raise Eroare("nicio oră liberă în următoarele 120 de zile")


def foaie():
    _g, secrete = _operare()
    from googleapiclient.discovery import build
    creds = secrete.credentiale_google(secrete.TOKEN_SHEETS, ["https://www.googleapis.com/auth/spreadsheets"])
    return build("sheets", "v4", credentials=creds, cache_discovery=False).spreadsheets().values(), secrete.ia("SOCIAL_SHEET_ID")


def randuri(svc, sid: str, tab: str) -> list[list[str]]:
    return svc.get(spreadsheetId=sid, range=f"{tab}!A:H").execute().get("values", [])


def verifica_text(text: str) -> list[str]:
    p = str(PROIECT / "brand")
    if p not in sys.path:
        sys.path.insert(0, p)
    from verifica_postare import verifica_text as v
    return v(text)


def ora_romaniei() -> datetime:
    from zoneinfo import ZoneInfo  # pe Windows cere pachetul tzdata
    return datetime.now(ZoneInfo("Europe/Bucharest"))


def plan(fisa: dict, dosar: Path, citeste_tab, acum: datetime) -> list[dict]:
    """Ce platforme, ce oră și ce text. Nu scrie nimic."""
    out = []
    for nume, r in reguli()["platforme"].items():
        if not r.get("activ"):
            continue
        if r.get("max_sec") and fisa["dur"] > r["max_sec"]:
            print(f"{nume}: sărit, videoul are {fisa['dur']} s (maximum {r['max_sec']})")
            continue
        tab = citeste_tab(nume)
        if any(len(x) > 1 and x[1] == fisa["final_url"] for x in tab[1:]):
            print(f"{nume}: e deja în coadă")
            continue
        f = dosar / f"text_{nume.lower()}.txt"
        text = f.read_text(encoding="utf-8").strip() if f.exists() else ""
        if not text:
            raise Eroare(f"lipsește textul pentru {nume}: scrie {f}")
        probleme = verifica_text(text)
        if probleme:
            raise Eroare(f"textul pentru {nume} nu trece verificarea brandului: " + "; ".join(map(str, probleme)))
        out.append({"platforma": nume, "text": text, "ora": urmatoarea_ora(r["ore"], ore_ocupate(tab), acum), "stare": "pending"})
    return out


def programeaza(vid: str, proba: bool = False) -> list[dict]:
    garda, _s = _operare()
    garda.verifica_stop("programare Regizor")
    dosar = LUCRU / vid
    fisa = json.loads((dosar / "fisa.json").read_text(encoding="utf-8"))
    acum_cloud = api(f"/{vid}")  # adevărul e în cloud, nu în fișierul de pe disc
    if acum_cloud["stare"] != "preluat" or not acum_cloud.get("aprobat_la"):
        raise Eroare(f"videoul e în starea {acum_cloud['stare']}; se programează doar ce e aprobat și preluat")
    svc, sid = foaie()
    p = plan(fisa, dosar, lambda tab: randuri(svc, sid, tab), ora_romaniei())
    if proba or not p:
        for x in p:
            print(f"{x['platforma']} {x['ora']}\n{x['text']}\n")
        if not p:
            print("Nimic de programat: nicio platformă activă potrivită.")
        return p
    s = garda.adauga(f"Programează videoul Regizor {vid}: " + ", ".join(f"{x['platforma']} {x['ora']}" for x in p), "publica")
    garda.aproba(s["id"], f"Aprobat de Marian pe telefon, în Regizor, la {acum_cloud['aprobat_la']}")
    garda.cere_aprobare(s["id"], "publica", "programare Regizor")
    for x in p:
        svc.append(spreadsheetId=sid, range=f"{x['platforma']}!A:H", valueInputOption="RAW", insertDataOption="INSERT_ROWS",
                   body={"values": [[x["text"], fisa["final_url"], "video", "pending", x["ora"], "", "", ""]]}).execute()
        print(f"{x['platforma']}: programat la {x['ora']}")
    garda.consuma(s["id"], "programat")
    # și ce era deja în coadă dintr-o rulare întreruptă
    stare(vid, "programat", programari=din_coada(fisa["final_url"], svc, sid))
    return p


def din_coada(url: str, svc, sid: str) -> list[dict]:
    out = []
    for nume in reguli()["platforme"]:
        for r in randuri(svc, sid, nume)[1:]:
            r = list(r) + [""] * (COLOANE - len(r))
            if r[1] == url:
                out.append({"platforma": nume, "text": r[0], "ora": r[4], "stare": r[3].strip().lower(), "id_extern": r[6], "eroare": r[7]})
    return out


def sincronizeaza() -> None:
    svc = sid = None
    for v in api("?stare=programat")["videos"]:
        if svc is None:
            svc, sid = foaie()
        pr = din_coada(v["final_url"], svc, sid)
        if not pr:
            continue
        ale = {p["stare"] for p in pr}
        if "error" in ale:
            stare(v["id"], "eroare", programari=pr, nota="; ".join(f"{p['platforma']}: {p['eroare']}" for p in pr if p["stare"] == "error"))
        elif ale == {"posted"}:
            stare(v["id"], "publicat", programari=pr)
        elif [(p["platforma"], p["stare"]) for p in pr] != [(p["platforma"], p["stare"]) for p in v.get("programari", [])]:
            stare(v["id"], "programat", programari=pr)
        print(f"{v['id']}: " + ", ".join(f"{p['platforma']} {p['stare']}" for p in pr))


# --------------------------------------------------------- arhiva în Drive ---
def drive(interactiv: bool = False):
    """Drive-ul contului Dirijor, cu token propriu, care vede doar fișierele puse de Regizor.
    Contul așteptat e în managerul de secrete (REGIZOR_DRIVE_CONT); pe alt cont nu se urcă nimic."""
    _g, secrete = _operare()
    from googleapiclient.discovery import build
    asteptat = secrete.ia("REGIZOR_DRIVE_CONT").strip().lower()
    creds = secrete.credentiale_google("google_token_drive_regizor", ["https://www.googleapis.com/auth/drive.file"], interactiv=interactiv)
    svc = build("drive", "v3", credentials=creds, cache_discovery=False)
    cont = svc.about().get(fields="user(emailAddress)").execute()["user"]["emailAddress"].lower()
    if cont != asteptat:
        secrete.sterge("google_token_drive_regizor")
        raise Eroare("conectat la alt cont Google decât cel Dirijor; rulează din nou conecteaza-drive și alege contul corect")
    return svc.files()


def dosar_drive(d) -> str:
    nume = reguli()["dosar_drive"]
    q = f"name='{nume}' and mimeType='application/vnd.google-apps.folder' and trashed=false and 'me' in owners"
    gasit = d.list(q=q, fields="files(id)").execute()["files"]
    return gasit[0]["id"] if gasit else d.create(body={"name": nume, "mimeType": "application/vnd.google-apps.folder"}, fields="id").execute()["id"]


def nume_arhiva(v: dict) -> str:
    titlu = "".join(c for c in (v.get("title") or v["name"]) if c not in '\\/:*?"<>|').strip(" .…")[:80]
    return f"{v['created'][:10]} {titlu}.mp4"


def urca_drive(d, dosar: str, v: dict, fisier: Path) -> str:
    """Urcă o singură dată fiecare video și întoarce linkul doar dacă fișierul din Drive e identic cu cel local."""
    from googleapiclient.http import MediaFileUpload
    campuri = "id,webViewLink,md5Checksum,size"
    md5 = hashlib.md5(fisier.read_bytes()).hexdigest()
    q = f"appProperties has {{ key='regizor' and value='{v['id']}' }} and trashed=false"
    for g in d.list(q=q, fields=f"files({campuri})").execute()["files"]:
        if g.get("md5Checksum") == md5:
            return g["webViewLink"].split("?")[0]  # urcat deja la o rulare întreruptă
    cerere = d.create(body={"name": nume_arhiva(v), "parents": [dosar], "description": v.get("text", "")[:2000], "appProperties": {"regizor": v["id"]}},
                      media_body=MediaFileUpload(str(fisier), mimetype="video/mp4", resumable=True, chunksize=16 << 20), fields=campuri)
    g = None
    while g is None:
        _s, g = cerere.next_chunk(num_retries=3)
    if g.get("md5Checksum") != md5:
        raise Eroare("copia din Drive nu e identică")
    return g["webViewLink"].split("?")[0]


def arhiveaza() -> None:
    d = dosar = None
    for v in api("?stare=publicat")["videos"]:
        try:
            if d is None:
                d = drive()
                dosar = dosar_drive(d)
            fisier = LUCRU / v["id"] / "video.mp4"
            if not fisier.exists() or fisier.stat().st_size != v["files"]["final"]:
                fisier.parent.mkdir(parents=True, exist_ok=True)
                descarca(v["final_url"], fisier, v["files"]["final"])
            link = urca_drive(d, dosar, v, fisier)
            stare(v["id"], "arhivat", arhiva=link, marime=fisier.stat().st_size)
            print(f"{v['id']}: în Drive, {link}")
        except Exception as e:  # noqa: BLE001  rămâne în cloud și se reîncearcă data viitoare
            nota = f"Încă nu e în Drive: {e}"[:300]
            print(f"{v['id']}: {nota}")
            if v.get("nota") != nota:
                stare(v["id"], "publicat", nota=nota)


def main(argv=None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = p.add_subparsers(dest="cmd", required=True)
    for c in ("asteapta", "ia", "sincronizeaza", "arhiveaza", "conecteaza-drive"):
        sp.add_parser(c)
    x = sp.add_parser("programeaza"); x.add_argument("id"); x.add_argument("--proba", action="store_true")
    x = sp.add_parser("elibereaza"); x.add_argument("id")
    a = p.parse_args(argv)
    if a.cmd != "asteapta":
        _operare()[0].verifica_stop("Regizor " + a.cmd)
    if a.cmd == "asteapta":
        # și cele preluate dar neprogramate (rulare întreruptă) sunt de lucru
        vs = aprobate() + api("?stare=preluat")["videos"]
        for v in vs:
            print(f"{v['id']}  {v['stare']:9} {v['dur']:>6} s  {v.get('title') or v['name']}")
        return 10 if vs else 0
    if a.cmd == "ia":
        ia()
    elif a.cmd == "programeaza":
        programeaza(a.id, a.proba)
    elif a.cmd == "elibereaza":
        stare(a.id, "aprobat")
    elif a.cmd == "conecteaza-drive":
        dosar_drive(drive(interactiv=True))
        print("Drive conectat la contul Dirijor; dosarul e pregătit.")
    elif a.cmd == "arhiveaza":
        arhiveaza()
    else:
        sincronizeaza()
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Eroare as e:
        print(f"Eroare: {e}")
        sys.exit(2)
