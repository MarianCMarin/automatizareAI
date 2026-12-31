"""python -m unittest regizor-cloud/test/test_agent.py   (fără rețea)"""
import json, sys, tempfile, unittest
from datetime import datetime
from pathlib import Path
from unittest import mock
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "agent"))
import regizor_cloud as rc

ANTET = ["text", "media_url", "tip", "status", "ora", "data_postare", "id_extern", "eroare"]
REG = {"cloud": "x", "platforme": {"Facebook": {"activ": True, "ore": ["18:00", "09:00"]}, "TikTok": {"activ": False, "ore": ["12:00"]}, "YouTube": {"activ": True, "ore": ["17:00"], "max_sec": 60}}}


class T(unittest.TestCase):
    def test_ore(self):
        a = datetime(2027, 1, 2, 8, 45)
        self.assertEqual(rc.urmatoarea_ora(["09:00", "18:00"], set(), a), "2027-01-02 18:00")
        self.assertEqual(rc.urmatoarea_ora(["09:00", "18:00"], {"2027-01-02 18:00", "2027-01-03 09:00"}, a), "2027-01-03 18:00")

    def test_zece_videouri_se_intind_pe_zile(self):
        oc, a = set(), datetime(2027, 1, 2, 7, 0)
        for _ in range(10):
            oc.add(rc.urmatoarea_ora(["09:00", "13:00", "18:00"], oc, a))
        self.assertEqual(len(oc), 10)
        self.assertEqual(max(oc), "2027-01-05 09:00")

    def test_plan(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(rc, "reguli", lambda: REG), mock.patch.object(rc, "verifica_text", lambda t: ["prost"] if "rău" in t else []):
            d = Path(d); fisa = {"dur": 90, "final_url": "u"}; a = datetime(2027, 1, 2, 7, 0)
            tab = [ANTET, ["t", "alt", "video", "posted", "2027-01-02 09:00"]]
            with self.assertRaises(rc.Eroare):
                rc.plan(fisa, d, lambda t: tab, a)
            (d / "text_facebook.txt").write_text("salut", encoding="utf-8")
            p = rc.plan(fisa, d, lambda t: tab, a)
            self.assertEqual([(x["platforma"], x["ora"]) for x in p], [("Facebook", "2027-01-02 18:00")])
            self.assertEqual(rc.plan(fisa, d, lambda t: [ANTET, ["salut", "u"]], a), [], "nu dublează după o rulare întreruptă")
            (d / "text_facebook.txt").write_text("text rău", encoding="utf-8")
            with self.assertRaises(rc.Eroare):
                rc.plan(fisa, d, lambda t: tab, a)


class Arhiva(unittest.TestCase):
    def ruleaza(self, stricat=False, existent=False):
        chemari, creat = [], []
        with tempfile.TemporaryDirectory() as t:
            f = Path(t) / "v1" / "video.mp4"; f.parent.mkdir(); f.write_bytes(b"video")
            md5 = rc.hashlib.md5(b"video").hexdigest()
            g = {"id": "d", "webViewLink": "https://drive.google.com/file/d/d/view?usp=x", "md5Checksum": "rău" if stricat else md5}

            class D:
                def list(s, q, fields): return mock.Mock(execute=lambda: {"files": [g] if existent and "regizor" in q else []})
                def create(s, body, fields, media_body=None):
                    creat.append(body)
                    return mock.Mock(execute=lambda: {"id": "dosar"}, next_chunk=lambda num_retries: (None, g))
            v = {"id": "v1", "name": "n", "title": 'Ce: "faci"?', "created": "2027-01-02T00:00", "files": {"final": 5}, "final_url": "u"}
            mod = mock.Mock(MediaFileUpload=mock.Mock())
            with mock.patch.multiple(rc, LUCRU=Path(t), drive=D, reguli=lambda: {"dosar_drive": "R"}, api=lambda c: {"videos": [v]},
                                     stare=lambda i, s, **k: chemari.append((s, k))), mock.patch.dict(sys.modules, {"googleapiclient": mock.Mock(), "googleapiclient.http": mod}):
                rc.arhiveaza()
        return chemari, creat

    def test_alt_cont_refuzat(self):
        sec, svc = mock.Mock(), mock.Mock()
        sec.ia.return_value = "bun@x"
        svc.about().get().execute.return_value = {"user": {"emailAddress": "Alt@x"}}
        d = mock.Mock(build=lambda *a, **k: svc)
        with mock.patch.object(rc, "_operare", lambda: (None, sec)), mock.patch.dict(sys.modules, {"googleapiclient": mock.Mock(), "googleapiclient.discovery": d}):
            with self.assertRaises(rc.Eroare):
                rc.drive()
            sec.sterge.assert_called_once()
            svc.about().get().execute.return_value = {"user": {"emailAddress": "BUN@x"}}
            rc.drive()

    def test_mutat(self):
        c, creat = self.ruleaza()
        self.assertEqual(c, [("arhivat", {"arhiva": "https://drive.google.com/file/d/d/view", "marime": 5})])
        self.assertEqual(creat[1]["name"], "2027-01-02 Ce faci.mp4")

    def test_copie_stricata_ramane_in_cloud(self):
        self.assertEqual([x[0] for x in self.ruleaza(stricat=True)[0]], ["publicat"])

    def test_nu_urca_de_doua_ori(self):
        c, creat = self.ruleaza(existent=True)
        self.assertEqual((c[0][0], len(creat)), ("arhivat", 1))


class Transcriere(unittest.TestCase):
    def test_video_urcat_direct(self):
        for spus in ("Salut.", ""):
            with tempfile.TemporaryDirectory() as t:
                f = Path(t) / "transcriere.txt"
                with mock.patch.object(rc.subprocess, "run", lambda *a, **k: f.write_text(spus, encoding="utf-8")):
                    if spus:
                        self.assertEqual(rc.transcrie(Path(t) / "v.mp4", f), spus)
                    else:
                        with self.assertRaises(rc.Eroare):
                            rc.transcrie(Path(t) / "v.mp4", f)


if __name__ == "__main__":
    unittest.main()
