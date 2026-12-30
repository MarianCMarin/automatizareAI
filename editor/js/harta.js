// ---------- HARTA: povestea desenată pe o singură tablă (planșa aprobată de Marian, 30.12.2026) ----------
// Sus, pe petrol, se construiește harta: TU, CLIENTUL, CELĂLALT, ofertele cu serviciile lor, cutiile AI,
// plățile, ceasul și linkul. Fiecare piesă apare când o rostești, în coral cât e nouă, și rămâne pe tablă.
// Jos ești tu, cu peretele real. La comparația ofertelor harta ia tot ecranul.
// Când nimic nou nu apare 4,5 s, harta se retrage și rămâi tu pe tot ecranul, până la piesa următoare.
import { drawFilm } from './formats.js';

const PET = '#0B2A29', PET2 = '#123836', LINE = '#2E5A56', CORAL = '#FF6B4A', CREAM = '#F6F1EB', MUTE = '#8FB3AE', GOLD = '#F2C14E';
const FONT = (w, s) => `${w} ${s}px Inter, system-ui, sans-serif`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const eOut = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
const eIO = x => { x = clamp(x, 0, 1); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; };
const low = w => String(w || '').toLowerCase().normalize('NFC').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}-]+$/gu, '');
const bare = w => low(w).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// serviciile pe care le recunoaște harta (începutul cuvântului → eticheta)
const SERV = [['edit', 'editare'], ['clip', 'editare'], ['montaj', 'editare'], ['idei', 'idei'], ['ide', 'idei'], ['research', 'research'], ['script', 'scripturi'], ['strateg', 'strategie'], ['postar', 'postări'], ['reclam', 'reclame'], ['ads', 'reclame'], ['site', 'site'], ['email', 'email'], ['newsletter', 'newsletter'], ['copy', 'copywriting'], ['foto', 'foto'], ['design', 'design'], ['thumbnail', 'thumbnail'], ['subtitr', 'subtitrări'], ['programar', 'programări']];
const YOU = /^(tu|ai|iti|tau|ta|tai|tale|poti|vrei|faci|stii|tine|te|esti)$/;
const isAI = w => /^(AI|A\.I\.?)$/.test(String(w).replace(/[^\p{L}.]/gu, '')) || /^(agent|agenti|agentul|automatiz)/.test(bare(w));

const cache = new WeakMap();
export function buildMap(words) {
  if (cache.has(words)) return cache.get(words);
  const ev = []; const has = new Set();
  const add = (t, k, o = {}) => { const id = k + (o.owner ? ':' + o.owner : '') + (o.label ? ':' + o.label : ''); if (has.has(id)) return; has.add(id); ev.push({ t, k, ...o }); };
  // propozițiile, ca să știm cui îi aparține ce (TU sau CELĂLALT)
  const sents = [[]]; (words || []).forEach(w => { sents[sents.length - 1].push(w); if (/[.!?]$/.test(w.w)) sents.push([]); });
  let other = false, lastOwner = 'tu', youAI = false, tuSub = '';
  const firstS = sents.find(s => s.length);
  for (const s of sents) {
    if (!s.length || s === firstS) continue; // prima frază e titlul, scris sus

    // „ai” mic e persoana a II-a („ai putea”); „AI” mare e inteligența artificială
    const you = s.some(w => w.w.replace(/[^\p{L}]/gu, '') !== 'AI' && YOU.test(bare(w.w)));
    let owner = you ? 'tu' : lastOwner;
    s.forEach((w, i) => {
      const b = bare(w.w), t = w.t, nx = s[i + 1] ? bare(s[i + 1].w) : '', nx2 = s[i + 2] ? bare(s[i + 2].w) : '';
      if (b === 'editor' && nx) tuSub = 'editor ' + nx;
      if ((YOU.test(b) && w.w.replace(/[^\p{L}]/gu, '') !== 'AI') || b === 'editor') add(t, 'tu');
      if (/^clien/.test(b)) { add(t, 'tu'); add(t, 'client'); }
      // „mai primește o ofertă”, „omul respectiv”, „concurentul”: intră celălalt
      if (/^(concurent|celalalt|altcineva|respectiv)/.test(b) || (/^ofert/.test(b) && has.has('client') && !other && /primest|primeste|vine|primesc/.test(s.map(x => bare(x.w)).join(' ')))) {
        if (!other) { other = true; add(t, 'other'); add(t, 'card', { owner: 'tu' }); add(t + 0.15, 'card', { owner: 'other' }); add(t + 0.15, 'tag', { owner: 'tu', label: 'editare', quiet: true }); add(t + 0.15, 'tag', { owner: 'other', label: 'editare', quiet: true }); }
        owner = 'other'; lastOwner = 'other';
      }
      if (/^(omul|el|lui)$/.test(b) && other && !you) { owner = 'other'; lastOwner = 'other'; }
      const sv = SERV.find(([p]) => b.startsWith(p));
      if (sv && has.has('card:' + owner)) add(t, 'tag', { owner, label: sv[1] });
      if (isAI(w.w)) {
        const o = you ? 'tu' : (other ? 'other' : 'tu');
        if (o === 'tu') youAI = true;
        add(t, 'ai', { owner: o });
      }
      if (/^compar/.test(b) && has.has('card:other')) add(t, 'compare', { until: s[s.length - 1].t + 1.2 });
      // „pentru 3 servicii”: oferta ta crește la 3
      const n = parseInt(b, 10) || { doua: 2, trei: 3, patru: 4, cinci: 5 }[b];
      if (n && n > 1 && n < 9 && (/^servic/.test(nx) || /^servic/.test(nx2))) add(t, 'count', { owner: you || !other ? 'tu' : owner, n });
      if (/^(plat|bani|lei|euro|incas|castig)/.test(b) && has.has('client')) add(t, 'money', { owner: you ? 'tu' : owner });
      if (/^(program|timp|ore$|ora$)/.test(b)) add(t, 'clock', { keep: s.some(x => /^fara$/.test(bare(x.w))) });
      if (/^(diagnostic|link|profil)/.test(b)) add(t, 'cta', { label: s.some(x => /^diagnostic/.test(bare(x.w))) ? 'Diagnostic gratuit → link în profil' : 'Link în profil' });
    });
  }
  ev.sort((a, b) => a.t - b.t);
  // camera hărții: se mută pe piesa nouă sau pe cea despre care vorbești; niciodată mai mult de 3 s pe loc
  const cam = [{ t: 0, p: 'all' }];
  const keyOf = e => e.k === 'tag' || e.k === 'card' || e.k === 'count' ? 'card' + e.owner : e.k === 'ai' ? 'ai' + e.owner : e.k;
  ev.forEach(e => { if (!e.quiet && e.k !== 'compare') cam.push({ t: e.t, p: keyOf(e) }); });
  const seen = k => t => ev.some(e => keyOf(e) === k && e.t <= t);
  (words || []).forEach(w => {
    if (firstS && w.t <= firstS[firstS.length - 1].t) return;
    const b = bare(w.w);
    if (/^clien/.test(b) && seen('client')(w.t - 0.01)) cam.push({ t: w.t, p: 'client' });
    if (/^(celalalt|omul|respectiv|concurent)/.test(b) && seen('other')(w.t)) cam.push({ t: w.t, p: 'other' });
    if (/\?$/.test(w.w)) cam.push({ t: w.t, p: 'all' });
  });
  cam.sort((a, b) => a.t - b.t);
  const cm = [];
  cam.forEach(c => { const l = cm[cm.length - 1]; if (l && (c.t - l.t < 0.9 || c.p === l.p)) return; cm.push(c); });
  const endT = words && words.length ? words[words.length - 1].t + 1.5 : 0;
  for (let i = 0; i < cm.length; i++) {
    const nt = i + 1 < cm.length ? cm[i + 1].t : endT;
    if (nt - cm[i].t > 3.2 && cm[i].t > 0) { const lastF = [...cm.slice(0, i + 1)].reverse().find(c => c.p !== 'all'); cm.splice(i + 1, 0, { t: cm[i].t + 3, p: cm[i].p === 'all' ? (lastF ? lastF.p : 'all') : 'all' }); }
  }
  // momentele în care harta e pe ecran: de la o piesă nouă, cel puțin 3,5 s; se retrage după 4,5 s fără nimic nou
  const on = [];
  ev.forEach(e => { const l = on[on.length - 1]; if (l && e.t - l[1] < 4.5) l[1] = Math.max(l[1], e.t + 3.5); else on.push([e.t - 0.25, e.t + 3.5]); });
  const r = { ev, on, cam: cm, tuSub, hookEnd: ev.length ? Math.max(2.2, ev[0].t - 0.1) : 3, ok: ev.filter(e => !e.quiet).length >= 4 && has.has('client') };
  r.youAI = youAI;
  cache.set(words, r);
  return r;
}

function stateAt(m, t) {
  const S = { tu: 0, client: 0, other: 0, cards: {}, ai: {}, money: null, clock: null, cta: null, compare: null, newest: {} };
  for (const e of m.ev) {
    if (e.t > t) break;
    const age = t - e.t;
    if (e.k === 'tu' || e.k === 'client' || e.k === 'other') { S[e.k] = e.t; S.newest[e.k] = age; }
    if (e.k === 'card') S.cards[e.owner] = S.cards[e.owner] || { t: e.t, tags: [] };
    if (e.k === 'tag') { const c = S.cards[e.owner]; if (c && !c.tags.some(x => x.label === e.label)) c.tags.push({ label: e.label, t: e.t, quiet: e.quiet }); }
    if (e.k === 'count') { const c = S.cards[e.owner]; if (c) { const pool = ((S.cards.other && S.cards.other.tags) || []).map(x => x.label).concat(['idei', 'scripturi', 'strategie', 'reclame']); for (const l of pool) { if (c.tags.length >= e.n) break; if (!c.tags.some(x => x.label === l)) c.tags.push({ label: l, t: e.t }); } c.count = e.n; } }
    if (e.k === 'ai') S.ai[e.owner] = e.t;
    if (e.k === 'money') S.money = { t: e.t, owner: e.owner, n: (S.cards[e.owner] && S.cards[e.owner].count) || 1 };
    if (e.k === 'clock') S.clock = { t: e.t, keep: e.keep };
    if (e.k === 'cta') S.cta = { t: e.t, label: e.label };
    if (e.k === 'compare') S.compare = { t: e.t, until: e.until };
  }
  return S;
}

function rr(x, X, Y, W, H, R) { x.beginPath(); x.moveTo(X + R, Y); x.arcTo(X + W, Y, X + W, Y + H, R); x.arcTo(X + W, Y + H, X, Y + H, R); x.arcTo(X, Y + H, X, Y, R); x.arcTo(X, Y, X + W, Y, R); x.closePath(); }
const hot = (t, t0) => t0 != null && t - t0 < 1.6;
const pop = (t, t0) => 0.6 + 0.4 * eOut((t - t0) / 0.3);

const POS = { all: [270, 250, 1], tu: [150, 200, 1.18], client: [270, 200, 1.18], other: [400, 220, 1.18], cardtu: [170, 280, 1.18], cardother: [390, 300, 1.15], aiother: [330, 320, 1.15], aitu: [220, 290, 1.18], money: [200, 250, 1.15], clock: [400, 200, 1.18], cta: [300, 380, 1.15] };
function camAt(m, t) {
  let i = 0; while (i + 1 < m.cam.length && m.cam[i + 1].t <= t) i++;
  const c1 = m.cam[i], c0 = m.cam[Math.max(0, i - 1)], f = eIO((t - c1.t) / 0.7);
  const A = POS[c0.p] || POS.all, B = POS[c1.p] || POS.all;
  const z = A[2] + (B[2] - A[2]) * f; let cx = A[0] + (B[0] - A[0]) * f, cy = A[1] + (B[1] - A[1]) * f;
  cx = clamp(cx, 270 / z, 540 - 270 / z); cy = clamp(cy, 250 / z, 500 - 250 / z);
  return { cx, cy, z };
}
function hookTitle(x, text, t, a) {
  const ws = String(text || '').split(/\s+/).filter(Boolean); if (!ws.length) return;
  const last = ws.pop().replace(/[.,!?]$/, '');
  x.save(); x.globalAlpha = a; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = 46; const lines = () => { x.font = FONT(900, fs); const L = []; let cur = ''; for (const w of ws) { const tt = cur ? cur + ' ' + w : w; if (x.measureText(tt).width > 470 && cur) { L.push(cur); cur = w; } else cur = tt; } if (cur) L.push(cur); return L; };
  let L = lines(); while (L.length > 3 && fs > 20) { fs -= 3; L = lines(); }
  const lh = fs * 1.15, bh = fs * 1.35, total = L.length * lh + bh + 14, y0 = 250 - total / 2 + lh / 2;
  L.forEach((l, i) => { const q = eOut((t - 0.08 * i) / 0.35); x.globalAlpha = a * q; x.fillStyle = '#fff'; x.fillText(l, 270, y0 + i * lh + (1 - q) * 14); });
  const q = eOut((t - 0.35) / 0.35); x.globalAlpha = a * q; x.font = FONT(900, fs * 1.1);
  const bw = x.measureText(last).width + 40, by = y0 + L.length * lh + 14;
  x.fillStyle = CORAL; rr(x, 270 - bw / 2, by - bh / 2, bw, bh, 12); x.fill();
  x.fillStyle = '#fff'; x.fillText(last, 270, by + 2);
  x.restore();
}

export function drawMap(ctx, W, H, t, presetId, d) {
  const m = buildMap(d.words || []);
  if (!m.ok) return drawFilm(ctx, W, H, t, presetId, d);
  const x = ctx, S = stateAt(m, t);
  const cmp = S.compare && t < S.compare.until ? clamp(Math.min((t - S.compare.t) / 0.45, (S.compare.until - t) / 0.45), 0, 1) : 0;
  // harta e sus tot videoul: la început, banda cu titlul; apoi tabla care se construiește
  const k = 1, MH = H * (0.42 + 0.58 * eIO(cmp));
  if (cmp < 0.999) {
    const z = 1.04 + 0.03 * ((t % 7) / 7), ay = H * 0.68;
    x.save(); x.translate(W / 2, ay + k * H * 0.17); x.scale(z, z); x.translate(-W / 2, -ay); d.drawFull(); x.restore();
  }
  const s = cmp > 0.5 ? Math.min(W / 540, H / 960) : Math.min(W / 540, MH / 500), ox = (W - 540 * s) / 2;
  x.save(); x.beginPath(); x.rect(0, 0, W, MH); x.clip();
  x.fillStyle = PET; x.fillRect(0, 0, W, MH);
  const g = x.createRadialGradient(W * 0.3, MH * 0.2, 0, W * 0.5, MH * 0.4, W); g.addColorStop(0, 'rgba(255,170,110,.14)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, W, MH);
  x.save(); x.translate(ox, 0); x.scale(s, s);
  BOB = t;
  const hk = clamp((t - m.hookEnd) / 0.4, 0, 1);
  if (cmp > 0.5) drawCompare(x, S, t, MH / s);
  else {
    // camera hărții: plutește încet și se mută pe piesa despre care vorbești
    const c = camAt(m, t), zb = c.z * (1 + 0.012 * Math.sin(t * 0.5));
    x.save(); x.translate(270, 250); x.scale(zb, zb); x.translate(-c.cx + 3 * Math.sin(t * 0.6), -c.cy + 2 * Math.sin(t * 0.8));
    x.fillStyle = 'rgba(255,255,255,.05)'; for (let i = -300; i < 840; i += 30) for (let j = -300; j < 800; j += 30) x.fillRect(i, j, 2, 2);
    if (hk > 0) { x.globalAlpha = hk; drawBoard(x, S, t, m); x.globalAlpha = 1; }
    x.restore();
    if (hk < 1 && d.title) hookTitle(x, d.title, t, 1 - hk);
  }
  x.restore();
  if (cmp < 0.5) { x.fillStyle = CORAL; x.fillRect(0, MH - 3 * s, W, 6 * s); }
  x.restore();
  // subtitrarea nu stă pe față: jos, pe piept; nu apare cât timp titlul e sus
  const capY = cmp > 0.5 ? 0.9 : 0.87;
  return { capY, title: false, nocap: t < m.hookEnd };
}

function glow(x, on) { x.shadowColor = on ? 'rgba(255,107,74,.75)' : 'transparent'; x.shadowBlur = on ? 22 : 0; }
function person(x, cx, cy, s, col) { x.fillStyle = col; x.beginPath(); x.arc(cx, cy - s * 0.35, s * 0.28, 0, 7); x.fill(); x.beginPath(); x.arc(cx, cy + s * 0.42, s * 0.5, Math.PI, 0); x.fill(); }
let BOB = 0;
function node(x, cx, cy, label, sub, hi, col, sc = 1) {
  x.save(); x.translate(cx, cy + 4 * Math.sin(BOB * 1.4 + cx * 0.02)); x.scale(sc, sc);
  const W = 150, H = 132;
  glow(x, hi); x.fillStyle = PET2; rr(x, -W / 2, -H / 2, W, H, 18); x.fill(); glow(x, false);
  x.lineWidth = 3; x.strokeStyle = hi ? CORAL : LINE; rr(x, -W / 2, -H / 2, W, H, 18); x.stroke();
  person(x, 0, -18, 46, col || CREAM);
  x.textAlign = 'center'; x.fillStyle = CREAM; x.font = FONT(900, 21); x.fillText(label, 0, 40);
  if (sub) { x.fillStyle = MUTE; x.font = FONT(500, 15); x.fillText(sub, 0, 59); }
  x.restore();
}
function tag(x, tx, ty, t, hi, w) { x.font = FONT(700, 17); glow(x, hi); x.fillStyle = hi ? CORAL : '#1E4744'; rr(x, tx - w / 2, ty - 16, w, 32, 16); x.fill(); glow(x, false); x.fillStyle = hi ? '#fff' : CREAM; x.textAlign = 'center'; x.fillText(t, tx, ty + 6); }
function card(x, cx, top, title, c, t, hiCard) {
  const W = 176, tags = c.tags.filter(g => g.t <= t), H = 58 + tags.length * 40;
  x.save(); x.globalAlpha = eOut((t - c.t) / 0.3); x.translate(0, 3 * Math.sin(BOB * 1.1 + cx * 0.03) + 30 * (1 - eOut((t - c.t) / 0.4)));
  glow(x, hiCard); x.fillStyle = CREAM; rr(x, cx - W / 2, top, W, H, 14); x.fill(); glow(x, false);
  x.fillStyle = PET; x.font = FONT(900, 16); x.textAlign = 'center'; x.fillText(title, cx, top + 30);
  tags.forEach((g, i) => { x.save(); const p = pop(t, g.t); x.translate(cx, top + 62 + i * 40); x.scale(p, p); tag(x, 0, 0, g.label, !g.quiet && hot(t, g.t), 150); x.restore(); });
  x.restore();
  return H;
}
function arrow(x, x1, y1, x2, y2, col, w = 4) { x.strokeStyle = col; x.fillStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke(); const a = Math.atan2(y2 - y1, x2 - x1), L = 14; x.beginPath(); x.moveTo(x2, y2); x.lineTo(x2 - L * Math.cos(a - 0.45), y2 - L * Math.sin(a - 0.45)); x.lineTo(x2 - L * Math.cos(a + 0.45), y2 - L * Math.sin(a + 0.45)); x.fill(); }
function aiBox(x, cx, cy, hi, label, t, t0) {
  x.save(); const p = pop(t, t0); x.translate(cx, cy); x.scale(p, p);
  glow(x, hi); x.fillStyle = PET; rr(x, -62, -34, 124, 68, 14); x.fill(); glow(x, false);
  x.lineWidth = 3; x.strokeStyle = CORAL; rr(x, -62, -34, 124, 68, 14); x.stroke();
  x.fillStyle = CORAL; x.font = FONT(900, 38); x.textAlign = 'center'; x.fillText('AI', 0, 13);
  if (label) { x.fillStyle = MUTE; x.font = FONT(500, 14); x.fillText(label, 0, 54); }
  x.restore();
}
const TUx = 95, CLx = 270, CEx = 445, NY = 120;
function road(x, x1, y1, x2, y2, t0, t) {
  const p = eOut((t - t0) / 0.7); if (p <= 0) return;
  const X = x1 + (x2 - x1) * p, Y = y1 + (y2 - y1) * p;
  x.save(); x.strokeStyle = 'rgba(143,179,174,.55)'; x.lineWidth = 6; x.lineCap = 'round'; x.setLineDash([2, 12]);
  x.beginPath(); x.moveTo(x1, y1); x.lineTo(X, Y); x.stroke(); x.setLineDash([]);
  if (p >= 1) { const q = (t * 0.45) % 1; x.fillStyle = CORAL; x.beginPath(); x.arc(x1 + (x2 - x1) * q, y1 + (y2 - y1) * q, 6, 0, 7); x.fill(); }
  x.restore();
}
function drawBoard(x, S, t, m) {
  const otherGone = S.ai.tu != null || S.cta;
  if (S.tu != null && S.client != null) road(x, TUx + 75, NY, CLx - 75, NY, Math.max(S.tu, S.client), t);
  if (S.client != null && S.other != null && !otherGone) road(x, CEx - 75, NY, CLx + 75, NY, Math.max(S.client, S.other), t);
  if (S.tu != null) node(x, TUx, NY, 'TU', S.ai.tu != null ? 'cu AI' : ((m && m.tuSub) || ''), hot(t, S.tu) && S.newest.tu < 1.6 && !S.client, null, pop(t, S.tu));
  if (S.client != null) node(x, CLx, NY, 'CLIENTUL', '', hot(t, S.client), null, pop(t, S.client));
  if (S.other != null && !otherGone) {
    node(x, CEx, NY, 'CELĂLALT', S.ai.other != null ? 'are AI' : 'altă ofertă', hot(t, S.other), '#9DB5B1', pop(t, S.other));
    if (hot(t, S.other)) { x.save(); x.setLineDash([10, 8]); arrow(x, CEx - 78, NY, CLx + 80, NY, CORAL); x.restore(); x.setLineDash([]); }
  }
  if (S.cards.tu) card(x, TUx, 210, 'OFERTA TA', S.cards.tu, t, S.cards.tu.count && hot(t, S.cards.tu.tags[S.cards.tu.tags.length - 1].t));
  if (S.cards.other && !otherGone) card(x, CEx, 210, 'OFERTA LUI', S.cards.other, t, hot(t, S.cards.other.t));
  if (S.ai.other != null && !otherGone) {
    aiBox(x, CLx + 10, 380, hot(t, S.ai.other), 'lucrează pentru el', t, S.ai.other);
    const n = S.cards.other ? S.cards.other.tags.length : 0;
    x.strokeStyle = CORAL; x.lineWidth = 2; x.setLineDash([5, 6]); for (let i = 0; i < n; i++) { x.beginPath(); x.moveTo(CLx + 72, 380); x.lineTo(CEx - 88, 272 + i * 40); x.stroke(); } x.setLineDash([]);
  }
  if (S.ai.tu != null) {
    aiBox(x, CLx + 10, 300, hot(t, S.ai.tu), 'departamentul tău', t, S.ai.tu);
    x.strokeStyle = CORAL; x.lineWidth = 2; x.setLineDash([5, 6]); x.beginPath(); x.moveTo(CLx - 52, 300); x.lineTo(TUx + 90, 300); x.stroke(); x.setLineDash([]);
  }
  if (S.money && S.client != null && S.cards[S.money.owner] && t - S.money.t < 6) {
    const n = Math.max(1, S.money.n), q = eOut((t - S.money.t) / 0.6);
    for (let i = 0; i < n; i++) { const y2 = 250 + i * 48; arrow(x, CLx - 10, NY + 70 + i * 6, CLx - 10 + (TUx + 98 - CLx + 10) * q, NY + 70 + i * 6 + (y2 - NY - 70 - i * 6) * q, GOLD, 3); }
    if (n > 1) { x.fillStyle = GOLD; x.font = FONT(900, 50); x.textAlign = 'center'; x.fillText('×' + n, CLx + 40, 330); }
  }
  if (S.clock) {
    const cx = otherGone ? CEx : CLx + 150, cy = otherGone ? NY : 470;
    glow(x, hot(t, S.clock.t)); x.strokeStyle = CREAM; x.lineWidth = 4; x.beginPath(); x.arc(cx, cy - 10, 26, 0, 7); x.stroke(); glow(x, false);
    x.beginPath(); x.moveTo(cx, cy - 10); x.lineTo(cx, cy - 26); x.moveTo(cx, cy - 10); x.lineTo(cx + 12, cy - 10); x.stroke();
    x.textAlign = 'center'; x.font = FONT(700, 16); x.fillStyle = CREAM; x.fillText('programul tău', cx, cy + 42);
    if (S.clock.keep) { x.fillStyle = CORAL; x.fillText('rămâne la fel', cx, cy + 62); }
  }
  if (S.cta) {
    const p = pop(t, S.cta.t) * (1 + 0.035 * Math.sin(t * 6)); x.save(); x.translate(CLx + 65, 432); x.scale(p, p);
    glow(x, true); x.fillStyle = CORAL; rr(x, -165, -32, 330, 64, 32); x.fill(); glow(x, false);
    x.fillStyle = '#fff'; x.font = FONT(900, 19); x.textAlign = 'center'; x.fillText(S.cta.label, 0, 7); x.restore();
  }
}
function drawCompare(x, S, t, Hs) {
  const cy = Hs / 960;
  node(x, CLx, 150 * cy + 20, 'CLIENTUL', 'compară', true);
  x.fillStyle = CORAL; x.font = FONT(900, 60); x.textAlign = 'center'; x.fillText('?', CLx + 100, 120 * cy + 20);
  arrow(x, CLx - 40, 230 * cy + 20, 150, 300 * cy + 20, MUTE, 3); arrow(x, CLx + 40, 230 * cy + 20, 390, 300 * cy + 20, MUTE, 3);
  const a = S.cards.tu || { t: 0, tags: [] }, b = S.cards.other || { t: 0, tags: [] };
  const top = 320 * cy + 20;
  card(x, 140, top, 'OFERTA TA', a, t, false);
  const hb = card(x, 400, top, 'OFERTA LUI', b, t, true);
  x.font = FONT(900, 96); x.textAlign = 'center';
  const cu = n => String(Math.max(1, Math.round(n * eOut((t - (S.compare ? S.compare.t : 0)) / 0.9))));
  x.fillStyle = CREAM; x.fillText(cu(a.tags.length), 140, top + 98 + 40 * a.tags.length + 40);
  x.fillStyle = CORAL; x.fillText(cu(b.tags.length), 400, top + hb + 110);
  x.font = FONT(700, 20); x.fillStyle = MUTE;
  x.fillText(a.tags.length === 1 ? 'serviciu' : 'servicii', 140, top + 98 + 40 * a.tags.length + 72);
  x.fillText(b.tags.length === 1 ? 'serviciu' : 'servicii', 400, top + hb + 142);
}
