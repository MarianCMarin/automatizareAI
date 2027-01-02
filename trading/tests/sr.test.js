// Teste pentru ideea de pe grafic. Rulare: node trading/tests/sr.test.js
const SR = require('../js/sr.js');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); }, near = (a, b) => Math.abs(a - b) < 1e-6;
// preț care oscilează între suport 100 și rezistență 110
const base = Array.from({ length: 400 }, (_, i) => { const c = 105 + 4.8 * Math.sin(i / 8), o = 105 + 4.8 * Math.sin((i - 1) / 8); return { time: i * 300000, open: o, close: c, high: Math.max(o, c) + 0.2, low: Math.min(o, c) - 0.2, volume: 1 }; });
const add = (rows, a) => rows.concat(a.map(([open, high, low, close], j) => ({ time: (rows.length + j) * 300000, open, high, low, close, volume: 1 })));
const L = SR.levels(base), s = L.sup[0].avg, r = L.res[0].avg;
ok(near(s, 100) || Math.abs(s - 100) < 0.5 && Math.abs(r - 110) < 0.5, `niveluri: suport ${s.toFixed(1)}, rezistență ${r.toFixed(1)}`);
const mid = add(base, Array.from({ length: 8 }, () => [102, 102.3, 101.7, 102]));
const sweep = add(mid, [[102, 102, 99.5, 99.6], [99.6, 100.9, 99.5, 100.8]]), u = SR.setup(sweep, 100.8);
ok(u && u.side === 'LONG' && u.sl < 99.5 && near(u.tps[2], r) && u.tps[0] < u.tps[1] && u.age === 0, 'sub suport și înapoi peste: LONG, ținta mare la rezistență');
ok(SR.setup(add(mid, [[102, 102, 99.5, 99.6]]), 99.6) === null, 'încă sub suport: fără semnal');
ok(SR.setup(add(mid, [[102, 102.1, 100.9, 101]]), 101) === null, 'nu a coborât sub suport: fără semnal');
ok(u.p[0] > u.p[1] && u.p[1] > u.p[2] && near(SR.chance(100, 99, 103), 0.25) && near(SR.chance(100, 101, 97), 0.25), 'șansa scade cu distanța, la fel pe LONG și SHORT');
const up = add(add(base, Array.from({ length: 8 }, () => [108, 108.3, 107.7, 108])), [[108, 110.5, 108, 110.4], [110.4, 110.5, 109, 109.2]]), v = SR.setup(up, 109.2);
ok(v && v.side === 'SHORT' && v.sl > 110.5 && near(v.tps[2], SR.levels(base).sup[0].avg), 'peste rezistență și înapoi sub: SHORT');
ok(SR.setup(add(sweep, [[100.8, 100.9, 98, 98.5]]), 98.5) === null && SR.setup(add(sweep, [[100.8, 110.5, 100.8, 110]]), 110) === null, 'după stop sau țintă ideea dispare');
const ag = SR.aggregate(base.slice(1), 600000);
ok(ag[0].time === 600000 && ag[0].open === base[2].open && ag[0].close === base[3].close && ag[0].high === Math.max(base[2].high, base[3].high) && ag[0].volume === 2, '10m din două lumânări de 5m, fără cea incompletă');
console.log(fails ? `${fails} FAIL` : 'ALL OK'); process.exitCode = fails ? 1 : 0;
