// Rețetele de regie stabilite cu Marian (fișa de stil RESET din 25.12.2026, stilul v3 aprobat pe 16.12,
// formatul Dirijor din 12.12) și scenele desenate în cod pe care le folosesc.
import { ICONS, LEXICON, METAPHORS } from './lexicon.js';
import { ICONS_AI, LEXICON_AI } from './lexicon_ai.js';
const ICO = { ...ICONS, ...ICONS_AI };

export const PRESETS = {
  reset: {
    name: 'RESET · Raluca',
    colors: { bg: '#F6F1EB', text: '#2A211D', accent: '#D6C2A1', strong: '#6E1F28', onStrong: '#F6F1EB' },
    caption: { color: '#F6F1EB', spoken: '#D6C2A1', kwBg: '#6E1F28', kwColor: '#F6F1EB', y: 0.6, maxWords: 4 },
    zooms: [[1.0, 1.03], [1.035, 1.005]], // punch-in ușor alternat la fiecare tăietură
    maxShot: 6, pace: 'calm', music: 0.35, look: 'none',
    progress: true, chapters: true, metaphor: true, steps: true, facts: true,
    concepts: { gap: 5, max: 5, dur: 1.2 },
    endDur: 3.5, cta: 'Trimite-l unei prietene care are nevoie să audă asta', save: 'Salvează',
  },
  // Rețeta de bază Dirijor: ce a mers pe ambele proiecte (tăieturi strânse, dublele, punch-in alternat,
  // scene pe cuvintele rostite, cuvântul uriaș, subtitrare cinetică cuvânt cu cuvânt), în culorile Dirijor.
  dirijor: {
    name: 'Dirijor · Marian',
    colors: { bg: '#FFFFFF', text: '#0F4C4A', accent: '#CFE7DF', strong: '#FF6B4A', onStrong: '#FFFFFF' },
    caption: { color: '#FFFFFF', spoken: '#FF6B4A', kwBg: '#0F4C4A', kwColor: '#FFFFFF', y: 0.64, maxWords: 4, kinetic: true },
    zooms: [[1.0, 1.06], [1.14, 1.1]],
    maxShot: 3.5, pace: 'rapid', music: 0.25, look: 'clar',
    progress: true, chapters: false, metaphor: false, steps: true, facts: true,
    concepts: { gap: 3.5, max: 10, dur: 1.2 }, kw: { every: 3.5, dur: 1.0 },
    // imaginea pe fiecare idee: cartonaș peste filmare, fotografie reală pe jumătate de ecran,
    // obiectul pe ecran plin. Omul rămâne în cadru cea mai mare parte; pe fiecare idee numită apare ceva nou.
    stepsStyle: 'coins', kwStyle: 'pill', conceptStyle: 'flow', phone: { every: 13, dur: 2.2 }, fill: { every: 3.0 },
    lexicon: 'ai', visuals: { every: 0.5, card: 1.6, photo: 2.2, full: 1.1, fullGap: 7, again: 10 },
    endDur: 3.5, cta: 'Fă diagnosticul gratuit de 2 minute pe dirijorai.com', save: 'dirijorai.com',
  },
};

export const norm = w => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9% ]/g, '');

// ---------------- Planificarea scenelor pe cuvintele rostite ----------------
const ORD = [
  [1, ['primul', 'prima', 'intai', 'unu']],
  [2, ['al doilea', 'a doua', 'doi']],
  [3, ['al treilea', 'a treia', 'trei']],
  [4, ['al patrulea', 'a patra', 'patru']],
  [5, ['al cincilea', 'a cincea', 'cinci']],
];
const SKIP = new Set(['pas', 'pasul', 'este', 'e', 'lucru', 'lucrul', 'si', 'ca', 'sa', 'tau', 'ta', 'care', 'de', 'la', 'in', 'pe', 'cu']);
const STOP = new Set(['care', 'pentru', 'despre', 'atunci', 'foarte', 'acesta', 'aceasta', 'pentru', 'fiindca', 'deoarece', 'doar', 'chiar', 'acum', 'dupa', 'inainte', 'atat', 'acolo', 'cand']);

function matchConcept(n, raw = '', lex = LEXICON) {
  for (const [k, c] of Object.entries(lex)) {
    if ((c.exact || []).some(e => e === e.toUpperCase() && /[A-Z]/.test(e) ? raw.replace(/[^\p{L}]/gu, '') === e : n === e)) return k;
    if ((c.match || []).some(m => m.length >= 4 && n.startsWith(m))) return k;
  }
  return null;
}

function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

// words: [{w, t}] pe timeline; sentences: [{text, s, e}]
export function planScenes(presetId, T, words, sentences, opts = {}) {
  const P = PRESETS[presetId];
  if (!P) return [];
  const ED = Math.min(P.endDur, Math.max(2, T * 0.15)); // finalul nu mănâncă un clip scurt
  const scenes = [];
  const busy = [];
  const free = (a, b) => busy.every(([x, y]) => b <= x || a >= y);
  const id = () => 's' + Math.random().toString(36).slice(2, 9);
  const nw = words.map(w => ({ ...w, n: norm(w.w) }));

  if (P.progress) scenes.push({ id: id(), type: 'progress', start: 0, end: T });

  // cârligul: fraza de deschidere, identică cu vocea, sus, în primele 3 s
  const hookText = (opts.title || (sentences[0] && sentences[0].text) || '').trim();
  if (hookText) {
    const he = Math.min(3.2, Math.max(2, sentences[0] ? sentences[0].e : 3));
    scenes.push({ id: id(), type: 'hook', start: 0, end: he, text: shortHook(hookText, !!opts.title), persist: T >= 40 });
  }
  // finalul: o singură acțiune
  if (T >= 8) {
    const s = T - ED;
    scenes.push({ id: id(), type: 'end', start: s, end: T, cta: opts.cta || P.cta, save: P.save });
    busy.push([s - 0.5, T]);
  }
  busy.push([0, 3.2]);

  // pașii spuși pe rând
  let stepsScene = null;
  if (P.steps) {
    const hits = [];
    let want = 1;
    for (let i = 0; i < nw.length && want <= 5; i++) {
      const two = nw[i].n + ' ' + (nw[i + 1] ? nw[i + 1].n : '');
      const pair = ORD.find(([n]) => n === want);
      if (!pair) break;
      const forms = pair[1].filter(f => want === 1 || !['doi', 'trei', 'patru', 'cinci'].includes(f) || (nw[i - 1] && /^pas/.test(nw[i - 1].n)));
      const f = forms.find(f => (f.includes(' ') ? two === f : nw[i].n === f));
      if (f) {
        const j = i + (f.includes(' ') ? 2 : 1);
        const lab = nw.slice(j, j + 6).map(x => x.w.replace(/[.,!?;:„"”]/g, '')).filter((x, k) => !SKIP.has(norm(x)) || k > 2).slice(0, 3).join(' ');
        hits.push({ n: want, t: nw[i].t, label: cap(lab) || `Pasul ${want}` });
        want++;
      }
    }
    if (hits.length >= 2) {
      const s = Math.max(3.3, hits[0].t - 0.15), e = Math.min(hits[hits.length - 1].t + 3, T - ED - 0.5, s + 16);
      if (e - s > 2) {
        stepsScene = { id: id(), type: 'steps', start: s, end: e, items: hits.map(h => ({ label: h.label, t: h.t })) };
        scenes.push(stepsScene); busy.push([s - 0.5, e + 0.5]);
      }
    }
  }
  // faptele cu cifre: ecran împărțit, sus cifra, jos fața
  if (P.facts) {
    let n = 0;
    for (const se of sentences) {
      if (n >= 3) break;
      const m = se.text.match(/(\d+[.,]?\d*)\s*(%|de\s+)?\s*([\p{L}]+(?:\s+[\p{L}]+)?)?/u);
      if (!m) continue;
      const s = se.s, e = Math.min(se.s + 4.5, se.e + 0.3);
      if (e - s < 2 || !free(s, e)) continue;
      const label = (m[3] || '').split(/\s+/).filter(x => !SKIP.has(norm(x))).slice(0, 2).join(' ');
      scenes.push({ id: id(), type: 'fact', start: s, end: e, value: m[1] + (m[2] === '%' ? '%' : ''), label: cap(label) });
      busy.push([s - 0.5, e + 0.5]); n++;
    }
  }
  // imaginile pe idei (Dirijor): pe fiecare lucru numit, un cartonaș, o fotografie reală sau obiectul pe tot ecranul
  if (P.visuals) {
    const own = {};
    Object.entries(opts.myWords || {}).forEach(([w, q]) => { const n = norm(w); if (n.length >= 3) own['my:' + n] = { match: n.length >= 4 ? [n] : [], exact: [n], icon: 'sparkles', label: w.charAt(0).toUpperCase() + w.slice(1), photo: q || w }; });
    const V = P.visuals, LX = { ...own, ...(P.lexicon === 'ai' ? { ...LEXICON_AI, ...LEXICON } : LEXICON) };
    const CYCLE = ['photo', 'card', 'photo', 'full', 'card', 'photo', 'card'];
    let last = 3.0, lastFull = -99, ci = 0;
    const seen = {};
    for (const w of nw) {
      const k = matchConcept(w.n, w.w, LX);
      if (!k) continue;
      const c = LX[k], s = w.t - 0.08;
      if (s - last < V.every || (seen[k] && s - seen[k] < V.again)) continue;
      let type = CYCLE[ci % CYCLE.length];
      if (type === 'photo' && !c.photo) type = 'card';
      if (type === 'full' && s - lastFull < V.fullGap) type = 'card';
      const d = type === 'photo' ? V.photo : type === 'full' ? V.full : V.card;
      if (!free(s, s + d) || s + d > T - ED - 0.3) continue;
      const sc = { id: id(), type: type === 'full' ? 'concept' : type, start: s, end: s + d, icon: c.icon, label: c.label, key: k };
      if (type === 'photo') sc.query = c.photo;
      scenes.push(sc); busy.push([s - 0.2, s + d + 0.2]);
      last = s + d; seen[k] = s; ci++;
      if (type === 'full') lastFull = s;
    }
  }
  // tăietura pe obiect: lucrul numit pe tot ecranul, vocea continuă
  if (!P.visuals) {
    let last = -99, n = 0;
    const lastSeen = {};
    for (const w of nw) {
      if (n >= P.concepts.max) break;
      const k = matchConcept(w.n);
      if (!k) continue;
      const s = w.t - 0.05, e = s + P.concepts.dur;
      if (s - last < P.concepts.gap || (lastSeen[k] && s - lastSeen[k] < 15) || !free(s, e) || e > T - ED - 0.3) continue;
      const c = LEXICON[k];
      scenes.push({ id: id(), type: 'concept', start: s, end: e, icon: c.icon, label: c.label });
      busy.push([s - 0.3, e + 0.3]); last = s; lastSeen[k] = s; n++;
    }
  }
  // cuvântul uriaș: ca nimic să nu stea pe loc, în golurile lungi dintre scene apare cuvântul-cheie al frazei
  if (P.kw) {
    const ends = () => busy.map(b => b[1]).sort((x, y) => x - y);
    for (const se of sentences) {
      const ws = nw.filter(w => w.t >= se.s - 0.05 && w.t < se.e);
      const ki = keywordIndex(ws.map(w => w.w));
      if (ki < 0) continue;
      const w = ws[ki], st = w.t - 0.05, en = st + P.kw.dur;
      const lastEnd = Math.max(3.2, ...ends().filter(e => e <= st));
      if (st - lastEnd < P.kw.every || !free(st, en) || en > T - ED - 0.3) continue;
      scenes.push({ id: id(), type: 'kw', start: st, end: en, label: w.w.replace(/[.,!?;:„"”]/g, '').toUpperCase() });
      busy.push([st - 0.2, en + 0.2]);
    }
  }
  // telefonul: filmarea se strânge într-un telefon pe fundal închis, pe o frază de accent
  if (P.phone) {
    let last = 3.2;
    for (const se of sentences) {
      const st = se.s, en = Math.min(se.e, st + P.phone.dur);
      if (st - last < P.phone.every || en - st < 1.4 || !free(st - 0.1, en + 0.1) || en > T - ED - 0.3) continue;
      scenes.push({ id: id(), type: 'phone', start: st, end: en });
      busy.push([st - 0.3, en + 0.3]); last = en;
    }
  }
  // nimic nu stă pe loc mai mult de 3 s: unde nu s-a numit nimic, aleg singur ce arăt, prin rotație,
  // ca să nu iasă același șablon: replica într-un balon, cuvântul în capsulă, telefonul, cuvântul uriaș
  if (P.fill) {
    const VT = new Set(['card', 'photo', 'concept', 'fact', 'steps', 'kw', 'phone', 'quote']);
    const ROT = ['quote', 'kw', 'quote', 'phone', 'quote', 'kw'];
    const DUR = { quote: 1.9, kw: 1.1, phone: 1.8 };
    const every = P.fill.every, stop = T - ED - 0.4;
    let r = 0, t = 3.2, lastStart = 3.2 - every + 0.6, guard = 0;
    while (t < stop && guard++ < 400) {
      const ev = scenes.filter(x => VT.has(x.type)).sort((a, b) => a.start - b.start);
      const on = ev.find(x => x.start <= t + 0.01 && x.end > t);
      if (on) { lastStart = on.start; t = on.end; continue; }
      const nx = ev.find(x => x.start > t);
      const ns = nx ? nx.start : stop;
      if (ns - lastStart <= every + 0.3) { t = ns; if (!nx) break; continue; }
      const target = Math.max(t + 0.25, lastStart + every - 0.4);
      const cand = nw.filter(w => w.t >= target - 0.3 && w.t <= target + 1.0 && w.t + 1.0 < ns && w.n.length >= 3 && !SKIP.has(w.n));
      if (!cand.length) { lastStart = Math.min(target, ns) - every + 0.5; t = Math.min(target + 0.5, ns); if (t >= ns && !nx) break; continue; }
      const pool = cand.filter(x => !/[-']/.test(x.n)), use = pool.length ? pool : cand;
      const ki = keywordIndex(use.map(x => x.w));
      const w = ki >= 0 ? use[ki] : use.sort((a, b) => b.n.length - a.n.length)[0];
      let type = ROT[r % ROT.length];
      if (type === 'phone' && scenes.some(x => x.type === 'phone' && Math.abs(x.start - w.t) < 10)) type = 'quote';
      const se = sentences.find(x => w.t >= x.s - 0.05 && w.t <= x.e + 0.05);
      if (type === 'phone' && (!P.phone)) type = 'quote';
      let d = Math.min(DUR[type], ns - 0.2 - (w.t - 0.05));
      if (d < 0.8) { t = ns; continue; }
      const st = w.t - 0.05, sc = { id: id(), type, start: st, end: st + d, fill: true };
      const clean = x => x.replace(/[.,!?;:„"”()]/g, '');
      if (type === 'kw') sc.label = clean(w.w).toUpperCase();
      if (type === 'quote') {
        const ws = se ? nw.filter(x => x.t >= w.t - 1.2 && x.t <= se.e + 0.05) : [w];
        const i0 = Math.max(0, ws.indexOf(w) - 2), seg = ws.slice(i0, i0 + 6);
        sc.text = seg.map(x => clean(x.w)).join(' '); sc.key = clean(w.w); sc.label = clean(w.w);
      }
      scenes.push(sc); busy.push([st - 0.1, st + d + 0.1]);
      lastStart = st; t = st + d; r++;
    }
  }
  // capitolele, pe monolog fără pași
  if (P.chapters && T >= 38 && !stepsScene && sentences.length >= 3) {
    const near = x => sentences.reduce((b, se) => Math.abs(se.s - x) < Math.abs(b - x) ? se.s : b, x);
    scenes.push({ id: id(), type: 'chapters', start: 0, end: T - ED, marks: [{ t: 0, label: 'CE SIMȚI' }, { t: near(T / 3), label: 'DE CE' }, { t: near(2 * T / 3), label: 'CE FACI AZI' }] });
  }
  // metafora care ține tot clipul (bateria care se golește etc.)
  if (P.metaphor) {
    let best = null, bc = 1;
    for (const [k, m] of Object.entries(METAPHORS)) {
      const c = nw.filter(w => m.match.some(x => x.trim().length >= 3 && w.n.startsWith(x.trim()))).length;
      if (c > bc && m.icons.length) { best = k; bc = c; }
    }
    if (best) scenes.push({ id: id(), type: 'metaphor', start: 3.2, end: T - ED, icons: METAPHORS[best].icons });
  }
  return scenes;
}

// ---------------- Desenarea scenelor ----------------
const ease = p => p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FONT = (w, px) => `${w} ${px}px Montserrat, "Helvetica Neue", Roboto, Arial, sans-serif`;
const SERIF = px => `600 ${px}px "Cormorant Garamond", Georgia, "Times New Roman", serif`;

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function icon(ctx, name, cx, cy, size, color, lw = 2) {
  const paths = ICO[name];
  if (!paths) return;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const d of paths) { try { ctx.stroke(new Path2D(d)); } catch (e) {} }
  ctx.restore();
}
function wrap(ctx, text, maxW) {
  const words = text.split(/\s+/).filter(Boolean), lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
function textBlock(ctx, text, cx, cy, maxW, lh) {
  const lines = wrap(ctx, text, maxW);
  lines.forEach((l, i) => ctx.fillText(l, cx, cy + (i - (lines.length - 1) / 2) * lh));
  return lines.length;
}
const appear = (t, s, d = 0.35) => ease(clamp((t - s) / d, 0, 1));

// Ce layout cere momentul t: 'full' (scena ia ecranul), 'split' (sus scena, jos fața) sau null
export function layoutAt(scenes, t, presetId) {
  const P = PRESETS[presetId] || {};
  for (const s of scenes) {
    if (t < s.start || t >= s.end) continue;
    if (s.type === 'steps' && P.stepsStyle === 'coins') continue;
    if (s.type === 'concept' && P.conceptStyle === 'flow') return { mode: 'full', scene: s, dark: true };
    if (s.type === 'kw' && P.kwStyle === 'pill') return { mode: 'full', scene: s, dark: true, nocap: true };
    if (s.type === 'phone') return { mode: 'phone', scene: s };
    if (s.type === 'steps' || s.type === 'concept' || s.type === 'end') return { mode: 'full', scene: s };
    if (s.type === 'fact') return { mode: 'split', scene: s };
    if (s.type === 'photo' && s.mediaId) return { mode: 'split', scene: s };
    if (s.type === 'kw') return { mode: 'kw', scene: s };
  }
  return null;
}

// Fundalul și conținutul scenelor mari. drawMain(x,y,w,h,round) desenează filmarea în zona dată.
export function drawBigScene(ctx, W, H, t, presetId, L, drawMain, getImg = () => null) {
  const P = PRESETS[presetId] || PRESETS.reset;
  const C = P.colors, s = L.scene, u = Math.min(W, H * 0.5625);
  const a = Math.min(appear(t, s.start, 0.3), clamp((s.end - t) / 0.25, 0, 1));
  ctx.save();
  if (s.type === 'end') {
    ctx.fillStyle = C.strong; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = appear(t, s.start, 0.5);
    const r = u * 0.2, cy = H * 0.36;
    ctx.save(); ctx.beginPath(); ctx.arc(W / 2, cy, r, 0, Math.PI * 2); ctx.clip();
    drawMain(W / 2 - r * 1.6, cy - r * 1.6, r * 3.2, r * 3.2);
    ctx.restore();
    ctx.lineWidth = u * 0.012; ctx.strokeStyle = C.accent; ctx.beginPath(); ctx.arc(W / 2, cy, r + u * 0.012, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = C.onStrong; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = FONT(800, u * 0.068);
    textBlock(ctx, s.cta, W / 2, H * 0.6, W * 0.8, u * 0.085);
    if (s.save) {
      ctx.font = FONT(700, u * 0.04);
      const tw = ctx.measureText(s.save).width + u * 0.08;
      ctx.strokeStyle = C.accent; ctx.lineWidth = u * 0.005; rr(ctx, W / 2 - tw / 2, H * 0.76 - u * 0.04, tw, u * 0.08, u * 0.04); ctx.stroke();
      ctx.fillStyle = C.accent; ctx.fillText(s.save, W / 2, H * 0.76);
    }
    ctx.restore();
    return;
  }
  if (s.type === 'kw' && P.kwStyle !== 'pill') {
    // filmarea rămâne, întunecată în culoarea brandului; cuvântul uriaș intră peste ea
    ctx.globalAlpha = 0.78 * a; ctx.fillStyle = C.text; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = a;
    const p = appear(t, s.start, 0.25), sc = 1.25 - 0.25 * p;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let fs = u * 0.2;
    ctx.font = FONT(900, fs);
    const tw = ctx.measureText(s.label).width;
    if (tw > W * 0.86) { fs *= W * 0.86 / tw; ctx.font = FONT(900, fs); }
    ctx.save(); ctx.translate(W / 2, H * 0.45); ctx.scale(sc, sc);
    ctx.fillStyle = '#FFFFFF'; ctx.fillText(s.label, 0, 0);
    ctx.restore();
    const lw = Math.min(W * 0.86, ctx.measureText(s.label).width) * appear(t, s.start + 0.1, 0.35);
    ctx.fillStyle = C.strong; ctx.fillRect(W / 2 - lw / 2, H * 0.45 + fs * 0.62, lw, u * 0.018);
    ctx.restore();
    return;
  }
  const DK = '#071312';
  if (s.type === 'phone') {
    // filmarea intră într-un telefon, pe fundal închis
    const p = appear(t, s.start, 0.35) * clamp((s.end - t) / 0.3, 0, 1);
    ctx.fillStyle = DK; ctx.fillRect(0, 0, W, H);
    const pw = W * (1 - 0.36 * p), ph = H * (1 - 0.3 * p), px = (W - pw) / 2, py = (H - ph) / 2, r = u * 0.07 * p;
    ctx.save(); rr(ctx, px, py, pw, ph, r); ctx.clip(); drawMain(px, py, pw, ph); ctx.restore();
    ctx.globalAlpha = p; ctx.strokeStyle = '#D9DEDD'; ctx.lineWidth = u * 0.012; rr(ctx, px, py, pw, ph, r); ctx.stroke();
    ctx.fillStyle = '#000'; rr(ctx, W / 2 - u * 0.09, py + u * 0.025, u * 0.18, u * 0.04, u * 0.02); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.8)'; rr(ctx, W / 2 - u * 0.12, py + ph - u * 0.03, u * 0.24, u * 0.008, u * 0.004); ctx.fill();
    ctx.restore();
    return;
  }
  if (s.type === 'kw' && P.kwStyle === 'pill') {
    // cuvântul-cheie într-o capsulă luminoasă, scris literă cu literă
    ctx.fillStyle = DK; ctx.fillRect(0, 0, W, H);
    const txt = s.label.charAt(0) + s.label.slice(1).toLowerCase();
    const k = clamp((t - s.start - 0.1) / 0.45, 0, 1), shown = txt.slice(0, Math.ceil(txt.length * k));
    ctx.font = FONT(800, u * 0.085); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = Math.max(ctx.measureText(txt).width + u * 0.16, W * 0.55), th = u * 0.15;
    ctx.globalAlpha = a; ctx.translate(W / 2, H * 0.45);
    ctx.shadowColor = C.strong; ctx.shadowBlur = u * 0.08;
    ctx.fillStyle = '#140B08'; rr(ctx, -tw / 2, -th / 2, tw, th, th / 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = C.strong; ctx.lineWidth = u * 0.012; rr(ctx, -tw / 2, -th / 2, tw, th, th / 2); ctx.stroke();
    ctx.fillStyle = '#FFF4EC'; ctx.fillText(shown, 0, u * 0.005);
    ctx.restore();
    return;
  }
  if (s.type === 'concept' && P.conceptStyle === 'flow') {
    // schema luminoasă: oameni și săgeți care curg spre ideea numită
    ctx.fillStyle = DK; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = a;
    const tx = W * 0.72, ty = H * 0.45, prog = clamp((t - s.start) / Math.max(0.6, s.end - s.start - 0.2), 0, 1);
    const seed = n => { const x = Math.sin(n * 91.7 + s.start * 13.1) * 43758.5; return x - Math.floor(x); };
    ctx.lineWidth = u * 0.004; ctx.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const sx = W * 0.08 + seed(i) * W * 0.22, sy = H * 0.28 + seed(i + 20) * H * 0.34;
      const c1x = sx + W * 0.2, c1y = sy + (seed(i + 40) - 0.5) * H * 0.25, c2x = tx - W * 0.2, c2y = ty + (seed(i + 60) - 0.5) * H * 0.12;
      const q = clamp(prog * 1.6 - i * 0.05, 0, 1);
      ctx.strokeStyle = `rgba(255,140,90,${0.35 + 0.4 * seed(i + 80)})`; ctx.shadowColor = C.strong; ctx.shadowBlur = u * 0.02;
      ctx.beginPath(); const N = 24;
      for (let k = 0; k <= N * q; k++) { const v = k / N, m = 1 - v; const x = m * m * m * sx + 3 * m * m * v * c1x + 3 * m * v * v * c2x + v * v * v * (tx - u * 0.1); const y = m * m * m * sy + 3 * m * m * v * c1y + 3 * m * v * v * c2y + v * v * v * ty; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.stroke(); ctx.shadowBlur = 0;
      icon(ctx, 'user', sx, sy, u * 0.05, '#FFB38A', 2.4);
    }
    const pp = appear(t, s.start + 0.2, 0.4);
    ctx.save(); ctx.translate(tx, ty); ctx.scale(0.7 + 0.3 * pp, 0.7 + 0.3 * pp);
    ctx.shadowColor = C.strong; ctx.shadowBlur = u * 0.07; ctx.strokeStyle = C.strong; ctx.lineWidth = u * 0.008; ctx.fillStyle = '#1A0F0B';
    rr(ctx, -u * 0.11, -u * 0.11, u * 0.22, u * 0.22, u * 0.04); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
    icon(ctx, s.icon, 0, 0, u * 0.13, '#FFB38A', 2);
    ctx.fillStyle = '#FFD9C4'; ctx.font = FONT(700, u * 0.045); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s.label, 0, -u * 0.17);
    ctx.restore(); ctx.restore();
    return;
  }
  if (s.type === 'photo') {
    // sus fotografia reală (cu o apropiere lentă), jos fața; eticheta stă pe linia dintre ele
    drawMain(0, H / 2, W, H / 2);
    const img = getImg(s.mediaId);
    ctx.globalAlpha = a;
    if (img) {
      const p = clamp((t - s.start) / (s.end - s.start), 0, 1), z = 1.04 + 0.08 * p;
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      const sc = Math.max(W / iw, (H / 2) / ih) * z;
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H / 2); ctx.clip();
      ctx.drawImage(img, W / 2 - iw * sc / 2 + (p - 0.5) * u * 0.03, H / 4 - ih * sc / 2, iw * sc, ih * sc);
      ctx.restore();
    } else { ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H / 2); }
    ctx.fillStyle = C.strong; ctx.fillRect(0, H / 2 - u * 0.004, W * appear(t, s.start, 0.5), u * 0.008);
    if (s.label) {
      const p = appear(t, s.start + 0.1, 0.35);
      ctx.font = FONT(800, u * 0.06); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const tw = ctx.measureText(s.label).width + u * 0.08, th = u * 0.09;
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(0.8 + 0.2 * p, 0.8 + 0.2 * p); ctx.globalAlpha = a * p;
      ctx.fillStyle = C.text; rr(ctx, -tw / 2, -th / 2, tw, th, th / 2); ctx.fill();
      ctx.fillStyle = '#FFFFFF'; ctx.fillText(s.label, 0, u * 0.003);
      ctx.restore();
    }
    if (s.credit) {
      ctx.globalAlpha = a * 0.8; ctx.font = FONT(500, u * 0.02); ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(0,0,0,.45)'; const cw = ctx.measureText(s.credit).width + u * 0.02;
      ctx.fillRect(W - cw - u * 0.01, H / 2 - u * 0.05, cw, u * 0.03);
      ctx.fillStyle = '#FFFFFF'; ctx.fillText(s.credit, W - u * 0.02, H / 2 - u * 0.023);
    }
    ctx.restore();
    return;
  }
  if (s.type === 'fact') {
    // jos fața, sus ideea
    drawMain(0, H / 2, W, H / 2);
    ctx.globalAlpha = a;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H / 2);
    ctx.fillStyle = C.accent; ctx.fillRect(W * 0.1, H / 2 - u * 0.006, W * 0.8 * appear(t, s.start, 0.6), u * 0.006);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const pop = 0.85 + 0.15 * appear(t, s.start, 0.4);
    ctx.save(); ctx.translate(W / 2, H * 0.21); ctx.scale(pop, pop);
    ctx.fillStyle = C.strong; ctx.font = FONT(800, u * 0.26); ctx.fillText(countUp(s.value, t, s.start), 0, 0);
    ctx.restore();
    ctx.fillStyle = C.text; ctx.font = FONT(700, u * 0.065);
    if (s.label) textBlock(ctx, s.label, W / 2, H * 0.37, W * 0.8, u * 0.08);
    ctx.restore();
    return;
  }
  ctx.globalAlpha = a;
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  if (s.type === 'concept') {
    const z = 1 + 0.05 * clamp((t - s.start) / (s.end - s.start), 0, 1);
    ctx.translate(W / 2, H * 0.45); ctx.scale(z, z); ctx.translate(-W / 2, -H * 0.45);
    ctx.fillStyle = C.accent; ctx.beginPath(); ctx.arc(W / 2, H * 0.4, u * 0.25, 0, Math.PI * 2); ctx.globalAlpha = a * 0.35; ctx.fill(); ctx.globalAlpha = a;
    icon(ctx, s.icon, W / 2, H * 0.4, u * 0.3, C.text, 1.6);
    ctx.fillStyle = C.text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = FONT(800, u * 0.08);
    ctx.fillText(s.label, W / 2, H * 0.58);
  }
  if (s.type === 'steps') {
    const n = s.items.length, gap = Math.min(H * 0.13, H * 0.6 / n), top = H * 0.44 - gap * n / 2;
    s.items.forEach((it, i) => {
      const p = appear(t, it.t, 0.4);
      if (p <= 0) return;
      const active = t >= it.t && (i === n - 1 || t < s.items[i + 1].t);
      const y = top + gap * i + gap / 2, x0 = W * 0.12;
      ctx.globalAlpha = a * p;
      ctx.save(); ctx.translate((1 - p) * -u * 0.08, 0);
      ctx.fillStyle = active ? C.strong : C.accent;
      ctx.beginPath(); ctx.arc(x0 + u * 0.06, y, u * 0.06, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = active ? C.onStrong : C.text; ctx.font = FONT(800, u * 0.06); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), x0 + u * 0.06, y + u * 0.004);
      ctx.fillStyle = C.text; ctx.globalAlpha = a * p * (active ? 1 : 0.55); ctx.textAlign = 'left';
      ctx.font = FONT(active ? 800 : 600, u * 0.068);
      ctx.fillText(it.label, x0 + u * 0.16, y, W * 0.7);
      ctx.restore();
    });
  }
  ctx.restore();
}

// Elementele mici care stau peste filmare: bara de progres, cârligul, capitolele, metafora
export function drawSmallScenes(ctx, W, H, t, presetId, scenes, T, big) {
  const P = PRESETS[presetId] || PRESETS.reset;
  const C = P.colors, u = Math.min(W, H * 0.5625);
  for (const s of scenes) {
    if (t < s.start || t >= s.end) continue;
    ctx.save();
    if (s.type === 'progress' && !(big && big.scene.type === 'end')) {
      ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(0, 0, W, u * 0.008);
      ctx.fillStyle = C.accent; ctx.fillRect(0, 0, W * clamp(t / T, 0, 1), u * 0.008);
    }
    if (s.type === 'hook' && !big) {
      const p = appear(t, s.start, 0.35), out = clamp((s.end - t) / 0.3, 0, 1);
      ctx.globalAlpha = p * out;
      ctx.font = FONT(800, u * 0.072);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const lines = wrap(ctx, s.text, W * 0.78), lh = u * 0.088;
      const bw = Math.max(...lines.map(l => ctx.measureText(l).width)) + u * 0.1, bh = lh * lines.length + u * 0.06;
      const y = H * 0.15;
      ctx.translate(W / 2, y); ctx.scale(0.92 + 0.08 * p, 0.92 + 0.08 * p);
      ctx.fillStyle = C.bg; rr(ctx, -bw / 2, -bh / 2, bw, bh, u * 0.03); ctx.fill();
      ctx.fillStyle = C.text;
      lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * lh));
    }
    if (s.type === 'chapters' && !big) {
      const cur = [...s.marks].reverse().find(m => t >= m.t);
      if (cur && t > 3.2) {
        ctx.globalAlpha = Math.min(1, appear(t, Math.max(cur.t, 3.2), 0.5));
        ctx.font = FONT(700, u * 0.035); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        const tw = ctx.measureText(cur.label).width + u * 0.05;
        ctx.fillStyle = C.bg; rr(ctx, W * 0.06, u * 0.04, tw, u * 0.06, u * 0.03); ctx.fill();
        ctx.fillStyle = C.strong; ctx.fillText(cur.label, W * 0.06 + u * 0.025, u * 0.07);
      }
    }
    if (s.type === 'quote' && !big) {
      // replica într-un balon alb deasupra capului, cuvântul important colorat
      const p = clamp((t - s.start) / 0.3, 0, 1), sp = p >= 1 ? 1 : 1 - Math.cos(p * Math.PI * 2) * Math.exp(-p * 6);
      const out = clamp((s.end - t) / 0.2, 0, 1);
      ctx.globalAlpha = Math.min(1, p * 3) * out;
      ctx.font = FONT(800, u * 0.05);
      const words = s.text.split(' '), sw = ctx.measureText(' ').width, wl = words.map(x => ctx.measureText(x).width);
      const tw = wl.reduce((a, b) => a + b, 0) + sw * (words.length - 1), bw = Math.min(W * 0.9, tw + u * 0.08), bh = u * 0.09, cx = W / 2, cy = H * 0.15;
      const sc = Math.min(1, (W * 0.9 - u * 0.08) / tw);
      ctx.translate(cx, cy); ctx.scale(sp, sp);
      ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = u * 0.03; ctx.fillStyle = '#FFFFFF';
      rr(ctx, -bw / 2, -bh / 2, bw, bh, u * 0.02); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-u * 0.025, bh / 2 - 1); ctx.lineTo(0, bh / 2 + u * 0.03); ctx.lineTo(u * 0.025, bh / 2 - 1); ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.scale(sc, sc); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      let x = -tw / 2;
      words.forEach((wd, i) => { ctx.fillStyle = wd === s.key ? C.strong : C.text; ctx.fillText(wd, x, u * 0.003); x += wl[i] + sw; });
    }
    if (s.type === 'steps' && P.stepsStyle === 'coins' && !big) {
      // monedele numerotate care sar peste vorbitor, pe rând, când spui pașii
      s.items.forEach((it, i) => {
        const p = clamp((t - it.t) / 0.45, 0, 1); if (p <= 0) return;
        const spring = p >= 1 ? 1 : 1 - Math.cos(p * Math.PI * 2.4) * Math.exp(-p * 5);
        const n = s.items.length, cx = W * (0.22 + 0.56 * (n === 1 ? 0.5 : i / (n - 1))), cy = H * (0.52 + (i % 2) * 0.07), r = u * 0.085;
        ctx.save(); ctx.translate(cx, cy); ctx.scale(spring, spring); ctx.globalAlpha = Math.min(1, p * 3) * clamp((s.end - t) / 0.3, 0, 1);
        const g = ctx.createLinearGradient(-r, -r, r, r); g.addColorStop(0, '#FFC4A8'); g.addColorStop(0.5, C.strong); g.addColorStop(1, '#B3432A');
        ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = u * 0.03; ctx.shadowOffsetY = u * 0.01;
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.shadowColor = 'transparent';
        ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = u * 0.008; ctx.beginPath(); ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#FFFFFF'; ctx.font = FONT(800, r * 1.1); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), 0, r * 0.06);
        if (it.label && t < (s.items[i + 1] ? s.items[i + 1].t : s.end)) { ctx.font = FONT(800, u * 0.04); const lw = ctx.measureText(it.label).width + u * 0.05; ctx.fillStyle = C.text; rr(ctx, -lw / 2, r + u * 0.02, lw, u * 0.065, u * 0.03); ctx.fill(); ctx.fillStyle = '#FFFFFF'; ctx.fillText(it.label, 0, r + u * 0.053); }
        ctx.restore();
      });
    }
    if ((s.type === 'card' || (s.type === 'photo' && !s.mediaId)) && !big) {
      // cartonașul: sare în cadru sus, cu iconița și numele ideii; omul rămâne pe ecran
      const p = clamp((t - s.start) / 0.45, 0, 1), out = clamp((s.end - t) / 0.25, 0, 1);
      const spring = p >= 1 ? 1 : 1 - Math.cos(p * Math.PI * 2.2) * Math.exp(-p * 5.5);
      const sc = (0.55 + 0.45 * spring) * (0.9 + 0.1 * out);
      ctx.globalAlpha = Math.min(1, p * 3) * out;
      ctx.font = FONT(800, u * 0.062);
      const tw = ctx.measureText(s.label).width, bw = tw + u * 0.25, bh = u * 0.15;
      const float = Math.sin((t - s.start) * 2.4) * u * 0.006;
      ctx.translate(W / 2, H * 0.24 + float); ctx.scale(sc, sc); ctx.rotate(-0.025 * (1 - spring));
      ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = u * 0.04; ctx.shadowOffsetY = u * 0.01;
      ctx.fillStyle = C.bg; rr(ctx, -bw / 2, -bh / 2, bw, bh, u * 0.035); ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = C.strong; ctx.beginPath(); ctx.arc(-bw / 2 + u * 0.085, 0, u * 0.05, 0, Math.PI * 2); ctx.fill();
      icon(ctx, s.icon, -bw / 2 + u * 0.085, 0, u * 0.058, '#FFFFFF', 2.2);
      ctx.fillStyle = C.text; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(s.label, -bw / 2 + u * 0.16, u * 0.004);
    }
    if (s.type === 'metaphor' && !big) {
      const k = Math.min(s.icons.length - 1, Math.floor((t - s.start) / (s.end - s.start) * s.icons.length));
      ctx.globalAlpha = 0.92 * Math.min(1, appear(t, s.start, 0.6));
      const cx = W * 0.88, cy = H * 0.76, r = u * 0.065;
      ctx.fillStyle = C.bg; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      icon(ctx, s.icons[k], cx, cy, r * 1.15, C.strong, 2);
    }
    ctx.restore();
  }
  // cârligul care rămâne sus pe monologuri lungi
  const hk = scenes.find(s => s.type === 'hook' && s.persist);
  if (hk && t >= hk.end && !big) {
    const endS = scenes.find(s => s.type === 'end');
    if (!endS || t < endS.start) {
      ctx.save();
      ctx.globalAlpha = 0.9 * Math.min(1, appear(t, hk.end, 0.4));
      ctx.font = FONT(700, u * 0.034); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const txt = hk.text.length > 48 ? hk.text.slice(0, 46) + '…' : hk.text;
      const tw = ctx.measureText(txt).width + u * 0.06;
      ctx.fillStyle = C.bg; rr(ctx, W / 2 - tw / 2, H * 0.085 - u * 0.03, tw, u * 0.06, u * 0.03); ctx.fill();
      ctx.fillStyle = C.text; ctx.fillText(txt, W / 2, H * 0.085);
      ctx.restore();
    }
  }
}

// Cuvântul-cheie al unei subtitrări: cel mai lung cuvânt cu sens
export function keywordIndex(words) {
  let best = -1, bl = 5;
  words.forEach((w, i) => { const n = norm(w); if (n.length > bl && !STOP.has(n)) { best = i; bl = n.length; } });
  return best;
}

// cârligul scurt: se oprește la prima virgulă sau la 10 cuvinte (titlul scris de mână rămâne întreg)
function shortHook(t, manual) {
  if (manual) return t;
  const w = t.split(/\s+/);
  const c = w.findIndex((x, i) => i >= 3 && /[,;:.!?]$/.test(x));
  return (c >= 0 && c < 10 ? w.slice(0, c + 1) : w.slice(0, 10)).join(' ').replace(/[,;:]$/, '');
}

// cifra se numără până la valoarea spusă și aterizează pe ea în 0,7 s (nu după cuvânt)
export function countUp(v, t, t0) {
  const m = String(v).match(/^(\D*)(\d[\d.,]*)(.*)$/); if (!m) return v;
  const raw = m[2], n = parseFloat(raw.replace(/\./g, '').replace(',', '.')); if (!isFinite(n) || n < 2) return v;
  const k = clamp((t - t0) / 0.7, 0, 1); if (k >= 1) return v;
  const cur = Math.round(n * (1 - Math.pow(1 - k, 3)));
  return m[1] + (n >= 10000 ? cur.toLocaleString('ro-RO') : String(cur)) + m[3];
}
export const draw = { ease, clamp, FONT, SERIF, rr, icon, wrap, appear, countUp };
