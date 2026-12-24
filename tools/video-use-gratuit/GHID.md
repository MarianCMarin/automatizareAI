# Ghid: editare video cu Claude, pas cu pas (varianta gratuită, îmbunătățită)

Pornește de la videoclipul „How To Fully Automate Video Editing with Claude Code” (Zinho Automates).
Pașii sunt aceiași. Diferențele față de video sunt marcate cu **Îmbunătățit**.

| În video | La noi |
|---|---|
| ElevenLabs Scribe (plătit, cu cheie) | Whisper pe laptop: gratuit, fără cont, fără limită |
| Gustul îl spui în chat de fiecare dată | Îl scrii o dată în `STIL_BRAND.md` |
| „Ăă”-urile le prinde Scribe | Whisper e ajutat să le păstreze și le marchează `(ăă)` |
| Nimic despre laptop slab | O singură transcriere o dată, fără blocaje |

---

## Pasul 0. Instalarea (o singură dată, ~15 minute)
Pe laptop, în Claude Code, scrii:
> Instalează-mi editarea video după instrucțiunile de aici: https://github.com/MarianCMarin/automatizareAI/blob/claude/eager-euler-00pumv/tools/video-use-gratuit/INSTALARE.md

Claude instalează video-use, FFmpeg și transcrierea gratuită, apoi îți spune că e gata.

## Pasul 1. Fișa de stil (o singură dată pe brand)
> Completează cu mine STIL_BRAND.md pentru RESET. Întreabă-mă pe rând.

**Îmbunătățit:** în video, a doua trecere („fă-l portocaliu, încetinește”) se repetă la fiecare clip.
Aici o scrii o dată și prima trecere iese direct în stilul tău.

## Pasul 2. Tăierea brută
1. Pui clipul brut într-un folder de proiect, de exemplu `E:\Video\2026-12-27_reel_reset\`.
2. Deschizi Claude Code în folderul acela și scrii:
> Proiect nou pentru clipul ăsta. Citește STIL_BRAND.md și fă o tăiere brută. Arată-mi planul înainte să tai.

3. Claude transcrie, găsește pauzele, „ăă”-urile, începuturile greșite și frazele repetate.
4. **Îți arată planul de tăieturi și așteaptă.** Citești și aprobi sau corectezi.
5. Corecturi doar prin vorbe:
> Ai lăsat un „deci” la începutul frazei a treia, taie-l.
> Păstrează gluma de la minutul 1, chiar dacă e lungă.

6. **Blochezi tăietura:**
> Tăietura e bună, o blocăm. Nu o mai modifica de acum.

## Pasul 3. Grafica animată
1. **Chat nou** (ca în video, ca să fie curat).
2. Scrii:
> Planifică o grafică animată pentru fiecare segment, după STIL_BRAND.md, apoi construiește-le.

3. Prima trecere: ~80% bună. A doua trecere, doar ce e diferit de fișa de stil:
> Grafica de la minutul 2 e prea rapidă, încetinește-o.

4. Se refac doar bucățile modificate, nu tot video-ul.

**Îmbunătățit:** dacă la a doua trecere ceri ceva ce vrei mereu, spune:
> Adaugă asta în STIL_BRAND.md.
Data viitoare nu mai trebuie cerut.

## Pasul 4. Subtitrări
> Adaugă subtitrări din transcrierea existentă, după STIL_BRAND.md.

Nu se transcrie din nou, se folosește ce există.

## Pasul 5. Muzică
> Pune melodia [nume fișier] sub voce, la nivelul din STIL_BRAND.md.

## Pasul 6. Export
> Exportă video-ul final.

Copia finală merge în Descărcări. Proiectul rămâne în folder, gata de modificat a doua zi.

---

## Regulile de aur (din video)
1. **Planul înainte de tăiere.** Nimic nu se randează fără aprobarea ta.
2. **Tăietura se blochează înainte de grafică.**
3. **Chat nou pentru grafică.**
4. **Corecturile se fac prin vorbe**, nu în editor.
5. **Un video o dată pe laptop** (regula noastră, pentru laptopul cu 8 GB RAM).

## Limite cinstite
- Whisper e puțin mai puțin precis decât ElevenLabs la timpi (cu 50-150 ms față de 50-100 ms).
  Skill-ul pune oricum o mică margine la fiecare tăietură, deci nu se aude.
- Unele „ăă”-uri foarte scurte pot scăpa. Le prinzi la verificarea planului.
- Dacă textul iese greșit pe un clip, rulează cu un model mai mare: „Șterge transcrierea clipului ăsta și refă-o cu modelul medium.” (Transcrierile existente se refolosesc, de aceea trebuie șterse întâi.)
