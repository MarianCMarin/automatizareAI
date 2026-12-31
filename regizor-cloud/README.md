# Cloudul Regizor

Telefon (Regizor, 📦 Lot) → cloud → Marian aprobă pe telefon → agentul din Visual Code → coada programatorului Dirijor → Facebook / TikTok / YouTube.

- `worker.js`, `wrangler.toml`: cloudul (Cloudflare Worker + R2) la `cloud.dirijorai.com`.
- `agent/`: ce rulează pe laptop, în proiectul Dirijor.
- `test/`: `node --test test/worker.test.mjs` (cere `npm i miniflare@4`), `python -m unittest test/test_agent.py`.

Două chei. Cea de telefon urcă, aprobă și șterge. Cea de agent vede, preia doar ce e aprobat și raportează; nu poate aproba. Linkurile video conțin un cod imposibil de ghicit, dar oricine are linkul vede videoul (rețelele au nevoie de asta).

Cloudul e și arhivă: varianta finală a videourilor publicate rămâne până o șterge Marian de pe telefon. Curățenia zilnică scoate doar randarea brută a celor publicate (după 7 zile), respinsele (după 7 zile) și urcările neterminate. O a doua copie stă în `regizor/videouri/` pe laptop: nu o șterge.

## Instalare (o face agentul de pe laptop)

Pornirea cloudului și a programatorului sunt acțiuni de tip `deploy`: trec prin `operare/registru.py`.

1. Marian activează R2 în contul Cloudflare al dirijorai.com (cere card; verifică pe pagina lor limita gratuită curentă).
2. În acest folder: `npx wrangler login`, `npx wrangler r2 bucket create regizor-videouri`, `npx wrangler deploy`.
3. Generează două chei diferite, de câte 32 de octeți aleatori. Pune-le cu `npx wrangler secret put PHONE_KEY` și `AGENT_KEY`, iar pe cea de agent și cu `python operare/secrete.py pune REGIZOR_AGENT_KEY`. Cheile nu apar în chat, în jurnale sau în git. Cheia de telefon ajunge la Marian fără să treacă prin chat.
4. Copiază `agent/` în `projects/automatizare-ai-linkedin/regizor/`. În `.gitignore`: `regizor/videouri/`, `regizor/rulari.log`, `regizor/.lock`. Are nevoie de `ffmpeg` și de pachetul Python `tzdata`.
5. Programatorul (`social_scheduler`, S-0005): foaia Google cu taburile din README-ul lui, `SOCIAL_SHEET_ID` în managerul de secrete, cheile în Secret Manager, `FACEBOOK_DAILY_CAP=3`, jobul Facebook la `0 9,13,18 * * *`. Orele din joburi, plafoanele și `agent/reguli.json` trebuie să spună același lucru.
6. Probă cu un singur video: `ia`, `programeaza ID --proba`, apoi `programeaza ID`. După ce s-a publicat corect, task Windows `Dirijor-Regizor` la 30 de minute, cu `ruleaza_regizor.ps1`, ascuns.

TikTok pornește (`activ: true`) după încălzirea contului și după ce `cloud.dirijorai.com` e verificat în portalul TikTok (`TIKTOK_MEDIA_PREFIX=https://cloud.dirijorai.com/m/`). YouTube pornește după auditul API; până atunci ar urca privat.
