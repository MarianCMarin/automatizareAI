// Regizorul automat: ascultă materialul, taie pauzele, dă ritm, pune subtitrări,
// titlu, muzică și imagini peste vorbitor. Totul rulează pe telefon.

const uid = () => Math.random().toString(36).slice(2, 10);

// ---------- Audio ----------
export async function decodeAudio(blob) {
  const buf = await blob.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  try {
    const audio = await new Promise((res, rej) => {
      const p = ac.decodeAudioData(buf, res, rej);
      if (p && p.then) p.then(res, rej);
    });
    return audio;
  } finally {
    ac.close && ac.close();
  }
}

export function mono(audio) {
  const n = audio.length;
  const out = new Float32Array(n);
  const chs = audio.numberOfChannels;
  for (let c = 0; c < chs; c++) {
    const d = audio.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += d[i] / chs;
  }
  return out;
}

// Volum în decibeli pe ferestre scurte
export function envelope(samples, sr, hop = 0.02) {
  const h = Math.max(1, Math.round(sr * hop));
  const n = Math.floor(samples.length / h);
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const o = i * h;
    for (let j = 0; j < h; j++) { const v = samples[o + j]; s += v * v; }
    env[i] = 10 * Math.log10(s / h + 1e-10);
  }
  return { env, hop: h / sr };
}

function percentile(arr, p) {
  const a = Array.from(arr).sort((x, y) => x - y);
  if (!a.length) return -100;
  return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))];
}

// Găsește bucățile în care se vorbește
export function detectSpeech({ env, hop }, pace = 'normal') {
  const P = {
    calm:   { gap: 0.55, pre: 0.15, post: 0.22 },
    normal: { gap: 0.35, pre: 0.10, post: 0.15 },
    rapid:  { gap: 0.22, pre: 0.06, post: 0.10 },
  }[pace] || { gap: 0.35, pre: 0.1, post: 0.15 };
  const floor = percentile(env, 0.12);
  const peak = percentile(env, 0.97);
  if (peak - floor < 8) return { segments: [], ratio: 0 }; // practic liniște sau zgomot constant
  const thr = Math.max(floor + 6, floor + 0.32 * (peak - floor));
  const segs = [];
  let start = -1;
  for (let i = 0; i < env.length; i++) {
    const on = env[i] > thr;
    if (on && start < 0) start = i;
    if (!on && start >= 0) { segs.push([start * hop, i * hop]); start = -1; }
  }
  if (start >= 0) segs.push([start * hop, env.length * hop]);
  // unește bucățile apropiate
  const merged = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && s[0] - last[1] < P.gap) last[1] = s[1];
    else merged.push([...s]);
  }
  const total = env.length * hop;
  const out = merged
    .filter(s => s[1] - s[0] > 0.18)
    .map(s => [Math.max(0, s[0] - P.pre), Math.min(total, s[1] + P.post)]);
  const fin = [];
  for (const s of out) {
    const last = fin[fin.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else fin.push(s);
  }
  const speech = fin.reduce((a, s) => a + s[1] - s[0], 0);
  return { segments: fin, ratio: total ? speech / total : 0 };
}

// Ritmul muzicii (bătăi pe minut și momentele bătăilor)
export function detectBeats(samples, sr) {
  const hopN = 512;
  const n = Math.floor(samples.length / hopN);
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < hopN; j++) { const v = samples[i * hopN + j]; s += v * v; }
    e[i] = Math.log(1e-6 + s);
  }
  const flux = new Float32Array(n);
  for (let i = 1; i < n; i++) flux[i] = Math.max(0, e[i] - e[i - 1]);
  const fps = sr / hopN;
  const minLag = Math.floor(fps * 60 / 180), maxLag = Math.ceil(fps * 60 / 70);
  let best = 0, bestLag = Math.round(fps * 0.5);
  const lim = Math.min(n, Math.floor(fps * 60)); // primul minut ajunge
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = lag; i < lim; i++) s += flux[i] * flux[i - lag];
    s /= (lim - lag);
    if (s > best) { best = s; bestLag = lag; }
  }
  let bestOff = 0, bestSum = -1;
  for (let off = 0; off < bestLag; off++) {
    let s = 0;
    for (let i = off; i < lim; i += bestLag) s += flux[i];
    if (s > bestSum) { bestSum = s; bestOff = off; }
  }
  const period = bestLag / fps;
  const beats = [];
  for (let t = bestOff / fps; t < samples.length / sr; t += period) beats.push(t);
  return { period, bpm: 60 / period, beats };
}

async function to16k(audio) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const len = Math.ceil(audio.duration * 16000);
  const oac = new OAC(1, len, 16000);
  const src = oac.createBufferSource();
  src.buffer = audio;
  src.connect(oac.destination);
  src.start();
  const r = await oac.startRendering();
  return r.getChannelData(0);
}

// ---------- Subtitrări cu AI (Whisper, rulează în browser) ----------
let asrPipe = null, asrModel = '';
// Întâi încerc ascultarea cuvânt cu cuvânt (fiecare cuvânt cu secunda lui exactă), ca să pot tăia
// bâlbele și cuvintele repetate din mijlocul frazei. Dacă telefonul nu poate, ascult frază cu frază.
// Ascultare în cloud, gratuită: Groq rulează Whisper mare (large-v3), care aude româna mult mai bine decât modelul de pe telefon.
// Cheia (gratuită, de pe console.groq.com) stă doar pe telefon. Fără cheie sau fără internet, ascultarea rămâne pe telefon.
function wav16(pcm) {
  const b = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(b), W = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  W(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); W(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); W(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return new Blob([b], { type: 'audio/wav' });
}
// Fiecare bucată de vorbă, despărțită de următoarea printr-o pauză (oricât de scurtă), primește după ea
// 0,8 s de liniște. Așa modelul mare nu mai poate lipi prima încercare de reluare: le aude separat și le scrie pe amândouă.
export function padPauses(src, sr = 16000, minQs = 0.12) {
  const { env, hop } = envelope(src, sr, 0.01);
  const sorted = Array.from(env).sort((x, y) => x - y);
  const floor = sorted[Math.floor(sorted.length * 0.1)], peak = sorted[Math.floor(sorted.length * 0.97)];
  const thr = floor + 0.14 * (peak - floor), minQ = Math.max(2, Math.round(minQs / hop)), pad = 0.06, gap = 0.8;
  const pieces = []; let st = -1, q = 0;
  for (let i = 0; i <= env.length; i++) {
    const on = i < env.length && env[i] > thr;
    if (on) { if (st < 0) st = i; q = 0; }
    else if (st >= 0) { q++; if (q >= minQ || i === env.length) { pieces.push([st * hop, (i - q + 1) * hop]); st = -1; q = 0; } }
  }
  const dur = src.length / sr, segs = [];
  for (const [a, b] of pieces) {
    const A = Math.max(0, a - pad, segs.length ? segs[segs.length - 1][1] : 0), B = Math.min(dur, b + pad);
    if (B - A > 0.06) segs.push([A, B]);
  }
  if (!segs.length) return { pcm: src, map: t => t };
  const total = segs.reduce((n, [a, b]) => n + Math.round((b - a) * sr) + Math.round(gap * sr), 0);
  const out = new Float32Array(total), tab = []; let o = 0;
  for (const [a, b] of segs) {
    const i0 = Math.round(a * sr), i1 = Math.round(b * sr);
    out.set(src.subarray(i0, i1), o); tab.push({ o: o / sr, s: a, l: (i1 - i0) / sr }); o += (i1 - i0) + Math.round(gap * sr);
  }
  const map = (t, end) => {
    let k = 0; while (k + 1 < tab.length && tab[k + 1].o <= t + (end ? -0.01 : 0.2)) k++;
    const p = tab[k]; return +(p.s + Math.min(Math.max(t - p.o, 0), p.l)).toFixed(3);
  };
  return { pcm: out, map, pieces: tab.length };
}

// ElevenLabs Scribe: scrie exact ce se spune (reluări, începuturi greșite), cu secunda fiecărui cuvânt
export async function transcribeScribe(audio, lang, key, onStatus) {
  onStatus && onStatus('Ascult ce se spune (ElevenLabs Scribe)…');
  const raw = await to16k(audio);
  const send = async model => {
    const fd = new FormData();
    fd.append('file', wav16(raw), 'voce.wav');
    fd.append('model_id', model);
    fd.append('language_code', lang === 'en' ? 'en' : 'ro');
    fd.append('timestamps_granularity', 'word');
    fd.append('tag_audio_events', 'false');
    fd.append('diarize', 'false');
    return fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': key }, body: fd });
  };
  let r = await send('scribe_v2');
  if (r.status === 400 || r.status === 422) r = await send('scribe_v1');
  if (!r.ok) throw new Error('scribe ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  const ws = (j.words || []).filter(x => (x.type || 'word') === 'word').map(x => ({ w: String(x.text || '').trim(), s: +x.start, e: +x.end })).filter(x => x.w && isFinite(x.s) && isFinite(x.e));
  if (!ws.length) throw new Error('fără cuvinte');
  ws.forEach(x => { if (x.e <= x.s) x.e = x.s + 0.05; });
  try { refineWords(ws, raw, 16000); } catch (e) {}
  transcribe.mode = 'scribe'; window.__asrMode = 'scribe';
  return wordsToSentences(ws);
}

const GROQ = 'https://api.groq.com/openai/v1/audio/transcriptions';
// trimite o bucată de sunet (16 kHz) și întoarce cuvintele cu punctuație, în secundele bucății trimise
async function groqWords(pcm, lang, key, onStatus) {
  const fd = new FormData();
  fd.append('file', wav16(pcm), 'voce.wav');
  fd.append('model', 'whisper-large-v3');
  fd.append('language', lang === 'en' ? 'en' : 'ro');
  fd.append('response_format', 'verbose_json');
  fd.append('timestamp_granularities[]', 'word');
  fd.append('timestamp_granularities[]', 'segment');
  fd.append('temperature', '0');
  // un început cu bâlbe și reluări îl face să scrie tot ce se spune, nu varianta „curățată”
  fd.append('prompt', lang === 'en' ? 'Um, so… you, you know, I mean, I mean it.' : 'Ăă, deci… care să, care să-ți pregătească. Ești, ești bun.');
  let r = await fetch(GROQ, { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: fd });
  if (r.status === 429) {
    const w = +(r.headers.get('retry-after') || 20);
    onStatus && onStatus('Cloud ocupat, mai încerc în ' + Math.ceil(w) + ' s…');
    await new Promise(f => setTimeout(f, Math.min(w, 60) * 1000));
    r = await fetch(GROQ, { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: fd });
  }
  if (!r.ok) throw new Error('cloud ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  const part = (j.words || []).map(x => ({ w: (x.word || '').trim(), s: x.start, e: x.end })).filter(x => x.w);
  // punctuația și literele mari vin din fraze: le pun pe cuvintele din aceeași frază
  for (const g of j.segments || []) {
    const inG = part.filter(x => x.s >= g.start - 0.05 && x.s < g.end - 0.01);
    const toks = (g.text || '').trim().split(/\s+/).filter(Boolean);
    if (!inG.length || !toks.length) continue;
    if (toks.length === inG.length) inG.forEach((x, q) => { x.w = toks[q]; });
    else { const p = (toks[toks.length - 1].match(/[.,!?…]+$/) || [''])[0]; if (p && !/[.,!?…]$/.test(inG[inG.length - 1].w)) inG[inG.length - 1].w += p; }
  }
  return part;
}
// cât ar trebui să țină un cuvânt rostit normal
const expDur = w => 0.12 + 0.075 * key(w).join('').length;

export async function transcribeCloud(audio, lang, key, onStatus) {
  onStatus && onStatus('Ascult ce se spune (Whisper mare, în cloud)…');
  const raw = await to16k(audio);
  const { pcm, map } = padPauses(raw);
  const parts = pcm.length / 16000 > 600 ? splitQuiet(pcm, 16000, 300) : [[0, pcm.length]];
  let ws = [];
  for (const [a, b] of parts) {
    const off = a / 16000;
    (await groqWords(pcm.subarray(a, b), lang, key, onStatus)).forEach(x => ws.push({ w: x.w, s: x.s + off, e: x.e + off }));
  }
  // înapoi la secundele din filmare
  ws.forEach(x => { x.s = map(x.s); x.e = Math.max(x.s + 0.05, map(x.e, true)); });
  // Unde un cuvânt ține mult peste normal, modelul a înghițit acolo o reluare („activitățile… activitățile”).
  // Reascult doar locul acela, singur și cu fiecare bucată despărțită de liniște, ca să o scrie.
  const win = [];
  ws.forEach((x, i) => {
    if (x.e - x.s < Math.max(0.8, 1.8 * expDur(x.w))) return;
    const a = Math.max(0, ws[Math.max(0, i - 3)].s - 0.1), b = Math.min(raw.length / 16000, ws[Math.min(ws.length - 1, i + 1)].e + 0.1);
    const l = win[win.length - 1];
    if (l && a <= l[1]) l[1] = Math.max(l[1], b); else win.push([a, b]);
  });
  let fixed = 0;
  // oprit: pe filmări reale a stricat mai mult decât a reparat
  if (false) for (const [a, b] of win) {
    try {
      onStatus && onStatus('Reascult locurile cu reluări (' + (fixed + 1) + '/' + win.length + ')…');
      const sl = padPauses(raw.subarray(Math.round(a * 16000), Math.round(b * 16000)), 16000, 0.06);
      const nw = (await groqWords(sl.pcm, lang, key, onStatus)).map(x => { const s = a + sl.map(x.s); return { w: x.w, s, e: Math.max(s + 0.05, a + sl.map(x.e, true)) }; });
      const old = ws.filter(x => x.s >= a - 0.02 && x.s < b);
      if (nw.length > old.length) { ws = ws.filter(x => !(x.s >= a - 0.02 && x.s < b)).concat(nw).sort((p, q) => p.s - q.s); fixed++; }
    } catch (e) { console.warn('reascultare nereușită', e); }
  }
  try { refineWords(ws, raw, 16000); } catch (e) {}
  const clean = dropHalu(ws);
  if (!clean.length) throw new Error('fără cuvinte');
  transcribe.mode = 'cloud'; window.__asrMode = 'cloud-bucăți, reascultat ' + fixed + '/' + win.length;
  return wordsToSentences(clean);
}

export async function transcribe(audio, lang, onStatus, quality = 'fast') {
  let key = '', ek = ''; try { key = (localStorage.getItem('groqKey') || '').trim(); ek = (localStorage.getItem('elevenKey') || '').trim(); } catch (e) {}
  transcribe.lastError = ''; window.__asrErr = '';
  if (ek) {
    try { return await transcribeScribe(audio, lang, ek, onStatus); }
    catch (e) { transcribe.lastError = window.__asrErr = String(e && e.message || e).slice(0, 160); console.warn('ElevenLabs nereușit', e); onStatus && onStatus('ElevenLabs indisponibil, ascult altfel…'); }
  }
  // Cu cheie: modelul mare din cloud, cu fiecare bucată de vorbă despărțită de liniște (vezi padPauses),
  // ca să scrie și reluările. Pe telefon doar dacă cloud-ul nu merge (modelul de acolo sare cuvinte și durează minute).
  if (key) {
    try { return await transcribeCloud(audio, lang, key, onStatus); }
    catch (e) { transcribe.lastError = String(e && e.message || e); console.warn('ascultare în cloud nereușită', e); onStatus && onStatus('Cloud indisponibil, ascult pe telefon…'); }
  }
  return transcribeLocal(audio, lang, onStatus, quality);
}

// Potrivește cuvintele de pe telefon cu cele din cloud (aliniere pe litere, în ordine) și ia scrierea din cloud
// acolo unde cuvintele seamănă (de ex. „Fătestul” → „Fă testul”, „subtrări” → „subtitrări”). Reluările nescrise în cloud
// rămân cum le-a auzit telefonul, ca să fie tăiate.
export function fixWithCloud(local, cloud) {
  const L = [], C = [];
  local.forEach(c => (c.w || []).forEach(x => L.push(x)));
  cloud.forEach(c => (c.w || []).forEach(x => C.push(x)));
  const nk = w => key(w).join('');
  const lev = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, q) => q); for (let p = 1; p <= a.length; p++) { let pr = d[0]; d[0] = p; for (let q = 1; q <= b.length; q++) { const t = d[q]; d[q] = Math.min(d[q] + 1, d[q - 1] + 1, pr + (a[p - 1] === b[q - 1] ? 0 : 1)); pr = t; } } return d[b.length]; };
  const sim = (a, b) => { if (!a || !b) return 0; return 1 - lev(a, b) / Math.max(a.length, b.length); };
  const la = L.map(x => nk(x.w)), ca = C.map(x => nk(x.w));
  const n = L.length, m = C.length, G = -0.35;
  if (!n || !m || n * m > 4e6) return 0;
  const S = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
  for (let i = 1; i <= n; i++) S[i][0] = i * G;
  for (let j = 1; j <= m; j++) S[0][j] = j * G;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const v = sim(la[i - 1], ca[j - 1]);
    S[i][j] = Math.max(S[i - 1][j - 1] + (v >= 0.5 ? v : v - 1), S[i - 1][j] + G, S[i][j - 1] + G);
  }
  let i = n, j = m, fixed = 0;
  while (i > 0 && j > 0) {
    const v = sim(la[i - 1], ca[j - 1]);
    if (Math.abs(S[i][j] - (S[i - 1][j - 1] + (v >= 0.5 ? v : v - 1))) < 1e-4) {
      if (v >= 0.5 && v < 1 && Math.abs(L[i - 1].s - C[j - 1].s) < 3) {
        // un cuvânt de pe telefon poate fi două în cloud („Fătestul” = „Fă testul”)
        const two = j > 1 && sim(la[i - 1], ca[j - 2] + ca[j - 1]) > v + 0.1;
        const core = (two ? C[j - 2].w + ' ' + C[j - 1].w : C[j - 1].w).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        const m2 = L[i - 1].w.match(/^([^\p{L}\p{N}]*)[\s\S]*?([^\p{L}\p{N}]*)$/u) || ['', '', ''];
        let w = core; if (L[i - 1].w[0] && L[i - 1].w[0] !== L[i - 1].w[0].toLowerCase()) w = w[0].toUpperCase() + w.slice(1); else if (w[0] && !/^[A-ZĂÂÎȘȚ]{2,}$/.test(w)) w = w[0].toLowerCase() + w.slice(1);
        if (core) { L[i - 1].w = m2[1] + w + m2[2]; fixed++; }
      }
      i--; j--;
    } else if (Math.abs(S[i][j] - (S[i - 1][j] + G)) < 1e-4) i--;
    else j--;
  }
  local.forEach(c => { if (c.w && c.w.length) c.text = c.w.map(x => x.w).join(' '); });
  return fixed;
}

async function transcribeLocal(audio, lang, onStatus, quality) {
  // Încercările, pe rând: modelul ales cuvânt cu cuvânt (pe bucăți, apoi dintr-o bucată), apoi modelul mic
  // (descărcare de ~80 MB, merge și pe internet slab), apoi frază cu frază. O descărcare căzută se reia o dată.
  const big = quality === 'best' ? 'onnx-community/whisper-small' : 'onnx-community/whisper-base';
  const small = 'onnx-community/whisper-base';
  const tries = [[big + '_timestamped', 'word'], [big + '_timestamped', 'wordOne']];
  if (big !== small) tries.push([small + '_timestamped', 'word']);
  tries.push([small, 'phrase']);
  let last;
  for (const [model, mode] of tries) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try { return await transcribeWith(model, mode, audio, lang, onStatus); }
      catch (e) {
        last = e; transcribe.lastError = String(e && e.message || e);
        console.warn('ascultare nereușită', model, mode, e);
        asrPipe = null; asrModel = '';
        const net = /fetch|network|load/i.test(transcribe.lastError);
        if (!net) break;
        onStatus && onStatus('Descărcarea modelului s-a întrerupt, încerc din nou…');
        await new Promise(r => setTimeout(r, 3000));
      }
    }
  }
  throw last;
}
async function transcribeWith(model, mode, audio, lang, onStatus) {
  if (asrModel !== model) asrPipe = null;
  asrModel = model;
  onStatus && onStatus('Descarc modelul de subtitrare (doar prima dată)…');
  if (!asrPipe) {
    const tf = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3');
    tf.env.allowLocalModels = false;
    const opts = {
      progress_callback: p => {
        if (p.status === 'progress' && p.total) onStatus && onStatus(`Descarc modelul de subtitrare… ${Math.round(p.loaded / p.total * 100)}%`);
      },
    };
    let device = 'wasm';
    if (navigator.gpu) { try { if (await navigator.gpu.requestAdapter()) device = 'webgpu'; } catch (e) {} }
    try {
      asrPipe = await tf.pipeline('automatic-speech-recognition', model, { ...opts, device, dtype: device === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8' });
    } catch (e) {
      asrPipe = await tf.pipeline('automatic-speech-recognition', model, { ...opts, device: 'wasm', dtype: 'q8' });
    }
  }
  onStatus && onStatus('Ascult ce se spune și scriu subtitrările…');
  const pcm = await to16k(audio);
  const language = lang === 'en' ? 'english' : 'romanian';
  if (mode === 'wordOne') {
    const out = await asrPipe(pcm, { language, task: 'transcribe', chunk_length_s: 30, stride_length_s: 5, return_timestamps: 'word' });
    const ws = (out.chunks || []).map(c => ({ w: (c.text || '').trim(), s: c.timestamp[0], e: c.timestamp[1] ?? c.timestamp[0] + 0.3 }))
      .filter(x => x.w && !/^\[.*\]$/.test(x.w) && x.s != null);
    try { refineWords(ws, pcm, 16000); } catch (e) {}
    const clean = dropHalu(ws);
    if (!clean.length) throw new Error('fără cuvinte');
    transcribe.mode = 'wordOne'; window.__asrMode = 'wordOne';
    return wordsToSentences(clean);
  }
  if (mode === 'word') {
    // Cuvânt cu cuvânt: secundele cuvintelor ies greșite când modelul își lipește singur bucățile de 30 s.
    // Așa că împart eu sunetul în bucăți de cel mult 25 s, tăiate în liniște, și adun secundele corect.
    const pieces = splitQuiet(pcm, 16000, 25);
    const ws = [];
    for (let k = 0; k < pieces.length; k++) {
      const [a, b] = pieces[k];
      if (pieces.length > 1) onStatus && onStatus(`Ascult ce se spune și scriu subtitrările… ${Math.round(k / pieces.length * 100)}%`);
      const out = await asrPipe(pcm.subarray(a, b), { language, task: 'transcribe', return_timestamps: 'word' });
      const off = a / 16000;
      for (const c of out.chunks || []) {
        const w = (c.text || '').trim();
        if (!w || /^\[.*\]$/.test(w) || c.timestamp[0] == null) continue;
        ws.push({ w, s: off + c.timestamp[0], e: off + (c.timestamp[1] ?? c.timestamp[0] + 0.3) });
      }
    }
    try { refineWords(ws, pcm, 16000); } catch (e) { console.warn(e); }
    const clean = dropHalu(ws);
    transcribe.mode = 'word'; window.__asrMode = 'word';
    if (!clean.length) throw new Error('fără cuvinte');
    return wordsToSentences(clean);
  }
  const out = await asrPipe(pcm, { language, task: 'transcribe', chunk_length_s: 30, stride_length_s: 5, return_timestamps: true });
  const chunks = (out.chunks || []).map(c => ({ text: (c.text || '').trim(), s: c.timestamp[0], e: c.timestamp[1] ?? (c.timestamp[0] + 3) }))
    .filter(c => c.text && !/^\[.*\]$/.test(c.text) && !HALU.some(h => deacc(c.text).toLowerCase().replace(/[^a-z0-9 ]/g, '').includes(h)));
  return chunks;
}

// cuvintele se adună în fraze: la punct, la o pauză mai lungă sau la 18 cuvinte
export function wordsToSentences(ws) {
  const out = [];
  let cur = [];
  const flush = () => { if (cur.length) out.push({ text: cur.map(x => x.w).join(' '), s: cur[0].s, e: cur[cur.length - 1].e, w: cur }); cur = []; };
  ws.forEach((x, i) => {
    if (cur.length && (x.s - cur[cur.length - 1].e > 0.7 || cur.length >= 18)) flush();
    cur.push(x);
    if (/[.!?]$/.test(x.w)) flush();
  });
  flush();
  return out;
}

// Cuvânt cu cuvânt: bâlbe („ăăă”), cuvinte repetate („și și”, „eu cred eu cred”) și cuvinte începute
// și reluate („gar… garantează”). Scot prima încercare și las ultima, lipite fără gol.
const WFILL = /^(ă+|î+|mm+|hm+|mhm|aa+|ee+|ăă+|îî+|ah|eh|ăm|îm)$/;
const COMMON = new Set(['cum', 'tot', 'mai', 'din', 'sau', 'are', 'care', 'cat', 'fie', 'bun', 'sunt', 'asa', 'ori', 'pot', 'vor', 'vin', 'sta', 'fac', 'dar', 'iar', 'noi', 'voi', 'lor', 'ale', 'cel', 'cea', 'unde', 'cand', 'pana', 'prin', 'mod', 'tip', 'om']);
const acro = w => /^[A-ZĂÂÎȘȚ]{2,}\b/.test(String(w).replace(/^[^\p{L}]+/u, ''));
const REPEAT_OK = new Set(['foarte', 'incet', 'da', 'hai', 'mult', 'tare', 'repede', 'mereu']);
export function wordCuts(tr) {
  const ws = [], sid = [];
  (tr || []).forEach((c, ci) => (c.w || []).forEach(x => { ws.push(x); sid.push(ci); }));
  if (!ws.length) return [];
  ws.forEach(x => { x.cut = false; });
  const k = ws.map(x => key(x.w).join(' '));
  const cuts = [];
  // litere fără spații și cu formele scurte la fel („îți” = „-ți”), ca o reluare să se recunoască oricum ar fi scrisă
  const CL = { iti: 'ti', imi: 'mi', isi: 'si', il: 'l', ii: 'i', ne: 'ne' };
  const cs = (a, b) => ws.slice(a, b).map(x => key(x.w).map(q => CL[q] || q).join('')).join('');
  const lev = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, q) => q); for (let p = 1; p <= a.length; p++) { let pr = d[0]; d[0] = p; for (let q = 1; q <= b.length; q++) { const t = d[q]; d[q] = Math.min(d[q] + 1, d[q - 1] + 1, pr + (a[p - 1] === b[q - 1] ? 0 : 1)); pr = t; } } return d[b.length]; };
  const cut = (i, j) => { // scoate cuvintele i..j-1, până la începutul cuvântului j
    for (let q = i; q < j; q++) ws[q].cut = true;
    const end = j < ws.length ? ws[j].s - 0.03 : ws[j - 1].e;
    cuts.push([Math.max(0, ws[i].s - 0.02), end]);
  };
  // începuturi abandonate: o frază scurtă (1-5 cuvinte) cu care începe și fraza următoare
  // („Talentul… Talentul… Talentul nu e de ajuns”): se scoate, oricât de lungă a fost pauza de gândire
  const T = (tr || []).filter(c => c.w && c.w.length);
  for (let a = 0; a + 1 < T.length; a++) {
    const A = T[a].w.map(x => key(x.w).join(' ')).filter(Boolean), B = T[a + 1].w.map(x => key(x.w).join(' ')).filter(Boolean);
    if (!A.length || A.length > 5 || B.length <= A.length - 1 || T[a + 1].s - T[a].e > 15) continue;
    const pre = A.every((w, q) => q < A.length - 1 ? w === B[q] : (w === B[q] || (w.length >= 2 && B[q] && B[q].startsWith(w))));
    if (!pre || (A.length === B.length && A.length <= 2 && REPEAT_OK.has(A[0]))) continue;
    const i0 = ws.indexOf(T[a].w[0]), j0 = ws.indexOf(T[a + 1].w[0]);
    if (i0 >= 0 && j0 > i0) cut(i0, j0);
  }
  // cuvânt întrerupt („un--”, „pr--”, cum le scrie Scribe): se scoate, împreună cu cuvintele dinaintea lui
  // pe care le spui din nou imediat după („Poate e un-- poate ești”, „ca să îți pr-- care să îți”)
  const cw = q => key(ws[q].w).map(x => CL[x] || x).join('');
  const like = (a, b) => a && b && (a === b || (a.length >= 1 && b.startsWith(a)) || (b.length >= 1 && a.startsWith(b)) || (Math.min(a.length, b.length) >= 4 && lev(a, b) <= 1));
  for (let i = 0; i < ws.length; i++) {
    if (ws[i].cut || !/(--|—|–)\s*$/.test(ws[i].w)) continue;
    let L = 0;
    for (let n = Math.min(12, i); n >= 1; n--) {
      if (i + n >= ws.length || ws[i - n].cut) continue;
      if (ws[i].s - ws[i - n].e > 8) continue;
      let ok = true;
      for (let q = 0; q < n && ok; q++) ok = like(cw(i - n + q), cw(i + 1 + q));
      if (ok) { L = n; break; }
    }
    cut(i - L, i + 1);
  }
  for (let i = 0; i < ws.length; i++) {
    if (ws[i].cut) continue;
    if (!k[i]) continue;
    if (WFILL.test(k[i])) { cut(i, i + 1); continue; }
    let done = false;
    for (let n = 4; n >= 1 && !done; n--) {
      if (i + 2 * n > ws.length) continue;
      let same = true;
      for (let q = 0; q < n; q++) if (!k[i + q] || k[i + q] !== k[i + n + q]) { same = false; break; }
      if (!same) continue;
      if (n === 1 && REPEAT_OK.has(k[i])) continue;
      if (n === 1 && acro(ws[i].w) !== acro(ws[i + 1].w)) continue; // „departament AI, ai putea”: AI și „ai” nu sunt o repetiție
      // după o greșeală te oprești să te gândești: reluarea poate veni și după 3-4 secunde
      if (ws[i + n].s - ws[i + n - 1].e > 4) continue;
      // o frază încheiată („…e important. Important e să…”) nu e o încercare greșită
      if (n < 4 && /[.!?]$/.test(ws[i + n - 1].w)) continue;
      cut(i, i + n); done = true;
    }
    if (done) continue;
    // reluare din mijlocul frazei: „îți scrie factur… îți scrie facturile”, „ca să ai mai mult ca să ai mai mult timp”.
    // Prima încercare (2-8 cuvinte, ultimul putând fi rupt) se scoate, rămâne reluarea.
    for (let L = Math.min(8, Math.floor((ws.length - i) / 2)); L >= 2 && !done; L--) {
      const j = i + L;
      let ok = true;
      for (let q = 0; q < L && ok; q++) {
        const a = k[i + q], b = k[j + q];
        if (!a || !b) ok = false;
        else if (q < L - 1) ok = a === b;
        else ok = a === b || (a.length >= 2 && b.length > a.length && b.startsWith(a));
      }
      if (!ok) continue;
      // o frază întreagă spusă din nou e o dublă: o lasă pe seama dublelor (unde poți alege și altă dublă)
      if (sid[i] !== sid[j] && (i === 0 || sid[i - 1] !== sid[i]) && sid[j - 1] === sid[i] && sid[j] !== sid[i]) continue;
      if (L <= 2 && k.slice(i, j).every(w => REPEAT_OK.has(w))) continue;
      if (ws[j].s - ws[j - 1].e > 4) continue;
      if (L < 4 && /[.!?]$/.test(ws[j - 1].w)) continue;
      cut(i, j); done = true;
    }
    if (done) continue;
    // reluare scrisă puțin altfel („care să îți… care să-ți”, „fără s… fără să cobori”): se compară literele, nu cuvintele
    for (let L = Math.min(6, ws.length - i - 1); L >= 1 && !done; L--) {
      const A = cs(i, i + L); if (A.length < 5) continue;
      const j = i + L;
      if (ws[j] && ws[j].s - ws[j - 1].e > 4) continue;
      if (L < 4 && /[.!?]$/.test(ws[j - 1].w)) continue;
      // o frază întreagă spusă din nou e o dublă: o lasă pe seama dublelor
      if (j < ws.length && sid[j] !== sid[i] && sid[j - 1] === sid[i] && (i === 0 || sid[i - 1] !== sid[i])) continue;
      for (let M = Math.max(1, L - 1); M <= L + 2 && j + M <= ws.length && !done; M++) {
        const Bs = cs(j, j + M);
        if (Bs.length < A.length - 1) continue;
        const B = Bs.slice(0, A.length + 1);
        if (A === Bs.slice(0, A.length) || (A.length >= 7 && lev(A, Bs.slice(0, A.length)) <= 1) || (A.length >= 7 && lev(A, B) <= 1)) {
          if (k.slice(i, j).every(w => REPEAT_OK.has(w))) break;
          cut(i, j); done = true;
        }
      }
    }
    if (done) continue;
    const nx = k[i + 1];
    if (nx && k[i].length >= 2 && nx.length > k[i].length + 1 && nx.startsWith(k[i]) && ws[i + 1].s - ws[i].e < 1.2 && /[-—…]$|^\S+$/.test(ws[i].w)) {
      // „gar garantează”: doar dacă fragmentul nu e un cuvânt întreg obișnuit („că” → „căci” nu)
      if (/[-—…]$/.test(ws[i].w) || (k[i].length >= 3 && !COMMON.has(k[i]))) cut(i, i + 1);
    }
  }
  // golurile dintre cuvinte: Whisper nu scrie bâlbele, începuturile abandonate și „ăăă”-urile, dar ele se aud.
  // Tot ce stă între două cuvinte scrise, mai mult de 0,3 s, se scoate (liniște sau bâlbă nescrisă).
  const kept = ws.filter(x => !x.cut);
  for (let i = 0; i + 1 < kept.length; i++) {
    const a = kept[i], b = kept[i + 1];
    // marginile lasă finalul cuvântului întreg (consoanele de la final sunt slabe și Whisper le dă un sfârșit prea devreme)
    if (b.s - a.e > 0.4) cuts.push([a.e + 0.16, b.s - 0.1]);
  }
  // un cuvânt scurt întins pe mai mult de 1,2 s ascunde de obicei o bâlbă lipită de el: păstrez doar finalul lui
  for (let i = 0; i < kept.length; i++) {
    const x = kept[i], p = kept[i - 1], n = key(x.w).join('').length;
    const exp = 0.12 + 0.075 * n;
    // „Ai un… ai un diagnostic”: Whisper scrie o dată „Ai un”, dar „un” ține cât amândouă încercările.
    // Două cuvinte scurte lipite, al doilea întins: tai prima jumătate (prima încercare), rămâne a doua întreagă.
    if (p && n <= 3 && key(p.w).join('').length <= 3 && x.s - p.e < 0.12 && x.e - x.s > Math.max(0.6, exp * 2.2) && x.e - x.s < 1.8) {
      cuts.push([p.s - 0.02, p.s + (x.e - p.s) / 2 - 0.03]);
      continue;
    }
    if (x.e - x.s > Math.max(1.2, exp * 2.5)) cuts.push([x.s - 0.02, x.e - exp - 0.08]);
  }
  // frazele rămân cu textul curat
  (tr || []).forEach(c => {
    if (!c.w || !c.w.some(x => x.cut)) return;
    const kept = c.w.filter(x => !x.cut);
    if (c.w[0].cut && kept.length && /^\p{Lu}/u.test(c.w[0].w)) kept[0].w = kept[0].w.charAt(0).toUpperCase() + kept[0].w.slice(1);
    c.text = applyFixes(kept.map(x => x.w).join(' '));
  });
  return cuts;
}

// Împarte o frază în grupuri scurte (2–4 cuvinte), cum se vede bine pe telefon
function captionGroups(chunk, maxWords = 4) {
  if (chunk.w && chunk.w.length) {
    const ws = chunk.w.filter(x => !x.cut), out = [];
    let cur = [];
    const flush = () => { if (cur.length) out.push({ text: applyFixes(cur.map(x => x.w).join(' ')), s: cur[0].s, e: Math.max(cur[cur.length - 1].e, cur[0].s + 0.3), ws: cur }); cur = []; };
    for (const x of ws) {
      cur.push(x);
      const len = cur.map(y => y.w).join(' ').length;
      if (cur.length >= maxWords || len >= maxWords * 5 || /[.,!?;:]$/.test(x.w)) flush();
    }
    flush();
    return out;
  }
  const words = chunk.text.split(/\s+/).filter(Boolean);
  const groups = [];
  let cur = [];
  for (const w of words) {
    cur.push(w);
    const len = cur.join(' ').length;
    if (cur.length >= maxWords || len >= maxWords * 5 || /[.,!?;:]$/.test(w)) { groups.push(cur.join(' ')); cur = []; }
  }
  if (cur.length) groups.push(cur.join(' '));
  const totalChars = groups.reduce((a, g) => a + g.length, 0) || 1;
  const dur = Math.max(0.3, chunk.e - chunk.s);
  let t = chunk.s;
  return groups.map(g => {
    const d = dur * g.length / totalChars;
    const r = { text: g, s: t, e: t + d };
    t += d;
    return r;
  });
}

// ---------- Regizorul ----------
// items: [{media, analysis:{segments, ratio, transcript}}]
// Dublele: aceeași frază spusă de mai multe ori (2, 3, 4 duble). Se compară fraza întreagă, nu doar
// începutul. Implicit rămâne ULTIMA dublă; celelalte se scot cu tot ce e între ele, ca dublele să se lege fără pauză.
const key = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
function overlap(a, b) {
  const m = new Map();
  b.forEach(w => m.set(w, (m.get(w) || 0) + 1));
  let c = 0;
  a.forEach(w => { const k = m.get(w); if (k) { c++; m.set(w, k - 1); } });
  return c;
}
const FILLER = /^(a+|ă+|î+|m+|e+|hm+|mhm|deci|bun|gata|stai|stop)$/;
// începutul și finalul: videoul pornește pe primul cuvânt adevărat și se oprește după ultimul.
// Scot zgomotele scurte și izolate de la margini (respirație, foșnet, „gata”, atins microfonul).
export function trimEdges(segs, tr) {
  let out = segs.map(x => [...x]);
  const isNoise = (a, b) => a[1] - a[0] < 0.6 && b && b[0] - a[1] >= 0.4;
  while (out.length > 1 && isNoise(out[0], out[1])) out.shift();
  const lastNoise = () => { const z = out[out.length - 1], y = out[out.length - 2]; return z[1] - z[0] < 0.6 && z[0] - y[1] >= 0.4; };
  while (out.length > 1 && lastNoise()) out.pop();
  const real = (tr || []).filter(c => !key(c.text).every(w => FILLER.test(w)));
  if (real.length) {
    const st = real[0].s - 0.12, en = real[real.length - 1].e + 0.5;
    if (st > 0.2) out = out.map(([a, b]) => [Math.max(a, st), b]).filter(([a, b]) => b - a > 0.15);
    out = out.map(([a, b]) => [a, Math.min(b, en)]).filter(([a, b]) => b - a > 0.15);
  }
  return out.length ? out : segs;
}
export function findTakes(tr, mediaId) {
  tr = tr || [];
  const n = tr.length, next = new Array(n).fill(-1), prev = new Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const A = key(tr[i].text);
    if (A.length < 3) continue;
    for (let j = i + 1; j < n; j++) {
      if (tr[j].s - tr[i].e > 45) break;
      if (prev[j] >= 0) continue;
      const B = key(tr[j].text);
      if (B.length < 3) continue;
      const c = overlap(A, B);
      const sameStart = A.slice(0, 3).join(' ') === B.slice(0, 3).join(' ');
      const similar = c >= 3 && c / A.length >= 0.6 && c / B.length >= 0.35;
      if (similar || sameStart) { next[i] = j; prev[j] = i; break; }
    }
  }
  const groups = [];
  for (let i = 0; i < n; i++) {
    if (prev[i] >= 0 || next[i] < 0) continue;
    const idx = [];
    for (let k = i; k >= 0; k = next[k]) idx.push(k);
    // o dublă ruptă de o pauză în mai multe bucăți: bucățile dintre încercări care se regăsesc în încercarea
    // următoare fac parte tot din dubla greșită și se taie cu ea, până la începutul reluării
    const items = idx.map((k, m) => {
      let cutTo = tr[k + 1] ? tr[k + 1].s : tr[k].e;
      const nk = idx[m + 1];
      if (nk != null && nk > k + 1 && tr[nk].s - tr[k].s <= 30) {
        const NB = key(tr[nk].text).concat(...idx.slice(m + 2).map(z => key(tr[z].text)));
        const mid = tr.slice(k + 1, nk);
        if (mid.every(c => { const M = key(c.text); return M.length <= 2 || overlap(M, NB) / M.length >= 0.6; })) cutTo = tr[nk].s;
      }
      return { mediaId, s: tr[k].s, e: tr[k].e, text: tr[k].text, cutTo };
    });
    groups.push({ key: mediaId + ':' + Math.round(tr[i].s * 10), items });
  }
  return groups;
}
function takeRanges(tr, groups, choice = {}) {
  const out = [];
  for (const g of groups) {
    const keep = choice[g.key] ?? g.items.length - 1;
    g.keep = keep;
    g.items.forEach((it, k) => {
      if (k === keep) return;
      // scoatem dubla și tot ce e după ea până la fraza următoare (respirații, „stai, o iau de la capăt”)
      out.push([it.s, k < keep || k === g.items.length - 1 ? it.cutTo : it.e]);
    });
  }
  for (const c of tr || []) if (key(c.text).every(w => FILLER.test(w))) out.push([c.s, c.e]);
  return out;
}
function subtract(segs, ranges) {
  let out = segs.map(s => [...s]);
  for (const [a, b] of ranges) {
    const next = [];
    for (const [s, e] of out) {
      if (b <= s || a >= e) { next.push([s, e]); continue; }
      if (a > s + 0.15) next.push([s, a]);
      if (b < e - 0.15) next.push([b, e]);
    }
    out = next;
  }
  return out;
}

export function direct({ items, music, musicBeats, options, timeline }) {
  const P = options.preset || null;
  const pace = P ? P.pace : (options.pace || 'normal');
  const maxShot = P ? P.maxShot : { calm: 7, normal: 4.5, rapid: 3 }[pace];
  const maxWords = P ? P.caption.maxWords : 4;
  const takes = [];
  const talking = items.filter(it => it.media.type === 'video' && it.analysis && it.analysis.ratio > 0.3 && it.analysis.segments.length);
  const visuals = items.filter(it => !talking.includes(it));
  const clips = [], overlays = [], texts = [], words = [], sentences = [];
  let mode;

  let nWordCuts = 0;
  if (talking.length) {
    mode = 'talking';
    let zi = 0;
    for (const it of talking) {
      const segs = [];
      const wc = wordCuts(it.analysis.transcript);
      const vo = it.analysis.audio ? voiceMap(it.analysis.audio) : null;
      // tăietura cade în cel mai liniștit loc din preajmă: nu se mai aude o bucată de cuvânt ca o „trecere”
      // reluări pe care nicio ascultare nu le scrie („care să îți… care să-ți” scris o singură dată):
      // cuvântul ține mult mai mult decât ar trebui și are o pauză scurtă înăuntru; se taie până la pauză, rămâne reluarea
      if (vo) {
        const kw = []; (it.analysis.transcript || []).forEach(c => (c.w || []).forEach(x => { if (!x.cut) kw.push(x); }));
        for (const x of kw) {
          const n = key(x.w).join('').length, exp = 0.12 + 0.075 * n, d = x.e - x.s;
          if (d < Math.max(0.6, exp * 1.8)) continue;
          const dip = vo.lastDip(x.s + 0.2, x.e - Math.min(exp * 0.7, 0.35));
          if (dip != null && dip - x.s > 0.3) wc.push([x.s - 0.02, dip]);
        }
      }
      if (vo) wc.forEach(c => { c[1] = vo.quietNear(c[1], 0.12); });
      // între două tăieturi apropiate nu rămâne o fărâmă de sunet (sub 0,3 s): se taie tot
      wc.sort((x, y) => x[0] - y[0]);
      for (let q = 0; q + 1 < wc.length; q++) if (wc[q + 1][0] - wc[q][1] < 0.3 && wc[q + 1][0] > wc[q][0]) { wc[q][1] = Math.max(wc[q][1], wc[q + 1][1]); wc.splice(q + 1, 1); q--; }
      (it.analysis.transcript || []).forEach(c => { if (c.w && c.w.length) { c.w = fixWords(c.w); c.text = applyFixes(c.w.filter(x => !x.cut).map(x => x.w).join(' ')); } });
      nWordCuts += wc.length;
      const groups = findTakes(it.analysis.transcript, it.media.id);
      const rr = takeRanges(it.analysis.transcript, groups, options.takeChoice).concat(wc);
      takes.push(...groups);
      // detecția de voce taie devreme finalurile slabe („conținu-t”): marginile se întind până la capătul cuvântului rostit
      const allW = []; (it.analysis.transcript || []).forEach(c => (c.w || []).forEach(x => allW.push(x)));
      const keptW = allW.filter(x => !x.cut);
      const widen = ([s, e]) => {
        for (const w of keptW) {
          if (w.s < e && w.e + 0.15 > e) { const nx = allW.find(x => x.s > w.s + 0.01); e = Math.max(e, Math.min(w.e + 0.18, nx ? nx.s - 0.03 : w.e + 0.18)); }
          if (w.e > s && w.s - 0.1 < s) { const pv = [...allW].reverse().find(x => x.e < w.e - 0.01); s = Math.min(s, Math.max(w.s - 0.1, pv ? pv.e + 0.03 : w.s - 0.1)); }
        }
        return [s, e];
      };
      // după lărgire, bucățile vecine se pot suprapune: se unesc, altfel aceeași bucată de sunet s-ar auzi de două ori
      const wide = it.analysis.segments.map(widen).sort((a, b) => a[0] - b[0]), merged = [];
      for (const g of wide) { const l = merged[merged.length - 1]; if (l && g[0] <= l[1] + 0.02) l[1] = Math.max(l[1], g[1]); else merged.push([...g]); }
      const spoken = subtract(merged, rr);
      // fiecare bucată pornește exact când începe vocea, nu cu liniștea sau respirația dinainte
      // dacă bucata începe cu coada unui cuvânt tăiat (de ex. finalul dublei de dinainte), pornește de la primul cuvânt păstrat
      const firstAt = (s, e) => { const w = keptW.find(x => x.e > s + 0.05 && x.s < e); return w && w.s - 0.06 > s ? w.s - 0.06 : s; };
      const tight = spoken.map(([s, e]) => { s = firstAt(s, e); return [vo ? vo.onset(s, e) : s, e]; });
      for (const [s, e] of trimEdges(tight, it.analysis.transcript)) {
        // planurile lungi se rup în două-trei cadre cu încadrare diferită
        const n = Math.max(1, Math.round((e - s) / maxShot));
        const step = (e - s) / n;
        for (let k = 0; k < n; k++) segs.push([s + k * step, s + (k + 1) * step]);
      }
      segs.forEach(([s, e]) => {
        const close = zi % 2 === 1;
        if (P) {
          const [z0, z1] = P.zooms[zi % 2];
          const pc = clips[clips.length - 1], jump = !!(pc && pc.mediaId === it.media.id && Math.abs(pc.out - s) > 0.05);
          clips.push({ id: uid(), mediaId: it.media.id, in: s, out: e, speed: options.speed || 1, volume: 1, zoom: z0, zoomTo: z1, fit: 'fill', transition: jump ? 'punch' : 'none', panY: close ? 0.04 : 0 });
        } else {
          const push = (e - s) > 2.5 && zi % 3 === 0;
          clips.push({
            id: uid(), mediaId: it.media.id, in: s, out: e, speed: options.speed || 1, volume: 1,
            zoom: close ? 1.18 : 1.0, zoomTo: push ? (close ? 1.24 : 1.07) : null,
            fit: 'fill', transition: 'none', panY: close ? 0.06 : 0,
          });
        }
        zi++;
      });
    }
    // imaginile și clipurile fără vorbă devin cadre peste vorbitor
    const total = timeline(clips);
    if (visuals.length) {
      const slots = [];
      for (let t = 3.5; t < total - 3; t += Math.max(5, total / (visuals.length + 1))) slots.push(t);
      visuals.forEach((it, i) => {
        const t = slots[i % Math.max(1, slots.length)] ?? Math.min(total - 2.5, 3.5 + i * 3);
        if (t === undefined || t < 0) return;
        const d = it.media.type === 'image' ? 2.8 : Math.min(3.2, it.media.duration || 3);
        const vin = it.media.type === 'video' ? Math.max(0, (it.media.duration - d) * 0.35) : 0;
        overlays.push({ id: uid(), mediaId: it.media.id, start: t, in: vin, out: vin + d, zoom: 1.0, zoomTo: 1.12, fit: it.media.type === 'image' ? 'blur' : 'fill' });
      });
    }
    // subtitrări
    for (const it of talking) {
      const tr = it.analysis.transcript;
      if (!tr) continue;
      for (const ch of tr) {
        const cs = timeline.map(it.media.id, ch.s, clips), ce = timeline.map(it.media.id, ch.e - 0.01, clips);
        if (cs != null || ce != null) sentences.push({ text: ch.text, s: cs ?? ce, e: ce ?? cs });
        for (const g of captionGroups(ch, maxWords)) {
          if (g.ws) {
            // cuvinte cu secunda lor: fiecare cuvânt apare exact când e rostit
            const m = g.ws.map(x => ({ w: x.w, a: timeline.map(it.media.id, x.s + 0.02, clips) ?? timeline.map(it.media.id, (x.s + x.e) / 2, clips), b: timeline.map(it.media.id, x.e - 0.01, clips) })).filter(x => x.a != null || x.b != null);
            if (!m.length) continue;
            const s = m[0].a ?? m[0].b, e = Math.max(s + 0.3, m[m.length - 1].b ?? m[m.length - 1].a);
            m.forEach(x => words.push({ w: x.w, t: x.a ?? x.b }));
            texts.push({ id: uid(), text: g.text, start: s, end: e, style: 'caption', x: 0.5, y: 0.72, size: 1, color: '#ffffff', accent: '#ffd400' });
            continue;
          }
          const a = timeline.map(it.media.id, g.s, clips);
          const b = timeline.map(it.media.id, g.e - 0.01, clips);
          const mid = timeline.map(it.media.id, (g.s + g.e) / 2, clips);
          if (a == null && b == null && mid == null) continue;
          const s = a ?? mid ?? b, e = b ?? mid ?? a;
          if (e - s < 0.15) continue;
          const gw = g.text.split(/\s+/);
          gw.forEach((w, k) => words.push({ w, t: s + (e - s) * k / gw.length }));
          texts.push({ id: uid(), text: g.text, start: s, end: e, style: 'caption', x: 0.5, y: 0.72, size: 1, color: '#ffffff', accent: '#ffd400' });
        }
      }
    }
  } else {
    mode = 'montage';
    const beatLen = musicBeats ? musicBeats.period * (pace === 'rapid' ? 2 : pace === 'calm' ? 8 : 4) : ({ calm: 3.2, normal: 2.2, rapid: 1.4 }[pace]);
    let k = 0;
    for (const it of visuals) {
      const m = it.media;
      if (m.type === 'image') {
        clips.push({ id: uid(), mediaId: m.id, in: 0, out: beatLen, speed: 1, volume: 0, zoom: k % 2 ? 1.15 : 1.0, zoomTo: k % 2 ? 1.0 : 1.15, fit: 'blur', transition: k && k % 4 === 0 ? 'flash' : 'none' });
        k++;
      } else {
        const d = m.duration || beatLen;
        // dintr-un clip lung iau mai multe momente
        const takes = Math.max(1, Math.min(4, Math.floor(d / (beatLen * 3))));
        for (let j = 0; j < takes; j++) {
          const len = Math.min(beatLen, d);
          const st = takes === 1 ? Math.max(0, (d - len) * 0.4) : (d - len) * (j + 0.5) / takes;
          clips.push({ id: uid(), mediaId: m.id, in: st, out: st + len, speed: 1, volume: music ? 0 : 1, zoom: k % 2 ? 1.12 : 1.0, zoomTo: k % 3 === 0 ? 1.08 : null, fit: 'fill', transition: k && k % 4 === 0 ? 'flash' : (k % 4 === 2 ? 'zoom' : 'none') });
          k++;
        }
      }
    }
  }

  // titlul de deschidere (cârligul)
  let hook = (options.title || '').trim();
  if (!hook && talking.length && talking[0].analysis.transcript && talking[0].analysis.transcript.length) {
    hook = (talking[0].analysis.transcript.find(c => c.text && c.text.trim()) || { text: '' }).text.split(/\s+/).slice(0, 7).join(' ').replace(/[,.;:]+$/, '');
  }
  if (hook) texts.push({ id: uid(), text: hook.toUpperCase(), start: 0, end: Math.min(3, Math.max(1.5, timeline(clips) * 0.3)), style: 'title', x: 0.5, y: 0.16, size: 1, color: '#ffffff', accent: '#ff3b5c' });

  const musicCfg = music ? { mediaId: music.id, volume: P ? P.music : (mode === 'talking' ? 0.14 : 0.9), offset: 0 } : null;
  sentences.sort((a, b) => a.s - b.s); words.sort((a, b) => a.t - b.t);
  return { mode, clips, overlays, texts, words, sentences, takes, wordCuts: nWordCuts, music: musicCfg, look: P ? P.look : (mode === 'talking' ? 'clar' : 'vivid') };
}

// ---------- Corecturi învățate ----------
// Când corectezi un cuvânt în subtitrări, aplicația ține minte și îl repară singură data viitoare.
const norm = w => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
export function getFixes() { try { return JSON.parse(localStorage.getItem('fixes') || '{}'); } catch (e) { return {}; } }
export function setFixes(f) { localStorage.setItem('fixes', JSON.stringify(f)); }

// Compară textul vechi cu cel corectat și reține ce s-a schimbat
export function learnFix(oldText, newText) {
  const a = oldText.trim().split(/\s+/).filter(Boolean), b = newText.trim().split(/\s+/).filter(Boolean);
  const fixes = getFixes(), learned = [];
  if (a.length === b.length) {
    a.forEach((w, i) => {
      const k = norm(w), v = norm(b[i]) ? b[i].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') : '';
      if (k && v && k !== norm(v)) { fixes[k] = v; learned.push([k, v]); }
    });
  } else if (a.length && b.length) {
    // păstrează doar partea schimbată din mijloc
    let i = 0, ja = a.length, jb = b.length;
    while (i < ja && i < jb && norm(a[i]) === norm(b[i])) i++;
    while (ja > i && jb > i && norm(a[ja - 1]) === norm(b[jb - 1])) { ja--; jb--; }
    const k = a.slice(i, ja).map(norm).filter(Boolean).join(' ');
    const v = b.slice(i, jb).join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (k && v && ja - i <= 4) { fixes[k] = v; learned.push([k, v]); }
  }
  if (learned.length) setFixes(fixes);
  return learned;
}

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Cuvintele englezești pe care Whisper (pus pe română) le scrie cum se aud: „risărci” → „research”.
// Corecturile tale au întâietate; lista se completează singură din ce corectezi tu.
const deacc = w => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const EN = {
  'risarci': 'research', 'risarcii': 'research', 'risarciuri': 'research-uri', 'risarciul': 'research-ul', 'riserci': 'research', 'riseci': 'research', 'risarch': 'research', 'ri sarci': 'research', 'ri serci': 'research', 'risorci': 'research',
  'promt': 'prompt', 'promptul': 'prompt-ul', 'prompturi': 'prompt-uri', 'promturi': 'prompt-uri',
  'ceat gpt': 'ChatGPT', 'ciat gpt': 'ChatGPT', 'chat gpt': 'ChatGPT', 'cet gpt': 'ChatGPT', 'ceatgpt': 'ChatGPT', 'chatgpt': 'ChatGPT', 'ceat gi pi ti': 'ChatGPT', 'ciat gi pi ti': 'ChatGPT',
  'clod': 'Claude', 'clodul': 'Claude', 'claud': 'Claude', 'cloud cod': 'Claude Code', 'clod cod': 'Claude Code', 'claude cod': 'Claude Code',
  'uorcflou': 'workflow', 'uorcflouri': 'workflow-uri', 'workflo': 'workflow', 'uorc flou': 'workflow',
  'fidbec': 'feedback', 'fidbek': 'feedback', 'fid bec': 'feedback', 'dedlain': 'deadline', 'ded lain': 'deadline',
  'biznis': 'business', 'biznisul': 'business-ul', 'bizniz': 'business', 'startap': 'startup', 'startapuri': 'startup-uri',
  'onlain': 'online', 'oflain': 'offline', 'imeil': 'email', 'imeiluri': 'email-uri', 'imeilul': 'email-ul', 'meil': 'mail', 'meiluri': 'mail-uri',
  'cetbot': 'chatbot', 'ceatbot': 'chatbot', 'ciatbot': 'chatbot', 'cet bot': 'chatbot',
  'lid': 'lead', 'liduri': 'lead-uri', 'liduri': 'lead-uri', 'fanel': 'funnel', 'fanelul': 'funnel-ul', 'rils': 'reels', 'rilsuri': 'reels', 'riluri': 'reels',
  'deshbord': 'dashboard', 'desbord': 'dashboard', 'softuer': 'software', 'softuerul': 'software-ul', 'hardur': 'hardware',
  'contentul': 'content-ul', 'creator': 'creator', 'influenser': 'influencer', 'branding': 'branding', 'brendul': 'brandul', 'brend': 'brand',
  'tiktoc': 'TikTok', 'tic toc': 'TikTok', 'tik tok': 'TikTok', 'iutub': 'YouTube', 'iu tub': 'YouTube', 'youtub': 'YouTube', 'lincdin': 'LinkedIn', 'lincdinul': 'LinkedIn', 'linkdin': 'LinkedIn', 'linked in': 'LinkedIn', 'insta': 'Insta', 'fesbuc': 'Facebook', 'feisbuc': 'Facebook', 'feisbuk': 'Facebook',
  'gugal': 'Google', 'gugăl': 'Google', 'notion': 'Notion', 'noșăn': 'Notion', 'noșan': 'Notion', 'zapier': 'Zapier', 'zepier': 'Zapier', 'meic': 'Make', 'en eit en': 'n8n', 'n eit n': 'n8n', 'naitn': 'n8n',
  'ei ai': 'AI', 'ei ai-ul': 'AI-ul', 'lidurile': 'lead-urile', 'lidurilor': 'lead-urilor', 'eiai': 'AI', 'ei-ai': 'AI', 'ai-ul': 'AI-ul', 'ei aiul': 'AI-ul', 'eiaiul': 'AI-ul',
  'agentic': 'agentic', 'tasc': 'task', 'tascuri': 'task-uri', 'taskuri': 'task-uri', 'skil': 'skill', 'skiluri': 'skill-uri', 'schil': 'skill', 'schiluri': 'skill-uri',
  'tul': 'tool', 'tuluri': 'tool-uri', 'aplicesan': 'application', 'api': 'API', 'ei pi ai': 'API', 'saas': 'SaaS', 'sas': 'SaaS',
  'autopailat': 'autopilot', 'otopailot': 'autopilot', 'autopailot': 'autopilot', 'mitingul': 'meeting-ul', 'miting': 'meeting', 'coll': 'call', 'col': 'call', 'colul': 'call-ul',
  'tărget': 'target', 'targhet': 'target', 'tarket': 'target', 'cijamp': 'CTA', 'si ti ei': 'CTA', 'hucul': 'hook-ul', 'huc': 'hook', 'hook': 'hook', 'storitelling': 'storytelling', 'stori teling': 'storytelling', 'storiteling': 'storytelling',
  'ingeigment': 'engagement', 'engheigment': 'engagement', 'reach': 'reach', 'rici': 'reach', 'vairal': 'viral', 'trending': 'trending', 'trendin': 'trending',
  'fridom': 'freedom', 'freelancer': 'freelancer', 'frilanser': 'freelancer', 'coaci': 'coach', 'couci': 'coach', 'couciing': 'coaching', 'coucing': 'coaching', 'mindset': 'mindset', 'maindset': 'mindset',
  'aplicatia ei ai': 'aplicația AI', 'machin lerning': 'machine learning', 'masin lerning': 'machine learning', 'dip lerning': 'deep learning',
};
function applyEN(text) {
  const toks = text.split(/(\s+)/);
  const bare = t => deacc(norm(t));
  const keep = (tok, v) => { const m = tok.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u); let r = v; if (m[2][0] && m[2][0] === m[2][0].toUpperCase() && m[2][0] !== m[2][0].toLowerCase() && r[0] === r[0].toLowerCase()) r = r[0].toUpperCase() + r.slice(1); return m[1] + r + m[3]; };
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (/^\s+$/.test(t) || !t) { out.push(t); continue; }
    // două, trei, patru cuvinte lipite („ceat gi pi ti”)
    let hit = false;
    for (let n = 4; n >= 2 && !hit; n--) {
      const idx = []; for (let j = i; j < toks.length && idx.length < n; j++) if (!/^\s*$/.test(toks[j])) idx.push(j);
      if (idx.length < n) continue;
      const k = idx.map(j => bare(toks[j])).join(' ');
      if (EN[k]) { const last = toks[idx[n - 1]]; const tail = (last.match(/[^\p{L}\p{N}]*$/u) || [''])[0]; out.push(keep(t, EN[k]).replace(/[^\p{L}\p{N}-]*$/u, '') + tail); i = idx[n - 1]; hit = true; }
    }
    if (hit) continue;
    const k = bare(t);
    out.push(EN[k] && EN[k] !== k ? keep(t, EN[k]) : t);
  }
  return out.join('');
}
// Cuvintele, reparate unul câte unul înainte de montaj (ca și subtitrarea cuvânt cu cuvânt să iasă corect):
// „-a”, „-ti” se lipesc de cuvântul dinainte; „EI” spus ca „AI” rămâne AI; diacriticele lipsă se pun la loc.
const RO_W = { 'edită': 'edita', 'si': 'și', 'sa': 'să', 'fara': 'fără', 'plateasca': 'plătească', 'plateste': 'plătește', 'ajuta': 'ajută', 'compara': 'compară', 'doua': 'două', 'odata': 'odată', 'gărantează': 'garantează', 'garanteaza': 'garantează', 'continut': 'conținut', 'continutul': 'conținutul', 'servici': 'servicii', 'risărcii': 'research', 'risarcii': 'research', 'risărci': 'research', 'făl': 'fă-l', 'fal': 'fă-l', 'veșce': 'vezi ce', 'vesce': 'vezi ce', 'vezce': 'vezi ce', 'iti': 'îți', 'isi': 'își', 'il': 'îl', 'in': 'în', 'daca': 'dacă', 'tau': 'tău', 'tai': 'tăi', 'cand': 'când', 'pana': 'până', 'dupa': 'după', 'inca': 'încă', 'asa': 'așa', 'clientii': 'clienții', 'banii': 'banii', 'agentii': 'agenții', 'afacerii': 'afacerii', 'astazi': 'astăzi', 'maine': 'mâine', 'saptamana': 'săptămână', 'bani': 'bani', 'castig': 'câștig', 'castigi': 'câștigi', 'stii': 'știi', 'sti': 'ști', 'intreaba': 'întreabă', 'incepe': 'începe', 'invata': 'învață', 'facut': 'făcut', 'fac': 'fac', 'trebuie': 'trebuie', 'gandeste': 'gândește', 'iti-ar': 'ți-ar', 'sa-ți': 'să-ți', 'sa-ti': 'să-ți', 'si-a': 'și-a', 'dintr-odata': 'dintr-odată', 'dintr-odată': 'dintr-odată', 'fătestul': 'fă testul', 'fatestul': 'fă testul', 'fătestu': 'fă testul', 'subtrări': 'subtitrări', 'subtrari': 'subtitrări', 'subtrare': 'subtitrare', 'intervia': 'intervii', 'renuz': 'renunț', 'renunti': 'renunți', 'piezi': 'pierzi', 'piarzi': 'pierzi', 'relorile': 'erorile' };
const RO_2 = { 'complete diferite': 'complet diferite', 'complete diferit': 'complet diferit', 'primeste oferta': 'primește o ofertă', 'acela si': 'același', 'aceea si': 'aceeași', 'acelasi': 'același', 'si-a': 'și-a', 'si-au': 'și-au', 'fara-ti': 'fără-ți', 'gat testul': 'fă testul', 'fa testul': 'fă testul' };
// Whisper aude uneori persoana I („ca să ofer”) unde vorbești cu omul din fața camerei („ca să oferi”):
// când fraza e la persoana a II-a (ai, îți, tău, poți…), verbul de după „să” trece și el la a II-a
const P1_P2 = { 'ofer': 'oferi', 'triplesc': 'triplezi', 'dublez': 'dublezi', 'castig': 'câștigi', 'câștig': 'câștigi', 'fac': 'faci', 'construiesc': 'construiești', 'vand': 'vinzi', 'vând': 'vinzi', 'gasesc': 'găsești', 'găsesc': 'găsești' };
const YOU = /^(ai|îți|iti|tău|tau|ta|tăi|tale|poți|poti|vrei|faci|știi|stii|tine|te)$/;
export function fixWords(ws) {
  if (!ws || !ws.length) return ws;
  if (ws.some(x => YOU.test(norm(x.w))) && !ws.some(x => /^(eu|meu|mea|mei|mele|mine)$/.test(norm(x.w))))
    ws.forEach((x, i) => { const v = P1_P2[norm(x.w)]; if (v && i > 0 && /^(să|sa|-ți|să-ți|sa-ti|îți|iti)$/.test(norm(ws[i - 1].w).replace(/^.*-/, '-').replace(/^-ti$/, '-ți')) ) x.w = x.w.replace(/[\p{L}]+/u, v); });
  const fx = w => { const m = w.match(/^([^\p{L}\p{N}-]*)([\p{L}\p{N}-]+)([^\p{L}\p{N}]*)$/u); if (!m) return w; const lo = m[2].toLowerCase(); let r = lo === 'ei' && m[2] === 'EI' ? 'AI' : RO_W[lo]; if (!r) return w; if (m[2][0] !== m[2][0].toLowerCase() && r !== 'AI') r = r[0].toUpperCase() + r.slice(1); return m[1] + r + m[3]; };
  const out = [];
  for (const x of ws) {
    const prev = out[out.length - 1];
    // „-a”, „-ti”, „-ul” rostite lipit: se pun pe cuvântul de dinainte
    if (prev && /^-\p{L}/u.test(x.w) && !/[.!?,]$/.test(prev.w) && !!prev.cut === !!x.cut) { prev.w = prev.w + x.w.replace(/^-ti\b/, '-ți'); prev.e = Math.max(prev.e, x.e); continue; }
    if (/^-ti\b/.test(x.w)) x.w = x.w.replace(/^-ti\b/, '-ți');
    out.push(x);
  }
  for (let i = 0; i < out.length; i++) {
    const a = out[i], b = out[i + 1];
    if (b && !a.cut && !b.cut) { const two = (deacc(norm(a.w)) + ' ' + deacc(norm(b.w))).replace(/[.,!?]/g, ''); if (RO_2[two]) { const tail = (b.w.match(/[.,!?;:]+$/) || [''])[0]; a.w = (a.w[0] !== a.w[0].toLowerCase() ? RO_2[two][0].toUpperCase() + RO_2[two].slice(1) : RO_2[two]) + tail; a.e = b.e; out.splice(i + 1, 1); continue; } }
    const lone = RO_2[deacc(norm(a.w)).replace(/[.,!?]/g, '')]; if (lone) { const tail = (a.w.match(/[.,!?;:]+$/) || [''])[0]; a.w = (a.w[0] !== a.w[0].toLowerCase() ? lone[0].toUpperCase() + lone.slice(1) : lone) + tail; continue; }
    // „pentru că” (cauza), nu „pentru ca” (scopul, care cere „să” imediat după)
    if (b && deacc(norm(a.w)) === 'pentru' && /^ca[.,!?]?$/.test(b.w) && !out.slice(i + 2, i + 5).some(x => /^(sa|să)\b/i.test(deacc(norm(x.w))))) b.w = b.w.replace(/^ca/, 'că');
    a.w = fx(a.w);
  }
  return out;
}
// greșeli de scriere pe care Whisper le face în română (diacritice puse greșit sau lipsă)
const RO = { 'edită': 'edita', 'gărantează': 'garantează', 'gărantez': 'garantez', 'gărantat': 'garantat', 'gărantie': 'garanție', 'continut': 'conținut', 'continutul': 'conținutul', 'continutului': 'conținutului', 'servici': 'servicii' };
function applyRO(text) {
  return text.replace(/[\p{L}-]+/gu, w => { const r = RO[w.toLowerCase()]; if (!r) return w; return w[0] !== w[0].toLowerCase() ? r[0].toUpperCase() + r.slice(1) : r; });
}
export function applyFixes(text, fixes = getFixes()) {
  let out = applyRO(applyEN(text));
  // întâi expresiile din mai multe cuvinte
  for (const k of Object.keys(fixes).filter(k => k.includes(' ')).sort((x, y) => y.length - x.length)) {
    const re = new RegExp('(^|[^\\p{L}\\p{N}])' + k.split(' ').map(escRe).join('[^\\p{L}\\p{N}]+') + '(?=$|[^\\p{L}\\p{N}])', 'giu');
    out = out.replace(re, (m, pre) => pre + fixes[k]);
  }
  return out.split(/(\s+)/).map(tok => {
    const k = norm(tok);
    if (!k || !(k in fixes) || k.includes(' ')) return tok;
    const m = tok.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u);
    let v = fixes[k];
    if (m[2][0] && m[2][0] === m[2][0].toUpperCase() && m[2][0] !== m[2][0].toLowerCase()) v = v[0].toUpperCase() + v.slice(1);
    if (m[2] === m[2].toUpperCase() && m[2].length > 1) v = v.toUpperCase();
    return m[1] + v + m[3];
  }).join('');
}

// Frazele pe care Whisper le inventează în liniște (aceeași listă ca pe laptop): se scot, nu ajung în subtitrări.
const HALU = ['multumim pentru vizionare', 'multumesc pentru vizionare', 'subtitrarea realizata de', 'subtitrare realizata de', 'comunitatea amaraorg', 'amaraorg', 'amara org', 'nu uitati sa va abonati'];
export function dropHalu(ws) {
  const n = ws.map(w => deacc(w.w).toLowerCase().replace(/[^a-z0-9 -]/g, ''));
  const kill = new Set();
  for (let i = 0; i < ws.length; i++) {
    for (const h of HALU) {
      const k = h.split(' ').length;
      if (n.slice(i, i + k).join(' ').replace(/-/g, ' ') === h.replace(/-/g, ' ')) for (let j = i; j < i + k; j++) kill.add(j);
    }
  }
  return ws.filter((_, i) => !kill.has(i));
}

// Harta vocii unei filmări: unde e cel mai liniștit loc lângă o tăietură și unde pornește vocea după ea.
export function voiceMap(audio) {
  const { env, hop } = envelope(mono(audio), audio.sampleRate, 0.01);
  const sorted = Array.from(env).sort((x, y) => x - y);
  const floor = sorted[Math.floor(sorted.length * 0.1)], peak = sorted[Math.floor(sorted.length * 0.97)];
  const thr = floor + 0.14 * (peak - floor);
  const at = t => env[Math.max(0, Math.min(env.length - 1, Math.round(t / hop)))];
  return {
    quietNear(t, w) {
      let best = t, bv = at(t);
      for (let x = t - w; x <= t + w; x += hop) { const v = (at(x - hop) + at(x) + at(x + hop)) / 3; if (v < bv - 1) { bv = v; best = x; } }
      return +best.toFixed(3);
    },
    // o pauză scurtă (≥0,1 s) în mijlocul unui cuvânt întins: acolo se termină prima încercare și începe reluarea
    lastDip(a, b) {
      let end = null, run = 0;
      for (let x = a; x <= b; x += hop) { if (at(x) < thr) { run += hop; if (run >= 0.1) end = x; } else run = 0; }
      return end;
    },
    onset(s, e) {
      const lim = Math.min(s + 0.9, e - 0.3);
      let x = s;
      while (x < lim && at(x) < thr && at(x + hop) < thr) x += hop;
      return x > s + 0.1 ? +(x - 0.08).toFixed(3) : s;
    },
  };
}

// Bucăți de cel mult maxS secunde, tăiate în cel mai liniștit loc dintre 60% și 100% din lungime.
export function splitQuiet(pcm, sr, maxS = 25) {
  const { env, hop } = envelope(pcm, sr, 0.02);
  const per = Math.round(maxS / hop), out = [];
  let a = 0;
  while (env.length - a > per) {
    let best = a + per, bv = Infinity;
    for (let i = a + Math.round(per * 0.6); i < a + per; i++) {
      const v = (env[i - 1] + env[i] + env[i + 1]) / 3;
      if (v < bv) { bv = v; best = i; }
    }
    out.push([Math.round(a * hop * sr), Math.round(best * hop * sr)]);
    a = best;
  }
  out.push([Math.round(a * hop * sr), pcm.length]);
  return out;
}
// Marginile cuvintelor, potrivite pe sunet: finalul se întinde cât încă se aude vocea (consoanele slabe de la final),
// începutul se trage înapoi până unde pornește vocea; niciodată peste cuvântul vecin.
export function refineWords(ws, pcm, sr) {
  if (!ws.length) return ws;
  const { env, hop } = envelope(pcm, sr, 0.01);
  const sorted = Array.from(env).sort((x, y) => x - y);
  const floor = sorted[Math.floor(sorted.length * 0.1)], peak = sorted[Math.floor(sorted.length * 0.97)];
  const thr = floor + 0.2 * (peak - floor);
  const on = t => { const i = Math.round(t / hop); return i >= 0 && i < env.length && env[i] > thr; };
  ws.sort((x, y) => x.s - y.s);
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], nx = ws[i + 1], pv = ws[i - 1];
    if (w.e < w.s) w.e = w.s + 0.2;
    const lim = Math.min(w.e + 0.3, nx ? nx.s - 0.02 : w.e + 0.3);
    while (w.e + 0.01 < lim && on(w.e + 0.01)) w.e += 0.01;
    const lo = Math.max(w.s - 0.15, pv ? pv.e + 0.02 : 0);
    while (w.s - 0.01 > lo && on(w.s - 0.01)) w.s -= 0.01;
    w.s = +w.s.toFixed(3); w.e = +w.e.toFixed(3);
  }
  return ws;
}
