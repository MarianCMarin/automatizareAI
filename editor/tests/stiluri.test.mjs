// node --test editor/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextStil, pushStil, numberVsl, vslTitle, planStil, cifra, inainteAcum, plinMax, drawStil, MAX_PLIN, STILURI } from '../js/stiluri.js';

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
const LUNG = Array(6).fill(T).join(' ') + ' Gândește-te la o firmă care a început să construiască o comunitate online cu 10 ani înaintea concurenței și nu poate fi prinsă din urmă oricât de mult ai încerca tu astăzi.';
const toate = [...Object.keys(STILURI).map(id => ({ id })), { id: 'E', vsl: true, part: 1 }, { id: 'E', vsl: true, part: 2 }];

test('reel: deschidere, cifră, tranziție, final, fără goluri și fără îndemn inventat', () => {
  const w = vorbe(T), Tt = w.length * 0.4, ev = planStil(w, fraze(w), Tt, { id: 'B' });
  for (const k of ['hook', 'num', 'turn', 'end']) assert.ok(ev.some(e => e.kind === k), k);
  assert.equal(ev.at(-1).cta, '');
  assert.equal(ev[0].start, 0);
  assert.ok(Math.abs(ev.at(-1).end - Tt) < 0.01);
  ev.forEach((e, i) => i && assert.equal(e.start, ev[i - 1].end));
  assert.ok(!ev.some(e => e.kind === 'ba'), 'fără înainte / acum dacă nu se spune');
});

test('Parte de VSL: fără titlu și final; alternează B, A, D, cu cartonaș de capitol', () => {
  const ev = plan(LUNG, { vsl: true, part: 1 });
  assert.ok(!ev.some(e => e.kind === 'hook' || e.kind === 'end'));
  assert.ok(ev.some(e => e.kind === 'num'));
  assert.deepEqual([...new Set(ev.map(e => e.layout))], ['B', 'A', 'D']);
  assert.ok(ev.some(e => e.cap === 2));
  assert.equal(plan(LUNG, { vsl: true, part: 2 })[0].layout, 'A');
});

test('filmarea pe tot ecranul: cel mult 4 secunde la rând, în orice stil', () => {
  for (const o of toate) {
    const ev = plan(LUNG, o);
    assert.ok(plinMax(ev) <= MAX_PLIN, o.id);
    if (o.id !== 'E' || o.vsl) assert.equal(plinMax(ev), 0, o.id);
  }
});

// un canvas fals, care ține minte ce text s-a scris și unde
function panza() {
  const scrise = [];
  let size = 10;
  const nimic = () => {};
  const c = new Proxy({
    set font(f) { size = parseFloat(f.split(' ')[1]); }, textAlign: 'left',
    measureText: s => ({ width: s.length * size * 0.6 }),
    fillText(s, x, y) { const w = s.length * size * 0.6, x0 = this.textAlign === 'center' ? x - w / 2 : this.textAlign === 'right' ? x - w : x; scrise.push({ s, x0, x1: x0 + w, y, size }); },
    createLinearGradient: () => ({ addColorStop: nimic }),
  }, { get: (o, k) => (k in o ? o[k] : nimic) });
  return { c, scrise };
}

test('niciun text tăiat: fiecare idee e scrisă întreagă, în ecran, în orice stil', () => {
  const w = vorbe(LUNG), S = fraze(w), Tt = w.length * 0.4, norm = s => s.replace(/\s+/g, ' ');
  for (const o of toate) {
    for (const e of planStil(w, S, Tt, o)) {
      const { c, scrise } = panza();
      drawStil(c, 540, 960, e.end - 0.01, { stil: o, words: w, sentences: S, T: Tt, draw: () => {} });
      const pe = norm(scrise.map(x => x.s).join(' '));
      assert.ok(pe.includes(norm(e.text)), `${o.id} ${e.kind}: ${e.text} | ${pe}`);
      assert.ok(!pe.includes('…'));
      for (const x of scrise) assert.ok(x.x0 >= -1 && x.x1 <= 541 && x.y > 0 && x.y < 960 && x.size >= 20, `${o.id} ${e.kind} „${x.s}” ${Math.round(x.size)}px`);
    }
  }
});

test('cifre și comparații doar din ce se spune', () => {
  assert.equal(cifra('Nu am nicio cifră aici'), null);
  assert.equal(cifra('cu 10 ani înaintea concurenței').bars, 10);
  assert.equal(cifra('Înseamnă 3000 de lei pe lună').bars, 0);
  assert.equal(inainteAcum([{ text: 'Firma e înaintea concurenței.' }, { text: 'Astăzi poți.' }]), null);
  assert.ok(inainteAcum([{ text: 'Până acum aveai nevoie de oameni.' }, { text: 'Acum ai agenți.' }]));
});
