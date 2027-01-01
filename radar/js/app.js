// Radar încălzire conturi: arată exact ce caută pe fiecare rețea, deschide căutările
// în aplicațiile tale (unde ești deja logat), ține evidența postărilor găsite și scrie ciorne.
// Nu publică nimic și nu citește singur rețelele: comentariul îl trimiți tu.
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('radar.' + k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem('radar.' + k, JSON.stringify(v));

let cfg = load('cfg', {});          // ce ai schimbat tu față de data.js, pe rețea
let log = load('log', []);          // postările găsite
let checks = load('checks', {});    // căutările bifate, pe zi
let tab = load('tab', 'azi');
let filtru = 'toate';
let ciorna = null;                  // { net, postId, tip, subiect, voce }

const net = id => {
  const b = NETS[id], o = cfg[id] || {};
  return { ...b, id, cont: o.cont || b.cont, tinta: o.tinta || b.tinta, cauta: { ...b.cauta, ...(o.cauta || {}) } };
};
const vocePrestabilita = id => id === 'fbbiz' ? 'business' : 'personal';
const tipPrestabilit = (id, cat) => id === 'clienti' ? (cat === 'automat' ? 'cere_ai' : 'cere_video') : 'ajutor';
const bifat = (id, cat, q) => !!(checks[today()] || {})[`${id}|${cat}|${q}`];
function bifeaza(id, cat, q, v) {
  const t = today();
  checks = { [t]: { ...(checks[t] || {}) } };  // păstrăm doar ziua de azi
  if (v) checks[t][`${id}|${cat}|${q}`] = true; else delete checks[t][`${id}|${cat}|${q}`];
  save('checks', checks);
}
const postariAzi = id => log.filter(p => p.net === id && p.zi === today());
const trimiseAzi = id => postariAzi(id).filter(p => p.status === 'trimis').length;
const cautariTotal = id => { const n = net(id); return Object.values(n.cauta).reduce((s, a) => s + a.length, 0); };
const cautariBifate = id => Object.keys(checks[today()] || {}).filter(k => k.startsWith(id + '|')).length;

function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 2200); }
async function copiaza(txt) {
  try { await navigator.clipboard.writeText(txt); } catch {
    const a = document.createElement('textarea'); a.value = txt; document.body.append(a); a.select(); document.execCommand('copy'); a.remove();
  }
  toast('Copiat. Lipește-l la postare și trimite-l tu.');
}

// ---------- navigare ----------
const ICON = {
  azi: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  tiktok: '<svg viewBox="0 0 24 24"><path d="M14 3v11a4 4 0 1 1-4-4"/><path d="M14 3c.5 3 2.5 5 5 5"/></svg>',
  linkedin: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7"/></svg>',
  fbbiz: '<svg viewBox="0 0 24 24"><path d="M4 21V8l8-5 8 5v13"/><path d="M9 21v-6h6v6"/></svg>',
  fbpers: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  clienti: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 12l6-6"/></svg>',
};
function renderNav() {
  $('#nav').innerHTML = ['azi', ...NET_ORDER].map(t =>
    `<button data-tab="${t}" class="${t !== 'azi' ? 'net-' + t : ''} ${tab === t ? 'on' : ''}">${ICON[t]}${t === 'azi' ? 'Azi' : NETS[t].scurt}</button>`).join('');
  $('#gear').classList.toggle('on', tab === 'setari');
}
function go(t) { tab = t; filtru = 'toate'; save('tab', t); render(); scrollTo(0, 0); }

// ---------- ecranul Azi ----------
function viewAzi() {
  const tiles = NET_ORDER.map(id => {
    const n = net(id), tr = trimiseAzi(id), gasite = postariAzi(id).length;
    const pct = Math.min(100, tr / n.tinta[1] * 100);
    return `<button class="tile net-${id}" data-tab="${id}">
      <div class="t">${esc(n.nume)}</div>
      <div class="v">${tr}<small> / ${n.tinta[0]}–${n.tinta[1]}</small></div>
      <div class="s">comentarii trimise azi · ${gasite} postări găsite · ${cautariBifate(id)}/${cautariTotal(id)} căutări</div>
      <div class="prog"><div class="bar"><i style="width:${pct}%"></i></div></div>
    </button>`;
  }).join('');
  const total = NET_ORDER.reduce((s, id) => s + trimiseAzi(id), 0);
  const tMin = NET_ORDER.reduce((s, id) => s + net(id).tinta[0], 0);
  return `
    <h2>Încălzirea de azi</h2>
    <p class="lead">${total === 1 ? '1 comentariu trimis' : total + ' comentarii trimise'} din minimum ${tMin}. Alege o rețea: vezi exact ce caută radarul acolo, deschizi căutarea, notezi postarea și iei o ciornă.</p>
    <div class="tiles">${tiles}</div>
    <h3>Cum lucrezi <small>5–10 minute pe rețea</small></h3>
    <div class="card"><ul>
      <li><b>1.</b> Intri pe rețea și apeși <b>Caută</b>: se deschide căutarea în aplicația rețelei, unde ești deja logat.</li>
      <li><b>2.</b> Alegi o postare care se potrivește criteriilor și o notezi cu <b>Am găsit o postare</b>.</li>
      <li><b>3.</b> Iei o ciornă, o faci a ta, o copiezi și o trimiți tu. Apoi apeși <b>Trimis</b>.</li>
    </ul></div>
    <h3>Regulile comentariului</h3>
    <div class="card"><ul>${REGULI.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>
    <p class="note">Aplicația nu publică nimic și nu intră singură în conturile tale: rețelele nu permit citirea lor dintr-o pagină web. Ea îți arată ce să cauți, îți deschide căutările și ține evidența. Datele stau doar pe telefonul tău (le poți salva din Setări).</p>`;
}

// ---------- ecranul unei rețele ----------
function viewNet(id) {
  const n = net(id), tr = trimiseAzi(id);
  const cats = Object.keys(n.cauta).filter(c => n.cauta[c].length);
  const chips = ['toate', ...cats].map(c => `<button data-filtru="${c}" class="${filtru === c ? 'on' : ''}">${c === 'toate' ? 'Toate' : CATS[c].nume}</button>`).join('');
  const liste = cats.filter(c => filtru === 'toate' || filtru === c).map(c => `
    <h3><span><span class="tag ${c}">${esc(CATS[c].nume)}</span></span><small>${n.cauta[c].length}</small></h3>
    <p class="note">${esc(CATS[c].expl)}</p>
    ${n.cauta[c].map(q => {
      const done = bifat(id, c, q);
      return `<div class="q ${done ? 'done' : ''}">
        <div class="b"><div class="txt">${c === 'hashtag' ? '#' + esc(q.replace(/^#/, '')) : '„' + esc(q) + '”'}</div>
        <div class="why">${esc(descriereCautare(id, c, q))}</div></div>
        <div class="acts">
          <a class="mini go" href="${esc(n.url[c](q))}" target="_blank" rel="noopener" data-open="${esc(c)}" data-q="${esc(q)}">Caută</a>
          <button class="mini ${done ? 'ok' : ''}" data-bif="${esc(c)}" data-q="${esc(q)}">${done ? '✓ Gata' : 'Bifează'}</button>
        </div></div>`;
    }).join('')}`).join('');

  const posts = log.filter(p => p.net === id && (p.zi === today() || p.status === 'nou')).sort((a, b) => b.ts - a.ts);
  return `
    <div class="card hero net-${id}">
      <span class="who" style="color:var(--c)"><i></i>${esc(n.cont)}</span>
      <h2 style="margin-top:8px">${esc(n.nume)}: ce caută radarul</h2>
      <p style="margin:4px 0 8px;font-size:14px">${esc(n.rezumat)}</p>
      <ul>${n.criterii.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
      <div class="prog"><div class="bar"><i style="width:${Math.min(100, tr / n.tinta[1] * 100)}%"></i></div><b>${tr} / ${n.tinta[0]}–${n.tinta[1]}</b></div>
      <div class="note" style="margin:6px 0 0">comentarii trimise azi · ${cautariBifate(id)} din ${cautariTotal(id)} căutări verificate</div>
    </div>

    ${formPostare(id)}
    ${ciorna && ciorna.net === id ? viewCiorna() : `<button class="btn ghost" data-ciorna-noua>Ciornă de comentariu fără postare notată</button>`}

    ${posts.length ? `<h3>Postări notate <small>azi și cele încă necomentate</small></h3>${posts.map(viewPost).join('')}` : ''}

    <h3>Ce caută, exact <small>apasă Caută</small></h3>
    <div class="chips">${chips}</div>
    ${liste || '<p class="note">Nu ai nimic de căutat aici. Adaugă cuvinte din Setări.</p>'}
    <p class="note">Schimbi cuvintele, grupurile și autorii din Setări (rotița de sus).</p>`;
}
function descriereCautare(id, c, q) {
  const n = id === 'clienti' ? 'Facebook' : NETS[id].nume;
  if (c === 'hashtag') return `Clipurile de pe hashtagul #${q.replace(/^#/, '')}, pe ${n}`;
  if (c === 'linkedin') return 'Postări LinkedIn din ultima săptămână, cele mai noi primele';
  if (c === 'video' || c === 'automat') return 'Postări recente pe Facebook, inclusiv din grupurile în care ești membru';
  if (c === 'grupuri') return `Grupuri ${n} cu „${q}” în nume. Intri în cele active, apoi le verifici postările noi.`;
  if (c === 'autori') return /^https?:/.test(q) ? 'Profilul salvat: vezi dacă are o postare nouă' : `Caută „${q}” pe ${n}. Pune linkul exact din Setări ca să sari direct la profil.`;
  if (id === 'linkedin') return 'Postări din ultima săptămână, cele mai noi primele';
  if (id === 'tiktok') return 'Clipuri care conțin expresia; uită-te și la întrebările din comentarii';
  return 'Postări recente (filtrul „Postări recente” e pus deja)';
}

function formPostare(id) {
  return `<div class="card"><h4>Am găsit o postare</h4>
    <label class="f">Linkul postării (Distribuie → Copiază linkul)</label>
    <input type="url" id="pUrl" placeholder="https://…" inputmode="url">
    <label class="f">Despre ce e, pe scurt (intră în ciornă)</label>
    <input type="text" id="pSubiect" placeholder="ex: cum să răspunzi la mesaje cu AI">
    <label class="f">Ce fel de postare e</label>
    <select id="pTip">${Object.entries(TIPURI).map(([k, t]) => `<option value="${k}" ${k === tipPrestabilit(id) ? 'selected' : ''}>${esc(t.nume)}</option>`).join('')}</select>
    <button class="btn" data-add="${id}">Notează și scrie ciorna</button></div>`;
}

function viewPost(p) {
  const st = { nou: 'de comentat', trimis: 'trimis', sarit: 'sărit' }[p.status];
  return `<div class="post net-${p.net}">
    <div class="h"><span>${esc(TIPURI[p.tip]?.nume || '')}</span><span class="st ${p.status}">${st}</span></div>
    <div class="n">${esc(p.subiect || '(fără descriere)')}${p.url ? `<br><span class="muted" style="font-size:12px">${esc(p.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</span>` : ''}</div>
    <div class="acts">
      ${p.url ? `<a class="mini" href="${esc(p.url)}" target="_blank" rel="noopener">Deschide</a>` : ''}
      <button class="mini" data-ciorna="${p.id}">Ciornă</button>
      ${p.status !== 'trimis' ? `<button class="mini ok" data-st="trimis" data-id="${p.id}">Trimis</button>` : ''}
      ${p.status === 'nou' ? `<button class="mini" data-st="sarit" data-id="${p.id}">Sari</button>` : ''}
      <button class="mini del" data-del="${p.id}">Șterge</button>
    </div></div>`;
}

// ---------- ciornele ----------
function variante(c) {
  const t = TIPURI[c.tip] || TIPURI.ajutor;
  const subiect = (c.subiect || '').trim() || 'asta';
  return (t[c.voce] || t.personal).map(v => v.replaceAll('{subiect}', subiect));
}
function viewCiorna() {
  const c = ciorna, p = log.find(x => x.id === c.postId);
  return `<div class="card" id="ciorna"><h4>Ciornă de comentariu ${p ? '' : '<span class="muted" style="font-weight:500">(fără postare notată)</span>'}</h4>
    <div class="row">
      <div><label class="f">Tip</label><select id="cTip">${Object.entries(TIPURI).map(([k, t]) => `<option value="${k}" ${k === c.tip ? 'selected' : ''}>${esc(t.nume)}</option>`).join('')}</select></div>
      <div><label class="f">Voce</label><select id="cVoce"><option value="personal" ${c.voce === 'personal' ? 'selected' : ''}>Marian (personal)</option><option value="business" ${c.voce === 'business' ? 'selected' : ''}>Marian dirijorai (business)</option></select></div>
    </div>
    <label class="f">Subiectul postării</label>
    <input type="text" id="cSubiect" value="${esc(c.subiect)}" placeholder="ex: automatizarea facturilor">
    ${variante(c).map((v, i) => `<div class="draft" contenteditable="true" id="d${i}">${esc(v)}<div class="acts" contenteditable="false">
      <button class="mini go" data-copy="${i}">Copiază</button>
      ${p?.url ? `<a class="mini" href="${esc(p.url)}" target="_blank" rel="noopener">Deschide postarea</a>` : ''}
      ${p && p.status !== 'trimis' ? `<button class="mini ok" data-trimis="${i}">Am trimis-o</button>` : ''}
    </div></div>`).join('')}
    <p class="note" style="margin:6px 2px 0">Poți scrie direct în ciornă. Schimb-o cu un detaliu din postare, ca să nu sune a șablon.</p>
    <button class="btn ghost" data-inchide>Închide ciorna</button></div>`;
}
function textCiorna(i) { const el = $('#d' + i).cloneNode(true); el.querySelector('.acts')?.remove(); return el.innerText.trim(); }

// ---------- setări ----------
function viewSetari() {
  const blocuri = NET_ORDER.map(id => {
    const n = net(id);
    return `<div class="card net-${id}" style="border-left:4px solid var(--c)"><h4>${esc(n.nume)}</h4>
      <label class="f">Contul cu care comentezi</label><input type="text" data-cfg="${id}|cont" value="${esc(n.cont)}">
      <div class="row"><div><label class="f">Țintă minimă / zi</label><input type="number" min="0" data-cfg="${id}|t0" value="${n.tinta[0]}"></div>
      <div><label class="f">Țintă maximă / zi</label><input type="number" min="0" data-cfg="${id}|t1" value="${n.tinta[1]}"></div></div>
      ${Object.keys(NETS[id].cauta).map(c => `<label class="f">${esc(CATS[c].nume)} · câte unul pe rând${c === 'autori' ? ' (nume sau linkul profilului)' : ''}</label>
        <textarea data-cfg="${id}|cauta|${c}">${esc(n.cauta[c].join('\n'))}</textarea>`).join('')}
    </div>`;
  }).join('');
  return `<h2>Setări radar</h2>
    <p class="lead">Aici schimbi exact ce caută radarul pe fiecare rețea. Se salvează imediat, pe telefonul tău.</p>
    ${blocuri}
    <h3>Salvare</h3>
    <div class="card">
      <button class="btn ghost" data-export>Descarcă o copie (fișier)</button>
      <label class="btn ghost" style="cursor:pointer">Încarcă o copie<input type="file" id="imp" accept="application/json" hidden></label>
      <button class="btn ghost" data-reset style="color:var(--down)">Pune înapoi cuvintele de pornire</button>
      <p class="note">Resetarea schimbă doar ce caută radarul; postările notate rămân.</p>
    </div>`;
}
function salveazaCfg(el) {
  const [id, k, c] = el.dataset.cfg.split('|');
  const o = cfg[id] = cfg[id] || {};
  if (k === 'cont') o.cont = el.value.trim();
  if (k === 't0' || k === 't1') { const t = o.tinta || [...NETS[id].tinta]; t[k === 't0' ? 0 : 1] = Math.max(0, +el.value || 0); o.tinta = t; }
  if (k === 'cauta') { o.cauta = o.cauta || {}; o.cauta[c] = el.value.split('\n').map(s => s.trim()).filter(Boolean); }
  save('cfg', cfg); toast('Salvat');
}

// ---------- randare și evenimente ----------
function render() {
  renderNav();
  $('#view').innerHTML = tab === 'azi' ? viewAzi() : tab === 'setari' ? viewSetari() : NETS[tab] ? viewNet(tab) : viewAzi();
}
function seteazaCiorna(c) { ciorna = c; render(); $('#ciorna')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

document.addEventListener('click', e => {
  const b = e.target.closest('button, a, label'); if (!b) return;
  const d = b.dataset;
  if (d.tab) return go(d.tab);
  if (b.id === 'gear') return go(tab === 'setari' ? 'azi' : 'setari');
  if (d.filtru) { filtru = d.filtru; return render(); }
  if (d.open) { bifeaza(tab, d.open, d.q, true); setTimeout(render, 300); return; }
  if (d.bif) { bifeaza(tab, d.bif, d.q, !bifat(tab, d.bif, d.q)); return render(); }
  if (d.add) {
    const url = $('#pUrl').value.trim(), subiect = $('#pSubiect').value.trim(), tip = $('#pTip').value;
    if (!url && !subiect) return toast('Pune linkul sau scrie pe scurt despre ce e postarea.');
    const p = { id: Date.now().toString(36), net: d.add, url, subiect, tip, status: 'nou', zi: today(), ts: Date.now() };
    log.push(p); save('log', log);
    return seteazaCiorna({ net: d.add, postId: p.id, tip, subiect, voce: vocePrestabilita(d.add) });
  }
  if ('ciornaNoua' in d) return seteazaCiorna({ net: tab, postId: null, tip: tipPrestabilit(tab), subiect: '', voce: vocePrestabilita(tab) });
  if (d.ciorna) { const p = log.find(x => x.id === d.ciorna); return seteazaCiorna({ net: p.net, postId: p.id, tip: p.tip, subiect: p.subiect, voce: vocePrestabilita(p.net) }); }
  if ('inchide' in d) { ciorna = null; return render(); }
  if (d.copy !== undefined) return copiaza(textCiorna(d.copy));
  if (d.trimis !== undefined) {
    const p = log.find(x => x.id === ciorna.postId);
    if (p) { p.status = 'trimis'; p.zi = today(); p.comentariu = textCiorna(d.trimis); save('log', log); }
    ciorna = null; toast('Notat ca trimis'); return render();
  }
  if (d.st) { const p = log.find(x => x.id === d.id); p.status = d.st; if (d.st === 'trimis') p.zi = today(); save('log', log); return render(); }
  if (d.del) { if (!confirm('Ștergi postarea din listă?')) return; log = log.filter(x => x.id !== d.del); if (ciorna?.postId === d.del) ciorna = null; save('log', log); return render(); }
  if ('export' in d) {
    const blob = new Blob([JSON.stringify({ cfg, log }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `radar-${today()}.json`; a.click(); return;
  }
  if ('reset' in d) { if (!confirm('Pui înapoi cuvintele, grupurile și autorii de pornire?')) return; cfg = {}; save('cfg', cfg); toast('Am pus valorile de pornire'); return render(); }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.cfg) return salveazaCfg(el);
  if (el.id === 'cTip' || el.id === 'cVoce') { ciorna[el.id === 'cTip' ? 'tip' : 'voce'] = el.value; return render(); }
  if (el.id === 'cSubiect') { ciorna.subiect = el.value; return render(); }
  if (el.id === 'imp' && el.files[0]) {
    el.files[0].text().then(t => {
      const j = JSON.parse(t);
      if (j.cfg) { cfg = j.cfg; save('cfg', cfg); }
      if (Array.isArray(j.log)) { log = j.log; save('log', log); }
      toast('Copie încărcată'); render();
    }).catch(() => toast('Fișierul nu e o copie a radarului.'));
  }
});

render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
