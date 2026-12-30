// ---------- DIRIJOR: regia VSL-urilor Dirijor, pe telefon (planul aprobat de Marian, 30.12.2026) ----------
// Din regia VSL (REGIE_VSL.md, gen6): ceva nou la 2-3 s, legat de cuvântul rostit; fiecare idee are lumea ei;
// Marian nu stă mereu în cadru și cadrul nu se repetă de două ori la rând:
//   F = ecran plin cu scena, doar vocea;   J = lumea pe tot ecranul, tu într-o bulă rotundă jos;
//   C = tu întreg, cu textul uriaș deasupra capului și obiecte pe lângă umeri;   Z = prim-plan, cu cuvântul mare jos.
// Între lumi trece banda coral pe diagonală. Subtitrarea stă jos, pe piept, niciodată pe față.
import { draw as DR } from './styles.js';
import { LEXICON_AI } from './lexicon_ai.js';
import { drawFilm } from './formats.js';

const PET = '#0B2A29', PET2 = '#123836', LINE = '#2E5A56', CORAL = '#FF6B4A', CREAM = '#F6F1EB', MUTE = '#8FB3AE', GOLD = '#F2C14E', INK = '#0E2F2E';
const ANT = s => `${s}px Anton, Impact, "Arial Narrow", sans-serif`;
const INT = (w, s) => `${w} ${s}px Inter, system-ui, sans-serif`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const eOut = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
const eIO = x => { x = clamp(x, 0, 1); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; };
const eBack = x => { x = clamp(x, 0, 1); const c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const low = w => String(w || '').toLowerCase().normalize('NFC').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}-]+$/gu, '');
const bare = w => low(w).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const clean = w => String(w || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%-]+$/gu, '');

// serviciile (începutul cuvântului → eticheta, iconița)
const SERV = [['edit', 'editare', 'video'], ['clip', 'editare', 'video'], ['montaj', 'editare', 'video'], ['idei', 'idei', 'lightbulb'], ['ideea', 'idei', 'lightbulb'], ['research', 'research', 'search'], ['cercet', 'research', 'search'], ['script', 'scripturi', 'file-text'], ['strateg', 'strategie', 'target'], ['postar', 'postări', 'smartphone'], ['reclam', 'reclame', 'megaphone'], ['ads', 'reclame', 'megaphone'], ['site', 'site', 'building-2'], ['email', 'email', 'mail'], ['newsletter', 'newsletter', 'mail'], ['copy', 'copywriting', 'file-text'], ['design', 'design', 'star'], ['thumbnail', 'thumbnail', 'star'], ['subtitr', 'subtitrări', 'file-text'], ['programari', 'programări', 'calendar-check'], ['raport', 'rapoarte', 'chart-column'], ['analiz', 'analiză', 'chart-column']];
const servOf = b => (/^editor/.test(b) ? null : (SERV.find(([p]) => b.startsWith(p)) || null));
const STOP = new Set('si sa ca de o un in la pe cu din ce mai care il ii a al ale e este sunt te iti ti isi se le lui dar pentru fi ar am au ne va vei cum asta astea acest aceasta acele cele cel cea tot toate'.split(' '));
const isAI = w => /^(AI|A\.I\.?)$/.test(String(w).replace(/[^\p{L}.]/gu, '')) || /^(agent|agenti|agentul|automatiz)/.test(bare(w));
const NUM = { unu: 1, unul: 1, una: 1, doi: 2, doua: 2, trei: 3, patru: 4, cinci: 5, sase: 6, sapte: 7, opt: 8, noua: 9, zece: 10 };
const numOf = b => parseInt(b, 10) || NUM[b] || 0;
const lexOf = (w) => {
  const b = bare(w), raw = clean(w);
  for (const k in LEXICON_AI) { const e = LEXICON_AI[k]; if ((e.exact || []).includes(raw) || (e.match || []).some(m => b.startsWith(m))) return { icon: e.icon, label: e.label }; }
  return null;
};

// ---------- planul: bătăile (2-3,5 s) și ce lume primește fiecare ----------
const cache = new WeakMap();
export function planDirijor(words) {
  if (cache.has(words)) return cache.get(words);
  const ws = (words || []).filter(w => w && w.w && isFinite(w.t));
  const r = { beats: [], ok: ws.length >= 6 };
  if (!r.ok) { cache.set(words, r); return r; }
  const endT = ws[ws.length - 1].t + 0.9;
  const tEnd = i => (i + 1 < ws.length ? ws[i + 1].t : endT);
  const ends = i => /[.!?]$/.test(ws[i].w), pause = i => /[,;:]$/.test(ws[i].w);
  // fraza scurtă cu semnul întrebării („De ce?”) e bătaia ei
  const sentStart = [0]; ws.forEach((w, i) => { if (ends(i) && i + 1 < ws.length) sentStart.push(i + 1); });
  const sentOf = i => { let s = 0; for (const x of sentStart) if (x <= i) s = x; return s; };
  const sentEnd = s => { let i = s; while (i < ws.length - 1 && !ends(i)) i++; return i; };
  const groups = []; let cur = [];
  const firstEnd = sentEnd(0);
  for (let i = 0; i < ws.length; i++) {
    const s = sentOf(i), se = sentEnd(s), short = se - s + 1 <= 3 && /\?$/.test(ws[se].w);
    if (i === s && short && cur.length) { groups.push(cur); cur = []; }
    // „dar” / „însă” întorc povestea: acolo începe o lume nouă
    if (cur.length && /^(dar|insa)$/.test(bare(ws[i].w)) && tEnd(i - 1) - ws[cur[0]].t >= 1.6) { groups.push(cur); cur = []; }
    cur.push(i);
    const d = tEnd(i) - ws[cur[0]].t;
    const list = cur.filter(j => servOf(bare(ws[j].w))).length >= 2;
    const hook = cur[0] <= firstEnd;
    let cut = false;
    if (hook) {
      // titlul: două bătăi, întâi tu întreg cu cuvintele deasupra, apoi prim-planul cu banda coral
      const mid = ws[0].t + (tEnd(firstEnd) - ws[0].t) * 0.42;
      cut = i === firstEnd || (cur[0] === 0 && tEnd(i) >= mid && firstEnd - i >= 2 && i >= 1);
    } else if (i === se && short) cut = true;
    else if (ends(i) && d >= 1.2) cut = true;
    else if (pause(i) && d >= 2.2 && !list) cut = true;
    else if (d >= (list ? 4.6 : 3.1) && i + 1 < ws.length && !ends(i + 1) && !(i + 1 === sentEnd(sentOf(i + 1)) && tEnd(i + 1) - ws[cur[0]].t < 3.8)) cut = true;
    if (cut) { groups.push(cur); cur = []; }
  }
  if (cur.length) { if (groups.length && tEnd(cur[cur.length - 1]) - ws[cur[0]].t < 0.9) groups[groups.length - 1].push(...cur); else groups.push(cur); }
  // ce lume primește fiecare bătaie
  const servSeen = []; let other = false, lastKind = null, money = 0;
  groups.forEach((g, gi) => {
    const W = g.map(j => ({ w: ws[j].w, t: ws[j].t, b: bare(ws[j].w) }));
    const txt = W.map(x => x.b).join(' ');
    const t0 = gi === 0 ? 0 : ws[g[0]].t - 0.12;
    const servs = []; W.forEach(x => { const s = servOf(x.b); if (s && !servs.some(y => y.label === s[1])) servs.push({ label: s[1], icon: s[2], t: x.t }); });
    servs.forEach(s => { if (!servSeen.includes(s.label)) servSeen.push(s.label); });
    const you = W.some(x => clean(x.w) !== 'AI' && /^(tu|ai|iti|tau|ta|tai|tale|poti|vrei|faci|stii|tine|te|esti|oferi)$/.test(x.b));
    if (/(respectiv|concurent|celalalt|altcineva|omul)/.test(txt)) other = true;
    const at = re => { const x = W.find(y => y.b.split(/\s+/).some(q => re.test(q))); return x ? x.t : null; };
    const n = W.map(x => numOf(x.b)).find(v => v > 1) || 0;
    let kind = 'kinetic';
    const hookB = g[0] <= firstEnd;
    if (hookB) kind = gi === 0 ? 'hook1' : 'hook2';
    else if (/\?$/.test(W[W.length - 1].w) && W.length <= 3) kind = 'question';
    else if (/compar|diferit|versus/.test(txt)) kind = 'scale';
    else if (/(^| )(link|profil|diagnostic|comentari|descrier)/.test(txt)) kind = 'link';
    else if (/departament|organigram/.test(txt)) kind = 'org';
    else if (/(^| )(nu doar|doar unul|unul)( |$)/.test(txt)) kind = 'cross';
    else if (/(^| )(plat|bani|lei|euro|castig|incas|factur)/.test(txt)) kind = 'money';
    else if (/(^| )(program|timp|ore |ora |ceas)/.test(txt + ' ')) kind = 'clock';
    else if (W.some(x => isAI(x.w))) kind = 'hub';
    else if (/(^| )(ofert|mesaj|notific|primest|email)/.test(txt)) kind = 'phone';
    else if (servs.length >= 2) kind = 'objects';
    else if (servs.length === 1) kind = 'card';
    else if (/(^| )(editor|video|montaj|filmar)/.test(txt)) kind = 'timeline';
    else if (/(^| )(contract|garant)/.test(txt)) kind = 'contract';
    // o bătaie fără lume proprie, imediat după una din aceeași frază, continuă lumea (dar cadrul se schimbă)
    const prev = r.beats[r.beats.length - 1];
    const cont = kind === 'kinetic' && prev && !/hook|question|cross|kinetic/.test(prev.kind) && sentOf(g[0]) === sentOf(groups[gi - 1][groups[gi - 1].length - 1]) && !ends(groups[gi - 1][groups[gi - 1].length - 1]);
    if (cont) kind = prev.kind;
    if (kind === 'money') money = n || money || 2;
    const icons = []; W.forEach(x => { const s = servOf(x.b); const l = s ? { icon: s[2], label: s[1] } : (STOP.has(x.b) ? null : lexOf(x.w)); if (l && !icons.some(y => y.label === l.label)) icons.push({ ...l, t: x.t }); });
    r.beats.push({
      t0, t1: 0, kind, cont: !!cont && kind === (prev && prev.kind), words: W, servs, servSeen: servSeen.slice(), other, you, n: n || money || 0, icons,
      tClient: at(/^clien/), tOffer: at(/^ofert/), tBut: at(/^(dar|insa)$/), tAI: (W.find(x => isAI(x.w)) || {}).t ?? null, tKeep: /(^| )fara( |$)/.test(txt),
      cta: /diagnostic/.test(txt) ? 'Diagnostic gratuit' : 'Link în profil'
    });
    lastKind = kind;
  });
  r.beats.forEach((b, i) => { b.t1 = i + 1 < r.beats.length ? r.beats[i + 1].t0 : endT + 0.6; });
  // cadrul: cel preferat de lume, dar niciodată același de două ori la rând
  const MODES = { hook1: ['C', 'Z'], hook2: ['Z', 'C'], question: ['Z', 'C', 'F'], cross: ['C', 'F', 'Z'], kinetic: ['C', 'Z', 'F'], objects: ['C', 'F', 'J'], timeline: ['F', 'C'], phone: ['J', 'C', 'F'], card: ['F', 'C'], hub: ['F', 'C'], scale: ['C', 'F'], money: ['C', 'F'], link: ['J', 'C', 'F'], org: ['F', 'C'], clock: ['C', 'F'], contract: ['F', 'C'] };
  // bula (tu mic, lumea pe tot ecranul) cel mult de două ori; în rest tu întreg sau lumea pe tot ecranul
  let prevM = null, side = 0, kinK = 0, bubbles = 0;
  r.beats.forEach(b => {
    let opts = MODES[b.kind] || ['F'];
    if (b.kind === 'kinetic') { opts = [['C', 'Z', 'F'], ['F', 'C', 'Z'], ['Z', 'F', 'C']][kinK++ % 3]; }
    // a doua parte a lumii AI: tu întreg, cu serviciile care vin pe lângă umeri
    if (b.kind === 'hub' && b.cont) opts = ['C', 'F'];
    if (bubbles >= 2) opts = opts.filter(m => m !== 'J');
    b.mode = opts.find(m => m !== prevM) || opts[0];
    if (b.mode === 'J') bubbles++;
    if (b.mode === 'J') b.side = side++ % 2;
    prevM = b.mode;
  });
  cache.set(words, r);
  return r;
}

// ---------- ajutoare de desen ----------
function rr(x, X, Y, w, h, R) { x.beginPath(); x.moveTo(X + R, Y); x.arcTo(X + w, Y, X + w, Y + h, R); x.arcTo(X + w, Y + h, X, Y + h, R); x.arcTo(X, Y + h, X, Y, R); x.arcTo(X, Y, X + w, Y, R); x.closePath(); }
function pop(x, cx, cy, p, fn) { const k = eBack(p); if (k <= 0.001) return; x.save(); x.globalAlpha *= clamp(p * 3, 0, 1); x.translate(cx, cy); x.scale(k, k); fn(); x.restore(); }
function txt(x, s, X, Y, font, col, align = 'center') { x.font = font; x.fillStyle = col; x.textAlign = align; x.textBaseline = 'middle'; x.fillText(s, X, Y); }
function fitFont(x, s, maxW, size, mk) { let f = size; x.font = mk(f); while (x.measureText(s).width > maxW && f > 8) { f -= 2; x.font = mk(f); } return f; }
const since = (t, t0) => (t0 == null ? -1 : t - t0);
function tile(x, cx, cy, sz, ic, label, hot) {
  x.save(); x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 18; x.shadowOffsetY = 6;
  rr(x, cx - sz / 2, cy - sz / 2, sz, sz, sz * 0.22); x.fillStyle = hot ? CORAL : CREAM; x.fill(); x.restore();
  DR.icon(x, ic, cx, cy - (label ? sz * 0.08 : 0), sz * 0.5, hot ? '#fff' : INK, 2.2);
  if (label) { const f = fitFont(x, label, sz * 0.9, sz * 0.15, s => INT(800, s)); txt(x, label, cx, cy + sz * 0.32, INT(800, f), hot ? '#fff' : INK); }
}

// cuvintele mari (Anton), apar pe măsură ce le rostești; ultimul cuvânt important în coral
function bigWords(x, words, t, cx, cy, maxW, size, opt = {}) {
  const all = words.filter(w => opt.all || !STOP.has(w.b) || /^(nu|doar)$/.test(w.b));
  if (!all.length) return;
  // doar cuvintele deja rostite, mereu centrate (cel mult ultimele 4), ca rândul să nu stea într-o parte
  // instant: toată fraza e pe ecran din primul cadru (cârligul), coral pe cuvântul care se rostește acum
  let items = opt.instant ? all.slice() : all.filter(w => t >= w.t - 0.08); if (!items.length) return;
  if (!opt.instant) items = items.slice(-(opt.max || 4));
  // cuvântul abia rostit e în coral; banda coral doar pe ultimul cuvânt al frazei
  const spoken = items.filter(w => t >= w.t - 0.08).length;
  const keyI = opt.instant ? spoken - 1 : items.length - 1, isLast = items[keyI] === all[all.length - 1];
  if (opt.band && !isLast) opt = { ...opt, band: false };
  let f = size; const lines = () => { x.font = ANT(f); const L = [[]]; let lw = 0; items.forEach((w, i) => { const s = clean(w.w).toUpperCase(), ww = x.measureText(s + ' ').width; if (lw + ww > maxW && L[L.length - 1].length) { L.push([]); lw = 0; } L[L.length - 1].push({ s, i, t: w.t }); lw += ww; }); return L; };
  const widest = L => Math.max(...L.map(l => { x.font = ANT(f); return l.reduce((q, o) => q + x.measureText(o.s + ' ').width, 0) - x.measureText(' ').width; }));
  let L = lines(); while ((L.length > (opt.lines || 3) || widest(L) > maxW) && f > 20) { f -= 4; L = lines(); }
  const lh = f * 1.02; let y = opt.top != null ? opt.top + f * 0.55 : cy - (L.length - 1) * lh / 2;
  x.save(); x.textBaseline = 'middle';
  for (const line of L) {
    x.font = ANT(f); const tw = line.reduce((a, o) => a + x.measureText(o.s + ' ').width, 0) - x.measureText(' ').width; let X = cx - tw / 2;
    for (const o of line) {
      const w = x.measureText(o.s).width, p = opt.instant ? 1 : eOut((t - o.t + 0.08) / 0.22);
      if (p > 0) {
        x.save(); x.globalAlpha *= p; x.translate(X + w / 2, y + (1 - p) * f * 0.3); const k = 0.85 + 0.15 * p; x.scale(k, k);
        if (o.i === keyI && opt.band) { x.save(); x.rotate(-0.03); rr(x, -w / 2 - f * 0.18, -f * 0.58, w + f * 0.36, f * 1.12, f * 0.12); x.fillStyle = CORAL; x.fill(); x.restore(); }
        x.lineJoin = 'round'; x.lineWidth = f * 0.11; x.strokeStyle = 'rgba(8,20,20,.85)'; x.textAlign = 'center'; x.font = ANT(f);
        if (!opt.noStroke && !(o.i === keyI && opt.band)) x.strokeText(o.s, 0, 0);
        x.fillStyle = o.i === keyI ? (opt.band ? '#fff' : CORAL) : (opt.color || '#fff'); x.fillText(o.s, 0, 0);
        x.restore();
      }
      X += x.measureText(o.s + ' ').width;
    }
    y += lh;
  }
  x.restore();
}

// ---------- lumile (desenate într-o cutie 300×520, scalată la cadru) ----------
const SC = {};
SC.timeline = (x, b, t, lt) => {
  pop(x, 150, 52, lt / 0.35, () => { const f = fitFont(x, 'EDITOR VIDEO', 280, 46, ANT); txt(x, 'EDITOR VIDEO', 0, 0, ANT(f), '#fff'); });
  // monitorul cu imaginea care rulează
  pop(x, 150, 175, (lt - 0.15) / 0.35, () => {
    rr(x, -125, -75, 250, 150, 14); x.fillStyle = '#0a1f1e'; x.fill(); x.strokeStyle = MUTE; x.lineWidth = 3; x.stroke();
    const g = x.createLinearGradient(-120, -70, 120, 70); g.addColorStop(0, '#2b6a63'); g.addColorStop(1, '#173f3c'); rr(x, -117, -67, 234, 134, 9); x.fillStyle = g; x.fill();
    x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.moveTo(-14, -20); x.lineTo(20, 0); x.lineTo(-14, 20); x.closePath(); x.fill();
  });
  // pistele de montaj se umplu cu bucăți, capul de redare trece peste ele
  const rows = [[CORAL, [0, 70, 150, 205]], [MUTE, [0, 95, 180]], [CREAM, [30, 120, 200]]];
  rows.forEach(([c, xs], r) => xs.forEach((X0, k) => { const p = eOut((lt - 0.3 - k * 0.22 - r * 0.1) / 0.3); if (p <= 0) return; const w = (k + 1 < xs.length ? xs[k + 1] - X0 : 280 - X0) - 6; rr(x, 10 + X0, 290 + r * 42, w * p, 32, 7); x.fillStyle = c; x.globalAlpha = c === CREAM ? 0.85 : 1; x.fill(); x.globalAlpha = 1; }));
  const ph = 10 + ((lt * 70) % 280); x.fillStyle = '#fff'; x.fillRect(ph, 280, 3, 140); x.beginPath(); x.moveTo(ph - 8, 276); x.lineTo(ph + 11, 276); x.lineTo(ph + 1.5, 288); x.fill();
  const tc = since(t, b.tClient);
  if (tc >= 0) pop(x, 150, 470, tc / 0.35, () => { x.beginPath(); x.arc(0, 0, 34, 0, 7); x.fillStyle = CORAL; x.fill(); DR.icon(x, 'user', 0, -2, 36, '#fff', 2.4); txt(x, 'CLIENTUL', 0, 50, ANT(24), '#fff'); });
};
SC.phone = (x, b, t, lt) => {
  const ta = b.tOffer != null ? b.tOffer - 0.15 : b.t0 + 0.6, k = since(t, ta);
  const shake = k > 0 && k < 0.5 ? Math.sin(k * 70) * 5 * (1 - k / 0.5) : 0;
  pop(x, 150, 40, lt / 0.3, () => txt(x, 'CLIENTUL', 0, 0, ANT(34), '#fff'));
  x.save(); x.translate(150 + shake, 290); const s = 0.92 + 0.08 * eOut(lt / 0.4); x.scale(s, s);
  rr(x, -95, -200, 190, 400, 30); x.fillStyle = '#0a1716'; x.fill(); x.lineWidth = 6; x.strokeStyle = '#d9dedd'; x.stroke();
  rr(x, -30, -190, 60, 12, 6); x.fillStyle = '#222'; x.fill();
  txt(x, '9:41', 0, -150, ANT(44), 'rgba(255,255,255,.85)');
  if (k > 0) {
    const p = eBack(k / 0.45); x.save(); x.translate(0, -70 + (1 - p) * -120); x.globalAlpha = clamp(k / 0.2, 0, 1);
    rr(x, -82, -38, 164, 76, 16); x.fillStyle = '#fff'; x.fill();
    x.beginPath(); x.arc(-55, -6, 14, 0, 7); x.fillStyle = CORAL; x.fill(); txt(x, '!', -55, -6, ANT(20), '#fff');
    txt(x, b.tOffer != null ? 'Ofertă nouă' : 'Mesaj nou', -35, -12, INT(800, 17), INK, 'left'); txt(x, 'acum · deschide', -35, 14, INT(600, 13), '#55625f', 'left');
    x.restore();
    // a doua notificare, ca să se simtă că oferta e serioasă
    if (k > 0.9) { const q = eOut((k - 0.9) / 0.35); x.globalAlpha = q; rr(x, -82, 20, 164, 56, 14); x.fillStyle = 'rgba(255,255,255,.85)'; x.fill(); txt(x, '+ editare, idei, research…', 0, 48, INT(700, 13), INK); x.globalAlpha = 1; }
  }
  x.restore();
};
SC.card = (x, b, t, lt) => {
  const head = b.other ? 'OFERTA LUI' : 'OFERTA';
  const tb = since(t, b.tBut), grow = tb > 0 ? eOut(tb / 0.5) : 0;
  const rows = b.servs.map(s => ({ ...s })); const extra = tb > 0 ? 2 : 0;
  const h = 110 + (rows.length + extra * grow) * 56;
  x.save(); x.translate(150, 110 + (1 - eOut(lt / 0.4)) * 60); x.globalAlpha = eOut(lt / 0.3);
  x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 24; rr(x, -125, 0, 250, h, 22); x.fillStyle = CREAM; x.fill(); x.shadowBlur = 0;
  txt(x, head, 0, 42, ANT(34), INK);
  rows.forEach((r, i) => { const p = eOut((t - r.t + 0.1) / 0.3); if (p <= 0) return; x.globalAlpha = p; rr(x, -105, 76 + i * 56, 210, 44, 22); x.fillStyle = INK; x.fill(); DR.icon(x, 'check', -78, 98 + i * 56, 22, CORAL, 3); txt(x, r.label, 8, 98 + i * 56, INT(800, 20), '#fff'); x.globalAlpha = 1; });
  for (let i = 0; i < extra; i++) { const y = 76 + (rows.length + i) * 56, p = eOut((tb - i * 0.15) / 0.35); if (p <= 0) continue; x.globalAlpha = p; x.setLineDash([6, 6]); rr(x, -105, y, 210, 44, 22); x.strokeStyle = CORAL; x.lineWidth = 2.5; x.stroke(); x.setLineDash([]); txt(x, '+ ?', 0, y + 22, ANT(26), CORAL); x.globalAlpha = 1; }
  x.restore();
  if (b.other && b.servs.length && !b.tBut) { const to = b.words.find(w => /^(omul|respectiv|concurent|celalalt|altcineva)/.test(w.b)); if (to) pop(x, 150, 470, (t - to.t + 0.1) / 0.35, () => { x.beginPath(); x.arc(0, 0, 32, 0, 7); x.fillStyle = MUTE; x.fill(); DR.icon(x, 'user', 0, -2, 34, '#fff', 2.4); txt(x, 'CELĂLALT', 0, 50, ANT(24), '#fff'); }); }
  if (tb > 0) pop(x, 252, 90, tb / 0.35, () => { x.beginPath(); x.arc(0, 0, 30, 0, 7); x.fillStyle = CORAL; x.fill(); txt(x, '+', 0, 2, ANT(44), '#fff'); });
};
SC.objects = (x, b, t, lt) => {
  const it = (b.servs.length ? b.servs : b.icons).slice(0, 4);
  txt(x, b.other ? 'EL MAI VINE CU' : 'PLUS', 150, 40, ANT(34), 'rgba(255,255,255,.9)');
  it.forEach((o, i) => { const cx = 80 + (i % 2) * 140, cy = 150 + Math.floor(i / 2) * 170; pop(x, cx, cy, (t - o.t + 0.1) / 0.35, () => tile(x, 0, 0, 120, o.icon, o.label, t - o.t < 1.2)); });
};
SC.hub = (x, b, t, lt) => {
  const nodes = (b.servSeen.length ? b.servSeen : ['editare', 'idei', 'research', 'scripturi']).slice(0, 5);
  const ICON = Object.fromEntries(SERV.map(s => [s[1], s[2]]));
  const cx = 150, cy = 250, R = 104, t0 = b.cont ? -10 : (b.tAI != null ? b.tAI - b.t0 : 0.2);
  nodes.forEach((n, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / nodes.length, X = cx + Math.cos(a) * R, Y = cy + Math.sin(a) * R * 1.15;
    const p = clamp((lt - t0 - 0.3 - i * 0.32) / 0.35, 0, 1);
    if (p > 0) { x.strokeStyle = CORAL; x.lineWidth = 4; x.setLineDash([2, 9]); x.lineCap = 'round'; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + (X - cx) * p, cy + (Y - cy) * p); x.stroke(); x.setLineDash([]);
      if (p >= 1) { const q = ((lt * 0.8 + i * 0.2) % 1); x.fillStyle = '#fff'; x.beginPath(); x.arc(cx + (X - cx) * q, cy + (Y - cy) * q, 5, 0, 7); x.fill(); } }
    pop(x, X, Y, (lt - 0.1 - i * 0.12) / 0.3, () => tile(x, 0, 0, 74, ICON[n] || 'star', n, p >= 1 && p < 1.01 && lt - t0 - 0.3 - i * 0.32 < 1.2));
  });
  pop(x, cx, cy, (lt - Math.max(0, t0) + 0.1) / 0.4, () => { const pul = 1 + 0.04 * Math.sin(lt * 6); x.scale(pul, pul); x.shadowColor = CORAL; x.shadowBlur = 30; rr(x, -62, -50, 124, 100, 22); x.fillStyle = INK; x.fill(); x.shadowBlur = 0; x.lineWidth = 4; x.strokeStyle = CORAL; x.stroke(); txt(x, 'AI', 0, 4, ANT(64), CORAL); });
  txt(x, b.you ? 'LUCREAZĂ PENTRU TINE' : 'LUCREAZĂ PENTRU EL', 150, 480, ANT(28), 'rgba(255,255,255,.85)');
};
SC.scale = (x, b, t, lt) => {
  const N = Math.max(2, b.servSeen.length || 3), tilt = 0.22 * eIO((lt - 0.4) / 0.9);
  txt(x, b.cont ? 'COMPLET DIFERITE' : 'DOUĂ OFERTE', 150, 40, ANT(40), '#fff');
  const py = 150; x.fillStyle = MUTE; x.fillRect(146, py, 8, 300); rr(x, 100, 446, 100, 14, 7); x.fill();
  x.save(); x.translate(150, py); x.rotate(tilt);
  x.fillStyle = CREAM; rr(x, -135, -6, 270, 12, 6); x.fill(); x.beginPath(); x.arc(0, 0, 12, 0, 7); x.fillStyle = CORAL; x.fill();
  [[-1, 1, 'OFERTA TA', CREAM], [1, N, 'OFERTA LUI', CORAL]].forEach(([s, n, l, c]) => {
    x.save(); x.translate(s * 120, 0); x.rotate(-tilt);
    x.strokeStyle = 'rgba(255,255,255,.5)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, 0); x.lineTo(-40, 90); x.moveTo(0, 0); x.lineTo(40, 90); x.stroke();
    rr(x, -58, 90, 116, 110, 16); x.fillStyle = c; x.fill();
    const shown = Math.max(1, Math.round(n * eOut((lt - 0.3) / 0.9)));
    txt(x, String(shown), 0, 136, ANT(62), c === CORAL ? '#fff' : INK); txt(x, n > 1 ? 'servicii' : 'serviciu', 0, 182, INT(800, 15), c === CORAL ? '#fff' : INK);
    txt(x, l, 0, 222, ANT(20), 'rgba(255,255,255,.9)');
    x.restore();
  });
  x.restore();
  const tc = since(t, b.tClient);
  if (tc >= 0 || b.cont) pop(x, 150, 98, b.cont ? 1 : tc / 0.35, () => { x.beginPath(); x.arc(0, 0, 24, 0, 7); x.fillStyle = INK; x.fill(); x.lineWidth = 3; x.strokeStyle = CREAM; x.stroke(); DR.icon(x, 'user', 0, -1, 24, CREAM, 2.4); txt(x, '?', 36, -16, ANT(34), CORAL); });
};
SC.money = (x, b, t, lt) => {
  const N = clamp(b.n || 2, 2, 6);
  pop(x, 150, 60, lt / 0.3, () => { x.beginPath(); x.arc(0, 0, 34, 0, 7); x.fillStyle = INK; x.fill(); x.lineWidth = 3; x.strokeStyle = CREAM; x.stroke(); DR.icon(x, 'user', 0, -2, 34, CREAM, 2.4); txt(x, 'ACELAȘI CLIENT', 0, 56, ANT(22), '#fff'); });
  // plățile cad una câte una în contul tău
  const span = b.t1 - b.t0;
  for (let i = 0; i < N; i++) {
    const ti = 0.35 + i * Math.min(0.55, (span - 0.8) / N), p = clamp((lt - ti) / 0.5, 0, 1);
    if (p <= 0) continue;
    const y = 150 + eOut(p) * (250 - i * 26), X = 150 + (i - (N - 1) / 2) * 10;
    x.save(); x.translate(X, y); x.rotate(-0.08 + i * 0.05);
    rr(x, -70, -26, 140, 52, 8); x.fillStyle = p < 1 ? GOLD : '#E7C35E'; x.fill(); x.strokeStyle = '#8a6a1c'; x.lineWidth = 2; x.stroke();
    DR.icon(x, 'banknote', -38, 0, 30, '#5b4410', 2.2); txt(x, (b.servSeen[i] || 'serviciu'), 18, 0, INT(800, 15), '#3d2e08');
    x.restore();
  }
  rr(x, 40, 410, 220, 70, 18); x.fillStyle = CREAM; x.fill(); txt(x, 'TU', 90, 445, ANT(34), INK);
  const got = Math.min(N, Math.floor(clamp((lt - 0.35) / Math.max(0.3, Math.min(0.55, (span - 0.8) / N)), 0, N)) + (lt > 0.85 ? 1 : 0));
  txt(x, '×' + Math.max(1, Math.min(N, got)), 200, 445, ANT(44), CORAL);
};
SC.cross = (x, b, t, lt) => {
  txt(x, '1', 150, 230, ANT(300), CREAM);
  const p = eOut((lt - 0.35) / 0.3); if (p > 0) { x.strokeStyle = CORAL; x.lineWidth = 22; x.lineCap = 'round'; x.beginPath(); x.moveTo(60, 330); x.lineTo(60 + 180 * p, 330 - 210 * p); x.stroke(); }
  if (lt > 0.6) pop(x, 220, 400, (lt - 0.6) / 0.35, () => { rr(x, -70, -40, 140, 80, 18); x.fillStyle = CORAL; x.fill(); txt(x, '×' + (b.n > 1 ? b.n : 3), 0, 3, ANT(60), '#fff'); });
};
SC.link = (x, b, t, lt) => {
  x.save(); x.translate(150, 270); const s = 0.92 + 0.08 * eOut(lt / 0.4); x.scale(s, s);
  rr(x, -105, -230, 210, 460, 32); x.fillStyle = '#f4f6f5'; x.fill(); x.lineWidth = 6; x.strokeStyle = '#0a1716'; x.stroke();
  x.beginPath(); x.arc(0, -140, 40, 0, 7); x.fillStyle = INK; x.fill(); DR.icon(x, 'user', 0, -142, 40, CREAM, 2.4);
  txt(x, 'Marian · Dirijor AI', 0, -80, INT(800, 16), INK);
  [[-60, 0.35], [-40, 0.25]].forEach(([y, w]) => { rr(x, -70, y, 140 * w / 0.35, 8, 4); x.fillStyle = '#cfd6d4'; x.fill(); });
  const tap = 0.9, press = lt > tap && lt < tap + 0.18 ? 0.94 : 1, pul = lt > tap + 0.3 ? 1 + 0.04 * Math.sin(lt * 7) : 1;
  x.save(); x.translate(0, 20); x.scale(press * pul, press * pul); rr(x, -88, -30, 176, 60, 30); x.fillStyle = CORAL; x.fill();
  const f = fitFont(x, b.cta, 150, 19, s2 => INT(900, s2)); txt(x, b.cta, 0, 1, INT(900, f), '#fff'); x.restore();
  if (lt > tap) { const q = (lt - tap) / 0.5; if (q < 1) { x.strokeStyle = `rgba(255,107,74,${1 - q})`; x.lineWidth = 4; x.beginPath(); x.arc(30, 30, 20 + q * 50, 0, 7); x.stroke(); } }
  // degetul care apasă linkul
  const fx = lt < tap ? 90 - 60 * eOut(lt / tap) : 30, fy = lt < tap ? 160 - 130 * eOut(lt / tap) : 30;
  x.beginPath(); x.arc(fx, fy, 16, 0, 7); x.fillStyle = 'rgba(14,47,46,.85)'; x.fill(); x.lineWidth = 3; x.strokeStyle = '#fff'; x.stroke();
  if (lt > tap + 0.5) pop(x, 0, 110, (lt - tap - 0.5) / 0.35, () => { rr(x, -80, -24, 160, 48, 12); x.fillStyle = INK; x.fill(); DR.icon(x, 'check', -55, 0, 22, CORAL, 3); txt(x, 'gratuit', 10, 0, INT(800, 17), '#fff'); });
  x.restore();
};
SC.org = (x, b, t, lt) => {
  const kids = (b.servSeen.length ? b.servSeen : ['editare', 'idei', 'research', 'scripturi']).slice(0, 4);
  const ICON = Object.fromEntries(SERV.map(s => [s[1], s[2]]));
  const f = fitFont(x, b.you ? 'DEPARTAMENTUL TĂU AI' : 'DEPARTAMENTUL AI', 290, 34, ANT); txt(x, b.you ? 'DEPARTAMENTUL TĂU AI' : 'DEPARTAMENTUL AI', 150, 36, ANT(f), '#fff');
  pop(x, 150, 130, lt / 0.35, () => { rr(x, -70, -40, 140, 80, 18); x.fillStyle = INK; x.fill(); x.lineWidth = 4; x.strokeStyle = CORAL; x.stroke(); txt(x, 'AI', 0, 3, ANT(50), CORAL); });
  const span = Math.max(1.2, b.t1 - b.t0 - 0.6);
  kids.forEach((k, i) => {
    const X = 45 + i * 70, Y = 300, ti = b.cont ? -1 : 0.3 + i * span / kids.length * 0.8, p = clamp((lt - ti) / 0.3, 0, 1);
    x.strokeStyle = p > 0 ? CORAL : LINE; x.lineWidth = 3; x.beginPath(); x.moveTo(150, 170); x.lineTo(150, 215); x.lineTo(X, 215); x.lineTo(X, 262); x.stroke();
    x.save(); x.globalAlpha = 0.35 + 0.65 * p; tile(x, X, Y, 64, ICON[k] || 'star', k, p > 0 && lt - ti < 1); x.restore();
  });
  if (b.cont) pop(x, 150, 430, lt / 0.4, () => { rr(x, -120, -34, 240, 68, 20); x.fillStyle = CORAL; x.fill(); txt(x, 'MAI MULTE SERVICII', 0, 2, ANT(28), '#fff'); });
};
SC.clock = (x, b, t, lt) => {
  const cx = 150, cy = 230, R = 115;
  pop(x, cx, cy, lt / 0.35, () => {
    x.beginPath(); x.arc(0, 0, R, 0, 7); x.fillStyle = CREAM; x.fill(); x.lineWidth = 8; x.strokeStyle = INK; x.stroke();
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; x.fillStyle = INK; x.fillRect(Math.cos(a) * 92 - 3, Math.sin(a) * 92 - 3, 6, 6); }
    // acele încearcă să plece și rămân pe loc: programul nu crește
    const jig = b.tKeep ? Math.sin(lt * 9) * 0.12 * Math.max(0, 1 - lt / 1.5) : lt * 4;
    const hand = (a, l, w, c) => { x.save(); x.rotate(a); x.strokeStyle = c; x.lineWidth = w; x.lineCap = 'round'; x.beginPath(); x.moveTo(0, 10); x.lineTo(0, -l); x.stroke(); x.restore(); };
    hand(-0.6 + jig, 55, 9, INK); hand(1.6 + jig * 2, 82, 6, CORAL); x.beginPath(); x.arc(0, 0, 9, 0, 7); x.fillStyle = INK; x.fill();
  });
  txt(x, 'PROGRAMUL TĂU', 150, 400, ANT(40), '#fff');
  if (b.tKeep) pop(x, 150, 455, (lt - 0.5) / 0.35, () => { rr(x, -110, -26, 220, 52, 14); x.fillStyle = CORAL; x.fill(); txt(x, 'rămâne la fel', 0, 1, INT(900, 22), '#fff'); });
};
SC.contract = (x, b, t, lt) => {
  const tear = eIO((lt - 0.8) / 0.5);
  [-1, 1].forEach(s => { x.save(); x.translate(150 + s * tear * 30, 250 + tear * 20); x.rotate(s * tear * 0.12); x.beginPath(); x.rect(s < 0 ? -110 : 0, -150, 110, 300); x.clip();
    rr(x, -110, -150, 220, 300, 12); x.fillStyle = CREAM; x.fill(); txt(x, 'PROIECT', 0, -105, ANT(38), INK); for (let i = 0; i < 6; i++) { x.fillStyle = '#c9cfcd'; x.fillRect(-85, -60 + i * 30, 170 - (i % 3) * 30, 9); } x.restore(); });
};
SC.kinetic = (x, b, t) => bigWords(x, b.words, t, 150, 250, 280, 78, { lines: 4 });
SC.question = SC.kinetic; SC.hook1 = SC.kinetic; SC.hook2 = SC.kinetic;

// ---------- în cadrul „tu întreg”: obiectele lumii vin pe lângă umeri ----------
const SVI = Object.fromEntries(SERV.map(s => [s[1], s[2]]));
const stag = (b, dur, n, k) => b.t0 + 0.25 + k * Math.min(0.5, Math.max(0.2, (dur - 0.8) / Math.max(1, n)));
const CT = {
  timeline: (b, dur) => [{ icon: 'video', label: 'editor video', t: b.t0 + 0.3 }, ...(b.tClient != null ? [{ icon: 'user', label: 'clientul', t: b.tClient }] : [])],
  phone: (b) => [{ icon: 'smartphone', label: 'ofertă nouă', t: b.tOffer != null ? b.tOffer : b.t0 + 0.4 }],
  card: (b) => [{ icon: 'user', label: b.other ? 'celălalt' : 'oferta', t: b.t0 + 0.2 }, ...b.servs.map(s => ({ icon: s.icon, label: s.label, t: s.t }))],
  scale: (b, dur) => [{ icon: 'user', label: '1 serviciu', t: b.t0 + 0.3 }, { icon: 'scale', label: Math.max(2, b.servSeen.length) + ' servicii', t: b.t0 + 0.9 }],
  money: (b, dur) => { const n = clamp(b.n || 2, 2, 6); return Array.from({ length: n }, (_, k) => ({ icon: 'banknote', label: b.servSeen[k] || 'plată', t: stag(b, dur, n, k) })); },
  link: (b) => [{ icon: 'smartphone', label: b.cta.toLowerCase(), t: b.t0 + 0.4 }],
  org: (b, dur) => { const l = (b.servSeen.length ? b.servSeen : ['editare', 'idei', 'research']).slice(0, 6); return l.map((x, k) => ({ icon: SVI[x] || 'star', label: x, t: stag(b, dur, l.length, k) })); },
  clock: (b) => [{ icon: 'clock', label: 'programul tău', t: b.t0 + 0.3 }, ...(b.tKeep ? [{ icon: 'check', label: 'rămâne la fel', t: b.t0 + 1.2 }] : [])],
};

// sub subtitrare, ca ecranul să nu fie o pată verde: cuvântul lumii, uriaș și conturat, care alunecă încet,
// și dungi coral care trec pe diagonală
const DECO = { timeline: 'MONTAJ', phone: 'OFERTĂ', card: 'OFERTA', objects: 'SERVICII', hub: 'AI', scale: 'ALEGEREA', money: 'BANI', link: 'LINK', org: 'DEPARTAMENT', clock: 'TIMP', contract: 'PROIECT' };
function deco(x, W, H, b, t, lt, cx = 0.5, maxW = 0.86) {
  const word = DECO[b.kind] || ''; if (!word) return;
  const u = W / 540;
  x.save(); x.textAlign = 'center'; x.textBaseline = 'middle';
  // cuvântul încape întreg pe lățime (cu margine), oricât de lung e
  let f = 170 * u; x.font = ANT(f);
  const ww = x.measureText(word).width; if (ww > W * maxW) { f *= W * maxW / ww; x.font = ANT(f); }
  const dx = Math.sin(lt * 0.9) * W * 0.02;
  x.lineWidth = 3 * u; x.strokeStyle = 'rgba(255,255,255,.26)';
  x.strokeText(word, W * cx + dx, H * 0.82); x.globalAlpha = 0.14; x.fillStyle = CORAL; x.fillText(word, W * cx + dx + 6 * u, H * 0.82 + 5 * u);
  x.globalAlpha = 1; x.rotate(-0.42);
  for (let k = 0; k < 3; k++) { const p = ((t * 0.18 + k / 3) % 1); x.fillStyle = `rgba(255,107,74,${0.10 - k * 0.025})`; x.fillRect(-W + p * 3 * W, H * 0.2 + k * 90 * u, W * 0.5, 10 * u); }
  x.restore();
}

// ---------- cadrele ----------
function petrol(x, W, H, k, t) {
  const tones = [['#16504b', '#0B2A29'], ['#1a4a40', '#0a2624'], ['#123e44', '#08201f']][k % 3];
  const g = x.createRadialGradient(W * 0.5, H * 0.3, 0, W * 0.5, H * 0.45, H * 0.85); g.addColorStop(0, tones[0]); g.addColorStop(1, tones[1]);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // lumina caldă care se plimbă încet, ca un reflector
  const lx = W * (0.3 + 0.4 * (0.5 + 0.5 * Math.sin(t * 0.35 + k)));
  const g2 = x.createRadialGradient(lx, H * 0.15, 0, lx, H * 0.15, W * 0.8); g2.addColorStop(0, 'rgba(255,170,110,.16)'); g2.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g2; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(255,255,255,.045)'; const st = W / 18; for (let i = st / 2; i < W; i += st) for (let j = st / 2; j < H; j += st) x.fillRect(i, j, W / 360, W / 360);
}
function scene(x, b, t, box, lt) {
  const s = Math.min(box.w / 300, box.h / 520), dz = 1 + 0.035 * eIO(lt / Math.max(1, b.t1 - b.t0));
  x.save(); x.translate(box.x + box.w / 2, box.y + box.h / 2); x.scale(s * dz, s * dz); x.translate(-150, -260);
  (SC[b.kind] || SC.kinetic)(x, b, t, lt);
  x.restore();
}
function slice(x, W, H, p) {
  if (p <= 0 || p >= 1) return;
  const c = -0.7 * W + eIO(p) * 2.4 * W;
  x.save(); x.translate(c, H * 0.5); x.rotate(-0.42);
  x.fillStyle = CORAL; x.fillRect(-W * 0.36, -H * 1.2, W * 0.72, H * 2.4);
  x.fillStyle = INK; x.fillRect(W * 0.36, -H * 1.2, W * 0.08, H * 2.4);
  x.restore();
}

export function drawDirijor(ctx, W, H, t, presetId, d) {
  const P = planDirijor(d.words || []);
  if (!P.ok) return drawFilm(ctx, W, H, t, presetId, d);
  const x = ctx, B = P.beats;
  let i = 0; while (i + 1 < B.length && B[i + 1].t0 <= t) i++;
  const b = B[i], lt = t - b.t0, dur = b.t1 - b.t0, u = W / 540;
  let capY = 0.87, nocap = false;
  if (b.mode === 'F') {
    petrol(x, W, H, i, t);
    if (/kinetic|question|hook/.test(b.kind)) { bigWords(x, b.words, t, W / 2, H * 0.45, W * 0.86, 150 * u, { lines: 4, band: b.kind === 'question' }); nocap = true; }
    else { deco(x, W, H, b, t, lt); scene(x, b, t, { x: W * 0.02, y: H * 0.025, w: W * 0.96, h: H * 0.57 }, lt); capY = 0.64; }
  } else if (b.mode === 'J') {
    // lumea pe tot ecranul, iar tu într-o bulă rotundă cu margine coral, jos (prezentatorul de lângă scenă)
    petrol(x, W, H, i, t);
    deco(x, W, H, b, t, lt, b.side ? 0.68 : 0.32, 0.54);
    scene(x, b, t, { x: W * 0.02, y: H * 0.025, w: W * 0.96, h: H * 0.57 }, lt);
    const k = eBack(lt / 0.45), r = W * 0.19, bx = b.side ? W * 0.22 : W * 0.78, by = H * 0.81;
    if (k > 0.01) {
      x.save(); x.translate(bx, by); x.scale(k, k);
      x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 30 * u; x.beginPath(); x.arc(0, 0, r + 7 * u, 0, 7); x.fillStyle = CORAL; x.fill(); x.shadowBlur = 0;
      x.beginPath(); x.arc(0, 0, r, 0, 7); x.clip();
      const z = 0.64 + 0.02 * Math.sin(t * 0.8); x.scale(z, z); x.translate(-W * 0.545, -H * 0.45); d.drawFull();
      x.restore();
    }
    capY = 0.64;
  } else if (b.mode === 'C') {
    // tu întreg, puțin mai jos, ca deasupra capului să fie loc pentru cuvinte; obiectele vin pe lângă umeri
    const z = 1.06 + 0.035 * (lt / Math.max(1, dur));
    x.save(); x.translate(W / 2, 0); x.scale(z, z); x.translate(-W / 2, 0); d.drawFull(); x.restore();
    const g = x.createLinearGradient(0, 0, 0, H * 0.28); g.addColorStop(0, 'rgba(8,28,27,.28)'); g.addColorStop(1, 'rgba(8,28,27,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H * 0.28);
    if (b.kind === 'cross') { const ws = b.words; bigWords(x, ws, t, W / 2, 0, W * 0.9, 88 * u, { lines: 2, all: true, top: H * 0.035 }); }
    else if (/hook/.test(b.kind)) { bigWords(x, b.words, t, W / 2, 0, W * 0.9, 74 * u, { lines: 2, instant: true, all: true, top: H * 0.035 }); nocap = true; }
    else bigWords(x, b.words, t, W / 2, 0, W * 0.9, 92 * u, { lines: 2, max: 3, top: H * 0.035 });
    const ICON = Object.fromEntries(SERV.map(s => [s[1], s[2]]));
    const ic = CT[b.kind] && !(b.kind === 'card' && b.servs.length > 1) ? CT[b.kind](b, dur).slice(0, 6) : b.kind === 'hub' ? b.servSeen.slice(0, 6).map((l, k) => ({ label: l, icon: ICON[l] || 'star', t: b.t0 + 0.2 + k * Math.min(0.45, (dur - 0.6) / 6) })) : (b.servs.length ? b.servs : b.icons).slice(0, 4);
    ic.forEach((o, k) => { const left = k % 2 === 0, cx = left ? W * 0.14 : W * 0.86, cy = H * (ic.length > 4 ? 0.30 + Math.floor(k / 2) * 0.115 : 0.36 + Math.floor(k / 2) * 0.135) + Math.sin(t * 2 + k) * 4 * u;
      const p = (t - o.t + 0.08) / 0.35; if (p <= 0) return; x.save(); x.translate((left ? -1 : 1) * (1 - eOut(p)) * W * 0.3, 0); tile(x, cx, cy, (ic.length > 4 ? 104 : 120) * u, o.icon, o.label, t - o.t < 1.2); x.restore(); });
    capY = 0.665;
  } else {
    // prim-plan: fața aproape, cuvântul mare jos, fără subtitrare dublată
    const z = 1.55 + 0.08 * (lt / Math.max(1, dur));
    x.save(); x.translate(W / 2, H * 0.40); x.scale(z, z); x.translate(-W / 2, -H * 0.33); d.drawFull(); x.restore();
    const g = x.createLinearGradient(0, H * 0.55, 0, H); g.addColorStop(0, 'rgba(8,28,27,0)'); g.addColorStop(1, 'rgba(8,28,27,.85)'); x.fillStyle = g; x.fillRect(0, H * 0.55, W, H * 0.45);
    bigWords(x, b.words, t, W / 2, H * 0.68, W * 0.9, (/hook/.test(b.kind) ? 90 : 110) * u, { lines: /hook/.test(b.kind) ? 2 : 3, band: b.kind === 'question', all: /hook|question/.test(b.kind), instant: /hook/.test(b.kind) });
    nocap = true;
  }
  // tranziția între lumi: banda coral pe diagonală
  if (i > 0) slice(x, W, H, lt / 0.34 + 0.5);
  if (i + 1 < B.length && b.t1 - t < 0.17) slice(x, W, H, 0.5 - (b.t1 - t) / 0.34);
  return { capY, title: false, nocap };
}
