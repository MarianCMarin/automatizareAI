// Crypto AI — strategii noi de testat (ideile ChatGPT din 30.12.2026), separate de regulile live (v5).
// Doar pentru testul walk-forward: nu deschid poziții live și nu deblochează nimic.
//  1. Breakout Donchian (canal 20 / 55 / 100), stop 2×ATR20, ieșire pe canalul de 20.
//  2. Volatility squeeze: compresie ATR, apoi spargerea canalului de 20; stop 1,5×ATR, țintă 3×ATR, maximum 20 de lumânări.
//  3. Funding extrem (doar 4h): funding peste percentila 90 / sub 10, apoi confirmare de preț; stop 1,5×ATR, țintă 2R, maximum 12 lumânări.
// Reguli comune: semnal doar pe lumânarea închisă, intrare la deschiderea următoarei, canalele folosesc doar lumânările
// DINAINTEA lumânării semnalului, o poziție pe monedă, fără piramidare, comisioane taker, slippage și funding real.
(function (root) {
  'use strict';
  const Pilot = root.Pilot || (typeof require !== 'undefined' ? require('./pilot.js') : null);
  const HOUR = 3600000;

  // Lumânări de h ore din cele de 1h: doar grupuri complete, aliniate la UTC (4h: 00, 04, 08…; 1 zi: 00:00 UTC).
  function aggregate(candles, h) {
    const out = [], P = h * HOUR;
    for (let i = 0; i + h - 1 < candles.length; i++) {
      const a = candles[i];
      if (a.time % P !== 0) continue;
      const g = candles.slice(i, i + h);
      if (g[h - 1].time - a.time !== (h - 1) * HOUR) continue;
      out.push({ time: a.time, open: a.open, high: Math.max(...g.map(k => k.high)), low: Math.min(...g.map(k => k.low)), close: g[h - 1].close });
    }
    return out;
  }

  // ATR Wilder pe 20 de lumânări (null până are destul istoric).
  function atrWilder(b, p = 20) {
    const out = new Array(b.length).fill(null);
    let prev = null, sum = 0;
    for (let i = 1; i < b.length; i++) {
      const tr = Math.max(b[i].high - b[i].low, Math.abs(b[i].high - b[i - 1].close), Math.abs(b[i].low - b[i - 1].close));
      if (i <= p) { sum += tr; if (i === p) out[i] = prev = sum / p; }
      else out[i] = prev = (prev * (p - 1) + tr) / p;
    }
    return out;
  }
  // Maximul / minimul din cele n lumânări DINAINTEA lui i (fără lumânarea i).
  const hiPrev = (b, i, n) => { let m = -Infinity; for (let j = i - n; j < i; j++) m = Math.max(m, b[j].high); return m; };
  const loPrev = (b, i, n) => { let m = Infinity; for (let j = i - n; j < i; j++) m = Math.min(m, b[j].low); return m; };
  // Câte lumânări consecutive fără gol se termină la i.
  function runs(b, ms) { const r = []; b.forEach((k, i) => r.push(i && k.time - b[i - 1].time === ms ? r[i - 1] + 1 : 1)); return r; }

  // ---------- semnalele ----------
  // Fiecare întoarce, pe lumânarea închisă i: { side, stopDist, targetDist?, maxBars?, trendExit? } sau null.
  function donchianSignals(b, ms, n) {
    const atr = atrWilder(b), run = runs(b, ms);
    return b.map((k, i) => {
      if (i < n || atr[i] == null || run[i] < n + 1) return null;
      const side = k.close > hiPrev(b, i, n) ? 'LONG' : k.close < loPrev(b, i, n) ? 'SHORT' : null;
      return side ? { side, stopDist: 2 * atr[i], trendExit: 20 } : null;
    });
  }
  // Percentila ATR20 la i față de cele 100 de valori dinainte (fără valoarea curentă).
  function atrPctRank(atr, i, n = 100) {
    if (i < n || atr[i - n] == null || atr[i] == null) return null;
    let below = 0; for (let j = i - n; j < i; j++) if (atr[j] < atr[i]) below++;
    return below / n;
  }
  function squeezeSignals(b, ms, stats) {
    const atr = atrWilder(b), run = runs(b, ms);
    const pr = b.map((_, i) => atrPctRank(atr, i));
    return b.map((k, i) => {
      if (i < 131 || run[i] < 131) return null;
      const side = k.close > hiPrev(b, i, 20) ? 'LONG' : k.close < loPrev(b, i, 20) ? 'SHORT' : null;
      if (!side) return null;
      let squeezed = false; for (let j = i - 10; j < i; j++) if (pr[j] != null && pr[j] < 0.2) squeezed = true; // compresie în ultimele 10 lumânări complete
      if (!squeezed) { if (stats) stats.filtered++; return null; }
      if (stats) stats.kept++;
      return { side, stopDist: 1.5 * atr[i], targetDist: 3 * atr[i], maxBars: 20 };
    });
  }
  // funding: listă sortată [{ t, r }] cu ratele finalizate (t = ora decontării).
  function fundingSignals(b, ms, funding, stats) {
    const atr = atrWilder(b), run = runs(b, ms), out = new Array(b.length).fill(null);
    const F = funding.slice().sort((x, y) => x.t - y.t);
    let prevExtreme = 0, k0 = 0;
    for (let k = 180; k < F.length; k++) {
      const hist = F.slice(k - 180, k).map(x => x.r);
      const below = hist.filter(x => x < F[k].r).length / 180, above = hist.filter(x => x > F[k].r).length / 180;
      const ext = below > 0.9 ? -1 : above > 0.9 ? 1 : 0; // −1: funding foarte mare → setup SHORT; +1: foarte mic → setup LONG
      if (!ext || ext === prevExtreme) { prevExtreme = ext; continue; } // un singur eveniment cât timp rămâne extrem
      prevExtreme = ext;
      if (stats) stats.events++;
      while (k0 < b.length && b[k0].time < F[k].t) k0++;
      // următoarele 6 lumânări care încep după decontare (rata e deja cunoscută)
      for (let i = k0; i < Math.min(b.length, k0 + 6); i++) {
        if (i < 20 || atr[i] == null || run[i] < 21) continue;
        const side = ext < 0 ? (b[i].close < loPrev(b, i, 10) ? 'SHORT' : null) : (b[i].close > hiPrev(b, i, 10) ? 'LONG' : null);
        if (side) { out[i] = { side, stopDist: 1.5 * atr[i], targetDist: 3 * atr[i], maxBars: 12 }; if (stats) stats.confirmed++; break; }
      }
    }
    return out;
  }

  // ---------- simularea ----------
  // Intrare la deschiderea lumânării de după semnal (ordin de piață, slippage). Stop intrabar (slippage dublu; la gap,
  // ieșire la deschidere). Ținta e ordin limită (maker, fără slippage). În aceeași lumânare, stopul e considerat primul.
  // Ieșirea de trend și cea la timp se decid la închidere și se execută la deschiderea următoarei (ordin de piață).
  function simulate(sym, b, ms, sig, opt) {
    const c = opt.costs, L = opt.leverage, trades = [];
    let pos = null;
    const fundRate = t => { const r = opt.funding ? opt.funding(sym, t) : null; return r == null ? { r: c.funding8h, est: 1 } : { r, est: 0 }; };
    const close = (exitTrig, exitFill, maker, reason, at) => {
      const dir = pos.dir;
      let funding = 0, fN = 0, fE = 0;
      for (let s = Math.floor(pos.openedAt / Pilot.FUNDING_EVERY + 1) * Pilot.FUNDING_EVERY; s <= at; s += Pilot.FUNDING_EVERY) {
        const f = fundRate(s); funding -= dir * f.r * L; fN++; fE += f.est;
      }
      const gross = dir * (exitFill / pos.entry - 1) * L, ideal = dir * (exitTrig / pos.entryTrigger - 1) * L;
      const fees = L * (c.fee + (maker ? c.feeMaker : c.fee) * exitFill / pos.entry);
      const net = gross - fees + funding;
      trades.push({ model: 'strat', strategy: opt.id, sym, side: dir > 0 ? 'LONG' : 'SHORT', leverage: L, margin: opt.margin, openedAt: pos.openedAt, closedAt: at,
        entryTrigger: pos.entryTrigger, entry: pos.entry, exitTrigger: exitTrig, exit: exitFill, reason, bars: pos.bars,
        riskFrac: pos.stopDist / pos.entry * L, gross, fees, slip: ideal - gross, funding, fundingN: fN, fundingEst: fE, net, netUsdt: net * opt.margin, iv: opt.iv });
      pos = null;
    };
    for (let i = 0; i < b.length; i++) {
      const k = b[i];
      if (pos && pos.exitNext) {
        close(k.open, Pilot.sellFill(pos.dir, k.open, c.slip), false, pos.exitNext, k.time);
      } else if (pos) {
        const long = pos.dir > 0;
        let t = null;
        if (long ? k.open <= pos.stop : k.open >= pos.stop) t = k.open; else if (long ? k.low <= pos.stop : k.high >= pos.stop) t = pos.stop;
        if (t != null) close(t, Pilot.sellFill(pos.dir, t, c.slip * c.stopMult), false, t === pos.stop ? 'stop' : 'stop (gap)', k.time);
        else if (pos.target != null && (long ? k.high >= pos.target : k.low <= pos.target)) {
          const fill = long ? Math.max(k.open, pos.target) : Math.min(k.open, pos.target);
          close(fill, fill, true, 'țintă', k.time);
        }
      }
      if (pos) {
        pos.bars++;
        const s = pos.sig;
        if (s.trendExit && i >= s.trendExit && (pos.dir > 0 ? k.close < loPrev(b, i, s.trendExit) : k.close > hiPrev(b, i, s.trendExit))) pos.exitNext = 'ieșire de trend';
        else if (s.maxBars && pos.bars >= s.maxBars) pos.exitNext = `timp (${s.maxBars} lumânări)`;
      }
      const nx = b[i + 1];
      if (!pos && sig[i] && nx && nx.time - k.time === ms) {
        const s = sig[i], dir = s.side === 'LONG' ? 1 : -1, entry = Pilot.buyFill(dir, nx.open, c.slip);
        pos = { dir, sig: s, openedAt: nx.time, entryTrigger: nx.open, entry, stopDist: s.stopDist, stop: entry - dir * s.stopDist,
          target: s.targetDist != null ? entry + dir * s.targetDist : null, bars: 0 };
      }
    }
    const open = pos && { sym, side: pos.dir > 0 ? 'LONG' : 'SHORT', openedAt: pos.openedAt, entryTrigger: pos.entryTrigger, entry: pos.entry,
      stop: pos.stop, target: pos.target, bars: pos.bars, riskFrac: pos.stopDist / pos.entry * L };
    return { trades, openAtEnd: pos ? 1 : 0, open };
  }

  // Lista strategiilor testate, pe intervale separate (4h și 1 zi nu se amestecă).
  const LIST = [
    { id: 'D20', idea: 1, name: 'Donchian 20', sig: (b, ms) => donchianSignals(b, ms, 20) },
    { id: 'D55', idea: 1, name: 'Donchian 55', sig: (b, ms) => donchianSignals(b, ms, 55) },
    { id: 'D100', idea: 1, name: 'Donchian 100', sig: (b, ms) => donchianSignals(b, ms, 100) },
    { id: 'SQ', idea: 2, name: 'Squeeze + breakout', sig: (b, ms, f, st) => squeezeSignals(b, ms, st) },
    { id: 'FX', idea: 3, name: 'Funding extrem', only: '4h', sig: (b, ms, f, st) => fundingSignals(b, ms, f, st) },
  ];
  const TF = {
    '4h': { h: 4, trainDays: 180, warmDays: 60 },
    '1d': { h: 24, trainDays: 365, warmDays: 130 },
  };

  const api = { aggregate, atrWilder, hiPrev, loPrev, atrPctRank, donchianSignals, squeezeSignals, fundingSignals, simulate, LIST, TF };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Strategies = api;
})(typeof self !== 'undefined' ? self : this);
