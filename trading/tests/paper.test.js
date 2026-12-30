// Teste pentru pista pe hârtie. Rulare: node trading/tests/paper.test.js
const Pa = require('../js/paper.js'), St = require('../js/strategies.js');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e, { CFG, MS, FROM } = Pa, ORD = ['BTC', 'ETH', 'SOL'];
function synth(n, seed) { let s = seed, p = 100; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, out = [];
  for (let i = 0; i < n; i++) { const o = p, c = o * (1 + (rnd() - 0.495) * 0.04); out.push({ time: FROM + i * MS, open: o, high: Math.max(o, c) * (1 + rnd() * 0.005), low: Math.min(o, c) * (1 - rnd() * 0.005), close: c }); p = c; } return out; }
const B = synth(1600, 7), none = () => null;
// regula
for (const { id, n } of Pa.RULES) {
  const r = Pa.runRule('BTC', B, n, none);
  ok(r.trades.length > 3 && r.trades.every(t => t.side === 'LONG' && t.openedAt >= CFG.START), `${id}: doar LONG, nicio intrare înainte de start (${r.trades.length})`);
}
// lumânare cu lumânare = recalculat dintr-o dată: ce s-a închis nu se mai schimbă, iar intrarea și stopul rămân fixe
{
  const full = Pa.runRule('BTC', B, 55, none); let bad = 0, opens = 0;
  for (let k = CFG.WARM_BARS; k <= B.length; k++) {
    const last = B[k - 1], half = { ...last, high: Math.max(last.open, last.close), low: Math.min(last.open, last.close), close: last.open };
    const p = Pa.runRule('BTC', B.slice(0, k - 1).concat(half), 55, none);
    p.trades.forEach((t, i) => { if (full.trades[i].openedAt !== t.openedAt || full.trades[i].closedAt !== t.closedAt || !near(full.trades[i].net, t.net)) bad++; });
    if (p.open) { opens++; const f = full.trades.find(t => t.openedAt === p.open.openedAt) || full.open; if (!near(f.entry, p.open.entry) || !near(f.riskFrac, p.open.riskFrac)) bad++; }
  }
  ok(bad === 0 && opens > 50, 'live, cu lumânarea în curs, dă același rezultat ca recalcularea (fără privit în viitor)');
}
// contul
const T = CFG.START, tr = (sym, a, b, net, riskFrac = 0.05, reason = 'ieșire de trend') => ({ sym, openedAt: T + a * MS, closedAt: T + b * MS, net, riskFrac, reason });
let a = Pa.account([tr('BTC', 0, 5, 0.1)], [], ORD);
ok(near(a.taken[0].notional, 0.15 / 0.05) && near(a.eq, 30 + 3 * 0.1) && a.belowMin === 1, 'risc 0,5% din 30 USDT = 0,15 USDT; ordin de 3 USDT, marcat sub minim');
a = Pa.account([tr('SOL', 0, 5, 0), tr('ETH', 0, 5, 0), tr('BTC', 0, 5, 0)], [], ORD);
ok(a.taken.map(t => t.sym).join() === 'BTC,ETH' && a.skipped.locuri === 1, 'maximum două poziții; la egalitate, ordinea fixă a monedelor');
a = Pa.account([tr('BTC', 0, 5, 0)], [tr('ETH', 0, 5, 0, 0.002)].map(({ closedAt, ...o }) => o), ORD);
ok(near(a.open[0].notional, 60 - 3) && a.open[0].risk < 0.15, 'levierul total nu trece de x2');
a = Pa.account([tr('BTC', 0, 3, -0.05), tr('ETH', 0, 9, 0), tr('SOL', 4, 9, 0)], [], ORD);
const so = a.taken.find(t => t.sym === 'SOL'), et = a.taken.find(t => t.sym === 'ETH');
ok(so.risk + et.risk <= 0.01 * 29.85 + 1e-12, 'riscul total rămâne sub 1% și după o pierdere');
a = Pa.account([tr('BTC', 0, 4, -0.05, 0.05, 'stop'), tr('ETH', 0, 9, 0), tr('SOL', 4, 9, 0)], [], ORD);
ok(a.skipped.locuri === 1, 'un stop din timpul lumânării nu eliberează locul la începutul ei');
const losses = Array.from({ length: 40 }, (_, i) => tr('BTC', i * 2, i * 2 + 1, -0.055));
a = Pa.account(losses, [], ORD);
ok(a.haltedAt != null && a.maxDD >= 0.1 && a.maxDD < 0.107 && a.skipped.oprit === 40 - a.taken.length && a.skipped.oprit > 0, `la −10% față de vârf nu mai intră nimic (după ${a.taken.length} pierderi)`);
// judecata
const many = (n, f) => Array.from({ length: n }, (_, i) => tr('BTC', i * 2, i * 2 + 1, f(i))), acc0 = Pa.account([], [], ORD), D = 86400000;
const good = many(120, i => i % 2 ? 0.1 : -0.04);
ok(Pa.evaluate(good, good, acc0, T + 60 * D).state === 'curs', 'sub 90 de zile: în curs, oricât de bine arată');
ok(Pa.evaluate(good.slice(0, 99), good, acc0, T + 120 * D).state === 'curs' && Pa.evaluate(good.slice(0, 99), good, acc0, T + 181 * D).state === 'insuficient', '99 de tranzacții: nu se judecă; la 6 luni, „insuficient”');
ok(Pa.evaluate(good, good, acc0, T + 120 * D).state === 'promitator', 'toate condițiile îndeplinite: promițător');
ok(Pa.evaluate(good, many(120, () => -0.01), acc0, T + 120 * D).state === 'neconfirmat', 'pe minus cu slippage stresat: neconfirmat');
const lucky = many(120, i => i < 2 ? 5 : -0.02);
ok(Pa.evaluate(lucky, lucky, acc0, T + 120 * D).state === 'neconfirmat', 'profit doar din 2 tranzacții: neconfirmat');
ok(Pa.evaluate(good, good, a, T + 120 * D).state === 'oprit', 'contul a atins −10%: oprit, indiferent de medie');
console.log(fails ? `${fails} FAIL` : 'ALL OK'); process.exitCode = fails ? 1 : 0;
