// Crypto AI — testarea walk-forward (Etapa 3).
// Fără dependențe de interfață: rulează în aplicație și în Node (pentru teste). Folosește Pilot (pilot.js) și Stats (stats.js).
//
// Ideea: regulile se aleg pe o perioadă (antrenare) și se verifică pe perioada URMĂTOARE, pe care n-au văzut-o.
// Fereastra se mută apoi cu o lună și se repetă. Contează doar rezultatul pe perioadele nevăzute, puse cap la cap.
// În Etapa 3 există un singur candidat: regulile de bază (v5). În Etapa 4, variantele A–G intră ca alți candidați,
// iar alegerea pe antrenare se face după aceeași regulă de mai jos. Rezultatul e DOAR INFORMATIV: nu deblochează nimic.
(function (root) {
  'use strict';
  const Pilot = root.Pilot || (typeof require !== 'undefined' ? require('./pilot.js') : null);
  const Stats = root.Stats || (typeof require !== 'undefined' ? require('./stats.js') : null);

  const HOUR = 3600000, DAY = 24 * HOUR;
  const WF = {
    WINDOW: 259,        // câte lumânări închise vede regula la fiecare pas: exact cât vede aplicația live (260 cerute, ultima deschisă)
    CONTIGUOUS: 210,    // semnal doar dacă ultimele 210 lumânări sunt fără goluri (ca dataCheck din aplicație)
    TRAIN_DAYS: 90,     // perioada pe care se alege regula
    TEST_DAYS: 30,      // perioada nevăzută pe care se verifică
    STEP_DAYS: 30,      // cu cât se mută fereastra
    MIN_TRAIN_TRADES: 20, // sub atât, alegerea pe antrenare nu are încredere: rămâne regula de bază
    MIN_PASS_TRADES: 100, // criteriul fix stabilit cu Marian: o variantă „trece” doar cu cel puțin 100 de tranzacții pe lunile de test
  };

  // Semnalele pe fiecare lumânare închisă, calculate o singură dată (fără să privească în viitor:
  // la pasul i se folosesc doar lumânările până la i inclusiv).
  function signals(candles, ms, readFn) {
    const read = readFn || (closes => Pilot.read(closes).side);
    const out = new Array(candles.length).fill(null);
    let run = 1; // câte lumânări consecutive fără gol se termină la i
    for (let i = 0; i < candles.length; i++) {
      run = i && candles[i].time - candles[i - 1].time === ms ? run + 1 : 1;
      if (run < WF.CONTIGUOUS) continue;
      const from = Math.max(0, i + 1 - WF.WINDOW);
      out[i] = read(candles.slice(from, i + 1).map(k => k.close)) || null;
    }
    return out;
  }

  // Simulează un simbol pe tot istoricul, ca aplicația live: o singură poziție deschisă pe monedă,
  // semnal pe lumânarea închisă, intrare la deschiderea următoarei, ieșiri verificate lumânare cu lumânare
  // (în aceeași lumânare stopul e considerat primul), comisioane, slippage și funding.
  function simulate(sym, candles, sig, opt) {
    const trades = [];
    let pos = null, invalid = 0, unfilled = 0;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      if (pos) {
        const rec = Pilot.walkReal(pos, [c], null, opt.funding);
        if (rec) { rec.track = 'wf'; rec.iv = opt.iv; rec.src = opt.src; trades.push(rec); pos = null; }
      }
      // sig[i] e „LONG”/„SHORT” (semnal pe lumânarea i) sau { side, candle } când semnalul vine de pe alt interval (4h)
      if (!pos && sig[i] && i + 1 < candles.length && candles[i + 1].time - c.time === opt.ms) {
        const side = sig[i].side || sig[i], sc = sig[i].candle || c;
        const np = Pilot.openReal(sym, side, sc, candles[i + 1], opt.leverage, opt.margin, opt.costs, opt.cfg);
        if (np && np.unfilled) unfilled++;
        else if (np) { if (opt.variant) np.variant = opt.variant; pos = np; } else invalid++;
      }
    }
    return { trades, invalid, unfilled, openAtEnd: pos ? 1 : 0 };
  }

  // ---------- variantele din Etapa 4 ----------
  // Fiecare variantă schimbă O SINGURĂ regulă față de bază (v5). Toate se testează pe aceleași luni nevăzute.
  // Ele doar se testează: aplicația live rămâne pe v5 până decide Marian.
  function atrPct(w, i, p = 14) { // ATR simplu pe 14 lumânări, ca procent din preț, la lumânarea i a ferestrei w
    if (i < p) return null;
    let s = 0;
    for (let j = i - p + 1; j <= i; j++) s += Math.max(w[j].high - w[j].low, Math.abs(w[j].high - w[j - 1].close), Math.abs(w[j].low - w[j - 1].close));
    return s / p / w[i].close;
  }
  const FILTERS = {
    // A: volatilitate peste mediana ultimelor 200 de lumânări (în piață liniștită costurile mănâncă un R mai mare)
    vol: (w, side, ms) => {
      const n = w.length - 1, now = atrPct(w, n); if (now == null) return false;
      const hist = []; for (let i = Math.max(14, n - 199); i <= n; i++) hist.push(atrPct(w, i));
      hist.sort((a, b) => a - b);
      return now >= hist[hist.length >> 1];
    },
    // B: doar semnale confirmate între 07:00 și 20:00 UTC (Londra + New York)
    session: (w, side, ms) => { const h = new Date(w[w.length - 1].time + ms).getUTCHours(); return h >= 7 && h < 20; },
    // F: trend mai strict: EMA200 urcă (LONG) sau coboară (SHORT) față de acum 24 de lumânări
    slope: (w, side) => {
      const e = Pilot.emaSeries(w.map(k => k.close), 200); if (e.length < 25) return false;
      const d = e[e.length - 1] - e[e.length - 25];
      return side === 'LONG' ? d > 0 : d < 0;
    },
  };
  const VARIANTS = [
    { id: 'A', name: 'Filtru de volatilitate', what: 'intră doar dacă ATR14 e peste mediana ultimelor 200 de lumânări', filter: 'vol' },
    { id: 'B', name: 'Sesiuni', what: 'intră doar pe semnale confirmate între 07:00 și 20:00 UTC (10–23 ora României)', filter: 'session' },
    { id: 'C', name: 'Țintă parțială 1R', what: 'jumătatea se închide la 1R în loc de 0,75R', cfg: { partialR: 1 } },
    { id: 'D', name: 'Trailing 2R', what: 'după parțial, stopul urmărește prețul la 2R în loc de 1R', cfg: { trailR: 2 } },
    { id: 'E', name: 'Stop mai strâns', what: 'stop la 0,5% dincolo de lumânarea semnalului în loc de 1%', cfg: { stopBuffer: 0.005 } },
    { id: 'F', name: 'Trend mai strict', what: 'EMA200 trebuie să urce (LONG) sau să coboare (SHORT) față de acum 24 de lumânări', filter: 'slope' },
    { id: 'G', name: 'Interval 4h', what: 'aceleași reguli pe lumânări de 4h în loc de 1h (ieșirile verificate tot pe 1h)', tf4h: true },
    // Variante cerute de Marian după primul test real (30.12.2026):
    { id: 'H', name: '4h + volatilitate', what: 'combinația G + A: lumânări de 4h și intrare doar cu ATR14 peste mediana ultimelor 200 de lumânări de 4h (două schimbări, aprobată de Marian)', tf4h: true, filter: 'vol', combo: true },
    { id: 'I', name: 'Intrare cu ordin limită', what: 'ordin limită la prețul de închidere al semnalului, valabil o lumânare: comision maker 0,02%, fără slippage; dacă prețul nu trece prin el, nu se intră', cfg: { limitEntry: true } },
  ];
  // Păstrează doar semnalele de bază care trec filtrul variantei (filtrul vede tot doar lumânările până la i).
  function filterSignals(candles, base, ms, fn) {
    return base.map((side, i) => side && fn(candles.slice(Math.max(0, i + 1 - WF.WINDOW), i + 1), side, ms) ? side : null);
  }
  // Lumânări de 4h din cele de 1h: doar grupuri complete de 4 ore consecutive, aliniate la 00, 04, 08… UTC.
  function to4h(candles) {
    const out = [], H4 = 4 * HOUR;
    for (let i = 0; i + 3 < candles.length; i++) {
      const a = candles[i];
      if (a.time % H4 !== 0) continue;
      const g = candles.slice(i, i + 4);
      if (g[3].time - a.time !== 3 * HOUR) continue;
      out.push({ time: a.time, open: a.open, high: Math.max(...g.map(k => k.high)), low: Math.min(...g.map(k => k.low)), close: g[3].close, last: i + 3 });
    }
    return out;
  }
  // Semnalele de 4h puse pe ultima oră a lumânării de 4h: intrarea e la deschiderea orei următoare (= deschiderea 4h următoare).
  function signals4h(candles, fn) {
    const c4 = to4h(candles);
    let s4 = signals(c4, 4 * HOUR);
    if (fn) s4 = filterSignals(c4, s4, 4 * HOUR, fn);
    const out = new Array(candles.length).fill(null);
    s4.forEach((side, j) => { if (side) out[c4[j].last] = { side, candle: c4[j] }; });
    return out;
  }
  // Semnalele fiecărui candidat (baza + A–G) pentru o monedă.
  function variantSignals(candles, ms, base) {
    const out = { v5: base };
    for (const v of VARIANTS) out[v.id] = v.tf4h ? signals4h(candles, v.filter && FILTERS[v.filter]) : v.filter ? filterSignals(candles, base, ms, FILTERS[v.filter]) : base;
    return out;
  }

  // Ferestrele: [antrenare 90 zile][test 30 zile], mutate cu 30 de zile, cât timp testul încape în date.
  function folds(start, end, o = WF) {
    const out = [];
    for (let s = start; s + (o.TRAIN_DAYS + o.TEST_DAYS) * DAY <= end; s += o.STEP_DAYS * DAY) {
      const trainEnd = s + o.TRAIN_DAYS * DAY;
      out.push({ trainFrom: s, trainTo: trainEnd, testFrom: trainEnd, testTo: trainEnd + o.TEST_DAYS * DAY });
    }
    return out;
  }

  const expR = rows => { const w = rows.filter(r => r.riskFrac > 0); return w.length ? w.reduce((a, r) => a + r.net / r.riskFrac, 0) / w.length : null; };
  const sumUsdt = rows => rows.reduce((a, r) => a + r.netUsdt, 0);
  // Antrenare: tranzacția trebuie deschisă ȘI închisă în fereastră, ca alegerea să nu folosească nimic de după ea.
  const inWin = (rows, from, to) => rows.filter(r => r.openedAt >= from && r.openedAt < to && r.closedAt < to);
  // Test: contează luna în care tranzacția s-a DESCHIS, chiar dacă se închide după (regulile erau deja fixate).
  // Altfel ar fi tăiate tocmai tranzacțiile lungi, de trend.
  const inTest = (rows, from, to) => rows.filter(r => r.openedAt >= from && r.openedAt < to);

  // candidates: { nume: [tranzacții pe tot istoricul] }; baseline = numele regulii de bază.
  // Pe fiecare fereastră: se alege candidatul cu cea mai bună medie în R pe antrenare (minimum 20 de tranzacții),
  // altfel rămâne regula de bază; apoi se iau tranzacțiile lui de pe perioada de test.
  function walkForward(candidates, baseline, fs, o = WF) {
    const out = [], oos = [];
    for (const f of fs) {
      let pick = baseline, best = -Infinity;
      const train = {};
      for (const [name, rows] of Object.entries(candidates)) {
        const tr = inWin(rows, f.trainFrom, f.trainTo);
        train[name] = { n: tr.length, expR: expR(tr), net: sumUsdt(tr) };
        if (tr.length >= o.MIN_TRAIN_TRADES && train[name].expR != null && train[name].expR > best) { best = train[name].expR; pick = name; }
      }
      const te = inTest(candidates[pick], f.testFrom, f.testTo);
      oos.push(...te);
      out.push({ ...f, pick, train: train[pick], trainAll: train, enough: train[pick].n >= o.MIN_TRAIN_TRADES,
        test: { n: te.length, expR: expR(te), net: sumUsdt(te) } });
    }
    return { folds: out, oos: oos.sort((a, b) => a.closedAt - b.closedAt) };
  }

  // Rezumatul pentru afișare: contul simulat doar pe perioadele nevăzute, Monte Carlo pe blocuri,
  // câte luni de test au ieșit pe plus și cât din media de pe antrenare s-a păstrat pe test.
  function summarize(wf, balance) {
    // Calitatea regulii: TOATE tranzacțiile din lunile de test, fiecare cu marja setată (fără limita soldului).
    // Contul simulat (perf) arată separat ce ar fi încăput într-un sold real.
    const all = wf.oos.slice().sort((a, b) => a.closedAt - b.closedAt);
    const ci = Stats.blockBootstrapCI(all.map(r => r.riskFrac > 0 ? r.net / r.riskFrac : 0));
    const perf = Stats.perf(wf.oos, balance);
    const fs = wf.folds;
    const withTrades = fs.filter(f => f.test.n > 0);
    const trainR = fs.filter(f => f.train.expR != null), testR = fs.filter(f => f.test.expR != null);
    const avg = (a, k) => a.length ? a.reduce((s, f) => s + f[k].expR, 0) / a.length : null;
    return {
      perf, ciR: ci, nAll: all.length, expRAll: expR(all), netAll: sumUsdt(all), nFolds: fs.length, positiveFolds: withTrades.filter(f => f.test.net > 0).length, foldsWithTrades: withTrades.length,
      trainExpR: avg(trainR, 'train'), testExpR: avg(testR, 'test'),
      insufficientFolds: fs.filter(f => !f.enough).length,
    };
  }

  // Fiecare variantă față de bază, pe ACELEAȘI luni de test (fără alegere): câte tranzacții, media în R, net,
  // în câte luni a bătut baza și intervalul Monte Carlo. „Trece” doar dacă media e peste bază ȘI tot intervalul e peste zero.
  function compare(candidates, baseline, fs, minN = WF.MIN_PASS_TRADES) {
    const testRows = rows => fs.flatMap(f => inTest(rows, f.testFrom, f.testTo)).sort((a, b) => a.closedAt - b.closedAt);
    const base = testRows(candidates[baseline]), baseR = expR(base);
    const out = {};
    for (const [name, rows] of Object.entries(candidates)) {
      const t = testRows(rows), e = expR(t);
      const ci = Stats.blockBootstrapCI(t.map(r => r.riskFrac > 0 ? r.net / r.riskFrac : 0));
      let beat = 0, pos = 0, withT = 0;
      for (const f of fs) {
        const a = inTest(rows, f.testFrom, f.testTo), b = inTest(candidates[baseline], f.testFrom, f.testTo);
        if (a.length) { withT++; if (sumUsdt(a) > 0) pos++; }
        if (sumUsdt(a) > sumUsdt(b)) beat++;
      }
      out[name] = { n: t.length, expR: e, net: sumUsdt(t), ci, beatMonths: name === baseline ? null : beat, posMonths: pos, monthsWithTrades: withT,
        passes: name !== baseline && e != null && baseR != null && e > baseR && !!ci && ci.lo > 0 && t.length >= minN };
    }
    return out;
  }

  // Rata de funding istorică (Binance Futures, referință): ora decontării rotunjită la 8 ore.
  function fundingMap(rows) {
    const m = new Map();
    for (const x of rows) m.set(Math.round(+x.fundingTime / (8 * HOUR)) * 8 * HOUR, +x.fundingRate);
    return m;
  }

  const api = { WF, signals, simulate, folds, walkForward, summarize, fundingMap, inWin, inTest, expR, DAY, VARIANTS, FILTERS, filterSignals, to4h, signals4h, variantSignals, compare, atrPct };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WalkForward = api;
})(typeof self !== 'undefined' ? self : this);
