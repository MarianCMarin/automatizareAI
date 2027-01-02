// node --test editor/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextStil, pushStil, numberVsl, vslTitle, planStil, cifra, inainteAcum, scurt } from '../js/stiluri.js';

const vorbe = text => { let t = 0; return text.split(' ').map(w => ({ w, t: (t += 0.4) - 0.4 })); };
const fraze = words => { const out = []; let cur = []; words.forEach(w => { cur.push(w); if (/[.!?]$/.test(w.w)) { out.push({ text: cur.map(x => x.w).join(' '), s: cur[0].t, e: w.t + 0.4 }); cur = []; } }); return out; };
const plan = (text, opts) => { const w = vorbe(text); return planStil(w, fraze(w), w.length * 0.4, opts); };

test('rotirea: fiecare stil diferit de ultimele 4', () => {
  let folosite = []; const ales = [];
  for (let i = 0; i < 12; i++) { const s = nextStil(folosite); assert.ok(!folosite.includes(s)); ales.push(s); folosite = pushStil(folosite, s); }
  assert.equal(ales.slice(0, 5).join(''), 'ABCDE');
  assert.equal(ales.slice(5, 10).join(''), 'ABCDE');
  assert.equal(nextStil(['B', 'C', 'D', 'E']), 'A');
});

test('VSL: numerotarea urmează ordinea din lot, fără să schimbe părțile deja randate', () => {
  const items = [{ id: 'a', st: 'asteapta' }, { id: 'b', st: 'asteapta' }];
  numberVsl(items); assert.deepEqual(items.map(i => i.part), [1, 2]);
  items.reverse(); numberVsl(items); assert.deepEqual(items.map(i => [i.id, i.part]), [['b', 1], ['a', 2]]);
  const amestec = [{ st: 'urcat', part: 2 }, { st: 'asteapta' }, { st: 'eroare' }];
  numberVsl(amestec); assert.deepEqual(amestec.map(i => i.part), [2, 1, 3]);
});

test('VSL: titlul din cloud', () => {
  assert.equal(vslTitle(1, 'intro.mov'), 'VSL_01_intro');
  assert.equal(vslTitle(12, 'VSL_03_partea doi.mp4'), 'VSL_12_partea_doi');
});

const T = 'Câți bani ai refuzat din lipsă de timp? Un client îți propune o colaborare nouă. Înseamnă 3000 de lei pe lună. Dar eu aș face altceva. Faci loc următorului proiect și îți crești afacerea fără să stai peste program. Tu devii dirijorul afacerii tale.';

test('reel: deschidere, cifră, tranziție, final; fără suprapuneri și fără îndemn inventat', () => {
  const ev = plan(T, {});
  for (const k of ['hook', 'num', 'turn', 'end']) assert.ok(ev.some(e => e.kind === k), k);
  assert.equal(ev.find(e => e.kind === 'end').cta, '');
  ev.forEach((e, i) => i && assert.ok(e.start >= ev[i - 1].end - 0.05));
  assert.ok(!ev.some(e => e.kind === 'ba'), 'fără înainte / acum dacă nu se spune');
  for (const e of ev) if (e.text) assert.ok(T.replace(/[.,?]/g, '').includes(e.text.replace(/[.,?]/g, '')), e.text);
});

test('Parte de VSL: fără titlu și fără final', () => {
  const ev = plan(T, { vsl: true });
  assert.ok(!ev.some(e => e.kind === 'hook' || e.kind === 'end'));
  assert.ok(ev.some(e => e.kind === 'num'));
});

test('cifre și comparații doar din ce se spune', () => {
  assert.equal(cifra('Nu am nicio cifră aici'), null);
  assert.equal(cifra('cu 10 ani înaintea concurenței').bars, 10);
  assert.equal(cifra('Înseamnă 3000 de lei pe lună').bars, 0);
  assert.equal(inainteAcum([{ text: 'Firma e înaintea concurenței.' }, { text: 'Astăzi poți.' }]), null);
  assert.ok(inainteAcum([{ text: 'Până acum aveai nevoie de oameni.' }, { text: 'Acum ai agenți.' }]));
  assert.equal(scurt('Și aici cred că este una dintre cele mai mari oportunități', 5), 'Și aici cred…');
});

