# Instalare: editare video cu Claude, varianta gratuită (fără ElevenLabs)

Acest fișier e scris pentru **Claude Code de pe laptop**. Marian îi dă linkul acestui
fișier și îi spune: „Instalează-mi asta”. Claude face pașii de mai jos singur.

Ce se instalează:
- **video-use** (github.com/browser-use/video-use): skill-ul care taie, pune grafică, subtitrări, muzică;
- **FFmpeg**: lipește bucățile și face fișierul final;
- **transcrierea gratuită locală** (fișierul `transcribe.py` de lângă acest document), care înlocuiește
  ElevenLabs Scribe. Fără cont, fără cheie, fără limită de minute;
- **HyperFrames** se instalează automat prima dată când un proiect are nevoie de grafică.

## Reguli pentru Claude
- Fă totul singur. Nu cere nicio cheie API: varianta asta nu are nevoie de ElevenLabs.
- Nu porni altă transcriere sau randare dacă una rulează deja pe laptop (laptopul are ~8 GB RAM).
- La final, verifică pe un clip real, nu doar că fișierele există.

## Pași (Windows)

### 1. Clonează video-use într-un loc stabil
```powershell
if (!(Test-Path "$env:USERPROFILE\Developer\video-use")) { git clone https://github.com/browser-use/video-use "$env:USERPROFILE\Developer\video-use" }
cd "$env:USERPROFILE\Developer\video-use"
```

### 2. Pune transcrierea gratuită în locul celei ElevenLabs
Păstrează originalul ca rezervă, apoi copiază fișierul nostru peste el:
```powershell
Copy-Item helpers\transcribe.py helpers\transcribe_elevenlabs_original.py -Force
Invoke-WebRequest https://raw.githubusercontent.com/MarianCMarin/automatizareAI/claude/eager-euler-00pumv/tools/video-use-gratuit/transcribe.py -OutFile helpers\transcribe.py
```

### 3. Spune skill-ului că nu mai are nevoie de cheie
În `SKILL.md`, înlocuiește rândul care cere `ELEVENLABS_API_KEY` cu:
```
- Transcrierea e locală și gratuită (faster-whisper prin helpers/transcribe.py). NU cere și NU căuta ELEVENLABS_API_KEY. Limba implicită: ro (folosește --language en pentru clipuri în engleză).
```
Și înlocuiește peste tot în `SKILL.md` „Scribe timestamps drift 50–100ms” cu „Whisper timestamps drift 50–150ms”.

### 4. Instalează dependențele
```powershell
pip install -e .
pip install faster-whisper
```

### 4b. Diacriticele în consola Windows
Scripturile video-use afișează săgeți și diacritice; consola Windows se oprește cu eroare la ele.
Setează o dată pentru totdeauna (apoi redeschide terminalul):
```powershell
setx PYTHONIOENCODING utf-8
```

### 5. FFmpeg
```powershell
if (!(Get-Command ffmpeg -ErrorAction SilentlyContinue)) { winget install --id Gyan.FFmpeg -e }
```
După instalare, închide și redeschide terminalul, ca să fie găsit `ffmpeg`.

### 6. Înregistrează skill-ul la Claude Code
```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude\skills" | Out-Null
cmd /c mklink /J "%USERPROFILE%\.claude\skills\video-use" "%USERPROFILE%\Developer\video-use"
```

### 7. Fișa de stil
Pentru RESET, fișa e deja completată și confirmată: `STIL_BRAND_RESET.md` (de lângă acest document,
copie a `projects/raluca-maria-reset/editare_video/STIL_BRAND_RESET.md` din Newsletter). Copiaz-o în
folderul de proiecte video. Pentru alt brand, pornește de la șablonul `STIL_BRAND.md`.

### 8. Verificare pe un clip real
Pe un clip scurt (1-2 minute):
```powershell
python helpers\transcribe.py "CALE\catre\clip.mp4" --language ro
python helpers\pack_transcripts.py --edit-dir "CALE\catre\edit"
```
Merge dacă apare `takes_packed.md` cu fraze și timpi, iar „ăă”-urile apar ca `(ăă)`.
Prima rulare descarcă modelul Whisper `small` (~500 MB), o singură dată.

## Dacă transcrierea iese prea imprecisă
Încearcă un model mai mare: `--model medium` (~2 GB RAM). Sau setează o dată pentru totdeauna:
```powershell
setx WHISPER_MODEL medium
```
`large-v3` e cel mai precis, dar pe laptopul cu 8 GB RAM merge doar dacă nimic altceva greu nu rulează.
