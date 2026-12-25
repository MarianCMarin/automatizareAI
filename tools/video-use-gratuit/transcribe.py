"""Transcriere GRATUITĂ, locală, pentru skill-ul video-use (înlocuiește ElevenLabs Scribe).

Rulează Whisper pe laptop (faster-whisper), fără cont, fără cheie, fără limită de minute.
Scrie transcrierea EXACT în formatul pe care îl scria Scribe, așa că restul skill-ului
(pack_transcripts.py, timeline_view.py, render.py) merge neschimbat.

Ce face în plus față de originalul din video:
  - păstrează „ăă”, „îî”, „mmm”: Whisper le șterge de obicei; aici primește un prompt cu
    astfel de ezitări și le marchează ca `audio_event`, ca să fie ușor de tăiat;
  - un singur proces greu o dată (fișier-lacăt), ca să nu se mai blocheze laptopul când
    mai multe sesiuni transcriu simultan;
  - nu retrimite nimic: dacă transcrierea există deja, o refolosește.

Folosire (aceleași opțiuni ca originalul):
    python helpers/transcribe.py <video>
    python helpers/transcribe.py <video> --language ro
    python helpers/transcribe.py <video> --model medium      # mai precis, mai lent
    python helpers/transcribe.py <video> --edit-dir D:/proiect/edit

Modele (se descarcă o singură dată): small (implicit, ~1 GB RAM), medium (~2 GB), large-v3 (~4 GB).
"""

from __future__ import annotations

import argparse
import array
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

# Ezitări tipice. Le dăm lui Whisper ca exemplu, ca să nu le „curețe” din text.
PROMPT_EZITARI = {
    "ro": "Ăăă, deci, ăă, păi, mmm, adică, îîî, bun, ăă, deci practic, ăăă.",
    "en": "Umm, so, uh, like, you know, hmm, I mean, uh, um.",
}
# Cuvinte marcate ca ezitare (audio_event), ca să fie propuse pentru tăiere.
# „a”, „e”, „m” singure sunt cuvinte reale în română (te-a, n-e, m-a): se marchează doar formele lungite.
EZITARI = re.compile(r"^[\W_]*(ă+|î+|a{2,}h*|a+h+|ă+m+|m{2,}|e{2,}h*|e+h+|u{2,}h*|u+h+|u+m+|h+m+)[\W_]*$", re.IGNORECASE)

LACAT = Path(tempfile.gettempdir()) / "video_use_transcriere.lock"

# Consola Windows (cp1252) nu poate afișa diacriticele: fără asta, scriptul se oprește cu eroare la afișare.
for _stream in (sys.stdout, sys.stderr):
    if _stream and hasattr(_stream, "reconfigure") and (_stream.encoding or "").lower() != "utf-8":
        _stream.reconfigure(encoding="utf-8", errors="replace")


def load_api_key() -> str:
    """Compatibilitate cu transcribe_batch.py: varianta locală nu are nevoie de cheie."""
    return ""


def count_audio_tracks(video_path: Path) -> int:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a",
         "-show_entries", "stream=index", "-of", "csv=p=0", str(video_path)],
        capture_output=True, text=True,
    )
    return len([ln for ln in out.stdout.splitlines() if ln.strip()])


def peak_dbfs(wav_path: Path) -> float:
    peak = 0
    with wave.open(str(wav_path), "rb") as w:
        while frames := w.readframes(1 << 16):
            samples = array.array("h", frames)
            peak = max(peak, max(samples), -min(samples))
    return 20 * math.log10(peak / 32768) if peak > 0 else float("-inf")


def extract_audio(video_path: Path, dest: Path, audio_track: int = 0) -> None:
    cmd = [
        "ffmpeg", "-y", "-i", str(video_path),
        "-map", f"0:a:{audio_track}",
        "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
        str(dest),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def transcript_path(edit_dir: Path, video: Path, audio_track: int = 0) -> Path:
    suffix = "" if audio_track == 0 else f".track{audio_track}"
    return edit_dir / "transcripts" / f"{video.stem}{suffix}.json"


def asteapta_lacat(verbose: bool) -> None:
    """Un singur proces greu o dată pe laptop. Un lacăt mai vechi de 2 ore e considerat abandonat."""
    anuntat = False
    while True:
        try:
            fd = os.open(LACAT, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode())
            os.close(fd)
            return
        except FileExistsError:
            try:
                if time.time() - LACAT.stat().st_mtime > 7200:
                    LACAT.unlink(missing_ok=True)
                    continue
            except FileNotFoundError:
                continue
            if verbose and not anuntat:
                print("  altă transcriere rulează pe laptop; aștept să termine...", flush=True)
                anuntat = True
            time.sleep(5)


def elibereaza_lacat() -> None:
    try:
        if LACAT.read_text().strip() == str(os.getpid()):
            LACAT.unlink()
    except (FileNotFoundError, ValueError):
        pass


def segmente_in_format_scribe(segments, language: str) -> dict:
    """Transformă cuvintele Whisper în lista `words` a lui Scribe: word / spacing / audio_event."""
    words: list[dict] = []
    text_parts: list[str] = []
    prev_end: float | None = None
    for seg in segments:
        for w in (seg.words or []):
            raw = (w.word or "").strip()
            if not raw:
                continue
            start, end = float(w.start), float(w.end)
            if prev_end is not None and start > prev_end:
                words.append({"text": " ", "start": round(prev_end, 3), "end": round(start, 3),
                              "type": "spacing", "speaker_id": "speaker_0"})
            if EZITARI.match(raw):
                words.append({"text": f"({raw.strip('.,!?')})", "start": round(start, 3),
                              "end": round(end, 3), "type": "audio_event", "speaker_id": "speaker_0"})
            else:
                words.append({"text": raw, "start": round(start, 3), "end": round(end, 3),
                              "type": "word", "speaker_id": "speaker_0",
                              "logprob": round(float(getattr(w, "probability", 1.0) or 1.0), 3)})
            text_parts.append(raw)
            prev_end = end
    return {
        "language_code": language,
        "text": " ".join(text_parts),
        "words": words,
        "engine": "faster-whisper (local, gratuit)",
    }


def transcribe_one(
    video: Path,
    edit_dir: Path,
    language: str | None = None,
    model_name: str = "small",
    verbose: bool = True,
    audio_track: int = 0,
    **_ignored,
) -> Path:
    transcripts_dir = edit_dir / "transcripts"
    transcripts_dir.mkdir(parents=True, exist_ok=True)
    out_path = transcript_path(edit_dir, video, audio_track)

    if out_path.exists():
        if verbose:
            print(f"cached: {out_path.name}")
        return out_path

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        sys.exit("Lipsește faster-whisper. Rulează: pip install faster-whisper")

    n_tracks = count_audio_tracks(video)
    if n_tracks > 1 and verbose:
        print(f"  note: {video.name} has {n_tracks} audio tracks, using track "
              f"{audio_track + 1} (--audio-track to change)", flush=True)

    t0 = time.time()
    asteapta_lacat(verbose)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            audio = Path(tmp) / f"{video.stem}.wav"
            if verbose:
                print(f"  extracting audio from {video.name}", flush=True)
            extract_audio(video, audio, audio_track)

            peak = peak_dbfs(audio)
            if peak < -60.0:
                raise RuntimeError(
                    f"track {audio_track + 1} of {video.name} is silent (peak {peak:.1f} dBFS). "
                    + ("Try --audio-track with another track." if n_tracks > 1 else "Check the source audio.")
                )

            if verbose:
                print(f"  transcriu local cu Whisper '{model_name}' (fără limită, fără cost)...", flush=True)
            model = WhisperModel(model_name, device="cpu", compute_type="int8")
            segments, info = model.transcribe(
                str(audio),
                language=language,
                word_timestamps=True,
                initial_prompt=PROMPT_EZITARI.get(language or "", PROMPT_EZITARI["ro"]),
                condition_on_previous_text=False,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 300},
            )
            payload = segmente_in_format_scribe(list(segments), language or info.language)
    finally:
        elibereaza_lacat()

    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    if verbose:
        n_ez = sum(1 for w in payload["words"] if w["type"] == "audio_event")
        n_w = sum(1 for w in payload["words"] if w["type"] == "word")
        print(f"  saved: {out_path.name} in {time.time() - t0:.1f}s")
        print(f"    words: {n_w}, ezitări marcate: {n_ez}")
    return out_path


def main() -> None:
    ap = argparse.ArgumentParser(description="Transcriere locală gratuită (Whisper) în format Scribe")
    ap.add_argument("video", type=Path)
    ap.add_argument("--edit-dir", type=Path, default=None)
    ap.add_argument("--language", type=str, default="ro", help="cod limbă: ro, en (implicit ro)")
    ap.add_argument("--model", type=str, default=os.environ.get("WHISPER_MODEL", "small"),
                    help="small (implicit) / medium / large-v3")
    ap.add_argument("--num-speakers", type=int, default=None, help="acceptat pentru compatibilitate, ignorat")
    ap.add_argument("--audio-track", type=int, default=0)
    args = ap.parse_args()

    video = args.video.resolve()
    if not video.exists():
        sys.exit(f"video not found: {video}")
    edit_dir = (args.edit_dir or (video.parent / "edit")).resolve()

    transcribe_one(video=video, edit_dir=edit_dir, language=args.language,
                   model_name=args.model, audio_track=args.audio_track)


if __name__ == "__main__":
    main()
