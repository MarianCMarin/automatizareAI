# 24.12.2026 - Editare video cu Claude, varianta gratuită

## De unde am pornit
Videoclipul de studiat: „How To Fully Automate Video Editing with Claude Code (Setup + Guide)”,
Zinho Automates, 10:35, https://youtu.be/dX_UtTmZR9E

Fluxul din video: clip brut → Claude taie pauzele și greșelile → grafică animată (HyperFrames)
→ subtitrări → muzică → export. Uneltele: skill-ul **video-use** (github.com/browser-use/video-use),
**HyperFrames** (github.com/heygen-com/hyperframes), **FFmpeg**, **ElevenLabs Scribe** pentru transcriere.

## Subtitrarea videoclipului
- Tool-ul nostru de subtitrări e în repo-ul **Newsletter**: `tools/fetch_youtube_subtitles.py`
  (plus `tools/clean_vtt_transcript.py` pentru text curat).
- Pe 24.12, YouTube a răspuns cu **eroarea 429 (prea multe cereri)** și din cloud, și de pe laptop,
  chiar după actualizarea yt-dlp la 2026.12.12.
- Transcrierea s-a luat manual: YouTube → „Afișează transcrierea” → copiat. Marian a adus două
  variante ale aceluiași text; a doua e mai corectă.

## Ce am decis
- Aplicăm fluxul din video 1-1, dar **fără ElevenLabs** (plătit, cu cheie).
- În locul lui: **Whisper local** pe laptop (faster-whisper, deja instalat). E gratuit, fără cont și fără limită.
  Groq a fost respins, pentru că are limită de minute.
- Îmbunătățiri față de video:
  - „ăă”-urile sunt păstrate de Whisper și marcate pentru tăiere;
  - o singură transcriere o dată pe laptop (8 GB RAM);
  - fișa de stil a brandului se scrie o dată, nu se repetă în chat.

## Ce s-a construit (în acest repo, `tools/video-use-gratuit/`)
- `transcribe.py`: înlocuiește `helpers/transcribe.py` din video-use. Scrie același format ca Scribe.
- `INSTALARE.md`: pașii pe care Claude de pe laptop îi face singur.
- `STIL_BRAND.md`: fișa de stil, de completat pentru RESET, Dirijor, EffiNov.
- `GHID.md`: pașii din video cu îmbunătățirile, cu prompturile gata de copiat.
- Pe branch-ul `claude/eager-euler-00pumv`, pull request #2 (draft), încă nefuzionat.

Testat: formatul transcrierii, prin `pack_transcripts.py` din video-use, pe date simulate.
**Netestat:** transcrierea Whisper reală. Prima rulare reală e pe laptop, la pasul 8 din `INSTALARE.md`.

## Mâine, de aici continuăm
1. Pe laptop, în Claude Code:
   > Instalează-mi editarea video după instrucțiunile de aici: https://github.com/MarianCMarin/automatizareAI/blob/claude/eager-euler-00pumv/tools/video-use-gratuit/INSTALARE.md
2. Verificarea pe un clip scurt (1-2 min): apare `takes_packed.md`, iar „ăă”-urile apar ca `(ăă)`?
3. Completăm `STIL_BRAND.md` pentru primul brand.
4. Pilot pe un singur reel, cu pașii din `GHID.md`, comparat cu un reel făcut pe vechiul flux.
5. Dacă pilotul merge, fuzionăm pull request-ul #2.
