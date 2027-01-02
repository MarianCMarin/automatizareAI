// Stilurile A-E (planșele aprobate de Marian, 2.01.2027) și „Parte de VSL”.
// Pe ecran apare doar ce se spune: fără cifre sau comparații inventate; ce lipsește nu are cadru.
// Nimic peste față: peste filmarea plină textul stă sus (sub 0,245 H) sau pe piept, jos;
// în cadrele împărțite filmarea coboară sub panou. Totul se calculează din fraze și cuvinte,
// deci previzualizarea e identică cu exportul.

export const STILURI = { A: 'Revista', B: 'Ecran împărțit', C: 'Conversația', D: 'Scena dirijorului', E: 'Documentar' };
const IDS = Object.keys(STILURI);

// stil diferit de ultimele 4: cel folosit cel mai demult
export function nextStil(folosite = []) {
  const ult = folosite.slice(-4);
  return IDS.find(s => !ult.includes(s)) || IDS[0];
}
export const pushStil = (folosite, s) => [...(folosite || []), s].slice(-4);

// ---------- VSL: numerotarea părților în ordinea din lot ----------
const FACUT = ['randat', 'urca', 'urcat'];
export function numberVsl(items, ocupate = []) {
  const luate = new Set([...ocupate, ...items.filter(i => FACUT.includes(i.st) && i.part).map(i => i.part)]);
  let n = 1;
  for (const it of items) {
    if (FACUT.includes(it.st)) continue;
    while (luate.has(n)) n++;
    it.part = n++;
  }
  return items;
}
export function vslTitle(part, name) {
  const baza = String(name || 'video').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/^VSL_\d+_/i, '').trim().replace(/\s+/g, '_');
  return `VSL_${String(part).padStart(2, '0')}_${baza}`.slice(0, 80);
}

// ---------- planul cadrelor ----------
const bare = w => String(w || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9%-]/g, '');
const SLAB = new Set('si ca sa de la o un in pe cu din care a al ale ai ce mai dar iar sau nu se isi iti imi le il i ne va vei pentru fiindca este e sunt cand cum tot dintre acest aceasta aceste acea acel cei cele'.split(' '));
const NETEZ = s => String(s || '').replace(/\s+/g, ' ').trim();

// text scurt, cuvânt cu cuvânt din ce s-a spus: până la prima virgulă sau n cuvinte, fără coadă slabă
export function scurt(text, n = 9) {
  const w = NETEZ(text).split(' ');
  const c = w.findIndex((x, i) => i >= 2 && /[,;:.!?]$/.test(x));
  let out = c >= 0 && c < n ? w.slice(0, c + 1) : w.slice(0, n);
  const taiat = out.length < w.length && !/[.!?]$/.test(out[out.length - 1]);
  if (taiat) while (out.length > 2 && SLAB.has(bare(out[out.length - 1]))) out = out.slice(0, -1);
  return out.join(' ').replace(/[,;:]$/, '').replace(/\.$/, '') + (taiat && !/[,;:]$/.test(out[out.length - 1]) ? '…' : '');
}

// propozițiile mici (între semne de punctuație), cu secunda la care încep
function clauses(words, sentences) {
  if (!words || words.length < 4) return (sentences || []).map(s => ({ text: s.text, s: s.s, e: s.e }));
  const out = []; let cur = [];
  words.forEach((w, i) => {
    cur.push(w);
    const nx = words[i + 1];
    if (!nx || /[.!?]$/.test(w.w) || (/[,;:]$/.test(w.w) && cur.length >= 3)) {
      out.push({ text: cur.map(x => x.w).join(' '), s: cur[0].t, e: nx ? nx.t : cur[cur.length - 1].t + 0.8 });
      cur = [];
    }
  });
  return out;
}

const NUM = /(\d+(?:[.,]\d+)*(?:\s?[-–]\s?\d+)?)\s*(%)?\s*(?:de\s+)?([\p{L}-]+(?:\s+(?:pe|într-un|într-o|în)\s+\p{L}+)?)?/u;
const TIMP = /^(ani|luni|zile|ore|saptamani|minute|secunde)/;
export function cifra(text) {
  const m = NETEZ(text).match(NUM);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
  if (!(n >= 2) && !m[2]) return null;
  const unit = m[3] || '';
  if (!m[2] && (!unit || SLAB.has(bare(unit)))) return null;
  // graficul are o bară pentru fiecare unitate rostită; altfel nu se desenează
  const bare1 = bare(unit.split(' ')[0]);
  const bars = !m[2] && TIMP.test(bare1) && Number.isInteger(n) && n >= 2 && n <= 24 ? n : 0;
  return { value: m[1].replace(/\s/g, '') + (m[2] || ''), unit, bars };
}

const INAINTE = /(^| )(inainte|pana acum|pe vremuri|odinioara)( |$)/;
const ACUM = /(^| )(acum|astazi|azi)( |$)/;
const plat = s => NETEZ(s).split(' ').map(bare).join(' ');
export function inainteAcum(sentences) {
  for (let i = 0; i < sentences.length; i++) {
    if (!INAINTE.test(plat(sentences[i].text))) continue;
    for (let j = i + 1; j < sentences.length && j <= i + 3; j++) {
      const p = plat(sentences[j].text).replace(/pana acum/g, '');
      if (ACUM.test(p)) return { a: sentences[i], b: sentences[j] };
    }
  }
  return null;
}

export function planStil(words, sentences, T, opts = {}) {
  const ev = [], vsl = !!opts.vsl;
  const S = (sentences || []).filter(s => NETEZ(s.text));
  if (!S.length || !(T > 0)) return ev;
  const free = (a, b) => ev.every(x => b <= x.start + 0.05 || a >= x.end - 0.05);
  const add = (kind, start, end, extra) => { if (end - start >= 1.2 && free(start, end)) { ev.push({ kind, start, end, ...extra }); return true; } return false; };
  if (!vsl) {
    add('hook', 0, Math.min(3.2, Math.max(2, S[0].e), T), { text: scurt(opts.title || S[0].text, opts.title ? 20 : 15) });
    if (T >= 10) {
      const last = S[S.length - 1], s = Math.max(T - 4, Math.min(last.s, T - 2.5));
      const fin = clauses(words, S).pop();
      add('end', s, T, { text: scurt(fin && NETEZ(fin.text).split(' ').length >= 3 ? fin.text : last.text, 15), cta: NETEZ(opts.cta) });
    }
  }
  const ba = inainteAcum(S);
  if (ba) add('ba', ba.a.s, Math.min(ba.b.s + 3, ba.b.e, T), { a: scurt(ba.a.text, 8), b: scurt(ba.b.text, 8), tb: ba.b.s });
  const C = clauses(words, S);
  let nt = 0;
  for (const s of C) {
    if (nt < 2 && /^(dar|insa|si aici|de fapt|totusi|iar)( |$)/.test(plat(s.text)) && add('turn', s.s, Math.min(s.s + 1.8, s.e, T), { text: scurt(s.text, 12) })) nt++;
  }
  // cifra intră când e rostită și nu se repetă
  const aratate = new Set();
  let nr = 0;
  for (const c of C) {
    const f = nr < 4 && cifra(c.text);
    if (!f || aratate.has(f.value + ' ' + f.unit)) continue;
    const rost = (words || []).find(w => w.t >= c.s - 0.05 && w.t < c.e && /\d/.test(w.w));
    const de = Math.max(rost ? Math.max(c.s, rost.t - 0.8) : c.s, ev.some(x => x.kind === 'hook') ? 3.2 : 0);
    const pana = Math.min(de + 3.5, T, ...ev.filter(x => x.start >= de + 1.5).map(x => x.start));
    if (add('num', de, pana, { ...f, text: scurt(c.text, 9) })) { nr++; aratate.add(f.value + ' ' + f.unit); }
  }
  let last = 0, n = 0;
  for (const c of C) {
    const s = c.s, e = Math.min(s + 3, Math.max(c.e, s + 2), T);
    const lastEnd = Math.max(last, ...ev.filter(x => x.end <= s).map(x => x.end), 0);
    if (s - lastEnd < (vsl ? 2.5 : 2.2) || NETEZ(c.text).split(' ').length < 3) continue;
    if (add('card', s, e, { text: scurt(c.text, 12), n: 0 })) last = e;
  }
  ev.sort((a, b) => a.start - b.start);
  ev.forEach(x => { if (x.kind === 'card') x.n = ++n; });
  return ev;
}

// ---------- desen ----------
const PET = '#0F4C4A', PETD = '#0B3230', CORAL = '#FF6B4A', LIGHT = '#F1F7F5', MINT = '#CFE7DF', WHITE = '#FFFFFF';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = p => { p = clamp(p, 0, 1); return 1 - Math.pow(1 - p, 3); };
const F = (w, px) => `${w} ${px}px Montserrat, "Helvetica Neue", Roboto, Arial, sans-serif`;
function rr(c, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
const box = (c, x, y, w, h, r, col) => { c.fillStyle = col; rr(c, x, y, w, h, r); c.fill(); };
function lines(c, text, maxW) {
  const out = []; let l = '';
  for (const w of String(text).split(' ')) {
    const n = l ? l + ' ' + w : w;
    if (l && c.measureText(n).width > maxW) { out.push(l); l = w; } else l = n;
  }
  if (l) out.push(l);
  return out;
}
// text care încape mereu în caseta dată: se micșorează până intră
function fit(c, text, maxW, maxH, size, weight = 800) {
  let f = size, L;
  for (;;) {
    c.font = F(weight, f); L = lines(c, text, maxW);
    if (f <= 10 || (L.length * f * 1.16 <= maxH && L.every(l => c.measureText(l).width <= maxW))) break;
    f *= 0.94;
  }
  return { f, L, h: L.length * f * 1.16, w: Math.max(0, ...L.map(l => c.measureText(l).width)) };
}
// scrie în caseta (x, y, w, h): align 'left' | 'center'; întoarce măsurile
function say(c, text, x, y, w, h, size, col, { align = 'center', weight = 800, valign = 'middle' } = {}) {
  const m = fit(c, text, w, h, size, weight);
  c.fillStyle = col; c.textAlign = align; c.textBaseline = 'middle';
  const top = valign === 'top' ? y : y + (h - m.h) / 2;
  m.L.forEach((l, i) => c.fillText(l, align === 'center' ? x + w / 2 : x, top + m.f * 1.16 * (i + 0.5)));
  return m;
}
// balon / casetă pe măsura textului
function bubble(c, text, x, y, maxW, maxH, size, bg, col, { align = 'left', pad = size * 0.55, tail = false } = {}) {
  const m = fit(c, text, maxW - pad * 2, maxH - pad * 1.4, size);
  const w = m.w + pad * 2, h = m.h + pad * 1.4, bx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  c.save(); c.shadowColor = 'rgba(0,0,0,.3)'; c.shadowBlur = size * 0.5; box(c, bx, y, w, h, size * 0.6, bg); c.restore();
  if (tail) { const tx = align === 'right' ? bx + w - size * 0.8 : bx + size * 0.8; c.fillStyle = bg; c.beginPath(); c.moveTo(tx - size * 0.35, y + h - 2); c.lineTo(tx + size * 0.35, y + h - 2); c.lineTo(tx + (align === 'right' ? size * 0.4 : -size * 0.4), y + h + size * 0.4); c.fill(); }
  say(c, text, bx + pad, y, m.w + 1, h, m.f, col, { align: 'left' });
  return h;
}
// filmarea într-un cadru; dy o coboară, ca panoul de sus să nu ajungă pe față
function person(c, draw, path, dy = 0, zoom = 1, W = 0, H = 0) {
  c.save(); path(); c.clip();
  if (zoom !== 1) { c.translate(W / 2, H * 0.37); c.scale(zoom, zoom); c.translate(-W / 2, -H * 0.37); }
  c.translate(0, dy); draw();
  c.restore();
}
const full = (c, W, H) => () => { c.beginPath(); c.rect(0, 0, W, H); };
function grafic(c, x, y, w, h, n, p, col, hot) {
  const g = w / n * 0.25, bw = (w - g * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const k = ease(p * (n + 2) * 2.2 - i), bh = h * (0.18 + 0.82 * (i + 1) / n) * k;
    if (bh > 0) box(c, x + i * (bw + g), y + h - bh, bw, bh, bw * 0.15, i === n - 1 ? hot : col);
  }
}
// cifra, cu ce numără și (unde se poate) graficul din B
function bloc(c, s, x, y, w, h, u, p, col, colUnit, colBar, align = 'center', withGraph = false) {
  const g = withGraph && s.bars;
  say(c, s.value, x, y, w, h * (g ? 0.34 : 0.62), u * (g ? 0.13 : 0.22), col, { align });
  say(c, s.unit, x, y + h * (g ? 0.34 : 0.64), w, h * (g ? 0.22 : 0.34), u * 0.072, colUnit, { align });
  if (g) grafic(c, align === 'center' ? x : x, y + h * 0.58, w, h * 0.4, s.bars, p, colBar, CORAL);
}

const cache = new WeakMap();
function events(d) {
  let m = cache.get(d.words);
  const k = JSON.stringify([d.stil, d.T, (d.sentences || []).map(s => s.text)]);
  if (!m || m.k !== k) { m = { k, ev: planStil(d.words, d.sentences, d.T, d.stil) }; cache.set(d.words, m); }
  return m.ev;
}

const DESEN = {
  // A. Revista: pagină deschisă, filmarea într-o fotografie rotunjită
  A(c, W, H, u, t, s, p, d) {
    if (!s) return d.draw(), { capY: 0.7 };
    c.fillStyle = LIGHT; c.fillRect(0, 0, W, H);
    person(c, d.draw, () => rr(c, W * 0.035, H * 0.33, W * 0.93, H * 0.655, u * 0.05), H * 0.1);
    const x = W * 0.07, w = W * 0.86, dy = (1 - ease(p * 3)) * u * 0.06;
    c.fillStyle = PET; c.font = F(800, u * 0.046); c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText('DIRIJOR', x, H * 0.04); c.fillRect(x, H * 0.062, w, Math.max(2, u * 0.004));
    const y = H * 0.08 + dy, h = H * 0.23;
    if (s.kind === 'num') bloc(c, s, x, y, w, h, u, p, PET, CORAL, PET, 'center', d.vsl);
    else if (s.kind === 'ba') {
      const cw = w * 0.485;
      [[x, 'ÎNAINTE', s.a, WHITE, PET, 1], [x + w - cw, 'ACUM', s.b, PET, WHITE, t >= s.tb ? 1 : 0]].forEach(([bx, lab, tx, bg, col, on]) => {
        if (!on) return;
        box(c, bx, y, cw, h, u * 0.03, bg);
        say(c, lab, bx + u * 0.03, y + u * 0.02, cw - u * 0.06, u * 0.07, u * 0.05, CORAL, { align: 'left' });
        say(c, tx, bx + u * 0.03, y + u * 0.1, cw - u * 0.06, h - u * 0.12, u * 0.068, col, { align: 'left' });
      });
    } else if (s.kind === 'card') {
      say(c, String(s.n).padStart(2, '0'), x, y, w * 0.18, h * 0.6, u * 0.12, PET, { align: 'left' });
      c.fillStyle = MINT; c.fillRect(x + w * 0.21, y + h * 0.08, u * 0.008, h * 0.75);
      say(c, s.text, x + w * 0.26, y, w * 0.74, h * 0.92, u * 0.082, PETD, { align: 'left' });
    } else {
      const m = say(c, s.text, x, y, w, h * (s.cta ? 0.74 : 0.9), u * 0.105, PETD, { align: 'left' });
      c.fillStyle = CORAL; c.fillRect(x, y + (h * (s.cta ? 0.74 : 0.9) + m.h) / 2 + u * 0.008, m.w * ease(p * 2), u * 0.018);
      if (s.cta) bubble(c, s.cta, W / 2, H * 0.87, w, H * 0.08, u * 0.055, CORAL, WHITE, { align: 'center' });
    }
    return { capY: 0.8, nocap: s.kind === 'end' && !!s.cta };
  },
  // B. Ecran împărțit: sus ce explică, jos tu; linia coral se mută după idee
  B(c, W, H, u, t, s, p, d) {
    if (!s) return d.draw(), { capY: 0.7 };
    const q = ease(p * 3) * ease((s.end - t) / 0.25);
    const top = H * 0.34 * (s.kind === 'hook' || s.kind === 'end' ? 1 : q);
    c.fillStyle = PETD; c.fillRect(0, 0, W, H);
    person(c, d.draw, () => { c.beginPath(); c.rect(0, top, W, H - top); }, top * 0.36);
    c.fillStyle = PET; c.fillRect(0, 0, W, top);
    c.save(); c.beginPath(); c.rect(0, 0, W, top); c.clip();
    const x = W * 0.07, w = W * 0.86, y = H * 0.035, h = H * 0.28;
    if (s.kind === 'num') bloc(c, s, x, y, w, h, u, p, WHITE, MINT, MINT, 'center', true);
    else if (s.kind === 'ba') {
      [['ÎNAINTE', s.a, 0, 1, '#6B8583'], ['ACUM', s.b, h * 0.52, t >= s.tb, CORAL]].forEach(([lab, tx, oy, on, col]) => {
        if (!on) return;
        bubble(c, lab, x, y + oy, w, h * 0.17, u * 0.048, col, WHITE);
        say(c, tx, x, y + oy + h * 0.19, w, h * 0.29, u * 0.065, WHITE, { align: 'left' });
      });
    } else if (s.kind === 'card') {
      c.fillStyle = CORAL; c.fillRect(x, y + h * 0.2, u * 0.014, h * 0.6);
      say(c, s.text, x + u * 0.05, y, w - u * 0.05, h, u * 0.085, WHITE, { align: 'left' });
    } else {
      say(c, s.text, x, y, w, h * (s.cta ? 0.7 : 1), u * 0.095, WHITE);
      if (s.cta) bubble(c, s.cta, W / 2, y + h * 0.74, w, h * 0.26, u * 0.055, CORAL, WHITE, { align: 'center' });
    }
    c.restore();
    c.fillStyle = CORAL; c.fillRect(0, top - u * 0.006, W * (s.kind === 'turn' ? ease(p * 2) : 1), u * 0.012);
    return { capY: 0.78 };
  },
  // C. Conversația: tu pe tot ecranul, ideile vin ca mesaje
  C(c, W, H, u, t, s, p, d) {
    d.draw();
    if (!s) return { capY: 0.68 };
    const x = W * 0.06, w = W * 0.88, y = H * 0.045, k = ease(p * 4);
    c.save(); c.globalAlpha = Math.min(k, ease((s.end - t) / 0.2));
    c.translate(0, (1 - k) * u * 0.05);
    if (s.kind === 'num') {
      box(c, x, y, w, H * 0.2, u * 0.04, WHITE);
      bloc(c, s, x + u * 0.04, y + u * 0.02, w - u * 0.08, H * 0.2 - u * 0.04, u, p, PET, PETD, PET, 'left', d.vsl);
    } else if (s.kind === 'ba') {
      const h1 = bubble(c, s.a, W - x, y + u * 0.07, w * 0.85, H * 0.08, u * 0.055, '#E3EAE9', PETD, { align: 'right', tail: true });
      say(c, 'ÎNAINTE', x, y, w, u * 0.06, u * 0.048, WHITE);
      if (t >= s.tb) bubble(c, s.b, W - x, y + u * 0.1 + h1, w * 0.85, H * 0.085, u * 0.055, CORAL, WHITE, { align: 'right', tail: true });
    } else if (s.kind === 'card') {
      const right = s.n % 2 === 0;
      bubble(c, s.text, right ? W - x : x, y, w * 0.88, H * 0.18, u * 0.066, right ? CORAL : WHITE, right ? WHITE : PETD, { align: right ? 'right' : 'left', tail: true });
    } else {
      const w1 = s.text.split(' '), m = Math.ceil(w1.length / 2);
      const parts = w1.length > 4 ? [w1.slice(0, m).join(' '), w1.slice(m).join(' ')] : [s.text];
      let yy = y;
      parts.forEach((tx, i) => { if (p * (s.end - s.start) >= i * 0.5) yy += bubble(c, tx, x, yy, w, H * 0.12, u * 0.068, WHITE, PETD, { tail: true }) + u * 0.04; });
      if (s.cta) bubble(c, s.cta, W / 2, H * 0.8, w, H * 0.09, u * 0.058, CORAL, WHITE, { align: 'center' });
    }
    c.restore();
    return { capY: 0.68 };
  },
  // D. Scena dirijorului: tu într-o arcadă, ideile pe portativ
  D(c, W, H, u, t, s, p, d) {
    c.fillStyle = PET; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(207,231,223,.18)'; c.lineWidth = Math.max(1, u * 0.003);
    for (let i = 0; i < 5; i++) { c.beginPath(); for (let x = 0; x <= W; x += W / 24) c.lineTo(x, H * 0.06 + i * H * 0.03 + Math.sin(x / W * 7 + t * 0.6) * u * 0.008); c.stroke(); }
    const ax = W * 0.07, aw = W * 0.86, ay = H * 0.27, r = aw / 2;
    const arch = () => { c.beginPath(); c.moveTo(ax, H); c.lineTo(ax, ay + r); c.arc(ax + r, ay + r, r, Math.PI, 0); c.lineTo(ax + aw, H); c.closePath(); };
    person(c, d.draw, arch, H * 0.08);
    c.strokeStyle = CORAL; c.lineWidth = u * 0.012; arch(); c.stroke();
    if (!s) return { capY: 0.76 };
    const x = W * 0.07, w = W * 0.86, y = H * 0.025, h = H * 0.23;
    c.save(); c.globalAlpha = Math.min(ease(p * 4), ease((s.end - t) / 0.2));
    if (s.kind === 'num') bloc(c, s, x, y, w, h, u, p, WHITE, CORAL, MINT, 'center', d.vsl);
    else if (s.kind === 'ba') {
      [['ÎNAINTE', s.a, x, 1, '#8FB3AE'], ['ACUM', s.b, x + w * 0.52, t >= s.tb, CORAL]].forEach(([lab, tx, bx, on, col]) => {
        if (!on) return;
        say(c, lab, bx, y, w * 0.48, h * 0.25, u * 0.052, col);
        say(c, tx, bx, y + h * 0.28, w * 0.48, h * 0.72, u * 0.062, WHITE);
      });
    } else {
      say(c, s.text, x, y, w, h * 0.72, u * 0.09, WHITE);
      // nota care cade pe portativ sub idee
      const ny = y + h * 0.94 - (1 - ease(p * 3)) * u * 0.05;
      if (s.cta) bubble(c, s.cta, W / 2, y + h * 0.76, w, h * 0.26, u * 0.052, CORAL, WHITE, { align: 'center' });
      else if (s.kind !== 'turn') for (let i = -1; i <= 1; i++) { const nx = W / 2 + i * u * 0.16, yy = ny - i * u * 0.008; c.fillStyle = CORAL; c.beginPath(); c.ellipse(nx, yy, u * 0.02, u * 0.014, -0.4, 0, 7); c.fill(); c.fillRect(nx + u * 0.014, yy - u * 0.055, u * 0.006, u * 0.055); }
    }
    c.restore();
    if (s.kind === 'turn') { const k = ease(p * 1.6); c.strokeStyle = CORAL; c.lineWidth = u * 0.022; c.lineCap = 'round'; c.beginPath(); c.moveTo(W * 0.05, H * 0.9); c.quadraticCurveTo(W * 0.5, H * (0.9 - 0.08 * k), W * (0.05 + 0.85 * k), H * 0.86); c.stroke(); }
    if (s.kind === 'hook') { const k = ease(t / 0.9); c.fillStyle = PETD; c.fillRect(0, 0, W / 2 * (1 - k), H); c.fillRect(W - W / 2 * (1 - k), 0, W / 2 * (1 - k), H); }
    return { capY: 0.76, nocap: s.kind === 'end' && !!s.cta };
  },
  // E. Documentar: filmarea curată, text scurt, apropieri lente. La VSL cadrele se schimbă de la o parte la alta.
  E(c, W, H, u, t, s, p, d) {
    const v = d.vsl ? ((d.part || 1) - 1) % 3 : 0;
    const slow = s ? 1 + 0.035 * p : 1, zoom = [1, 1.05, 1.025][v] * slow;
    if (s && s.kind === 'turn' && !d.vsl) {
      c.fillStyle = PET; c.fillRect(0, 0, W, H);
      const m = say(c, s.text, W * 0.09, H * 0.3, W * 0.82, H * 0.3, u * 0.12, WHITE, { align: 'left' });
      c.fillStyle = CORAL; c.fillRect(0, H * 0.45 + m.h / 2 + u * 0.03, W * 0.7 * ease(p * 2), u * 0.018);
      return { capY: 0.78 };
    }
    person(c, d.draw, full(c, W, H), 0, zoom, W, H);
    const g = c.createLinearGradient(0, 0, 0, H * 0.27); g.addColorStop(0, 'rgba(6,20,20,.85)'); g.addColorStop(1, 'rgba(6,20,20,0)');
    if (s) { c.fillStyle = g; c.fillRect(0, 0, W, H * 0.27); }
    if (!s) return { capY: 0.7 };
    const x = W * 0.07, w = W * 0.86, k = ease(p * 4);
    c.save(); c.globalAlpha = Math.min(k, ease((s.end - t) / 0.2));
    c.translate((v === 2 ? 1 : -1) * (1 - k) * u * 0.06, 0);
    const align = v === 1 ? 'left' : v === 2 ? 'center' : 'left';
    if (s.kind === 'num') {
      if (d.vsl) { box(c, x - u * 0.02, H * 0.028, w + u * 0.04, H * 0.212, u * 0.035, v === 1 ? 'rgba(15,76,74,.94)' : 'rgba(6,28,27,.82)'); bloc(c, s, x + u * 0.02, H * 0.035, w - u * 0.04, H * 0.197, u, p, WHITE, CORAL, MINT, v === 1 ? 'center' : 'left', true); }
      else bloc(c, s, x, H * 0.045, w, H * 0.19, u, p, WHITE, CORAL, MINT, 'left');
    } else if (s.kind === 'ba') {
      [['ÎNAINTE', s.a, H * 0.045, 1, 'rgba(25,60,58,.95)', '#BFD6D2', WHITE], ['ACUM', s.b, H * 0.145, t >= s.tb, WHITE, CORAL, PETD]].forEach(([lab, tx, y, on, bg, cl, ct]) => {
        if (!on) return;
        box(c, x, y, w, H * 0.09, u * 0.025, bg);
        say(c, lab, x + u * 0.03, y, w * 0.23, H * 0.09, u * 0.046, cl, { align: 'left' });
        say(c, tx, x + w * 0.29, y, w * 0.68, H * 0.085, u * 0.056, ct, { align: 'left' });
      });
    } else if (s.kind === 'card') {
      const pos = d.vsl ? (v + s.n) % 3 : 0;
      if (pos === 0) { // jos, cu linie coral
        const m = fit(c, s.text, w - u * 0.06, H * 0.12, u * 0.068);
        box(c, x - u * 0.02, H * 0.8, w + u * 0.04, Math.max(m.h + u * 0.04, H * 0.07), u * 0.025, 'rgba(6,28,27,.72)');
        c.fillStyle = CORAL; c.fillRect(x, H * 0.8 + u * 0.025, u * 0.014, m.h - u * 0.01);
        say(c, s.text, x + u * 0.05, H * 0.8 + u * 0.02, w - u * 0.06, m.h, m.f, WHITE, { align: 'left', valign: 'top' });
      } else if (pos === 1) { // sus, la stânga
        c.fillStyle = CORAL; c.fillRect(x, H * 0.05, u * 0.12, u * 0.016);
        say(c, s.text, x, H * 0.07, w, H * 0.16, u * 0.084, WHITE, { align: 'left', valign: 'top' });
      } else bubble(c, s.text, W / 2, H * 0.06, w, H * 0.17, u * 0.07, PET, WHITE, { align: 'center' });
    } else {
      const m = say(c, s.text, x, H * 0.04, w, H * (s.cta ? 0.15 : 0.18), u * 0.085, WHITE, { align });
      c.fillStyle = CORAL; c.fillRect(align === 'center' ? W / 2 - u * 0.09 : x, H * (s.cta ? 0.115 : 0.13) + m.h / 2 + u * 0.015, u * 0.18, u * 0.014);
      if (s.cta) bubble(c, s.cta, W / 2, H * 0.81, w, H * 0.09, u * 0.058, CORAL, WHITE, { align: 'center' });
    }
    c.restore();
    return { capY: 0.7, nocap: false };
  },
};

// d: { stil: {id, vsl, part, title, cta}, words, sentences, T, draw() = filmarea pe tot canvasul }
export function drawStil(c, W, H, t, d) {
  const u = Math.min(W, H * 0.5625), st = d.stil || {};
  const ev = d.words ? events(d) : [];
  const s = ev.find(x => t >= x.start && t < x.end) || null;
  const p = s ? clamp((t - s.start) / (s.end - s.start), 0, 1) : 0;
  const id = st.vsl ? 'E' : DESEN[st.id] ? st.id : 'A';
  c.save();
  const r = DESEN[id](c, W, H, u, t, s, p, { draw: d.draw, vsl: !!st.vsl, part: st.part });
  c.restore();
  // la deschidere și la final textul e deja pe ecran: subtitrarea nu îl dublează
  return { capY: r.capY, nocap: !!r.nocap || !!(s && s.kind === 'hook') };
}
