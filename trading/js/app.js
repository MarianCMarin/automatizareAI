// Pilot crypto — semnale live, simulare x2/x5 și poarta spre bani reali.
// Toată logica de tranzacționare e în pilot.js (copie fidelă a pilotului bracket).
'use strict';
const { P } = Pilot;
const SYMBOLS = ['BTC', 'ETH', 'SOL', 'XRP'];
const HOUR = 3600000;
const STORE = 'pilot-crypto-v1';

// ---------- stare ----------
const defaults = () => ({
  settings: { leverage: 5, margin: 100, auto: true, notify: false },
  cursor: {}, positions: {}, log: [], startedAt: Date.now(),
});
let S = load();
function load() {
  try { const s = JSON.parse(localStorage.getItem(STORE)); if (s && s.settings) return Object.assign(defaults(), s); } catch (e) {}
  return defaults();
}
const save = () => localStorage.setItem(STORE, JSON.stringify(S));
const market = {}; // sym -> { h1, m5, read, lastClosed, price }
let source = null, lastUpdate = null, lastError = null;

// ---------- date de piață ----------
// Prima sursă e Pionex (aceeași ca pilotul); dacă browserul nu o poate citi, folosim datele publice Binance.
const SOURCES = [
  {
    name: 'Pionex',
    url: (s, iv, n) => `https://api.pionex.com/api/v1/market/klines?symbol=${s}_USDT&interval=${iv === '1h' ? '60M' : '5M'}&limit=${n}`,
    parse: j => j.data.klines.map(k => ({ time: +k.time, open: +k.open, high: +k.high, low: +k.low, close: +k.close })),
  },
  {
    name: 'Binance',
    url: (s, iv, n) => `https://data-api.binance.vision/api/v3/klines?symbol=${s}USDT&interval=${iv}&limit=${n}`,
    parse: j => j.map(k => ({ time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4] })),
  },
  {
    name: 'Binance',
    url: (s, iv, n) => `https://api.binance.com/api/v3/klines?symbol=${s}USDT&interval=${iv}&limit=${n}`,
    parse: j => j.map(k => ({ time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4] })),
  },
];
let sourceIdx = 0;
async function klines(sym, iv, n) {
  let err;
  for (let tries = 0; tries < SOURCES.length; tries++) {
    const src = SOURCES[(sourceIdx + tries) % SOURCES.length];
    try {
      const r = await fetch(src.url(sym, iv, n), { cache: 'no-store' });
      if (!r.ok) throw new Error(src.name + ' ' + r.status);
      const rows = src.parse(await r.json()).sort((a, b) => a.time - b.time);
      if (!rows.length) throw new Error(src.name + ' fără date');
      sourceIdx = (sourceIdx + tries) % SOURCES.length; source = src.name;
      return rows;
    } catch (e) { err = e; }
  }
  throw err;
}

// ---------- motorul de simulare ----------
// Reia fiecare oră închisă de la ultima verificare: întâi ieșirile pe lumânări de 5 minute
// (sau de 1 oră, dacă aplicația a stat închisă mai mult de ~41 de ore), apoi intrarea.
function path(h1, m5, from, until) {
  const fineStart = m5.length ? m5[0].time : Infinity;
  const coarse = h1.filter(k => k.time >= from && k.time < Math.min(fineStart, until));
  const fine = m5.filter(k => k.time >= from && k.time < until);
  return coarse.concat(fine);
}
function replay(sym, h1, m5, now, events) {
  const closed = h1.filter(k => k.time + HOUR <= now);
  if (closed.length < 210) return;
  if (S.cursor[sym] == null) S.cursor[sym] = closed[closed.length - 1].time; // pornim de acum, fără semnale vechi
  for (let i = 0; i < closed.length; i++) {
    const c = closed[i];
    if (c.time <= S.cursor[sym]) continue;
    const closeTime = c.time + HOUR;
    let pos = S.positions[sym];
    if (pos) {
      const rec = Pilot.walk(pos, path(h1, m5, pos.checkedFrom, closeTime), events);
      if (rec) { S.log.push(rec); delete S.positions[sym]; events.push({ type: 'closed', rec }); pos = null; }
      else pos.checkedFrom = closeTime;
    }
    if (!pos && S.settings.auto) {
      const r = Pilot.read(closed.slice(0, i + 1).map(k => k.close));
      if (r.side) {
        const np = Pilot.openPosition(sym, r.side, c, closeTime, S.settings.leverage, S.settings.margin);
        if (np) { S.positions[sym] = np; events.push({ type: 'opened', pos: np }); }
      }
    }
    S.cursor[sym] = c.time;
  }
  const pos = S.positions[sym];
  if (pos) {
    const rec = Pilot.walk(pos, path(h1, m5, pos.checkedFrom, Infinity), events);
    if (rec) { S.log.push(rec); delete S.positions[sym]; events.push({ type: 'closed', rec }); }
  }
}

async function refresh() {
  const now = Date.now();
  const events = [];
  const errors = [];
  await Promise.all(SYMBOLS.map(async sym => {
    try {
      const [h1, m5] = await Promise.all([klines(sym, '1h', 260), klines(sym, '5m', 500)]);
      const closed = h1.filter(k => k.time + HOUR <= now);
      market[sym] = {
        h1, m5, lastClosed: closed[closed.length - 1],
        read: Pilot.read(closed.map(k => k.close)),
        price: m5[m5.length - 1].close,
      };
      replay(sym, h1, m5, now, events);
    } catch (e) { errors.push(sym + ': ' + e.message); }
  }));
  lastError = errors.length === SYMBOLS.length ? errors[0] : null;
  if (!lastError) lastUpdate = now;
  save();
  events.forEach(notifyEvent);
  render();
}

// ---------- notificări ----------
async function notify(title, body) {
  if (!S.settings.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) reg.showNotification(title, { body, icon: 'icon.svg', tag: title + body });
    else new Notification(title, { body });
  } catch (e) {}
}
function notifyEvent(e) {
  if (e.type === 'opened') notify(`Semnal ${e.pos.side} ${e.pos.sym}`, `Intrare ${fmt(e.pos.entry)} · stop ${fmt(e.pos.stop)} · x${e.pos.leverage} (simulare)`);
  if (e.type === 'partial') notify(`Profit parțial ${e.sym}`, `Jumătate închisă la ${fmt(e.price)}, stopul e acum la intrare.`);
  if (e.type === 'closed') notify(`Închis ${e.rec.sym} ${e.rec.side}`, `${e.rec.reason}: ${pct(e.rec.net)} pe marjă`);
}

// ---------- formatare ----------
const fmt = x => x == null ? '–' : x >= 1000 ? x.toLocaleString('ro-RO', { maximumFractionDigits: 1 }) : x >= 1 ? x.toFixed(3) : x.toFixed(5);
const pct = (x, d = 2) => (x >= 0 ? '+' : '') + (x * 100).toFixed(d) + '%';
const usd = x => (x >= 0 ? '+' : '') + x.toFixed(2) + ' USDT';
const time = ms => new Date(ms).toLocaleString('ro-RO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const cls = x => x > 0 ? 'up' : x < 0 ? 'down' : '';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function unrealized(pos, price) {
  const remaining = pos.partialTaken ? 1 - P.PARTIAL_FRACTION : 1;
  return pos.realizedNet + Pilot.netLeg(pos.side, pos.entry, price, remaining, pos.leverage);
}

// Statistica pe regulile curente: randamentul fiecărei tranzacții adus la 1x (comisioanele incluse),
// ca tranzacțiile x2 și x5 să se poată pune în aceeași socoteală.
function stats() {
  const rows = S.log.filter(r => r.rules === P.RULES_VERSION);
  const unlev = rows.map(r => r.net / r.leverage);
  const ci = Pilot.bootstrapCI(unlev);
  const wins = rows.filter(r => r.net > 0).length;
  const usdt = rows.reduce((a, r) => a + r.net * r.margin, 0);
  const avg = unlev.length ? unlev.reduce((a, b) => a + b, 0) / unlev.length : null;
  const ready = !!(ci && ci[0] > 0);
  return { rows, n: rows.length, wins, usdt, avg, ci, ready };
}

// ---------- randare ----------
let tab = 'signals';
function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== tab);
  $('#status').innerHTML = lastError
    ? `<span class="down">Fără date: ${esc(lastError)}</span>`
    : lastUpdate ? `Live · ${esc(source)} · ${new Date(lastUpdate).toLocaleTimeString('ro-RO')}` : 'Se încarcă prețurile…';
  if (tab === 'signals') renderSignals();
  if (tab === 'sim') renderSim();
  if (tab === 'real') renderReal();
  if (tab === 'settings') renderSettings();
}

function planBox(sym, side, candle) {
  const rows = [2, 5].map(L => {
    const p = Pilot.plan(side, candle, L);
    return `<tr><td>x${L}</td><td class="down">${pct(p.stopLossOnMargin, 1)}</td><td>${fmt(p.liquidation)}</td></tr>`;
  }).join('');
  const p = Pilot.plan(side, candle, S.settings.leverage);
  return `<div class="plan">
    <div class="grid3"><div><small>Intrare</small><b>${fmt(p.entry)}</b></div><div><small>Stop</small><b class="down">${fmt(p.stop)}</b></div><div><small>Parțial 0.75R</small><b class="up">${fmt(p.partial)}</b></div></div>
    <table><tr><th>Levier</th><th>Pierdere la stop (pe marjă)</th><th>Lichidare ≈</th></tr>${rows}</table>
    <small>Apoi stopul trece la intrare și urmărește prețul la ${fmt(p.risk)} distanță.</small>
  </div>`;
}

function renderSignals() {
  $('#signals').innerHTML = SYMBOLS.map(sym => {
    const m = market[sym];
    if (!m) return `<article class="card"><h2>${sym}</h2><p class="muted">Se încarcă…</p></article>`;
    const r = m.read, pos = S.positions[sym];
    const chip = r.side ? `<span class="chip ${r.side === 'LONG' ? 'long' : 'short'}">${r.side}</span>` : '<span class="chip">aștept</span>';
    const ind = r.missing ? '' : `<div class="ind">
      <span>Trend EMA200 <b class="${r.trendUp ? 'up' : 'down'}">${r.trendUp ? '▲ sus' : '▼ jos'}</b></span>
      <span>RSI <b>${r.rsiPrev.toFixed(1)} → ${r.rsiNow.toFixed(1)}</b></span>
      <span>MACD <b class="${r.macdUp ? 'up' : 'down'}">${r.macdUp ? '▲' : '▼'}</b></span></div>`;
    const posLine = pos ? `<div class="posline">Poziție simulată ${pos.side} x${pos.leverage}: <b class="${cls(unrealized(pos, m.price))}">${pct(unrealized(pos, m.price))}</b></div>` : '';
    return `<article class="card ${r.side ? 'hot' : ''}">
      <header><h2>${sym}<small>/USDT</small></h2><b class="price">${fmt(m.price)}</b>${chip}</header>
      <p>${esc(Pilot.explain(r))}</p>${ind}
      ${r.side ? planBox(sym, r.side, m.lastClosed) : ''}${posLine}
      <small class="muted">Lumânare 1h închisă la ${time(m.lastClosed.time + HOUR)}</small>
    </article>`;
  }).join('') + `<p class="note">Semnalele sunt regulile pilotului tău (<b>${P.RULES_VERSION}</b>): trend EMA200 + revenire RSI 40/60 + confirmare MACD, pe lumânări de 1 oră. Nicio strategie nu e încă confirmată pe profit după comisioane.</p>`;
}

function renderSim() {
  const st = stats();
  const open = Object.values(S.positions);
  const openHtml = open.length ? open.map(pos => {
    const price = market[pos.sym] ? market[pos.sym].price : pos.entry;
    const u = unrealized(pos, price);
    return `<article class="card"><header><h2>${pos.sym}</h2><span class="chip ${pos.side === 'LONG' ? 'long' : 'short'}">${pos.side} x${pos.leverage}</span><b class="${cls(u)}">${pct(u)}</b></header>
      <div class="grid3"><div><small>Intrare</small><b>${fmt(pos.entry)}</b></div><div><small>Acum</small><b>${fmt(price)}</b></div><div><small>Stop</small><b>${fmt(pos.stop)}</b></div></div>
      <small class="muted">${pos.partialTaken ? 'Parțial luat · stop la breakeven/trailing' : 'Aștept profitul parțial la ' + fmt(pos.entry + (pos.side === 'LONG' ? 1 : -1) * P.PARTIAL_R * pos.risk)} · deschisă ${time(pos.openedAt)} · ${usd(u * pos.margin)}</small></article>`;
  }).join('') : '<p class="muted">Nicio poziție deschisă. Se deschide singură la următorul semnal.</p>';
  const logHtml = st.rows.slice().reverse().slice(0, 50).map(r =>
    `<tr><td>${r.sym}</td><td>${r.side[0]}${r.leverage}</td><td>${esc(r.reason)}</td><td class="${cls(r.net)}">${pct(r.net, 1)}</td><td>${time(r.closedAt)}</td></tr>`).join('');
  $('#sim').innerHTML = `
    <div class="kpis">
      <div><small>Tranzacții</small><b>${st.n}</b></div>
      <div><small>Câștigătoare</small><b>${st.n ? Math.round(st.wins / st.n * 100) + '%' : '–'}</b></div>
      <div><small>Rezultat</small><b class="${cls(st.usdt)}">${st.n ? usd(st.usdt) : '–'}</b></div>
    </div>
    ${verdict(st)}
    <h3>Poziții deschise</h3>${openHtml}
    <h3>Istoric</h3>${logHtml ? `<table class="log"><tr><th></th><th></th><th>Ieșire</th><th>Marjă</th><th>Închis</th></tr>${logHtml}</table>` : '<p class="muted">Încă nimic închis.</p>'}
    <p class="note">Simularea rulează pe prețuri reale. Când redeschizi aplicația, reia singură orele în care a stat închisă. Marjă virtuală: ${S.settings.margin} USDT pe tranzacție.</p>`;
}

function verdict(st) {
  const L = S.settings.leverage;
  if (st.n < P.MIN_TRADES_VERDICT) return `<div class="verdict"><b>Verdict: încă nu se poate spune</b><div class="bar"><i style="width:${st.n / P.MIN_TRADES_VERDICT * 100}%"></i></div><small>${st.n} din ${P.MIN_TRADES_VERDICT} tranzacții minime pentru testul Monte Carlo (ținta de încredere: ${P.TARGET_TRADES}).</small></div>`;
  const [lo, hi] = st.ci;
  return st.ready
    ? `<div class="verdict ok"><b>Avantaj confirmat (Monte Carlo 90%, cu comisioane)</b><small>${pct(lo * L)} … ${pct(hi * L)} pe tranzacție la x${L}. ${st.n < P.TARGET_TRADES ? `Încă sub ținta de ${P.TARGET_TRADES} tranzacții.` : ''}</small></div>`
    : `<div class="verdict"><b>Încă nu e sigur că nu e noroc</b><small>Interval 90%: ${pct(lo * L)} … ${pct(hi * L)} pe tranzacție la x${L}. Zero e încă în interval.</small></div>`;
}

function renderReal() {
  const st = stats();
  const signals = SYMBOLS.filter(s => market[s] && market[s].read.side);
  let body;
  if (!st.ready) {
    body = `<div class="lock">🔒<h2>Tranzacțiile reale sunt încuiate</h2>
      <p>Regula proiectului tău: bani reali doar când simularea arată avantaj confirmat de Monte Carlo, după comisioane, pe minimum ${P.MIN_TRADES_VERDICT} tranzacții. Atunci se descuie singur.</p>
      ${verdict(st)}</div>`;
  } else {
    body = `<div class="verdict ok"><b>Pragul e atins.</b><small>Începi cu o sumă mică și plafonată, ca la testul de 10 USDT pe XRP.</small></div>` +
      (signals.length ? signals.map(sym => {
        const m = market[sym], p = Pilot.plan(m.read.side, m.lastClosed, S.settings.leverage);
        const ticket = `${sym}USDT perpetual ${p.side} x${S.settings.leverage}\nIntrare ~${fmt(p.entry)}\nStop-loss ${fmt(p.stop)}\nProfit parțial 50% la ${fmt(p.partial)}, apoi stop la intrare`;
        return `<article class="card hot"><header><h2>${sym}</h2><span class="chip ${p.side === 'LONG' ? 'long' : 'short'}">${p.side}</span></header>
          ${planBox(sym, p.side, m.lastClosed)}<pre>${esc(ticket)}</pre>
          <button class="primary" data-copy="${esc(ticket)}">Copiază ordinul</button></article>`;
      }).join('') : '<p class="muted">Niciun semnal acum. Aștept următorul.</p>');
  }
  $('#real').innerHTML = body + `
    <a class="primary block" href="https://www.pionex.com/" target="_blank" rel="noopener">Deschide Pionex (depuneri și ordine)</a>
    <div class="note"><b>Banii stau în Pionex.</b> Depunerea o faci în aplicația Pionex. Ordinele directe din aplicația asta cer un server privat care ține cheia API (niciodată pe telefon sau pe GitHub) și funcții de futures pe care clientul tău Pionex încă nu le are. Le construim când pragul e atins.</div>`;
}

function renderSettings() {
  const s = S.settings;
  $('#settings').innerHTML = `
    <label>Levier pentru pozițiile noi</label>
    <div class="seg">${[2, 5].map(L => `<button data-lev="${L}" class="${s.leverage === L ? 'on' : ''}">x${L}</button>`).join('')}</div>
    <small class="muted">Maximum x5, cum e stabilit în proiect. La x5, o mișcare de ~20% împotrivă lichidează; la x2, ~50%.</small>
    <label>Marjă virtuală pe tranzacție (USDT)</label>
    <input id="margin" type="number" min="10" step="10" value="${s.margin}">
    <label class="row"><input id="auto" type="checkbox" ${s.auto ? 'checked' : ''}> Deschide singur poziții simulate la fiecare semnal</label>
    <label class="row"><input id="notif" type="checkbox" ${s.notify ? 'checked' : ''}> Notificări la semnale și închideri</label>
    <small class="muted">Notificările vin cât timp aplicația e deschisă sau în fundal.</small>
    <button id="export" class="ghost block">Exportă istoricul (CSV)</button>
    <button id="reset" class="ghost block danger">Șterge simularea</button>
    <p class="note">Simulare pornită ${time(S.startedAt)}. Reguli: ${P.RULES_VERSION}. Comision 0.05% pe parte, inclus.</p>`;
}

// ---------- grafic TradingView ----------
let chartSym = 'BTC';
function renderChart() {
  $('#chartTabs').innerHTML = SYMBOLS.map(s => `<button data-chart="${s}" class="${s === chartSym ? 'on' : ''}">${s}</button>`).join('');
  embed('#tvChart', 'advanced-chart', {
    symbol: `BINANCE:${chartSym}USDT`, interval: '60', theme: 'dark', style: '1', locale: 'ro', timezone: 'Europe/Bucharest',
    autosize: true, hide_side_toolbar: true, allow_symbol_change: false, backgroundColor: 'rgba(13,13,16,1)',
    studies: [{ id: 'MAExp@tv-basicstudies', inputs: { length: 200 } }, 'RSI@tv-basicstudies', 'MACD@tv-basicstudies'],
  });
  embed('#tvTech', 'technical-analysis', {
    interval: '1h', width: '100%', height: 420, isTransparent: true, symbol: `BINANCE:${chartSym}USDT`,
    showIntervalTabs: true, displayMode: 'single', locale: 'ro', colorTheme: 'dark',
  });
}
function embed(sel, name, cfg) {
  const box = $(sel);
  box.innerHTML = '<div class="tradingview-widget-container__widget"></div>';
  const sc = document.createElement('script');
  sc.src = `https://s3.tradingview.com/external-embedding/embed-widget-${name}.js`;
  sc.async = true;
  sc.textContent = JSON.stringify(cfg);
  box.appendChild(sc);
}

// ---------- evenimente ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab) {
    tab = b.dataset.tab; render();
    if (tab === 'chart' && !$('#tvChart').childElementCount) renderChart();
  }
  if (b.dataset.chart) { chartSym = b.dataset.chart; renderChart(); }
  if (b.dataset.lev) { S.settings.leverage = Math.min(P.MAX_LEVERAGE, +b.dataset.lev); save(); render(); }
  if (b.dataset.copy) { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copiat ✓'; } catch (_) {} }
  if (b.id === 'export') exportCsv();
  if (b.id === 'reset' && confirm('Ștergi toate pozițiile și istoricul simulării?')) { S = defaults(); save(); refresh(); }
});
document.addEventListener('change', async e => {
  if (e.target.id === 'margin') { S.settings.margin = Math.max(10, +e.target.value || 100); save(); }
  if (e.target.id === 'auto') { S.settings.auto = e.target.checked; save(); }
  if (e.target.id === 'notif') {
    let ok = e.target.checked;
    if (ok && 'Notification' in window && Notification.permission !== 'granted') ok = (await Notification.requestPermission()) === 'granted';
    S.settings.notify = ok; e.target.checked = ok; save();
  }
});
function exportCsv() {
  const head = 'simbol,directie,levier,marja,reguli,deschis,inchis,intrare,iesire,motiv,ore,net_pe_marja_pct';
  const lines = S.log.map(r => [r.sym, r.side, r.leverage, r.margin, r.rules, new Date(r.openedAt).toISOString(), new Date(r.closedAt).toISOString(), r.entry, r.exit, r.reason, r.hours, (r.net * 100).toFixed(4)].join(','));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([[head, ...lines].join('\n')], { type: 'text/csv' }));
  a.download = 'pilot-crypto-istoric.csv'; a.click();
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
render();
refresh();
setInterval(refresh, 60000);
