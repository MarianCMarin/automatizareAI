// Radar: agentul de pe laptop caută pe Facebook și scrie comentariul; aici apar linkul și textul, gata de trimis.
// Aplicația nu publică nimic: tu lipești comentariul și apeși Trimite pe Facebook.
const CLOUD = 'https://radar.dirijorai.com';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('radar.' + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('radar.' + k, JSON.stringify(v)); } catch {} };
// Aceeași cheie ca la Regizor: dacă Regizorul e legat pe telefonul ăsta, Radar e legat și el.
const cheie = () => { try { return localStorage.getItem('cloudKey') || ''; } catch { return ''; } };

let lista = load('lista', { postari: [], grupuri: [], raport: null });
let coada = load('coada', []);      // ce ai apăsat fără internet; pleacă la următoarea legătură
let texte = load('texte', {});      // comentarii modificate de tine, încă netrimise
let tab = ['client', 'discutie', 'grupuri'].includes(load('ecran', '')) ? load('ecran', '') : 'client';
let eroare = '', incarca = false;

async function api(cale, corp) {
  let r;
  try { r = await fetch(CLOUD + '/api' + cale, { method: corp ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + cheie(), ...(corp && { 'content-type': 'application/json' }) }, body: corp && JSON.stringify(corp) }); }
  catch { throw Object.assign(new Error('Nu am legătură cu cloudul. Arăt ultima listă primită.'), { retea: true }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'Cheia nu e bună. Verific-o din rotița de sus.' : j.error || 'Eroare în cloud'), { status: r.status });
  return j;
}
function aplica(d, c) {
  const x = (c.tip === 'grup' ? d.grupuri : d.postari).find(x => x.id === c.id);
  if (x) { x.stare = c.stare; x.schimbat = c.la; if (c.comentariu != null) x.comentariu = c.comentariu; }
}
let golesc = null;
function goleste() { return golesc ||= (async () => {
  while (coada.length) {
    const { la, ...c } = coada[0];
    try { await api('/stare', c); } catch (e) { if (e.status !== 404 && e.status !== 400) throw e; } // dispărută din listă: nu mai contează
    coada.shift(); save('coada', coada);
  }
})().finally(() => { golesc = null; }); }
async function actualizeaza() {
  if (!cheie() || incarca) return render();
  incarca = true; render();
  try {
    await goleste();
    const d = await api('/lista');
    coada.forEach(c => aplica(d, c)); // ce ai apăsat cât se încărca
    lista = d; save('lista', lista); eroare = '';
    const vii = new Set(lista.postari.map(p => p.id));
    for (const id of Object.keys(texte)) if (!vii.has(id)) delete texte[id];
    save('texte', texte);
  } catch (e) { eroare = e.message; }
  incarca = false; render();
}
function pune(tip, id, stare, comentariu) {
  const c = { tip, id, stare, la: new Date().toISOString(), ...(comentariu != null && { comentariu }) };
  aplica(lista, c); save('lista', lista); coada.push(c); save('coada', coada); render();
  goleste().then(() => { if (eroare) { eroare = ''; render(); } }, e => { eroare = e.message; render(); });
}

function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 3500); }
// Copierea trebuie să se termine înainte să plece ecranul spre Facebook, de aceea întâi metoda sincronă.
function copiaza(txt) {
  const a = document.createElement('textarea'); a.value = txt; a.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.append(a); a.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch {} a.remove();
  if (!ok) navigator.clipboard?.writeText(txt).catch(() => toast('Nu am putut copia. Ține apăsat pe text și copiază-l.'));
}
function acum(v) {
  const m = (Date.now() - Date.parse(v)) / 6e4;
  return !(m >= 0) ? '' : m < 60 ? 'acum ' + Math.max(1, Math.round(m)) + ' min' : m < 1440 ? 'acum ' + Math.round(m / 60) + ' h' : m < 2880 ? 'ieri' : 'acum ' + Math.round(m / 1440) + ' zile';
}
const azi = v => v && new Date(v).toDateString() === new Date().toDateString();

// ---------- ecrane ----------
const ICON = {
  client: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 12l6-6"/></svg>',
  discutie: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  grupuri: '<svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="3.5"/><path d="M2.5 20c.7-3.5 3-5 6.5-5s5.800 1.500 6.500 5M16 6a3 3 0 0 1 0 6M18 15c2 .6 3.200 2 3.500 5"/></svg>',
};
const NUME = { client: 'Clienți', discutie: 'Discuții AI', grupuri: 'Grupuri' };
const noi = t => t === 'grupuri' ? lista.grupuri.filter(g => g.stare === 'propus' && !g.public) : lista.postari.filter(p => p.tip === t && p.stare === 'nou');

function stareSus() {
  const r = lista.raport;
  return `${eroare ? `<div class="card warn">${esc(eroare)}</div>` : ''}
    ${r && !r.ok ? `<div class="card warn">${esc(r.mesaj)}</div>` : ''}
    <div class="linie"><span>${r ? `Ultima căutare: ${acum(r.la)}` : 'Laptopul încă nu a trimis nimic.'}</span><button class="mini" data-act="reia">${incarca ? 'Se încarcă…' : 'Reîncarcă'}</button></div>`;
}
function card(p) {
  return `<div class="post">
    <div class="h"><span>${esc(p.grup || 'Postare publică')}</span><span>${acum(p.data)}</span></div>
    ${p.vrea ? `<div class="vrea">${esc(p.vrea)}</div>` : ''}
    <details class="orig"><summary>${esc(p.autor || 'Postarea')}: ${esc(p.text.slice(0, 90))}${p.text.length > 90 ? '…' : ''}</summary>${esc(p.text)}</details>
    <label class="f" for="t${p.id}">Comentariul tău</label>
    <textarea id="t${p.id}" data-text="${p.id}">${esc(texte[p.id] ?? p.comentariu)}</textarea>
    <a class="btn" href="${esc(p.url)}" target="_blank" rel="noopener" data-trimite="${p.id}">Copiază și deschide</a>
    <div class="acts"><button class="mini" data-sari="${p.id}">Sari peste</button></div></div>`;
}
function viewPostari(t) {
  const l = noi(t).sort((a, b) => b.scor - a.scor || (b.data || '').localeCompare(a.data || ''));
  const gata = lista.postari.filter(p => p.tip === t && p.stare === 'trimis' && azi(p.schimbat));
  return `<h2>${t === 'client' ? 'Caută pe cineva ca tine' : 'Discuții despre AI'}</h2>
    <p class="lead">${t === 'client' ? 'Oameni care cer acum un serviciu cu AI sau editare video.' : 'Postări unde un comentariu util te face cunoscut.'} Apeși, lipești, trimiți.</p>
    ${stareSus()}
    ${l.map(card).join('') || `<div class="card gol">Nimic nou acum. Lista se umple singură când laptopul termină o căutare.</div>`}
    ${gata.length ? `<h3>Trimise azi <small>${gata.length}</small></h3>${gata.map(p => `<div class="post gata"><div class="n">${esc(p.vrea || p.text.slice(0, 90))}</div>
      <div class="acts"><a class="mini" href="${esc(p.url)}" target="_blank" rel="noopener">Vezi</a><button class="mini" data-inapoi="${p.id}">Nu l-am trimis</button></div></div>`).join('')}` : ''}`;
}
function grup(g) {
  return `<div class="post"><div class="h"><span>${g.public ? 'Public' : 'Privat'}</span><span>${esc(g.detalii)}</span></div>
    <div class="vrea">${esc(g.nume)}</div>${g.motiv ? `<div class="n">${esc(g.motiv)}</div>` : ''}
    <div class="acts"><a class="mini go" href="${esc(g.url)}" target="_blank" rel="noopener">Deschide</a>
    ${g.stare !== 'intrat' ? `<button class="mini ok" data-grup="${g.id}" data-st="intrat">Am intrat</button>` : ''}
    <button class="mini" data-grup="${g.id}" data-st="ignorat">Nu mă interesează</button></div></div>`;
}
function viewGrupuri() {
  const s = l => l.sort((a, b) => b.scor - a.scor || a.nume.localeCompare(b.nume, 'ro'));
  const priv = s(noi('grupuri')), citite = s(lista.grupuri.filter(g => g.stare === 'intrat' || (g.public && g.stare === 'propus')));
  return `<h2>Grupuri din România</h2><p class="lead">Agentul le caută singur. Pe cele publice le citește direct. La cele private trebuie să ceri tu intrarea, o singură dată.</p>
    ${stareSus()}
    ${!lista.grupuri.length ? '<div class="card gol">Încă niciun grup găsit.</div>' : ''}
    ${priv.length ? `<h3>Cere intrarea <small>${priv.length}</small></h3>${priv.map(grup).join('')}` : ''}
    ${citite.length ? `<h3>Le citește agentul <small>${citite.length}</small></h3>${citite.map(grup).join('')}` : ''}`;
}
function viewCheie() {
  return `<h2>Leagă telefonul</h2><p class="lead">Radar folosește aceeași cheie ca Regizorul. ${cheie() ? 'Telefonul e legat.' : 'Pe telefonul ăsta nu am găsit-o.'}</p>
    <div class="card"><label class="f" for="cheie">Cheia de telefon de la Regizor</label><input type="password" id="cheie" autocomplete="off" placeholder="${cheie() ? 'e pusă deja; scrie aici doar ca s-o schimbi' : 'lipește cheia'}">
    <button class="btn" data-act="cheie">Salvează</button></div>`;
}
function render() {
  // nu șterg de sub degete un comentariu pe care îl scrii
  if (document.activeElement?.matches?.('textarea, #cheie')) return;
  $('#nav').innerHTML = Object.keys(NUME).map(t => { const n = noi(t).length; return `<button data-tab="${t}" class="${tab === t ? 'on' : ''}">${ICON[t]}<span>${NUME[t]}${n ? ` <b>${n}</b>` : ''}</span></button>`; }).join('');
  $('#gear').classList.toggle('on', tab === 'cheie');
  $('#view').innerHTML = tab === 'cheie' || !cheie() ? viewCheie() : tab === 'grupuri' ? viewGrupuri() : viewPostari(tab);
}
function go(t) { tab = t; if (t !== 'cheie') save('ecran', t); document.activeElement?.blur?.(); render(); scrollTo(0, 0); }

document.addEventListener('click', e => {
  const b = e.target.closest('button, a'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'gear') return go(tab === 'cheie' ? 'client' : 'cheie');
  if (d.tab) return go(d.tab);
  if (d.act === 'reia') return actualizeaza();
  if (d.act === 'cheie') {
    const v = $('#cheie').value.trim(); if (!v) return toast('Lipește întâi cheia.');
    try { localStorage.setItem('cloudKey', v); } catch { return toast('Telefonul nu mă lasă să salvez.'); }
    go('client'); return actualizeaza();
  }
  if (d.trimite) {
    const t = $('#t' + d.trimite).value.trim();
    if (!t) { e.preventDefault(); return toast('Comentariul e gol.'); }
    copiaza(t); toast('Comentariul e copiat. Lipește-l și trimite.');
    delete texte[d.trimite]; save('texte', texte);
    return setTimeout(() => pune('postare', d.trimite, 'trimis', t), 400); // după ce s-a deschis linkul
  }
  if (d.sari) return pune('postare', d.sari, 'sarit');
  if (d.inapoi) return pune('postare', d.inapoi, 'nou');
  if (d.grup) return pune('grup', d.grup, d.st);
});
document.addEventListener('input', e => { const id = e.target.dataset.text; if (id) { texte[id] = e.target.value; save('texte', texte); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) actualizeaza(); });

render(); actualizeaza();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
