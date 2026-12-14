#!/usr/bin/env python3
"""dirijor.ai - import automat de video din telefon.

Bagi telefonul in laptop cu cablul -> tool-ul copiaza toate clipurile NOI
(la calitate originala) intr-un folder de "inbox", scrie un manifest.json
si porneste agentul de editare.

Merge cu:
  * Android - prin `adb` (Android Platform Tools), o singura data trebuie
    activat "USB debugging" pe telefon.
  * iPhone  - prin `pymobiledevice3`, o singura data apesi "Trust / Ai incredere"
    pe telefon.

Comenzi:
  python dirijor_import.py watch     # sta pornit si asteapta telefonul (modul normal)
  python dirijor_import.py once      # importa o data din telefoanele conectate acum
  python dirijor_import.py status    # arata ce telefoane vede si cate clipuri noi au
"""
from __future__ import annotations

import argparse
import asyncio
import datetime as dt
import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

HERE = Path(__file__).resolve().parent

DEFAULT_CONFIG = {
    # unde ajung clipurile; agentul de editare citeste de aici
    "inbox_dir": "~/dirijor-video/inbox",
    # extensii considerate video
    "video_extensions": [".mp4", ".mov", ".m4v", ".3gp", ".mkv", ".webm"],
    # folderele de pe Android unde se cauta clipuri
    "android_paths": ["/sdcard/DCIM", "/sdcard/Movies", "/sdcard/Pictures"],
    # ignora clipuri mai vechi de atatea zile la PRIMA conectare a unui telefon
    # (ca sa nu tragi toata arhiva de ani de zile). null = importa tot.
    "first_run_max_age_days": 14,
    # comanda pornita dupa import; {folder} = folderul cu clipurile noi.
    # gol = nu porneste nimic.
    "after_import_command": "",
    # la cate secunde verifica daca s-a conectat un telefon
    "poll_seconds": 3,
}


def log(msg: str) -> None:
    print(f"[{dt.datetime.now():%H:%M:%S}] {msg}", flush=True)


def load_config(path: Path) -> dict:
    cfg = dict(DEFAULT_CONFIG)
    if path.exists():
        cfg.update(json.loads(path.read_text(encoding="utf-8")))
    cfg["inbox_dir"] = str(Path(os.path.expanduser(cfg["inbox_dir"])).resolve())
    cfg["video_extensions"] = [e.lower() for e in cfg["video_extensions"]]
    return cfg


# --------------------------------------------------------------------------
# Modelul comun
# --------------------------------------------------------------------------
@dataclass
class RemoteVideo:
    path: str          # calea pe telefon
    size: int          # bytes
    mtime: float       # timestamp unix

    @property
    def key(self) -> str:
        return f"{self.size}:{int(self.mtime)}"


@dataclass
class Device:
    id: str
    label: str
    kind: str  # "android" | "iphone"
    problem: str | None = None  # ex. "neautorizat" -> mesaj pentru utilizator
    extra: dict = field(default_factory=dict)


# --------------------------------------------------------------------------
# Android (adb)
# --------------------------------------------------------------------------
class Android:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.adb = shutil.which("adb") or shutil.which("adb.exe")

    def available(self) -> bool:
        return self.adb is not None

    def _run(self, *args: str, check: bool = True, timeout: int = 120) -> str:
        r = subprocess.run([self.adb, *args], capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=timeout)
        if check and r.returncode != 0:
            raise RuntimeError(f"adb {' '.join(args)}: {r.stderr.strip()}")
        return r.stdout

    def devices(self) -> list[Device]:
        if not self.available():
            return []
        out = self._run("devices", "-l", check=False, timeout=15)
        found = []
        for line in out.splitlines()[1:]:
            parts = line.split()
            if len(parts) < 2:
                continue
            serial, state = parts[0], parts[1]
            model = next((p.split(":", 1)[1] for p in parts[2:] if p.startswith("model:")), serial)
            problem = None
            if state == "unauthorized":
                problem = ("telefonul nu a acceptat inca acest laptop: deblocheaza-l si "
                           "apasa 'Permite' la intrebarea despre USB debugging")
            elif state != "device":
                problem = f"stare adb: {state}"
            found.append(Device(id=f"android:{serial}", label=model.replace("_", " "),
                                kind="android", problem=problem, extra={"serial": serial}))
        return found

    def list_videos(self, dev: Device) -> list[RemoteVideo]:
        exts = self.cfg["video_extensions"]
        name_expr = " -o ".join(f"-iname '*{e}'" for e in exts)
        paths = " ".join(f"'{p}'" for p in self.cfg["android_paths"])
        # fara fisierele ascunse/trash (.trashed-..., .thumbnails)
        cmd = (f"find {paths} -type f \\( {name_expr} \\) ! -path '*/.*' "
               f"-exec stat -c '%s|%Y|%n' {{}} + 2>/dev/null")
        out = self._run("-s", dev.extra["serial"], "shell", cmd, check=False, timeout=300)
        return parse_android_stat(out)

    def pull(self, dev: Device, video: RemoteVideo, dst: Path) -> None:
        self._run("-s", dev.extra["serial"], "pull", "-a", video.path, str(dst), timeout=3600)


def parse_android_stat(out: str) -> list[RemoteVideo]:
    vids = []
    for line in out.splitlines():
        line = line.strip()
        parts = line.split("|", 2)
        if len(parts) != 3 or not parts[0].isdigit():
            continue
        vids.append(RemoteVideo(path=parts[2], size=int(parts[0]), mtime=float(parts[1])))
    return vids


# --------------------------------------------------------------------------
# iPhone (pymobiledevice3)
# --------------------------------------------------------------------------
class IPhone:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        try:
            import pymobiledevice3  # noqa: F401
            self.ok = True
        except ImportError:
            self.ok = False
        self.loop = asyncio.new_event_loop() if self.ok else None

    def available(self) -> bool:
        return self.ok

    def _r(self, coro):
        return self.loop.run_until_complete(coro)

    def devices(self) -> list[Device]:
        if not self.ok:
            return []
        from pymobiledevice3 import usbmux
        try:
            muxed = self._r(usbmux.list_devices())
        except Exception:
            # serviciul Apple (usbmuxd / Apple Mobile Device) nu ruleaza -> niciun iPhone
            return []
        found = []
        for d in muxed:
            if not d.is_usb:
                continue
            found.append(Device(id=f"iphone:{d.serial}", label="iPhone", kind="iphone",
                                extra={"serial": d.serial}))
        return found

    async def _session(self, dev: Device):
        from pymobiledevice3.lockdown import create_using_usbmux
        from pymobiledevice3.services.afc import AfcService
        lockdown = await create_using_usbmux(serial=dev.extra["serial"], autopair=True)
        try:
            name = lockdown.display_name or "iPhone"
        except Exception:
            name = "iPhone"
        dev.label = name
        return lockdown, AfcService(lockdown)

    async def _list(self, dev: Device) -> list[RemoteVideo]:
        lockdown, afc = await self._session(dev)
        exts = tuple(self.cfg["video_extensions"])
        vids = []
        try:
            async for root, _dirs, files in afc.walk("/DCIM"):
                for f in files:
                    if not f.lower().endswith(exts) or f.startswith("."):
                        continue
                    p = posixpath.join(root, f)
                    st = await afc.stat(p)
                    vids.append(RemoteVideo(path=p, size=int(st["st_size"]),
                                            mtime=_to_ts(st.get("st_mtime"))))
        finally:
            await _close(afc, lockdown)
        return vids

    async def _pull(self, dev: Device, video: RemoteVideo, dst: Path) -> None:
        lockdown, afc = await self._session(dev)
        try:
            await afc.pull(video.path, str(dst), progress_bar=False)
        finally:
            await _close(afc, lockdown)

    def list_videos(self, dev: Device) -> list[RemoteVideo]:
        try:
            return self._r(self._list(dev))
        except Exception as e:  # cel mai des: telefon blocat / "Trust" neapasat
            dev.problem = ("nu pot citi iPhone-ul - deblocheaza-l si apasa 'Ai incredere' "
                           f"(Trust) cand te intreaba. Detalii: {type(e).__name__}: {e}")
            return []

    def pull(self, dev: Device, video: RemoteVideo, dst: Path) -> None:
        self._r(self._pull(dev, video, dst))


def _to_ts(v) -> float:
    if isinstance(v, dt.datetime):
        return v.timestamp()
    if isinstance(v, (int, float)):
        return float(v) / 1e9 if v > 1e12 else float(v)  # AFC raporteaza uneori ns
    return time.time()


async def _close(*objs):
    for o in objs:
        for name in ("aclose", "close"):
            fn = getattr(o, name, None)
            if fn:
                try:
                    r = fn()
                    if asyncio.iscoroutine(r):
                        await r
                except Exception:
                    pass
                break


# --------------------------------------------------------------------------
# Stare (ce s-a importat deja)
# --------------------------------------------------------------------------
class State:
    def __init__(self, path: Path):
        self.path = path
        self.data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}

    def known_device(self, dev_id: str) -> bool:
        return dev_id in self.data

    def seen(self, dev_id: str, v: RemoteVideo) -> bool:
        return self.data.get(dev_id, {}).get(v.path) == v.key

    def mark(self, dev_id: str, v: RemoteVideo) -> None:
        self.data.setdefault(dev_id, {})[v.path] = v.key
        self.save()

    def touch_device(self, dev_id: str) -> None:
        self.data.setdefault(dev_id, {})
        self.save()

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, indent=1, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self.path)


# --------------------------------------------------------------------------
# Import
# --------------------------------------------------------------------------
def safe(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "-", s).strip("-") or "telefon"


def new_videos(cfg: dict, state: State, dev: Device, videos: list[RemoteVideo]) -> list[RemoteVideo]:
    todo = [v for v in videos if not state.seen(dev.id, v)]
    max_age = cfg.get("first_run_max_age_days")
    if not state.known_device(dev.id) and max_age is not None:
        limit = time.time() - max_age * 86400
        old = [v for v in todo if v.mtime < limit]
        if old:
            log(f"  prima conectare: sar peste {len(old)} clipuri mai vechi de {max_age} zile "
                f"(le marchez ca vazute; vezi 'first_run_max_age_days')")
            for v in old:
                state.data.setdefault(dev.id, {})[v.path] = v.key
            state.save()
        todo = [v for v in todo if v.mtime >= limit]
    return sorted(todo, key=lambda v: v.mtime)


def import_device(cfg: dict, state: State, backend, dev: Device) -> Path | None:
    log(f"Telefon conectat: {dev.label} ({dev.kind})")
    if dev.problem:
        log(f"  ATENTIE: {dev.problem}")
        return None
    videos = backend.list_videos(dev)
    if dev.problem:
        log(f"  ATENTIE: {dev.problem}")
        return None
    todo = new_videos(cfg, state, dev, videos)
    state.touch_device(dev.id)
    if not todo:
        log(f"  {len(videos)} clipuri pe telefon, niciunul nou. Nimic de facut.")
        return None

    total = sum(v.size for v in todo)
    log(f"  {len(todo)} clipuri noi ({total / 1e9:.2f} GB). Copiez...")
    now = dt.datetime.now()
    base = Path(cfg["inbox_dir"]) / f"{now:%Y-%m-%d_%H%M}_{safe(dev.label)}"
    folder, n = base, 2
    while folder.exists():  # doua importuri in acelasi minut -> foldere separate
        folder, n = base.with_name(f"{base.name}_{n}"), n + 1
    raw = folder / "RAW"
    raw.mkdir(parents=True, exist_ok=True)

    manifest = {"creat": now.isoformat(timespec="seconds"), "telefon": dev.label,
                "tip": dev.kind, "status": "in_copiere", "clipuri": []}
    copied = 0
    for i, v in enumerate(todo, 1):
        stamp = dt.datetime.fromtimestamp(v.mtime)
        name = f"{stamp:%Y%m%d_%H%M%S}_{safe(posixpath.basename(v.path))}"
        dst = raw / name
        part = raw / (name + ".part")
        log(f"  [{i}/{len(todo)}] {posixpath.basename(v.path)} ({v.size / 1e6:.0f} MB)")
        try:
            backend.pull(dev, v, part)
            got = part.stat().st_size
            if got != v.size:
                raise RuntimeError(f"marime gresita: {got} in loc de {v.size}")
            os.replace(part, dst)
            os.utime(dst, (v.mtime, v.mtime))
        except Exception as e:
            log(f"    EROARE la copiere ({e}). Il reiau la urmatoarea conectare.")
            part.unlink(missing_ok=True)
            continue
        state.mark(dev.id, v)
        copied += 1
        manifest["clipuri"].append({"fisier": f"RAW/{name}", "original": v.path,
                                    "filmat": stamp.isoformat(timespec="seconds"),
                                    "bytes": v.size})

    if copied == 0:
        shutil.rmtree(folder, ignore_errors=True)
        log("  Nu s-a copiat nimic.")
        return None
    manifest["status"] = "gata_pentru_editare"
    (folder / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False),
                                          encoding="utf-8")
    log(f"  GATA: {copied} clipuri in {folder}")
    log("  Poti scoate cablul.")
    run_after_import(cfg, folder)
    return folder


def run_after_import(cfg: dict, folder: Path) -> None:
    cmd = (cfg.get("after_import_command") or "").strip()
    if not cmd:
        return
    cmd = cmd.replace("{folder}", str(folder))
    env = dict(os.environ, DIRIJOR_IMPORT_FOLDER=str(folder))
    log("  Pornesc agentul de editare (vezi agent.log in folder)...")
    with open(folder / "agent.log", "a", encoding="utf-8") as logf:
        subprocess.Popen(cmd, shell=True, cwd=str(folder), env=env, stdout=logf,
                         stderr=subprocess.STDOUT)


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------
def backends(cfg: dict):
    return [Android(cfg), IPhone(cfg)]


def all_devices(bks) -> list[tuple[object, Device]]:
    out = []
    for b in bks:
        try:
            out += [(b, d) for d in b.devices()]
        except Exception as e:
            log(f"Eroare la detectarea telefoanelor ({type(b).__name__}): {e}")
    return out


def check_tools(bks) -> None:
    a, i = bks
    if not a.available():
        log("Info: 'adb' nu e instalat -> telefoanele Android nu vor fi vazute (vezi README).")
    if not i.available():
        log("Info: 'pymobiledevice3' nu e instalat -> iPhone-urile nu vor fi vazute (vezi README).")
    if not a.available() and not i.available():
        log("Nu am niciun mod de a citi telefoane. Instaleaza cel putin una din variante.")
        sys.exit(2)


def cmd_once(cfg, state) -> None:
    bks = backends(cfg)
    check_tools(bks)
    devs = all_devices(bks)
    if not devs:
        log("Niciun telefon conectat.")
    for b, d in devs:
        import_device(cfg, state, b, d)


def cmd_status(cfg, state) -> None:
    bks = backends(cfg)
    check_tools(bks)
    devs = all_devices(bks)
    if not devs:
        log("Niciun telefon conectat.")
    for b, d in devs:
        if d.problem:
            log(f"{d.label}: {d.problem}")
            continue
        vids = b.list_videos(d)
        if d.problem:
            log(f"{d.label}: {d.problem}")
            continue
        new = [v for v in vids if not state.seen(d.id, v)]
        log(f"{d.label} ({d.kind}): {len(vids)} clipuri, {len(new)} neimportate inca")
    log(f"Inbox: {cfg['inbox_dir']}")


def cmd_watch(cfg, state) -> None:
    bks = backends(cfg)
    check_tools(bks)
    log(f"Astept telefonul... (inbox: {cfg['inbox_dir']}). Ctrl+C ca sa opresti.")
    handled: set[str] = set()
    while True:
        current = {}
        for b, d in all_devices(bks):
            current[d.id] = (b, d)
        for dev_id, (b, d) in current.items():
            if dev_id in handled:
                continue
            if d.problem:
                # nu marcam ca rezolvat: reincercam pana accepta utilizatorul pe telefon
                log(f"{d.label}: {d.problem}")
                time.sleep(5)
                continue
            import_device(cfg, state, b, d)
            if d.problem:  # ex. iPhone blocat - reincercam la urmatoarea verificare
                time.sleep(5)
                d.problem = None
                continue
            handled.add(dev_id)
        handled &= set(current)  # telefon scos -> la reconectare importam din nou
        time.sleep(cfg["poll_seconds"])


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description="Import automat video din telefon - dirijor.ai")
    p.add_argument("command", nargs="?", default="watch", choices=["watch", "once", "status"])
    p.add_argument("--config", default=str(HERE / "config.json"))
    args = p.parse_args(argv)
    cfg = load_config(Path(args.config))
    Path(cfg["inbox_dir"]).mkdir(parents=True, exist_ok=True)
    state = State(Path(cfg["inbox_dir"]) / ".importate.json")
    try:
        {"watch": cmd_watch, "once": cmd_once, "status": cmd_status}[args.command](cfg, state)
    except KeyboardInterrupt:
        log("Oprit.")


if __name__ == "__main__":
    main()
