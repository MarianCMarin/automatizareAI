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
    let pos = null, invalid = 0;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      if (pos) {
        const rec = Pilot.walkReal(pos, [c], null, opt.funding);
        if (rec) { rec.track = 'wf'; rec.iv = opt.iv; rec.src = opt.src; trades.push(rec); pos = null; }
      }
      if (!pos && sig[i] && i + 1 < candles.length && candles[i + 1].time - c.time === opt.ms) {
        const np = Pilot.openReal(sym, sig[i], c, candles[i + 1], opt.leverage, opt.margin, opt.costs);
        if (np) pos = np; else invalid++;
      }
    }
    return { trades, invalid, openAtEnd: pos ? 1 : 0 };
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
  // O tranzacție aparține ferestrei în care s-a DESCHIS și trebuie să se fi închis în ea (fără informație din viitor).
  const inWin = (rows, from, to) => rows.filter(r => r.openedAt >= from && r.openedAt < to && r.closedAt < to);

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
      const te = inWin(candidates[pick], f.testFrom, f.testTo);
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

  // Rata de funding istorică (Binance Futures, referință): ora decontării rotunjită la 8 ore.
  function fundingMap(rows) {
    const m = new Map();
    for (const x of rows) m.set(Math.round(+x.fundingTime / (8 * HOUR)) * 8 * HOUR, +x.fundingRate);
    return m;
  }

  const api = { WF, signals, simulate, folds, walkForward, summarize, fundingMap, inWin, expR, DAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WalkForward = api;
})(typeof self !== 'undefined' ? self : this);
