// Crypto AI — statistica tranzacțiilor simulate (Etapa 2).
// Fără dependențe: rulează în aplicație și în Node (pentru teste).
// Indicatorul principal e rezultatul NET în USDT pe un cont simulat, nu procentul de tranzacții câștigătoare.
(function (root) {
  'use strict';

  const MIN_SAMPLE = 20;  // sub atât: EȘANTION INSUFICIENT
  const GOOD_SAMPLE = 100;

  const sumBy = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
  const usdt = (r, k) => (r[k] || 0) * r.margin;
  const netUsdt = r => r.netUsdt != null ? r.netUsdt : r.net * r.margin;

  // Contul simulat: tranzacțiile se reiau în ordinea în care s-au deschis și închis.
  // Marja unei tranzacții vine din soldul liber (sold − marja blocată în pozițiile deschise). Dacă soldul liber e mai
  // mic decât marja setată, tranzacția se face cu cât a rămas (rezultatul se micșorează proporțional); sub 1 USDT e
  // „sărită”: n-ai fi avut bani pentru ea. Așa, pierderile scad mărimea tranzacțiilor următoare, ca în realitate.
  const MIN_MARGIN = 1;
  function account(rows, startBalance) {
    const ev = [];
    // La aceeași oră: întâi închiderile (eliberează marja), apoi deschiderile; o tranzacție închisă chiar în
    // lumânarea de intrare se închide după propria deschidere.
    rows.forEach((r, i) => { ev.push({ t: r.openedAt, k: 1, i }); ev.push({ t: r.closedAt, k: r.closedAt <= r.openedAt ? 2 : 0, i }); });
    ev.sort((a, b) => a.t - b.t || a.k - b.k);
    let eq = startBalance, locked = 0, peak = startBalance, maxDD = 0, maxDDpct = 0;
    let openRisk = 0, maxOpenRisk = 0, maxConcurrent = 0, maxSameDir = 0, scaled = 0;
    const open = new Map(), taken = [], skipped = [], curve = [{ t: rows.length ? Math.min(...rows.map(r => r.openedAt)) : 0, eq }];
    for (const e of ev) {
      const r = rows[e.i];
      if (e.k === 1) {
        const free = eq - locked;
        if (free < MIN_MARGIN) { skipped.push(r); continue; }
        const used = Math.min(r.margin, free), k = used / r.margin;
        const x = k < 1 ? { ...r, margin: used, netUsdt: netUsdt(r) * k, scaled: true } : r;
        open.set(e.i, x); locked += x.margin; if (x.scaled) scaled++;
        openRisk += (x.riskFrac || 0) * x.margin;
        maxOpenRisk = Math.max(maxOpenRisk, openRisk);
        maxConcurrent = Math.max(maxConcurrent, open.size);
        const longs = [...open.values()].filter(x => x.side === 'LONG').length;
        maxSameDir = Math.max(maxSameDir, longs, open.size - longs);
      } else if (open.has(e.i)) {
        const x = open.get(e.i);
        open.delete(e.i); locked -= x.margin; openRisk -= (x.riskFrac || 0) * x.margin;
        eq += netUsdt(x); taken.push(x);
        curve.push({ t: r.closedAt, eq });
        peak = Math.max(peak, eq);
        maxDD = Math.max(maxDD, peak - eq);
        if (peak > 0) maxDDpct = Math.max(maxDDpct, (peak - eq) / peak);
      }
    }
    return { start: startBalance, end: eq, taken, skipped, scaled, maxDD, maxDDpct, maxOpenRisk, maxConcurrent, maxSameDir, curve };
  }

  function longestLossStreak(rows) {
    let cur = 0, best = 0;
    rows.slice().sort((a, b) => a.closedAt - b.closedAt).forEach(r => { cur = netUsdt(r) < 0 ? cur + 1 : 0; best = Math.max(best, cur); });
    return best;
  }

  // Luni ca perioade de raportare (de la cea mai veche la cea mai nouă).
  function weekKey(t) { const d = new Date(t); const day = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day); }

  function perf(rows, startBalance) {
    const acc = account(rows, startBalance);
    const R = acc.taken; // doar ce ar fi încăput în cont
    const n = R.length;
    const nets = R.map(netUsdt);
    const wins = nets.filter(x => x > 0), losses = nets.filter(x => x < 0);
    const grossWin = sumBy(wins, x => x), grossLoss = -sumBy(losses, x => x);
    const withR = R.filter(r => r.riskFrac > 0);
    const marginUsed = sumBy(R, r => r.margin);
    const by = key => {
      const m = new Map();
      R.forEach(r => { const k = key(r); const x = m.get(k) || { key: k, n: 0, net: 0 }; x.n++; x.net += netUsdt(r); m.set(k, x); });
      return [...m.values()];
    };
    return {
      n, skipped: acc.skipped.length, scaled: acc.scaled,
      net: sumBy(nets, x => x),
      retOnMargin: marginUsed ? sumBy(nets, x => x) / marginUsed : null, // net / marja totală folosită
      retOnStart: startBalance ? (acc.end - startBalance) / startBalance : null,
      expUsdt: n ? sumBy(nets, x => x) / n : null,
      expR: withR.length ? sumBy(withR, r => r.net / r.riskFrac) / withR.length : null, nR: withR.length,
      pf: grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : null),
      avgWin: wins.length ? grossWin / wins.length : null,
      avgLoss: losses.length ? -grossLoss / losses.length : null,
      winRate: n ? wins.length / n : null,
      maxDD: acc.maxDD, maxDDpct: acc.maxDDpct, lossStreak: longestLossStreak(R),
      fees: sumBy(R, r => usdt(r, 'fees')), slip: sumBy(R, r => usdt(r, 'slip')), funding: sumBy(R, r => usdt(r, 'funding')),
      byCoin: by(r => r.sym).sort((a, b) => b.net - a.net),
      byWeek: by(r => weekKey(r.closedAt)).sort((a, b) => a.key - b.key),
      account: acc,
      sample: n < MIN_SAMPLE ? 'insuficient' : n < GOOD_SAMPLE ? 'mic' : 'ok',
    };
  }

  // Monte Carlo pe blocuri: tranzacțiile apropiate în timp pot fi din același regim de piață, așa că
  // nu le amestecăm una câte una, ci în blocuri consecutive (circulare) de lungime ~√n.
  // Rezultatul e un interval INFORMATIV pentru media pe tranzacție, nu o dovadă de profitabilitate.
  function blockBootstrapCI(values, iterations = 2000, conf = 0.9, rnd = Math.random) {
    const n = values.length;
    if (n < MIN_SAMPLE) return null;
    const b = Math.max(2, Math.round(Math.sqrt(n)));
    const means = [];
    for (let it = 0; it < iterations; it++) {
      let s = 0, k = 0;
      while (k < n) {
        const start = (rnd() * n) | 0;
        for (let j = 0; j < b && k < n; j++, k++) s += values[(start + j) % n];
      }
      means.push(s / n);
    }
    means.sort((x, y) => x - y);
    return { lo: means[Math.floor((1 - conf) / 2 * iterations)], hi: means[Math.floor((1 + conf) / 2 * iterations) - 1], block: b, iterations, conf };
  }

  const api = { MIN_SAMPLE, GOOD_SAMPLE, perf, account, blockBootstrapCI, longestLossStreak };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Stats = api;
})(typeof self !== 'undefined' ? self : this);
