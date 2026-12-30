// Teste pentru strategiile noi (ideile ChatGPT). Rulare: node trading/tests/strategies.test.js
const P = require('../js/pilot.js');
const St = require('../js/strategies.js');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const H = 3600000, H4 = 4 * H, near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
// Date sintetice (nu prețuri reale)
function synth(n, seed = 3, t0 = Date.UTC(2025, 0, 1)) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const out = []; let p = 100;
  for (let i = 0; i < n; i++) { const o = p, c = o * (1 + (rnd() - 0.5) * 0.03 + Math.sin(i / 400) * 0.002); out.push({ time: t0 + i * H, open: o, high: Math.max(o, c) * (1 + rnd() * 0.006), low: Math.min(o, c) * (1 - rnd() * 0.006), close: c }); p = c; }
  return out;
}
const K = synth(24 * 400);
// 1. lumânări agregate
const b4 = St.aggregate(K, 4), d1 = St.aggregate(K, 24);
ok(b4.every(k => k.time % H4 === 0) && near(b4[0].close, K[3].close) && b4[0].high === Math.max(...K.slice(0, 4).map(k => k.high)), 'lumânări de 4h din 1h');
ok(d1.every(k => k.time % (24 * H) === 0) && d1.length === 400 && d1[1].low === Math.min(...K.slice(24, 48).map(k => k.low)), 'lumânări de o zi, aliniate la 00:00 UTC');
// 2. ATR Wilder
const atr = St.atrWilder(b4);
const tr = i => Math.max(b4[i].high - b4[i].low, Math.abs(b4[i].high - b4[i - 1].close), Math.abs(b4[i].low - b4[i - 1].close));
let a = 0; for (let i = 1; i <= 20; i++) a += tr(i); a /= 20;
ok(atr[19] === null && near(atr[20], a) && near(atr[21], (a * 19 + tr(21)) / 20), 'ATR Wilder pe 20');
// 3. Donchian: canalul nu include lumânarea semnalului; fără privit în viitor
const d55 = St.donchianSignals(b4, H4, 55);
const i0 = d55.findIndex((x, i) => x && i > 300);
ok(i0 > 0 && (d55[i0].side === 'LONG' ? b4[i0].close > St.hiPrev(b4, i0, 55) && b4[i0].close <= Math.max(...b4.slice(i0 - 55, i0 + 1).map(k => k.high)) : true), 'Donchian: close peste maximul celor 55 de lumânări DINAINTE');
ok(near(d55[i0].stopDist, 2 * atr[i0]) && d55[i0].trendExit === 20, 'Donchian: stop 2×ATR20, ieșire pe canalul de 20');
const b4x = b4.map((k, i) => i > i0 ? { ...k, high: k.high * 2, low: k.low * 0.5, close: k.close * 1.5 } : k);
ok(St.donchianSignals(b4x, H4, 55).slice(0, i0 + 1).every((x, i) => JSON.stringify(x) === JSON.stringify(d55[i])), 'Donchian: semnalele nu depind de lumânările viitoare');
// 4. Squeeze
const st = { filtered: 0, kept: 0 }, sq = St.squeezeSignals(b4, H4, st);
const j0 = sq.findIndex(Boolean);
ok(st.kept > 0 && st.filtered > 0 && sq.filter(Boolean).length === st.kept, `squeeze: ${st.kept} păstrate, ${st.filtered} eliminate de filtrul de compresie`);
ok(near(sq[j0].stopDist, 1.5 * St.atrWilder(b4)[j0]) && near(sq[j0].targetDist, 2 * sq[j0].stopDist) && sq[j0].maxBars === 20, 'squeeze: stop 1,5×ATR, țintă 3×ATR, maximum 20 de lumânări');
let anyLow = false; for (let j = j0 - 10; j < j0; j++) { const r = St.atrPctRank(St.atrWilder(b4), j); if (r != null && r < 0.2) anyLow = true; }
ok(anyLow, 'squeeze: în cele 10 lumânări dinainte, ATR a fost sub percentila 20');
// 5. Simulare
const costs = P.costs({ feeRate: 0.0005, feeMaker: 0.0002, slip: 'baza', funding8h: 0.0001 });
const t0 = Date.UTC(2026, 0, 1);
const bar = (i, o, h, l, c) => ({ time: t0 + i * H4, open: o, high: h, low: l, close: c });
const opt = { costs, leverage: 2, margin: 10, id: 'T', iv: '4h', funding: () => null };
// stop la gap: ieșire la deschidere, slippage dublu
let bars = [bar(0, 100, 101, 99, 100), bar(1, 100, 100.5, 99.5, 100), bar(2, 90, 91, 89, 90)];
let sig = [{ side: 'LONG', stopDist: 2, trendExit: 20 }, null, null];
let r = St.simulate('BTC', bars, H4, sig, opt);
let t = r.trades[0];
ok(t && t.entryTrigger === 100 && near(t.entry, 100 * 1.0003) && t.exitTrigger === 90 && near(t.exit, 90 * (1 - 0.0006)) && /gap/.test(t.reason), 'intrare la deschiderea următoare; gap peste stop: ieșire la deschidere cu slippage dublu');
ok(near(t.net, t.gross - t.fees + t.funding) && near(t.fees, 2 * (0.0005 + 0.0005 * t.exit / t.entry)), 'net = brut − comisioane + funding; comision pe notional');
// țintă: ordin limită, maker, fără slippage
bars = [bar(0, 100, 101, 99, 100), bar(1, 100, 100.5, 99.5, 100), bar(2, 100, 104, 100, 103)];
sig = [{ side: 'LONG', stopDist: 1.5, targetDist: 3, maxBars: 20 }, null, null];
t = St.simulate('BTC', bars, H4, sig, opt).trades[0];
ok(t && t.reason === 'țintă' && near(t.exit, t.entry + 3) && near(t.fees, 2 * (0.0005 + 0.0002 * t.exit / t.entry)), 'ținta: execuție la țintă, comision maker');
// stopul înaintea țintei în aceeași lumânare
bars = [bar(0, 100, 101, 99, 100), bar(1, 100, 104, 98, 100)];
t = St.simulate('BTC', bars, H4, [{ side: 'LONG', stopDist: 1.5, targetDist: 3 }, null], opt).trades[0];
ok(t && t.reason === 'stop', 'stop și țintă în aceeași lumânare: stopul e considerat primul');
// ieșire la timp după maxBars, la deschiderea următoarei
bars = Array.from({ length: 6 }, (_, i) => bar(i, 100, 100.2, 99.8, 100));
t = St.simulate('BTC', bars, H4, [{ side: 'SHORT', stopDist: 5, targetDist: 10, maxBars: 3 }, null, null, null, null, null], opt).trades[0];
ok(t && /timp/.test(t.reason) && t.closedAt === bars[4].time && t.bars === 3, 'ieșire la timp: după 3 lumânări, la deschiderea următoarei');
// ieșire de trend: close sub minimul celor 20 dinainte → ieșire la deschiderea următoarei
bars = Array.from({ length: 25 }, (_, i) => bar(i, 100, 100.5, 99.5, 100));
bars[22] = bar(22, 100, 100.2, 98, 98.5); // sub minimul 99.5
sig = new Array(25).fill(null); sig[20] = { side: 'LONG', stopDist: 5, trendExit: 20 };
t = St.simulate('BTC', bars, H4, sig, opt).trades[0];
ok(t && t.reason === 'ieșire de trend' && t.closedAt === bars[23].time && t.exitTrigger === bars[23].open, 'ieșire de trend la deschiderea lumânării următoare');
// funding: LONG plătește rata pozitivă la fiecare decontare dintre intrare și ieșire
bars = Array.from({ length: 8 }, (_, i) => bar(i, 100, 100.2, 99.8, 100));
t = St.simulate('BTC', bars, H4, [{ side: 'LONG', stopDist: 5, maxBars: 6 }, null, null, null, null, null, null, null], { ...opt, funding: () => 0.0003 }).trades[0];
ok(t && t.fundingN === 3 && t.fundingEst === 0 && near(t.funding, -3 * 0.0003 * 2), 'funding real pe decontările dintre intrare și ieșire (LONG plătește)');
// o poziție pe monedă
const sims = St.simulate('BTC', b4, H4, d55, opt).trades;
ok(sims.length > 3 && sims.every((x, i) => !i || x.openedAt >= sims[i - 1].closedAt), `o singură poziție deodată (${sims.length} tranzacții Donchian 55)`);
// 6. Funding extrem: doar rate trecute, un eveniment cât timp rămâne extrem, confirmare în maximum 6 lumânări
{
  const mkF = e => { const F = []; for (let k = 0; k < 400; k++) F.push({ t: b4[0].time + k * 8 * H, r: 0.0001 + (k % 7) * 0.00001 }); F[e].r = F[e + 1].r = F[e + 2].r = 0.01; return F; };
  let e = 200, F, fs, fx;
  for (; e < 380; e += 5) { F = mkF(e); fs = { events: 0, confirmed: 0 }; fx = St.fundingSignals(b4, H4, F, fs); if (fs.confirmed) break; }
  ok(fs.events === 1 && fs.confirmed === 1, 'funding extrem de trei ori la rând: un singur eveniment, confirmat o singură dată');
  const iS = fx.findIndex(Boolean);
  ok(iS > 0 && b4[iS].time >= F[e].t && b4[iS].time < F[e].t + 6 * H4 && fx[iS].side === 'SHORT' && fx[iS].maxBars === 12 && near(fx[iS].targetDist, 2 * fx[iS].stopDist) && b4[iS].close < St.loPrev(b4, iS, 10), 'confirmarea: close sub minimul celor 10 lumânări, în cele 6 de după decontare; SHORT, țintă 2R, 12 lumânări');
  const fx2 = St.fundingSignals(b4, H4, F.map((x, k) => k > e + 2 ? { ...x, r: -0.05 } : x), { events: 0, confirmed: 0 });
  ok(fx.slice(0, iS + 1).every((x, i) => JSON.stringify(x) === JSON.stringify(fx2[i])), 'funding: semnalul nu depinde de ratele de după el');
}
console.log(fails ? `${fails} FAIL` : 'ALL OK');
process.exitCode = fails ? 1 : 0;
