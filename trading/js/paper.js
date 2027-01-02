// Crypto AI — pista pe hârtie „Donchian 4h · doar LONG” (de la 31.12.2026, 00:00 UTC).
// Regulile și limitele de mai jos au fost fixate ÎNAINTE de start și nu se schimbă după rezultate.
// Futures cu levier: comision taker, slippage și funding. Levierul scade marja blocată, nu mărește riscul.
// Fără ordine pe exchange: doar simulare pe prețuri publice. Nu deblochează nimic.
//
// Două niveluri, ținute separat:
//  1. Regula: toate semnalele, o poziție pe monedă, fără limită de cont. Pe ele se judecă strategia.
//  2. Contul: 30 USDT virtuali, cu limitele de risc. Arată ce ar fi suportat un cont real.
// Totul se recalculează din lumânări de la START, deci dacă telefonul stă închis nu se pierde nimic.
(function (root) {
  'use strict';
  const node = typeof require !== 'undefined' && typeof module !== 'undefined';
  const Pilot = root.Pilot || (node ? require('./pilot.js') : null);
  const Strategies = root.Strategies || (node ? require('./strategies.js') : null);
  const Stats = root.Stats || (node ? require('./stats.js') : null);
  const HOUR = 3600000, MS = 4 * HOUR, DAY = 24 * HOUR;

  const CFG = Object.freeze({
    START: Date.UTC(2026, 11, 31), WARM_BARS: 400,
    BALANCE: 30, RISK: 0.005, MAX_RISK: 0.01, MAX_POS: 2, MAX_LEV: 2, STOP_DD: 0.10,
    MIN_DAYS: 90, MIN_TRADES: 100, REVIEW_DAYS: 180,
    COSTS: { feeRate: 0.0005, feeMaker: 0.0002, funding8h: 0.0001 },
  });
  // Minimul real la Pionex futures, citit din API-ul public pe 02.01.2027: 1 USDT și cantitatea minimă, care e și pasul.
  // Ține doar de afișare: nu schimbă semnalele, mărimea pozițiilor pe hârtie sau judecata.
  const MIN_USDT = 1, MIN_QTY = Object.freeze({ BTC: 0.0001, ETH: 0.001, SOL: 0.01, BNB: 0.01, XRP: 1, DOGE: 1, ADA: 1, AVAX: 0.1, LINK: 0.01, DOT: 0.1, LTC: 0.001, TRX: 1 });
  const minOrder = (sym, price) => Math.max(MIN_USDT, Math.ceil(MIN_USDT / ((MIN_QTY[sym] || 1) * price) - 1e-9) * (MIN_QTY[sym] || 1) * price);
  // Candidatul principal e ales dinainte: D100. Celelalte două sunt doar comparatoare, cu conturi separate.
  const RULES = [{ id: 'D100', n: 100, main: true }, { id: 'D55', n: 55 }, { id: 'D20', n: 20 }];
  const FROM = CFG.START - CFG.WARM_BARS * MS;

  // Nivelul 1. `bars` începe la FROM și poate conține la final lumânarea în curs.
  function runRule(sym, bars, n, funding, slip = 'baza', start = CFG.START) {
    const sig = Strategies.donchianSignals(bars, MS, n)
      .map((s, i) => s && s.side === 'LONG' && bars[i].time + MS >= start ? s : null);
    const r = Strategies.simulate(sym, bars, MS, sig, { costs: Pilot.costs({ ...CFG.COSTS, slip }), leverage: 1, margin: 1, id: 'D' + n, iv: '4h', funding });
    return { trades: r.trades, open: r.open || null };
  }

  // Nivelul 2. Mărimea vine din distanța până la stop; levierul e doar o limită, nu o metodă de a stabili riscul.
  // La semnale simultane se respectă ordinea fixă a monedelor. Un stop atins în timpul lumânării eliberează locul
  // abia la sfârșitul ei (nu știm ora exactă), ca să nu folosim informație din viitor.
  function account(trades, open, order) {
    const items = trades.map(t => ({ ...t, endAt: t.reason === 'stop' ? t.closedAt + MS : t.closedAt }))
      .concat(open.map(o => ({ ...o, endAt: null })));
    const ev = [];
    items.forEach(x => { ev.push({ t: x.openedAt, k: 1, x }); if (x.endAt != null) ev.push({ t: x.endAt, k: 0, x }); });
    ev.sort((a, b) => a.t - b.t || a.k - b.k || order.indexOf(a.x.sym) - order.indexOf(b.x.sym));
    let eq = CFG.BALANCE, peak = eq, maxDD = 0, haltedAt = null;
    const held = new Map(), taken = [], skipped = { locuri: 0, oprit: 0 };
    for (const { t, k, x } of ev) {
      if (k === 1) {
        if (haltedAt != null) { skipped.oprit++; continue; }
        const used = [...held.values()].reduce((a, h) => ({ risk: a.risk + h.risk, notional: a.notional + h.notional }), { risk: 0, notional: 0 });
        const risk = Math.min(CFG.RISK * eq, CFG.MAX_RISK * eq - used.risk);
        const notional = Math.min(risk / x.riskFrac, CFG.MAX_LEV * eq - used.notional);
        if (held.size >= CFG.MAX_POS || !(notional > 0)) { skipped.locuri++; continue; }
        held.set(x, { risk: notional * x.riskFrac, notional });
      } else if (held.has(x)) {
        const h = held.get(x); held.delete(x);
        const pnl = h.notional * x.net;
        eq += pnl; peak = Math.max(peak, eq);
        const dd = 1 - eq / peak; maxDD = Math.max(maxDD, dd);
        taken.push({ ...x, ...h, pnl });
        if (dd >= CFG.STOP_DD - 1e-12 && haltedAt == null) haltedAt = t;
      }
    }
    const openTaken = [...held.entries()].map(([x, h]) => ({ ...x, ...h }));
    const all = taken.concat(openTaken);
    return { eq, peak, maxDD, haltedAt, taken, open: openTaken, skipped, belowMin: all.filter(x => x.notional < minOrder(x.sym, x.entry)).length,
      avgNotional: all.length ? all.reduce((a, x) => a + x.notional, 0) / all.length : null };
  }

  // ---------- ce arată ecranul principal ----------
  // Pragurile de acum, doar din lumânări închise: peste `level` intră, sub `exit` iese (la închiderea lumânării de 4h).
  function watch(bars, now, n = 100) {
    const c = bars.filter(k => k.time + MS <= now);
    if (c.length < n) return null;
    return { level: Math.max(...c.slice(-n).map(k => k.high)), exit: Math.min(...c.slice(-20).map(k => k.low)), last: c[c.length - 1].time };
  }
  // INTRA doar în lumânarea imediat de după semnal; IESI rămâne afișat 24 de ore. Urmează contul, nu toate semnalele.
  function status(sym, acc, w, now) {
    if (!w || now - (w.last + MS) > MS + 10 * 60000) return { k: 'DATE' };
    const o = acc.open.find(x => x.sym === sym);
    if (o) return { k: now - o.openedAt < MS ? 'INTRA' : 'TINE', x: o };
    const t = acc.taken.filter(x => x.sym === sym).sort((a, b) => b.closedAt - a.closedAt)[0];
    return t && now - t.closedAt < DAY ? { k: 'IESI', x: t } : { k: 'ASTEAPTA' };
  }
  // Semnalul a fost luat de cont? Doar pentru astea se trimit notificări, ca telefonul să spună același lucru ca ecranul.
  const inAccount = (acc, x) => acc.open.concat(acc.taken).some(t => t.sym === x.sym && t.openedAt === x.openedAt);
  // Valoarea poziției pentru soldul dat și marja ei la levierul L. Riscul rămâne același la orice levier.
  // `safe`: stopul e destul de departe de lichidarea aproximativă (1/L), cu o rezervă de 20%.
  // Cantitatea se rotunjește în jos la pasul Pionex, deci riscul nu depășește niciodată 0,5%.
  function size(balance, riskFrac, L, sym, price) {
    const want = Math.min(balance * CFG.RISK / riskFrac, balance * CFG.MAX_LEV / CFG.MAX_POS), min = minOrder(sym, price), step = MIN_QTY[sym] || 1;
    const ok = want >= min - 1e-9, qty = Math.floor(want / price / step + 1e-9) * step, amount = ok ? qty * price : want;
    return { qty: ok ? qty : 0, min, step, amount, margin: amount / L, loss: amount * riskFrac, ok, safe: riskFrac < 0.8 / L,
      needBalance: Math.max(min * riskFrac / CFG.RISK, min * CFG.MAX_POS / CFG.MAX_LEV) };
  }

  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const rOf = t => t.net / t.riskFrac;
  function seeded(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }
  // Judecata, pe toate semnalele închise (nivelul 1). Toate condițiile trebuie îndeplinite; pragurile sunt fixe.
  function evaluate(trades, stress, acc, now) {
    const rows = trades.slice().sort((a, b) => a.closedAt - b.closedAt), R = rows.map(rOf);
    const top = R.slice().sort((a, b) => b - a).slice(2), win = R.filter(x => x > 0), loss = R.filter(x => x < 0);
    const lossSum = -loss.reduce((a, x) => a + x, 0), winSum = win.reduce((a, x) => a + x, 0);
    const days = Math.max(0, (now - CFG.START) / DAY), ci = Stats.blockBootstrapCI(R, 2000, 0.9, seeded(12345));
    const e = { n: R.length, days, expR: mean(R), stressR: mean(stress.map(rOf)), exTop2: mean(top), pf: lossSum ? winSum / lossSum : null, ci,
      lossStreak: Stats.longestLossStreak(rows),
      major: mean(rows.filter(t => t.sym === 'BTC' || t.sym === 'ETH').map(rOf)), nMajor: rows.filter(t => t.sym === 'BTC' || t.sym === 'ETH').length,
      minor: mean(rows.filter(t => t.sym !== 'BTC' && t.sym !== 'ETH').map(rOf)) };
    e.enough = days >= CFG.MIN_DAYS && e.n >= CFG.MIN_TRADES;
    e.good = e.enough && e.expR > 0 && e.stressR > 0 && e.exTop2 > 0 && !!ci && ci.lo > 0;
    e.state = acc.haltedAt != null ? 'oprit' : !e.enough ? (days >= CFG.REVIEW_DAYS ? 'insuficient' : 'curs') : e.good ? 'promitator' : 'neconfirmat';
    return e;
  }

  const api = { CFG, RULES, MS, FROM, runRule, account, evaluate, watch, status, inAccount, size, minOrder, MIN_QTY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Paper = api;
})(typeof self !== 'undefined' ? self : this);
