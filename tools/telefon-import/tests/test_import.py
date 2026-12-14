"""Teste fara telefon real: un `adb` fals simuleaza un Android cu clipuri.

Rulare:  python -m unittest discover -s tools/telefon-import/tests
"""
import json
import os
import stat
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import dirijor_import as di  # noqa: E402

FAKE_ADB = r'''#!/usr/bin/env python3
import os, sys, shutil
phone = os.environ["FAKE_PHONE"]
a = sys.argv[1:]
if a[:1] == ["devices"]:
    print("List of devices attached")
    print(os.environ.get("FAKE_STATE_LINE", "ABC123 device usb:1 model:Pixel_8"))
    sys.exit(0)
if a[0] == "-s": a = a[2:]
if a[0] == "shell":
    for root, dirs, files in os.walk(phone):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for f in files:
            if f.lower().endswith((".mp4", ".mov")):
                p = os.path.join(root, f); st = os.stat(p)
                print(f"{st.st_size}|{int(st.st_mtime)}|{p}")
    sys.exit(0)
if a[0] == "pull":
    src, dst = a[-2], a[-1]
    shutil.copy2(src, dst); sys.exit(0)
sys.exit(1)
'''


class ImportTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.phone = self.tmp / "phone" / "DCIM" / "Camera"
        self.phone.mkdir(parents=True)
        (self.tmp / "phone" / "DCIM" / ".thumbnails").mkdir()
        (self.tmp / "phone" / "DCIM" / ".thumbnails" / "x.mp4").write_bytes(b"t")
        bindir = self.tmp / "bin"; bindir.mkdir()
        if os.name == "nt":
            # Pe Windows un script cu shebang nu se poate executa: adb.bat il porneste cu Python.
            (bindir / "fake_adb.py").write_text(FAKE_ADB)
            (bindir / "adb.bat").write_text(
                f'@"{sys.executable}" "%~dp0fake_adb.py" %*\r\n')
        else:
            adb = bindir / "adb"; adb.write_text(FAKE_ADB)
            adb.chmod(adb.stat().st_mode | stat.S_IEXEC)
        os.environ["PATH"] = f"{bindir}{os.pathsep}{os.environ['PATH']}"
        os.environ["FAKE_PHONE"] = str(self.tmp / "phone")
        os.environ.pop("FAKE_STATE_LINE", None)
        self.cfg = di.load_config(self.tmp / "nu-exista.json")
        self.cfg["inbox_dir"] = str(self.tmp / "inbox")
        self.cfg["after_import_command"] = (
            f'"{sys.executable}" -c "import os;open(\'agent_ran.txt\',\'w\')'
            f'.write(os.environ[\'DIRIJOR_IMPORT_FOLDER\'])"')
        self.state = di.State(self.tmp / "inbox" / ".importate.json")

    def video(self, name, size, age_days=0):
        p = self.phone / name
        p.write_bytes(os.urandom(size))
        t = time.time() - age_days * 86400
        os.utime(p, (t, t))
        return p

    def run_once(self):
        a = di.Android(self.cfg)
        [dev] = a.devices()
        return di.import_device(self.cfg, self.state, a, dev)

    def test_flux_complet(self):
        self.video("VID_1.mp4", 5000)
        self.video("IMG_2.MOV", 7000)
        self.video("vechi.mp4", 100, age_days=60)
        (self.phone / "poza.jpg").write_bytes(b"x")

        folder = self.run_once()
        self.assertIsNotNone(folder)
        raw = sorted(p.name for p in (folder / "RAW").iterdir())
        self.assertEqual(len(raw), 2, raw)  # vechiul si poza sunt sarite
        self.assertTrue(all(n.endswith(("VID_1.mp4", "IMG_2.MOV")) for n in raw))
        m = json.loads((folder / "manifest.json").read_text())
        self.assertEqual(m["status"], "gata_pentru_editare")
        self.assertEqual(len(m["clipuri"]), 2)
        self.assertIn("Pixel-8", folder.name)

        for _ in range(50):  # agentul porneste in fundal
            if (folder / "agent_ran.txt").exists():
                break
            time.sleep(0.1)
        self.assertEqual((folder / "agent_ran.txt").read_text(), str(folder))

        # a doua conectare: nimic nou
        self.assertIsNone(self.run_once())
        # clip nou filmat -> doar el e importat
        self.video("VID_3.mp4", 3000)
        folder2 = self.run_once()
        self.assertEqual(len(list((folder2 / "RAW").iterdir())), 1)

    def test_telefon_neautorizat(self):
        os.environ["FAKE_STATE_LINE"] = "ABC123 unauthorized usb:1"
        self.video("VID_1.mp4", 10)
        a = di.Android(self.cfg)
        [dev] = a.devices()
        self.assertIsNotNone(dev.problem)
        self.assertIsNone(di.import_device(self.cfg, self.state, a, dev))

    def test_parse_nume_cu_spatii(self):
        v = di.parse_android_stat("12|1700000000|/sdcard/DCIM/Camera/clip 1|a.mp4\nbad\n")
        self.assertEqual(v[0].path, "/sdcard/DCIM/Camera/clip 1|a.mp4")
        self.assertEqual(v[0].size, 12)


if __name__ == "__main__":
    unittest.main()
