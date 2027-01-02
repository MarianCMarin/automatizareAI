# Simularea execuției în Crypto AI (Etapa 1)

Aplicația rămâne **doar în simulare**. Nu există execuție automată, nicio cheie API în aplicație, iar nicio cifră din simulare nu deblochează bani reali.

## Ce s-a schimbat

**Regulile strategiei au rămas aceleași** (`v5_rmultiple_partial_trail`): intrarea pe EMA200 + RSI 40/60 + MACD, stopul la 1% dincolo de lumânarea de semnal, parțial 50% la 0,75R, breakeven, trailing 1R, timeout 72h. S-a schimbat doar **cum se execută ordinele** în simulare.

| Element | Înainte | Acum |
| --- | --- | --- |
| Semnal | La închiderea lumânării | La fel, doar pe lumânări închise |
| Intrare | La închiderea lumânării de semnal | La **deschiderea lumânării următoare**, ordin de piață, cu slippage |
| Setup invalidat | Nu exista | Dacă prețul de intrare e deja dincolo de stop, nu se intră |
| Stop | Exact la nivelul stopului | Ordin de piață, slippage dublu; **gap** dincolo de stop: ieșire la deschiderea lumânării |
| Parțial 0,75R | La țintă | La fel: ordin limită, fără slippage |
| Timeout / ieșire Rapid la timp | La închidere | La închidere, ordin de piață, cu slippage |
| Comision | 2 × 0,05% × levier | Rată configurabilă, pe notional, la intrare și la ieșire |
| Funding | Lipsea | La 00, 08 și 16 UTC cât poziția e deschisă |
| Ordinea în lumânare | Stopul întâi | La fel. Pe 1h și 15m ieșirile se verifică pe 5m și 1m. Rapid live folosește 1m când îl are, iar testul Rapid pe istoric nu (vezi limitele). |
| Date vechi sau lipsă | Semnalul se emitea oricum | **DATE INSUFICIENTE — AȘTEAPTĂ**, fără semnal nou |
| Sursa datelor | Doar în antet | Pe ecranul de semnal și pe fiecare tranzacție: bursa, ora, intervalul, live / întârziat / recuperat din istoric |

## Formule

Notații: `M` = marja, `L` = levierul, `N = M × L` = notionalul, `dir = +1` pentru LONG și `−1` pentru SHORT, `f` = fracția închisă (0,5 la parțial).

- **Intrare:** `intrare = deschiderea_următoare × (1 + dir × s)`
- **Ieșire la piață:** `ieșire = trigger × (1 − dir × s)`. La stop se folosește `2s`. Când piața deschide dincolo de stop, trigger-ul e prețul de deschidere.
- **PnL brut**, pe bucată, ca fracție din marjă: `f × dir × (ieșire / intrare − 1) × L`
- **Comision** (`c` = rata pe execuție): `c × f × L × (1 + ieșire / intrare)`, adică `c × N_intrare + c × N_ieșire` raportat la `M`. Levierul se aplică o singură dată.
- **Slippage raportat:** brutul calculat cu prețurile ideale (trigger) minus brutul calculat cu prețurile efective.
- **Funding**, la fiecare decontare `t` cu poziția deschisă: `−dir × rata(t) × fracția_rămasă × L`. O rată pozitivă înseamnă că LONG plătește și SHORT primește.
- **Net** = `brut − comisioane + funding`. **Net în USDT** = `net × M`.

Valori implicite (presupuneri, se schimbă din Profil):

| Setare | Implicit | Notă |
| --- | --- | --- |
| Comision pe execuție | 0,05% | Verifică rata reală a contului tău Pionex pentru futures |
| Slippage optimist | 0,01% (stop 0,02%) | |
| Slippage de bază | 0,03% (stop 0,06%) | Implicit |
| Slippage stresat | 0,10% (stop 0,20%) | |
| Funding presupus | 0,01% / 8h | Folosit doar când lipsește rata publicată |

**Funding publicat:** aplicația citește rata de la Binance Futures (`fapi.binance.com/fapi/v1/premiumIndex`, public, fără cheie), ca **referință**. Rata se notează pentru decontarea la care se aplică. Rata Pionex nu e disponibilă prin clientul public folosit aici. Specificația futures Pionex (Beta) nu a fost verificată din acest mediu, așa că nu e folosită. Dacă rata nu a fost citită la timp, se folosește rata presupusă, iar decontarea apare ca „estimată” în istoric.

## Compatibilitate

- Pozițiile deschise înainte de această versiune se termină după regulile vechi.
- Tranzacțiile vechi rămân în istoric și în CSV, marcate „model vechi”, dar **nu intră în statistică și nici în verdict**.
- Nicio simulare nu a fost resetată.
- Fișierul CSV are coloane noi: prețul de semnal, trigger-ul și execuția la intrare și ieșire, brut, comision, slippage, funding, net în USDT, sursa și intervalul.

## Baseline: regulile vechi vs execuția realistă

Sunt aceleași 26 de semnale, pe lumânările de test din verificarea cu pilotul Python. Lumânările sunt **sintetice**, nu prețuri reale. Rezultatul e suma rezultatelor pe marjă, la x5.

| Simulare | Tranzacții | Net (sumă pe marjă) | Brut | Comisioane | Slippage | Funding |
| --- | --- | --- | --- | --- | --- | --- |
| Model vechi | 26 | −23,32% | – | inclus (2 × 0,05% × L) | 0 | 0 |
| Realist, optimist | 26 | −25,82% | −13,03% | −12,97% | −3,14% | +0,17% |
| Realist, de bază | 26 | −31,23% | −18,44% | −12,97% | −9,41% | +0,17% |
| Realist, stresat | 26 | −49,84% | −37,07% | −12,97% | −31,36% | +0,20% |

Regulile vechi dau în continuare aceleași 26 de tranzacții ca pilotul Python, cu 0 diferențe. Variantele de strategie (filtre, ținte, sesiuni) nu sunt testate încă: ele țin de Etapa 4.

## Limite care rămân

1. Rata de funding vine de la Binance Futures, nu de la Pionex. Pentru istoric nu există rate, deci funding-ul din backtest e presupus.
2. Slippage-ul e un scenariu fix, nu e estimat din order book.
3. Testul Rapid pe istoric (~2,5 zile) folosește doar lumânări de 15m. Ordinea stop/țintă în lumânare nu se cunoaște, deci stopul e considerat primul.
4. Dacă aplicația stă închisă mult, ieșirile se verifică pe lumânări mari. Tranzacția apare atunci „recuperată din istoric”.
5. Contul simulat pornește din istoricul simulării de pe telefon; nu există încă un backtest istoric lung în aplicație (Etapa 3).

## Teste

`node trading/tests/execution.test.js` verifică:
- intrarea la deschiderea următoare;
- setup-ul invalidat;
- gap-ul peste stop;
- comisionul pe notional;
- funding-ul LONG/SHORT, estimat sau publicat;
- parțialul fără slippage;
- rezultatul live.

# Statistica pe cont simulat (Etapa 2)

Indicatorul principal e acum **rezultatul net în USDT pe un cont simulat**, nu procentul de tranzacții câștigătoare. Codul e în `js/stats.js`.

## Contul simulat

- **Sold inițial:** se setează în Profil (implicit 100 USDT).
- **Ordinea:** tranzacțiile se reiau în ordinea în care s-au deschis și s-au închis.
- **Marja** vine din soldul liber (soldul minus marja blocată în pozițiile deschise). Dacă soldul liber e sub marja setată, tranzacția se face cu cât a rămas, iar rezultatul se micșorează proporțional („micșorată”). Sub 1 USDT liber, tranzacția e „sărită”.
- **Efectul pierderilor:** pierderile scad soldul, deci scad și mărimea tranzacțiilor următoare.
- **Riscul:** se urmăresc numărul maxim de poziții deodată, câte erau în aceeași direcție (monedele crypto se mișcă de obicei împreună) și riscul deschis maxim, adică suma pierderilor până la stopuri.

## Ce se afișează

| Măsură | Formula |
| --- | --- |
| Net | suma rezultatelor nete în USDT |
| Medie pe tranzacție (expectancy) | net / numărul de tranzacții, în USDT și în R (net / 1R, unde 1R = distanța intrare–stop × levier, din marjă) |
| Profit factor | suma câștigurilor / suma pierderilor |
| Câștig mediu / pierdere medie | media tranzacțiilor pe plus / pe minus |
| Scădere maximă | cea mai mare cădere a soldului de la un vârf, în USDT și în % |
| Serie de pierderi | cele mai multe pierderi consecutive |
| Randament pe marja folosită | net / suma marjelor folosite |
| Comisioane, slippage, funding | totaluri în USDT |
| Pe monede și pe săptămâni | net și număr de tranzacții |

Sub 20 de tranzacții apare **EȘANTION INSUFICIENT — NU SE POATE TRAGE O CONCLUZIE**. Sub 100 apare „eșantion mic”.

## Monte Carlo pe blocuri

Tranzacțiile apropiate în timp pot fi din același regim de piață. De aceea nu se reeșantionează una câte una, ci în **blocuri consecutive** (circulare) de lungime ≈ √n: 2000 de reeșantionări, interval de 90% pentru media pe tranzacție. Rezultatul e **doar informativ**: nu deblochează nimic și nu e o dovadă de profitabilitate.

## Comisioane maker / taker

Profitul parțial și ținta Rapid sunt ordine limită. Ele plătesc comisionul **maker** (Pionex futures, fără VIP: 0,02%). Restul execuțiilor plătesc **taker** (0,05%). Ambele se schimbă din Profil.

Pe aceleași 26 de semnale de test (sold 100 USDT, marjă 10 USDT, x5, scenariu de bază):
- **cont:** 100 → 96,99 USDT;
- **medie pe tranzacție:** −0,12 USDT (−0,10 R);
- **profit factor:** 0,76;
- **scădere maximă:** 5,62 USDT;
- **serie de pierderi:** 4.

Intervalul Monte Carlo cuprinde zero.

# Testarea walk-forward (Etapa 3)

Codul e în `js/walkforward.js`, iar panoul e în Auto-trade, pe pista de 1h. Testul pornește doar la apăsarea butonului. Se salvează separat (`pilot-crypto-wf`), nu atinge istoricul simulării și **nu deblochează nimic**.

## Cum funcționează

- **Date:** 12 luni de lumânări de 1h pentru cele 9 monede, de la datele publice Binance (pagini de câte 1000, fără cheie). Funding-ul istoric vine de la Binance Futures (`fundingRate`, fără cheie). Unde lipsește, se folosește rata presupusă, marcată „estimată”.
- **Semnale:** la fiecare lumânare închisă, regula vede exact cât vede aplicația live: ultimele 259 de lumânări închise. Semnalul apare doar dacă ultimele 210 lumânări sunt fără goluri. Nu se folosește nicio lumânare din viitor (există un test pentru asta).
- **Execuția:** aceeași ca în Etapa 1. Intrarea e la deschiderea lumânării următoare, iar comisioanele maker și taker, slippage-ul, gap-ul și funding-ul sunt incluse. Pe o monedă se ține o singură poziție deodată.
- **Ferestre:** antrenare 90 de zile, test pe următoarele 30 de zile, apoi fereastra se mută cu 30 de zile. Pe 12 luni rezultă 8 luni de test. O tranzacție intră într-o fereastră doar dacă s-a deschis **și** s-a închis în ea.
- **Alegerea:** pe antrenare se alege candidatul cu cea mai bună medie în R, dacă are cel puțin 20 de tranzacții; altfel rămâne regula de bază. Pe test se raportează rezultatul lui, oricât de prost. Acum există un singur candidat (v5); variantele A–G intră în Etapa 4, pe același mecanism.

## Ce se afișează

- **Toate tranzacțiile din lunile de test**, fiecare cu marja setată: număr, medie în R, net. Plus Monte Carlo pe blocuri (în R, doar informativ).
- **Câte luni de test au ieșit pe plus.** Și media în R pe antrenare față de test: cât din avantaj s-a păstrat.
- **Tabelul pe luni de test:** antrenare n și R, test n, R și net.
- **Contul simulat cu soldul din Profil**, doar pe lunile de test, cu aceleași reguli ca în Etapa 2.
- **Cele trei scenarii de slippage**, pe aceleași luni.

## Limite

1. **Ieșirile pe 1h.** Se verifică pe lumânări de 1h, nu pe 5m. Când stopul și ținta sunt în aceeași lumânare, stopul e considerat primul (prudent).
2. **Prețurile.** Sunt de la Binance spot, nu de la Pionex futures.
3. **Regulile v5.** Au fost alese înainte, pe date care se suprapun parțial cu acest istoric. Doar lunile de după alegerea lor sunt cu adevărat nevăzute.
4. **Rezultatul depinde de drum.** O diferență mică la intrare (de exemplu slippage-ul) mută ținta parțială și stopul mutat la intrare. Așa, aceeași tranzacție poate ieși la breakeven într-un scenariu și pe stopul care urmărește prețul în altul. Pe un eșantion mic, scenariile nu sunt neapărat în ordinea așteptată.

## Teste

`node trading/tests/walkforward.test.js` verifică:
- semnalul pe 259 de lumânări;
- lipsa privirii în viitor;
- golurile în date;
- intrarea la deschiderea următoare;
- o poziție pe monedă;
- ferestrele;
- tranzacțiile tăiate de marginea ferestrei;
- alegerea pe antrenare;
- regula de bază sub 20 de tranzacții;
- funding-ul pe decontarea de 8 ore.

# Variantele A–G (Etapa 4)

Fiecare variantă schimbă **o singură regulă** față de bază (v5). Variantele doar se testează: aplicația live rămâne pe v5 până decide Marian. Codul e în `js/walkforward.js` (`VARIANTS`), iar rezultatele apar în același test walk-forward, sub bază.

| | Variantă | Ce se schimbă |
| --- | --- | --- |
| A | Filtru de volatilitate | intră doar dacă ATR14 e peste mediana ultimelor 200 de lumânări |
| B | Sesiuni | intră doar pe semnale confirmate între 07:00 și 20:00 UTC |
| C | Țintă parțială 1R | jumătatea se închide la 1R în loc de 0,75R |
| D | Trailing 2R | după parțial, stopul urmărește prețul la 2R în loc de 1R |
| E | Stop mai strâns | stop la 0,5% dincolo de lumânarea semnalului în loc de 1% |
| F | Trend mai strict | EMA200 trebuie să urce (LONG) sau să coboare (SHORT) față de acum 24 de lumânări |
| G | Interval 4h | aceleași reguli pe lumânări de 4h construite din 1h; ieșirile se verifică tot pe 1h |
| H | 4h + volatilitate | combinația G + A (două schimbări, cerută de Marian pe 30.12.2026) |
| I | Intrare cu ordin limită | limită la închiderea semnalului, valabilă o lumânare. Se execută doar dacă prețul trece prin ea (sau la deschidere, dacă deschide mai bine). Comision maker, fără slippage; altfel nu se intră |

## Cum se compară

- **Aceleași luni de test.** Toate variantele se măsoară pe aceleași luni nevăzute ca baza.
- **Ce se afișează:** număr de tranzacții, medie în R, net, în câte luni varianta a bătut baza, Monte Carlo pe blocuri.
- **Criteriul fix (v20, stabilit cu Marian).** O variantă „trece” doar dacă îndeplinește toate condițiile:
  - media e peste bază;
  - **tot** intervalul Monte Carlo de 90% e peste zero;
  - are cel puțin **100** de tranzacții pe lunile de test;
  - media e pe plus **și cu slippage stresat**.
- **Istoric:** din v20, testul ia **36 de luni** (nu 12), adică ~32 de luni de test.
- **Alegerea walk-forward între bază și A–G.** În fiecare lună de test se folosește candidatul cu cea mai bună medie pe cele 90 de zile dinainte. Așa se vede dacă „alegerea celei mai bune variante” ar fi mers pe date nevăzute.
- **Atenție la noroc.** Cu 7 variante testate deodată, una poate trece și din noroc. O variantă care trece devine candidat doar dacă o confirmă și lunile următoare, pe hârtie. Schimbarea regulilor live e decizia lui Marian.

# Etichete și Rapid (Etapa 5)

Peste tot se folosesc aceleași cinci etichete:
- **SETUP LONG** / **SETUP SHORT**: regulile v5 s-au îndeplinit pe lumânarea închisă. E un setup, nu o recomandare. Dacă testul walk-forward arată că regulile de bază pierd, aplicația o spune lângă setup.
- **AȘTEAPTĂ**: niciun setup.
- **SETUP INVALIDAT**: a apărut un semnal, dar lumânarea următoare a deschis deja dincolo de stop, deci nu se intră.
- **DATE INSUFICIENTE**: datele lipsesc sau sunt vechi.

Etichetele apar în: Azi, Semnale (setup-uri, chenarul mare), notificări și lista de perechi.

Modul Rapid și busola pe 15 minute poartă eticheta **EXPERIMENT**, inclusiv în notificări. Sunt separate de regulile v5: nu sunt testate walk-forward, nu intră în statistica principală și nu deblochează nimic.

# Strategii noi: ideile ChatGPT (v21)

Codul e în `js/strategies.js`. Rezultatele apar în același test walk-forward, după variante. Strategiile se doar testează: aplicația live rămâne pe v5.

| | Strategie | Intrare | Stop / ieșire | Intervale |
| --- | --- | --- | --- | --- |
| 1 | Breakout Donchian (20, 55, 100, separat) | close peste maximul / sub minimul celor N lumânări **dinainte** | stop 2×ATR20 (Wilder); ieșire când close trece de canalul de 20, la deschiderea următoarei; fără țintă | 4h și 1 zi |
| 2 | Squeeze + breakout | ATR20 sub percentila 20 (față de cele 100 de valori dinainte) în ultimele 10 lumânări, apoi close peste/sub canalul de 20 | stop 1,5×ATR20, țintă 3×ATR20, ieșire după 20 de lumânări | 4h și 1 zi |
| 3 | Funding extrem | rata finalizată peste percentila 90 (SHORT) / sub 10 (LONG) din ultimele 180; apoi, în maximum 6 lumânări, close sub/peste canalul de 10; un singur eveniment cât timp rata rămâne extremă | stop 1,5×ATR20, țintă 2R, ieșire după 12 lumânări | doar 4h |

## Cum se testează

- **Reguli comune:**
  - semnal doar pe lumânarea închisă, intrare la deschiderea următoarei, cu ordin de piață (taker) și slippage;
  - stop intrabar, cu slippage dublu; la gap, ieșire la deschidere;
  - ținta e ordin limită (maker);
  - în aceeași lumânare, stopul e considerat primul;
  - funding real la fiecare decontare;
  - o singură poziție pe monedă, fără piramidare.
- **Ferestre separate:**
  - 4h: antrenare 180 de zile, test 30, pas 30;
  - 1 zi: antrenare 365 de zile, test 30, pas 30.
  - Baza v5 se măsoară pe aceleași luni de test.
- **Același criteriu fix:** medie peste bază, Monte Carlo tot peste zero, minimum 100 de tranzacții, pe plus cu slippage stresat. Dacă niciuna nu trece, rezultatul e „niciuna nu trece”: pragurile nu se ajustează.
- **Detalii pentru fiecare strategie:**
  - LONG și SHORT separat;
  - profit factor, scădere maximă, serie de pierderi;
  - comisioane, slippage și funding, fiecare separat;
  - media fără cele mai bune 2 tranzacții;
  - spargerile eliminate de compresie și evenimentele de funding;
  - tranzacțiile pe fiecare lună de test;
  - rezultatul pe monede.

## Corectură în v21

La test, o tranzacție aparține lunii în care s-a **deschis**, chiar dacă se închide după. Înainte trebuia să se și închidă în aceeași lună. Asta tăia tocmai tranzacțiile lungi de trend și strica rezultatul. La antrenare rămâne regula strictă: deschisă și închisă în fereastră, ca alegerea să nu vadă viitorul. Pentru v5 diferența e mică: o poziție ține cel mult 72h înainte de profitul parțial.

## Verificarea pe anii vechi (v22)

Butonul „Verifică pe anii vechi” rulează aceleași strategii noi, cu aceleași reguli și același criteriu fix, pe perioada 1.01.2020 – începutul istoricului folosit de testul principal (acum −36 de luni). Perioada nu se suprapune cu testul principal și n-a fost folosită de niciun test înainte. Monedele care nu existau încă pe Binance intră de când există. Rezultatul apare separat, alături de un tabel cu ambele perioade una lângă alta. Nimic nu se ajustează după acest rezultat: e doar confirmarea sau infirmarea a ce s-a văzut pe ultimii 3 ani.

# Pista pe hârtie: Donchian 4h, doar LONG (v23)

Codul e în `js/paper.js`. Startul e fix: 31.12.2026, 00:00 UTC. Regulile de mai jos sunt fixate dinainte și nu se schimbă după rezultate.

- **Regula:** aceeași ca la strategiile noi, doar LONG: close pe 4h peste maximul celor 100 de lumânări dinainte (55 și 20 la comparatoare), intrare la deschiderea următoare, stop 2×ATR20, ieșire pe canalul de 20.
- **Două niveluri:**
  - *regula*, pe toate semnalele, o poziție pe monedă: pe ea se judecă strategia;
  - *contul* virtual de 30 USDT, cu limitele de risc. Fiecare regulă are contul ei.
- **Mărimea poziției:** notional = risc / distanța până la stop. Risc 0,5% din sold pe tranzacție, cel mult 1% în total, cel mult 2 poziții, levier total cel mult x2. La semnale simultane, ordinea monedelor e fixă.
- **Oprire:** la −10% față de vârf (din rezultatul închis), contul nu mai intră în tranzacții noi. Pozițiile deschise se termină după regulă, iar semnalele se notează mai departe.
- **Minimul ordinului:** la Pionex futures e 1 USDT și o cantitate minimă pe monedă (BTC 0,0001, ETH 0,001, SOL, BNB și LINK 0,01, AVAX 0,1, XRP, DOGE și ADA 1), citite din API-ul public Pionex pe 02.01.2027. Cantitatea afișată se rotunjește în jos la același pas. Pozițiile mai mici rămân pe hârtie, dar sunt numărate separat.
- **Recalculare:** pista se reface din lumânări Binance de la START, deci nu pierde nimic cât telefonul e închis. Separat se salvează când a fost văzută fiecare intrare și la ce preț. Dacă un semnal văzut live nu mai apare la recalculare, e numărat ca nepotrivire.
- **„Promițător”** cere, toate deodată: minimum 90 de zile și 100 de tranzacții închise, medie pe plus, Monte Carlo 90% tot peste zero, pe plus cu slippage stresat și fără cele mai bune 2 tranzacții. La 180 de zile cu mai puțin de 100 de tranzacții, verdictul e „prea puține tranzacții”.
- **Limite:** prețuri Binance spot, nu Pionex futures; un stop atins în timpul unei lumânări e socotit la prețul lui plus slippage dublu.
- **Ecranul „Azi”** urmează contul D100, nu toate semnalele. INTRĂ LONG apare doar în lumânarea de 4h de după semnal; IEȘI rămâne afișat 24 de ore. Poziție = min(0,5% din sold / distanța de la prețul de acum la stop, soldul); marjă = poziție / levier. Avertizează când distanța până la stop trece de 80% din distanța aproximativă până la lichidare (1/levier).

## Ideea de pe grafic: străpungere și revenire (v28, cerută de Marian pe 02.01.2027)

**Regula** (`js/sr.js`): prețul coboară puțin sub un suport (peste 0,05%, cel mult 2×ATR14) și, în cel mult 6 lumânări, închide înapoi peste el → LONG. Stop la 0,1×ATR sub minimul străpungerii. Ținte la 1/3, 2/3 și tot drumul până la cea mai apropiată rezistență; câte o treime din poziție la fiecare. În oglindă la rezistență → SHORT. Se iau doar cazurile în care ținta e cel puțin cât riscul. Nivelurile sunt cele din grafic și folosesc doar lumânări dinainte de străpungere.

**Test:** 9 monede, prețuri Binance spot, intrare la deschiderea lumânării următoare, comision 0,05% / 0,02%, slippage 0,03% (0,06% la stop), funding presupus. „La noroc” = risc / (risc + distanța până la țintă).

| Interval | Perioadă | Cazuri | TP1 (la noroc) | TP2 (la noroc) | Ținta mare (la noroc) | Brut | Net | Interval 90% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5m | 1 an | 18.222 | 45% (44) | 30% (29) | 23% (22) | +0,05 R | −0,60 R | −0,64 … −0,56 |
| 10m | 1 an | 11.837 | 46% (46) | 31% (31) | 24% (24) | +0,01 R | −0,50 R | −0,54 … −0,46 |
| 15m | 1 an | 9.133 | 48% (47) | 32% (32) | 25% (25) | +0,01 R | −0,42 R | −0,46 … −0,38 |
| 1h | ~3 ani | 8.875 | 47% (48) | 32% (33) | 25% (25) | −0,03 R | −0,24 R | −0,27 … −0,20 |

Mutarea stopului la intrare după TP1 nu ajută. Nici în jumătăți de perioadă, nici separat pe ETH, niciun interval nu iese pe plus. Avantajul brut pe SHORT (cel mult +0,11 R) e mult sub costuri, care pe 5m sunt ~0,65 R, fiindcă stopul e de doar ~0,36% din preț.

**În aplicație** apare în Grafic ca idee de test, cu șansa până la fiecare țintă. Nu trimite notificări și nu intră în pista pe hârtie. 4h și 1 zi nu au fost testate, deci acolo nu apare.
