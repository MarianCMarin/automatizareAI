// Lotul: mai multe videouri montate și randate unul după altul, urcate singure în cloudul Regizor, apoi verificate de aici.
import { db } from './db.js';

const KEY = 'lot';
const DEF_URL = 'https://cloud.dirijorai.com';
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch (e) { return ''; } };
export const cloudKey = () => ls('cloudKey');
export const cloudUrl = () => (ls('cloudUrl') || DEF_URL).replace(/\/+$/, '');
export const setCloud = (k, v) => ls(k, String(v).trim());

let items = [], cloud = [], cloudErr = '', running = false, stopAsked = false, upChain = Promise.resolve();
const listeners = new Set();
export const onChange = f => listeners.add(f);
const ping = () => listeners.forEach(f => f());
const persist = () => { db.set(KEY, items.map(({ prog, ...x }) => x)); ping(); };
export const state = () => ({ items, cloud, cloudErr, running });
const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => x.toString(16).padStart(2, '0')).join('');

export async function init() {
  items = (await db.get(KEY)) || [];
  // ce era la jumătate când s-a închis aplicația se reia de la capăt
  items.forEach(it => { if (it.st === 'lucrez') it.st = 'asteapta'; if (it.st === 'urca') it.st = 'randat'; });
  ping();
  if (cloudKey()) { items.filter(i => i.st === 'randat').forEach(queueUpload); refresh(); }
}

export async function addFiles(files) {
  let n = 0;
  for (const f of files) {
    const id = newId();
    await db.putStrict('src:' + id, f);
    items.push({ id, name: f.name, st: 'asteapta', added: Date.now() });
    n++; persist();
  }
  return n;
}

// un video exportat din editor intră pe același drum: cloud → verificare
export async function addRendered(blob, info) {
  const it = { id: newId(), name: info.title || 'Video din editor', st: 'randat', added: Date.now(), ...info, type: blob.type, size: blob.size };
  await db.putStrict('out:' + it.id, blob);
  items.push(it); persist(); queueUpload(it);
}

export async function remove(id) {
  items = items.filter(i => i.id !== id);
  await Promise.all([db.delMedia('src:' + id), db.delMedia('out:' + id)]);
  persist();
}
export const source = id => db.getMedia('src:' + id);
// la urcarea directă se trimite chiar filmarea, neschimbată
export const output = id => items.find(i => i.id === id)?.direct ? source(id) : db.getMedia('out:' + id);
export function retry(id) { const it = items.find(i => i.id === id); if (!it) return; it.err = ''; if (it.size) { it.st = 'randat'; persist(); queueUpload(it); } else { it.st = 'asteapta'; persist(); } }
export const stopRun = () => { stopAsked = true; };

// render(blob, item) → { blob, dur, title, text }
export async function run(render) {
  if (running) return;
  running = true; stopAsked = false; ping();
  let ok = 0, bad = 0;
  try {
    let it;
    while (!stopAsked && (it = items.find(i => i.st === 'asteapta'))) {
      it.st = 'lucrez'; it.err = ''; persist();
      const left = items.filter(i => ['asteapta', 'lucrez'].includes(i.st)).length;
      try {
        const src = await source(it.id);
        if (!src) throw new Error('Fișierul nu mai e pe telefon');
        const r = await render(src, it, { done: ok + bad, total: ok + bad + left });
        if (!r) { it.st = 'asteapta'; break; } // oprit de om
        await db.putStrict('out:' + it.id, r.blob);
        Object.assign(it, { st: 'randat', dur: r.dur, title: r.title, text: r.text, warn: r.warn || '', type: r.blob.type, size: r.blob.size });
        ok++; persist(); queueUpload(it);
      } catch (e) { console.error(e); it.st = 'eroare'; it.err = String(e && e.message || e).slice(0, 160); bad++; persist(); }
    }
  } finally { running = false; persist(); }
  return { ok, bad, stopped: stopAsked };
}

// ---------- urcare directă: videouri deja editate, fără montaj și fără randare ----------
const MAX_SIZE = 200 * 10 * 1024 * 1024; // cloudul primește cel mult 200 de bucăți a 10 MB
let checking = false;
function probe(blob) {
  return new Promise((ok, fail) => {
    const v = document.createElement('video'), url = URL.createObjectURL(blob);
    const end = r => { clearTimeout(t); v.onloadedmetadata = v.ondurationchange = v.onerror = null; v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); r ? ok(r) : fail(new Error('Nu pot citi videoul. Exportă-l din nou ca MP4.')); };
    const t = setTimeout(end, 15000, null);
    const done = () => { if (isFinite(v.duration)) end({ w: v.videoWidth, h: v.videoHeight, dur: v.duration }); };
    v.onerror = () => end();
    // unele fișiere WebM nu au durata scrisă: o aflăm sărind la capăt
    v.onloadedmetadata = () => { if (isFinite(v.duration)) return done(); v.ondurationchange = done; v.currentTime = 1e7; };
    v.preload = 'metadata'; v.muted = true; v.src = url;
  });
}
async function check(name, blob) {
  const type = blob.type.split(';')[0] || (/\.mp4$/i.test(name) ? 'video/mp4' : /\.webm$/i.test(name) ? 'video/webm' : '');
  if (!['video/mp4', 'video/webm'].includes(type)) throw new Error('Format neacceptat: cloudul primește doar MP4 sau WebM');
  if (!blob.size) throw new Error('Fișierul e gol');
  if (blob.size > MAX_SIZE) throw new Error('Fișier prea mare: maximum 2000 MB');
  const { w, h, dur } = await probe(blob);
  if (!w || !h || Math.abs(w / h - 9 / 16) > 0.01) throw new Error(`Nu e vertical 9:16 (are ${w}×${h})`);
  const d = Math.round(dur * 10) / 10;
  if (d < 3 || d > 90) throw new Error(`Are ${d} s: trebuie între 3 și 90 de secunde`);
  return { type, size: blob.size, dur: d };
}
export async function uploadDirect() {
  if (checking || running) return;
  if (!cloudKey()) throw new Error('Pune întâi cheia telefonului, jos, la „Cloudul Regizor”');
  checking = true;
  try {
    for (const it of items.filter(i => i.st === 'asteapta')) {
      // între timp putea fi scos din lot sau luat la montaj
      const free = () => items.includes(it) && it.st === 'asteapta';
      if (!free()) continue;
      try {
        const src = await source(it.id);
        if (!src) throw new Error('Fișierul nu mai e pe telefon');
        const info = await check(it.name, src);
        if (!free()) continue;
        Object.assign(it, info, { st: 'randat', direct: true, err: '' });
        persist(); queueUpload(it);
      } catch (e) { if (free()) { it.err = String(e && e.message || e).slice(0, 160); persist(); } }
    }
  } finally { checking = false; }
}

// ---------- cloud ----------
async function api(path, opt = {}) {
  const r = await fetch(cloudUrl() + '/api/videos' + path, { ...opt, headers: { authorization: 'Bearer ' + cloudKey(), ...(opt.json ? { 'content-type': 'application/json' } : {}) }, body: opt.json ? JSON.stringify(opt.json) : opt.body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Cloudul a răspuns ' + r.status); e.status = r.status; throw e; }
  return j;
}
async function tries(fn, n = 4) {
  for (let k = 0; ; k++) {
    try { return await fn(); } catch (e) { if (k >= n - 1 || (e.status && e.status < 500)) throw e; await new Promise(r => setTimeout(r, 1500 * 2 ** k)); }
  }
}
function queueUpload(it) {
  if (!cloudKey()) return;
  upChain = upChain.then(() => upload(it)).catch(e => { it.st = 'randat'; it.err = 'Nu s-a urcat: ' + String(e.message || e).slice(0, 120); persist(); });
}
async function upload(it) {
  if (it.st !== 'randat' || !items.includes(it)) return;
  const blob = await output(it.id);
  if (!blob) throw new Error('fișierul randat nu mai e pe telefon');
  it.st = 'urca'; it.err = ''; it.prog = 0; persist();
  const v = await tries(() => api('', { method: 'POST', json: { id: it.id, name: it.name, title: it.title, text: it.text, dur: it.dur, type: blob.type || it.type } }));
  if (v.stare === 'urca') {
    const { part } = await tries(() => api(`/${it.id}/upload`, { method: 'POST' }));
    const parts = [];
    for (let n = 1, o = 0; o < blob.size; n++, o += part) {
      parts.push(await tries(() => api(`/${it.id}/upload/${n}`, { method: 'PUT', body: blob.slice(o, o + part) })));
      it.prog = Math.min(1, (o + part) / blob.size); ping();
    }
    await api(`/${it.id}/upload/gata`, { method: 'POST', json: { parts, size: blob.size } });
  }
  // e în cloud: pe telefon rămâne doar filmarea, pentru corecturi
  it.st = 'urcat'; await db.delMedia('out:' + it.id); persist();
  await refresh();
}
export function uploadAll() { items.filter(i => i.st === 'randat').forEach(queueUpload); }

export async function refresh() {
  if (!cloudKey()) { cloud = []; cloudErr = ''; return ping(); }
  try { cloud = (await api('')).videos; cloudErr = ''; } catch (e) { cloudErr = e.status ? e.message : 'Nu ajung la cloud. Verifică internetul și adresa.'; }
  // filmarea se șterge de pe telefon abia când agentul a programat videoul
  for (const it of [...items]) { const c = cloud.find(v => v.id === it.id); if (c && ['programat', 'publicat', 'arhivat'].includes(c.stare)) await remove(it.id); }
  ping();
}
export async function decide(id, stare) { await api(`/${id}/stare`, { method: 'POST', json: { stare } }); await refresh(); }
export async function removeCloud(id) { await api('/' + id, { method: 'DELETE' }); if (items.some(i => i.id === id)) await remove(id); await refresh(); }
