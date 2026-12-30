// Teste pentru walk-forward (Etapa 3). Rulare: node trading/tests/walkforward.test.js
const P = require('../js/pilot.js');
const WF = require('../js/walkforward.js');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const H = 3600000, D = 24 * H;
// Lumânări sintetice (nu prețuri reale): mers aleator cu generator determinist.
function synth(n, seed = 7, t0 = Date.UTC(2025, 0, 1)) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const out = []; let p = 100;
  for (let i = 0; i < n; i++) {
    const o = p, c = o * (1 + (rnd() - 0.5) * 0.02 + Math.sin(i / 90) * 0.002);
    out.push({ time: t0 + i * H, open: o, high: Math.max(o, c) * (1 + rnd() * 0.004), low: Math.min(o, c) * (1 - rnd() * 0.004), close: c });
    p = c;
  }
  return out;
}
const K = synth(24 * 200);
const sig = WF.signals(K, H);
ok(sig.filter(Boolean).length > 10, `semnale găsite pe date sintetice (${sig.filter(Boolean).length})`);
// 1. aceeași fereastră ca aplicația live: la pasul i, regula vede ultimele 259 de lumânări închise
const i0 = sig.findIndex((x, i) => x && i > 400);
ok(P.read(K.slice(i0 + 1 - 259, i0 + 1).map(k => k.close)).side === sig[i0], 'semnalul = Pilot.read pe ultimele 259 lumânări închise');
// 2. fără privit în viitor: dacă schimb lumânările de după i0, semnalele până la i0 rămân aceleași
const K2 = K.map((k, i) => i > i0 ? { ...k, open: k.open * 1.3, high: k.high * 1.3, low: k.low * 1.3, close: k.close * 1.3 } : k);
const sig2 = WF.signals(K2, H);
ok(sig.slice(0, i0 + 1).every((x, i) => x === sig2[i]), 'semnalele nu depind de lumânările viitoare');
// 3. gol în date: nu apare semnal până nu sunt din nou 210 lumânări consecutive
const Kg = K.filter((_, i) => i !== 1000);
const sg = WF.signals(Kg, H);
ok(sg.slice(1000, 1000 + 209).every(x => x === null), 'după un gol, fără semnale timp de 209 lumânări');
// 4. simulare: intrare la deschiderea lumânării următoare, o poziție pe monedă
const costs = P.costs({ feeRate: 0.0005, feeMaker: 0.0002, slip: 'baza', funding8h: 0.0001 });
const sim = WF.simulate('BTC', K, sig, { ms: H, leverage: 5, margin: 10, costs, iv: '1h', src: 'test' });
ok(sim.trades.length > 5, `tranzacții simulate (${sim.trades.length})`);
const t = sim.trades[0], si = K.findIndex(k => k.time === t.signalAt);
ok(sig[si] === t.side && K[si + 1].time === t.openedAt && Math.abs(t.entryTrigger - K[si + 1].open) < 1e-12, 'intrarea la deschiderea lumânării de după semnal');
ok(sim.trades.every((r, j) => j === 0 || r.openedAt >= sim.trades[j - 1].closedAt), 'niciodată două poziții deodată pe aceeași monedă');
ok(sim.trades.every(r => Math.abs(r.net - (r.gross - r.fees + r.funding)) < 1e-12 && r.fees > 0), 'net = brut − comisioane + funding');
// 5. ferestre: antrenare 90 zile, test 30 zile, mutate cu 30
const fs = WF.folds(0, 200 * D);
ok(fs.length === 3 && fs[0].testFrom === 90 * D && fs[1].trainFrom === 30 * D && fs[2].testTo === 180 * D, 'ferestre 90 + 30 zile, pas 30');
ok(fs.every(f => f.trainTo <= f.testFrom), 'testul vine mereu după antrenare');
// 6. tranzacțiile sunt puse în fereastra în care s-au deschis și închis
const row = (open, close, net, rf = 0.05, name) => ({ openedAt: open, closedAt: close, net, netUsdt: net * 10, riskFrac: rf, margin: 10, side: 'LONG', sym: 'BTC', name });
ok(WF.inWin([row(5, 15, 0.1), row(5, 9, 0.1)], 0, 10).length === 1, 'antrenare: tranzacție deschisă în fereastră dar închisă după ea: exclusă');
ok(WF.inTest([row(5, 15, 0.1), row(5, 9, 0.1), row(12, 13, 0.1)], 0, 10).length === 2, 'test: contează luna deschiderii, chiar dacă tranzacția se închide după');
// 7. alegerea pe antrenare: cel mai bun candidat (în R) cu minimum 20 de tranzacții; altfel regula de bază
const f1 = [{ trainFrom: 0, trainTo: 100, testFrom: 100, testTo: 200 }];
const mk = (net, n, from) => Array.from({ length: n }, (_, j) => row(from + j, from + j + 0.5, net));
const cands = { baza: mk(-0.01, 25, 0).concat(mk(-0.01, 3, 120)), A: mk(0.02, 25, 0).concat(mk(-0.03, 4, 130)), B: mk(0.05, 10, 0).concat(mk(0.05, 4, 150)) };
let wf = WF.walkForward(cands, 'baza', f1);
ok(wf.folds[0].pick === 'A' && wf.oos.length === 4 && wf.oos.every(r => r.net === -0.03), 'alege pe antrenare (A), raportează rezultatul lui pe test, chiar dacă e prost');
ok(!wf.folds[0].trainAll.B || wf.folds[0].pick !== 'B', 'B are prea puține tranzacții pe antrenare: nu poate fi ales');
wf = WF.walkForward({ baza: mk(0.01, 5, 0).concat(mk(0.01, 2, 110)) }, 'baza', f1);
ok(wf.folds[0].pick === 'baza' && !wf.folds[0].enough && wf.oos.length === 2, 'sub 20 de tranzacții pe antrenare: rămâne regula de bază, marcată insuficient');
// 8. rezumat pe perioadele nevăzute
const fsAll = WF.folds(K[0].time + 209 * H, K[K.length - 1].time + H);
const wf2 = WF.walkForward({ baza: sim.trades }, 'baza', fsAll);
const sm = WF.summarize(wf2, 100);
ok(sm.nFolds === fsAll.length && sm.perf.n <= wf2.oos.length && wf2.oos.every(r => r.openedAt >= fsAll[0].testFrom), 'statistica folosește doar tranzacțiile de pe perioadele de test');
// 9. funding istoric rotunjit la decontarea de 8 ore
const fm = WF.fundingMap([{ fundingTime: 8 * H + 3, fundingRate: '0.0001' }]);
ok(fm.get(8 * H) === 0.0001, 'rata de funding pusă pe decontarea de 8 ore');

// ---------- Etapa 4: variantele A–G ----------
{
  const V = WF.VARIANTS;
  ok(V.length === 9 && V.map(v => v.id).join('') === 'ABCDEFGHI', 'variantele A–I');
  ok(V.filter(v => !v.combo).every(v => [v.filter, v.cfg, v.tf4h].filter(Boolean).length === 1 && (!v.cfg || Object.keys(v.cfg).length === 1)) && V.filter(v => v.combo).map(v => v.id).join('') === 'H', 'fiecare variantă schimbă o singură regulă, în afară de combinația H aprobată');
  const vs = WF.variantSignals(K, H, sig);
  ok(['A', 'B', 'F'].every(k => vs[k].every((x, i) => !x || x === sig[i])) && ['A', 'B'].every(k => vs[k].filter(Boolean).length < sig.filter(Boolean).length), 'filtrele A, B, F doar scot semnale de bază, nu adaugă');
  ok(vs.C === sig && vs.D === sig && vs.E === sig, 'C, D, E au aceleași intrări ca baza (schimbă doar ieșirea sau stopul)');
  // filtrele nu se uită în viitor
  const vs2 = WF.variantSignals(K2, H, sig2);
  ok(['A', 'B', 'F'].every(k => vs[k].slice(0, i0 + 1).every((x, i) => x === vs2[k][i])), 'filtrele nu depind de lumânările viitoare');
  ok(WF.FILTERS.session([{ time: Date.UTC(2026, 0, 1, 6) }], 'LONG', H) === true && WF.FILTERS.session([{ time: Date.UTC(2026, 0, 1, 20) }], 'LONG', H) === false, 'sesiunea: semnal confirmat la 07:00 intră, la 21:00 nu');
  // 4h: grupuri complete aliniate, semnal pus pe ultima oră, intrarea la deschiderea 4h următoare
  const c4 = WF.to4h(K);
  ok(c4.every(k => k.time % (4 * H) === 0) && c4[0].close === K[c4[0].last].close && c4[0].high === Math.max(...K.slice(c4[0].last - 3, c4[0].last + 1).map(k => k.high)), 'lumânări de 4h corecte din 1h');
  const j = vs.G.findIndex(Boolean);
  ok(j > 0 && (K[j + 1].time % (4 * H)) === 0 && vs.G[j].candle.time === K[j].time - 3 * H, 'semnalul 4h: intrarea la deschiderea lumânării de 4h următoare');
  // parametrii variantei schimbă doar ce trebuie
  const cfgPos = P.openReal('BTC', 'LONG', { time: 0, open: 100, high: 101, low: 99, close: 100 }, { time: H, open: 100, high: 100, low: 100, close: 100 }, 5, 10, costs, { partialR: 1 });
  const basePos = P.openReal('BTC', 'LONG', { time: 0, open: 100, high: 101, low: 99, close: 100 }, { time: H, open: 100, high: 100, low: 100, close: 100 }, 5, 10, costs);
  ok(Math.abs(P.partialPrice(cfgPos) - (cfgPos.entry + cfgPos.risk)) < 1e-12 && Math.abs(P.partialPrice(basePos) - (basePos.entry + 0.75 * basePos.risk)) < 1e-12 && basePos.cfg === undefined, 'C: parțial la 1R; fără variantă rămâne 0,75R');
  const eP = P.openReal('BTC', 'LONG', { time: 0, open: 100, high: 101, low: 99, close: 100 }, { time: H, open: 100, high: 100, low: 100, close: 100 }, 5, 10, costs, { stopBuffer: 0.005 });
  ok(Math.abs(eP.stop - 99 * 0.995) < 1e-12 && Math.abs(basePos.stop - 99 * 0.99) < 1e-12, 'E: stop la 0,5%; baza la 1%');
  // comparația: trece doar peste bază ȘI cu tot intervalul peste zero ȘI minimum 20 de tranzacții
  const fsC = [{ trainFrom: 0, trainTo: 100, testFrom: 100, testTo: 1000 }];
  const many = (net, n) => Array.from({ length: n }, (_, k) => row(100 + k * 10, 105 + k * 10, net + (k % 2 ? 0.001 : -0.001)));
  const cmp = WF.compare({ v5: many(-0.01, 30), X: many(0.02, 30), Y: many(-0.005, 30), Z: many(0.05, 5) }, 'v5', fsC, 20);
  ok(!WF.compare({ v5: many(-0.01, 30), X: many(0.02, 30) }, 'v5', fsC).X.passes, 'criteriul implicit cere 100 de tranzacții: 30 nu ajung');
  ok(cmp.X.passes && !cmp.Y.passes && !cmp.Z.passes && !cmp.v5.passes, 'trece doar varianta peste bază, cu interval peste zero și eșantion suficient');
  ok(cmp.Y.expR > cmp.v5.expR && !cmp.Y.passes, 'mai bună decât baza dar tot pe minus: nu trece');
}
// ---------- variantele H și I ----------
{
  const vs = WF.variantSignals(K, H, sig);
  ok(vs.H.every((x, i) => !x || (vs.G[i] && vs.G[i].side === x.side)) && vs.H.filter(Boolean).length <= vs.G.filter(Boolean).length, 'H = semnalele 4h ale lui G, filtrate de volatilitate');
  const sg = { time: 0, open: 100, high: 101, low: 99, close: 100 }, cf = { limitEntry: true };
  const fill = P.openReal('BTC', 'LONG', sg, { time: H, open: 100.3, high: 100.5, low: 99.8, close: 100 }, 5, 10, costs, cf);
  ok(fill.entry === 100 && fill.entryMaker, 'I: limita la închiderea semnalului se execută când prețul trece prin ea');
  ok(P.openReal('BTC', 'LONG', sg, { time: H, open: 100.3, high: 100.5, low: 100, close: 100.2 }, 5, 10, costs, cf).unfilled, 'I: doar atinsă, fără să treacă: neexecutată');
  ok(P.openReal('BTC', 'LONG', sg, { time: H, open: 99.7, high: 100, low: 99.6, close: 99.8 }, 5, 10, costs, cf).entry === 99.7, 'I: deschidere sub limită: execuție la deschidere');
  const out = P.walkReal(fill, [{ time: H, open: 100.3, high: 100.5, low: 97, close: 98 }]);
  ok(out && Math.abs(out.fees - 5 * (0.0002 + 0.0005 * out.exit / fill.entry)) < 1e-12, 'I: intrarea plătește comision maker');
  const sim = WF.simulate('BTC', K, vs.I, { ms: H, leverage: 5, margin: 10, costs, cfg: cf });
  ok(sim.trades.length > 0 && sim.trades.every(t => t.legs[0] && Math.abs(t.entry - t.entryTrigger) < 1e-12), 'I: pe tot istoricul, intrările sunt la limită sau la deschidere, fără slippage');
}
console.log(fails ? `${fails} FAIL` : 'ALL OK');
process.exitCode = fails ? 1 : 0;
