# dirijor.ai: import automat de video din telefon

**Bagi cablul și gata.** Tool-ul vede telefonul conectat și copiază toate clipurile
**noi** la calitatea originală într-un folder „inbox”. Apoi pornește singur
agentul de editare.

```
telefon ──USB──▶ laptop
                   │  dirijor_import.py (merge permanent în fundal)
                   ▼
   ~/dirijor-video/inbox/2026-12-14_1530_Pixel-8/
        RAW/20261214_101502_VID_0012.mp4
        RAW/20261214_112033_VID_0013.mp4
        manifest.json        ◀── agentul citește de aici ce are de editat
        agent.log            ◀── ce a făcut agentul
                   │
                   ▼
        agentul AI de editare pornește automat
```

- Merge cu **Android** și **iPhone**, pe **Windows**, **Mac** și Linux.
- Nu copiază nimic de două ori: ține minte ce a importat deja.
- Copiază doar video, fără poze.
- Verifică dimensiunea fiecărui fișier după copiere. Dacă scoți cablul la jumătate,
  clipul neterminat se reia la următoarea conectare.
- **Nu șterge nimic de pe telefon.**
- La prima conectare a unui telefon copiază doar clipurile din ultimele 14 zile,
  ca să nu tragă toată arhiva. Valoarea se schimbă în `first_run_max_age_days`.

---

## Instalare (o singură dată, cam 10 minute)

### 1. Python
Instalează Python 3.10 sau mai nou de pe python.org.
Pe Windows bifează **„Add Python to PATH”** la instalare.

### 2a. Dacă ai Android
1. Instalează **Android Platform Tools** (conține `adb`):
   - Windows: descarcă „SDK Platform-Tools for Windows” de pe developer.android.com,
     dezarhivează în `C:\platform-tools` și adaugă folderul în PATH.
     Sau, mai simplu: `winget install Google.PlatformTools`.
   - Mac: `brew install android-platform-tools`
2. Pe telefon activezi **USB debugging**:
   - Setări → Despre telefon → apeși de 7 ori pe **Build number / Număr versiune**.
   - Setări → Sistem → **Opțiuni dezvoltator** → activezi **Depanare USB**.
3. La prima conectare, telefonul întreabă „Permiți depanarea USB?”.
   Bifezi **„Permite întotdeauna de pe acest computer”** și apeși **Permite**.

### 2b. Dacă ai iPhone
1. Pe **Windows** instalează **Apple Devices** (sau iTunes) din Microsoft Store.
   Aduce driverul de iPhone. Pe Mac nu e nevoie de nimic.
2. În folderul acesta rulezi:
   ```
   pip install -r requirements.txt
   ```
3. La prima conectare, iPhone-ul întreabă **„Ai încredere în acest computer?”**.
   Deblochezi telefonul, apeși **Ai încredere** și introduci codul.
4. Important: dacă ai iCloud Photos cu **„Optimizează stocarea iPhone-ului”**,
   originalele clipurilor vechi pot fi doar în cloud. Clipurile proaspăt filmate
   sunt pe telefon, deci nu e o problemă pentru fluxul zilnic.

### 3. Configurare
Copiezi `config.example.json` cu numele `config.json` și modifici:
- `inbox_dir`: unde ajung clipurile.
- `after_import_command`: comanda care pornește **agentul tău de editare**.
  `{folder}` se înlocuiește cu folderul nou. Comanda rulează din acel folder și
  primește și variabila de mediu `DIRIJOR_IMPORT_FOLDER`. Exemplul din fișier
  pornește Claude Code. Pune aici comanda agentului tău, oricare ar fi el.
  Dacă lași gol, tool-ul doar copiază clipurile.

### 4. Test
Bagi telefonul și rulezi:
```
python dirijor_import.py status
```
Trebuie să vezi ceva de genul: `Pixel 8 (android): 230 clipuri, 4 neimportate inca`.

---

## Folosire zilnică

Pornești o dată **`pornire-windows.bat`** (Windows) sau **`pornire-mac.command`**
(Mac). Fereastra rămâne deschisă și așteaptă. De acum:

> **bagi cablul → aștepți „GATA … Poți scoate cablul” → scoți cablul.**

Ca să pornească singur la deschiderea laptopului:
- **Windows:** `Win + R`, scrii `shell:startup`, Enter, apoi pui acolo o scurtătură
  către `pornire-windows.bat`.
- **Mac:** Setări sistem → General → **Elemente de autentificare** (Login Items) → `+`,
  apoi alegi `pornire-mac.command`.

Telefonul trebuie să fie **deblocat** când îl conectezi, cel puțin la început.
Pe iPhone e obligatoriu de fiecare dată.

## Ce primește agentul de editare
Fiecare import e un folder separat, cu un `manifest.json`:
```json
{
  "creat": "2026-12-14T15:30:02",
  "telefon": "Pixel 8",
  "status": "gata_pentru_editare",
  "clipuri": [
    {"fisier": "RAW/20261214_101502_VID_0012.mp4", "original": "/sdcard/DCIM/Camera/VID_0012.mp4",
     "filmat": "2026-12-14T10:15:02", "bytes": 48213344}
  ]
}
```
Agentul poate porni automat prin `after_import_command` sau poate verifica singur
folderul inbox după foldere cu `"status": "gata_pentru_editare"`.

## Probleme frecvente
| Mesaj | Ce faci |
|---|---|
| `'adb' nu e instalat` | Pasul 2a.1. Dacă ai iPhone, ignori mesajul. |
| `telefonul nu a acceptat inca acest laptop` | Deblochezi telefonul și apeși **Permite**. |
| `nu pot citi iPhone-ul` | Deblochezi iPhone-ul și apeși **Ai încredere**. |
| Nu apare niciun telefon | Încearcă alt cablu. Unele cabluri sunt doar de încărcare. |

## Teste (pentru dezvoltare)
```
python -m unittest discover -s tests
```
Testele simulează un telefon Android, deci nu e nevoie de unul real.
