# Harta repository-ului automatizareAI

Citește asta la începutul fiecărei sesiuni. Detaliile fiecărui proiect stau în fișierul lui de predare: citește-l înainte să lucrezi pe proiectul respectiv.

## Proiecte

| Folder | Ce este | Citește întâi |
|---|---|---|
| `editor/` | Regizor: aplicația de telefon pentru montaj video Dirijor | codul din `editor/js/` (auto.js, dirijor.js, styles.js) |
| `regizor-cloud/` | cloudul pentru videourile din Regizor (cloud.dirijorai.com) și agentul de pe laptop | `regizor-cloud/README.md` |
| `trading/` | Crypto AI: semnale pe futures, doar pe hârtie | `trading/PREDARE.md` |
| `radar/` | Radar: aplicația de telefon cu cereri și discuții de pe Facebook | `radar/PREDARE.md` |
| `radar-cloud/` | cloudul Radar (radar.dirijorai.com) și agentul de pe laptop care caută pe Facebook | `radar-cloud/README.md` |
| pagini `.html` din rădăcină, `harta/` | redirecționări vechi spre site-ul Dirijor | nimic de lucrat |

Aplicațiile se servesc prin GitHub Pages la `mariancmarin.github.io/automatizareAI/<folder>/`.

## Reguli de bază

- **Laptopul e altceva decât `main`.** Pe laptop rulează o versiune a agentului Regizor cu lucruri care nu sunt în `main`. Nu face deploy din `main` și nu cere să fie copiat `main` peste laptop: s-ar pierde.
- **O sesiune din cloud nu vede laptopul.** Ce e doar acolo se află numai dacă Marian spune sau trimite. Nu presupune.
- **Fără chei sau parole în repo.** Repo-ul e public.
- **Crypto AI:** fără bani reali fără decizia lui Marian, fără execuție automată, levier maxim x5, doar futures (nu spot). Restul regulilor sunt în `trading/PREDARE.md`.
- **O singură soluție, nu multe variante.** Verifică înainte de a propune; nu trimite runde de variante.
- **Marian face merge la PR-uri.** Lucrezi pe ramura sesiunii și deschizi PR.

## Când scoți o versiune nouă

- **Regizor:** crești `VERSION_TAG` în `editor/js/app.js` și `CACHE` în `editor/sw.js`, împreună.
- **Crypto AI:** `CACHE` în `trading/sw.js` și `trading/version.txt`.
- **Radar:** `CACHE` în `radar/sw.js`.
- După merge, GitHub Pages poate servi versiunea veche încă ~10 minute: spune-i lui Marian să aștepte, să redeschidă aplicația și să verifice versiunea.

## Fișierul ăsta

Ține-l scurt: doar harta și regulile care se aplică peste tot. Starea proiectelor (ce s-a făcut, ce urmează) se scrie în fișierul de predare al proiectului, nu aici.
