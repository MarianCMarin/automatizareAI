import { db } from './db.js';
import { PRESETS, planScenes, layoutAt, drawBigScene, drawSmallScenes, keywordIndex } from './styles.js';
import { FORMATS, drawFormat, drawFilm } from './formats.js';
import { drawMap } from './harta.js';
import { drawDirijor } from './dirijor.js';
import * as lot from './lot.js';
import { STILURI, nextStil, pushStil, vslTitle, drawStil } from './stiluri.js';
// fontul mare al regiei Dirijor (Anton): încărcat din timp, ca prima scenă să nu apară cu alt font
try { document.fonts && document.fonts.load('80px Anton'); } catch (e) {}
import { decodeAudio, mono, envelope, detectSpeech, detectBeats, transcribe, direct, learnFix, applyFixes, getFixes, setFixes } from './auto.js';

// ================= Bază =================
const $ = s => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = p => p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
const fmt = t => { t = Math.max(0, t); const m = Math.floor(t / 60), s = Math.floor(t % 60); return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0'); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ASPECTS = { '9:16': [9, 16], '1:1': [1, 1], '4:5': [4, 5], '16:9': [16, 9] };
const PREVIEW = 960;
const LOOKS = { none: 'Original', clar: 'Clar', vivid: 'Viu', cald: 'Cald', rece: 'Rece', cinema: 'Cinema', bw: 'Alb-negru', retro: 'Retro' };

const newProject = () => ({ v: 1, aspect: '9:16', look: 'none', bright: 0, vignette: false, fadeIn: false, fadeOut: true, media: {}, clips: [], overlays: [], texts: [], scenes: [], styleId: null, music: null });

let project = newProject();
const media = new Map();
let cur = 0, playing = false, exporting = false, pps = 40;
let selected = null;
const history = [], future = [];

// ================= Timp =================
const clipDur = c => (c.out - c.in) / (c.speed || 1);
const totalDur = (clips = project.clips) => clips.reduce((a, c) => a + clipDur(c), 0);
function mapSrc(mediaId, srcT, clips = project.clips) {
  let t = 0;
  for (const c of clips) {
    if (c.mediaId === mediaId && srcT >= c.in - 1e-3 && srcT <= c.out + 1e-3) return t + (srcT - c.in) / (c.speed || 1);
    t += clipDur(c);
  }
  return null;
}
const timelineFn = clips => totalDur(clips);
timelineFn.map = mapSrc;
function clipAt(t) {
  let s = 0;
  const cl = project.clips;
  for (let i = 0; i < cl.length; i++) {
    const d = clipDur(cl[i]);
    if (t < s + d - 1e-4 || i === cl.length - 1) return { i, c: cl[i], s };
    s += d;
  }
  return null;
}
const srcAt = ci => ci.c.in + (cur - ci.s) * (ci.c.speed || 1);

// ================= Media =================
const poolBox = document.createElement('div');
poolBox.style.cssText = 'position:fixed;left:-20px;top:0;width:2px;height:2px;opacity:0;overflow:hidden;pointer-events:none';
document.body.appendChild(poolBox);

function waitEv(el, ev, ms = 4000) {
  return new Promise(res => { const t = setTimeout(res, ms); el.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true }); });
}

async function loadMedia(id, blob, name) {
  const type = blob.type.startsWith('image') ? 'image' : blob.type.startsWith('audio') ? 'audio' : 'video';
  const m = { id, type, name: name || 'media', blob, url: URL.createObjectURL(blob), duration: 0, w: 1, h: 1, thumb: '' };
  if (type === 'image') {
    const img = new Image();
    img.src = m.url;
    await img.decode().catch(() => waitEv(img, 'load'));
    m.img = img; m.w = img.naturalWidth || 1; m.h = img.naturalHeight || 1; m.duration = 3600; m.thumb = m.url;
  } else {
    const el = document.createElement(type === 'audio' ? 'audio' : 'video');
    el.preload = 'auto'; el.muted = true; el.playsInline = true; el.setAttribute('playsinline', '');
    el.src = m.url;
    poolBox.appendChild(el);
    await waitEv(el, 'loadedmetadata', 8000);
    m.duration = isFinite(el.duration) ? el.duration : 0;
    if (type === 'video') {
      m.w = el.videoWidth || 1; m.h = el.videoHeight || 1;
      try {
        el.currentTime = Math.min(1, m.duration / 3);
        await waitEv(el, 'seeked', 4000);
        const c = document.createElement('canvas');
        c.height = 72; c.width = Math.round(72 * m.w / m.h) || 40;
        c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
        m.thumb = c.toDataURL('image/jpeg', 0.6);
      } catch (e) {}
    }
    el.remove(); el.removeAttribute('src'); el.load();
  }
  media.set(id, m);
  project.media[id] = { name: m.name, type };
  return m;
}

async function importFiles(files) {
  const out = [];
  busy('Încarc fișierele…', 0);
  let k = 0;
  for (const f of files) {
    const id = uid();
    try {
      const m = await loadMedia(id, f, f.name);
      db.putMedia(id, f);
      out.push(m);
    } catch (e) { toast('Nu pot deschide ' + f.name); }
    busy(null, ++k / files.length);
  }
  unbusy();
  return out;
}

// ================= Audio (redare + export) =================
let actx = null, master = null, recDest = null;
const pool = new Map();
let musicP = null;

function attachAudio(p) {
  if (!actx || p.gain) return;
  try {
    const src = actx.createMediaElementSource(p.el);
    p.gain = actx.createGain();
    src.connect(p.gain).connect(master);
  } catch (e) {}
}
function ensureAudio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    actx = new AC();
    master = actx.createGain();
    master.connect(actx.destination);
    recDest = actx.createMediaStreamDestination();
    master.connect(recDest);
    pool.forEach(attachAudio);
    if (musicP) attachAudio(musicP);
  }
  if (actx.state === 'suspended') actx.resume();
}
function setGain(p, v) {
  if (p.gain) p.gain.gain.value = v;
  else try { p.el.volume = clamp(v, 0, 1); } catch (e) {}
}
// La lot, aceleași playere trec de la un video la altul: iPhone lasă să pornească singure doar playerele
// atinse o dată de om (prewarm, la apăsarea butonului).
const spare = [];
function newVid() {
  const el = document.createElement('video');
  el.playsInline = true; el.setAttribute('playsinline', ''); el.preload = 'auto';
  poolBox.appendChild(el);
  el.addEventListener('loadeddata', () => { if (!playing) draw(cur); });
  return { el, gain: null };
}
function prewarm() {
  while (spare.length < 2) { const p = newVid(); attachAudio(p); spare.push(p); }
  spare.forEach(p => { try { p.el.play().catch(() => {}); } catch (e) {} });
}
function vidEl(mediaId, slot) {
  const key = mediaId + ':' + slot;
  let p = pool.get(key);
  if (!p) {
    p = spare.pop() || newVid();
    p.el.src = media.get(mediaId).url;
    pool.set(key, p);
    attachAudio(p);
    if (slot === 'o') setGain(p, 0);
  }
  return p;
}
const elForClip = i => vidEl(project.clips[i].mediaId, i % 2).el;

function setupMusic() {
  if (musicP && (!project.music || musicP.mediaId !== project.music.mediaId)) { musicP.el.pause(); musicP = null; }
  if (project.music && !musicP && media.get(project.music.mediaId)) {
    const el = document.createElement('audio');
    el.preload = 'auto';
    el.src = media.get(project.music.mediaId).url;
    poolBox.appendChild(el);
    musicP = { el, gain: null, mediaId: project.music.mediaId };
    attachAudio(musicP);
  }
}

// ================= Desen =================
const cv = $('#view');
const ctx = cv.getContext('2d');
const bc = document.createElement('canvas');
const bctx = bc.getContext('2d');
let W = 540, H = 960;
let textBoxes = [];

function setCanvasSize(longSide) {
  const [a, b] = ASPECTS[project.aspect] || [9, 16];
  if (a <= b) { H = longSide; W = Math.round(longSide * a / b / 2) * 2; } else { W = longSide; H = Math.round(longSide * b / a / 2) * 2; }
  cv.width = W; cv.height = H;
  bc.width = Math.max(8, Math.round(W / 28)); bc.height = Math.max(8, Math.round(H / 28));
}

function drawSource(src, sw, sh, fit, zoom, panX = 0, panY = 0, R = null) {
  if (!src || !sw || !sh) return;
  const rx = R ? R.x : 0, ry = R ? R.y : 0, rw = R ? R.w : W, rh = R ? R.h : H;
  if (R) { ctx.save(); ctx.beginPath(); ctx.rect(rx, ry, rw, rh); ctx.clip(); ctx.fillStyle = '#000'; ctx.fillRect(rx, ry, rw, rh); }
  if (fit === 'blur') {
    const s0 = Math.max(bc.width / sw, bc.height / sh);
    bctx.drawImage(src, (bc.width - sw * s0) / 2, (bc.height - sh * s0) / 2, sw * s0, sh * s0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bc, rx, ry, rw, rh);
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.fillRect(rx, ry, rw, rh);
  }
  const base = fit === 'fill' ? Math.max(rw / sw, rh / sh) : Math.min(rw / sw, rh / sh);
  const s = base * zoom, dw = sw * s, dh = sh * s;
  let x = rx + (rw - dw) / 2 + panX * rw, y = ry + (rh - dh) / 2 + panY * rh;
  if (dw >= rw) x = clamp(x, rx + rw - dw, rx);
  if (dh >= rh) y = clamp(y, ry + rh - dh, ry);
  ctx.drawImage(src, x, y, dw, dh);
  if (R) ctx.restore();
}

function fill(op, color, alpha) {
  ctx.globalCompositeOperation = op; ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.fillRect(0, 0, W, H);
}
function selfBlend(op, alpha) {
  ctx.globalCompositeOperation = op; ctx.globalAlpha = alpha; ctx.drawImage(cv, 0, 0);
}
function applyLook() {
  const L = project.look;
  try {
    if (L === 'clar') { selfBlend('soft-light', 0.35); }
    if (L === 'vivid') { selfBlend('soft-light', 0.45); fill('saturation', 'hsl(0,100%,50%)', 0.22); }
    if (L === 'cald') { fill('soft-light', '#ff9a3c', 0.38); }
    if (L === 'rece') { fill('soft-light', '#3c8cff', 0.38); }
    if (L === 'cinema') { selfBlend('soft-light', 0.35); fill('soft-light', '#008c9a', 0.3); fill('multiply', '#ffe0c0', 0.15); }
    if (L === 'bw') { fill('saturation', '#808080', 1); selfBlend('soft-light', 0.3); }
    if (L === 'retro') { fill('color', '#a8782c', 0.3); fill('screen', '#3a2008', 0.35); }
    const b = project.bright || 0;
    if (b > 0) fill('screen', '#ffffff', b * 0.45);
    if (b < 0) fill('multiply', '#000000', -b * 0.55);
    if (project.vignette || L === 'cinema') {
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) / 2);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.55)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  } finally { ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
}

// la fiecare tăietură reală de montaj, o bandă coral diagonală mătură ecranul în 0,22 s (rețeta Dirijor)
function cutSlice(t, ci) {
  if (!ci || !ci.i || project.styleId !== 'dirijor' || !(project.scenes || []).length) return;
  const k = (t - ci.s) / 0.22; if (k < 0 || k > 1) return;
  const C = PRESETS.dirijor.colors, bw = W * 0.35, x = -bw * 1.5 + (W + bw * 3) * k;
  ctx.save(); ctx.globalAlpha = 0.9 * Math.sin(Math.PI * k); ctx.fillStyle = C.strong;
  ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + bw, 0); ctx.lineTo(x + bw - H * 0.35, H); ctx.lineTo(x - H * 0.35, H); ctx.closePath(); ctx.fill(); ctx.restore();
}
function transitionFx(t, ci) {
  const fx = { black: 0, white: 0, zoom: 1 };
  const D = 0.3;
  if (ci) {
    const local = t - ci.s;
    const c = ci.c;
    if (ci.i > 0 && local < D) {
      const k = 1 - local / D;
      if (c.transition === 'fade') fx.black = k;
      if (c.transition === 'flash') fx.white = k * 0.9;
      if (c.transition === 'zoom') fx.zoom = 1 + 0.3 * k * k;
    }
    // „punch”: la lipitura a două bucăți din aceeași filmare, imaginea sare puțin mai aproape și se așază în 0,2 s,
    // ca tăietura să pară voită, nu un salt
    if (ci.i > 0 && c.transition === 'punch' && local < 0.22) { const k = 1 - local / 0.22; fx.zoom *= 1 + 0.07 * k * k; }
    const next = project.clips[ci.i + 1];
    const rem = ci.s + clipDur(c) - t;
    if (next && rem < D) {
      const k = 1 - rem / D;
      if (next.transition === 'fade') fx.black = Math.max(fx.black, k);
      if (next.transition === 'zoom') fx.zoom *= 1 + 0.12 * k * k;
    }
  }
  const T = totalDur();
  if (project.fadeIn && t < 0.5) fx.black = Math.max(fx.black, 1 - t / 0.5);
  if (project.fadeOut && T - t < 0.6) fx.black = Math.max(fx.black, 1 - (T - t) / 0.6);
  return fx;
}

function srcFor(m, el) { return m.type === 'image' ? [m.img, m.w, m.h] : (el && el.readyState >= 2 ? [el, el.videoWidth, el.videoHeight] : [null]); }

function draw(t) {
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const ci = clipAt(t);
  const fx = transitionFx(t, ci);
  const drawMain = (R, round) => {
    if (!ci) return;
    const c = ci.c, m = media.get(c.mediaId);
    if (!m) return;
    const [src, sw, sh] = srcFor(m, m.type === 'video' ? elForClip(ci.i) : null);
    const p = clamp((t - ci.s) / clipDur(c), 0, 1);
    let z = c.zoom || 1;
    if (c.zoomTo) z = z + (c.zoomTo - z) * ease(p);
    drawSource(src, sw, sh, R ? 'fill' : (c.fit || 'fill'), R ? Math.max(1, z) : z * fx.zoom, R ? 0 : (c.panX || 0), R ? (round ? 0.05 : 0.2) : (c.panY || 0), R);
  };
  const styled = project.styleId && PRESETS[project.styleId] && project.scenes && project.scenes.length;
  const fmt = styled && project.format && project.format !== 'clasic' ? project.format : null;
  const getImg = id => { const m = media.get(id); return m && m.img; };
  // stilurile A-E și „Parte de VSL”: cadrele se calculează din ce se spune, la fel la previzualizare și la export
  if (project.format === 'stiluri' && project.stil) {
    const st = drawStil(ctx, W, H, t, { stil: project.stil, words: project.words || [], sentences: project.sentences || [], T: totalDur(), draw: () => drawMain(null) });
    if (!project.stil.vsl) drawSmallScenes(ctx, W, H, t, project.styleId, (project.scenes || []).filter(s => s.type === 'progress'), totalDur(), null);
    if (fx.white) fill('source-over', '#ffffff', fx.white);
    textBoxes = [];
    for (const tx of project.texts) {
      if (t < tx.start || t >= tx.end || tx.style === 'title' || (tx.style === 'caption' && st.nocap)) continue;
      drawText(tx, t, tx.style === 'caption' ? st.capY : null, false);
    }
    if (fx.black) fill('source-over', '#000000', fx.black);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    return;
  }
  let L = styled ? layoutAt(project.scenes, t, project.styleId) : null;
  let film = null;
  // la Hartă nu mai vine cartonașul de final peste ultimele cuvinte: finalul e harta cu îndemnul tău
  if (fmt === 'harta' || fmt === 'dirijor') L = null;
  if ((fmt === 'film' || fmt === 'harta' || fmt === 'dirijor') && !(L && (L.scene.type === 'end' || (fmt === 'film' && (L.mode === 'phone' || L.dark))))) {
    // regia de pe laptop: tu plin / cartonaș sus / tu ieșit din cadru, schimbate la 2-3 s; subtitrările rămân
    const hook = (project.scenes || []).find(s => s.type === 'hook');
    film = (fmt === 'dirijor' ? drawDirijor : fmt === 'harta' ? drawMap : drawFilm)(ctx, W, H, t, project.styleId, { scenes: project.scenes, words: project.words || [], title: (hook && hook.text) || '', getImg, drawFull: () => drawMain(null), drawRect: R => drawMain(R) });
    drawSmallScenes(ctx, W, H, t, project.styleId, project.scenes.filter(s => s.type === 'progress'), totalDur(), null);
    if (fx.white) fill('source-over', '#ffffff', fx.white);
    if (fmt !== 'harta' && fmt !== 'dirijor') cutSlice(t, ci);
    textBoxes = [];
    for (const tx of project.texts) {
      if (t < tx.start || t >= tx.end) continue;
      if (tx.style === 'caption' && (film.nocap || (film.title && t < 2.2))) continue;
      if (tx.style === 'title' && t < 2.3) continue;
      drawText(tx, t, tx.style === 'caption' ? film.capY : null, false);
    }
    if (fx.black) fill('source-over', '#000000', fx.black);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    return;
  }
  if (fmt && fmt !== 'film' && fmt !== 'harta' && fmt !== 'dirijor') {
    // formatele studio / listă: scena desenată în jurul filmării; finalul rămâne pe tot ecranul
    const hook = (project.scenes || []).find(s => s.type === 'hook');
    if (!(L && L.scene.type === 'end')) {
      drawFormat(ctx, W, H, t, project.styleId, fmt, { scenes: project.scenes, words: project.words || [], sentences: project.sentences || [], title: (hook && hook.text) || '', cta: (project.scenes.find(s => s.type === 'end') || {}).cta, getImg, drawMain: R => drawMain(R) });
      drawSmallScenes(ctx, W, H, t, project.styleId, project.scenes.filter(s => s.type === 'progress'), totalDur(), null);
      if (fx.white) fill('source-over', '#ffffff', fx.white);
      if (fx.black) fill('source-over', '#000000', fx.black);
      cutSlice(t, ci);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; textBoxes = [];
      return;
    }
  }
  if (fmt === 'film' && L && L.scene.type !== 'end' && !L.dark && L.mode !== 'phone') L = null;
  if (fmt === 'harta' && L && L.scene.type !== 'end') L = null;
  drawMain(null);
  for (const o of project.overlays) {
    const d = o.out - o.in;
    if (t < o.start || t >= o.start + d) continue;
    const m = media.get(o.mediaId);
    if (!m) continue;
    const [src, sw, sh] = srcFor(m, m.type === 'video' ? vidEl(o.mediaId, 'o').el : null);
    const p = (t - o.start) / d;
    const z = o.zoomTo ? o.zoom + (o.zoomTo - o.zoom) * p : (o.zoom || 1);
    const a = Math.min(1, (t - o.start) / 0.15, (o.start + d - t) / 0.15);
    if (o.fit === 'blur' || o.fit === 'fit') { ctx.globalAlpha = a; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }
    ctx.globalAlpha = a;
    drawSource(src, sw, sh, o.fit || 'fill', z);
    ctx.globalAlpha = 1;
  }
  applyLook();
  if (L) drawBigScene(ctx, W, H, t, project.styleId, L, (x, y, w, h) => drawMain({ x, y, w, h }, L.scene.type === 'end'), getImg);
  if (styled) drawSmallScenes(ctx, W, H, t, project.styleId, project.scenes, totalDur(), L);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  if (fx.white) fill('source-over', '#ffffff', fx.white);
  cutSlice(t, ci);
  textBoxes = [];
  for (const tx of project.texts) {
    if (t < tx.start || t >= tx.end) continue;
    if (L && (L.scene.type === 'end' || L.scene.type === 'kw' || L.nocap) && tx.style === 'caption') continue;
    if (styled && tx.style === 'caption' && project.scenes.some(q => q.type === 'quote' && t >= q.start && t < q.end)) continue;
    // nu și titlul sus, și aceleași cuvinte la mijloc: cât stă titlul de deschidere, subtitrarea așteaptă
    if (styled && tx.style === 'caption' && project.scenes.some(q => q.type === 'hook' && t >= q.start && t < q.end)) continue;
    drawText(tx, t, L && L.mode !== 'kw' && L.mode !== 'phone' ? 0.88 : null, L && L.mode === 'full' && !L.dark);
  }
  if (fx.black) fill('source-over', '#000000', fx.black);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawText(tx, t, yOverride = null, onLight = false) {
  let PS = tx.style === 'caption' && project.styleId && PRESETS[project.styleId] ? PRESETS[project.styleId].caption : null;
  if (PS && onLight) { const C = PRESETS[project.styleId].colors; PS = { ...PS, color: C.text, spoken: C.strong, light: true }; }
  const p = t - tx.start, dur = tx.end - tx.start;
  const unit = Math.min(W, H * 0.5625);
  const fs = unit * (tx.style === 'title' ? 0.085 : tx.style === 'caption' ? 0.078 : 0.07) * (tx.size || 1);
  ctx.font = PS ? `800 ${fs * 0.92}px Montserrat,"Helvetica Neue",Roboto,Arial,sans-serif` : `900 ${fs}px "Arial Black","Helvetica Neue",Arial,system-ui,sans-serif`;
  ctx.textBaseline = 'middle';
  const words = tx.text.split(/\s+/).filter(Boolean);
  const space = ctx.measureText(' ').width;
  const maxW = W * 0.84;
  const lines = [[]];
  let lw = 0;
  for (const w of words) {
    const ww = ctx.measureText(w).width;
    if (lines[lines.length - 1].length && lw + space + ww > maxW) { lines.push([]); lw = 0; }
    const line = lines[lines.length - 1];
    lw += (line.length ? space : 0) + ww;
    line.push({ w, ww });
  }
  const lh = fs * 1.18;
  const blockH = lh * lines.length;
  const cx = tx.x * W, cy = (yOverride ?? (PS ? PS.y : tx.y)) * H;
  let sc = 1;
  if (tx.style !== 'plain' && p < 0.14) sc = 0.75 + 0.25 * ease(p / 0.14) + Math.sin(p / 0.14 * Math.PI) * 0.06;
  ctx.save();
  ctx.translate(cx, cy); ctx.scale(sc, sc);
  const widest = Math.max(...lines.map(l => l.reduce((a, x) => a + x.ww, 0) + space * (l.length - 1)), 1);
  if (tx.style === 'title') {
    ctx.fillStyle = tx.accent || '#ff3b5c';
    roundRect(-widest / 2 - fs * 0.45, -blockH / 2 - fs * 0.3, widest + fs * 0.9, blockH + fs * 0.6, fs * 0.3);
    ctx.fill();
  }
  const hi = tx.style === 'caption' ? Math.min(words.length - 1, Math.floor(p / dur * words.length)) : -1;
  const kw = PS ? keywordIndex(words) : -1;
  let wi = 0;
  lines.forEach((line, li) => {
    const lwid = line.reduce((a, x) => a + x.ww, 0) + space * (line.length - 1);
    let x = -lwid / 2;
    const y = -blockH / 2 + lh * (li + 0.5);
    for (const it of line) {
      if (PS) {
        if (PS.kinetic && wi > hi) { x += it.ww + space; wi++; continue; }
        let pw = 1;
        if (PS.kinetic) {
          pw = clamp((p - wi / words.length * dur) / 0.12, 0, 1);
          ctx.save();
          const k = 0.82 + 0.18 * ease(pw) + (wi === hi ? 0.06 * Math.sin(pw * Math.PI) : 0);
          ctx.translate(x + it.ww / 2, y); ctx.scale(k, k); ctx.translate(-(x + it.ww / 2), -y);
          ctx.globalAlpha = 0.65 + 0.35 * pw;
        }
        if (wi === kw) {
          ctx.fillStyle = PS.kwBg;
          roundRect(x - fs * 0.12, y - fs * 0.58, it.ww + fs * 0.24, fs * 1.12, fs * 0.16); ctx.fill();
          ctx.fillStyle = PS.kwColor;
        } else {
          if (!PS.light) {
            // contur închis în jurul fiecărui cuvânt: subtitrarea se citește pe perete, pe pulovăr alb și pe verde
            ctx.lineJoin = 'round'; ctx.lineWidth = fs * 0.2; ctx.strokeStyle = 'rgba(8,22,22,.92)'; ctx.textAlign = 'left'; ctx.strokeText(it.w, x, y);
            ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = fs * 0.3; ctx.shadowOffsetY = fs * 0.05;
          }
          ctx.fillStyle = wi === hi ? PS.spoken : PS.color;
        }
        ctx.textAlign = 'left';
        ctx.fillText(it.w, x, y);
        ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        if (PS.kinetic) ctx.restore();
        x += it.ww + space; wi++;
        continue;
      }
      if (tx.style === 'caption') {
        ctx.lineJoin = 'round'; ctx.lineWidth = fs * 0.18; ctx.strokeStyle = '#000';
        ctx.strokeText(it.w, x, y);
      } else if (tx.style === 'plain') {
        ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = fs * 0.25;
      }
      ctx.fillStyle = wi === hi ? (tx.accent || '#ffd400') : (tx.color || '#fff');
      ctx.textAlign = 'left';
      ctx.fillText(it.w, x, y);
      ctx.shadowBlur = 0;
      x += it.ww + space; wi++;
    }
  });
  ctx.restore();
  textBoxes.push({ id: tx.id, x0: cx - widest / 2 - fs * 0.4, x1: cx + widest / 2 + fs * 0.4, y0: cy - blockH / 2 - fs * 0.3, y1: cy + blockH / 2 + fs * 0.3 });
}

// ================= Redare =================
let raf = 0, pb = null, lastTs = 0, held = 0, stuck = 0, onEnd = null, lastUi = 0;

function seekVisible(t) {
  const ci = clipAt(t);
  const todo = [];
  if (ci && media.get(ci.c.mediaId)?.type === 'video') {
    todo.push([elForClip(ci.i), Math.min(ci.c.in + (t - ci.s) * (ci.c.speed || 1), ci.c.out - 0.02)]);
  }
  for (const o of project.overlays) {
    if (t >= o.start && t < o.start + o.out - o.in && media.get(o.mediaId)?.type === 'video') todo.push([vidEl(o.mediaId, 'o').el, o.in + t - o.start]);
  }
  for (const [el, st] of todo) {
    if (Math.abs(el.currentTime - st) > 0.03 || el.readyState < 2) {
      el.currentTime = Math.max(0, st);
      el.addEventListener('seeked', () => { if (!playing) draw(cur); }, { once: true });
    }
  }
  return todo;
}

function renderAt(t, scroll = true) {
  cur = clamp(t, 0, totalDur());
  seekVisible(cur);
  draw(cur);
  updateTimeUI(scroll);
}

function startClip(i, s) {
  const c = project.clips[i];
  pb = { i, s, el: null, pre: false };
  held = 0;
  const m = media.get(c.mediaId);
  if (m && m.type === 'video') {
    const p = vidEl(c.mediaId, i % 2);
    const st = c.in + (cur - s) * (c.speed || 1);
    if (Math.abs(p.el.currentTime - st) > 0.06) p.el.currentTime = st;
    p.el.playbackRate = c.speed || 1;
    setGain(p, c.volume ?? 1);
    p.el.play().catch(() => {});
    pb.el = p.el;
  }
}

function play() {
  if (!project.clips.length || playing) return;
  ensureAudio();
  if (cur >= totalDur() - 0.05) cur = 0;
  playing = true;
  $('#btnPlay').textContent = '❚❚';
  const ci = clipAt(cur);
  startClip(ci.i, ci.s);
  lastTs = performance.now();
  raf = requestAnimationFrame(tick);
}

function stop() {
  playing = false;
  cancelAnimationFrame(raf);
  pool.forEach(p => p.el.pause());
  if (musicP) musicP.el.pause();
  $('#btnPlay').textContent = '▶';
}

function manageOverlays(t) {
  const active = new Set();
  for (const o of project.overlays) {
    const m = media.get(o.mediaId);
    if (!m || m.type !== 'video') continue;
    const p = vidEl(o.mediaId, 'o');
    const d = o.out - o.in;
    if (t >= o.start && t < o.start + d) {
      active.add(p);
      const st = o.in + (t - o.start);
      if (p.el.paused) { p.el.currentTime = st; setGain(p, 0); p.el.play().catch(() => {}); }
      else if (Math.abs(p.el.currentTime - st) > 0.3) p.el.currentTime = st;
    } else if (t < o.start && o.start - t < 1 && p.el.paused && Math.abs(p.el.currentTime - o.in) > 0.05) {
      p.el.currentTime = o.in;
    }
  }
  pool.forEach((p, k) => { if (k.endsWith(':o') && !active.has(p) && !p.el.paused) p.el.pause(); });
}

function syncMusic(t) {
  if (!musicP || !project.music) return;
  const el = musicP.el, want = (project.music.offset || 0) + t;
  if (!isFinite(el.duration) || want >= el.duration - 0.05) { if (!el.paused) el.pause(); return; }
  if (el.paused) { el.currentTime = want; el.play().catch(() => {}); }
  else if (Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
  setGain(musicP, project.music.volume ?? 0.5);
}

function tick(ts) {
  if (!playing) return;
  const dt = Math.min(0.1, (ts - lastTs) / 1000);
  lastTs = ts;
  const c = project.clips[pb.i];
  const end = pb.s + clipDur(c);
  if (pb.el) {
    if (pb.el.ended) cur = end;
    else if (!pb.el.paused && !pb.el.seeking && pb.el.readyState >= 3) { cur = pb.s + (pb.el.currentTime - c.in) / (c.speed || 1); held = 0; }
    else { held += dt; if (held > 1.5) { cur += dt; stuck += dt; } }
  } else cur += dt;
  if (cur >= end - 0.01) {
    if (pb.el) pb.el.pause();
    if (pb.i + 1 >= project.clips.length) {
      cur = end; draw(cur); updateTimeUI(true); stop();
      if (onEnd) { const f = onEnd; onEnd = null; f(); }
      return;
    }
    cur = end;
    startClip(pb.i + 1, end);
  }
  if (!pb.pre && end - cur < 1.2) {
    const ni = pb.i + 1, nc = project.clips[ni];
    if (nc && media.get(nc.mediaId)?.type === 'video') {
      const p = vidEl(nc.mediaId, ni % 2);
      if (p.el !== pb.el && Math.abs(p.el.currentTime - nc.in) > 0.05) p.el.currentTime = nc.in;
    }
    pb.pre = true;
  }
  manageOverlays(cur);
  syncMusic(cur);
  if (master) {
    const T = totalDur();
    let g = project.fadeOut && T - cur < 0.8 ? Math.max(0, (T - cur) / 0.8) : 1;
    // la fiecare lipitură sunetul coboară și urcă în 0,04 s: fără „clic”, fără respirație tăiată la jumătate
    const ci = clipAt(cur);
    if (ci && project.clips.length > 1) {
      const into = cur - ci.s, left = ci.s + clipDur(ci.c) - cur;
      const d = Math.min(ci.i > 0 ? into : 9, ci.i + 1 < project.clips.length ? left : 9);
      g *= 0.2 + 0.8 * clamp(d / 0.04, 0, 1);
    }
    try { master.gain.setTargetAtTime(g, actx.currentTime, 0.006); } catch (e) { master.gain.value = g; }
  }
  draw(cur);
  if (ts - lastUi > 120 || exporting) { lastUi = ts; updateTimeUI(!exporting); }
  raf = requestAnimationFrame(tick);
}

// ================= Export =================
function pickMime() {
  const c = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return c.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}

let cancelExport = null;
async function exportVideo(longSide = 1920, forLot = '') {
  if (!project.clips.length) return toast('Adaugă întâi un video');
  stuck = 0;
  if (!window.MediaRecorder || !cv.captureStream) return toast('Browserul acesta nu poate exporta. Folosește Chrome sau Safari actualizat.');
  ensureAudio();
  stop();
  closeSheet();
  exporting = true;
  let wake = null;
  try { wake = await navigator.wakeLock?.request('screen'); } catch (e) {}
  setCanvasSize(longSide);
  cur = 0;
  const waits = seekVisible(0).map(([el]) => waitEv(el, 'seeked', 3000));
  await Promise.all(waits);
  draw(0);
  busy(forLot + 'Export… ține ecranul deschis până termin.', 0, true);
  const stream = cv.captureStream(30);
  recDest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
  try { master.disconnect(actx.destination); } catch (e) {}
  const mime = pickMime();
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: forLot ? 7e6 : longSide >= 1900 ? 12e6 : 7e6, audioBitsPerSecond: 192000 });
  const chunks = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise(r => { rec.onstop = r; });
  let cancelled = false;
  const T = totalDur();
  const prog = setInterval(() => busy(`${forLot}Export… ${Math.round(cur / T * 100)}% — ține ecranul deschis.`, cur / T, true), 300);
  await new Promise(res => {
    cancelExport = () => { cancelled = true; stop(); res(); };
    onEnd = res;
    rec.start(1000);
    setTimeout(play, 60);
  });
  cancelExport = null; onEnd = null;
  await new Promise(r => setTimeout(r, 250));
  rec.stop();
  await stopped;
  clearInterval(prog);
  try { master.connect(actx.destination); } catch (e) {}
  stream.getVideoTracks().forEach(t => t.stop());
  try { wake && wake.release(); } catch (e) {}
  exporting = false;
  setCanvasSize(PREVIEW);
  renderAt(0);
  unbusy();
  if (cancelled) { if (!forLot) toast('Export oprit'); return null; }
  const type = (mime || 'video/webm').split(';')[0];
  const blob = new Blob(chunks, { type });
  if (forLot) return blob;
  showResult(blob, type);
  // cu cloudul legat, și videoul făcut separat ajunge singur la verificat
  if (lot.cloudKey()) lot.addRendered(blob, aboutVideo()).then(() => toast('Îl urc în cloud. Îl aprobi din 📦 Lot.', 5000)).catch(e => toast(e.message));
  return blob;
}

function showResult(blob, type) {
  const ext = type.includes('mp4') ? 'mp4' : 'webm';
  const name = `regizor-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`;
  const url = URL.createObjectURL(blob);
  const file = new File([blob], name, { type });
  const canShare = navigator.canShare && navigator.canShare({ files: [file] });
  openSheet('result', 'Gata! 🎉', `
    <video class="result" src="${url}" controls playsinline></video>
    <div class="row">
      ${canShare ? '<button class="act" data-a="share">📲 Salvează / Trimite</button>' : ''}
      <a class="act" href="${url}" download="${name}">⬇ Descarcă</a>
    </div>
    <p class="hint">${(blob.size / 1048576).toFixed(1)} MB · ${ext.toUpperCase()}. Pe iPhone: „Salvează / Trimite” → „Salvează video”.</p>`);
  sheetActions.share = () => navigator.share({ files: [file], title: 'Video' }).catch(() => {});
}

// ================= Editări + istoric =================
let saveT = 0;
function save() { if (inLot) return; clearTimeout(saveT); saveT = setTimeout(() => db.set('project', project), 400); }
function edit(fn) {
  history.push(JSON.stringify(project));
  if (history.length > 60) history.shift();
  future.length = 0;
  fn();
  changed();
}
function changed() {
  setupMusic();
  save();
  renderTimeline();
  renderAt(Math.min(cur, totalDur()), true);
  $('#empty').hidden = project.clips.length > 0;
  $('#btnAspect').textContent = project.aspect;
  if (curTool) refreshSheet();
}
function undo() { if (!history.length) return; future.push(JSON.stringify(project)); project = JSON.parse(history.pop()); changed(); }
function redo() { if (!future.length) return; history.push(JSON.stringify(project)); project = JSON.parse(future.pop()); changed(); }

function defaultFit(m) {
  if (m.type === 'image') return 'blur';
  const [a, b] = ASPECTS[project.aspect];
  const r = (m.w / m.h) / (a / b);
  return r > 1.25 || r < 0.8 ? 'blur' : 'fill';
}
function clipFromMedia(m) {
  return { id: uid(), mediaId: m.id, in: 0, out: m.type === 'image' ? 3 : m.duration, speed: 1, volume: 1, zoom: 1, zoomTo: m.type === 'image' ? 1.12 : null, fit: defaultFit(m), transition: 'none' };
}

function selClip() {
  if (selected && selected.kind === 'clip') {
    const i = project.clips.findIndex(c => c.id === selected.id);
    if (i >= 0) { let s = 0; for (let k = 0; k < i; k++) s += clipDur(project.clips[k]); return { i, c: project.clips[i], s }; }
  }
  return clipAt(cur);
}
const selText = () => selected && selected.kind === 'text' ? project.texts.find(t => t.id === selected.id) : null;
const selOver = () => selected && selected.kind === 'over' ? project.overlays.find(t => t.id === selected.id) : null;

// ================= Timeline =================
const tl = $('#tlScroll'), tlInner = $('#tlInner');
function renderTimeline() {
  const vw = tl.clientWidth || 360, pad = vw / 2, T = totalDur();
  tlInner.style.width = (T * pps + vw) + 'px';
  const X = t => pad + t * pps;
  let s = 0, html = '';
  project.clips.forEach((c, i) => {
    const d = clipDur(c), m = media.get(c.mediaId);
    const sel = selected && selected.id === c.id ? ' sel' : '';
    const bg = m && m.thumb ? `background-image:url('${m.thumb}')` : '';
    const lab = (c.speed && c.speed !== 1 ? c.speed + 'x ' : '') + (c.volume === 0 ? '🔇' : '');
    const tr = i > 0 && c.transition && c.transition !== 'none' ? `<i class="tr">${{ fade: '◐', flash: '✦', zoom: '⤢', punch: '⚡' }[c.transition]}</i>` : '';
    html += `<div class="blk${sel}" data-k="clip" data-id="${c.id}" style="left:${X(s)}px;width:${Math.max(4, d * pps - 2)}px;${bg}">${lab ? `<span>${lab}</span>` : ''}${tr}</div>`;
    s += d;
  });
  $('#trMain').innerHTML = html;
  const SC = { quote: 'Replică', hook: 'Cârlig', steps: 'Pași', fact: 'Cifră', concept: 'Obiect', kw: 'Cuvânt', end: 'Final', card: 'Idee', photo: 'Foto', phone: 'Telefon' };
  $('#trOver').innerHTML = (project.scenes || []).filter(s => SC[s.type]).map(s => `<div class="blk scn${selected && selected.id === s.id ? ' sel' : ''}" data-k="scene" data-id="${s.id}" style="left:${X(s.start)}px;width:${Math.max(4, (s.end - s.start) * pps)}px">${SC[s.type]}${s.label ? ': ' + esc(s.label) : ''}</div>`).join('') + project.overlays.map(o => `<div class="blk${selected && selected.id === o.id ? ' sel' : ''}" data-k="over" data-id="${o.id}" style="left:${X(o.start)}px;width:${Math.max(4, (o.out - o.in) * pps)}px">▣ ${esc(media.get(o.mediaId)?.name || '')}</div>`).join('');
  $('#trText').innerHTML = project.texts.map(t => `<div class="blk${selected && selected.id === t.id ? ' sel' : ''}" data-k="text" data-id="${t.id}" style="left:${X(t.start)}px;width:${Math.max(4, (t.end - t.start) * pps)}px">${esc(t.text)}</div>`).join('');
  const mm = project.music && media.get(project.music.mediaId);
  $('#trMusic').innerHTML = mm ? `<div class="blk${selected && selected.kind === 'music' ? ' sel' : ''}" data-k="music" data-id="music" style="left:${X(0)}px;width:${Math.max(4, Math.min(T, mm.duration - (project.music.offset || 0)) * pps)}px">♪ ${esc(mm.name)}</div>` : '';
  $('#tDur').textContent = fmt(T);
}
function updateTimeUI(scroll) {
  $('#tCur').textContent = fmt(cur);
  if (scroll) { tl.scrollLeft = cur * pps; }
}
tl.addEventListener('scroll', () => {
  if (playing || exporting) return;
  const t = tl.scrollLeft / pps;
  if (Math.abs(t - cur) * pps < 1) return;
  renderAt(t, false);
}, { passive: true });
['pointerdown', 'wheel'].forEach(ev => tl.addEventListener(ev, () => { if (playing && !exporting) stop(); }, { passive: true }));
tlInner.addEventListener('click', e => {
  const b = e.target.closest('.blk');
  if (!b) { selected = null; renderTimeline(); return; }
  selected = { kind: b.dataset.k, id: b.dataset.id };
  renderTimeline();
  openTool({ clip: 'edit', text: 'text', over: 'over', music: 'music', scene: 'scenes' }[selected.kind]);
});
$('#tlZoom').addEventListener('click', e => {
  const z = +e.target.dataset.z; if (!z) return;
  pps = clamp(pps * (z > 0 ? 1.5 : 1 / 1.5), 6, 400);
  renderTimeline(); updateTimeUI(true);
});

// Mută textul trăgându-l pe ecran
let drag = null;
cv.addEventListener('pointerdown', e => {
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
  const hit = [...textBoxes].reverse().find(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
  if (!hit) { if (project.clips.length) (playing ? stop() : play()); return; }
  if (playing) stop();
  history.push(JSON.stringify(project)); future.length = 0;
  selected = { kind: 'text', id: hit.id };
  drag = { id: hit.id, r };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', e => {
  if (!drag) return;
  const t = project.texts.find(t => t.id === drag.id); if (!t) return;
  t.x = clamp((e.clientX - drag.r.left) / drag.r.width, 0.1, 0.9);
  t.y = clamp((e.clientY - drag.r.top) / drag.r.height, 0.05, 0.95);
  draw(cur);
});
cv.addEventListener('pointerup', () => { if (drag) { drag = null; changed(); openTool('text'); } });

// ================= Panouri =================
const sheet = $('#sheet'), sheetBody = $('#sheetBody');
let curTool = null, sheetActions = {};
function openSheet(tool, title, html) {
  curTool = tool;
  $('#sheetTitle').textContent = title;
  sheetBody.innerHTML = html;
  sheet.hidden = false;
  sheet.classList.toggle('tall', tool === 'lotview');
  document.querySelectorAll('#tools button').forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
}
function closeSheet() { sheet.hidden = true; curTool = null; document.querySelectorAll('#tools button').forEach(b => b.classList.remove('on')); }
$('#sheetClose').onclick = closeSheet;
sheetBody.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const f = sheetActions[b.dataset.a];
  if (f) f(b.dataset.v, b);
});
let inputHist = false;
sheetBody.addEventListener('input', e => {
  const f = sheetActions['in:' + e.target.dataset.i];
  if (!f) return;
  if (!inputHist) { history.push(JSON.stringify(project)); future.length = 0; inputHist = true; }
  f(e.target.type === 'checkbox' ? e.target.checked : e.target.value, e.target);
  renderTimeline(); renderAt(cur, false); save();
});
sheetBody.addEventListener('change', e => { inputHist = false; const f = sheetActions['ch:' + e.target.dataset.i]; if (f) f(e.target.value, e.target); });

const chips = (act, list, val) => `<div class="row">${list.map(([v, l]) => `<button class="chip${String(v) === String(val) ? ' on' : ''}" data-a="${act}" data-v="${v}">${l}</button>`).join('')}</div>`;
const COLORS = ['#ffffff', '#ffd400', '#ff3b5c', '#4de1ff', '#7bff6a', '#000000'];

function refreshSheet() { if (curTool && curTool !== 'lotview' && curTool !== 'result' && curTool !== 'home') openTool(curTool, true); }

function openTool(tool, refresh) {
  if (!refresh && curTool === tool && !sheet.hidden && !selected) { closeSheet(); return; }
  sheetActions = {};
  const A = sheetActions;
  if (tool === 'auto') {
    const o = autoOpts();
    const mm = project.music && media.get(project.music.mediaId);
    openSheet(tool, '✨ Montaj automat', `
      <p class="hint">Îmi dai videourile, iar eu fac montajul: tai pauzele și bâlbele, schimb cadrele ca să aibă ritm, pun subtitrări, titlu, imagini peste vorbitor și muzică.</p>
      <div class="lbl">Stilul (regulile stabilite)</div>${chips('style', [['dirijor', 'Dirijor (rețeta de bază)'], ['reset', 'RESET · Raluca'], ['liber', 'Liber']], o.style)}
      ${PRESETS[o.style] ? `<p class="hint">${o.style === 'reset' ? 'Calm, editorial: tăietură la 4-6 s, punch-in ușor, subtitrare pe mijloc (Champagne + cuvânt-cheie pe Burgundy), cârlig sus în primele 3 s, pașii 1-2-3 pe ecran plin când îi spune, cifrele pe ecran împărțit, obiectul numit pe ecran plin, capitole pe monolog, final Burgundy cu o singură acțiune, muzică la 0,35.' : 'Rețeta de bază: tai pauzele și leg frazele fără gol; la duble păstrez ultima (o poți alege pe alta); apropieri alternate de cameră la fiecare tăietură; subtitrare cuvânt cu cuvânt, cu cuvântul rostit în coral și cuvântul-cheie pe petrol; cârlig sus în primele 3 s; pașii 1-2-3 pe ecran când îi spui; cifrele pe ecran împărțit; lucrul numit pe ecran plin; cuvântul uriaș când nu s-a întâmplat nimic de 4-5 s; final cu o singură acțiune.'}</p>
      <div class="lbl">Cum arată ecranul</div>${chips('format', Object.entries(FORMATS), o.format)}
      ${o.format === 'stiluri' && o.style === 'dirijor' ? `<div class="lbl">Care stil</div>${chips('stil', [['rot', 'Se schimbă singur'], ...Object.entries(STILURI).map(([k, v]) => [k, k + ' · ' + v])], o.stil)}` : ''}
      <div class="lbl">Viteza vorbirii</div>${chips('speed', [[1, '1×'], [1.1, '1,1×'], [1.25, '1,25×'], [1.5, '1,5×']], o.speed)}
      <p class="hint">${{ dirijor: 'Regia VSL-urilor Dirijor: la 2-3 secunde altă lume, legată de ce spui (montajul, telefonul clientului, oferta, AI-ul cu serviciile, cântarul, plățile, linkul, departamentul, ceasul). Cadrul se schimbă de fiecare dată: ecran plin, lumea cu tine într-o bulă rotundă, tu întreg cu cuvintele mari deasupra capului, prim-plan. Între lumi trece banda coral.', harta: 'Sus se construiește harta a ceea ce spui: tu, clientul, celălalt, ofertele cu serviciile lor, AI, plățile, timpul și linkul. Fiecare piesă apare exact când o rostești, în coral cât e nouă, și rămâne pe tablă. Jos ești tu, cu peretele real. La comparații harta ia tot ecranul. Dacă videoul nu are personaje de business, se folosește regia Film.', film: 'Regia montajelor tale de pe laptop: ecranul trece la 2-3 secunde prin trei stări, niciodată aceeași de două ori la rând. Ești tu pe tot ecranul, cu o apropiere lentă; de sus coboară cartonașul ideii, cu o linie coral și cuvântul mare; sau ieși din cadru în jos și ecranul e al ideii, pe fundal petrol. La început, titlul cu ultimul cuvânt într-un bloc.', stiluri: 'Cele cinci stiluri aprobate (revistă, ecran împărțit, conversație, scena dirijorului, documentar). Fiecare video primește un stil diferit de ultimele 4. Pe ecran apare doar ce spui: unde nu e cifră sau „înainte / acum”, cadrul lipsește.', clasic: 'Tu pe tot ecranul; imaginile și cartonașele apar peste tine sau sus, pe rând.', studio: 'Sus, pe fundal închis: titlul fix și ilustrația ideii pe care o spui (cartonaș, fotografie, cifră, pași); când nu e nicio idee, o casetă în care se scrie fraza ta. Jos ești tu. Între ele, cuvântul pe care îl rostești.', panou: 'Fundal deschis cu grilă. Sus, fraza ta apare cuvânt cu cuvânt, cu cuvântul rostit în chenar. La mijloc, un panou alb pentru fiecare idee: numărul ideii, numele mare, bifele ideilor trecute și ilustrația sau fraza scrisă în timp ce o spui. Jos ești tu, în cadru, cu eticheta „IDEEA 2”.', lista: 'Fundal deschis cu titlul sus; tu într-un cadru rotunjit în dreapta; în stânga ideile numerotate 01, 02, 03 care se aprind pe rând; cuvântul rostit pe video; îndemnul jos, într-o capsulă.' }[o.format || 'clasic']}</p>
      <div class="lbl">Îndemnul de final</div><input type="text" data-i="cta" value="${esc(o.cta || '')}" placeholder="${esc(PRESETS[o.style].cta)}">` : `<div class="lbl">Ritm</div>${chips('pace', [['calm', 'Calm'], ['normal', 'Normal'], ['rapid', 'Rapid']], o.pace)}`}
      <label class="toggle">Subtitrări automate (AI) <input type="checkbox" data-i="captions" ${o.captions ? 'checked' : ''}></label>
      <div class="lbl">Limba</div>${chips('lang', [['ro', 'Română'], ['en', 'English']], o.lang)}
      <div class="lbl">Calitatea subtitrărilor</div>${chips('quality', [['fast', 'Rapidă'], ['best', 'Cea mai bună (mai lent)']], o.quality)}
      <div class="lbl">Ascultare exactă, cu fiecare reluare (ElevenLabs Scribe)</div>
      <input type="password" data-i="eleven" value="${esc(elevenKey())}" placeholder="Lipește aici cheia de pe elevenlabs.io (API Keys)" autocomplete="off">
      <p class="hint">${elevenKey() ? '✓ Cheia e pusă: ascult cu ElevenLabs Scribe, care scrie tot ce spui, cu fiecare reluare, la secundă. Folosește puțin din creditele ElevenLabs la fiecare montaj.' : 'Cu cheia ElevenLabs, reluările și bâlbele se aud și se taie corect.'}</p>
      <div class="lbl">Ascultare precisă în cloud (gratuit, Groq)</div>
      <input type="password" data-i="groq" value="${esc(groqKey())}" placeholder="Lipește aici cheia gratuită de pe console.groq.com" autocomplete="off">
      <p class="hint">${groqKey() ? '✓ Cheia e pusă: ascult cu Whisper mare, care aude româna corect. Fără internet, ascult pe telefon.' : 'Fără cheie ascult pe telefon (model mic, greșește uneori româna).'}</p>
      <label class="toggle">Lasă-mă să verific subtitrările înainte de export <input type="checkbox" data-i="review" ${o.review ? 'checked' : ''}></label>
      <div class="lbl">Titlu la început (opțional)</div>
      <input type="text" data-i="title" value="${esc(o.title || '')}" placeholder="Îl scot singur din ce spui, dacă îl lași gol">
      <label class="toggle">Exportă singur la final <input type="checkbox" data-i="autoExport" ${o.autoExport ? 'checked' : ''}></label>
      <div class="lbl">Muzică de fundal</div>
      <div class="row"><button class="act" data-a="music">${mm ? '♪ ' + esc(mm.name) : '♪ Alege muzică (opțional)'}</button></div>
      <button class="primary big" data-a="pick">Alege videourile și montează</button>
      ${media.size ? '<button class="ghost big" data-a="redo">Remontează ce am deja</button>' : ''}
      ${(project.takeGroups || []).length || (project.scenes || []).length ? `<div class="row">${(project.takeGroups || []).length ? `<button class="act" data-a="takes">🎞 Dublele (${project.takeGroups.length})</button>` : ''}${(project.scenes || []).length ? '<button class="act" data-a="scenes">🎬 Scenele</button>' : ''}<button class="act" data-a="subs">📝 Subtitrările</button></div>` : ''}
      ${lastRun ? '<button class="act" data-a="report" style="width:100%">📋 Trimite raportul montajului (pentru verificare)</button>' : ''}
      <p class="hint">Totul se face pe telefon. Pentru subtitrări descarc o singură dată un model (~80 MB), apoi merge și fără internet.</p>`);
    A.pace = v => { setAutoOpts({ pace: v }); refreshSheet(); };
    A.takes = () => openTool('takes');
    A.report = async () => {
      const f = new File([JSON.stringify(lastRun)], 'raport-montaj-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json', { type: 'application/json' });
      try { if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'Raport montaj' }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); toast('Am salvat raportul în Descărcări. Trimite-l în chat.', 6000);
    };
    A.scenes = () => openTool('scenes');
    A.subs = () => openTool('subs');
    A.style = v => { setAutoOpts({ style: v }); refreshSheet(); };
    A.speed = v => { setAutoOpts({ speed: +v }); refreshSheet(); toast('Apasă „Remontează ce am deja” ca să se aplice', 3000); };
    A.format = v => { setAutoOpts({ format: v }); if (v === 'stiluri') toast('Apasă „Remontează ce am deja” ca să se aplice', 3000); else if ((project.scenes || []).length || project.stil) { project.format = v; save(); draw(cur); } refreshSheet(); };
    A.stil = v => { setAutoOpts({ stil: v }); if (STILURI[v] && project.stil && !project.stil.vsl) { project.stil.id = v; save(); draw(cur); } refreshSheet(); };
    A['in:cta'] = v => setAutoOpts({ cta: v });
    A.lang = v => { setAutoOpts({ lang: v }); refreshSheet(); };
    A.quality = v => { setAutoOpts({ quality: v }); refreshSheet(); };
    A['in:review'] = v => setAutoOpts({ review: v });
    A['in:captions'] = v => setAutoOpts({ captions: v });
    A['in:autoExport'] = v => setAutoOpts({ autoExport: v });
    A['in:title'] = v => setAutoOpts({ title: v });
    A['in:eleven'] = v => { try { localStorage.setItem('elevenKey', String(v).trim()); } catch (e) {} };
    A['ch:eleven'] = () => refreshSheet();
    A['in:groq'] = v => { try { localStorage.setItem('groqKey', String(v).trim()); } catch (e) {} };
    A['ch:groq'] = () => refreshSheet();
    A.music = () => $('#fileMusic').click();
    A.pick = () => { ensureAudio(); $('#fileAuto').click(); };
    A.redo = () => { ensureAudio(); if (project.autoIds && project.autoIds.every(id => media.has(id))) return runAuto(project.autoIds, { noExport: true }); runAuto([...media.values()].filter(m => m.type !== 'audio' && !(project.media[m.id] || {}).stock && (!project.music || m.id !== project.music.mediaId)).map(m => m.id)); };
    return;
  }
  if (tool === 'media') {
    openSheet(tool, 'Media', `
      <div class="row"><button class="act" data-a="add">＋ Adaugă video / poze în montaj</button></div>
      <div class="list">${[...media.values()].filter(m => m.type !== 'audio').map(m => `
        <div class="item"><img src="${m.thumb || ''}" alt=""><div class="grow">${esc(m.name)}<div class="hint">${m.type === 'image' ? 'poză' : fmt(m.duration)}</div></div>
        <button class="chip" data-a="use" data-v="${m.id}">Pune la final</button></div>`).join('')}</div>`);
    A.add = () => $('#fileMedia').click();
    A.use = id => edit(() => project.clips.push(clipFromMedia(media.get(id))));
    return;
  }
  if (tool === 'edit') {
    const ci = selClip();
    if (!ci) return openSheet(tool, 'Editare', '<p class="hint">Adaugă întâi un video.</p>');
    if (!selected || selected.id !== ci.c.id) { selected = { kind: 'clip', id: ci.c.id }; renderTimeline(); }
    const c = ci.c, m = media.get(c.mediaId);
    const motion = !c.zoomTo ? 'none' : c.zoomTo > (c.zoom || 1) ? 'in' : 'out';
    openSheet(tool, `Clip ${ci.i + 1} din ${project.clips.length}`, `
      <div class="row">
        <button class="act" data-a="split">✂ Împarte aici</button>
        <button class="act" data-a="trimS">⇤ Taie începutul</button>
        <button class="act" data-a="trimE">⇥ Taie finalul</button>
        <button class="act" data-a="left">◀ Mută</button>
        <button class="act" data-a="right">Mută ▶</button>
        <button class="act" data-a="dup">⧉ Dublează</button>
        <button class="act danger" data-a="del">🗑 Șterge</button>
      </div>
      ${m && m.type === 'image' ? `<div class="lbl">Durată</div>${chips('idur', [[1, '1s'], [2, '2s'], [3, '3s'], [5, '5s'], [8, '8s']], Math.round(c.out - c.in))}` : `
      <div class="lbl">Viteză</div>${chips('speed', [[0.5, '0.5x'], [0.75, '0.75x'], [1, '1x'], [1.25, '1.25x'], [1.5, '1.5x'], [2, '2x'], [3, '3x']], c.speed || 1)}
      <div class="lbl">Volum ${Math.round((c.volume ?? 1) * 100)}%</div><input type="range" min="0" max="2" step="0.05" value="${c.volume ?? 1}" data-i="vol">`}
      <div class="lbl">Încadrare</div>${chips('fit', [['fill', 'Umple ecranul'], ['blur', 'Întreg + fundal'], ['fit', 'Întreg + negru']], c.fit || 'fill')}
      <div class="lbl">Zoom</div><input type="range" min="1" max="2" step="0.01" value="${c.zoom || 1}" data-i="zoom">
      <div class="lbl">Mișcare de cameră</div>${chips('motion', [['none', 'Fix'], ['in', 'Apropiere lentă'], ['out', 'Depărtare lentă']], motion)}
      <div class="lbl">Intrare în clip</div>${chips('trans', [['none', 'Tăietură'], ['punch', 'Punch'], ['fade', 'Prin negru'], ['flash', 'Flash'], ['zoom', 'Zoom']], c.transition || 'none')}
      <div class="lbl">Format video</div>${chips('aspect', Object.keys(ASPECTS).map(k => [k, k]), project.aspect)}`);
    const C = () => selClip().c;
    A.split = () => {
      const ci2 = clipAt(cur); if (!ci2) return;
      const at = srcAt(ci2), c2 = ci2.c;
      if (at - c2.in < 0.1 || c2.out - at < 0.1) return toast('Mută bara albă în interiorul clipului');
      edit(() => { const n = { ...c2, id: uid(), in: at, transition: 'none' }; c2.out = at; project.clips.splice(ci2.i + 1, 0, n); selected = { kind: 'clip', id: n.id }; });
    };
    A.trimS = () => { const ci2 = clipAt(cur); const at = srcAt(ci2); if (ci2.c.out - at < 0.1) return; edit(() => { ci2.c.in = at; }); renderAt(ci2.s); };
    A.trimE = () => { const ci2 = clipAt(cur); const at = srcAt(ci2); if (at - ci2.c.in < 0.1) return; edit(() => { ci2.c.out = at; }); };
    A.left = () => { const i = selClip().i; if (i > 0) edit(() => { const cl = project.clips; [cl[i - 1], cl[i]] = [cl[i], cl[i - 1]]; }); };
    A.right = () => { const i = selClip().i; if (i < project.clips.length - 1) edit(() => { const cl = project.clips; [cl[i + 1], cl[i]] = [cl[i], cl[i + 1]]; }); };
    A.dup = () => { const i = selClip().i; edit(() => project.clips.splice(i + 1, 0, { ...project.clips[i], id: uid() })); };
    A.del = () => { const i = selClip().i; edit(() => { project.clips.splice(i, 1); selected = null; }); if (!project.clips.length) closeSheet(); };
    A.idur = v => edit(() => { C().out = C().in + +v; });
    A.speed = v => edit(() => { C().speed = +v; });
    A.fit = v => edit(() => { C().fit = v; });
    A.motion = v => edit(() => { const c2 = C(), z = c2.zoom || 1; c2.zoomTo = v === 'none' ? null : v === 'in' ? z + 0.12 : Math.max(1, z - 0.12); if (v === 'out' && z < 1.12) { c2.zoom = 1.12; c2.zoomTo = 1; } });
    A.trans = v => edit(() => { C().transition = v; });
    A.aspect = v => edit(() => { project.aspect = v; setCanvasSize(PREVIEW); });
    A['in:vol'] = v => { C().volume = +v; const p = pool.get(C().mediaId + ':' + selClip().i % 2); if (p) setGain(p, +v); };
    A['in:zoom'] = v => { const c2 = C(); const d = c2.zoomTo ? c2.zoomTo - (c2.zoom || 1) : 0; c2.zoom = +v; if (c2.zoomTo) c2.zoomTo = +v + d; };
    return;
  }
  if (tool === 'text') {
    const t = selText();
    openSheet(tool, 'Text', `
      <div class="row"><button class="act" data-a="add">＋ Text nou aici</button><button class="act" data-a="addTitle">＋ Titlu aici</button></div>
      <div class="row"><button class="act" data-a="subs">📝 Verifică și corectează subtitrările</button></div>
      ${t ? `
      <textarea data-i="txt">${esc(t.text)}</textarea>
      <div class="lbl">Stil</div>${chips('style', [['caption', 'Subtitrare'], ['title', 'Titlu'], ['plain', 'Simplu']], t.style)}
      <div class="lbl">Culoare</div><div class="row">${COLORS.map(c => `<button class="sw${t.color === c ? ' on' : ''}" style="background:${c}" data-a="color" data-v="${c}"></button>`).join('')}</div>
      <div class="lbl">Accent</div><div class="row">${COLORS.map(c => `<button class="sw${t.accent === c ? ' on' : ''}" style="background:${c}" data-a="accent" data-v="${c}"></button>`).join('')}</div>
      <div class="lbl">Mărime</div><input type="range" min="0.5" max="2" step="0.05" value="${t.size || 1}" data-i="size">
      <div class="lbl">Poziție (sau trage textul pe ecran)</div>${chips('pos', [[0.16, 'Sus'], [0.5, 'Mijloc'], [0.72, 'Jos']], t.y)}
      <div class="lbl">Cât stă pe ecran</div>${chips('dur', [[1, '1s'], [2, '2s'], [3, '3s'], [5, '5s'], [10, '10s'], ['all', 'Tot videoul']], '')}
      <div class="row"><button class="act" data-a="here">Începe de aici</button><button class="act danger" data-a="del">🗑 Șterge textul</button></div>
      ` : `<p class="hint">Atinge un text pe linia galbenă ca să-l modifici. ${project.texts.length} texte în proiect.</p>
      ${project.texts.length ? '<div class="row"><button class="act danger" data-a="delAll">Șterge toate textele</button></div>' : ''}`}`);
    const T = () => selText();
    const add = style => edit(() => {
      const n = { id: uid(), text: style === 'title' ? 'TITLUL TĂU' : 'Scrie aici', start: cur, end: Math.min(cur + 3, Math.max(cur + 1, totalDur())), style, x: 0.5, y: style === 'title' ? 0.16 : 0.72, size: 1, color: '#ffffff', accent: style === 'title' ? '#ff3b5c' : '#ffd400' };
      project.texts.push(n); selected = { kind: 'text', id: n.id };
    });
    A.add = () => add('caption');
    A.addTitle = () => add('title');
    A.subs = () => openTool('subs');
    A.style = v => edit(() => { T().style = v; });
    A.color = v => edit(() => { T().color = v; });
    A.accent = v => edit(() => { T().accent = v; });
    A.pos = v => edit(() => { T().y = +v; T().x = 0.5; });
    A.dur = v => edit(() => { const t2 = T(); if (v === 'all') { t2.start = 0; t2.end = totalDur(); } else t2.end = t2.start + +v; });
    A.here = () => edit(() => { const t2 = T(); const d = t2.end - t2.start; t2.start = cur; t2.end = cur + d; });
    A.del = () => edit(() => { project.texts = project.texts.filter(x => x !== T()); selected = null; });
    A.delAll = () => edit(() => { project.texts = []; });
    A['in:txt'] = v => { T().text = v; };
    A['in:size'] = v => { T().size = +v; };
    return;
  }
  if (tool === 'takes') {
    const gs = project.takeGroups || [];
    openSheet(tool, '🎞 Dublele', `
      <p class="hint">Frazele pe care le-ai spus de mai multe ori. Am păstrat ultima dublă. Ascultă-le și alege alta dacă vrei: refac montajul, iar dublele se leagă fără pauză.</p>
      <video id="takePrev" playsinline style="width:100%;max-height:22dvh;border-radius:10px;background:#000" hidden></video>
      <div class="list">${gs.map(g => `<div class="item" style="flex-direction:column;align-items:stretch">
        <div>„${esc(g.items[g.keep].text)}”</div>
        <div class="row" style="margin:6px 0 0">${g.items.map((it, k) => `<button class="chip" data-a="hear" data-v="${g.key}|${k}">▶ ${k + 1}</button><button class="chip${k === g.keep ? ' on' : ''}" data-a="pick" data-v="${g.key}|${k}">${k === g.keep ? '✓ Păstrată' : 'Alege ' + (k + 1)}</button>`).join('')}</div></div>`).join('') || '<p class="hint">N-am găsit duble în ultimul montaj.</p>'}</div>`);
    const find = v => { const [key, k] = v.split('|'); const g = gs.find(x => x.key === key); return [g, +k]; };
    A.hear = v => {
      const [g, k] = find(v); const it = g.items[k]; const vid = $('#takePrev');
      vid.hidden = false; vid.src = media.get(it.mediaId).url; vid.currentTime = it.s;
      vid.ontimeupdate = () => { if (vid.currentTime >= it.e + 0.2) vid.pause(); };
      vid.play().catch(() => {});
    };
    A.pick = v => {
      const [g, k] = find(v);
      project.takeChoice = { ...(project.takeChoice || {}), [g.key]: k };
      runAuto(project.autoIds || [], { noExport: true }).then(() => openTool('takes', true));
    };
    return;
  }
  if (tool === 'scenes') {
    const NAMES = { quote: 'Replica în balon', card: 'Cartonașul cu ideea', photo: 'Fotografie reală (jumătate de ecran)', kw: 'Cuvântul uriaș', hook: 'Cârligul (primele secunde)', steps: 'Pașii pe ecran plin', fact: 'Cifra (ecran împărțit)', concept: 'Obiectul pe ecran plin', end: 'Finalul', chapters: 'Capitolele', metaphor: 'Metafora (iconița care ține tot clipul)', progress: 'Bara de progres', phone: 'Filmarea intră în telefon' };
    const sc = (project.scenes || []).slice().sort((a, b) => a.start - b.start);
    const field = s => s.type === 'hook' ? `<input type="text" data-i="sv" data-id="${s.id}" data-f="text" value="${esc(s.text)}">`
      : s.type === 'end' ? `<input type="text" data-i="sv" data-id="${s.id}" data-f="cta" value="${esc(s.cta)}">`
      : s.type === 'fact' ? `<input type="text" data-i="sv" data-id="${s.id}" data-f="value" value="${esc(s.value)}" style="max-width:70px"><input type="text" data-i="sv" data-id="${s.id}" data-f="label" value="${esc(s.label || '')}">`
      : s.type === 'photo' ? `<input type="text" data-i="sv" data-id="${s.id}" data-f="label" value="${esc(s.label)}"><button class="chip" data-a="nextPhoto" data-v="${s.id}">🔄 Altă imagine</button><button class="chip" data-a="toCard" data-v="${s.id}">Fără imagine</button>`
      : s.type === 'concept' || s.type === 'kw' || s.type === 'card' ? `<input type="text" data-i="sv" data-id="${s.id}" data-f="label" value="${esc(s.label)}">`
      : s.type === 'steps' ? s.items.map((it, k) => `<input type="text" data-i="sv" data-id="${s.id}" data-f="item${k}" value="${esc(it.label)}">`).join('') : '';
    openSheet(tool, '🎬 Scenele regizorului', `
      <p class="hint">Ce pune regizorul peste filmare, pe cuvintele rostite. Poți schimba textul sau scoate o scenă.</p>
      <div class="lbl">Cuvintele mele vizuale (${Object.keys(getMyWords()).length})</div>
      <p class="hint">Când spui cuvântul, apare imaginea. Scrie cuvântul cum îl rostești și ce imagine vrei (poți scrie în engleză, găsește mai bine).</p>
      <div class="row"><input type="text" id="mwA" placeholder="cuvântul (ex: dirijor)" style="flex:1"><input type="text" id="mwB" placeholder="imaginea (ex: orchestra conductor)" style="flex:1"></div>
      <div class="row"><button class="act" data-a="addWord">＋ Adaugă cuvântul</button></div>
      <div class="list">${Object.entries(getMyWords()).map(([k, v]) => `<div class="item"><div class="grow">${esc(k)} → <b>${esc(v)}</b></div><button class="chip" data-a="delWord" data-v="${esc(k)}">✕</button></div>`).join('')}</div>
      <div class="lbl">Scenele din montaj</div>
      <div class="list">${sc.map(s => `<div class="item" style="flex-wrap:wrap"><button class="chip" data-a="go" data-v="${s.id}">${fmt(s.start)}</button><div class="grow">${NAMES[s.type] || s.type}</div><button class="chip" data-a="del" data-v="${s.id}">✕</button>${field(s) ? `<div style="display:flex;gap:6px;width:100%;flex-wrap:wrap">${field(s)}</div>` : ''}</div>`).join('') || '<p class="hint">Nu sunt scene. Folosește ✨ Auto cu stilul RESET sau Dirijor.</p>'}</div>`);
    A.go = id => { const s = project.scenes.find(x => x.id === id); if (s) renderAt(Math.min(totalDur(), s.start + 0.6)); };
    A.del = id => edit(() => { project.scenes = project.scenes.filter(x => x.id !== id); });
    A.addWord = () => {
      const w = $('#mwA').value.trim(), q = $('#mwB').value.trim();
      if (!w) return toast('Scrie cuvântul');
      setMyWords({ ...getMyWords(), [w.toLowerCase()]: q || w });
      toast('Salvat. La următorul montaj apare imaginea pe cuvântul ăsta.'); refreshSheet();
    };
    A.delWord = k => { const o = getMyWords(); delete o[k]; setMyWords(o); refreshSheet(); };
    A.toCard = id => edit(() => { const s = project.scenes.find(x => x.id === id); if (s) { s.type = 'card'; delete s.mediaId; } });
    A.nextPhoto = async id => {
      const s = project.scenes.find(x => x.id === id); if (!s || !s.query) return;
      busy('Caut altă imagine…', 1);
      const ph = await photoFor(s.query, (s.idx ?? -1) + 1);
      unbusy();
      if (!ph) return toast('N-am găsit altă imagine');
      edit(() => { s.mediaId = ph.id; s.credit = ph.credit; s.idx = ph.idx; });
      renderAt(s.start + 0.8); refreshSheet();
    };
    A['in:sv'] = (v, el) => {
      const s = project.scenes.find(x => x.id === el.dataset.id); if (!s) return;
      const f = el.dataset.f;
      if (f.startsWith('item')) s.items[+f.slice(4)].label = v; else s[f] = v;
    };
    return;
  }
  if (tool === 'subs') {
    const subs = project.texts.filter(t => t.style === 'caption').sort((a, b) => a.start - b.start);
    const fx = Object.entries(getFixes());
    const hook = (project.scenes || []).find(sc => sc.type === 'hook');
    openSheet(tool, '📝 Subtitrări', `
      ${hook ? `<div class="lbl">Titlul de sus (cârligul)</div><div class="row"><input type="text" data-i="hook" data-orig="${esc(hook.text)}" value="${esc(hook.text)}" style="flex:1"></div>` : ''}
      <div class="lbl">Subtitrările</div>
      <p class="hint">Atinge ora ca să vezi locul. Corectează direct în căsuță. Ce corectezi o dată, țin minte: repar și în restul videoului, și în toate videourile de acum înainte.</p>
      <div class="list">${subs.map(t => `<div class="item"><button class="chip" data-a="go" data-v="${t.id}">${fmt(t.start)}</button><input type="text" data-i="sub" data-id="${t.id}" data-orig="${esc(t.text)}" value="${esc(t.text)}"><button class="chip" data-a="delSub" data-v="${t.id}">✕</button></div>`).join('') || '<p class="hint">Nu sunt subtitrări în proiect.</p>'}</div>
      <div class="lbl">Cuvintele mele (${fx.length})</div>
      <p class="hint">Scrie aici ce greșește des și cum e corect. Se aplică singur de fiecare dată.</p>
      <div class="row"><input type="text" id="fxA" placeholder="greșit (ex: aprobare)" style="flex:1"><input type="text" id="fxB" placeholder="corect (ex: a prospera)" style="flex:1"></div>
      <div class="row"><button class="act" data-a="addFix">＋ Adaugă corectura</button>${subs.length ? '<button class="act" data-a="applyAll">Aplică-le pe tot videoul</button>' : ''}</div>
      <div class="list">${fx.map(([k, v]) => `<div class="item"><div class="grow">${esc(k)} → <b>${esc(v)}</b></div><button class="chip" data-a="delFix" data-v="${esc(k)}">✕</button></div>`).join('')}</div>
      ${subs.length ? '<button class="primary big" data-a="export">Arată bine — Exportă</button>' : ''}`);
    const fixAll = () => {
      let n = 0;
      const fx = (o, k) => { if (o && typeof o[k] === 'string') { const v = applyFixes(o[k]); if (v !== o[k]) { o[k] = v; n++; } } };
      project.texts.forEach(t => fx(t, 'text'));
      (project.scenes || []).forEach(sc => { ['text', 'label', 'cta'].forEach(k => fx(sc, k)); (sc.items || []).forEach(it => fx(it, 'label')); });
      return n;
    };
    A.go = id => { const t = project.texts.find(x => x.id === id); if (t) { selected = { kind: 'text', id }; renderTimeline(); renderAt(t.start + 0.05); } };
    A['in:sub'] = (v, el) => { const t = project.texts.find(x => x.id === el.dataset.id); if (t) t.text = v; };
    A['ch:sub'] = (v, el) => {
      const learned = learnFix(el.dataset.orig, v);
      el.dataset.orig = v;
      if (!learned.length) return;
      let n = 0;
      edit(() => { n = fixAll(); });
      toast(`Am învățat: ${learned.map(([a, b]) => `„${a}” → „${b}”`).join(', ')}${n ? `. Am corectat și în alte ${n} locuri.` : ''}`);
    };
    A['in:hook'] = v => { if (hook) { hook.text = v; renderAt(0.5); } };
    A['ch:hook'] = (v, el) => { if (!hook) return; edit(() => { hook.text = v; }); el.dataset.orig = v; toast('Titlul e schimbat'); };
    A.delSub = id => edit(() => { project.texts = project.texts.filter(t => t.id !== id); });
    A.addFix = () => {
      const a = $('#fxA').value.trim(), b = $('#fxB').value.trim();
      if (!a || !b) return toast('Scrie și cuvântul greșit, și pe cel corect');
      const f = getFixes(); f[a.toLowerCase()] = b; setFixes(f);
      let n = 0; edit(() => { n = fixAll(); });
      toast(n ? `Am corectat în ${n} locuri` : 'Salvat. Îl repar de acum înainte.');
      refreshSheet();
    };
    A.applyAll = () => { let n = 0; edit(() => { n = fixAll(); }); toast(n ? `Am corectat în ${n} locuri` : 'Nimic de corectat'); };
    A.delFix = k => { const f = getFixes(); delete f[k]; setFixes(f); refreshSheet(); };
    A.export = () => openTool('export');
    return;
  }
  if (tool === 'music') {
    const mu = project.music, mm = mu && media.get(mu.mediaId);
    openSheet(tool, 'Muzică', `
      <div class="row"><button class="act" data-a="pick">♪ ${mm ? 'Schimbă muzica' : 'Alege muzică de pe telefon'}</button></div>
      ${mm ? `<p>♪ ${esc(mm.name)}</p>
      <div class="lbl">Volum muzică</div><input type="range" min="0" max="1" step="0.01" value="${mu.volume}" data-i="mvol">
      <div class="lbl">Pornește muzica de la secunda ${Math.round(mu.offset || 0)}</div><input type="range" min="0" max="${Math.max(1, Math.floor(mm.duration - 1))}" step="1" value="${mu.offset || 0}" data-i="moff">
      <div class="lbl">Sunetul din clipuri</div>
      <div class="row"><button class="act" data-a="mute">🔇 Fără sunet în clipuri</button><button class="act" data-a="unmute">🔊 Cu sunet în clipuri</button></div>
      <div class="row"><button class="act danger" data-a="rm">🗑 Scoate muzica</button></div>` : '<p class="hint">Poți alege orice fișier audio sau chiar un video (iau sunetul din el).</p>'}`);
    A.pick = () => $('#fileMusic').click();
    A.rm = () => edit(() => { project.music = null; });
    A.mute = () => edit(() => project.clips.forEach(c => { c.volume = 0; }));
    A.unmute = () => edit(() => project.clips.forEach(c => { c.volume = 1; }));
    A['in:mvol'] = v => { project.music.volume = +v; if (musicP) setGain(musicP, +v); };
    A['in:moff'] = v => { project.music.offset = +v; };
    return;
  }
  if (tool === 'look') {
    openSheet(tool, 'Filtre și efecte', `
      <div class="lbl">Aspect</div>${chips('look', Object.entries(LOOKS), project.look)}
      <div class="lbl">Luminozitate</div><input type="range" min="-0.6" max="0.6" step="0.02" value="${project.bright || 0}" data-i="bright">
      <label class="toggle">Margini întunecate (vignetă) <input type="checkbox" data-i="vig" ${project.vignette ? 'checked' : ''}></label>
      <label class="toggle">Apariție din negru la început <input type="checkbox" data-i="fin" ${project.fadeIn ? 'checked' : ''}></label>
      <label class="toggle">Dispariție în negru la final <input type="checkbox" data-i="fout" ${project.fadeOut ? 'checked' : ''}></label>
      <div class="lbl">Tranziție între toate clipurile</div>${chips('allTr', [['none', 'Tăietură'], ['punch', 'Punch'], ['fade', 'Prin negru'], ['flash', 'Flash'], ['zoom', 'Zoom']], '')}`);
    A.look = v => edit(() => { project.look = v; });
    A.allTr = v => edit(() => project.clips.forEach((c, i) => { if (i) c.transition = v; }));
    A['in:bright'] = v => { project.bright = +v; };
    A['in:vig'] = v => { project.vignette = v; };
    A['in:fin'] = v => { project.fadeIn = v; };
    A['in:fout'] = v => { project.fadeOut = v; };
    return;
  }
  if (tool === 'over') {
    const o = selOver();
    openSheet(tool, 'Imagini peste video', `
      <p class="hint">Pune o poză sau un clip peste vorbitor (sunetul vorbitorului continuă). Bun pentru hărți, pași, exemple.</p>
      <div class="row"><button class="act" data-a="add">＋ Pune poză / video aici</button></div>
      ${o ? `
      <div class="lbl">Cât stă</div>${chips('dur', [[1.5, '1.5s'], [2, '2s'], [3, '3s'], [5, '5s'], [8, '8s']], o.out - o.in)}
      <div class="lbl">Încadrare</div>${chips('fit', [['fill', 'Umple ecranul'], ['blur', 'Întreg + fundal'], ['fit', 'Întreg + negru']], o.fit)}
      <div class="lbl">Mișcare</div>${chips('motion', [['on', 'Apropiere lentă'], ['off', 'Fix']], o.zoomTo ? 'on' : 'off')}
      <div class="row"><button class="act" data-a="here">Începe de aici</button><button class="act danger" data-a="del">🗑 Șterge</button></div>` : ''}`);
    const O = () => selOver();
    A.add = () => $('#fileOver').click();
    A.dur = v => edit(() => { const o2 = O(); const m = media.get(o2.mediaId); o2.out = o2.in + (m.type === 'video' ? Math.min(+v, m.duration - o2.in) : +v); });
    A.fit = v => edit(() => { O().fit = v; });
    A.motion = v => edit(() => { O().zoom = 1; O().zoomTo = v === 'on' ? 1.12 : null; });
    A.here = () => edit(() => { O().start = cur; });
    A.del = () => edit(() => { project.overlays = project.overlays.filter(x => x !== O()); selected = null; });
    return;
  }
  if (tool === 'home') {
    openSheet(tool, 'Proiect', `
      <div class="row"><button class="act danger" data-a="new">Începe un proiect nou</button></div>
      <p class="hint">Proiectul se salvează singur pe telefon. Ca s-o ai ca aplicație: în meniul browserului alege „Adaugă pe ecranul principal”.</p>
      <p class="hint">Versiunea aplicației: 31.12.2026 · v47 (📦 Lot: videourile publicate se mută în Drive și se pot salva pe telefon).</p>
      <p class="hint">Exportul se face în timp real (un video de 60s durează ~60s). Ține ecranul aprins și aplicația deschisă.</p>`);
    A.new = async () => {
      if (!confirm('Șterg proiectul curent și pornesc unul nou?')) return;
      resetProject();
    };
  }
  if (tool === 'lot') return openLot(A);
  if (tool === 'export') {
    openSheet(tool, 'Exportă', `
      <div class="lbl">Calitate</div>
      <div class="row"><button class="act" data-a="go" data-v="1920">1080p (recomandat)</button><button class="act" data-a="go" data-v="1280">720p (mai rapid)</button></div>
      <p class="hint">Durează cât videoul (${fmt(totalDur())}). Ține ecranul aprins.</p>`);
    A.go = v => exportVideo(+v);
  }
}

function resetProject() {
  stop();
  for (const id of Object.keys(project.media)) db.delMedia(id);
  pool.forEach(p => p.el.remove()); pool.clear();
  if (musicP) { musicP.el.remove(); musicP = null; }
  media.clear();
  history.length = 0; future.length = 0;
  project = newProject(); selected = null; cur = 0;
  setCanvasSize(PREVIEW);
  changed(); closeSheet();
}

// ================= Auto =================
const AUTO_DEF = { pace: 'normal', captions: true, lang: 'ro', title: '', autoExport: true, quality: 'best', style: 'dirijor', cta: '', format: 'stiluri', stil: 'rot', speed: 1.1 };
function elevenKey() { try { return localStorage.getItem('elevenKey') || ''; } catch (e) { return ''; } }
const asrTag = () => elevenKey() ? '+scribe' : groqKey() ? '+cloud' : '';
function groqKey() { try { return localStorage.getItem('groqKey') || ''; } catch (e) { return ''; } }
function autoOpts() { try { const st = JSON.parse(localStorage.getItem('autoOpts') || '{}'); if (!st.q2) { st.q2 = 1; st.quality = 'best'; localStorage.setItem('autoOpts', JSON.stringify(st)); } if (!st.q3) { st.q3 = 1; if (!st.format || st.format === 'film') st.format = 'harta'; localStorage.setItem('autoOpts', JSON.stringify(st)); } if (!st.q4) { st.q4 = 1; if (!st.format || st.format === 'harta' || st.format === 'studio') st.format = 'dirijor'; localStorage.setItem('autoOpts', JSON.stringify(st)); } if (!st.q6) { st.q5 = st.q6 = 1; st.speed = 1.1; localStorage.setItem('autoOpts', JSON.stringify(st)); } if (!st.q7) { st.q7 = 1; if (!st.format || st.format === 'dirijor') st.format = 'stiluri'; localStorage.setItem('autoOpts', JSON.stringify(st)); } return { ...AUTO_DEF, ...st }; } catch (e) { return { ...AUTO_DEF }; } }
const stiluriFolosite = () => { try { return JSON.parse(localStorage.getItem('stiluriFolosite') || '[]'); } catch (e) { return []; } };
function alegeStil(o) {
  const id = STILURI[o.stil] ? o.stil : nextStil(stiluriFolosite());
  localStorage.setItem('stiluriFolosite', JSON.stringify(pushStil(stiluriFolosite(), id)));
  return id;
}
function setAutoOpts(p) { localStorage.setItem('autoOpts', JSON.stringify({ ...autoOpts(), ...p })); }

async function runAuto(ids, extra = {}) {
  if (!ids.length) return toast('Nu am primit niciun video');
  const o = autoOpts();
  if (extra.lot) o.title = ''; // titlul scris de mână e al unui singur video
  // „Parte de VSL”: rețeta Dirijor, stilul E, mereu cu subtitrări, fără titlu și fără îndemn
  if (extra.vsl) Object.assign(o, { style: 'dirijor', format: 'stiluri', captions: true, title: '', cta: '' });
  // stilurile A-E sunt ale lui Dirijor; RESET rămâne ca înainte
  if (o.format === 'stiluri' && o.style !== 'dirijor') o.format = 'dirijor';
  const preset = PRESETS[o.style] || null;
  const pace = preset ? preset.pace : o.pace;
  stop(); closeSheet();
  project.analysis = project.analysis || {};
  try {
    const items = [];
    let k = 0;
    for (const id of ids) {
      const m = media.get(id);
      busy(`Mă uit la materialul ${k + 1} din ${ids.length}…`, k / ids.length);
      let analysis = { segments: [], ratio: 0 };
      if (m.type === 'video') {
        try {
          const audio = await decodeAudio(m.blob);
          const sp = detectSpeech(envelope(mono(audio), audio.sampleRate), pace);
          analysis = { ...sp, audio };
        } catch (e) { /* video fără sunet */ }
      }
      items.push({ media: m, analysis });
      k++;
    }
    let music = null, musicBeats = null;
    if (project.music && media.get(project.music.mediaId)) {
      music = media.get(project.music.mediaId);
      busy('Ascult ritmul muzicii…', 1);
      try { const a = await decodeAudio(music.blob); musicBeats = detectBeats(mono(a), a.sampleRate); } catch (e) {}
    }
    if (o.captions || preset) {
      const talk = items.filter(it => it.analysis.ratio > 0.3 && it.analysis.audio);
      for (let i = 0; i < talk.length; i++) {
        const cached = project.analysis[talk[i].media.id];
        if (cached && cached.v === 8 && cached.lang === o.lang && cached.quality === o.quality + asrTag() && cached.transcript) {
          talk[i].analysis.transcript = cached.transcript.map(c => ({ ...c, w: c.w && c.w.map(x => ({ ...x })), text: applyFixes(c.text) }));
          continue;
        }
        try {
          const tr = await transcribe(talk[i].analysis.audio, o.lang, s => busy(talk.length > 1 ? `${s} (${i + 1}/${talk.length})` : s, null), o.quality);
          project.analysis[talk[i].media.id] = { v: 8, lang: o.lang, quality: o.quality + asrTag(), mode: window.__asrMode || '', transcript: tr.map(c => ({ ...c, w: c.w && c.w.map(x => ({ ...x })) })) };
          tr.forEach(c => { c.text = applyFixes(c.text); });
          talk[i].analysis.transcript = tr;
        } catch (e) {
          console.warn(e);
          asrErr = String(e && e.message || e).slice(0, 120); toast('Subtitrările n-au mers acum (e nevoie de internet prima dată). Continui fără ele.');
          break;
        }
      }
    }
    busy('Fac montajul…', 1);
    const r = direct({ items, music, musicBeats, options: { ...o, preset, takeChoice: project.takeChoice || {} }, timeline: timelineFn });
    // raportul montajului: ce s-a auzit (cuvânt cu secunda lui), ce s-a tăiat și ce a rămas; se trimite din ✨ Auto
    lastRun = { app: VERSION_TAG, when: new Date().toISOString(), heardMode: (window.__asrMode || ''), error: asrErr || window.__asrErr || '', options: { style: o.style, format: o.format, quality: o.quality, lang: o.lang },
      media: items.map(it => ({ id: it.media.id, name: it.media.name, dur: it.media.duration, speech: (it.analysis.segments || []).map(x => x.map(v => +v.toFixed(2))),
        sentences: (it.analysis.transcript || []).map(c => ({ text: c.text, s: +(+c.s).toFixed(2), e: +(+c.e).toFixed(2), w: (c.w || []).map(x => [x.w, +x.s.toFixed(2), +x.e.toFixed(2), x.cut ? 1 : 0]) })) })),
      clips: r.clips.map(c => [c.mediaId, +c.in.toFixed(2), +c.out.toFixed(2)]), takes: (r.takes || []).map(g => g.items.map(i => [+i.s.toFixed(2), +i.e.toFixed(2), i.text])) };
    if (!o.captions) r.texts = r.texts.filter(t => t.style !== 'caption');
    if (!r.clips.length) { unbusy(); if (extra.lot) throw new Error('N-am găsit vorbire de montat'); return toast('N-am găsit nimic de montat în fișierele astea'); }
    edit(() => {
      project.clips = r.clips; project.overlays = r.overlays;
      project.texts = preset ? r.texts.filter(t => t.style !== 'title') : r.texts;
      project.styleId = preset ? o.style : null;
      project.autoIds = ids;
      project.takeGroups = (r.takes || []).map(g => ({ key: g.key, keep: g.keep, items: g.items.map(i => ({ mediaId: i.mediaId, s: i.s, e: i.e, text: i.text })) }));
      project.words = r.words; project.sentences = r.sentences; project.format = preset ? (o.format || 'dirijor') : 'clasic';
      project.scenes = preset ? planScenes(o.style, totalDur(r.clips), r.words, r.sentences, { title: o.title, cta: o.cta, myWords: getMyWords() }) : [];
      if (r.music) project.music = r.music;
      project.look = r.look; project.fadeOut = !preset; project.fadeIn = false;
      delete project.stil;
      if (preset && o.format === 'stiluri') {
        project.stil = extra.vsl ? { id: 'E', vsl: true, part: extra.vsl, list: extra.list } : { id: extra.stil || alegeStil(o), title: o.title, cta: o.cta };
        project.scenes = project.scenes.filter(s => s.type === 'progress' && !extra.vsl);
        // apropierile rămân mici, ca textul de sus să nu ajungă pe cap
        project.clips.forEach(c => { c.zoom = Math.min(c.zoom || 1, 1.07); if (c.zoomTo) c.zoomTo = Math.min(c.zoomTo, 1.07); c.panY = 0; });
      }
    });
    items.forEach(it => { if (it.analysis) delete it.analysis.audio; });
    if ((project.scenes || []).some(sc => sc.type === 'photo')) { busy('Caut imagini reale pentru ce spui…', 1); await addPhotos(project.scenes); save(); }
    selected = null;
    unbusy();
    setCanvasSize(PREVIEW);
    renderAt(0);
    if (extra.lot) { const err = asrErr; asrErr = ''; if (err) throw new Error('N-am putut asculta vocea: ' + err); return true; }
    const saved = ids.reduce((a, id) => a + (media.get(id).type === 'video' ? media.get(id).duration : 0), 0) - totalDur();
    const ns = (project.scenes || []).filter(s => ['steps', 'fact', 'concept', 'card', 'photo', 'kw'].includes(s.type)).length;
    const nt = (r.takes || []).length;
    toast(r.mode === 'talking' ? `Gata montajul: ${fmt(totalDur())}${saved > 1 ? `, am scos ${Math.round(saved)}s de pauze` : ''}${nt ? `, ${nt} fraze cu duble (am păstrat ultima)` : ''}${r.wordCuts ? `, ${r.wordCuts} bâlbe și cuvinte repetate` : ''}${ns ? `, ${ns} scene pe ecran` : ''}${heard()}` : `Gata montajul pe ritm: ${fmt(totalDur())}`, 12000);
    if (o.review && project.texts.some(t => t.style === 'caption')) { openTool('subs'); toast('Verifică subtitrările, apoi apasă „Exportă”'); }
    else if (o.autoExport && !extra.noExport) setTimeout(() => exportVideo(1920), 600);
  } catch (e) {
    console.error(e);
    unbusy();
    if (extra.lot) throw e;
    toast('Ceva n-a mers: ' + (e.message || e));
  }
}

// ================= Lot (mai multe videouri) =================
let inLot = false, hidden = false;
document.addEventListener('visibilitychange', () => { if (document.hidden) hidden = true; });
const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…'; };
const aboutVideo = () => { const text = (project.sentences || []).map(s => s.text).join(' '); const vsl = project.stil && project.stil.vsl ? { list: project.stil.list, vsl: true, part: project.stil.part, title: vslTitle(project.stil.part, project.media[project.clips[0]?.mediaId]?.name) } : null; return { dur: +totalDur().toFixed(1), title: cut((project.sentences || [])[0]?.text, 80), text: text.slice(0, 7900), ...vsl }; };

// scoate din memorie și din salvare tot ce ține de videoul curent al lotului; playerele se păstrează
function dropLotMedia(keepId) {
  for (const id of Object.keys(project.media)) {
    if (id === keepId) continue;
    const m = media.get(id);
    for (const [k, p] of [...pool]) if (k.startsWith(id + ':')) { p.el.pause(); p.el.removeAttribute('src'); p.el.load(); pool.delete(k); spare.push(p); }
    if (m) { URL.revokeObjectURL(m.url); media.delete(id); }
    db.delMedia(id);
  }
}
async function renderOne(src, it, pos) {
  const tag = `Video ${pos.done + 1} din ${pos.total}\n`;
  const mus = before.music && media.get(before.music.mediaId) ? { ...before.music } : null;
  // stilul se alege o singură dată pe video, ca reluarea randării să nu-l schimbe
  const o = autoOpts(), stil = !it.vsl && o.style === 'dirijor' && o.format === 'stiluri' ? alegeStil(o) : null;
  for (let attempt = 1; ; attempt++) {
    project = newProject(); selected = null; cur = 0;
    if (mus) { project.music = mus; project.media[mus.mediaId] = before.media[mus.mediaId]; }
    setupMusic();
    try {
      const id = uid();
      const m = await loadMedia(id, src, it.name);
      if (m.type !== 'video' || !m.duration) throw new Error('Nu pot deschide fișierul');
      await runAuto([id], { lot: true, vsl: it.vsl ? it.part : 0, stil });
      while (document.hidden) await new Promise(r => setTimeout(r, 500));
      hidden = false;
      const blob = await exportVideo(1920, tag);
      if (!blob) return null;
      // telefonul a trecut în alt ecran sau playerul s-a blocat: videoul ar avea imagini înghețate, deci se reface
      const broken = hidden || stuck > Math.max(1, totalDur() * 0.03);
      if (!broken) return { blob, ...aboutVideo() };
      if (attempt >= 3) throw new Error(hidden ? 'Randarea a fost întreruptă: ține aplicația deschisă' : 'Telefonul s-a blocat la randare');
    } finally { dropLotMedia(mus && mus.mediaId); }
  }
}
let before = null;
async function startLot(listId) {
  const l = lot.state().lists.find(x => x.id === listId);
  if (inLot || !l || !lot.state().items.some(i => i.st === 'asteapta' && l.ids.includes(i.id))) return toast('Nu e niciun video în așteptare');
  ensureAudio(); prewarm(); stop(); closeSheet();
  clearTimeout(saveT); await db.set('project', project);
  before = project; inLot = true;
  const hist = history.slice(), fut = future.slice();
  let wake = null;
  const lock = async () => { try { if (!document.hidden) wake = await navigator.wakeLock?.request('screen'); } catch (e) {} };
  const again = () => { if (!document.hidden) lock(); };
  await lock(); document.addEventListener('visibilitychange', again);
  let r;
  try { r = await lot.run(renderOne, listId); } finally {
    document.removeEventListener('visibilitychange', again);
    try { wake && wake.release(); } catch (e) {}
    project = before; before = null; inLot = false; selected = null; cur = 0;
    history.splice(0, history.length, ...hist); future.splice(0, future.length, ...fut);
    unbusy(); setupMusic(); setCanvasSize(PREVIEW); changed(); renderAt(0); openTool('lot', true);
  }
  if (r) toast(`${r.stopped ? 'Lot oprit' : 'Lot gata'}: ${r.ok} randate${r.bad ? `, ${r.bad} cu probleme` : ''}.`, 8000);
}

const LOT_ST = { asteapta: 'așteaptă', lucrez: 'se montează…', randat: 'randat, pe telefon', urca: 'se urcă…', urcat: 'în cloud', eroare: 'problemă', de_verificat: 'de verificat', aprobat: 'aprobat, îl ia agentul', respins: 'respins', preluat: 'la agent', programat: 'programat', publicat: 'publicat', arhivat: 'în Drive' };
let lotTab = 'lucru';
function openLot(A) {
  const { lists, items, cloud, cloudErr, running } = lot.state();
  const has = !!lot.cloudKey(), local = items.filter(i => !cloud.some(c => c.id === i.id));
  const row = (x, st, sub, btn) => `<div class="item"><div class="grow"><b>${esc(x.title || x.name)}</b><div class="hint">${esc(x.direct && st === 'randat' ? 'de urcat în cloud' : LOT_ST[st] || st)}${x.dur ? ' · ' + fmt(x.dur) : ''}${sub ? ' · ' + esc(sub) : ''}</div></div>${btn}</div>`;
  const b = (a, id, t) => `<button class="chip" data-a="${a}" data-v="${id}">${t}</button>`;
  const localRow = i => row(i.vsl && i.part ? { ...i, title: vslTitle(i.part, i.name) } : i, i.st, i.err || (i.st === 'urca' && i.prog ? Math.round(i.prog * 100) + '%' : ''), i.st === 'lucrez' || i.st === 'urca' ? '' : (lot.listOf(i.id)?.vsl && i.st === 'asteapta' && !running ? b('up', i.id, '↑') + b('down', i.id, '↓') : '') + (i.st === 'randat' ? b('seeLocal', i.id, '▶ Vezi') : '') + (i.err ? b('retry', i.id, '↻') : '') + b('rm', i.id, '🗑'));
  const cloudRow = v => row(v, v.stare, v.nota || (v.programari || []).map(p => `${p.platforma} ${p.ora}`).join(', '), b('see', v.id, '▶ Vezi'));
  const cloudRows = (vs, title) => vs.length ? `<div class="lbl">${title} (${vs.length})</div><div class="list">${vs.map(cloudRow).join('')}</div>` : '';
  const inList = (l, arr) => arr.filter(x => l.ids.includes(x.id));
  const shown = lists.slice().sort((a, c) => c.at - a.at).filter(l => inList(l, local).length || inList(l, cloud).length);
  const open = shown.filter(l => !lot.isDone(l)), done = shown.filter(l => lot.isDone(l));
  const toCheck = cloud.filter(v => v.stare === 'de_verificat');
  const block = l => {
    const its = inList(l, local), vs = inList(l, cloud);
    const wait = its.filter(i => i.st === 'asteapta').length;
    return `<div class="row"><input type="text" data-i="ln_${l.id}" value="${esc(l.name)}" aria-label="Numele listei"></div>
      <p class="hint">${new Date(l.at).toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric' })} · ${its.length + inList(l, cloud).length} videouri${l.vsl ? ' · Parte de VSL' : ''}</p>
      ${lotTab === 'lucru' && !running ? `<label class="toggle">Parte de VSL <input type="checkbox" data-i="vsl_${l.id}" ${l.vsl ? 'checked' : ''}></label>
      ${l.vsl ? '<p class="hint">Stilul E, cu subtitrări, fără titlu, îndemn sau bară. Ordinea de mai jos dă numărul părții; o schimbi cu ↑ ↓.</p>' : ''}` : ''}
      <div class="list">${its.map(localRow).join('')}${vs.map(cloudRow).join('')}</div>
      ${wait && !running ? `<button class="primary big" data-a="go" data-v="${l.id}">▶ Pornește lista (${wait})</button>` : ''}
      ${wait && !running && !l.vsl ? `<button class="act big" data-a="direct" data-v="${l.id}">⬆ Sunt deja editate, urcă-le direct</button>` : ''}`;
  };
  const loose = cloud.filter(v => !lists.some(l => l.ids.includes(v.id)));
  const groups = [[['aprobat', 'preluat', 'programat', 'eroare'], 'La agent'], [['publicat'], 'Publicate, urmează mutarea în Drive'], [['arhivat'], 'Arhiva din Drive'], [['respins'], 'Respinse']];
  openSheet('lot', '📦 Lot', `
    <p class="hint">Alegi mai multe filmări: ele formează o listă nouă, fiecare devine un video separat. Le montez și le randez pe rând; tu lași telefonul la încărcat, cu aplicația deschisă.</p>
    <button class="primary big" data-a="add">＋ Alege filmările (listă nouă)</button>
    <div class="row"><button class="chip${lotTab === 'lucru' ? ' on' : ''}" data-a="tab" data-v="lucru">În lucru (${open.length})</button><button class="chip${lotTab === 'gata' ? ' on' : ''}" data-a="tab" data-v="gata">Gata (${done.length})${toCheck.length ? ` · ${toCheck.length} de verificat` : ''}</button></div>
    ${cloudErr ? `<p class="hint">⚠️ ${esc(cloudErr)}</p>` : ''}
    ${lotTab === 'lucru'
      ? open.map(block).join('') || '<p class="hint">Nu e nicio listă în lucru.</p>'
      : cloudRows(toCheck.filter(v => !lists.some(l => l.ids.includes(v.id))), 'De verificat') + done.map(block).join('') + groups.map(([sts, title]) => cloudRows(loose.filter(v => sts.includes(v.stare)), title)).join('')}
    <div class="lbl">Cloudul Regizor</div>
    <input type="password" data-i="ckey" value="${esc(lot.cloudKey())}" placeholder="Cheia telefonului" autocomplete="off">
    <p class="hint">${has ? '✓ Legat: ce se randează urcă singur, iar ce aprobi ia agentul și programează.' : 'Fără cheie, videourile randate rămân pe telefon și le salvezi de aici.'}</p>
    ${has ? '<div class="row"><button class="act" data-a="sync">↻ Actualizează</button></div>' : ''}`);
  A.add = () => $('#fileLot').click();
  A.tab = v => { lotTab = v; openTool('lot', true); };
  lists.forEach(l => {
    A['in:ln_' + l.id] = v => lot.rename(l.id, v);
    A['in:vsl_' + l.id] = v => { lot.setVsl(l.id, v); openTool('lot', true); };
  });
  A.up = id => lot.move(id, -1);
  A.down = id => lot.move(id, 1);
  A.go = id => startLot(id);
  A.direct = id => lot.uploadDirect(id).catch(e => toast(e.message, 6000));
  A.sync = () => { lot.uploadAll(); lot.refresh(); };
  A.retry = id => lot.retry(id);
  A.rm = id => { if (confirm('Scot videoul din lot? Se șterge și din aplicație.')) lot.remove(id); };
  A.see = id => viewLot(cloud.find(v => v.id === id));
  A.seeLocal = async id => { const blob = await lot.output(id); if (!blob) return toast('Fișierul nu mai e pe telefon'); showResult(blob, (blob.type || 'video/mp4').split(';')[0]); };
  A['in:ckey'] = v => lot.setCloud('cloudKey', v);
  A['ch:ckey'] = () => { lot.uploadAll(); lot.refresh(); };
  if (has && !running && Date.now() - lotSeen > 15000) { lotSeen = Date.now(); lot.refresh(); }
}
let lotSeen = 0;
function viewLot(v) {
  if (!v) return;
  if (v.arhiva) { window.open(v.arhiva, '_blank', 'noopener'); return; }
  sheetActions = {};
  const A = sheetActions, act = (a, t, c = '') => `<button class="act ${c}" data-a="${a}">${t}</button>`;
  const canFix = lot.state().items.some(i => i.id === v.id);
  openSheet('lotview', LOT_ST[v.stare] || 'Video', `
    <video class="result" src="${esc(v.url)}" controls playsinline></video>
    <div class="row">${['de_verificat', 'respins'].includes(v.stare) ? act('yes', '✓ Aprob', 'ok') : ''}${v.stare === 'de_verificat' ? act('no', '✕ Respinge', 'danger') : ''}${v.stare === 'aprobat' ? act('undo', '↶ Retrage aprobarea') : ''}</div>
    <div class="row">${canFix && ['de_verificat', 'respins'].includes(v.stare) ? act('fix', '✂ Corectează în editor') : ''}${['de_verificat', 'respins', 'publicat', 'aprobat', 'eroare'].includes(v.stare) ? act('del', '🗑 Șterge', 'danger') : ''}${act('save', '⬇ Salvează pe telefon')}${act('back', '← Înapoi')}</div>
    ${(v.programari || []).map(p => `<div class="lbl">${esc(p.platforma)} · ${esc(p.ora)}${p.stare ? ' · ' + esc(p.stare) : ''}</div><p class="hint">${esc(p.text)}</p>`).join('')}
    ${v.nota ? `<p class="hint">⚠️ ${esc(v.nota)}</p>` : ''}`);
  const go = async (f, msg) => { try { await f(); toast(msg); const n = lot.state().cloud.find(x => x.stare === 'de_verificat'); if (n && v.stare === 'de_verificat') viewLot(n); else openTool('lot', true); } catch (e) { toast(e.message, 5000); } };
  A.yes = () => go(() => lot.decide(v.id, 'aprobat'), 'Aprobat ✓');
  A.no = () => go(() => lot.decide(v.id, 'respins'), 'Respins');
  A.undo = () => go(() => lot.decide(v.id, 'de_verificat'), 'Aprobarea e retrasă');
  A.del = () => { if (confirm('Șterg videoul din cloud? Dacă nu l-ai salvat, dispare.')) go(() => lot.removeCloud(v.id), 'Șters'); };
  A.back = () => openTool('lot', true);
  A.save = async () => {
    busy('Aduc videoul din cloud…', null);
    try { const r = await fetch(v.url); if (!r.ok) throw new Error(); const blob = await r.blob(); unbusy(); showResult(blob, (blob.type || 'video/mp4').split(';')[0]); }
    catch (e) { unbusy(); toast('Nu am putut aduce videoul. Verifică internetul.'); }
  };
  A.fix = async () => {
    const src = await lot.source(v.id);
    if (!src) return toast('Filmarea nu mai e pe telefon');
    if (project.clips.length && !confirm('Deschid filmarea în editor? Înlocuiește proiectul curent.')) return;
    ensureAudio();
    if (v.stare === 'de_verificat') lot.decide(v.id, 'respins').catch(() => {});
    resetProject();
    const [m] = await importFiles([new File([src], v.name, { type: src.type })]);
    const old = lot.state().items.find(i => i.id === v.id);
    if (m) runAuto([m.id], { noExport: true, vsl: old && old.vsl ? old.part : 0, list: old && lot.listOf(old.id)?.id });
  };
}

// cuvintele mele vizuale: cuvântul rostit → ce imagine caut (învățate din panoul Scenele)
// spune cum a ascultat: cuvânt cu cuvânt (taie și bâlbele din mijlocul frazei) sau doar frază cu frază
let asrErr = '', lastRun = null;
const VERSION_TAG = 'v48';
function heard() {
  const tr = Object.values(project.analysis || {}).flatMap(a => (a && a.transcript) || []);
  if (asrErr) { const m = asrErr; asrErr = ''; return '. ATENȚIE: n-am putut asculta vocea, deci nu am tăiat greșelile și nu am pus subtitrări. Motiv: ' + m; }
  if (!tr.length) return '';
  return tr.some(c => c.w && c.w.length) ? '. Am ascultat cuvânt cu cuvânt.' : '. Atenție: telefonul a ascultat doar frază cu frază, așa că bâlbele din mijlocul frazelor nu le pot tăia. Alege „Cea mai bună” la calitatea subtitrărilor sau încearcă din Chrome.';
}
function getMyWords() { try { return JSON.parse(localStorage.getItem('myWords') || '{}'); } catch (e) { return {}; } }
function setMyWords(o) { localStorage.setItem('myWords', JSON.stringify(o)); }
// ================= Imagini reale =================
// Fotografii libere de drepturi pentru ce se spune: întâi Openverse (fotografii Creative Commons),
// apoi Wikimedia Commons. Se descarcă pe telefon o singură dată și rămân în proiect.
const PHOTO_LIC = 'cc0,pdm,by,by-sa';
async function photoCandidates(q) {
  const out = [];
  try {
    const r = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license=${PHOTO_LIC}&page_size=8&mature=false&aspect_ratio=wide,square`);
    if (r.ok) (await r.json()).results.forEach(x => out.push({ url: `https://api.openverse.org/v1/images/${x.id}/thumb/`, credit: `Foto: ${(x.creator || 'autor necunoscut').slice(0, 30)} · ${String(x.license || '').toUpperCase()}` }));
  } catch (e) {}
  try {
    const r = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&gsrlimit=8&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1080&format=json&origin=*`);
    if (r.ok) Object.values((await r.json()).query?.pages || {}).sort((a, b) => a.index - b.index).forEach(pg => {
      const ii = pg.imageinfo && pg.imageinfo[0]; if (!ii || !ii.thumburl) return;
      const md = ii.extmetadata || {}, strip = h => String(h || '').replace(/<[^>]+>/g, '').trim();
      out.push({ url: ii.thumburl, credit: `Foto: ${strip(md.Artist?.value).slice(0, 30) || 'Wikimedia'} · ${strip(md.LicenseShortName?.value) || 'Wikimedia Commons'}` });
    });
  } catch (e) {}
  return out;
}
async function photoFor(q, skip = 0) {
  const cands = await photoCandidates(q);
  for (let i = skip; i < cands.length; i++) {
    try {
      const r = await fetch(cands[i].url);
      const b = await r.blob();
      if (!r.ok || !b.type.startsWith('image') || b.size < 8000) continue;
      const id = uid();
      const m = await loadMedia(id, b, q);
      if (m.w < 300) continue;
      project.media[id].stock = { q, credit: cands[i].credit, idx: i };
      db.putMedia(id, b);
      return { id, credit: cands[i].credit, idx: i };
    } catch (e) {}
  }
  return null;
}
async function addPhotos(scenes) {
  const got = {};
  for (const sc of scenes.filter(x => x.type === 'photo')) {
    // aceeași căutare din proiect se refolosește, nu se descarcă din nou
    const prev = Object.entries(project.media).find(([id, pm]) => pm.stock && pm.stock.q === sc.query && media.has(id));
    let ph = got[sc.query] || (prev && { id: prev[0], credit: prev[1].stock.credit, idx: prev[1].stock.idx });
    if (!ph) ph = await photoFor(sc.query);
    if (ph) { got[sc.query] = ph; sc.mediaId = ph.id; sc.credit = ph.credit; sc.idx = ph.idx; }
    else sc.type = 'card'; // fără internet sau fără rezultat: rămâne cartonașul cu iconița
  }
}

// ================= Mesaje =================
let toastT = 0;
function toast(msg, ms = 3800) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms); }
function busy(text, p, cancel) {
  $('#busy').hidden = false;
  if (text) $('#busyText').textContent = text;
  if (p != null) $('#busyBar').style.width = Math.round(p * 100) + '%';
  $('#busyCancel').hidden = !cancel;
}
function unbusy() { $('#busy').hidden = true; }
$('#busyCancel').onclick = () => cancelExport && cancelExport();

// ================= Butoane =================
document.querySelectorAll('#tools button').forEach(b => b.onclick = () => openTool(b.dataset.tool));
$('#btnPlay').onclick = () => (playing ? stop() : play());
$('#btnUndo').onclick = undo;
$('#btnRedo').onclick = redo;
$('#btnHome').onclick = () => openTool('home');
$('#btnExport').onclick = () => openTool('export');
$('#btnAspect').onclick = () => { const k = Object.keys(ASPECTS); edit(() => { project.aspect = k[(k.indexOf(project.aspect) + 1) % k.length]; setCanvasSize(PREVIEW); }); };
$('#btnAutoStart').onclick = () => { ensureAudio(); $('#fileAuto').click(); };
$('#btnLotStart').onclick = () => openTool('lot');
$('#btnManualStart').onclick = () => $('#fileMedia').click();

const takeFiles = input => { const f = [...input.files]; input.value = ''; return f; };
$('#fileMedia').onchange = async e => {
  const ms = await importFiles(takeFiles(e.target));
  if (!ms.length) return;
  edit(() => {
    let at = project.clips.length ? clipAt(cur).i + 1 : 0;
    for (const m of ms) if (m.type !== 'audio') project.clips.splice(at++, 0, clipFromMedia(m));
  });
};
$('#fileAuto').onchange = async e => {
  const ms = await importFiles(takeFiles(e.target));
  const vis = ms.filter(m => m.type !== 'audio');
  const aud = ms.find(m => m.type === 'audio');
  if (aud) project.music = { mediaId: aud.id, volume: 0.5, offset: 0 };
  setupMusic();
  runAuto(vis.map(m => m.id));
};
$('#fileOver').onchange = async e => {
  const ms = await importFiles(takeFiles(e.target));
  edit(() => {
    let t = cur;
    for (const m of ms) {
      const d = m.type === 'video' ? Math.min(4, m.duration) : 3;
      const o = { id: uid(), mediaId: m.id, start: t, in: 0, out: d, zoom: 1, zoomTo: 1.12, fit: m.type === 'image' ? 'blur' : 'fill' };
      project.overlays.push(o); selected = { kind: 'over', id: o.id }; t += d;
    }
  });
  openTool('over', true);
};
$('#fileMusic').onchange = async e => {
  const [m] = await importFiles(takeFiles(e.target));
  if (!m) return;
  edit(() => { project.music = { mediaId: m.id, volume: project.clips.some(c => c.volume > 0) ? 0.25 : 0.8, offset: 0 }; });
  if (curTool === 'auto') refreshSheet(); else openTool('music', true);
};

$('#fileLot').onchange = async e => {
  const fs = takeFiles(e.target);
  if (!fs.length) return;
  busy(`Pun ${fs.length} videouri în lot…`, null);
  try { await lot.addFiles(fs); } catch (err) { toast(err.message, 6000); }
  lotTab = 'lucru'; unbusy(); openTool('lot', true);
  toast('Apasă „Pornește lista”');
};

window.addEventListener('resize', () => { renderTimeline(); updateTimeUI(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && exporting) toast('Exportul merge doar cu aplicația deschisă!'); });

// ================= Pornire =================
(async function init() {
  setCanvasSize(PREVIEW);
  const saved = await db.get('project');
  if (saved && saved.clips) {
    project = { ...newProject(), ...saved };
    busy('Redeschid proiectul…', 0);
    const ids = Object.keys(project.media || {});
    let k = 0;
    for (const id of ids) {
      const blob = await db.getMedia(id);
      if (blob) { try { await loadMedia(id, blob, project.media[id].name); } catch (e) {} }
      busy(null, ++k / ids.length);
    }
    project.clips = project.clips.filter(c => media.has(c.mediaId));
    project.overlays = project.overlays.filter(o => media.has(o.mediaId));
    if (project.music && !media.has(project.music.mediaId)) project.music = null;
    unbusy();
    setCanvasSize(PREVIEW);
  }
  changed();
  renderAt(0);
  lot.onChange(() => { if (curTool === 'lot' && !sheet.contains(document.activeElement?.closest?.('input'))) openTool('lot', true); });
  lot.init();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  window.__regizor = { lot, startLot, get project() { return project; }, media, runAuto, exportVideo, totalDur, renderAt, addPhotos, get cur() { return cur; } };
})();
