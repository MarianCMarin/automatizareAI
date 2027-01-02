// Crypto AI — pozițiile reale ale lui Marian din Pionex, trecute de mână și urmărite cu prețul live.
// Fără cheie API: aplicația nu vede contul și nu pune ordine. Aici e doar calculul; ecranul e în app.js.
(function (root) {
  'use strict';
  const MAX_LEV = 5, NEAR = 0.25; // „aproape de stop”: a rămas sub un sfert din drumul intrare–stop

  // Citește „1.498,50”, „1498.5”, „1498,5” și „1.510”. La un singur punct urmat de 3 cifre alege varianta apropiată de prețul live.
  function parseNum(txt, ref) {
    const s = String(txt == null ? '' : txt).replace(/[^\d.,]/g, '');
    if (!/\d/.test(s)) return null;
    const dot = s.includes('.'), com = s.includes(',');
    let v;
    if (dot && com) v = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (com) v = s.replace(',', '.');
    else v = s;
    const a = Number(v);
    if (/^\d{1,3}([.,]\d{3})+$/.test(s) && ref > 0) {
      const b = Number(s.replace(/[.,]/g, '')), off = x => x > 0 ? Math.abs(Math.log(x / ref)) : Infinity;
      return !(a > 0) || off(b) < off(a) ? b : a;
    }
    return Number.isFinite(a) ? a : null;
  }

  // Întoarce un mesaj de eroare sau null.
  function check(p, price) {
    if (!(p.entry > 0)) return 'Scrie prețul de intrare.';
    if (!(p.margin > 0)) return 'Scrie câți USDT ai pus (marja).';
    if (!(p.lev >= 1 && p.lev <= MAX_LEV)) return `Levierul trebuie să fie între 1 și ${MAX_LEV}.`;
    if (price > 0 && Math.abs(Math.log(p.entry / price)) > Math.log(2)) return 'Prețul de intrare e foarte departe de prețul de acum. Verifică moneda și cifra.';
    const d = p.side === 'LONG' ? 1 : -1;
    if (p.sl && p.tp && d * (p.tp - p.sl) <= 0) return d > 0 ? 'La LONG, ținta trebuie să fie peste stop.' : 'La SHORT, ținta trebuie să fie sub stop.';
    if (p.tp && d * (p.tp - p.entry) <= 0) return d > 0 ? 'La LONG, ținta trebuie să fie peste intrare.' : 'La SHORT, ținta trebuie să fie sub intrare.';
    return null;
  }

  // Câștigul e brut, ca „PnL nerealizat” din Pionex: fără comisioane și funding.
  function calc(p, price) {
    const d = p.side === 'LONG' ? 1 : -1, qty = p.margin * p.lev / p.entry, at = x => d * (x - p.entry) * qty;
    const pnl = at(price), r = { d, qty, pnl, pct: pnl / p.margin, liq: p.entry * (1 - d / p.lev) };
    if (p.sl) { r.slPnl = at(p.sl); r.toSl = d * (price - p.sl); }
    if (p.tp) { r.tpPnl = at(p.tp); r.toTp = d * (p.tp - price); }
    if (p.sl && p.tp) r.pos = Math.min(1, Math.max(0, d * (price - p.sl) / (d * (p.tp - p.sl))));
    const room = p.sl ? d * (p.entry - p.sl) : 0;
    r.state = p.hit ? p.hit.k : p.sl && r.toSl <= 0 ? 'sl' : p.tp && r.toTp <= 0 ? 'tp' : !p.sl ? 'nosl' : room > 0 && r.toSl < NEAR * room ? 'near' : pnl >= 0 ? 'plus' : 'minus';
    return r;
  }

  // Prima atingere de stop sau țintă în lumânările începute după `p.from`. În aceeași lumânare câștigă stopul (varianta prudentă).
  // `iv` = durata lumânării: ora începută înainte de `from` se ia și ea, dacă poziția exista deja la începutul ei.
  function firstHit(p, bars, iv = 60000) {
    const long = p.side === 'LONG', start = Math.floor(p.from / iv) * iv, from = start >= (p.added || p.from) ? start : p.from;
    for (const k of bars) {
      if (k.time < from) continue;
      if (p.sl && (long ? k.low <= p.sl : k.high >= p.sl)) return { k: 'sl', at: k.time };
      if (p.tp && (long ? k.high >= p.tp : k.low <= p.tp)) return { k: 'tp', at: k.time };
    }
    return null;
  }

  const api = { MAX_LEV, parseNum, check, calc, firstHit };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Mine = api;
})(typeof self !== 'undefined' ? self : this);
