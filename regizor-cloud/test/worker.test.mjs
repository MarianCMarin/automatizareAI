// node --test regizor-cloud/test   (cere: npm i miniflare@4)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { cleanup } from '../worker.js';
import { fileURLToPath } from 'node:url';
const mf = new Miniflare({ modules: true, scriptPath: fileURLToPath(new URL('../worker.js', import.meta.url)), compatibilityDate: '2026-08-01', r2Buckets: ['BUCKET'], bindings: { PHONE_KEY: 'tel', AGENT_KEY: 'ag', ORIGINS: 'https://mariancmarin.github.io' } });
test.after(() => mf.dispose());
const H = 'https://cloud.test';
const call = async (k, method, path, body, raw) => { const r = await mf.dispatchFetch(H + '/api/videos' + path, { method, headers: { authorization: 'Bearer ' + k, origin: 'https://mariancmarin.github.io' }, body: raw || (body && JSON.stringify(body)) }); return { s: r.status, j: await r.json(), h: r.headers }; };
const st = (k, id, stare, x = {}) => call(k, 'POST', `/${id}/stare`, { stare, ...x });
async function up(k, id, buf) {
  const { j: { part } } = await call(k, 'POST', `/${id}/upload`); const parts = [];
  for (let n = 1, o = 0; o < buf.length; n++, o += part) parts.push((await call(k, 'PUT', `/${id}/upload/${n}`, null, buf.subarray(o, o + part))).j);
  return call(k, 'POST', `/${id}/upload/gata`, { parts, size: buf.length });
}
const mk = async (id, n = 1000) => { await call('tel', 'POST', '', { id, name: 'x', type: 'video/mp4;codecs=avc1', dur: 5 }); return up('tel', id, Buffer.alloc(n, 7)); };

test('fără cheie nu se vede nimic', async () => { assert.equal((await call('greșit'.normalize('NFD').replace(/[^a-z]/g, ''), 'GET', '')).s, 401); });
test('drumul întreg, cu fișier din mai multe bucăți', async () => {
  const id = 'aaaaaaaaaaaaaaaa', size = 23 * 1024 * 1024;
  const r = await mk(id, size);
  assert.equal(r.j.stare, 'de_verificat'); assert.equal(r.j.token, undefined); assert.equal(r.h.get('access-control-allow-origin'), 'https://mariancmarin.github.io');
  const v = await mf.dispatchFetch(r.j.url, { headers: { range: 'bytes=10-19' } });
  assert.equal(v.status, 206); assert.equal(v.headers.get('content-range'), `bytes 10-19/${size}`); assert.equal((await v.arrayBuffer()).byteLength, 10);
  const suf = await mf.dispatchFetch(r.j.url, { headers: { range: 'bytes=-5' } });
  assert.equal(suf.status, 206); assert.equal((await suf.arrayBuffer()).byteLength, 5);
  assert.equal((await (await mf.dispatchFetch(r.j.url)).arrayBuffer()).byteLength, size);
  assert.equal((await st('ag', id, 'aprobat')).s, 409, 'agentul nu poate aproba');
  assert.equal((await st('ag', id, 'preluat')).s, 409, 'agentul nu ia ce nu e aprobat');
  assert.equal((await st('tel', id, 'aprobat')).s, 200);
  assert.equal((await st('ag', id, 'preluat')).s, 200);
  assert.equal((await st('ag', id, 'preluat')).s, 409, 'nu se preia de două ori');
  assert.equal((await st('tel', id, 'respins')).s, 409);
  assert.equal((await call('tel', 'DELETE', '/' + id)).s, 409);
  assert.ok((await up('ag', id, Buffer.alloc(2000, 1))).j.final_url);
  assert.equal((await st('ag', id, 'programat', { programari: [{ platforma: 'Facebook', ora: '2027-01-02 09:00', text: 'a' }] })).j.programari.length, 1);
  assert.equal((await st('ag', id, 'publicat')).j.stare, 'publicat');
});
test('preluare simultană: câștigă unul singur', async () => {
  const id = 'bbbbbbbbbbbbbbbb'; await mk(id); await st('tel', id, 'aprobat');
  const rs = await Promise.all([1, 2, 3, 4].map(() => st('ag', id, 'preluat')));
  assert.equal(rs.filter(r => r.s === 200).length, 1);
});
test('aceeași urcare trimisă din nou nu dublează; agentul nu adaugă', async () => {
  const id = 'cccccccccccccccc'; await mk(id);
  assert.equal((await call('tel', 'POST', '', { id, type: 'video/mp4' })).j.stare, 'de_verificat');
  assert.equal((await call('ag', 'POST', '', { id: 'dddddddddddddddd', type: 'video/mp4' })).s, 403);
  assert.equal((await call('ag', 'DELETE', '/' + id)).s, 403);
});
test('arhiva: publicatele rămân, dispare doar dublura; respinsele se șterg', async () => {
  const B = await mf.getR2Bucket('BUCKET'), p = 'eeeeeeeeeeeeeeee', r = 'ffffffffffffffff';
  await mk(p); await st('tel', p, 'aprobat'); await st('ag', p, 'preluat'); await up('ag', p, Buffer.alloc(3000, 9)); await st('ag', p, 'programat'); await st('ag', p, 'publicat');
  await mk(r); await st('tel', r, 'respins');
  await cleanup({ BUCKET: B }, Date.now() + 400 * 864e5);
  const v = (await call('tel', 'GET', '/' + p)).j;
  assert.equal(v.files.src, undefined); assert.equal((await (await mf.dispatchFetch(v.url)).arrayBuffer()).byteLength, 3000);
  assert.equal((await call('tel', 'GET', '/' + r)).s, 404);
  await cleanup({ BUCKET: B }, Date.now() + 4000 * 864e5);
  assert.equal((await call('tel', 'GET', '/' + p)).j.stare, 'publicat', 'fără copie în Drive nu se șterge niciodată');
  const link = 'https://drive.google.com/file/d/abc/view';
  assert.equal((await st('ag', p, 'arhivat', { arhiva: link, marime: 2999 })).s, 400);
  assert.equal((await st('ag', p, 'arhivat', { arhiva: 'https://altceva.ro/x', marime: 3000 })).s, 400);
  assert.equal((await st('ag', p, 'arhivat', { arhiva: link, marime: 3000 })).s, 200);
  await cleanup({ BUCKET: B }, Date.now() + 6e5); assert.equal((await mf.dispatchFetch(v.url)).status, 200);
  await cleanup({ BUCKET: B }, Date.now() + 864e5); assert.equal((await mf.dispatchFetch(v.url)).status, 404);
  const a = (await call('tel', 'GET', '/' + p)).j; assert.equal(a.arhiva, link); assert.equal(a.url, undefined);
});
test('linkul fără token corect nu merge', async () => {
  assert.equal((await mf.dispatchFetch(`${H}/m/cccccccccccccccc/${'0'.repeat(32)}/src.mp4`)).status, 404);
  assert.equal((await mf.dispatchFetch(`${H}/m/../meta/cccccccccccccccc.json`)).status, 404);
});
