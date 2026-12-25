# 25.12.2026 - Editare video: instalare pe laptop, fișa de stil RESET, regie

Continuare după `2026-12-24_editare_video_claude_gratuit.md`.

## Ce s-a întâmplat pe laptop
- Claude de pe laptop a instalat varianta gratuită după `tools/video-use-gratuit/INSTALARE.md`.
  Prima dată s-a oprit la jumătate: sistemul de siguranță a blocat o comandă care modifica `SKILL.md`
  și instala pachete în același timp. Marian a aprobat apoi pașii unul câte unul.
- **Transcrierea gratuită merge:** un clip RESET de 67 s a fost transcris în 20 s, 228 de cuvinte,
  fără cheie. A avut câteva cuvinte greșite (model `small`), așa că s-a cerut reluarea cu `--model medium`.
- Reparații:
  - afișarea diacriticelor în consola Windows (`transcribe.py` + pasul 4b, `PYTHONIOENCODING`);
  - sesiunea de pe laptop a reparat faptul că „a”, „e”, „m” singure erau luate drept ezitări
    (commit-ul ei e pe același branch).

## Fișa de stil RESET
- Completată din ce exista deja în Newsletter (`config/brand.yaml`, `estilo_editare.md`), confirmată de Marian:
  - **fără logo**;
  - **font Coolvetica** (cel din video);
  - **subtitrări întregi**, cu margine sigură în stânga și în dreapta;
  - **muzica la 0,35**, ca până acum.
- Salvată în **Newsletter, în master** (pull request #4, fuzionat):
  `projects/raluca-maria-reset/editare_video/STIL_BRAND_RESET.md`.
  Are o copie și aici: `tools/video-use-gratuit/STIL_BRAND_RESET.md`, la cererea lui Marian.
  Dacă se modifică, se schimbă în ambele locuri.

## Direcția nouă (Marian): regie, nu tehnică
- Claude lucrează ca **scenarist, scenograf și regizor**: vorbește în scene (ce vede omul și când),
  nu în fișiere și comenzi.
- **Raluca nu stă tot timpul în cadru.** Când ideea o cere, ecranul plin îi ia locul: harta,
  pașii 1-2-3-4, lista. Ea revine pentru emoție și final. Dinamica vine din alternanța om → idee → om.
- Limbajul vizual exista deja în Newsletter (`workflows/video_style_references.md`, R1-R8, și
  `editare_video/context.md`) și a fost adus în fișa de stil.

## Concluzia despre unelte
- Departamentul de editare RESET din Newsletter e deja mai avansat decât fluxul din video: transcriere
  gratuită locală, regizor vizual, reguli de regie, verificări. **El rămâne unealta de lucru.**
- Din video se iau doar:
  1. scenariul aprobat scenă cu scenă înainte de tăiere;
  2. o modificare refăcută doar pe bucata ei;
  3. totul prin conversație.

## Trimis departamentului
- Regulile și locul fișei de stil au fost trimise de această sesiune în cele două chaturi de pe laptop:
  **„Automatizare afaceri”** și **„Reels RESET din PREDARE”**. Ultimul îl aștepta pe Marian cu întrebarea
  „E bun ca model?” și i s-a cerut să verifice modelul față de regulile noi.
- Pentru asta, Marian a permis acestei sesiuni accesul la celelalte sesiuni ale lui; de acum sesiunea
  merge doar de pe dispozitivele lui de încredere.

## Rămas deschis
- Pull request #2 (aici, automatizareAI) e deschis; o verificare automată se uită la el pe 25.12 la 23:35, ora României.
- Pe laptop: `git pull` în Newsletter, ca fișa din master să se vadă și local.
- Primul reel RESET pe noul mod de lucru: întâi scenariul, scenă cu scenă, în chatul de pe laptop.
