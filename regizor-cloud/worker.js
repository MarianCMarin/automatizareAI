// Cloudul Regizor: Cloudflare Worker + R2.
// Telefonul (PHONE_KEY) urcă și APROBĂ. Agentul (AGENT_KEY) vede, ia doar ce e aprobat și raportează programarea.
// Agentul nu poate aproba: regula stă aici, nu în buna lui purtare.
//
// Stări: urca → de_verificat → aprobat → preluat → programat → publicat → arhivat (în Drive)   (+ respins, eroare)
const PART = 10 * 1024 * 1024;
const MOVES = {
  phone: { de_verificat: ['aprobat', 'respins'], aprobat: ['de_verificat', 'respins'], respins: ['de_verificat', 'aprobat'] },
  agent: { aprobat: ['preluat'], preluat: ['programat', 'aprobat', 'eroare'], programat: ['programat', 'publicat', 'eroare'], eroare: ['preluat'], publicat: ['publicat', 'arhivat'] },
};
const EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm' };
const DAY = 864e5;

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, error) => json({ error }, status);
const str = (v, n) => String(v ?? '').slice(0, n);
const metaKey = id => `meta/${id}.json`;
const fileKey = (m, file) => `video/${m.id}/${m.token}/${file}.${file === 'final' ? 'mp4' : m.ext}`;

async function same(a, b) {
  if (!a || !b) return false;
  const h = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
async function role(req, env) {
  const k = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (await same(k, env.PHONE_KEY)) return 'phone';
  if (await same(k, env.AGENT_KEY)) return 'agent';
  return null;
}
async function load(env, id) {
  const o = await env.BUCKET.get(metaKey(id));
  return o ? { m: await o.json(), etag: o.etag } : null;
}
// Scrie doar dacă nimeni n-a schimbat între timp: două rulări ale agentului nu pot lua același video.
async function store(env, m, etag) {
  m.updated = new Date().toISOString();
  const opt = { httpMetadata: { contentType: 'application/json' } };
  if (etag) opt.onlyIf = { etagMatches: etag };
  return !!(await env.BUCKET.put(metaKey(m.id), JSON.stringify(m), opt));
}
function view(m, origin) {
  const { token, uploads, ...v } = m;
  if (m.files?.src) v.url = `${origin}/m/${fileKey(m, 'src').slice(6)}`;
  if (m.files?.final) v.final_url = `${origin}/m/${fileKey(m, 'final').slice(6)}`;
  if (!v.url && v.final_url) v.url = v.final_url; // după arhivare rămâne doar varianta finală
  return v;
}
async function listKeys(env, prefix) {
  const out = []; let cursor;
  do { const r = await env.BUCKET.list({ prefix, cursor }); out.push(...r.objects); cursor = r.truncated ? r.cursor : null; } while (cursor);
  return out;
}
async function removeFiles(env, m) {
  const ks = (await listKeys(env, `video/${m.id}/`)).map(o => o.key);
  if (ks.length) await env.BUCKET.delete(ks);
}

async function media(req, env, path) {
  const key = 'video/' + path;
  if (!/^video\/[a-z0-9]{8,32}\/[a-f0-9]{32}\/(src|final)\.(mp4|webm)$/.test(key)) return new Response('Nu există', { status: 404 });
  const o = req.method === 'HEAD' ? await env.BUCKET.head(key) : await env.BUCKET.get(key, { range: req.headers });
  if (!o) return new Response('Nu există', { status: 404 });
  const h = new Headers({ 'accept-ranges': 'bytes', etag: o.httpEtag, 'cache-control': 'private, max-age=3600', 'content-type': o.httpMetadata?.contentType || 'video/mp4', 'x-robots-tag': 'noindex' });
  if (req.method === 'HEAD') { h.set('content-length', o.size); return new Response(null, { headers: h }); }
  if (req.headers.has('range') && o.range) {
    const off = o.range.suffix != null ? Math.max(0, o.size - o.range.suffix) : (o.range.offset || 0);
    const len = o.range.suffix != null ? o.size - off : (o.range.length ?? o.size - off);
    h.set('content-range', `bytes ${off}-${off + len - 1}/${o.size}`); h.set('content-length', len);
    return new Response(o.body, { status: 206, headers: h });
  }
  h.set('content-length', o.size);
  return new Response(o.body, { headers: h });
}

async function api(req, env, url) {
  const who = await role(req, env);
  if (!who) return fail(401, 'Cheie greșită sau lipsă');
  const p = url.pathname.split('/').filter(Boolean); // api videos id action n
  if (p[1] !== 'videos') return fail(404, 'Nu există');
  const id = p[2], act = p[3];

  if (!id) {
    if (req.method === 'GET') {
      const want = url.searchParams.get('stare');
      const all = await Promise.all((await listKeys(env, 'meta/')).map(o => env.BUCKET.get(o.key).then(x => x && x.json())));
      const vs = all.filter(m => m && (want ? m.stare === want : m.stare !== 'urca')).sort((a, b) => a.created < b.created ? 1 : -1);
      return json({ rol: who, videos: vs.map(m => view(m, url.origin)) });
    }
    if (req.method === 'POST') {
      if (who !== 'phone') return fail(403, 'Doar telefonul adaugă videouri');
      const b = await req.json().catch(() => ({}));
      if (!/^[a-z0-9]{8,32}$/.test(b.id || '')) return fail(400, 'id invalid');
      const type = String(b.type || '').split(';')[0];
      if (!EXT[type]) return fail(400, 'Doar MP4 sau WebM');
      const old = await load(env, b.id);
      if (old) return json(view(old.m, url.origin)); // aceeași urcare, reluată
      const token = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
      const m = { id: b.id, token, stare: 'urca', name: str(b.name, 120), title: str(b.title, 200), text: str(b.text, 8000), dur: +b.dur || 0, type, ext: EXT[type], files: {}, uploads: {}, istoric: [], created: new Date().toISOString() };
      await store(env, m);
      return json(view(m, url.origin), 201);
    }
    return fail(405, 'Metodă nepermisă');
  }

  if (!/^[a-z0-9]{8,32}$/.test(id)) return fail(400, 'id invalid');
  const cur = await load(env, id);
  if (!cur) return fail(404, 'Videoul nu există');
  const m = cur.m;
  if (!act && req.method === 'GET') return json(view(m, url.origin));
  if (!act && req.method === 'DELETE') {
    if (who !== 'phone') return fail(403, 'Doar telefonul șterge');
    if (['preluat', 'programat'].includes(m.stare)) return fail(409, 'E deja la agent; oprește întâi programarea');
    await removeFiles(env, m); await env.BUCKET.delete(metaKey(id));
    return json({ ok: true });
  }

  if (act === 'upload') {
    // telefonul urcă originalul randat (src); agentul urcă varianta pregătită pentru rețele (final)
    const file = who === 'phone' ? 'src' : 'final';
    if (who === 'phone' && m.stare !== 'urca') return fail(409, 'Videoul e deja urcat');
    if (who === 'agent' && m.stare !== 'preluat') return fail(409, 'Videoul nu e preluat');
    const key = fileKey(m, file);
    if (req.method === 'POST' && !p[4]) {
      const prev = m.uploads[file];
      if (prev) { try { await env.BUCKET.resumeMultipartUpload(key, prev).abort(); } catch (e) {} }
      const up = await env.BUCKET.createMultipartUpload(key, { httpMetadata: { contentType: file === 'final' ? 'video/mp4' : m.type } });
      m.uploads[file] = up.uploadId;
      if (!await store(env, m, cur.etag)) return fail(409, 'S-a schimbat între timp');
      return json({ part: PART });
    }
    const up = m.uploads[file] && env.BUCKET.resumeMultipartUpload(key, m.uploads[file]);
    if (!up) return fail(409, 'Urcarea nu e pornită');
    if (req.method === 'PUT') {
      const n = +p[4];
      if (!Number.isInteger(n) || n < 1 || n > 200) return fail(400, 'Bucată invalidă');
      const buf = await req.arrayBuffer();
      if (!buf.byteLength || buf.byteLength > PART) return fail(413, 'Bucată prea mare');
      return json({ partNumber: n, etag: (await up.uploadPart(n, buf)).etag });
    }
    if (req.method === 'POST' && p[4] === 'gata') {
      const b = await req.json().catch(() => ({}));
      if (!Array.isArray(b.parts) || !b.parts.length) return fail(400, 'Lipsesc bucățile');
      const o = await up.complete(b.parts);
      if (+b.size && o.size !== +b.size) return fail(422, 'Fișierul a ajuns incomplet');
      m.files[file] = o.size; delete m.uploads[file];
      if (file === 'src') { m.stare = 'de_verificat'; m.istoric.push([new Date().toISOString(), who, m.stare]); }
      if (!await store(env, m, cur.etag)) return fail(409, 'S-a schimbat între timp');
      return json(view(m, url.origin));
    }
    return fail(405, 'Metodă nepermisă');
  }

  if (act === 'stare' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    if (!(MOVES[who][m.stare] || []).includes(b.stare)) return fail(409, `Nu se poate din „${m.stare}” în „${str(b.stare, 20)}” (${who})`);
    // reluarea după eroare e permisă doar pentru ce a fost aprobat de om
    if (b.stare === 'preluat' && !m.aprobat_la) return fail(409, 'Videoul nu are aprobarea lui Marian');
    if (b.stare === 'arhivat') {
      if (!/^https:\/\/drive\.google\.com\/[\w\-/.?=&]+$/.test(b.arhiva || '') || +b.marime !== m.files.final) return fail(400, 'Copia din Drive nu e confirmată');
      m.arhiva = b.arhiva;
    }
    m.stare = b.stare;
    if (b.stare === 'aprobat' && who === 'phone') m.aprobat_la = new Date().toISOString();
    if (who === 'phone' && b.stare !== 'aprobat') delete m.aprobat_la;
    if (b.nota != null) m.nota = str(b.nota, 500); else if (b.stare !== 'eroare') delete m.nota;
    if (who === 'agent' && Array.isArray(b.programari)) m.programari = b.programari.slice(0, 10).map(x => ({ platforma: str(x.platforma, 30), ora: str(x.ora, 30), text: str(x.text, 5000), stare: str(x.stare, 20), id_extern: str(x.id_extern, 200) }));
    m.istoric.push([new Date().toISOString(), who, m.stare]); m.istoric = m.istoric.slice(-40);
    if (!await store(env, m, cur.etag)) return fail(409, 'S-a schimbat între timp');
    return json(view(m, url.origin));
  }
  return fail(404, 'Nu există');
}

// Curățenie zilnică. Un video stă în cloud până e postat și pleacă la prima curățenie după ce agentul a confirmat copia din Drive.
// Cât timp nu e în Drive, NU se șterge singur: după 7 zile dispare doar dublura
// (randarea brută), iar varianta finală rămâne în arhivă. Se șterg singure doar cele respinse și urcările rămase la jumătate.
export async function cleanup(env, now = Date.now()) {
  let n = 0;
  for (const o of await listKeys(env, 'meta/')) {
    const m = await env.BUCKET.get(o.key).then(x => x && x.json());
    if (!m) continue;
    const age = now - Date.parse(m.updated);
    if (m.stare === 'arhivat') {
      if (age > DAY / 24 && (m.files.src || m.files.final)) { await removeFiles(env, m); m.files = {}; await store(env, m, o.etag); n++; }
    } else if (m.stare === 'publicat' && age > 7 * DAY && m.files.src && m.files.final) {
      await env.BUCKET.delete(fileKey(m, 'src')); delete m.files.src;
      await store(env, m, o.etag); n++;
    } else if ((m.stare === 'respins' && age > 7 * DAY) || (m.stare === 'urca' && age > 2 * DAY)) {
      await removeFiles(env, m); await env.BUCKET.delete(o.key); n++;
    }
  }
  return n;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('origin');
    const ok = origin && (env.ORIGINS || '').split(',').map(s => s.trim()).includes(origin);
    let r;
    try {
      if (req.method === 'OPTIONS') r = new Response(null, { status: 204 });
      else if (url.pathname.startsWith('/m/') && ['GET', 'HEAD'].includes(req.method)) r = await media(req, env, url.pathname.slice(3));
      else if (url.pathname.startsWith('/api/')) r = await api(req, env, url);
      else if (url.pathname === '/') r = new Response('Cloudul Regizor merge.');
      else r = fail(404, 'Nu există');
    } catch (e) { console.error(e); r = fail(500, 'Eroare în cloud'); }
    if (ok) {
      r = new Response(r.body, r);
      r.headers.set('access-control-allow-origin', origin); r.headers.set('vary', 'origin');
      r.headers.set('access-control-allow-methods', 'GET,HEAD,POST,PUT,DELETE,OPTIONS');
      r.headers.set('access-control-allow-headers', 'authorization,content-type'); r.headers.set('access-control-max-age', '86400');
    }
    return r;
  },
  async scheduled(ev, env) { console.log('șterse', await cleanup(env)); },
};
