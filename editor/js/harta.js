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
  let other = false, lastOwner = 'tu', youAI = false;
  for (const s of sents) {
    if (!s.length) continue;
    // „ai” mic e persoana a II-a („ai putea”); „AI” mare e inteligența artificială
    const you = s.some(w => w.w.replace(/[^\p{L}]/gu, '') !== 'AI' && YOU.test(bare(w.w)));
    let owner = you ? 'tu' : lastOwner;
    s.forEach((w, i) => {
      const b = bare(w.w), t = w.t, nx = s[i + 1] ? bare(s[i + 1].w) : '', nx2 = s[i + 2] ? bare(s[i + 2].w) : '';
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
  // momentele în care harta e pe ecran: de la o piesă nouă, cel puțin 3,5 s; se retrage după 4,5 s fără nimic nou
  const on = [];
  ev.forEach(e => { const l = on[on.length - 1]; if (l && e.t - l[1] < 4.5) l[1] = Math.max(l[1], e.t + 3.5); else on.push([e.t - 0.25, e.t + 3.5]); });
  const r = { ev, on, ok: ev.filter(e => !e.quiet).length >= 4 && has.has('client') };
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

export function drawMap(ctx, W, H, t, presetId, d) {
  const m = buildMap(d.words || []);
  if (!m.ok) return drawFilm(ctx, W, H, t, presetId, d);
  const x = ctx, S = stateAt(m, t);
  const cmp = S.compare && t < S.compare.until ? clamp(Math.min((t - S.compare.t) / 0.45, (S.compare.until - t) / 0.45), 0, 1) : 0;
  // cât de jos a coborât harta: 0 = ascunsă (tu pe tot ecranul), 1 = sus, pe 56% din ecran
  let mv = 0; for (const [a, b] of m.on) if (t > a && t < b + 0.5) mv = Math.max(mv, Math.min(eIO((t - a) / 0.45), eIO((b + 0.5 - t) / 0.5)));
  // după îndemn (linkul), harta rămâne până la final: ea e finalul
  if (S.cta && t > S.cta.t) mv = Math.max(mv, eIO((t - S.cta.t + 0.25) / 0.45));
  if (t < 2.3) mv = 0;
  // harta strânsă: 42% din ecran; sub ea tu, cu capul întreg și puțin loc deasupra
  const k = Math.max(mv, cmp), MH = H * (0.42 + 0.58 * eIO(cmp));
  if (cmp < 0.999) {
    const z = 1.04 + 0.03 * ((t % 7) / 7), ay = H * 0.68;
    x.save(); x.translate(W / 2, ay + k * H * 0.17); x.scale(z, z); x.translate(-W / 2, -ay); d.drawFull(); x.restore();
  }
  if (k > 0.001) {
    const s = cmp > 0.5 ? Math.min(W / 540, H / 960) : Math.min(W / 540, MH / 500), ox = (W - 540 * s) / 2;
    x.save(); x.translate(0, -(1 - k) * MH);
    x.fillStyle = PET; x.fillRect(0, 0, W, MH);
    const g = x.createRadialGradient(W * 0.3, MH * 0.2, 0, W * 0.5, MH * 0.4, W); g.addColorStop(0, 'rgba(255,170,110,.14)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, W, MH);
    x.fillStyle = 'rgba(255,255,255,.05)'; for (let i = 20 * s; i < W; i += 30 * s) for (let j = 20 * s; j < MH; j += 30 * s) x.fillRect(i, j, 2 * s, 2 * s);
    x.save(); x.translate(ox, 0); x.scale(s, s);
    // tabla nu stă pe loc: o cameră care plutește încet și se apropie scurt de fiecare piesă nouă
    const last = m.ev.filter(e => e.t <= t && !e.quiet).pop(), kick = last ? 0.035 * (1 - eOut((t - last.t) / 0.5)) : 0;
    const zb = 1 + 0.025 * Math.sin(t * 0.45) + kick;
    x.translate(270, 250); x.scale(zb, zb); x.rotate(0.006 * Math.sin(t * 0.37)); x.translate(-270 + 6 * Math.sin(t * 0.6), -250 + 4 * Math.sin(t * 0.8));
    BOB = t;
    if (cmp > 0.5) drawCompare(x, S, t, MH / s); else drawBoard(x, S, t);
    x.restore();
    if (cmp < 0.5) { x.fillStyle = CORAL; x.fillRect(0, MH - 3 * s, W, 6 * s); }
    x.restore();
  }
  // titlul de la început îl desenează regia film (aceeași ca până acum)
  if (d.title && t < 2.2) drawFilm(ctx, W, H, t, presetId, { ...d, scenes: [], drawFull: () => {} });
  // subtitrarea nu stă pe față: jos, pe piept, cât timp harta e sus
  const capY = cmp > 0.5 ? 0.9 : 0.6 + 0.27 * k;
  return { capY, title: !!d.title, nocap: false };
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
function drawBoard(x, S, t) {
  const otherGone = S.ai.tu != null || S.cta;
  if (S.tu != null) node(x, TUx, NY, 'TU', S.ai.tu != null ? 'cu AI' : 'tu', hot(t, S.tu) && S.newest.tu < 1.6 && !S.client, null, pop(t, S.tu));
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
    const p = pop(t, S.cta.t); x.save(); x.translate(CLx + 65, 432); x.scale(p, p);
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
  x.fillStyle = CREAM; x.fillText(String(a.tags.length), 140, top + 98 + 40 * a.tags.length + 40);
  x.fillStyle = CORAL; x.fillText(String(b.tags.length), 400, top + hb + 110);
  x.font = FONT(700, 20); x.fillStyle = MUTE;
  x.fillText(a.tags.length === 1 ? 'serviciu' : 'servicii', 140, top + 98 + 40 * a.tags.length + 72);
  x.fillText(b.tags.length === 1 ? 'serviciu' : 'servicii', 400, top + hb + 142);
}
