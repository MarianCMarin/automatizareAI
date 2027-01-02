# python -m unittest radar-cloud/test/test_agent.py
import json, os, sys, tempfile, unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock
os.environ["RADAR_DATE"] = tempfile.mkdtemp()
os.environ["REGIZOR_AGENT_KEY"] = "test"
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "agent"))
import radar_fb as r

ACUM = int(datetime.now(timezone.utc).timestamp())
def story(pid, text, grup=True, t=ACUM, url=None):
    s = {"__typename": "Story", "post_id": pid, "comet_sections": {"content": {"story": {"message": {"text": text}, "actors": [{"name": "Ana Pop"}]}}, "context_layout": {"story": {"creation_time": t}}}}
    if grup: s["to"] = {"__typename": "Group", "name": "Antreprenori", "url": "https://www.facebook.com/groups/antreprenori/"}
    if url: s["wwwURL"] = url
    return {"data": {"edges": [{"node": s}]}}
def grup(nume, slug, det):
    return {"view_model": {"profile": {"__typename": "Group", "id": "1", "name": nume, "url": f"https://www.facebook.com/groups/{slug}/"}, "primary_snippet_text_with_entities": {"text": det}}}

class T(unittest.TestCase):
    def test_citire(self):
        g = r.grupuri_din([grup("AI România", "airo", "Public · 12 K membri"), grup("Privat", "pv", "Privat · 3 K membri")])
        self.assertEqual([(x["nume"], x["public"]) for x in g], [("AI România", True), ("Privat", False)])
        p = r.postari_din([story("11", "Caut editor video pentru reels"), story("12", "x", grup=False), story("13", "Alt text", grup=False, url="https://www.facebook.com/ana/posts/13")])
        self.assertEqual([x["url"] for x in p], ["https://www.facebook.com/groups/antreprenori/posts/11/", "https://www.facebook.com/ana/posts/13"])
        self.assertEqual((p[0]["autor"], p[0]["grup"]), ("Ana Pop", "Antreprenori"))
        self.assertEqual(len(r.jsonuri('for (;;);{"a":1}\n{"b":2}\nrest')), 2)
    def test_recente(self):
        p = r.postari_din([story("1", "text destul de lung aici"), story("2", "text destul de lung aici", t=ACUM - 9 * 86400), story("3", "text destul de lung aici")])
        self.assertEqual([x["id"] for x in r.recente(p, {"3"}, 7)], ["1"])
    def test_rotire(self):
        st = {}; self.assertEqual([r.roteste(st, "a", [1, 2, 3], 2) for _ in range(3)], [[1, 2], [3, 1], [2, 3]])
    def test_comentariu(self):
        self.assertFalse(r.comentariu_bun("Scrie-mi pe https://x.ro, te costă puțin și merge repede"))
        self.assertFalse(r.comentariu_bun("Te costă doar 200 lei și îl ai gata imediat, promit"))
    def _lume(self, pagini):
        trimise = []
        def api(c, d=None):
            if d is not None: trimise.append((c, d))
            return {"grupuri": [{"url": "https://www.facebook.com/groups/p/", "nume": "P", "public": True, "stare": "propus", "scor": 4}, {"url": "https://www.facebook.com/groups/priv/", "nume": "Priv", "public": False, "stare": "propus", "scor": 5}]}
        deschise = []
        class FB:
            def __init__(s, c): pass
            def __enter__(s): return s
            def __exit__(s, *a): return False
            def mai_poate(s): return True
            def deschide(s, u):
                deschise.append(u); x = pagini(u)
                if isinstance(x, Exception): raise x
                return x
        def ai(f, lista, m):
            if "grupuri" in f: return [{"n": x["n"], "bun": True, "scor": 4, "motiv": "ok"} for x in lista]
            return [{"n": x["n"], "tip": "client", "vrea": "v", "scor": 5, "comentariu": "Un sfat concret — pentru filmările tale brute, începe cu fraza tare."} for x in lista]
        with mock.patch.object(r, "api", api), mock.patch.object(r, "Facebook", FB), mock.patch.object(r.alege_postari, "__defaults__", (ai,)), mock.patch.object(r.alege_grupuri, "__defaults__", (ai,)):
            return r.ruleaza(), trimise, deschise
    def test_rulare(self):
        r.scrie("stare.json", {})
        m, tr, d = self._lume(lambda u: [grup("AI", "ai", "Public")] if "/search/groups" in u else [story("77", "Caut editor video pentru clipuri")])
        self.assertIn("1 cereri", m); self.assertEqual([c for c, _ in tr], ["/grupuri", "/postari", "/raport"])
        self.assertNotIn("—", tr[1][1]["postari"][0]["comentariu"])
        self.assertTrue(any("/groups/p/search" in u for u in d)); self.assertFalse(any("/groups/priv/" in u for u in d), "grup privat neintrat")
        m, tr, _ = self._lume(lambda u: [story("77", "Caut editor video pentru clipuri")]); self.assertNotIn("/postari", [c for c, _ in tr])
    def test_oprire(self):
        r.scrie("stare.json", {})
        m, tr, d = self._lume(lambda u: r.Oprit("Facebook cere logare.")); self.assertEqual(len(d), 1); self.assertFalse(tr[-1][1]["ok"])
        m, tr, d = self._lume(lambda u: []); self.assertEqual(d, []); self.assertIn("mâine", m)
if __name__ == "__main__": unittest.main()
