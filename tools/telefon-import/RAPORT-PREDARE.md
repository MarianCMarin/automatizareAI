# Raport de predare: import automat video din telefon (dirijor.ai)

**Pentru:** agentul care preia fluxul de editare video dirijor.ai
**Data:** 2026-12-14
**Repo:** `MarianCMarin/automatizareAI`, ramura `claude/charming-darwin-bvwrga`
**PR:** https://github.com/MarianCMarin/automatizareAI/pull/1 (draft, nemerge-uit)
**Cod:** `tools/telefon-import/`

---

## 1. Ce a cerut Marian

> „Eu doar să bag cablul în laptop și să intre un agent în telefonul meu și să facă toate lucrurile acestea.”

Contextul:
- Editarea video pentru brandul **dirijor.ai** o face un **agent AI care rulează pe laptop**,
  nu un om.
- Marian vrea zero pași manuali: conectează telefonul prin USB, clipurile ajung la agent,
  iar agentul editează.

## 2. Ce s-a construit

Un script Python, `dirijor_import.py`, care rulează permanent pe laptop:

```
telefon ──USB──▶ laptop
   dirijor_import.py watch   (verifică la fiecare 3 s dacă e conectat un telefon)
        │ 1. detectează telefonul (Android prin adb, iPhone prin pymobiledevice3)
        │ 2. listează clipurile video de pe telefon
        │ 3. le filtrează pe cele deja importate (.importate.json)
        │ 4. copiază clipurile noi (fișier .part → verificare mărime → redenumire)
        │ 5. scrie manifest.json
        │ 6. pornește agentul de editare (after_import_command)
        ▼
~/dirijor-video/inbox/<AAAA-LL-ZZ_HHMM>_<NumeTelefon>/
     RAW/<AAAALLZZ_HHMMSS>_<nume_original>
     manifest.json
     agent.log   (ce a scris agentul la ieșire, stdout și stderr)
```

### Fișiere

| Fișier | Rol |
|---|---|
| `dirijor_import.py` | Tool-ul complet. Comenzi: `watch` (implicit), `once`, `status`. Folosește doar biblioteca standard Python 3.10+, plus `pymobiledevice3`, opțional, pentru iPhone. |
| `config.example.json` | Exemplu de configurare. Se copiază ca `config.json`, care e în `.gitignore`. |
| `requirements.txt` | `pymobiledevice3>=11.77`, necesar doar pentru iPhone. |
| `pornire-windows.bat` / `pornire-mac.command` | Lansatoare pentru `watch`, de pus la pornirea sistemului. |
| `README.md` | Instrucțiuni de instalare și folosire pentru Marian, în română. |
| `tests/test_import.py` | 3 teste cu un `adb` simulat, fără telefon real. |

### Configurare (`config.json`)

| Cheie | Implicit | Sens |
|---|---|---|
| `inbox_dir` | `~/dirijor-video/inbox` | Unde ajung importurile. |
| `video_extensions` | `.mp4 .mov .m4v .3gp .mkv .webm` | Ce fișiere sunt considerate video. |
| `android_paths` | `/sdcard/DCIM`, `/sdcard/Movies`, `/sdcard/Pictures` | Unde caută pe Android. Folderele ascunse sunt excluse. |
| `first_run_max_age_days` | `14` | La prima conectare a unui telefon, clipurile mai vechi sunt marcate ca văzute și **nu** se copiază. `null` copiază tot. |
| `after_import_command` | `""` | Comanda care pornește agentul. `{folder}` se înlocuiește cu calea importului. Comanda rulează cu `cwd` setat la acel folder și primește variabila de mediu `DIRIJOR_IMPORT_FOLDER`. Pornește în fundal, cu `shell=True`. |
| `poll_seconds` | `3` | Intervalul de verificare în modul `watch`. |

## 3. Contractul cu agentul de editare (important pentru tine)

La fiecare import apare un folder **nou și unic**. Dacă două importuri au loc în același minut,
al doilea primește sufixul `_2`, `_3` și așa mai departe. Fișierul `manifest.json` arată așa:

```json
{
  "creat": "2026-12-14T15:30:02",
  "telefon": "Pixel 8",
  "tip": "android",
  "status": "gata_pentru_editare",
  "clipuri": [
    {
      "fisier": "RAW/20261214_101502_VID_0012.mp4",
      "original": "/sdcard/DCIM/Camera/VID_0012.mp4",
      "filmat": "2026-12-14T10:15:02",
      "bytes": 48213344
    }
  ]
}
```

- `manifest.json` se scrie **doar la final**, după ce toate copierile s-au încheiat.
  Un folder fără manifest înseamnă că importul e încă în curs sau a eșuat. Nu îl atinge.
- În `clipuri` apar doar fișierele copiate și verificate.
- Ora din `filmat` vine din momentul ultimei modificări a fișierului pe telefon.
  De obicei e ora filmării.
- Tool-ul **nu** mai modifică `status` după ce pornește agentul. Recomandare: agentul
  să-l actualizeze el (de exemplu `in_editare`, apoi `editat`) și să pună rezultatele
  în `EDITAT/` în același folder. Așa poate găsi singur ce a rămas neprocesat, prin
  `status == "gata_pentru_editare"`.
- Pornire automată: prin `after_import_command`. Alternativ, agentul poate verifica
  periodic `inbox_dir`.

## 4. Comportament și garanții

- **Nu șterge nimic de pe telefon**, intenționat. Pe iPhone, ștergerea prin AFC poate
  strica biblioteca Photos.
- **Nu copiază nimic de două ori.** Starea e în `<inbox_dir>/.importate.json`, pe chei
  `id_telefon → cale → "mărime:mtime"`. Dacă un clip se schimbă pe telefon, se reimportă.
- **E sigur la deconectare.** Copierea merge în `.part`, se verifică mărimea, apoi se
  redenumește. Starea se salvează după fiecare clip, deci un clip eșuat se reia la
  următoarea conectare.
- **În modul `watch`**, un telefon e importat o dată per conectare. După ce e scos și
  conectat din nou, se verifică iar.
- **Probleme de acces** (Android neautorizat, iPhone blocat sau fără „Trust”): se afișează
  un mesaj în română și se reîncearcă la câteva secunde, până acceptă utilizatorul.

## 5. Ce e testat și ce NU

**Testat (trece):** `python -m unittest discover -s tools/telefon-import/tests`. Testele acoperă:
- fluxul complet pe Android simulat: filtrarea extensiilor, excluderea folderelor ascunse,
  regula de 14 zile, manifestul, pornirea agentului și transmiterea folderului;
- reconectarea fără clipuri noi;
- importul doar al clipului nou;
- telefonul neautorizat;
- parsarea căilor cu caractere speciale.

**NU e testat:**
- **Niciun telefon real**, nici Android, nici iPhone.
- Partea de **iPhone** e scrisă pe API-ul asincron din `pymobiledevice3` 11.77. API-ul a
  fost verificat doar prin inspectarea bibliotecii, nu pe un dispozitiv.
  **Primul lucru de verificat** e `python dirijor_import.py status` cu iPhone-ul conectat.
- Windows și Mac. Dezvoltarea și testele s-au făcut pe Linux.

## 6. Limitări cunoscute / de urmărit

1. **iPhone pe Windows** are nevoie de driverul Apple: aplicația „Apple Devices” sau iTunes.
2. **iCloud „Optimizează stocarea”:** clipurile vechi pot exista doar în cloud și nu vor fi
   găsite. Clipurile proaspăt filmate sunt pe telefon.
3. **Android** are nevoie de „Depanare USB” activată o dată. Modul MTP, fără adb, nu e suportat.
4. Pe Android, `/sdcard/Movies` și `/sdcard/Pictures` pot conține și înregistrări de ecran
   sau clipuri salvate din alte aplicații. Dacă nu sunt dorite, se scot din `android_paths`.
5. Pe iPhone, fiecare `pull` deschide o sesiune nouă. Merge corect, dar e puțin mai lent
   la multe clipuri. Se poate optimiza dacă devine o problemă.
6. Tool-ul nu urmărește dacă agentul a reușit sau nu. Vezi `agent.log` și secțiunea 3.
7. `after_import_command` rulează prin shell. Config-ul trebuie să rămână local și de încredere.

## 7. Ce lipsește ca să fie complet (întrebări deschise către Marian)

1. **Comanda exactă a agentului de editare**, pentru `after_import_command`. Exemplul pus
   folosește Claude Code (`claude -p "..."`).
2. **Tipul telefonului:** iPhone sau Android.
3. **Sistemul laptopului:** Windows sau Mac.

## 8. Pași următori recomandați

1. Instalare pe laptop după `README.md`, apoi `status` cu telefonul conectat.
2. Primul import real cu `once`, apoi verificarea folderului și a `manifest.json`.
3. Setarea `after_import_command` cu agentul real și un test cap-coadă.
4. Punerea `pornire-*.bat` sau `pornire-*.command` la pornirea sistemului.
5. Merge pentru PR #1 după ce merge pe hardware real.
