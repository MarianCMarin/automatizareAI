// Stilurile A-E (planșele aprobate de Marian, 2.01.2027) și „Parte de VSL”.
// Pe ecran apare doar ce se spune: fără cifre sau comparații inventate; ce lipsește nu are cadru.
// Așezarea din planșă ține tot videoul: fiecare idee spusă are cadrul ei, fără goluri, cu textul întreg.
// Filmarea pe tot ecranul apare doar în stilul E, cel mult 4 secunde la rând.
// Nimic peste față: filmarea coboară sub panou. Totul se calculează din fraze și cuvinte,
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

// ---------- planul cadrelor: câte unul pentru fiecare idee, fără goluri ----------
const bare = w => String(w || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9%-]/g, '');
const SLAB = new Set('si ca sa de la o un in pe cu din care a al ale ai ce mai dar iar sau nu se isi iti imi le il i ne va vei pentru fiindca este e sunt cand cum tot dintre doar chiar acest aceasta aceste acea acel cei cele oricat oricum intr-un intr-o langa toate toata folosesti folosi aceste aceleasi aceeasi acelasi poti trebuie'.split(' '));
const NETEZ = s => String(s || '').replace(/\s+/g, ' ').trim();
const plat = s => NETEZ(s).split(' ').map(bare).join(' ');
export const MAX_PLIN = 4;
const MAX_CUV = 11;

// cuvintele importante spuse în idee (pentru casete și note): cele mai lungi, în ordinea rostirii
export function cheie(text, n = 3) {
  const w = NETEZ(text).split(' ').map((x, i) => ({ x: x.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''), i })).filter(o => o.x.length >= 5 && !SLAB.has(bare(o.x)));
  return [...new Map(w.map(o => [bare(o.x), o])).values()].sort((a, b) => b.x.length - a.x.length).slice(0, n).sort((a, b) => a.i - b.i).map(o => o.x);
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

// o bucată prea lungă se rupe la o legătură („și”, „că”, „pentru”…) cât mai aproape de mijloc
const LEG = new Set('si ca dar sa pentru care iar sau cand unde fara'.split(' '));
function rupe(ws) {
  if (ws.length <= MAX_CUV) return [ws];
  const mid = ws.length / 2;
  let best = Math.round(mid), d = 1e9;
  for (let i = 3; i <= ws.length - 3; i++) if (LEG.has(bare(ws[i].w)) && Math.abs(i - mid) < d) { best = i; d = Math.abs(i - mid); }
  return [...rupe(ws.slice(0, best)), ...rupe(ws.slice(best))];
}
// ideile: propozițiile și părțile lor, cu toate cuvintele rostite
export function idei(words, sentences, T) {
  let ws = (words || []).filter(w => w && w.w);
  if (ws.length < 4) ws = (sentences || []).flatMap(s => { const a = NETEZ(s.text).split(' '); return a.map((w, i) => ({ w, t: s.s + (s.e - s.s) * i / a.length })); });
  let parts = []; let cur = [];
  ws.forEach((w, i) => {
    cur.push(w);
    if (i === ws.length - 1 || /[.!?]$/.test(w.w) || (/[,;:]$/.test(w.w) && cur.length >= 4)) { parts.push(cur); cur = []; }
  });
  parts = parts.flatMap(rupe);
  const start = i => (i ? parts[i][0].t : 0);
  const end = i => (i + 1 < parts.length ? parts[i + 1][0].t : T);
  // o idee prea scurtă ca s-o citești se lipește de vecina ei
  for (let i = 0; parts.length > 1 && i < parts.length;) {
    if (end(i) - start(i) >= 1.6 && parts[i].length >= 3) { i++; continue; }
    // de preferat în aceeași propoziție, apoi cu vecina mai scurtă
    const gata = p => /[.!?]$/.test(p[p.length - 1].w);
    let j = i && (i === parts.length - 1 || parts[i - 1].length <= parts[i + 1].length) ? i - 1 : i;
    if (i && i < parts.length - 1 && gata(parts[i - 1]) !== gata(parts[i])) j = gata(parts[i]) ? i - 1 : i;
    parts.splice(j, 2, parts[j].concat(parts[j + 1]));
    i = j;
  }
  return parts.map((p, i) => ({ text: p.map(w => w.w).join(' '), start: start(i), end: end(i), ws: p }));
}

export function planStil(words, sentences, T, opts = {}) {
  const S = (sentences || []).filter(s => NETEZ(s.text));
  if (!S.length || !(T > 0)) return [];
  const vsl = !!opts.vsl;
  let ev = idei(words, S, T).map(({ ws, ...x }) => ({ kind: 'card', ...x }));
  const ba = inainteAcum(S);
  if (ba) {
    const a = ev.findIndex(x => x.end > ba.a.s + 0.1), z = ev.findIndex(x => x.end >= ba.b.e - 0.1);
    if (a >= 0 && z >= a) ev.splice(a, z - a + 1, { kind: 'ba', start: ev[a].start, end: ev[z].end, text: ev.slice(a, z + 1).map(x => x.text).join(' '), a: NETEZ(ba.a.text), b: NETEZ(ba.b.text), tb: ba.b.s });
  }
  const aratate = new Set();
  ev.forEach(x => {
    if (x.kind !== 'card') return;
    const f = cifra(x.text);
    if (f && !aratate.has(f.value + ' ' + f.unit)) { aratate.add(f.value + ' ' + f.unit); Object.assign(x, { kind: 'num' }, f); }
    else if (/^(dar|insa|si aici|de fapt|totusi|iar)( |$)/.test(plat(x.text))) x.kind = 'turn';
  });
  if (!vsl) {
    if (ev[0].kind === 'card' || ev[0].kind === 'turn') ev[0].kind = 'hook';
    if (opts.title) ev[0].title = NETEZ(opts.title);
    const last = ev[ev.length - 1];
    if (ev.length > 1 && (last.kind === 'card' || last.kind === 'turn')) { last.kind = 'end'; last.cta = NETEZ(opts.cta); }
  }
  let n = 0;
  ev.forEach((x, i) => {
    x.n = ++n; x.of = ev.length; x.keys = cheie(x.text);
    if (vsl) {
      // capitole de câte 3 idei: fiecare are altă așezare (B, A, D) și începe cu cartonașul din E
      const cap = Math.floor(i / 3);
      x.layout = ['B', 'A', 'D'][(cap + (opts.part || 1) - 1) % 3];
      if (i % 3 === 0 && cap) x.cap = cap + 1;
    } else {
      x.layout = STILURI[opts.id] ? opts.id : 'A';
      // doar E arată filmarea pe tot ecranul, scurt și niciodată de două ori la rând
      x.full = x.layout === 'E' && (x.kind === 'card' || x.kind === 'hook') && x.end - x.start <= MAX_PLIN && !(ev[i - 1] && ev[i - 1].full);
    }
  });
  return ev;
}
// cea mai lungă porțiune neîntreruptă cu filmarea pe tot ecranul
export function plinMax(ev) {
  let m = 0, c = 0;
  ev.forEach(x => { c = x.full ? c + x.end - x.start : 0; m = Math.max(m, c); });
  return m;
}

// ---------- desen ----------
const PET = '#0F4C4A', PETD = '#0B3230', CORAL = '#FF6B4A', LIGHT = '#F1F7F5', MINT = '#CFE7DF', WHITE = '#FFFFFF', GRI = '#8FB3AE';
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
// textul se scrie mereu întreg: rânduri noi, apoi literă mai mică, până intră în casetă
function fit(c, text, maxW, maxH, size, weight = 800) {
  let f = size, L;
  for (;;) {
    c.font = F(weight, f); L = lines(c, text, maxW);
    if (f <= 6 || (L.length * f * 1.16 <= maxH && L.every(l => c.measureText(l).width <= maxW))) break;
    f *= 0.95;
  }
  return { f, L, h: L.length * f * 1.16, w: Math.max(0, ...L.map(l => c.measureText(l).width)) };
}
// accent: ultimul rând în altă culoare sau pe un bloc colorat
function say(c, text, x, y, w, h, size, col, { align = 'center', accent = null, block = null, valign = 'middle' } = {}) {
  const m = fit(c, text, w, h, size);
  c.textAlign = align; c.textBaseline = 'middle';
  const top = valign === 'top' ? y : y + (h - m.h) / 2;
  m.L.forEach((l, i) => {
    const last = m.L.length > 1 && i === m.L.length - 1, ly = top + m.f * 1.16 * (i + 0.5), lx = align === 'center' ? x + w / 2 : x;
    if (last && block) { const lw = c.measureText(l).width, p = m.f * 0.18; box(c, (align === 'center' ? lx - lw / 2 : lx) - p, ly - m.f * 0.58, lw + p * 2, m.f * 1.16, m.f * 0.14, block); }
    c.fillStyle = last && accent ? accent : col;
    c.fillText(l, lx, ly);
  });
  return m;
}
function bubble(c, text, x, y, maxW, maxH, size, bg, col, { align = 'left', tail = false } = {}) {
  const pad = size * 0.55, m = fit(c, text, maxW - pad * 2, maxH - pad * 1.4, size);
  const w = m.w + pad * 2, h = m.h + pad * 1.4, bx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  c.save(); c.shadowColor = 'rgba(0,0,0,.3)'; c.shadowBlur = size * 0.5; box(c, bx, y, w, h, size * 0.6, bg); c.restore();
  if (tail) { const tx = align === 'right' ? bx + w - size * 0.8 : bx + size * 0.8; c.fillStyle = bg; c.beginPath(); c.moveTo(tx - size * 0.35, y + h - 2); c.lineTo(tx + size * 0.35, y + h - 2); c.lineTo(tx + (align === 'right' ? size * 0.4 : -size * 0.4), y + h + size * 0.4); c.fill(); }
  say(c, text, bx + pad, y, m.w + 1, h, m.f, col, { align: 'left' });
  return h;
}
function grafic(c, x, y, w, h, n, p, col, hot) {
  const g = w / n * 0.25, bw = (w - g * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const k = ease(p * (n + 2) * 2.2 - i), bh = h * (0.18 + 0.82 * (i + 1) / n) * k;
    if (bh > 0) box(c, x + i * (bw + g), y + h - bh, bw, bh, bw * 0.15, i === n - 1 ? hot : col);
  }
}
function nota(c, x, y, u, col) {
  c.fillStyle = col; c.beginPath(); c.ellipse(x, y, u * 0.03, u * 0.021, -0.4, 0, 7); c.fill(); c.fillRect(x + u * 0.022, y - u * 0.085, u * 0.007, u * 0.085);
}
// cuvintele spuse în idee, ca trei casete legate (B, A) sau note pe portativ (D)
function casete(c, keys, x, y, w, h, u, p, P, note) {
  // atâtea casete câte încap cu litera lizibilă
  c.font = F(800, u * 0.048);
  const g = u * 0.025;
  while (keys.length > 1 && keys.some(k => c.measureText(k).width > (w - g * (keys.length - 1)) / keys.length - u * 0.035)) keys = keys.slice(0, -1);
  const n = keys.length; if (!n) return;
  const bw = (w - g * (n - 1)) / n;
  keys.forEach((k, i) => {
    const a = ease(p * 6 - i * 0.7); if (a <= 0) return;
    const bx = x + i * (bw + g), dy = (1 - a) * u * 0.04;
    if (note) { nota(c, bx + bw / 2, y + h * 0.5 + (i % 2) * h * 0.1 - dy, u, i === n - 1 ? CORAL : P.ink); say(c, k, bx, y + h * 0.66, bw, h * 0.34, u * 0.048, P.ink); }
    else { box(c, bx, y + dy, bw, h, u * 0.022, P.tile); say(c, k, bx + u * 0.015, y + dy, bw - u * 0.03, h, u * 0.056, P.tileInk); }
  });
}

// conținutul unei idei, în dreptunghiul R al așezării; P = culorile ei
function continut(c, s, R, u, p, t, P, st) {
  const { x, y, w, h } = R, A = st === 'A';
  const title = (text, rect = R, size = 0.1) => say(c, text, rect.x, rect.y, rect.w, rect.h, u * size, P.ink, { align: A ? 'left' : 'center', accent: A ? PETD : CORAL, block: A ? CORAL : null });
  if (s.kind === 'num') {
    const g = s.bars ? h * 0.22 : 0, vh = h * 0.34;
    say(c, s.value, x, y, w, vh, u * 0.2, P.num);
    say(c, s.unit, x, y + vh, w, h * 0.13, u * 0.062, CORAL);
    if (g) grafic(c, x, y + vh + h * 0.14, w, g, s.bars, p, P.bar, CORAL);
    say(c, s.text, x, y + vh + h * 0.15 + g, w, h - vh - h * 0.15 - g, u * 0.056, P.ink);
  } else if (s.kind === 'ba') {
    const doi = t >= s.tb, side = A;
    [['ÎNAINTE', s.a, P.vechi, P.vechiInk], ['ACUM', s.b, P.nou, P.nouInk]].forEach(([lab, tx, bg, ink], i) => {
      if (i && !doi) return;
      const bx = side ? x + i * w * 0.515 : x, by = side ? y : y + i * h * 0.52, bw = side ? w * 0.485 : w, bh = side ? h : h * 0.48;
      box(c, bx, by, bw, bh, u * 0.03, bg);
      say(c, lab, bx + u * 0.03, by + u * 0.01, bw - u * 0.06, u * 0.06, u * 0.046, i ? CORAL : ink, { align: 'left' });
      say(c, tx, bx + u * 0.03, by + u * 0.07, bw - u * 0.06, bh - u * 0.085, u * 0.062, ink, { align: 'left' });
    });
  } else if (s.kind === 'hook') title(s.title || s.text, R, 0.108);
  else if (s.kind === 'turn') title(s.text);
  else if (s.kind === 'end') {
    const extra = (s.keys.length > 1 ? h * 0.24 : 0) + (s.cta ? h * 0.22 : 0);
    title(s.text, { x, y, w, h: h - extra }, 0.09);
    if (s.keys.length > 1) casete(c, s.keys, x, y + h - extra + h * 0.02, w, h * 0.2, u, p, P, false);
    if (s.cta) bubble(c, s.cta, x + w / 2, y + h - h * 0.2, w, h * 0.2, u * 0.052, CORAL, WHITE, { align: 'center' });
  } else {
    // trei feluri de cartonaș, pe rând, ca fiecare idee să arate altfel
    const v = s.keys.length > 1 ? s.n % 3 : (s.n % 2 ? 1 : 0);
    if (v === 0) {
      say(c, String(s.n).padStart(2, '0'), x, y, w * 0.2, h, u * 0.13, P.num, { align: 'left' });
      c.fillStyle = CORAL; c.fillRect(x + w * 0.22, y + h * 0.15, u * 0.011, h * 0.7 * ease(p * 3));
      say(c, s.text, x + w * 0.27, y, w * 0.73, h, u * 0.086, P.ink, { align: 'left' });
    } else if (v === 1) title(s.text);
    else {
      say(c, s.text, x, y, w, h * 0.62, u * 0.08, P.ink);
      casete(c, s.keys, x, y + h * 0.68, w, h * 0.32, u, p, P, st === 'D');
    }
  }
}

const CULORI = {
  inchis: { ink: WHITE, num: WHITE, bar: MINT, tile: PET, tileInk: WHITE, vechi: PET, vechiInk: WHITE, nou: WHITE, nouInk: PETD },
  deschis: { ink: PETD, num: PET, bar: PET, tile: PET, tileInk: WHITE, vechi: WHITE, vechiInk: PET, nou: PET, nouInk: WHITE },
  scena: { ink: WHITE, num: WHITE, bar: MINT, tile: WHITE, tileInk: PETD, vechi: PETD, vechiInk: WHITE, nou: WHITE, nouInk: PETD },
};
// filmarea într-un cadru; dy o coboară, ca panoul de sus să nu ajungă pe față
function person(c, draw, path, dy = 0, zoom = 1, W = 0, H = 0) {
  c.save(); path(); c.clip();
  if (zoom !== 1) { c.translate(W / 2, H * 0.37); c.scale(zoom, zoom); c.translate(-W / 2, -H * 0.37); }
  c.translate(0, dy); draw();
  c.restore();
}
const rect = (c, x, y, w, h) => () => { c.beginPath(); c.rect(x, y, w, h); };
// cartonașul de capitol din E: pagină petrol, număr mare, ideea, linia coral
function capitol(c, W, H, u, nr, text, p) {
  c.fillStyle = PET; c.fillRect(0, 0, W, H);
  say(c, String(nr), W * 0.09, H * 0.2, W * 0.5, H * 0.15, u * 0.26, MINT, { align: 'left' });
  const m = say(c, text, W * 0.09, H * 0.37, W * 0.82, H * 0.27, u * 0.11, WHITE, { align: 'left' });
  c.fillStyle = CORAL; c.fillRect(0, H * 0.505 + m.h / 2 + u * 0.03, W * 0.72 * ease(p * 3), u * 0.018);
}
const ETICHETA = { hook: 'deschidere', num: 'cifra', ba: 'înainte / acum', turn: 'mai departe', end: 'final', card: 'ideea' };

// fiecare așezare desenează un cadru complet și spune unde stă subtitrarea
const DESEN = {
  A(c, W, H, u, t, s, p, draw) {
    c.fillStyle = LIGHT; c.fillRect(0, 0, W, H);
    person(c, draw, () => rr(c, W * 0.045, H * 0.335, W * 0.91, H * 0.655, u * 0.05), H * 0.095);
    const x = W * 0.07, w = W * 0.86;
    c.fillStyle = PET; c.font = F(800, u * 0.042); c.textBaseline = 'middle';
    c.textAlign = 'left'; c.fillText('DIRIJOR', x, H * 0.036);
    c.textAlign = 'right'; c.fillText(ETICHETA[s.kind] + (s.kind === 'card' ? ' ' + String(s.n).padStart(2, '0') : ''), x + w, H * 0.036);
    c.fillRect(x, H * 0.058, w, Math.max(2, u * 0.004));
    continut(c, s, { x, y: H * 0.075 + (1 - ease(p * 4)) * u * 0.04, w, h: H * 0.24 }, u, p, t, CULORI.deschis, 'A');
    return 0.77;
  },
  B(c, W, H, u, t, s, p, draw) {
    const top = H * (s.kind === 'turn' ? 0.25 : s.kind === 'ba' ? 0.46 : 0.395);
    c.fillStyle = PETD; c.fillRect(0, 0, W, H);
    person(c, draw, rect(c, 0, top, W, H - top), Math.max(0, top - H * 0.24));
    continut(c, s, { x: W * 0.07, y: H * 0.03 + (1 - ease(p * 4)) * u * 0.04, w: W * 0.86, h: top - H * 0.055 }, u, p, t, CULORI.inchis, 'B');
    c.fillStyle = CORAL; c.fillRect(0, top - u * 0.006, W * ease(p * 5), u * 0.012);
    // la tranziție, săgeata din planșă: linia urcă și tu ocupi mai mult ecran
    if (s.kind === 'turn') { const ax = W * 0.92, ay = top + u * (0.02 + 0.04 * ease(p * 3)); c.fillRect(ax - u * 0.004, ay, u * 0.008, u * 0.08); c.beginPath(); c.moveTo(ax - u * 0.022, ay + u * 0.075); c.lineTo(ax + u * 0.022, ay + u * 0.075); c.lineTo(ax, ay + u * 0.115); c.fill(); }
    return s.kind === 'ba' ? 0.82 : 0.77;
  },
  C(c, W, H, u, t, s, p, draw) {
    c.fillStyle = PETD; c.fillRect(0, 0, W, H);
    person(c, draw, () => rr(c, W * 0.05, H * 0.37, W * 0.9, H * 0.62, u * 0.06), H * 0.13);
    const x = W * 0.06, w = W * 0.88, y = H * 0.035, k = ease(p * 4);
    c.save(); c.translate(0, (1 - k) * u * 0.05);
    if (s.kind === 'num' || s.kind === 'ba') { box(c, x, y, w, H * 0.31, u * 0.04, WHITE); continut(c, s, { x: x + u * 0.03, y: y + u * 0.02, w: w - u * 0.06, h: H * 0.31 - u * 0.04 }, u, p, t, CULORI.deschis, 'C'); }
    else {
      const text = s.title || s.text, ws = text.split(' '), m = Math.ceil(ws.length / 2), right = s.n % 2 === 0;
      const parts = ws.length > 6 ? [ws.slice(0, m).join(' '), ws.slice(m).join(' ')] : [text];
      let yy = y;
      parts.forEach((tx, i) => { yy += bubble(c, tx, right ? W - x : x, yy, w * 0.92, H * (parts.length > 1 ? 0.13 : 0.24), u * 0.076, right ? CORAL : WHITE, right ? WHITE : PETD, { align: right ? 'right' : 'left', tail: true }) + u * 0.045; });
      if (s.cta) bubble(c, s.cta, W / 2, H * 0.86, w, H * 0.09, u * 0.056, CORAL, WHITE, { align: 'center' });
    }
    c.restore();
    return 0.79;
  },
  D(c, W, H, u, t, s, p, draw) {
    c.fillStyle = PET; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(207,231,223,.18)'; c.lineWidth = Math.max(1, u * 0.003);
    for (let i = 0; i < 5; i++) { c.beginPath(); for (let i2 = 0; i2 <= 24; i2++) { const x = W * i2 / 24; c.lineTo(x, H * 0.07 + i * H * 0.03 + Math.sin(x / W * 7 + t * 0.6) * u * 0.008); } c.stroke(); }
    const ax = W * 0.07, aw = W * 0.86, ay = H * 0.305, r = aw / 2;
    const arch = () => { c.beginPath(); c.moveTo(ax, H); c.lineTo(ax, ay + r); c.arc(ax + r, ay + r, r, Math.PI, 0); c.lineTo(ax + aw, H); c.closePath(); };
    person(c, draw, arch, H * 0.095);
    c.strokeStyle = CORAL; c.lineWidth = u * 0.012; arch(); c.stroke();
    continut(c, s, { x: W * 0.07, y: H * 0.025 + (1 - ease(p * 4)) * u * 0.04, w: W * 0.86, h: H * 0.26 }, u, p, t, CULORI.scena, 'D');
    if (s.kind === 'turn') { const k = ease(p * 1.6); c.strokeStyle = CORAL; c.lineWidth = u * 0.022; c.lineCap = 'round'; c.beginPath(); c.moveTo(W * 0.05, H * 0.92); c.quadraticCurveTo(W * 0.5, H * (0.92 - 0.08 * k), W * (0.05 + 0.85 * k), H * 0.88); c.stroke(); }
    if (s.n === 1) { const k = ease(p * 5); c.fillStyle = PETD; c.fillRect(0, 0, W * 0.12 * (1 - k) + W * 0.04, H); c.fillRect(W * 0.96 - W * 0.12 * (1 - k), 0, W, H); }
    return 0.78;
  },
  E(c, W, H, u, t, s, p, draw) {
    if (s.kind === 'turn') { capitol(c, W, H, u, s.n, s.text, p); return 0.8; }
    const bara = () => { const n = Math.min(s.of, 8), at = Math.ceil(s.n / s.of * n), g = u * 0.015, bw = (W * 0.88 - g * (n - 1)) / n; for (let i = 0; i < n; i++) box(c, W * 0.06 + i * (bw + g), H * 0.018, bw, u * 0.012, u * 0.006, i < at ? MINT : 'rgba(255,255,255,.25)'); c.fillStyle = WHITE; c.font = F(700, u * 0.038); c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(`${s.n} / ${s.of}`, W * 0.06, H * 0.043); };
    const R = { x: W * 0.07, w: W * 0.86 };
    if (!s.full) {
      const top = H * 0.39;
      c.fillStyle = PET; c.fillRect(0, 0, W, H);
      person(c, draw, rect(c, 0, top, W, H - top), top - H * 0.24);
      continut(c, s, { ...R, y: H * 0.065, h: top - H * 0.085 }, u, p, t, { ...CULORI.inchis, tile: PETD }, 'E');
      c.fillStyle = CORAL; c.fillRect(0, top - u * 0.006, W * 0.72 * ease(p * 3), u * 0.014);
      bara(); return 0.77;
    }
    person(c, draw, rect(c, 0, 0, W, H), 0, 1.03 + 0.03 * p, W, H);
    const g = c.createLinearGradient(0, 0, 0, H * 0.28); g.addColorStop(0, 'rgba(6,20,20,.9)'); g.addColorStop(1, 'rgba(6,20,20,0)');
    c.fillStyle = g; c.fillRect(0, 0, W, H * 0.28);
    continut(c, s, { ...R, y: H * 0.062, h: H * 0.18 }, u, p, t, CULORI.inchis, 'E');
    bara(); return 0.72;
  },
};

const cache = new WeakMap();
function events(d) {
  let m = cache.get(d.words);
  const k = JSON.stringify([d.stil, d.T, (d.sentences || []).map(s => s.text)]);
  if (!m || m.k !== k) { m = { k, ev: planStil(d.words, d.sentences, d.T, d.stil) }; cache.set(d.words, m); }
  return m.ev;
}

// d: { stil: {id, vsl, part, title, cta}, words, sentences, T, draw() = filmarea pe tot canvasul }
export function drawStil(c, W, H, t, d) {
  const u = Math.min(W, H * 0.5625);
  const ev = d.words ? events(d) : [];
  const s = ev.find(x => t >= x.start && t < x.end) || ev[ev.length - 1];
  // fără vorbire ascultată nu există idei: rămâne filmarea
  if (!s) { d.draw(); return { capY: 0.75 }; }
  const p = clamp((t - s.start) / (s.end - s.start), 0, 1);
  c.save();
  let capY = 0.8;
  if (s.cap && t - s.start < 2) capitol(c, W, H, u, s.cap, s.text, (t - s.start) / 2);
  else capY = DESEN[s.layout](c, W, H, u, t, s, p, d.draw);
  c.restore();
  return { capY };
}
