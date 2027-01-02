// Crypto AI — suport și rezistență, plus ideea lui Marian (02.01.2027): prețul coboară puțin SUB suport, revine și
// închide înapoi PESTE el → LONG cu ținta mare la rezistență și două ținte pe drum. În oglindă la rezistență → SHORT.
// Arată probabilități, nu certitudini. Testul pe istoric și rezultatul lui sunt în SIMULARE.md.
(function (root) {
  'use strict';
  const W = 5, NEAR = 0.006, BACK = 6, LOOK = 500;
  // Vârfuri și minime locale, grupate când sunt la mai puțin de 0,6%; cele mai atinse 3 deasupra prețului și 3 dedesubt.
  function levels(rows) {
    const piv = [];
    for (let i = W; i < rows.length - W; i++) {
      let hi = -Infinity, lo = Infinity;
      for (let j = i - W; j <= i + W; j++) { hi = Math.max(hi, rows[j].high); lo = Math.min(lo, rows[j].low); }
      if (rows[i].high === hi) piv.push(rows[i].high);
      if (rows[i].low === lo) piv.push(rows[i].low);
    }
    piv.sort((a, b) => a - b);
    const cl = [];
    piv.forEach(v => { const c = cl[cl.length - 1]; if (c && v / c.avg - 1 < NEAR) { c.sum += v; c.n++; c.avg = c.sum / c.n; } else cl.push({ sum: v, n: 1, avg: v }); });
    const price = rows[rows.length - 1].close, pick = a => a.filter(c => c.n >= 2).sort((x, y) => y.n - x.n).slice(0, 3);
    return { res: pick(cl.filter(c => c.avg > price)), sup: pick(cl.filter(c => c.avg < price)) };
  }
  // Semnalul pe lumânarea închisă i. Nivelurile vin doar din ce se știa înainte de străpungere.
  function signalAt(k, i) {
    const z = i - BACK;
    if (z < 200) return null;
    const L = levels(k.slice(Math.max(0, z - LOOK), z + 1)), c = k[i].close, pc = k[i - 1].close;
    let lo = Infinity, hi = -Infinity, atr = 0;
    for (let j = z + 1; j <= i; j++) { lo = Math.min(lo, k[j].low); hi = Math.max(hi, k[j].high); }
    for (let j = z - 13; j <= z; j++) atr += Math.max(k[j].high - k[j].low, Math.abs(k[j].high - k[j - 1].close), Math.abs(k[j].low - k[j - 1].close)) / 14;
    let s = null;
    for (const { avg: v } of L.sup) if (c > v && lo < v * 0.9995 && v - lo <= 2 * atr && (pc <= v || k[i].low < v)) s = { side: 'LONG', level: v, sl: lo - 0.1 * atr };
    for (const { avg: v } of L.res) if (c < v && hi > v * 1.0005 && hi - v <= 2 * atr && (pc >= v || k[i].high > v)) s = s ? null : { side: 'SHORT', level: v, sl: hi + 0.1 * atr };
    if (!s) return null;
    const d = s.side === 'LONG' ? 1 : -1, T = (d > 0 ? L.res : L.sup).map(x => x.avg).filter(x => d * (x - c) > 0);
    if (!T.length || d * (c - s.sl) <= 0) return null;
    const far = T.sort((a, b) => Math.abs(a - c) - Math.abs(b - c))[0];
    if (Math.abs(far - c) < Math.abs(c - s.sl)) return null; // ținta trebuie să fie cel puțin cât riscul
    return { ...s, d, at: i, entry: c, tps: [1 / 3, 2 / 3, 1].map(f => c + (far - c) * f) };
  }
  // Șansa să atingă `tp` înaintea lui `sl`, pornind de la `price`: cu cât ținta e mai departe decât stopul, cu atât e mai mică.
  const chance = (price, sl, tp) => Math.min(1, Math.max(0, (price - sl) / (tp - sl)));
  // Ideea activă: cel mult 3 lumânări vechime, fără stop sau țintă finală atinse, cu drum rămas cel puțin cât riscul.
  function setup(closed, price) {
    for (let i = closed.length - 1; i >= closed.length - 4; i--) {
      const s = signalAt(closed, i);
      if (!s) continue;
      const hit = closed.slice(i + 1).some(k => s.d > 0 ? k.low <= s.sl || k.high >= s.tps[2] : k.high >= s.sl || k.low <= s.tps[2]);
      if (hit || s.d * (price - s.sl) <= 0 || s.d * (s.tps[2] - price) < s.d * (price - s.sl)) return null;
      return { ...s, age: closed.length - 1 - i, p: s.tps.map(t => s.d * (t - price) <= 0 ? null : chance(price, s.sl, t)) };
    }
    return null;
  }
  // Lumânări mai mari din unele mai mici (10m din 5m, fiindcă bursele nu oferă 10m).
  function aggregate(rows, ms) {
    const out = [];
    for (const k of rows) {
      const t = Math.floor(k.time / ms) * ms, p = out[out.length - 1];
      if (p && p.time === t) { p.high = Math.max(p.high, k.high); p.low = Math.min(p.low, k.low); p.close = k.close; p.volume += k.volume || 0; }
      else out.push({ time: t, open: k.open, high: k.high, low: k.low, close: k.close, volume: k.volume || 0 });
    }
    if (rows.length && rows[0].time % ms) out.shift(); // prima lumânare e incompletă
    return out;
  }
  const api = { levels, signalAt, setup, chance, aggregate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SR = api;
})(typeof self !== 'undefined' ? self : this);
