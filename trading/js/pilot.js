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

  const api = { P, rsi, ema, emaSeries, macd, read, explain, plan, netLeg, openPosition, walk, bootstrapCI };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Pilot = api;
})(typeof self !== 'undefined' ? self : this);
