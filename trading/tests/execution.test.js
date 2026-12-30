// Teste pentru execuția realistă din pilot.js. Rulare: node trading/tests/execution.test.js
const P = require('../js/pilot.js');
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const H = 3600000, t0 = Date.UTC(2026, 0, 1, 1); // 01:00 UTC
const c0 = P.costs({ feeRate: 0.0005, slip: 'baza', funding8h: 0.0001 });
const sig = { time: t0 - H, open: 100, high: 101, low: 99, close: 100 };
const next = { time: t0, open: 100.5, high: 100.6, low: 100.4, close: 100.5 };
// 1.1 intrarea la deschiderea următoare, cu slippage
let pos = P.openReal('BTC', 'LONG', sig, next, 5, 100, c0);
ok(near(pos.entryTrigger, 100.5) && near(pos.entry, 100.5 * 1.0003), 'intrare = deschiderea următoare + slippage');
ok(near(pos.stop, 99 * 0.99), 'stop din lumânarea de semnal');
// invalidare: deschidere sub stop
ok(P.openReal('BTC', 'LONG', sig, { ...next, open: 97 }, 5, 100, c0) === null, 'setup invalidat dacă intrarea e dincolo de stop');
// 1.2 gap dincolo de stop: ieșire la deschidere, nu la stop
pos = P.openReal('BTC', 'LONG', sig, next, 5, 100, c0);
let rec = P.walkReal(pos, [{ time: t0, open: 100.5, high: 100.6, low: 100.4, close: 100.5 }, { time: t0 + H, open: 97, high: 97.5, low: 96.5, close: 97 }]);
ok(rec && near(rec.exitTrigger, 97) && near(rec.exit, 97 * (1 - 0.0006)) && /gap/.test(rec.reason), 'gap: ieșire la deschidere cu slippage dublu');
// stop atins normal
pos = P.openReal('BTC', 'LONG', sig, next, 5, 100, c0);
rec = P.walkReal(pos, [{ time: t0, open: 100.5, high: 100.6, low: 97, close: 98 }]);
ok(rec && near(rec.exitTrigger, pos.stop) && near(rec.exit, pos.stop * (1 - 0.0006)), 'stop atins: trigger la stop, execuție cu slippage');
// 1.3 comision pe notional, levier o singură dată
const fees = c0.fee * 1 * 5 * (1 + rec.exit / pos.entry);
ok(near(rec.fees, fees), 'comision = rată × notional (intrare + ieșire), raportat la marjă');
const notional = 100 * 5, feeUsdt = 0.0005 * notional + 0.0005 * notional * rec.exit / pos.entry;
ok(near(rec.fees * 100, feeUsdt, 1e-9), 'comision în USDT = 0,05% × 500 USDT la intrare + la ieșire');
ok(near(rec.net, rec.gross - rec.fees + rec.funding), 'net = brut − comisioane + funding');
// slippage raportat = brut ideal − brut efectiv
ok(rec.slip > 0, 'slippage pozitiv (cost)');
// 1.5 funding: deschisă 01:00, ținută peste 08:00 și 16:00
pos = P.openReal('BTC', 'LONG', sig, next, 5, 100, c0);
const flat = h => ({ time: t0 + h * H, open: 100.5, high: 100.55, low: 100.45, close: 100.5 });
const cs = Array.from({ length: 20 }, (_, h) => flat(h)); // până la 20:00
let r = P.walkReal(pos, cs, null, () => null);
ok(r === null && pos.fundingN === 2 && pos.fundingEst === 2 && near(pos.funding, -2 * 0.0001 * 5), 'funding LONG, rată pozitivă: plătește la 08 și 16 UTC (estimat)');
const posS = P.openReal('BTC', 'SHORT', { ...sig, high: 103 }, next, 5, 100, c0);
P.walkReal(posS, cs, null, (sym, s) => 0.0003);
ok(posS.fundingN === 2 && posS.fundingEst === 0 && near(posS.funding, 2 * 0.0003 * 5), 'funding SHORT cu rată publicată: primește');
// parțial ca ordin limită, apoi breakeven la prețul de intrare efectiv
pos = P.openReal('BTC', 'LONG', sig, next, 5, 100, c0);
const tgt = P.partialPrice(pos);
rec = P.walkReal(pos, [{ time: t0, open: 100.5, high: tgt + 0.01, low: 100.4, close: tgt }, { time: t0 + H, open: tgt, high: tgt, low: pos.entry - 0.1, close: pos.entry }]);
ok(rec && rec.legs.length === 2 && near(rec.legs[0].exitFill, tgt) && rec.reason === 'breakeven', 'parțial la țintă fără slippage, apoi breakeven');
// mark
pos = P.openReal('BTC', 'LONG', sig, next, 5, 100, c0);
ok(near(P.markReal(pos, pos.entry), (P.sellFill(1, pos.entry, c0.slip) / pos.entry - 1) * 5 - c0.fee * 5 * (1 + P.sellFill(1, pos.entry, c0.slip) / pos.entry)), 'rezultat live = închidere la piață acum');
console.log(fails ? `${fails} FAIL` : 'ALL OK');
process.exitCode = fails ? 1 : 0;
// Etapa 2: profitul parțial plătește comision maker (ordin limită)
{
  const c = P.costs({ feeRate: 0.0005, feeMaker: 0.0002, slip: 'baza' });
  const p2 = P.openReal('BTC', 'LONG', sig, next, 5, 100, c), tg = P.partialPrice(p2);
  const r2 = P.walkReal(p2, [{ time: t0, open: 100.5, high: tg + 0.01, low: 100.4, close: tg }, { time: t0 + H, open: tg, high: tg, low: p2.entry - 0.1, close: p2.entry }]);
  const exp = 0.5 * 5 * (0.0005 + 0.0002 * tg / p2.entry);
  const okm = r2 && near(r2.legs[0].fees, exp) && r2.riskFrac > 0 && near(r2.riskFrac, p2.risk / p2.entry * 5);
  if (!okm) { process.exitCode = 1; console.log('FAIL parțial maker / 1R'); } else console.log('ok   parțial cu comision maker; 1R salvat pe tranzacție');
}
