// Regulile pilotului bracket (v5_rmultiple_partial_trail), traduse 1:1 din
// Newsletter/projects/crypto-trading/tools/bracket_pilot.py și indicators.py,
// ca semnalele din aplicație să fie exact cele din simularea de pe server.
// Nu conține nimic legat de chei sau ordine reale.
(function (root) {
  const P = {
    RULES_VERSION: 'v5_rmultiple_partial_trail',
    PARTIAL_R: 0.75,        // jumătate din poziție se închide la 0.75 × riscul inițial
    PARTIAL_FRACTION: 0.5,
    STOP_BUFFER: 0.01,      // stop la 1% dincolo de minimul/maximul lumânării de intrare
    TRAIL_R_MULTIPLE: 1.0,  // după breakeven, stopul urmărește prețul la 1R distanță
    RSI_LONG_LEVEL: 40,
    RSI_SHORT_LEVEL: 60,
    MAX_HOLD_HOURS: 72,     // doar înainte de profitul parțial
    FEE_PER_SIDE: 0.0005,   // comision Pionex 0.05% pe fiecare parte
    MAX_LEVERAGE: 5,
    MIN_TRADES_VERDICT: 20, // sub atât, orice cifră e zgomot (daily_report.py)
    TARGET_TRADES: 100,     // ținta de încredere din pilot-bracket/context.md
    BOOTSTRAP_ITERATIONS: 2000,
    BOOTSTRAP_CONFIDENCE: 0.9,
  };

  // RSI cu medie simplă pe ultimele 14 variații (exact ca indicators.rsi din proiect).
  function rsi(closes, period = 14) {
    if (closes.length < period + 1) return null;
    let gain = 0, loss = 0;
    for (let i = closes.length - period; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      if (d > 0) gain += d; else if (d < 0) loss -= d;
    }
    const avgGain = gain / period, avgLoss = loss / period;
    if (avgLoss === 0) return 100;
    return 100 - 100 / (1 + avgGain / avgLoss);
  }

  function emaSeries(values, period) {
    if (values.length < period) return [];
    const k = 2 / (period + 1);
    let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
    const out = [prev];
    for (let i = period; i < values.length; i++) { prev = values[i] * k + prev * (1 - k); out.push(prev); }
    return out;
  }
  const ema = (v, p) => { const s = emaSeries(v, p); return s.length ? s[s.length - 1] : null; };

  function macd(closes, fast = 12, slow = 26, signal = 9) {
    if (closes.length < slow + signal) return [null, null];
    const f = emaSeries(closes, fast).slice(slow - fast);
    const s = emaSeries(closes, slow);
    const line = f.map((x, i) => x - s[i]);
    const sig = emaSeries(line, signal);
    return [line[line.length - 1], sig.length ? sig[sig.length - 1] : null];
  }

  // Citirea completă a regulii de intrare pe o listă de prețuri de închidere (cea mai veche prima).
  function read(closes) {
    const trend = ema(closes, 200);
    const rsiNow = rsi(closes), rsiPrev = rsi(closes.slice(0, -1));
    const [macdLine, macdSignal] = macd(closes);
    const price = closes[closes.length - 1];
    const r = { price, trend, rsiNow, rsiPrev, macdLine, macdSignal, side: null };
    if ([trend, rsiNow, rsiPrev, macdLine, macdSignal].some(x => x == null)) { r.missing = true; return r; }
    r.trendUp = price > trend;
    r.macdUp = macdLine > macdSignal;
    if (r.trendUp && rsiPrev < P.RSI_LONG_LEVEL && rsiNow >= P.RSI_LONG_LEVEL && r.macdUp) r.side = 'LONG';
    else if (!r.trendUp && rsiPrev > P.RSI_SHORT_LEVEL && rsiNow <= P.RSI_SHORT_LEVEL && !r.macdUp) r.side = 'SHORT';
    return r;
  }

  // Ce mai lipsește până la un semnal, în cuvinte simple.
  function explain(r) {
    if (r.missing) return 'Prea puțin istoric pentru calcul.';
    if (r.side) return r.side === 'LONG' ? 'SEMNAL LONG: trend în sus, RSI a revenit peste 40, MACD confirmă.' : 'SEMNAL SHORT: trend în jos, RSI a coborât sub 60, MACD confirmă.';
    if (r.trendUp) {
      if (r.rsiNow < P.RSI_LONG_LEVEL) return `Trend în sus. RSI ${r.rsiNow.toFixed(1)} e sub 40: aștept să revină peste 40${r.macdUp ? '' : ' și MACD să se întoarcă în sus'}.`;
      return `Trend în sus. Aștept o corecție: RSI (acum ${r.rsiNow.toFixed(1)}) să coboare sub 40 și apoi să revină.`;
    }
    if (r.rsiNow > P.RSI_SHORT_LEVEL) return `Trend în jos. RSI ${r.rsiNow.toFixed(1)} e peste 60: aștept să coboare sub 60${!r.macdUp ? '' : ' și MACD să se întoarcă în jos'}.`;
    return `Trend în jos. Aștept o revenire: RSI (acum ${r.rsiNow.toFixed(1)}) să urce peste 60 și apoi să coboare.`;
  }

  // Planul unei intrări pe lumânarea de semnal (închisă).
  function plan(side, candle, leverage) {
    const entry = candle.close;
    const stop = side === 'LONG' ? candle.low * (1 - P.STOP_BUFFER) : candle.high * (1 + P.STOP_BUFFER);
    const risk = Math.abs(entry - stop);
    if (!(risk > 0)) return null;
    const dir = side === 'LONG' ? 1 : -1;
    const partial = entry + dir * P.PARTIAL_R * risk;
    // Lichidare aproximativă (marjă izolată, fără marja de întreținere): mișcare de 1/levier împotrivă.
    const liquidation = entry * (1 - dir / leverage);
    const stopLossOnMargin = netLeg(side, entry, stop, 1, leverage);
    return { side, entry, stop, risk, partial, liquidation, stopLossOnMargin, riskPct: risk / entry };
  }

  // Randament net (fracție din marjă, cu comisioane) pentru închiderea unei fracțiuni din poziție.
  function netLeg(side, entry, exit, fraction, leverage) {
    const dir = side === 'LONG' ? 1 : -1;
    return fraction * (dir * (exit / entry - 1) * leverage - P.FEE_PER_SIDE * 2 * leverage);
  }

  function openPosition(sym, side, candle, openedAt, leverage, margin) {
    const p = plan(side, candle, leverage);
    if (!p) return null;
    return {
      sym, side, leverage, margin, rules: P.RULES_VERSION, openedAt,
      entry: p.entry, stop: p.stop, risk: p.risk, initialStop: p.stop,
      partialTaken: false, realizedNet: 0, highestClose: p.entry, lowestClose: p.entry,
      checkedFrom: openedAt,
    };
  }

  function closeRecord(pos, exit, reason, closedAt) {
    const remaining = pos.partialTaken ? 1 - P.PARTIAL_FRACTION : 1;
    const net = pos.realizedNet + netLeg(pos.side, pos.entry, exit, remaining, pos.leverage);
    return {
      sym: pos.sym, side: pos.side, leverage: pos.leverage, margin: pos.margin, rules: pos.rules,
      openedAt: pos.openedAt, closedAt, entry: pos.entry, exit, reason,
      hours: +((closedAt - pos.openedAt) / 3600000).toFixed(2), net,
    };
  }

  // Trece poziția prin lumânări (cea mai veche prima), cu aceeași ordine prudentă ca pilotul:
  // stop inițial, profit parțial, apoi breakeven/trailing, apoi timeout (doar înainte de parțial).
  // Întoarce înregistrarea închisă sau null dacă poziția rămâne deschisă.
  function walk(pos, candles, events) {
    let last = null;
    for (const k of candles) {
      if (k.time < pos.checkedFrom) continue;
      last = k;
      const closedAt = k.time;
      const long = pos.side === 'LONG';
      if (!pos.partialTaken) {
        if (long ? k.low <= pos.stop : k.high >= pos.stop) return closeRecord(pos, pos.stop, 'stop inițial', closedAt);
        const target = pos.entry + (long ? 1 : -1) * P.PARTIAL_R * pos.risk;
        if (long ? k.high >= target : k.low <= target) {
          pos.realizedNet = netLeg(pos.side, pos.entry, target, P.PARTIAL_FRACTION, pos.leverage);
          pos.partialTaken = true;
          pos.stop = pos.entry;
          pos.highestClose = k.close; pos.lowestClose = k.close;
          if (events) events.push({ type: 'partial', sym: pos.sym, price: target, at: closedAt });
          continue;
        }
        if ((closedAt - pos.openedAt) / 3600000 >= P.MAX_HOLD_HOURS) return closeRecord(pos, k.close, 'timeout 72h', closedAt);
        continue;
      }
      if (long ? k.low <= pos.stop : k.high >= pos.stop) {
        return closeRecord(pos, pos.stop, pos.stop === pos.entry ? 'breakeven' : 'trailing stop', closedAt);
      }
      if (long) { pos.highestClose = Math.max(pos.highestClose, k.close); pos.stop = Math.max(pos.stop, pos.highestClose - P.TRAIL_R_MULTIPLE * pos.risk); }
      else { pos.lowestClose = Math.min(pos.lowestClose, k.close); pos.stop = Math.min(pos.stop, pos.lowestClose + P.TRAIL_R_MULTIPLE * pos.risk); }
    }
    if (last) pos.checkedFrom = last.time; // lumânarea încă deschisă se reverifică data viitoare
    return null;
  }

  // ---------- execuție realistă (modelul „real”, Etapa 1) ----------
  // Regulile de intrare și de ieșire sunt aceleași ca mai sus; se schimbă doar cum se execută ordinele:
  // - semnalul se confirmă la închiderea lumânării; intrarea se face la DESCHIDEREA lumânării următoare (ordin de piață);
  // - ordinele de piață (intrare, stop, timeout) au slippage împotriva ta; stopul are slippage dublu;
  // - dacă piața deschide dincolo de stop (gap), ieșirea e la prețul de deschidere, nu la nivelul ideal al stopului;
  // - profitul parțial e ordin limită: se execută exact la țintă, fără slippage;
  // - comisionul se plătește pe valoarea notională efectiv tranzacționată la intrare și la ieșire;
  // - funding-ul se aplică la fiecare decontare (00:00, 08:00, 16:00 UTC) cât poziția e deschisă.
  // Toate valorile sunt fracții din marja alocată. Levierul se aplică o singură dată: notional = marjă × levier.
  const SLIPPAGE = { optimist: 0.0001, baza: 0.0003, stresat: 0.001 }; // pe fiecare execuție de piață
  const STOP_SLIP_MULT = 2;
  const FUNDING_EVERY = 8 * 3600000; // decontări la 00, 08, 16 UTC
  function costs(settings) {
    const slipName = SLIPPAGE[settings && settings.slip] != null ? settings.slip : 'baza';
    return {
      fee: settings && settings.feeRate != null ? settings.feeRate : P.FEE_PER_SIDE, // taker: ordine de piață și stop
      feeMaker: settings && settings.feeMaker != null ? settings.feeMaker : 0.0002, // maker: ordine limită (parțial, țintă)
      slipName, slip: SLIPPAGE[slipName], stopMult: STOP_SLIP_MULT,
      funding8h: settings && settings.funding8h != null ? settings.funding8h : 0.0001,
    };
  }
  const buyFill = (dir, price, s) => price * (1 + dir * s); // intrarea: LONG cumpără, SHORT vinde
  const sellFill = (dir, price, s) => price * (1 - dir * s); // ieșirea: LONG vinde, SHORT cumpără

  // Deschide poziția: semnal pe lumânarea închisă `sig`, intrare la deschiderea lumânării `next`.
  // Întoarce null dacă setup-ul e invalidat (prețul de intrare e deja dincolo de stop).
  // `cfg` (opțional, doar pentru testele de variante din Etapa 4): { stopBuffer, partialR, trailR }.
  // Fără cfg, regulile sunt exact cele de bază (v5).
  const long_ = side => side === 'LONG';
  function openReal(sym, side, sig, next, leverage, margin, c, cfg) {
    const dir = side === 'LONG' ? 1 : -1;
    const buf = cfg && cfg.stopBuffer != null ? cfg.stopBuffer : P.STOP_BUFFER;
    const stop = side === 'LONG' ? sig.low * (1 - buf) : sig.high * (1 + buf);
    let entryTrigger = next.open, entry = buyFill(dir, entryTrigger, c.slip), entryMaker = false;
    // Varianta cu ordin limită: ordinul stă la prețul de închidere al semnalului cât ține lumânarea următoare.
    // Se execută doar dacă prețul trece prin el (nu doar îl atinge: alții pot fi înaintea ta la coadă);
    // dacă lumânarea deschide deja dincolo de el, în favoarea ta, se execută la deschidere. Comision maker, fără slippage.
    if (cfg && cfg.limitEntry) {
      const L = sig.close;
      if (long_(side) ? next.open <= L : next.open >= L) entryTrigger = next.open;
      else if (long_(side) ? next.low < L : next.high > L) entryTrigger = L;
      else return { unfilled: true };
      entry = entryTrigger; entryMaker = true;
    }
    if (!(dir * (entry - stop) > 0)) return null;
    const risk = Math.abs(entry - stop);
    return {
      model: 'real', sym, side, leverage, margin, rules: P.RULES_VERSION, costs: c,
      signalAt: sig.time, signalPrice: sig.close, openedAt: next.time, entryTrigger, entry, stop, risk, initialStop: stop,
      partialTaken: false, legs: [], funding: 0, fundingN: 0, fundingEst: 0, fundT: next.time,
      highestClose: entry, lowestClose: entry, checkedFrom: next.time, ...(cfg ? { cfg } : {}), ...(entryMaker ? { entryMaker } : {}),
    };
  }
  const partialR = pos => pos.cfg && pos.cfg.partialR != null ? pos.cfg.partialR : P.PARTIAL_R;
  const trailR = pos => pos.cfg && pos.cfg.trailR != null ? pos.cfg.trailR : P.TRAIL_R_MULTIPLE;
  function partialPrice(pos) { return pos.entry + (pos.side === 'LONG' ? 1 : -1) * partialR(pos) * pos.risk; }
  // O „bucată” închisă: PnL brut din prețurile efective, comisioane pe notional, slippage = brut ideal − brut efectiv.
  // Intrarea e ordin de piață (taker); ieșirea e taker, sau maker când e ordin limită (profitul parțial).
  function leg(pos, frac, exitTrigger, exitFill, maker) {
    const dir = pos.side === 'LONG' ? 1 : -1, L = pos.leverage, c = pos.costs;
    const gross = frac * dir * (exitFill / pos.entry - 1) * L;
    const ideal = frac * dir * (exitTrigger / pos.entryTrigger - 1) * L;
    const exitFee = maker ? (c.feeMaker != null ? c.feeMaker : c.fee) : c.fee;
    const entryFee = pos.entryMaker ? (c.feeMaker != null ? c.feeMaker : c.fee) : c.fee;
    const fees = frac * L * (entryFee + exitFee * exitFill / pos.entry);
    return { frac, exitTrigger, exitFill, gross, fees, slip: ideal - gross };
  }
  function remainingFrac(pos) { return pos.partialTaken ? 1 - P.PARTIAL_FRACTION : 1; }
  // Funding pentru decontările trecute până la momentul t. `live(s)` dă rata publicată de bursă pentru decontarea s,
  // dacă aplicația a citit-o; altfel se folosește rata presupusă din setări și decontarea e marcată „estimată”.
  function applyFunding(pos, t, live) {
    const dir = pos.side === 'LONG' ? 1 : -1;
    for (let s = Math.floor(pos.fundT / FUNDING_EVERY + 1) * FUNDING_EVERY; s <= t; s += FUNDING_EVERY) {
      if (s <= pos.openedAt) continue;
      const lr = typeof live === 'function' ? live(pos.sym, s) : null;
      const fresh = lr != null;
      const rate = fresh ? lr : pos.costs.funding8h;
      pos.funding -= dir * rate * remainingFrac(pos) * pos.leverage; // rată pozitivă: LONG plătește, SHORT primește
      pos.fundingN++; if (!fresh) pos.fundingEst++;
    }
    if (t > pos.fundT) pos.fundT = t;
  }
  function closeReal(pos, exitTrigger, exitFill, reason, closedAt, live) {
    applyFunding(pos, closedAt, live);
    const legs = pos.legs.concat([leg(pos, remainingFrac(pos), exitTrigger, exitFill)]);
    const sum = k => legs.reduce((a, l) => a + l[k], 0);
    const gross = sum('gross'), fees = sum('fees'), slip = sum('slip'), net = gross - fees + pos.funding;
    return {
      model: 'real', sym: pos.sym, side: pos.side, leverage: pos.leverage, margin: pos.margin, rules: pos.rules,
      openedAt: pos.openedAt, closedAt, signalAt: pos.signalAt, signalPrice: pos.signalPrice,
      initialStop: pos.initialStop, riskFrac: pos.risk / pos.entry * pos.leverage, // 1R ca fracție din marjă
      entryTrigger: pos.entryTrigger, entry: pos.entry, exitTrigger, exit: exitFill, reason, legs,
      hours: +((closedAt - pos.openedAt) / 3600000).toFixed(2),
      gross, fees, slip, funding: pos.funding, fundingN: pos.fundingN, fundingEst: pos.fundingEst,
      net, netUsdt: net * pos.margin, costs: pos.costs,
    };
  }
  // Ca walk(), cu execuție realistă. Ordinea prudentă rămâne: în aceeași lumânare, stopul înaintea țintei.
  function walkReal(pos, candles, events, live) {
    let last = null;
    const long = pos.side === 'LONG', dir = long ? 1 : -1, c = pos.costs;
    const stopFill = trig => sellFill(dir, trig, c.slip * c.stopMult);
    const stopHit = k => {
      if (long ? k.open <= pos.stop : k.open >= pos.stop) return k.open; // gap dincolo de stop: ieșire la deschidere
      if (long ? k.low <= pos.stop : k.high >= pos.stop) return pos.stop;
      return null;
    };
    for (const k of candles) {
      if (k.time < pos.checkedFrom) continue;
      last = k;
      applyFunding(pos, k.time, live);
      const at = k.time;
      if (!pos.partialTaken) {
        const t = stopHit(k);
        if (t != null) return closeReal(pos, t, stopFill(t), t === pos.stop ? 'stop inițial' : 'stop inițial (gap)', at, live);
        const target = partialPrice(pos);
        if (long ? k.high >= target : k.low <= target) {
          pos.legs.push(leg(pos, P.PARTIAL_FRACTION, target, target, true));
          pos.partialTaken = true; pos.partialAt = at;
          pos.stop = pos.entry;
          pos.highestClose = k.close; pos.lowestClose = k.close;
          if (events) events.push({ type: 'partial', sym: pos.sym, price: target, at });
          continue;
        }
        if ((at - pos.openedAt) / 3600000 >= P.MAX_HOLD_HOURS) return closeReal(pos, k.close, sellFill(dir, k.close, c.slip), 'timeout 72h', at, live);
        continue;
      }
      const t = stopHit(k);
      if (t != null) {
        const why = pos.stop === pos.entry ? 'breakeven' : 'trailing stop';
        return closeReal(pos, t, stopFill(t), t === pos.stop ? why : why + ' (gap)', at, live);
      }
      if (long) { pos.highestClose = Math.max(pos.highestClose, k.close); pos.stop = Math.max(pos.stop, pos.highestClose - trailR(pos) * pos.risk); }
      else { pos.lowestClose = Math.min(pos.lowestClose, k.close); pos.stop = Math.min(pos.stop, pos.lowestClose + trailR(pos) * pos.risk); }
    }
    if (last) pos.checkedFrom = last.time;
    return null;
  }
  // Rezultatul pe marjă dacă poziția s-ar închide acum la piață (cu comisioane, slippage și funding-ul de până acum).
  function markReal(pos, price) {
    const dir = pos.side === 'LONG' ? 1 : -1;
    const legs = pos.legs.concat([leg(pos, remainingFrac(pos), price, sellFill(dir, price, pos.costs.slip))]);
    return legs.reduce((a, l) => a + l.gross - l.fees, 0) + pos.funding;
  }

  // Monte Carlo (bootstrap), ca _bootstrap_mean_ci din daily_report.py: interval de 90% pentru media pe tranzacție.
  function bootstrapCI(rewards) {
    const n = rewards.length;
    if (n < P.MIN_TRADES_VERDICT) return null;
    const means = [];
    for (let i = 0; i < P.BOOTSTRAP_ITERATIONS; i++) {
      let s = 0;
      for (let j = 0; j < n; j++) s += rewards[(Math.random() * n) | 0];
      means.push(s / n);
    }
    means.sort((a, b) => a - b);
    const lo = Math.floor((1 - P.BOOTSTRAP_CONFIDENCE) / 2 * P.BOOTSTRAP_ITERATIONS);
    const hi = Math.floor((1 + P.BOOTSTRAP_CONFIDENCE) / 2 * P.BOOTSTRAP_ITERATIONS) - 1;
    return [means[lo], means[hi]];
  }

  const api = { P, rsi, ema, emaSeries, macd, read, explain, plan, netLeg, openPosition, walk, bootstrapCI,
    SLIPPAGE, costs, openReal, walkReal, markReal, partialPrice, buyFill, sellFill, FUNDING_EVERY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Pilot = api;
})(typeof self !== 'undefined' ? self : this);
