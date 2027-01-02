// Teste pentru pista pe hârtie. Rulare: node trading/tests/paper.test.js
const Pa = require('../js/paper.js'), St = require('../js/strategies.js');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const none = () => null, near = (a, b, e = 1e-9) => Math.abs(a - b) < e, { CFG, MS, FROM } = Pa, ORD = ['BTC', 'ETH', 'SOL'];
function synth(n, seed) { let s = seed, p = 100; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, out = [];
  for (let i = 0; i < n; i++) { const o = p, c = o * (1 + (rnd() - 0.495) * 0.04); out.push({ time: FROM + i * MS, open: o, high: Math.max(o, c) * (1 + rnd() * 0.005), low: Math.min(o, c) * (1 - rnd() * 0.005), close: c }); p = c; } return out; }
const B = synth(1600, 7);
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
const T = CFG.START, tr = (sym, a, b, net, riskFrac = 0.05, reason = 'ieșire de trend') => ({ sym, openedAt: T + a * MS, closedAt: T + b * MS, net, riskFrac, reason, entry: 50000 });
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
// ecranul principal
const flat = Array.from({ length: 130 }, (_, i) => ({ time: T + i * MS, open: 100, high: 101 + (i === 60 ? 9 : 0), low: 99 - (i === 129 ? 50 : 0), close: 100 })), nowW = T + 129.5 * MS, w = Pa.watch(flat, nowW);
ok(w.level === 110 && w.exit === 99 && w.last === T + 128 * MS, 'pragurile folosesc doar lumânări închise');
ok(Pa.watch(flat.slice(0, 60), nowW) === null && Pa.status('BTC', acc0, null, nowW).k === 'DATE' && Pa.status('BTC', acc0, w, nowW + 2 * MS).k === 'DATE', 'date lipsă sau vechi: fără semnal');
const op = b => ({ ...acc0, open: [{ sym: 'BTC', openedAt: T + b * MS }] }), cl = b => ({ ...acc0, taken: [{ sym: 'BTC', closedAt: T + b * MS }] });
ok(Pa.status('BTC', op(129), w, nowW).k === 'INTRA' && Pa.status('BTC', op(128), w, nowW).k === 'TINE' && Pa.status('ETH', op(129), w, nowW).k === 'ASTEAPTA', 'INTRĂ doar în prima lumânare, apoi ȚINE');
ok(Pa.status('BTC', cl(125), w, nowW).k === 'IESI' && Pa.status('BTC', cl(120), w, nowW).k === 'ASTEAPTA', 'IEȘI se vede 24 de ore');
const three = ORD.map(s => ({ sym: s, openedAt: T, riskFrac: 0.05 })), a3 = Pa.account([], three, ORD), a3c = Pa.account(three.map(x => ({ ...x, closedAt: T + MS, reason: 'stop', net: -0.055 })), [], ORD);
ok([a3, a3c].every(z => three.map(x => Pa.inAccount(z, x)).join() === 'true,true,false'), 'trei semnale deodată: se anunță doar cele două luate de cont, la intrare și la ieșire');
const q2 = Pa.size(30, 0.05, 2, 'ETH', 1500), q5 = Pa.size(30, 0.05, 5, 'ETH', 1500);
ok(near(q2.amount, 3) && near(q5.amount, 3) && near(q2.loss, 0.15) && near(q5.loss, 0.15) && near(q2.margin, 1.5) && near(q5.margin, 0.6), 'levierul schimbă marja, nu pierderea la stop');
const qb = Pa.size(30, 0.05, 2, 'BTC', 47000), qn = Pa.size(qb.needBalance, 0.05, 2, 'BTC', 47000);
ok(q2.ok && near(q2.qty, 0.002) && !qb.ok && near(qb.min, 4.7) && near(qb.needBalance, 47) && qn.ok && near(qn.qty, 0.0001), 'la 30 USDT și stop de 5%: ETH se poate (0,002), BTC nu (minim 4,7 USDT, deci sold de 47)');
ok(near(Pa.minOrder('ETH', 800), 1.6) && near(Pa.minOrder('DOGE', 0.1), 1) && near(Pa.minOrder('ADA', 0.3), 1.2), 'minimul: și 1 USDT, și cantitate întreagă de pași');
const qr = Pa.size(30, 0.04, 2, 'ETH', 1500);
ok(near(qr.qty, 0.002) && near(qr.amount, 3) && qr.loss <= 0.15 && near(Pa.size(1000, 0.001, 2, 'ETH', 1000).amount, 1000), 'cantitatea se rotunjește în jos, deci riscul nu crește');
ok(Pa.size(100, 0.15, 5, 'ETH', 1500).safe === true && Pa.size(100, 0.17, 5, 'ETH', 1500).safe === false && Pa.size(100, 0.17, 2, 'ETH', 1500).safe, 'avertizează când stopul e prea aproape de lichidare');
console.log(fails ? `${fails} FAIL` : 'ALL OK'); process.exitCode = fails ? 1 : 0;
