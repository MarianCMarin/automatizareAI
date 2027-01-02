// Formatele de ecran (inspirate din clipurile de referință, în culorile Dirijor; tehnica, nu aspectul):
//  studio: sus o scenă animată cu titlul fix, jos vorbitorul, între ele cuvântul rostit;
//  lista:  vorbitorul într-un cadru rotunjit, lista ideilor numerotată în stânga, titlul sus, îndemnul jos.
import { PRESETS, draw, keywordIndex } from './styles.js';
const { ease, clamp, FONT, SERIF, rr, icon, wrap, appear, countUp } = draw;

export const FORMATS = { stiluri: 'Stiluri A–E (se schimbă la fiecare video)', dirijor: 'Dirijor (regia VSL: altă lume la 2-3 s)', harta: 'Hartă (povestea desenată pe tablă)', film: 'Film (regia de pe laptop)', clasic: 'Clasic (tu pe tot ecranul)', studio: 'Studio (sus ilustrația, jos tu)', panou: 'Panou (fraza sus, panoul ideii, tu jos)', lista: 'Listă (tu în cadru, ideile numerotate)' };
// fundalul Dirijor rămâne mereu petrol (regia de pe laptop, 15.12: maroul iese din brand); variază doar tonul, cald sau rece
const PETROL = ['#0B2A29', '#0A2430', '#12302A', '#0D2B33', '#152A26'];
const VIS = ['card', 'photo', 'concept', 'fact', 'steps', 'kw', 'quote', 'phone'];

function dots(ctx, W, H, y0, y1, color, step) {
  ctx.fillStyle = color;
  for (let y = y0 + step / 2; y < y1; y += step) for (let x = step / 2; x < W; x += step) ctx.fillRect(x, y, step * 0.08, step * 0.08);
}
const spoken = (words, t) => { let w = null; for (const x of words || []) { if (x.t <= t + 0.02) w = x; else break; } return w && t - w.t < 1.2 ? w : null; };
const clean = w => String(w || '').replace(/[.,!?;:„"”()]/g, '');

// titlul: rândul întâi drept, cuvântul-cheie în italic serif, în culoarea puternică, cu o linie dedesubt
function title(ctx, W, y, text, u, C, onDark, maxW) {
  if (!text) return y;
  const ws = text.split(/\s+/).filter(Boolean).slice(0, 9);
  const ki = Math.max(0, keywordIndex(ws));
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const fs = u * (ws.length > 6 ? 0.06 : 0.072), lh = fs * 1.18;
  const parts = ws.map((w, i) => ({ w, k: i === ki }));
  const width = p => { ctx.font = p.k ? `italic ${SERIF(fs * 1.12)}` : FONT(800, fs); return ctx.measureText(p.w + ' ').width; };
  const lines = []; let cur = [], cw = 0;
  for (const p of parts) { const pw = width(p); if (cw + pw > maxW && cur.length) { lines.push(cur); cur = []; cw = 0; } cur.push(p); cw += pw; }
  if (cur.length) lines.push(cur);
  lines.forEach((ln, li) => {
    const tw = ln.reduce((a, p) => a + width(p), 0);
    let x = (W - tw) / 2; const yy = y + li * lh;
    for (const p of ln) { width(p); ctx.fillStyle = p.k ? C.strong : (onDark ? '#FFFFFF' : C.text); ctx.fillText(p.w, x, yy); x += width(p); }
  });
  const yb = y + (lines.length - 0.35) * lh;
  ctx.fillStyle = C.strong; rr(ctx, W * 0.1, yb, W * 0.8, u * 0.008, u * 0.004); ctx.fill();
  return yb + u * 0.03;
}

function activeVisual(scenes, t) { return (scenes || []).find(s => VIS.includes(s.type) && t >= s.start && t < s.end); }

// scena din zona de sus (studio) sau din cadrul video (listă) pentru ideea care se rostește acum
function stage(ctx, s, t, cx, cy, box, u, C, getImg, onDark, sentence) {
  const a = Math.min(appear(t, s ? s.start : 0, 0.3), s ? clamp((s.end - t) / 0.2, 0, 1) : 1);
  ctx.save(); ctx.globalAlpha = a;
  const p = s ? clamp((t - s.start) / 0.5, 0, 1) : 1;
  const spring = p >= 1 ? 1 : 1 - Math.cos(p * Math.PI * 2.2) * Math.exp(-p * 5.5);
  const fg = onDark ? '#FFFFFF' : C.text;
  if (s && s.type === 'photo' && s.mediaId && getImg(s.mediaId)) {
    const img = getImg(s.mediaId), iw = img.naturalWidth, ih = img.naturalHeight;
    const bw = box * 1.2, bh = box * 0.78, z = 1.03 + 0.06 * clamp((t - s.start) / (s.end - s.start), 0, 1);
    ctx.translate(cx, cy); ctx.scale(0.85 + 0.15 * spring, 0.85 + 0.15 * spring); ctx.rotate(-0.02 * (1 - spring));
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = u * 0.05; ctx.fillStyle = '#FFFFFF'; rr(ctx, -bw / 2 - u * 0.012, -bh / 2 - u * 0.012, bw + u * 0.024, bh + u * 0.024, u * 0.03); ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.save(); rr(ctx, -bw / 2, -bh / 2, bw, bh, u * 0.022); ctx.clip();
    const sc = Math.max(bw / iw, bh / ih) * z; ctx.drawImage(img, -iw * sc / 2, -ih * sc / 2, iw * sc, ih * sc); ctx.restore();
    if (s.label) { ctx.font = FONT(800, u * 0.045); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const tw = ctx.measureText(s.label).width + u * 0.06; ctx.fillStyle = C.strong; rr(ctx, -tw / 2, bh / 2 - u * 0.02, tw, u * 0.07, u * 0.035); ctx.fill(); ctx.fillStyle = '#FFFFFF'; ctx.fillText(s.label, 0, bh / 2 + u * 0.016); }
    if (s.credit) { ctx.font = FONT(500, u * 0.017); ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillText(s.credit, bw / 2 - u * 0.01, -bh / 2 + u * 0.02); }
  } else if (s && s.type === 'fact') {
    ctx.translate(cx, cy); ctx.scale(0.7 + 0.3 * spring, 0.7 + 0.3 * spring);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = C.strong; ctx.font = FONT(800, box * 0.42); ctx.fillText(countUp(s.value, t, s.start), 0, -box * 0.08);
    ctx.fillStyle = fg; ctx.font = FONT(700, u * 0.05); if (s.label) ctx.fillText(s.label, 0, box * 0.26);
  } else if (s && s.type === 'steps') {
    const n = s.items.length, gap = Math.min(box * 0.3, box * 1.1 / n), top = cy - gap * (n - 1) / 2;
    s.items.forEach((it, i) => {
      const q = appear(t, it.t, 0.35); if (q <= 0) return;
      const act = t >= it.t && (i === n - 1 || t < s.items[i + 1].t), y = top + gap * i, x0 = cx - box * 0.65;
      ctx.globalAlpha = a * q;
      ctx.fillStyle = act ? C.strong : (onDark ? 'rgba(255,255,255,.15)' : C.accent); ctx.beginPath(); ctx.arc(x0, y, u * 0.04, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = act ? '#FFFFFF' : fg; ctx.font = FONT(800, u * 0.04); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), x0, y + u * 0.003);
      ctx.textAlign = 'left'; ctx.font = FONT(act ? 800 : 600, u * 0.05); ctx.globalAlpha = a * q * (act ? 1 : 0.6); ctx.fillStyle = fg; ctx.fillText(it.label, x0 + u * 0.07, y, box * 1.3);
    });
  } else if (s && (s.type === 'kw' || s.type === 'quote')) {
    ctx.translate(cx, cy); ctx.scale(0.6 + 0.4 * spring, 0.6 + 0.4 * spring);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = fg;
    let fs = box * 0.3; ctx.font = FONT(800, fs); while (ctx.measureText(s.label.toUpperCase()).width > box * 1.5 && fs > 10) { fs *= 0.9; ctx.font = FONT(800, fs); }
    ctx.fillText(s.label.toUpperCase(), 0, 0); ctx.fillStyle = C.strong; rr(ctx, -box * 0.3, fs * 0.6, box * 0.6 * appear(t, s.start + 0.15, 0.4), u * 0.01, u * 0.005); ctx.fill();
  } else if (s) {
    // cartonaș / obiect: dala cu iconița, care sare în cadru, și numele ideii dedesubt
    const bob = Math.sin((t - s.start) * 3) * u * 0.008;
    ctx.translate(cx, cy + bob); ctx.scale(0.5 + 0.5 * spring, 0.5 + 0.5 * spring); ctx.rotate(0.06 * (1 - spring));
    const d = box * 0.62;
    ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = u * 0.05; ctx.shadowOffsetY = u * 0.015;
    ctx.fillStyle = C.strong; rr(ctx, -d / 2, -d / 2 - box * 0.12, d, d, d * 0.22); ctx.fill(); ctx.shadowColor = 'transparent';
    icon(ctx, s.icon, 0, -box * 0.12, d * 0.58, '#FFFFFF', 1.8);
    ctx.fillStyle = fg; ctx.font = FONT(800, u * 0.055); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s.label, 0, d / 2 + u * 0.02);
  } else {
    // între idei: caseta în care se scrie fraza spusă, ca o cerere către un asistent AI
    const bw = box * 1.45, bh = box * 0.36, show = sentence ? sentence.said : '';
    const bob = Math.sin(t * 2.2) * u * 0.006;
    ctx.translate(cx, cy);
    ctx.fillStyle = C.strong; ctx.beginPath(); ctx.arc(0, -bh * 0.95 + bob, u * 0.055, 0, Math.PI * 2); ctx.fill();
    icon(ctx, 'bot', 0, -bh * 0.95 + bob, u * 0.065, '#FFFFFF', 2);
    ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = u * 0.04; ctx.fillStyle = '#FFFFFF'; rr(ctx, -bw / 2, -bh / 2 + bh * 0.25, bw, bh, u * 0.03); ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.font = FONT(600, u * 0.036); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#1E2124';
    const lines = wrap(ctx, show + (Math.floor(t * 2) % 2 ? '|' : ''), bw - u * 0.16).slice(-2);
    lines.forEach((l, i) => ctx.fillText(l, -bw / 2 + u * 0.04, -bh * 0.05 + bh * 0.25 + (i - (lines.length - 1) / 2) * u * 0.045));
    ctx.fillStyle = C.strong; rr(ctx, bw / 2 - u * 0.085, bh * 0.25 + bh / 2 - u * 0.085, u * 0.06, u * 0.06, u * 0.015); ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = u * 0.006; ctx.beginPath(); const ax = bw / 2 - u * 0.055, ay = bh * 0.25 + bh / 2 - u * 0.055;
    ctx.moveTo(ax, ay + u * 0.018); ctx.lineTo(ax, ay - u * 0.018); ctx.moveTo(ax - u * 0.014, ay - u * 0.004); ctx.lineTo(ax, ay - u * 0.018); ctx.lineTo(ax + u * 0.014, ay - u * 0.004); ctx.stroke();
  }
  ctx.restore();
}

export function drawFormat(ctx, W, H, t, presetId, fmt, d) {
  const P = PRESETS[presetId] || PRESETS.dirijor, C = P.colors, u = Math.min(W, H * 0.5625);
  let s = activeVisual(d.scenes, t); if (s && s.type === 'phone') s = null;
  const w = spoken(d.words, t);
  const sentence = (d.sentences || []).find(x => t >= x.s && t < x.e + 0.3);
  if (sentence) sentence.said = (d.words || []).filter(x => x.t >= sentence.s - 0.05 && x.t <= t && x.t <= sentence.e + 0.05).map(x => x.w).join(' ');
  if (fmt === 'panou') return panou(ctx, W, H, t, u, C, d, s, w, sentence);
  if (fmt === 'studio') {
    // altă lume la fiecare idee (petrol, roșu închis, chihlimbar, bleumarin, violet), ca să nu iasă un șablon repetat
    const WORLDS = PETROL;
    const vis = (d.scenes || []).filter(x => VIS.includes(x.type)).sort((a, b) => a.start - b.start);
    let wi = 0; vis.forEach((x, i) => { if (t >= x.start) wi = i + 1; });
    const prevC = WORLDS[Math.max(0, wi - 1) % WORLDS.length], curC = WORLDS[wi % WORLDS.length];
    const mixK = wi ? clamp((t - vis[wi - 1].start) / 0.35, 0, 1) : 1;
    ctx.fillStyle = prevC; ctx.fillRect(0, 0, W, H / 2);
    ctx.save(); ctx.beginPath(); ctx.arc(W / 2, H / 4, Math.hypot(W, H / 2) * mixK, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = curC; ctx.fillRect(0, 0, W, H / 2); ctx.restore();
    const glow = ctx.createRadialGradient(W / 2, H * 0.3, 0, W / 2, H * 0.3, W * 0.7); glow.addColorStop(0, 'rgba(255,255,255,.10)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H / 2);
    dots(ctx, W, H, 0, H / 2, 'rgba(255,255,255,.10)', u * 0.04);
    const ty = title(ctx, W, H * 0.06, d.title, u, C, true, W * 0.86);
    stage(ctx, s, t, W / 2, (ty + H / 2) / 2, Math.min(W * 0.55, (H / 2 - ty) * 0.75), u, C, d.getImg, true, sentence);
    d.drawMain({ x: 0, y: H / 2, w: W, h: H / 2 });
    if (w) {
      // cuvântul rostit, pe linia dintre jumătăți
      const txt = clean(w.w).toUpperCase(); const q = appear(t, w.t, 0.12);
      ctx.save(); ctx.font = FONT(800, u * 0.055); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const tw = ctx.measureText(txt).width + u * 0.06, th = u * 0.085;
      ctx.translate(W / 2, H / 2); ctx.scale(0.9 + 0.1 * q, 0.9 + 0.1 * q);
      ctx.rotate(-0.035); ctx.fillStyle = C.strong; ctx.fillRect(-tw / 2 - u * 0.03, -th / 2, tw + u * 0.06, th);
      ctx.fillStyle = '#FFFFFF'; ctx.fillText(txt, 0, u * 0.004); ctx.restore();
    }
    return;
  }
  // lista
  const bg = '#F2F7F5';
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  dots(ctx, W, H, 0, H, 'rgba(15,76,74,.16)', u * 0.04);
  ctx.font = FONT(700, u * 0.028); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const brand = P.save || ''; if (brand) { const bw = ctx.measureText(brand).width + u * 0.06; ctx.fillStyle = '#FFFFFF'; rr(ctx, W / 2 - bw / 2, H * 0.05, bw, u * 0.055, u * 0.0275); ctx.fill(); ctx.fillStyle = C.text; ctx.fillText(brand, W / 2, H * 0.05 + u * 0.029); }
  const ty = title(ctx, W, H * 0.12, d.title, u, C, false, W * 0.84);
  const vx = W * 0.37, vy = Math.max(ty + u * 0.04, H * 0.25), vw = W * 0.57, vh = H * 0.8 - vy;
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.2)'; ctx.shadowBlur = u * 0.04; ctx.fillStyle = '#000'; rr(ctx, vx, vy, vw, vh, u * 0.03); ctx.fill(); ctx.restore();
  ctx.save(); rr(ctx, vx, vy, vw, vh, u * 0.03); ctx.clip();
  d.drawMain({ x: vx, y: vy, w: vw, h: vh });
  if (s && s.type === 'photo' && s.mediaId) { ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(vx, vy, vw, vh); stage(ctx, s, t, vx + vw / 2, vy + vh * 0.42, vw * 0.7, u, C, d.getImg, true, null); }
  if (w) {
    const txt = clean(w.w);
    ctx.font = FONT(800, u * 0.06); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = u * 0.02; ctx.fillStyle = '#FFFFFF';
    ctx.fillText(txt, vx + vw / 2, vy + vh * 0.55); ctx.shadowColor = 'transparent';
  }
  ctx.restore();
  // lista ideilor, numerotată, care se aprinde pe rând
  const items = (d.scenes || []).filter(x => ['card', 'photo', 'concept', 'fact', 'kw'].includes(x.type)).sort((a, b) => a.start - b.start).slice(0, 10);
  const n = Math.max(items.length, 5), gap = Math.min(u * 0.085, vh / n), x0 = W * 0.05;
  items.forEach((it, i) => {
    const y = vy + gap * (i + 0.5), on = t >= it.start, act = on && (i === items.length - 1 || t < items[i + 1].start);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    if (act) { ctx.fillStyle = C.strong; rr(ctx, x0 - u * 0.008, y - u * 0.026, u * 0.06, u * 0.052, u * 0.01); ctx.fill(); }
    ctx.font = FONT(800, u * 0.034); ctx.fillStyle = act ? '#FFFFFF' : C.text; ctx.globalAlpha = on ? 1 : 0.45;
    ctx.fillText(String(i + 1).padStart(2, '0'), x0, y);
    if (on) { ctx.font = FONT(act ? 800 : 600, u * 0.032); ctx.fillStyle = C.text; ctx.globalAlpha = act ? 1 : 0.7; ctx.fillText(it.label || it.value || '', x0 + u * 0.07, y, vx - x0 - u * 0.09); }
    ctx.globalAlpha = 1;
  });
  // îndemnul, jos
  const cta = d.cta || P.cta; if (cta) {
    ctx.font = FONT(700, u * 0.032); ctx.textAlign = 'center';
    let fs = u * 0.032; while (ctx.measureText(cta).width > W * 0.78 && fs > 8) { fs *= 0.92; ctx.font = FONT(700, fs); }
    const cw = ctx.measureText(cta).width + u * 0.12, cy = H * 0.87;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.15)'; ctx.shadowBlur = u * 0.03; ctx.fillStyle = '#FFFFFF'; rr(ctx, W / 2 - cw / 2, cy - u * 0.04, cw, u * 0.08, u * 0.04); ctx.fill(); ctx.restore();
    icon(ctx, 'message-square-text', W / 2 - cw / 2 + u * 0.05, cy, u * 0.035, C.strong, 2.2);
    ctx.fillStyle = C.text; ctx.textBaseline = 'middle'; ctx.fillText(cta, W / 2 + u * 0.02, cy);
  }
}

// panou: fundal deschis cu grilă; sus fraza ta, cuvânt cu cuvânt (cel rostit în chenar, următoarele estompate);
// la mijloc panoul ideii (numărul ei, numele mare, bifele ideilor trecute și ilustrația); jos tu, într-un cadru cu eticheta ideii
function panou(ctx, W, H, t, u, C, d, s, w, sentence) {
  ctx.fillStyle = '#F2F7F5'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(15,76,74,.07)'; ctx.lineWidth = 1;
  for (let x = 0; x < W; x += u * 0.045) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y < H; y += u * 0.045) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  const ideas = (d.scenes || []).filter(x => VIS.includes(x.type) && x.type !== 'phone').sort((a, b) => a.start - b.start);
  let idx = -1; ideas.forEach((x, i) => { if (t >= x.start - 0.05) idx = i; });
  const cur = idx >= 0 ? ideas[idx] : null;
  // jos: vorbitorul, într-un cadru rotunjit cu contur petrol
  const vx = W * 0.08, vy = H * 0.6, vw = W * 0.84, vh = H * 0.42;
  ctx.save(); ctx.shadowColor = C.text; ctx.shadowBlur = u * 0.03; ctx.fillStyle = '#000'; rr(ctx, vx, vy, vw, vh, u * 0.05); ctx.fill(); ctx.restore();
  ctx.save(); rr(ctx, vx, vy, vw, vh, u * 0.05); ctx.clip(); d.drawMain({ x: vx, y: vy, w: vw, h: vh }); ctx.restore();
  ctx.strokeStyle = C.text; ctx.lineWidth = u * 0.008; rr(ctx, vx, vy, vw, vh, u * 0.05); ctx.stroke();
  if (cur) {
    const tag = 'IDEEA ' + (idx + 1); ctx.font = FONT(800, u * 0.032); const tw = ctx.measureText(tag).width + u * 0.05;
    ctx.fillStyle = C.text; rr(ctx, vx + u * 0.03, vy - u * 0.03, tw, u * 0.06, u * 0.015); ctx.fill();
    ctx.fillStyle = '#7CE0B8'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(tag, vx + u * 0.055, vy + u * 0.001);
  }
  // sus: fraza, cuvânt cu cuvânt
  if (sentence) {
    const all = (d.words || []).filter(x => x.t >= sentence.s - 0.05 && x.t <= sentence.e + 0.05);
    let i0 = all.findIndex(x => x === w); if (i0 < 0) i0 = all.filter(x => x.t <= t).length - 1;
    const from = Math.max(0, i0 - 2), seg = all.slice(from, from + 6);
    ctx.font = FONT(800, u * 0.06); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const sp = ctx.measureText(' ').width, ws = seg.map(x => ctx.measureText(clean(x.w)).width);
    let tot = ws.reduce((a, b) => a + b + sp * 1.4, 0); let x = Math.max(W * 0.05, (W - tot) / 2); const y = H * 0.12;
    seg.forEach((x0, k) => {
      const said = x0.t <= t, isCur = x0 === w || (from + k === i0);
      ctx.save();
      if (!said) { ctx.globalAlpha = 0.18; ctx.filter = `blur(${Math.round(u * 0.006)}px)`; }
      if (isCur && said) { ctx.fillStyle = 'rgba(15,76,74,.10)'; ctx.fillRect(x - u * 0.012, y - u * 0.045, ws[k] + u * 0.024, u * 0.09); ctx.strokeStyle = C.text; ctx.lineWidth = u * 0.004; ctx.strokeRect(x - u * 0.012, y - u * 0.045, ws[k] + u * 0.024, u * 0.09); }
      ctx.fillStyle = C.text; ctx.fillText(clean(x0.w), x, y);
      ctx.restore(); x += ws[k] + sp * 1.4;
    });
  }
  // mijloc: panoul ideii
  const px = W * 0.05, py = H * 0.19, pw = W * 0.9, ph = H * 0.36;
  const swap = cur ? appear(t, cur.start, 0.35) : 1;
  ctx.save(); ctx.globalAlpha = 0.4 + 0.6 * swap; ctx.translate(0, (1 - swap) * u * 0.04);
  ctx.shadowColor = 'rgba(15,40,40,.18)'; ctx.shadowBlur = u * 0.05; ctx.shadowOffsetY = u * 0.01;
  ctx.fillStyle = '#FFFFFF'; rr(ctx, px, py, pw, ph, u * 0.04); ctx.fill(); ctx.shadowColor = 'transparent';
  const tile = u * 0.11;
  ctx.fillStyle = C.strong; rr(ctx, px + u * 0.04, py + u * 0.04, tile, tile, tile * 0.25); ctx.fill();
  icon(ctx, cur ? (cur.icon || 'sparkles') : 'bot', px + u * 0.04 + tile / 2, py + u * 0.04 + tile / 2, tile * 0.55, '#FFFFFF', 2);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#7A8A88'; ctx.font = FONT(700, u * 0.032); ctx.fillText(cur ? 'Ideea ' + (idx + 1) : 'Acum', px + u * 0.18, py + u * 0.075);
  ctx.fillStyle = C.text; ctx.font = FONT(800, u * 0.058);
  const name = cur ? (cur.label || cur.value || '') : 'Te ascult';
  ctx.fillText(name, px + u * 0.18, py + u * 0.14, pw - u * 0.22 - u * 0.05 * Math.min(ideas.length, 6));
  // bifele: ideile trecute verzi, cea de acum coral, cele care urmează gri
  const n = Math.min(ideas.length, 6), bs = u * 0.042;
  for (let i = 0; i < n; i++) {
    const bx = px + pw - u * 0.03 - (n - i) * (bs + u * 0.008), by = py + u * 0.04;
    ctx.fillStyle = i < idx ? '#2EA866' : i === idx ? C.strong : '#E6ECEB'; rr(ctx, bx, by, bs, bs, bs * 0.25); ctx.fill();
    if (i < idx) icon(ctx, 'check', bx + bs / 2, by + bs / 2, bs * 0.65, '#FFFFFF', 3);
  }
  ctx.restore();
  // ilustrația ideii, în interiorul panoului
  const ix = px + pw / 2, iy = py + ph * 0.62, ib = Math.min(pw * 0.42, ph * 0.62);
  ctx.save(); ctx.beginPath(); rr(ctx, px, py + u * 0.17, pw, ph - u * 0.17, u * 0.04); ctx.clip();
  if (cur && cur.type === 'photo' && cur.mediaId && d.getImg(cur.mediaId)) stage(ctx, cur, t, ix, iy, ib * 0.9, u, C, d.getImg, false, null);
  else if (cur && ['steps', 'fact', 'kw', 'quote'].includes(cur.type)) stage(ctx, cur, t, ix, iy, ib, u, C, d.getImg, false, null);
  else {
    // casetele: fraza spusă se scrie în panou, ca un text pe care îl compune un asistent
    ctx.fillStyle = '#F6F1EA'; rr(ctx, px + u * 0.04, py + u * 0.18, pw - u * 0.08, ph - u * 0.22, u * 0.03); ctx.fill();
    ctx.fillStyle = C.text; ctx.font = FONT(800, u * 0.045); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const said = sentence ? sentence.said : '';
    const lines = wrap(ctx, said, pw - u * 0.16).slice(-3);
    lines.forEach((l, i) => ctx.fillText(l + (i === lines.length - 1 && Math.floor(t * 2.5) % 2 ? '|' : ''), px + u * 0.08, py + u * 0.25 + i * u * 0.065));
  }
  ctx.restore();
}

// ---------- FILM: regia aprobată pe laptop (RESET stil v3 și VSL Dirijor) ----------
// Trei stări ale vorbitorului, schimbate la 2-3 s, niciodată aceeași de două ori la rând:
//  PLIN  = tu pe tot ecranul, cu o apropiere lentă și un mic „punch" la început;
//  SPLIT = de sus coboară cartonașul cu ideea, cu o linie coral la cusătură și cuvântul mare pe ea; tu rămâi jos;
//  GONE  = tu ieși din cadru în jos, ecranul e al ideii (fundal petrol, cuvântul mare sus).
const eIO = x => { x = clamp(x, 0, 1); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; };
const eOut = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
const beatCache = new WeakMap();
export function filmBeats(scenes) {
  if (beatCache.has(scenes)) return beatCache.get(scenes);
  const vis = (scenes || []).filter(x => VIS.includes(x.type)).sort((a, b) => a.start - b.start);
  const out = []; let last = 'FULL', nGone = 0;
  vis.forEach((s, i) => {
    let mode;
    if (s.type === 'phone') mode = 'OWN';
    else if (s.type === 'concept') mode = 'OWN';
    else if (s.type === 'steps') mode = 'SPLIT';
    else if (s.type === 'quote' || s.type === 'fact') mode = 'GONE';
    else mode = nGone <= i / 2 ? 'GONE' : 'SPLIT';
    // nu de două ori la rând aceeași stare, dacă ideile se lipesc una de alta
    const prev = out[out.length - 1];
    if (prev && prev.end > s.start - 0.15 && prev.mode === mode && mode !== 'OWN') mode = mode === 'GONE' ? 'SPLIT' : 'GONE';
    if (mode === 'GONE') nGone++;
    out.push({ s, mode, start: s.start, end: s.end, world: PETROL[i % PETROL.length], warm: i % 2 === 0 });
    last = mode;
  });
  beatCache.set(scenes, out);
  return out;
}
const wordTime = (words, s) => {
  const k = String(s.key || s.label || '').toLowerCase().split(/\s+/)[0];
  const hit = k && (words || []).find(w => w.t >= s.start - 0.3 && w.t < s.end && clean(w.w).toLowerCase().startsWith(k.slice(0, Math.max(3, k.length - 2))));
  return hit ? hit.t : s.start + 0.25;
};
function bigWord(ctx, W, text, y, u, t, t0, color, maxW) {
  if (!text) return;
  const q = eOut((t - t0) / 0.3); if (q <= 0) return;
  ctx.save(); ctx.globalAlpha = q; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let fs = u * 0.2; ctx.font = FONT(900, fs);
  while (ctx.measureText(text).width > maxW && fs > 10) { fs *= 0.92; ctx.font = FONT(900, fs); }
  ctx.translate(W / 2, y + (1 - q) * u * 0.05); ctx.scale(1.15 - 0.15 * q, 1.15 - 0.15 * q);
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = u * 0.04; ctx.shadowOffsetY = u * 0.012;
  ctx.fillStyle = color; ctx.fillText(text, 0, 0); ctx.restore();
}
function worldBg(ctx, x, y, w, h, b, u) {
  ctx.fillStyle = b.world; ctx.fillRect(x, y, w, h);
  // lumina capitolului: veioză caldă sau reflector rece, fundalul rămâne petrol
  const g = ctx.createRadialGradient(x + w * (b.warm ? 0.3 : 0.7), y + h * 0.25, 0, x + w * 0.5, y + h * 0.4, Math.max(w, h) * 0.8);
  g.addColorStop(0, b.warm ? 'rgba(255,170,110,.20)' : 'rgba(140,220,230,.16)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  dots(ctx, x + w, y + h, y, y + h, 'rgba(255,255,255,.06)', u * 0.045);
}
// starea la momentul t: cât de jos e vorbitorul (0 = normal, 1 = ieșit), cât a coborât cartonașul (0..1), apropierea
function stateAt(beats, t) {
  let cur = null, prev = null;
  for (const b of beats) { if (t >= b.start - 0.07 && t < b.end) cur = b; if (b.end <= t + 0.001) prev = b; }
  const gone = b => b && b.mode === 'GONE' ? 1 : 0, split = b => b && b.mode === 'SPLIT' ? 1 : 0;
  let off, card;
  if (cur) {
    const k = eIO((t - (cur.start - 0.07)) / 0.44);
    const from = prev && cur.start - prev.end < 0.2 ? prev : null;
    off = gone(from) + (gone(cur) - gone(from)) * k; card = split(from) + (split(cur) - split(from)) * eOut((t - (cur.start - 0.05)) / 0.5);
  } else {
    off = prev ? gone(prev) * (1 - eIO((t - prev.end) / 0.4)) : 0;
    card = prev ? split(prev) * (1 - eIO((t - prev.end) / 0.38)) : 0;
  }
  return { cur, prev, off, card };
}
export function drawFilm(ctx, W, H, t, presetId, d) {
  const P = PRESETS[presetId] || PRESETS.dirijor, C = P.colors, u = Math.min(W, H * 0.5625);
  const beats = filmBeats(d.scenes);
  const st = stateAt(beats, t), b = st.cur && st.cur.mode !== 'OWN' ? st.cur : (st.prev && st.prev.mode !== 'OWN' && t - st.prev.end < 0.5 ? st.prev : null);
  const s = b ? b.s : null;
  // 1. în spate: lumea ideii (vizibilă când tu ieși din cadru)
  if (st.off > 0.001 && b) {
    worldBg(ctx, 0, 0, W, H, b, u);
    if (s.type === 'quote') {
      // fraza ta, scrisă mare, cu cuvântul-cheie în coral
      const ws = String(s.text || s.label || '').split(/\s+/).filter(Boolean);
      ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const fs = u * (ws.length > 4 ? 0.1 : 0.13); const lh = fs * 1.12;
      const lines = []; let line = [], lw = 0; ctx.font = FONT(900, fs);
      for (const w of ws) { const ww = ctx.measureText(w.toUpperCase() + ' ').width; if (lw + ww > W * 0.84 && line.length) { lines.push(line); line = []; lw = 0; } line.push(w); lw += ww; }
      if (line.length) lines.push(line);
      const y0 = H * 0.42 - (lines.length - 1) * lh / 2; let wi = 0;
      lines.forEach((ln, li) => {
        ctx.font = FONT(900, fs); const tw = ln.reduce((a, w) => a + ctx.measureText(w.toUpperCase() + ' ').width, 0); let x = (W - tw) / 2;
        for (const w of ln) {
          const q = eOut((t - (s.start + 0.12 * wi++)) / 0.25); const isK = s.key && clean(w).toLowerCase() === String(s.key).toLowerCase();
          ctx.globalAlpha = q; ctx.fillStyle = isK ? C.strong : '#FFFFFF'; ctx.fillText(w.toUpperCase(), x, y0 + li * lh + (1 - q) * u * 0.03);
          if (isK) { ctx.fillStyle = C.strong; ctx.fillRect(x, y0 + li * lh + fs * 0.55, ctx.measureText(w.toUpperCase()).width * q, u * 0.01); }
          x += ctx.measureText(w.toUpperCase() + ' ').width;
        }
      });
      ctx.restore();
    } else {
      stage(ctx, s, t, W / 2, H * 0.5, W * 0.62, u, C, d.getImg, true, null);
      if (s.type !== 'kw') bigWord(ctx, W, String(s.key || s.label || '').toUpperCase(), H * 0.17, u, t, wordTime(d.words, s), '#F6F1EB', W * 0.9);
    }
  }
  // 2. tu: apropiere lentă în PLIN, coborât sub cartonaș în SPLIT, ieșit în jos în GONE
  if (st.off < 0.999) {
    const seg = b && st.cur ? st.cur : null;
    const f = seg ? clamp((t - seg.start) / Math.max(0.5, seg.end - seg.start), 0, 1) : (t % 6) / 6;
    const punch = st.cur ? 0.04 * (1 - eOut((t - st.cur.start) / 0.35)) : 0;
    const z = (1.06 * (1 + 0.05 * eIO(f)) + punch) * (1 - 0.06 * st.card);
    const ay = H * 0.68;
    ctx.save();
    ctx.translate(W / 2, ay + st.off * H * 0.95 + st.card * H * 0.16); ctx.scale(z, z); ctx.translate(-W / 2, -ay);
    d.drawFull();
    ctx.restore();
  }
  // 3. cartonașul de sus (SPLIT), care coboară, cu linia coral la cusătură
  if (st.card > 0.001 && b) {
    const ch = H * 0.45, y = -(1 - st.card) * ch;
    ctx.save(); ctx.translate(0, y);
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = u * 0.06; ctx.shadowOffsetY = u * 0.02;
    ctx.fillStyle = b.world; ctx.fillRect(0, 0, W, ch); ctx.shadowColor = 'transparent';
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, ch); ctx.clip();
    worldBg(ctx, 0, 0, W, ch, b, u);
    stage(ctx, s, t, W / 2, ch * 0.46, Math.min(W * 0.5, ch * 0.62), u, C, d.getImg, true, null);
    ctx.restore();
    ctx.fillStyle = C.strong; ctx.fillRect(0, ch - u * 0.006, W, u * 0.012);
    if (s && !['kw', 'quote', 'steps'].includes(s.type)) bigWord(ctx, W, String(s.key || s.label || '').toUpperCase(), ch, u, t, wordTime(d.words, s), '#F6F1EB', W * 0.86);
    ctx.restore();
  }
  // 4. deschiderea: titlul, cu ultimul cuvânt într-un bloc coral, în primele 2 secunde
  if (d.title && t < 2.2) {
    const tw0 = d.title.split(/\s+/).filter(Boolean), cut = tw0.length <= 7 ? tw0.length - 1 : Math.max(0, keywordIndex(tw0)); const all = tw0.slice(Math.max(0, cut - 5), cut + 1), last = (all.pop() || '').replace(/[.,!?]$/, ''), q = eOut(t / 0.3), o = clamp((2.2 - t) / 0.25, 0, 1);
    ctx.save(); ctx.globalAlpha = o; ctx.translate(0, (1 - q) * u * 0.05); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const SF = f => `600 ${f}px "Cormorant Garamond",Georgia,serif`;
    let fs = u * 0.105; ctx.font = SF(fs);
    const lines = () => wrap(ctx, all.join(' '), W * 0.86).slice(0, 2);
    while ((lines().length > 1 && lines().some(l => ctx.measureText(l).width > W * 0.86)) || ctx.measureText(last).width > W * 0.7) { fs *= 0.92; ctx.font = SF(fs); if (fs < 10) break; }
    const ls = all.length ? lines() : [];
    const y = H * 0.12;
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = u * 0.03; ctx.fillStyle = '#FFFFFF';
    ls.forEach((l, i) => ctx.fillText(l, W / 2, y + i * fs * 1.05));
    const bw = ctx.measureText(last).width + u * 0.08, by = y + ls.length * fs * 1.05 + fs * 0.15;
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.fillStyle = C.text; rr(ctx, W / 2 - bw / 2, by - fs * 0.6, bw, fs * 1.2, u * 0.012); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.strokeStyle = C.strong; ctx.lineWidth = u * 0.006; rr(ctx, W / 2 - bw / 2, by - fs * 0.6, bw, fs * 1.2, u * 0.012); ctx.stroke();
    ctx.fillStyle = '#FFFFFF'; ctx.fillText(last, W / 2, by + fs * 0.03);
    ctx.restore();
  }
  // unde stau subtitrările: pe piept în PLIN, jos în SPLIT și GONE; deloc când fraza e deja scrisă mare
  const capY = 0.6 + (0.85 - 0.6) * Math.max(st.card, st.off);
  return { capY, title: !!d.title, nocap: !!(s && st.off > 0.5 && (s.type === 'quote' || s.type === 'kw')) };
}
