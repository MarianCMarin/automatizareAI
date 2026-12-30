// Teste pentru statistica pe cont simulat. Rulare: node trading/tests/stats.test.js
const St = require('../js/stats.js');
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const H = 3600000;
const T = (i, net, o = {}) => ({ sym: o.sym || 'BTC', side: o.side || 'LONG', margin: o.margin || 10, leverage: 5, openedAt: (o.open ?? i * 10) * H, closedAt: (o.close ?? i * 10 + 2) * H, net: net / (o.margin || 10), netUsdt: net, riskFrac: o.r, fees: 0.01, slip: 0.005, funding: -0.001 });
// cont: +5, −3, −4, +2  → sold 100 → 105 → 102 → 98 → 100
let p = St.perf([T(0, 5, { r: 0.5 }), T(1, -3, { r: 0.5 }), T(2, -4, { r: 0.5 }), T(3, 2, { r: 0.5 })], 100);
ok(p.n === 4 && near(p.net, 0) && near(p.account.end, 100), 'net și sold final');
ok(near(p.maxDD, 7) && near(p.maxDDpct, 7 / 105), 'scădere maximă: de la 105 la 98');
ok(near(p.pf, 7 / 7), 'profit factor = câștiguri / pierderi');
ok(near(p.avgWin, 3.5) && near(p.avgLoss, -3.5) && near(p.expUsdt, 0), 'câștig mediu, pierdere medie, medie pe tranzacție');
ok(p.lossStreak === 2, 'cea mai lungă serie de pierderi');
ok(near(p.expR, (0.5 - 0.3 - 0.4 + 0.2) / 0.5 / 4), 'medie în R = net / 1R');
ok(near(p.fees, 4 * 0.01 * 10) && near(p.funding, -4 * 0.001 * 10), 'comisioane și funding totale în USDT');
ok(p.sample === 'insuficient', 'sub 20 de tranzacții: eșantion insuficient');
// capital: sold 15, marjă 10, două poziții simultane → a doua se face cu 5 USDT (rezultat înjumătățit)
p = St.perf([T(0, 1, { open: 0, close: 5 }), T(1, 1, { open: 1, close: 6 })], 15);
ok(p.n === 2 && p.scaled === 1 && near(p.net, 1.5), 'poziție micșorată când soldul liber nu acoperă marja');
p = St.perf([T(0, 1, { open: 0, close: 5 }), T(1, 1, { open: 1, close: 6 })], 10);
ok(p.n === 1 && p.skipped === 1, 'poziție sărită când nu mai e sold liber');
// poziții simultane în aceeași direcție
p = St.perf([T(0, 1, { open: 0, close: 9, sym: 'BTC' }), T(1, 1, { open: 1, close: 9, sym: 'ETH' }), T(2, 1, { open: 2, close: 9, sym: 'SOL', side: 'SHORT' })], 100);
ok(p.account.maxConcurrent === 3 && p.account.maxSameDir === 2, 'poziții deodată și în aceeași direcție');
ok(p.byCoin.length === 3, 'rezultat pe monede');
// pierderile scad soldul: după −95 rămân 5 USDT, deci următoarea tranzacție se face cu 5, nu cu 10
p = St.perf([T(0, -95), T(1, 2)], 100);
ok(p.n === 2 && p.scaled === 1 && near(p.account.end, 6), 'după pierderi, tranzacțiile următoare sunt mai mici');
// Monte Carlo pe blocuri
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
ok(St.blockBootstrapCI([1, 2, 3], 100, 0.9, rnd) === null, 'Monte Carlo cere minimum 20 de tranzacții');
const ci = St.blockBootstrapCI(Array.from({ length: 25 }, (_, i) => i % 2 ? 1 : -1), 500, 0.9, rnd);
ok(ci && ci.block === 5 && ci.lo < 0 && ci.hi > 0 && ci.lo <= ci.hi, 'interval pe blocuri de √n, zero în interval pentru serie fără avantaj');
console.log(fails ? `${fails} FAIL` : 'ALL OK');
process.exitCode = fails ? 1 : 0;
{ const q = St.perf([T(0, -2, { open: 5, close: 5 }), T(1, 1, { open: 5, close: 8 })], 100);
  if (q.n !== 2) { process.exitCode = 1; console.log('FAIL tranzacție închisă în lumânarea de intrare'); } else console.log('ok   tranzacție închisă în lumânarea de intrare e numărată'); }
