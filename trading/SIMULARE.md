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
5. Statistica e încă o sumă de procente pe tranzacție, nu un cont simulat cu sold (Etapa 2).
6. Monte Carlo amestecă tranzacțiile independent, fără blocuri (Etapa 2). E doar informativ.

## Teste

`node trading/tests/execution.test.js` verifică:
- intrarea la deschiderea următoare;
- setup-ul invalidat;
- gap-ul peste stop;
- comisionul pe notional;
- funding-ul LONG/SHORT, estimat sau publicat;
- parțialul fără slippage;
- rezultatul live.
