# Crypto AI: unde am rămas (predare pentru un chat nou)

Aplicația: https://mariancmarin.github.io/automatizareAI/trading/ (PWA pe telefon). Codul e în `trading/` și e versiunea **v29**.

## Ce face aplicația
- **Acasă:** sus, poziția reală a lui Marian din Pionex, citită automat dacă e legat cloudul (`js/live.js`), altfel trecută de mână (`js/mine.js`); sub ea, semnalul aplicației (INTRĂ LONG, ȚINE, IEȘI sau AȘTEAPTĂ) pentru 9 monede, după regula Donchian 100 pe 4h, doar LONG, pe hârtie.
- **Grafic:** cu intrarea, stopul și ținta poziției reale.
- **Setări:** notificările. Rezultatele pe hârtie, semnalele vechi v5, Rapid și testele sunt sub „Pentru detalii”.
- **Regulile vechi (pilot v5), doar în Avansat:**
  - trend după EMA200;
  - RSI14 care trece prin 40/60, confirmat de MACD;
  - stop la 1% dincolo de lumânarea semnalului;
  - 50% închis parțial la 0,75R, apoi stopul mutat la intrare (breakeven), apoi stop care urmărește prețul la 1R.
- **Auto-trade:** tranzacționare pe hârtie, cu un traseu pe 1h (cel principal) și un experiment pe 15m.

## Reguli stabilite cu Marian (nu se încalcă)
- **Bani:** bani reali doar cu decizia explicită a lui Marian. Partea „Bani reali” rămâne blocată și doar informativă.
- **Fără execuție automată pe bursă.**
- **Chei:** nicio cheie API sau parolă în aplicație ori în repo (repo-ul e public). Pe orice cheie Pionex, retragerea trebuie dezactivată.
- **Laptopul:** nu se pornește nimic pe el și nu se trimit de acolo chei, parole sau fișiere `.env`.
- **Costuri:** fără semnale sau abonamente plătite (cost zero).
- **Levier:** maxim x5.
- **Butoane respinse:** fără butonul „ce ar fi făcut în ultimele 10 zile”. Marian a spus nu.
- **Schimbări de strategie:** o singură regulă schimbată odată. Istoricul utilizatorului nu se resetează.
- **Rezultate:** niciun rezultat nu se prezintă ca profitabil fără costuri reale sau pe un eșantion prea mic.

## Planul (comanda din ChatGPT, 5 etape)
1. **Simulare realistă.** ✅ Făcută în v14:
   - intrare la deschiderea lumânării următoare;
   - gap peste stop;
   - comisioane pe valoarea notională;
   - slippage în 3 scenarii;
   - funding la 8 ore (verificat pe Pionex);
   - DATE INSUFICIENTE când datele lipsesc.
2. **Statistică cinstită.** ✅ Făcută în v15:
   - cont simulat cu sold;
   - medie pe tranzacție în USDT și în R;
   - profit factor;
   - scădere maximă;
   - EȘANTION INSUFICIENT sub 20 de tranzacții;
   - Monte Carlo pe blocuri;
   - comision maker 0,02% / taker 0,05%.
3. **Testare walk-forward.** ✅ Făcută în v16 (`js/walkforward.js`, panoul din Auto-trade, pista 1h):
   - 12 luni de 1h de la Binance, plus funding istoric;
   - antrenare 90 de zile, test pe următoarele 30, pas de 30 de zile (8 luni de test);
   - candidatul se alege pe antrenare (cea mai bună medie în R, minimum 20 de tranzacții), altfel rămâne baza;
   - se raportează doar lunile de test; poarta rămâne blocată și doar informativă;
   - **Primul rezultat pe date reale** (rulat de Marian pe 30.12.2026; x2, marjă 30, sold 30, scenariu de bază, 04.01–30.12.2026):
     - 335 de tranzacții în 8 luni de test, cu media −0,16 R (net −56,62 USDT);
     - doar 1 lună din 8 pe plus;
     - Monte Carlo între −0,26 și −0,05 R, deci tot sub zero;
     - pe antrenare media era −0,09 R;
     - optimist −0,13 R, stresat −0,26 R.
     Concluzie: regulile v5 pierd pe 1h după costuri, iar asta nu e ghinion. Orice variantă din Etapa 4 trebuie să bată acest −0,16 R pe lunile de test.
4. **Variante A–G, testate separat față de bază.** ✅ Făcută în v18. Fiecare variantă schimbă o regulă:
   - A volatilitate;
   - B sesiuni 07–20 UTC;
   - C parțial la 1R;
   - D trailing 2R;
   - E stop 0,5%;
   - F pantă EMA200;
   - G interval 4h.

   Toate se măsoară pe aceleași luni de test. „Trece” = peste bază, Monte Carlo tot peste zero și minimum 20 de tranzacții. Se arată și alegerea walk-forward între toți candidații. Regulile live rămân v5 până decide Marian.

   **Primul rezultat pe date reale** (30.12.2026; x2, marjă 30 USDT; 8 monede, fără SOL, al cărei istoric n-a putut fi citit atunci). **Nicio variantă nu trece.**

   | | Varianta | Medie | Net | Monte Carlo 90% |
   | --- | --- | --- | --- | --- |
   | – | Baza v5 | −0,14 R | −49,72 USDT | −0,24 … −0,04 |
   | A | Filtru de volatilitate | −0,08 R | −14,00 USDT | −0,27 … 0,10 |
   | B | Sesiuni | −0,21 R | −45,53 USDT | −0,33 … −0,09 |
   | C | Țintă parțială 1R | −0,13 R | −41,02 USDT | −0,25 … −0,02 |
   | D | Trailing 2R | −0,15 R | −52,04 USDT | −0,26 … −0,03 |
   | E | Stop mai strâns | −0,19 R | −54,64 USDT | −0,29 … −0,09 |
   | F | Trend mai strict | −0,15 R | −50,50 USDT | −0,25 … −0,05 |
   | G | Interval 4h | −0,06 R | +4,10 USDT | −0,24 … 0,13 |

   - **Cele mai bune:** A (95 de tranzacții; peste bază în 7 luni din 8) și G (87 de tranzacții; singura cu net pe plus).
   - **Alegerea walk-forward între toți candidații:** −0,08 R.
   - **Concluzie:** mai puține tranzacții, pe mișcări mai mari, scad costurile, dar niciun avantaj nu e demonstrat.

   v19 reîncearcă istoricul care nu se încarcă și avertizează dacă lipsește o monedă.

   **v20** (pașii aprobați de Marian):
   - variantele noi **H** (4h + volatilitate) și **I** (intrare cu ordin limită);
   - istoric de **36 de luni**;
   - criteriul fix: medie peste bază, Monte Carlo tot peste zero, minimum 100 de tranzacții, pe plus și la slippage stresat.

   Rezultatul real (30.12.2026, 32 de luni de test): baza −0,12 R pe 1577 de tranzacții, Monte Carlo −0,17…−0,07; contul simulat 30 → 0,99 USDT. Nicio variantă nu trece (G +0,03 R, H +0,04 R).

   **v21: strategiile propuse de ChatGPT** (pe 30.12.2026, la cererea lui Marian), în `js/strategies.js`:
   - Donchian 20/55/100, pe 4h și pe 1 zi;
   - squeeze + breakout, pe 4h și pe 1 zi;
   - funding extrem, pe 4h.

   Același criteriu fix. Regulile sunt în SIMULARE.md. Tot în v21: la test, tranzacția aparține lunii în care s-a deschis.

   Rezultatul real v21 (30.12.2026), pe ultimii 3 ani:
   - niciuna nu trece criteriul;
   - Donchian e pe plus după costuri la 5 din 6 teste: 4h D100 +0,29 R (488 de tranzacții), 1 zi D20 +0,29 R (93 de tranzacții);
   - Monte Carlo atinge zero;
   - squeeze și funding pierd pe 4h.

   **v22:** butonul „Verifică pe anii vechi” rulează aceleași strategii pe 2020 – începutul testului principal, perioadă nefolosită până acum. Rezultatul real (30.12.2026):
   - pe 4h trec Donchian 20 (+0,46 R), 55 (+0,45 R), 100 (+0,64 R) și squeeze (+0,12 R, dar pe minus în ultimii 3 ani); pe 1 zi nu trece nimic;
   - la Donchian 4h, profitul vine din LONG în ambele perioade (D100: +1,33 R și +0,66 R); SHORT e în jur de zero sau pe minus.

   **v23: pista pe hârtie „Donchian 4h · doar LONG”** (`js/paper.js`), cu limitele propuse de ChatGPT:
   - start fix: 31.12.2026, 00:00 UTC. Regulile și pragurile nu se mai schimbă după start;
   - D100 e candidatul principal; D55 și D20 sunt comparatoare, cu conturi separate;
   - „doar LONG” și D100 au fost alese după rezultate, deci sunt o ipoteză pe care o verifică doar pista;
   - se judecă la minimum 90 de zile și 100 de tranzacții închise. La ~8 pe lună, asta poate dura în jur de un an; pragul nu se coboară.

   **Tot în v23, ecranul final** (Marian: fără alte teste și variante, aplicația trebuie folosită):
   - **Azi** arată doar regula D100 LONG, pe **futures cu levier**: INTRĂ LONG, ȚINE, IEȘI sau AȘTEAPTĂ, cu marja, stopul și pierderea la stop;
   - levierul (x2 sau x5) schimbă marja, nu riscul. La 30 USDT, poziția poate fi sub minimul de ordin al monedei (vezi v26), iar ecranul spune ce sold ar trebui;
   - **Rezultate** e pista pe hârtie; semnalele v5, Rapid și testele sunt în **Avansat**, iar notificările lor sunt oprite implicit;
   - Marian vrea futures cu levier, nu spot.

   **v24 (corectură, regula e neschimbată):** notificările INTRĂ LONG și IEȘI vin doar pentru semnalele luate de cont. Înainte, la 3 semnale deodată, telefonul anunța și moneda pentru care ecranul spunea că nu e loc.

   **v25 (doar texte):** prețurile au toate format românesc (468,900, nu 468.900), stopul la SHORT „coboară după preț”, iar pozițiile v5 din Avansat sunt marcate ca experiment, nu ca „Ce faci acum”.

   **v26 (regula e neschimbată):** minimul de ordin nu mai e presupus (5 USDT), ci cel real din Pionex, pe fiecare monedă (BTC 0,0001, adică ~5 USDT; ETH 0,001, adică ~1,5 USDT). Cardul INTRĂ LONG arată și cantitatea de scris în Pionex, rotunjită în jos.

   **v27 (cererea lui Marian, 02.01.2027: „nu înțeleg nimic, e prea complicată” și „vreau să văd live poziția mea”):**
   - meniul are 3 butoane: Acasă, Grafic, Setări. Ecranele tehnice nu s-au șters, sunt sub „Pentru detalii”;
   - poziția reală se trece o dată (intrare, marjă, levier, SL, TP) și e urmărită la 5 secunde. E salvată doar pe telefon, separat de simulare;
   - fără cheie API: aplicația nu vede contul și nu știe singură când s-a închis poziția. Când prețul atinge SL sau TP, spune să verifice în Pionex;
   - Pionex nu permite citirea prețurilor din browser (fără CORS), deci prețul vine de la Binance Futures, cu rezervă Binance spot.

   **v28 (cererea lui Marian, 02.01.2027):** graficul are 5m și 10m (10m se face din 5m). Sub butoane apare ideea lui: prețul trece puțin sub suport și revine → LONG până la rezistență, cu 3 ținte (în oglindă, SHORT), cu șansa la fiecare țintă (`js/sr.js`). El vrea probabilități, nu certitudini. Testul: șansele ies ca la noroc, iar după costuri pierde pe toate intervalele (tabelul e în SIMULARE.md). Rămâne idee de test, fără notificări.

   **v29 (cererea lui Marian, 02.01.2027: tranzacția din Pionex să apară singură):**
   - `cloud/worker.js` citește pozițiile, ordinele TP/SL active și pozițiile închise; aplicația îl întreabă la 5 secunde. Cloudul acceptă doar GET și nu are cod care pune ordine;
   - cheia Pionex are **doar Enable reading** și stă numai ca secret în Cloudflare (`PIONEX_KEY`, `PIONEX_SECRET`). `APP_CODE` e generat pe telefon și se copiază tot acolo. Niciuna nu trece prin chat sau repo;
   - instalarea e în aplicație: Setări → „Leagă Pionex”, cu buton Deploy to Cloudflare. Nu pornește nimic pe laptop;
   - butonul Deploy face o copie a codului în contul lui: o schimbare în `cloud/` de aici nu ajunge singură la el. De aceea cloudul dă câmpuri brute, iar calculul e în `js/live.js`;
   - **neverificat pe contul real:** numele exacte ale erorilor Pionex, dacă TP/SL puse din aplicația Pionex apar la `allTriggers` și dacă rezultatul poziției închise include comisioanele. Se verifică la prima legare.

   **Primele semnale reale** (31.12.2026, captura lui Marian, v24): BTC și ETH intrate, BNB fără loc în cont. Procentele de pe ecran se verifică. Toate trei au atins stopul în lumânarea 16:00–20:00 UTC din aceeași zi (circa −1,05 R fiecare); contul pe hârtie: 30 → 29,69 USDT.

   **Verificare pe date reale** (02.01.2027, lumânări Binance): aplicația rulată în browser și un calcul independent dau aceleași intrări, ieșiri, praguri și rezultate la toate cele 9 monede. Funding-ul a fost cel presupus, fiindcă `fapi.binance.com` refuză mediul cloud.
5. **Etichete și Rapid.** ✅ Făcută în v18:
   - SETUP LONG/SHORT, AȘTEAPTĂ, SETUP INVALIDAT și DATE INSUFICIENTE în Azi, Semnale și notificări;
   - setup-ul nu mai e formulat ca recomandare;
   - Rapid și busola marcate EXPERIMENT.

**Toate cele 5 etape sunt făcute.** Urmează verificarea împreună cu Marian, pe telefon, și corecturile.

## Costuri reale Pionex (verificate din capturile lui Marian, 30.12.2026)
- **Comisioane:** futures maker 0,020%, taker 0,050% (nivel VIP 0).
- **Funding BTC:** la 8 ore, la 00, 08 și 16 UTC (02, 10 și 18 ora României). Rata a fost de obicei între −0,002% și +0,010%.

## Detalii tehnice
- **Unde e codul:**
  - `js/pilot.js`: strategia și execuția simulată;
  - `js/stats.js`: contul simulat;
  - `js/walkforward.js`: testul walk-forward;
  - `js/strategies.js`: strategiile noi testate (Donchian, squeeze, funding extrem);
  - `js/paper.js`: pista pe hârtie Donchian 4h;
  - `js/sr.js`: suport, rezistență și ideea de pe grafic;
  - `cloud/`: cloudul privat (Cloudflare Worker) care citește pozițiile din Pionex;
  - `js/live.js`: poziția citită automat;
  - `js/mine.js`: poziția reală trecută de mână;
  - `js/app.js`: interfața;
  - `SIMULARE.md`: formulele.
- **Teste:** `node trading/tests/execution.test.js`, `node trading/tests/stats.test.js`, `node trading/tests/walkforward.test.js`, `node trading/tests/strategies.test.js`, `node trading/tests/paper.test.js`, `node trading/tests/mine.test.js`, `node trading/tests/sr.test.js` și `node trading/tests/live.test.mjs`.
- **Versiune nouă:** se schimbă numărul în patru locuri:
  - `version.txt`;
  - `?v=N` în `index.html`;
  - `pilot-crypto-vN` în `sw.js`;
  - `APP_VERSION` în `app.js`.
- **Rețea:** din 02.01.2027, mediul cloud citește prețurile de la `data-api.binance.vision` și `api.pionex.com`. `fapi.binance.com` (funding) refuză locația. Testele din `tests/` folosesc tot date simulate.
- **Comunicare:** Marian scrie în română și vrea răspunsuri scurte și pe înțeles.
