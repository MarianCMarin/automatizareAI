// Listele din Lot, taburile și migrarea datelor din v47. Rulează: node --test editor/tests/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = {}, kv = new Map();
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
const { db } = await import('../js/db.js');
db.get = async k => structuredClone(kv.get(k) ?? null);
db.set = async (k, v) => { kv.set(k, structuredClone(v)); };
db.putStrict = db.delMedia = async () => {};
db.getMedia = async () => new Blob(['x']);
const lot = await import('../js/lot.js');
const L = () => lot.state().lists;
const nume = l => lot.state().items.filter(i => l.ids.includes(i.id)).map(i => i.name);

// exact forma salvată de v47: doar cheia „lot”, fără liste
const V47 = [
  { id: 'aaaaaaaaaaaaaaa1', name: 'nou1.mov', st: 'asteapta', added: 1000 },
  { id: 'aaaaaaaaaaaaaaa2', name: 'nou2.mov', st: 'lucrez', added: 1001 },
  { id: 'aaaaaaaaaaaaaaa3', name: 'vechi-urcat.mov', st: 'urcat', added: 500, title: 't' },
  { id: 'aaaaaaaaaaaaaaa4', name: 'vechi-randat.mov', st: 'randat', added: 600, size: 10 },
  { id: 'aaaaaaaaaaaaaaa5', name: 'stricat.mov', st: 'eroare', added: 700, err: 'x' },
];

test('migrare din v47: nepornitele rămân „În lucru”, restul „Gata”, nimic nu se pierde', async () => {
  kv.set('lot', structuredClone(V47));
  await lot.init();
  assert.equal(lot.state().items.length, 5);
  const lucru = L().find(l => l.id === 'vechi-lucru'), gata = L().find(l => l.id === 'vechi');
  assert.deepEqual(nume(lucru), ['nou1.mov', 'nou2.mov', 'stricat.mov']);
  assert.deepEqual(nume(gata), ['vechi-urcat.mov', 'vechi-randat.mov']);
  assert.equal(lot.isDone(lucru), false);
  assert.equal(lot.isDone(gata), true);
  assert.equal(kv.get('lot').length, 5);
  // a doua deschidere nu dublează nimic
  await lot.init();
  assert.equal(L().length, 2);
  assert.equal(L().flatMap(l => l.ids).length, 5);
});

test('fiecare alegere de videouri e o listă nouă, cu dată și nume modificabil', async () => {
  await lot.addFiles([{ name: 'unu.mov' }, { name: 'doi.mov' }]);
  await lot.addFiles([{ name: 'trei.mov' }]);
  assert.equal(L().length, 4);
  const [a, b] = L().slice(-2);
  assert.deepEqual([nume(a), nume(b)], [['unu.mov', 'doi.mov'], ['trei.mov']]);
  assert.ok(a.at && a.name.startsWith('Lista din '));
  lot.rename(a.id, 'VSL ianuarie');
  assert.equal(kv.get('lotLists').find(l => l.id === a.id).name, 'VSL ianuarie');
});

test('„Parte de VSL” pe listă: numerotează, mută, se oprește; celelalte liste nu se ating', () => {
  const a = L().at(-2), parts = () => lot.state().items.filter(i => a.ids.includes(i.id)).map(i => [i.name, i.part]);
  lot.setVsl(a.id, true);
  assert.deepEqual(parts(), [['unu.mov', 1], ['doi.mov', 2]]);
  lot.move(lot.state().items.find(i => i.name === 'doi.mov').id, -1);
  assert.deepEqual(parts(), [['doi.mov', 1], ['unu.mov', 2]]);
  assert.ok(lot.state().items.filter(i => !a.ids.includes(i.id)).every(i => !i.part));
  lot.setVsl(a.id, false);
  assert.deepEqual(parts(), [['doi.mov', undefined], ['unu.mov', undefined]]);
});

test('pornirea ia doar lista aleasă, care trece în „Gata”', async () => {
  const a = L().at(-2), montate = [];
  lot.setVsl(a.id, true);
  await lot.run(async (src, it) => { montate.push([it.name, it.part]); return { blob: new Blob(['v']), dur: 30, title: 'x', text: '' }; }, a.id);
  assert.deepEqual(montate, [['doi.mov', 1], ['unu.mov', 2]]);
  assert.equal(lot.isDone(a), true);
  assert.equal(lot.isDone(L().at(-1)), false);
  assert.equal(lot.state().items.find(i => i.name === 'nou1.mov').st, 'asteapta');
});
