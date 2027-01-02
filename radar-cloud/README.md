# Radar Facebook: laptop → cloud → telefon

Agentul de pe laptop caută pe Facebook (profilul personal al lui Marian) grupuri din România și postări în care cineva cere un serviciu cu AI sau editare video, scrie comentariul și trimite lista. Marian o vede în aplicația `radar/`, apasă „Copiază și deschide”, lipește și trimite el.

- `worker.js`, `wrangler.toml`: cloudul la `radar.dirijorai.com` (Cloudflare Worker + R2), separat de cel al Regizorului.
- `agent/`: programul de pe laptop. `config.json` are căutările și limitele, `prompt.md` regulile comentariului.
- `test/`: `node --test test/worker.test.mjs` (cere `npm i miniflare@4`), `python test/test_agent.py`.

Cheile sunt cele de la Regizor (`PHONE_KEY`, `AGENT_KEY`): Radar le verifică prin `regizor-cloud`, nu le păstrează. Telefonul are deja cheia, pentru că aplicațiile sunt pe aceeași adresă.

## Reguli
- Agentul doar citește. Nu comentează, nu cere intrarea în grupuri, nu trimite mesaje.
- Grupurile publice se citesc fără a fi membru. Cele private, doar după „Am intrat” din aplicație.
- Cel mult 24 de pagini pe rulare, de două ori pe zi. La logare, verificare sau limitare se oprește până a doua zi și anunță pe telefon. Nu se ocolește.
- Postările pleacă din cloud după 14 zile. `date/`, `rulari.log` și `ProfilChrome/` nu intră în git.
- Citirea automată e împotriva regulilor Facebook și poate duce la restricții pe cont; limitele scad riscul, nu îl elimină.

## Instalare (o face agentul de pe laptop)
Nu atinge `regizor-cloud` și nici radarul vechi (`radar_comentarii`). Deploy-ul trece prin `operare/registru.py`.

1. În acest folder: `npx wrangler r2 bucket create radar-liste`, apoi `npx wrangler deploy`. Contul Cloudflare e cel al dirijorai.com.
2. Copiază `agent/` în `projects/automatizare-ai-linkedin/radar_facebook/`. În `.gitignore`: `radar_facebook/date/`, `radar_facebook/ProfilChrome/`, `radar_facebook/rulari.log`, `radar_facebook/.lock`.
3. `python radar_fb.py verifica` trebuie să spună `rol: agent`.
4. Contul: variabila de utilizator `RADAR_PROFIL` = calea profilului `ProfilChrome_Dirijor_radar`, unde Marian e deja logat. Dacă nu mai e logat, `python radar_fb.py logare` și intră el.
5. `python radar_fb.py proba`, apoi citește `date/proba.json`. **Citirea paginilor Facebook a fost testată doar pe date construite, nu pe Facebook real.** Dacă găsește 0 postări sau 0 grupuri, se potrivesc `postari_din` / `grupuri_din`; radarul vechi are un extractor care merge.
6. `python radar_fb.py ruleaza`, apoi task Windows `Dirijor-Radar-Facebook` la 10:10 și 18:10, cu `ruleaza_radar.ps1`, ascuns. Nu la 09:30, când radarul vechi folosește același profil Chrome.
