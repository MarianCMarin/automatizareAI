// node --test radar-cloud/test/worker.test.mjs   (cere: npm i miniflare@4)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { fileURLToPath } from 'node:url';
import { curata, linkFb } from '../worker.js';
const cale = p => fileURLToPath(new URL(p, import.meta.url));
const baza = { modules: true, compatibilityDate: '2026-08-01' };
const mf = new Miniflare({ workers: [
  { ...baza, name: 'radar', scriptPath: cale('../worker.js'), r2Buckets: ['BUCKET'], bindings: { ORIGINS: 'https://mariancmarin.github.io' }, serviceBindings: { REGIZOR: 'regizor' } },
  { ...baza, name: 'regizor', scriptPath: cale('../../regizor-cloud/worker.js'), r2Buckets: { BUCKET: 'vid' }, bindings: { PHONE_KEY: 'telefon-1', AGENT_KEY: 'agentul-1', ORIGINS: '' } },
] });
test.after(() => mf.dispose());
const call = async (k, metoda, p, b) => { const r = await mf.dispatchFetch('https://radar.test/api' + p, { method: metoda, headers: { authorization: 'Bearer ' + k, origin: 'https://mariancmarin.github.io' }, body: b && JSON.stringify(b) }); return { s: r.status, j: await r.json(), h: r.headers }; };
const P = (n, x = {}) => ({ url: `https://www.facebook.com/groups/afaceri/posts/${n}/?__cft__=abc`, tip: 'client', autor: 'Ana', text: 'Caut editor', vrea: 'editor video', comentariu: 'Salut', scor: 5, ...x });

test('cheile sunt cele de la Regizor', async () => {
  assert.equal((await call('gresita-1', 'GET', '/lista')).s, 401);
  const r = await call('telefon-1', 'GET', '/lista');
  assert.equal(r.j.rol, 'phone'); assert.deepEqual(r.j.postari, []); assert.equal(r.h.get('access-control-allow-origin'), 'https://mariancmarin.github.io');
  assert.equal((await call('telefon-1', 'POST', '/postari', { postari: [P(1)] })).s, 403);
});
test('laptop → telefon → laptop, fără dubluri', async () => {
  assert.equal((await call('agentul-1', 'POST', '/postari', { postari: [P(1), P(2), P(1)] })).j.adaugate, 2);
  let l = (await call('telefon-1', 'GET', '/lista')).j.postari;
  assert.equal(l[0].url, 'https://www.facebook.com/groups/afaceri/posts/1/');
  assert.equal((await call('agentul-1', 'POST', '/stare', { tip: 'postare', id: l[0].id, stare: 'trimis' })).s, 403);
  assert.equal((await call('telefon-1', 'POST', '/stare', { tip: 'postare', id: l[0].id, stare: 'trimis', comentariu: 'al meu' })).s, 200);
  assert.equal((await call('agentul-1', 'POST', '/postari', { postari: [P(1)] })).j.adaugate, 0);
  l = (await call('agentul-1', 'GET', '/lista')).j.postari;
  assert.equal(l[0].stare, 'trimis'); assert.equal(l[0].comentariu, 'al meu');
});
test('doar linkuri Facebook', async () => {
  for (const u of ['javascript:alert(1)', 'https://evil.com/groups/x', 'https://facebook.com.evil.com/x', 'http://www.facebook.com/x', 'https://www.facebook.com/']) assert.equal(linkFb(u), null, u);
  assert.equal(linkFb('https://m.facebook.com/groups/12/posts/3?x=1', true), 'https://www.facebook.com/groups/12/');
  assert.equal(linkFb('https://www.facebook.com/permalink.php?story_fbid=9&id=4&x=1'), 'https://www.facebook.com/permalink.php?story_fbid=9&id=4');
  assert.equal((await call('agentul-1', 'POST', '/postari', { postari: [P(9, { url: 'https://evil.com' })] })).j.respinse, 1);
});
test('grupul își păstrează alegerea când agentul îl găsește iar', async () => {
  const g = { url: 'https://www.facebook.com/groups/afaceri', nume: 'Afaceri', public: true };
  await call('agentul-1', 'POST', '/grupuri', { grupuri: [g] });
  const id = (await call('telefon-1', 'GET', '/lista')).j.grupuri[0].id;
  await call('telefon-1', 'POST', '/stare', { tip: 'grup', id, stare: 'ignorat' });
  await call('agentul-1', 'POST', '/grupuri', { grupuri: [{ ...g, detalii: '9 mii' }] });
  const l = (await call('telefon-1', 'GET', '/lista')).j.grupuri;
  assert.equal(l.length, 1); assert.equal(l[0].stare, 'ignorat'); assert.equal(l[0].detalii, '9 mii');
});
test('scrieri simultane: nu se pierde nimic', async () => {
  const r = await Promise.all([11, 12, 13].map(n => call('agentul-1', 'POST', '/postari', { postari: [P(n)] })));
  assert.ok(r.every(x => x.s === 200));
  assert.equal((await call('telefon-1', 'GET', '/lista')).j.postari.length, 5);
});
test('după 14 zile textul pleacă, dar postarea nu revine', () => {
  const d = { postari: [{ id: 'a', adaugat: '2026-01-01' }, { id: 'b', adaugat: new Date().toISOString() }] };
  curata(d); assert.deepEqual(d.vazute, ['a']); assert.equal(d.postari.length, 1);
});
