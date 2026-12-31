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


if __name__ == "__main__":
    unittest.main()
