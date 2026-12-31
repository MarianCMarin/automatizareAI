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
export const output = id => db.getMedia('out:' + id);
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
