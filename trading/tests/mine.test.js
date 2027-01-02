// Teste pentru pozițiile reale trecute de mână. Rulare: node trading/tests/mine.test.js
const M = require('../js/mine.js');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); }, near = (a, b) => Math.abs(a - b) < 1e-6;
ok([['1.498,50', 1498.5], ['1498.5', 1498.5], ['1498,5', 1498.5], ['1.510', 1510], ['1,510', 1510], ['1510', 1510], ['47.054,1', 47054.1], ['1,498.50', 1498.5]].every(([s, v]) => near(M.parseNum(s, s[0] === '4' ? 47000 : 1500), v)), 'prețuri scrise românește sau englezește');
ok(near(M.parseNum('1.510', 1.5), 1.51) && near(M.parseNum('0,715', 0.7), 0.715) && near(M.parseNum('0.715', 0.7), 0.715) && near(M.parseNum('9'), 9) && M.parseNum('') === null && M.parseNum('abc') === null, 'monede ieftine, gol și text');
const s = { sym: 'ETH', side: 'SHORT', lev: 5, entry: 1500, margin: 9, sl: 1510, tp: 1473, from: 1000 };
let c = M.calc(s, 1490);
ok(near(c.qty, 0.03) && near(c.pnl, 0.3) && near(c.pct, 0.3 / 9) && near(c.slPnl, -0.3) && near(c.tpPnl, 0.81) && near(c.toSl, 20) && near(c.toTp, 17) && c.state === 'plus', 'SHORT pe plus când prețul scade');
ok(M.calc(s, 1503).state === 'minus' && M.calc(s, 1508).state === 'near' && M.calc(s, 1510).state === 'sl' && M.calc(s, 1473).state === 'tp' && M.calc({ ...s, sl: null }, 1490).state === 'nosl', 'stările: minus, aproape de stop, stop, țintă, fără stop');
c = M.calc({ ...s, side: 'LONG', sl: 1480, tp: 1550 }, 1515);
ok(near(c.pnl, 0.45) && near(c.slPnl, -0.6) && near(c.pos, 0.5) && near(c.liq, 1200), 'LONG: semnele sunt invers');
ok(M.calc({ ...s, sl: 1490 }, 1480).state === 'plus' && near(M.calc({ ...s, sl: 1490 }, 1480).slPnl, 0.3), 'stop mutat pe profit');
ok(!M.check(s, 1500) && M.check({ ...s, lev: 10 }, 1500) && M.check({ ...s, sl: 1470 }, 1500) && M.check({ ...s, tp: 1520, sl: 1530 }, 1500) && M.check({ ...s, entry: 149 }, 1500) && M.check({ ...s, margin: 0 }, 1500), 'verifică levierul, stopul, ținta și prețul');
const k = (time, high, low) => ({ time, high, low });
ok(M.firstHit(s, [k(900, 1600, 1400), k(1000, 1505, 1490)]) === null, 'ce a fost înainte de adăugare nu contează');
ok(M.firstHit(s, [k(1000, 1505, 1472), k(1060, 1520, 1500)]).k === 'tp' && M.firstHit(s, [k(1000, 1511, 1472)]).k === 'sl', 'prima atingere; la egalitate, stopul');
const H = 3600000, q = { ...s, added: H / 2, from: 5 * H + 60000 };
ok(M.firstHit(q, [k(5 * H, 1512, 1490)], H).k === 'sl' && M.firstHit({ ...q, added: 5 * H + 60000 }, [k(5 * H, 1512, 1490)], H) === null, 'lumânări de 1h: ora începută se verifică doar dacă poziția exista deja');
console.log(fails ? `${fails} FAIL` : 'ALL OK'); process.exitCode = fails ? 1 : 0;
