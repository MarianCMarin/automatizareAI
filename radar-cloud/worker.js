// Cloudul Radar: Cloudflare Worker + R2. Duce lista de pe laptop pe telefon și răspunsurile înapoi.
// Agentul (laptop) pune postări și grupuri. Telefonul spune ce s-a trimis, ce s-a sărit și în ce grupuri a intrat.
// Nimeni nu publică de aici. Totul stă într-un singur fișier JSON, scris doar dacă nu l-a schimbat altcineva între timp.
const FISIER = 'lista.json';
const DAY = 864e5;
const STARI = { postare: ['nou', 'trimis', 'sarit'], grup: ['propus', 'intrat', 'ignorat'] };
const GOL = () => ({ postari: [], grupuri: [], raport: null });

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, error) => json({ error }, status);
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const iso = v => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

async function hash(s) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}
// Doar linkuri Facebook, fără parametri de urmărire: telefonul le deschide direct.
export function linkFb(v, grup) {
  let u; try { u = new URL(String(v)); } catch { return null; }
  if (u.protocol !== 'https:' || !/^(www\.|m\.|web\.)?facebook\.com$/.test(u.hostname) || u.username || u.port) return null;
  const q = new URLSearchParams();
  for (const k of ['story_fbid', 'id', 'fbid', 'v']) if (u.searchParams.has(k)) q.set(k, u.searchParams.get(k));
  const g = u.pathname.match(/^\/groups\/([\w.\-]+)/);
  if (grup) return g ? `https://www.facebook.com/groups/${g[1]}/` : null;
  const p = u.pathname.replace(/\/+$/, '');
  if (!p) return null;
  return `https://www.facebook.com${p}${p.endsWith('.php') ? '' : '/'}${[...q].length ? '?' + q : ''}`;
}

const roluri = new Map(); // ține minte 10 minute, ca să nu întrebe Regizorul la fiecare apăsare
async function rol(req, env) {
  const a = req.headers.get('authorization') || '';
  if (!/^Bearer \S{8,}$/.test(a)) return null;
  const k = await hash(a), c = roluri.get(k);
  if (c && c.pana > Date.now()) return c.rol;
  const r = await env.REGIZOR.fetch('https://cloud.dirijorai.com/api/videos?stare=niciuna', { headers: { authorization: a } });
  if (r.status === 401) return null;
  if (!r.ok) throw new Error('Regizorul nu răspunde: ' + r.status);
  const v = (await r.json()).rol;
  if (v !== 'phone' && v !== 'agent') return null;
  if (roluri.size > 50) roluri.clear();
  roluri.set(k, { rol: v, pana: Date.now() + 6e5 });
  return v;
}

async function citeste(env) {
  const o = await env.BUCKET.get(FISIER);
  return o ? { d: { ...GOL(), ...await o.json() }, etag: o.etag } : { d: GOL(), etag: null };
}
// Textele oamenilor nu se adună la nesfârșit: postările pleacă după 14 zile, rămâne doar codul lor, ca să nu revină.
export function curata(d, acum = Date.now()) {
  const vechi = d.postari.filter(p => acum - Date.parse(p.adaugat) > 14 * DAY);
  d.vazute = [...(d.vazute || []), ...vechi.map(p => p.id)].slice(-5000);
  d.postari = d.postari.filter(p => !vechi.includes(p));
}
async function schimba(env, f) {
  for (let i = 0; i < 6; i++) {
    const { d, etag } = await citeste(env);
    const r = await f(d);
    if (r instanceof Response) return r;
    curata(d);
    const ok = await env.BUCKET.put(FISIER, JSON.stringify(d), { httpMetadata: { contentType: 'application/json' }, onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: '*' } });
    if (ok) return json(r);
  }
  return fail(409, 'S-a schimbat între timp, încearcă din nou');
}

async function api(req, env, cale) {
  const cine = await rol(req, env);
  if (!cine) return fail(401, 'Cheie greșită sau lipsă');
  if (cale === '/api/lista' && req.method === 'GET') {
    const { d } = await citeste(env);
    return json({ rol: cine, postari: d.postari, grupuri: d.grupuri, raport: d.raport });
  }
  if (req.method !== 'POST') return fail(405, 'Metodă nepermisă');
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object') return fail(400, 'JSON invalid');
  const acum = new Date().toISOString();

  if (cale === '/api/stare') {
    if (cine !== 'phone') return fail(403, 'Doar telefonul schimbă starea');
    if (!(STARI[b.tip] || []).includes(b.stare)) return fail(400, 'Stare necunoscută');
    return schimba(env, d => {
      const x = (b.tip === 'grup' ? d.grupuri : d.postari).find(x => x.id === b.id);
      if (!x) return fail(404, 'Nu mai e în listă');
      x.stare = b.stare; x.schimbat = acum;
      if (b.tip === 'postare' && b.comentariu != null) x.comentariu = str(b.comentariu, 2000);
      return { ok: true };
    });
  }
  if (cine !== 'agent') return fail(403, 'Doar agentul adaugă');

  if (cale === '/api/postari') {
    if (!Array.isArray(b.postari) || b.postari.length > 100) return fail(400, 'Cel mult 100 de postări odată');
    const noi = [];
    for (const p of b.postari) {
      const url = linkFb(p.url), comentariu = str(p.comentariu, 2000);
      if (!url || !comentariu || !['client', 'discutie'].includes(p.tip)) continue;
      noi.push({ id: (await hash(url)).slice(0, 16), url, tip: p.tip, autor: str(p.autor, 80), grup: str(p.grup, 120), text: str(p.text, 600), vrea: str(p.vrea, 200), comentariu, scor: Math.min(5, Math.max(1, Math.round(+p.scor) || 3)), data: iso(p.data), stare: 'nou', adaugat: acum });
    }
    return schimba(env, d => {
      const stiute = new Set([...(d.vazute || []), ...d.postari.map(p => p.id)]);
      let n = 0;
      for (const p of noi) if (!stiute.has(p.id)) { stiute.add(p.id); d.postari.push(p); n++; }
      return { adaugate: n, respinse: b.postari.length - noi.length };
    });
  }
  if (cale === '/api/grupuri') {
    if (!Array.isArray(b.grupuri) || b.grupuri.length > 300) return fail(400, 'Cel mult 300 de grupuri odată');
    const noi = [];
    for (const g of b.grupuri) {
      const url = linkFb(g.url, true), nume = str(g.nume, 120);
      if (url && nume) noi.push({ id: (await hash(url)).slice(0, 16), url, nume, public: !!g.public, detalii: str(g.detalii, 160), motiv: str(g.motiv, 200), scor: Math.min(5, Math.max(1, Math.round(+g.scor) || 3)) });
    }
    return schimba(env, d => {
      let n = 0;
      for (const g of noi) {
        const v = d.grupuri.find(x => x.id === g.id);
        if (v) Object.assign(v, g); else { d.grupuri.push({ ...g, stare: 'propus', adaugat: acum }); n++; }
      }
      return { adaugate: n };
    });
  }
  if (cale === '/api/raport') return schimba(env, d => { d.raport = { la: acum, ok: !!b.ok, mesaj: str(b.mesaj, 300) }; return { ok: true }; });
  return fail(404, 'Nu există');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), origin = req.headers.get('origin');
    const ok = origin && (env.ORIGINS || '').split(',').map(s => s.trim()).includes(origin);
    let r;
    try {
      if (req.method === 'OPTIONS') r = new Response(null, { status: 204 });
      else if (url.pathname.startsWith('/api/')) r = await api(req, env, url.pathname);
      else if (url.pathname === '/') r = new Response('Cloudul Radar merge.');
      else r = fail(404, 'Nu există');
    } catch (e) { console.error(e); r = fail(500, 'Eroare în cloud'); }
    if (ok) {
      r = new Response(r.body, r);
      r.headers.set('access-control-allow-origin', origin); r.headers.set('vary', 'origin');
      r.headers.set('access-control-allow-methods', 'GET,POST,OPTIONS');
      r.headers.set('access-control-allow-headers', 'authorization,content-type'); r.headers.set('access-control-max-age', '86400');
    }
    return r;
  },
};
