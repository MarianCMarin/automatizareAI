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
        h1, m5, closed, lastClosed: closed[closed.length - 1],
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
  if (e.type === 'opened') notify(`${WORD[e.pos.side]} ${e.pos.sym}`, `Intrare ${fmt(e.pos.entry)} · stop ${fmt(e.pos.stop)} · x${e.pos.leverage} (simulare)`);
  if (e.type === 'partial') notify(`Profit parțial ${e.sym}`, `Jumătate închisă la ${fmt(e.price)}, stopul e acum la intrare.`);
  if (e.type === 'closed') notify(`Închis ${e.rec.sym} ${WORD[e.rec.side]}`, `${e.rec.reason}: ${pct(e.rec.net)} pe marjă`);
}

// ---------- formatare ----------
const fmt = x => x == null ? '–' : x >= 1000 ? x.toLocaleString('ro-RO', { maximumFractionDigits: 1 }) : x >= 1 ? x.toFixed(3) : x.toFixed(5);
const pct = (x, d = 2) => (x >= 0 ? '+' : '') + (x * 100).toFixed(d) + '%';
const usd = x => (x >= 0 ? '+' : '') + x.toFixed(2) + ' USDT';
const time = ms => new Date(ms).toLocaleString('ro-RO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const hm = ms => new Date(ms).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
const cls = x => x > 0 ? 'up' : x < 0 ? 'down' : '';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NAMES = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', XRP: 'XRP' };
const COLORS = { BTC: '#f7931a', ETH: '#7b8cff', SOL: '#14f195', XRP: '#c9d1e3' };
const WORD = { LONG: 'CUMPĂRĂ', SHORT: 'VINDE' };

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
  return { rows, n: rows.length, wins, usdt, ci, ready: !!(ci && ci[0] > 0) };
}

// ---------- cele 8 citiri ----------
// Semnalul îl dau doar regulile pilotului (trend + RSI + MACD). Celelalte citiri arată contextul,
// ca să vezi dintr-o privire încotro înclină piața.
function readings(m) {
  const c = m.closed, closes = c.map(k => k.close), n = closes.length, price = m.price;
  const tail = (a, k) => a.slice(-k);
  const e200 = Pilot.ema(closes, 200), e50 = Pilot.ema(closes, 50);
  const rsiS = [], histS = [];
  for (let i = n - 30; i <= n; i++) {
    const sl = closes.slice(0, i);
    rsiS.push(Pilot.rsi(sl));
    const [l, s] = Pilot.macd(sl);
    histS.push(l - s);
  }
  const rsiNow = rsiS[rsiS.length - 1], hist = histS[histS.length - 1];
  const mom = closes[n - 1] / closes[n - 7] - 1;
  const m5c = m.m5.map(k => k.close);
  const move = price / m5c[Math.max(0, m5c.length - 13)] - 1;
  const lows = tail(c, 20).map(k => k.low), highs = tail(c, 20).map(k => k.high);
  const sup = Math.min(...lows), res = Math.max(...highs);
  const dSup = price / sup - 1, dRes = res / price - 1;
  const tiles = [
    { k: 'Trend · 1h', ic: '📈', v: price > e200 ? 'în sus ↑' : 'în jos ↓', dir: price > e200 ? 1 : -1, s: tail(closes, 48) },
    { k: 'EMA 50/200', ic: '〰️', v: e50 > e200 ? 'în sus ↑' : 'în jos ↓', dir: e50 > e200 ? 1 : -1, s: tail(Pilot.emaSeries(closes, 50), 48) },
    { k: 'Momentum 6h', ic: '⚡', v: pct(mom, 1), dir: mom > 0.003 ? 1 : mom < -0.003 ? -1 : 0, s: tail(closes, 7) },
    { k: 'RSI', ic: '◎', v: rsiNow.toFixed(0), dir: rsiNow > 55 ? 1 : rsiNow < 45 ? -1 : 0, s: rsiS },
    { k: 'MACD', ic: '⇅', v: hist > 0 ? 'peste semnal' : 'sub semnal', dir: hist > 0 ? 1 : -1, s: histS },
    { k: 'Mișcare în 1h', ic: '↕', v: pct(move, 2), dir: move > 0.001 ? 1 : move < -0.001 ? -1 : 0, s: tail(m5c, 13) },
    { k: 'Nivel dedesubt', ic: '⤓', v: `${fmt(sup)} · ${pct(-dSup, 1)}`, dir: dSup < 0.01 ? 1 : 0, s: lows },
    { k: 'Nivel deasupra', ic: '⤒', v: `${fmt(res)} · ${pct(dRes, 1)}`, dir: dRes < 0.01 ? -1 : 0, s: highs },
  ];
  const up = tiles.filter(t => t.dir > 0).length, down = tiles.filter(t => t.dir < 0).length;
  const lean = up > down ? 1 : down > up ? -1 : 0;
  return { tiles, up, down, lean, agree: Math.max(up, down), change24: price / closes[n - 24] - 1, spark24: tail(closes, 24) };
}

function spark(values, dir, w = 120, h = 30) {
  const v = values.filter(x => x != null && isFinite(x));
  if (v.length < 2) return '';
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((x, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(h - 3 - (x - lo) / span * (h - 6)).toFixed(1)}`).join(' ');
  const col = dir > 0 ? 'var(--up)' : dir < 0 ? 'var(--down)' : 'var(--wait)';
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}

// ---------- randare ----------
let tab = 'azi', sigSym = 'BTC';
function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== tab);
  $('#status').innerHTML = lastError
    ? `<span class="down">Fără date</span><br>${esc(lastError).slice(0, 40)}`
    : lastUpdate ? `<span class="live">Live</span> · ${esc(source)}<br>${new Date(lastUpdate).toLocaleTimeString('ro-RO')}` : 'Se încarcă…';
  if (tab === 'azi') renderAzi();
  if (tab === 'semnale') renderSemnale();
  if (tab === 'auto') renderAuto();
  if (tab === 'profil') renderProfil();
}

function planBox(side, candle) {
  const p = Pilot.plan(side, candle, S.settings.leverage);
  const rows = [2, 5].map(L => {
    const q = Pilot.plan(side, candle, L);
    return `<tr><td>x${L}</td><td class="down">${pct(q.stopLossOnMargin, 1)}</td><td>${fmt(q.liquidation)}</td></tr>`;
  }).join('');
  return `<div class="plan">
    <div class="grid3"><div><small>Intrare</small><b>${fmt(p.entry)}</b></div><div><small>Stop</small><b class="down">${fmt(p.stop)}</b></div><div><small>Parțial 0.75R</small><b class="up">${fmt(p.partial)}</b></div></div>
    <table><tr><th>Levier</th><th>Pierdere la stop (marjă)</th><th>Lichidare ≈</th></tr>${rows}</table>
  </div>`;
}

const ORB = {
  LONG: '<svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-7"/><path d="M15 8h5v5"/></svg>',
  SHORT: '<svg viewBox="0 0 24 24"><path d="M4 7l6 6 4-4 6 7"/><path d="M15 16h5v-5"/></svg>',
  WAIT: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
};

function hero(sym) {
  const m = market[sym], r = m.read, x = readings(m), side = r.side;
  const kind = side ? side.toLowerCase() : 'wait';
  const label = x.agree >= 7 ? 'puternic' : x.agree >= 5 ? 'mediu' : 'slab';
  const leanTxt = x.lean > 0 ? 'în sus' : x.lean < 0 ? 'în jos' : 'neutru';
  const validTo = m.lastClosed.time + 2 * HOUR;
  const pos = S.positions[sym];
  const sub = side
    ? `Semnal pilot · ${sym}/USDT · 1h · valabil până la ${hm(validTo)}`
    : `${sym}/USDT · piața înclină ${leanTxt} (${x.agree} din 8)`;
  let action = '';
  if (side) action = pos && pos.openedAt === m.lastClosed.time + HOUR
    ? `Auto-trade pe hârtie a intrat ${WORD[side]} la ${fmt(pos.entry)}, x${pos.leverage}.`
    : `Deschide ${WORD[side]} pe ${sym}, x${S.settings.leverage}, doar cu stop-loss.`;
  else if (pos) action = `Poziție ${WORD[pos.side]} deschisă pe hârtie: <span class="${cls(unrealized(pos, m.price))}">${pct(unrealized(pos, m.price))}</span>`;
  return `<div class="hero ${kind}">
    <div class="row1"><div class="orb">${ORB[side || 'WAIT']}</div>
      <div><div class="word">${side ? WORD[side] : 'AȘTEAPTĂ'}</div><div class="sub">${esc(sub)}</div></div></div>
    <div class="why">${esc(Pilot.explain(r))}</div>
    <div class="strength"><div class="lbl"><span>Forța semnalului</span><b>${label}</b></div>
      <div class="segbar">${Array.from({ length: 8 }, (_, i) => `<i class="${i < x.agree ? 'on' : ''}"></i>`).join('')}</div></div>
    ${action ? `<div class="action">${action}</div>` : ''}
    ${side ? planBox(side, m.lastClosed) : ''}
  </div>`;
}

function renderSemnale() {
  const chips = SYMBOLS.map(s => {
    const sd = market[s] && market[s].read.side;
    return `<button data-sym="${s}" class="${s === sigSym ? 'on' : ''}">${s}${sd ? `<span class="dot ${sd.toLowerCase()}"></span>` : ''}</button>`;
  }).join('');
  const m = market[sigSym];
  if (!m) { $('#semnale').innerHTML = `<div class="chips">${chips}</div><p class="muted">Se încarcă cotațiile…</p>`; return; }
  const x = readings(m);
  const tiles = x.tiles.map(t => `<div class="tile ${t.dir > 0 ? 'up' : t.dir < 0 ? 'down' : ''}">
      <div class="t"><span class="ic">${t.ic}</span>${esc(t.k)}</div><div class="v">${esc(t.v)}</div>${spark(t.s, t.dir)}</div>`).join('');
  $('#semnale').innerHTML = `<div class="chips">${chips}</div>
    <div class="card" style="display:flex;justify-content:space-between;align-items:baseline;padding:10px 14px">
      <span><b>${NAMES[sigSym]}</b> <small class="muted">${sigSym}/USDT</small></span>
      <span><b style="font-size:20px">${fmt(m.price)}</b> <small class="${cls(x.change24)}">${pct(x.change24)} 24h</small></span></div>
    ${hero(sigSym)}
    <button class="btn" data-act="refresh">Actualizează semnalul</button>
    <h3>Citiri · cotații reale <small>${x.agree} din 8 ${x.lean > 0 ? 'în sus' : x.lean < 0 ? 'în jos' : ''}</small></h3>
    <div class="tiles">${tiles}</div>
    <p class="note">Semnalul vine doar din regulile pilotului tău (${P.RULES_VERSION}): trend EMA200, revenire RSI 40/60 și confirmare MACD, pe lumânări de 1 oră. Celelalte citiri arată contextul. Nicio strategie nu e încă confirmată pe profit după comisioane.</p>`;
}

function renderAzi() {
  const now = new Date(), day0 = new Date(now).setHours(0, 0, 0, 0);
  const ready = SYMBOLS.filter(s => market[s]);
  if (!ready.length) { $('#aziDyn').innerHTML = '<p class="muted">Se încarcă cotațiile…</p>'; return; }
  const rows = ready.map(s => ({ s, m: market[s], x: readings(market[s]) }))
    .sort((a, b) => (!!b.m.read.side - !!a.m.read.side) || (b.x.agree - a.x.agree));
  const active = rows.filter(r => r.m.read.side);
  const downs = rows.filter(r => r.x.lean < 0).length, ups = rows.filter(r => r.x.lean > 0).length;
  const head = active.length
    ? `${active.length === 1 ? 'Un semnal activ' : active.length + ' semnale active'}: ${active.map(r => `${WORD[r.m.read.side]} ${r.s}`).join(', ')}`
    : `Niciun semnal acum. ${downs > ups ? `Piața înclină în jos pe ${downs} din ${rows.length} monede.` : ups > downs ? `Piața înclină în sus pe ${ups} din ${rows.length} monede.` : 'Piața e mixtă.'}`;
  const todayClosed = S.log.filter(r => r.closedAt >= day0);
  const todayUsd = todayClosed.reduce((a, r) => a + r.net * r.margin, 0);
  const marks = [...todayClosed.map(r => ({ t: r.closedAt, c: r.net >= 0 ? 'var(--up)' : 'var(--down)' })),
    ...Object.values(S.positions).filter(p => p.openedAt >= day0).map(p => ({ t: p.openedAt, c: 'var(--gold)' }))];
  const at = t => ((t - day0) / 864e5 * 100).toFixed(2) + '%';
  $('#aziDyn').innerHTML = `
    <div class="today">
      <div class="date">${now.toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      <div class="head">${esc(head)}</div>
      <div class="timeline"><div class="track"></div>${marks.map(k => `<i class="mk" style="left:${at(k.t)};background:${k.c}"></i>`).join('')}<div class="now" style="left:${at(Date.now())}"></div></div>
      <div class="timeline labels" style="height:auto"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
    </div>
    <div class="kpis" style="margin-top:12px">
      <div><small>Poziții deschise</small><b>${Object.keys(S.positions).length}</b></div>
      <div><small>Închise azi</small><b>${todayClosed.length}</b></div>
      <div><small>Rezultat azi</small><b class="${cls(todayUsd)}">${todayClosed.length ? usd(todayUsd) : '–'}</b></div>
    </div>
    <h3>Cele mai bune perechi acum <small>după forța semnalului</small></h3>
    <div class="card" style="padding:4px 12px">${rows.map(({ s, m, x }) => {
      const sd = m.read.side, lean = sd || (x.lean > 0 ? 'LONG' : x.lean < 0 ? 'SHORT' : null);
      return `<div class="pair" data-goto="${s}">
        <div class="coin" style="background:${COLORS[s]}22;color:${COLORS[s]}">${s[0]}</div>
        <div class="nm"><b>${s}/USDT</b><small>${sd ? WORD[sd] + ' acum' : `${x.agree} din 8 ${x.lean > 0 ? 'în sus' : x.lean < 0 ? 'în jos' : ''}`}</small></div>
        ${spark(x.spark24, x.change24)}
        <div class="ch"><div>${fmt(m.price)}</div><small class="${cls(x.change24)}">${pct(x.change24)}</small></div>
        </div>`;
    }).join('')}</div>`;
  if (!$('#tvEvents').childElementCount) {
    embed('#tvEvents', 'events', { colorTheme: 'dark', isTransparent: true, width: '100%', height: '100%', locale: 'ro', importanceFilter: '0,1', countryFilter: 'us,eu' });
    embed('#tvNews', 'timeline', { feedMode: 'market', market: 'crypto', colorTheme: 'dark', isTransparent: true, displayMode: 'regular', width: '100%', height: '100%', locale: 'ro' });
  }
}

function verdict(st) {
  const L = S.settings.leverage;
  if (st.n < P.MIN_TRADES_VERDICT) return `<div class="verdict"><b>Verdict: încă nu se poate spune</b><div class="bar"><i style="width:${st.n / P.MIN_TRADES_VERDICT * 100}%"></i></div><small>${st.n} din ${P.MIN_TRADES_VERDICT} tranzacții minime pentru testul Monte Carlo (ținta de încredere: ${P.TARGET_TRADES}).</small></div>`;
  const [lo, hi] = st.ci;
  return st.ready
    ? `<div class="verdict ok"><b>Avantaj confirmat (Monte Carlo 90%, cu comisioane)</b><small>${pct(lo * L)} … ${pct(hi * L)} pe tranzacție la x${L}. ${st.n < P.TARGET_TRADES ? `Încă sub ținta de ${P.TARGET_TRADES} tranzacții.` : ''}</small></div>`
    : `<div class="verdict"><b>Încă nu e sigur că nu e noroc</b><small>Interval 90%: ${pct(lo * L)} … ${pct(hi * L)} pe tranzacție la x${L}. Zero e încă în interval.</small></div>`;
}

function renderAuto() {
  const st = stats(), s = S.settings;
  const open = Object.values(S.positions);
  const openHtml = open.length ? open.map(pos => {
    const price = market[pos.sym] ? market[pos.sym].price : pos.entry;
    const u = unrealized(pos, price);
    return `<div class="card"><div style="display:flex;gap:10px;align-items:center">
        <div class="coin" style="background:${COLORS[pos.sym]}22;color:${COLORS[pos.sym]}">${pos.sym[0]}</div>
        <div style="flex:1"><b>${pos.sym}</b> <span class="lean ${pos.side.toLowerCase()}">${WORD[pos.side]} x${pos.leverage}</span></div>
        <b class="${cls(u)}">${pct(u)}</b></div>
      <div class="grid3" style="margin-top:10px"><div><small>Intrare</small><b>${fmt(pos.entry)}</b></div><div><small>Acum</small><b>${fmt(price)}</b></div><div><small>Stop</small><b>${fmt(pos.stop)}</b></div></div>
      <small class="muted">${pos.partialTaken ? 'Parțial luat · stop la breakeven/trailing' : 'Aștept profitul parțial la ' + fmt(pos.entry + (pos.side === 'LONG' ? 1 : -1) * P.PARTIAL_R * pos.risk)} · ${time(pos.openedAt)} · ${usd(u * pos.margin)}</small></div>`;
  }).join('') : '<p class="muted">Nicio poziție deschisă. Se deschide singură la următorul semnal.</p>';
  const logHtml = st.rows.slice().reverse().slice(0, 50).map(r =>
    `<tr><td>${r.sym}</td><td class="${r.side === 'LONG' ? 'up' : 'down'}">${r.side === 'LONG' ? 'CUMP' : 'VINDE'} x${r.leverage}</td><td>${esc(r.reason)}</td><td class="${cls(r.net)}">${pct(r.net, 1)}</td><td>${time(r.closedAt)}</td></tr>`).join('');
  const signals = SYMBOLS.filter(x => market[x] && market[x].read.side);
  const real = !st.ready
    ? `<div class="card lock"><div class="big">🔒</div><h2>Bani reali: încuiat</h2>
        <p>Regula proiectului tău: bani reali doar când auto-trade-ul pe hârtie arată avantaj confirmat de Monte Carlo, după comisioane, pe minimum ${P.MIN_TRADES_VERDICT} tranzacții. Atunci se descuie singur.</p></div>`
    : `<div class="verdict ok"><b>Pragul e atins.</b><small>Începi cu o sumă mică și plafonată, ca la testul de 10 USDT pe XRP.</small></div>` +
      (signals.length ? signals.map(sym => {
        const m = market[sym], p = Pilot.plan(m.read.side, m.lastClosed, s.leverage);
        const ticket = `${sym}USDT perpetual ${WORD[p.side]} x${s.leverage}\nIntrare ~${fmt(p.entry)}\nStop-loss ${fmt(p.stop)}\nProfit parțial 50% la ${fmt(p.partial)}, apoi stop la intrare`;
        return `<div class="card"><pre>${esc(ticket)}</pre><button class="btn" data-copy="${esc(ticket)}">Copiază ordinul</button></div>`;
      }).join('') : '<p class="muted">Niciun semnal acum. Aștept următorul.</p>');
  $('#auto').innerHTML = `
    <div class="card">
      <div class="switch" style="padding-top:0"><span><b>Auto-trade pe hârtie</b><small>Intră și iese singur la fiecare semnal, pe prețuri reale.</small></span><input id="autoSw" type="checkbox" ${s.auto ? 'checked' : ''}></div>
      <label class="f">Levier pentru pozițiile noi</label>
      <div class="seg" style="margin:0">${[2, 5].map(L => `<button data-lev="${L}" class="${s.leverage === L ? 'on' : ''}">x${L}</button>`).join('')}</div>
    </div>
    <div class="kpis">
      <div><small>Tranzacții</small><b>${st.n}</b></div>
      <div><small>Câștigătoare</small><b>${st.n ? Math.round(st.wins / st.n * 100) + '%' : '–'}</b></div>
      <div><small>Rezultat</small><b class="${cls(st.usdt)}">${st.n ? usd(st.usdt) : '–'}</b></div>
    </div>
    ${verdict(st)}
    <h3>Poziții deschise</h3>${openHtml}
    <h3>Istoric</h3>${logHtml ? `<div class="card" style="padding:6px 10px"><table><tr><th></th><th></th><th>Ieșire</th><th>Marjă</th><th>Închis</th></tr>${logHtml}</table></div>` : '<p class="muted">Încă nimic închis.</p>'}
    <h3>Bani reali</h3>${real}
    <a class="btn gold" href="https://www.pionex.com/" target="_blank" rel="noopener">Deschide Pionex (depuneri și ordine)</a>`;
}

function renderProfil() {
  const s = S.settings;
  $('#profil').innerHTML = `
    <div class="card">
      <label class="f" style="margin-top:0">Marjă virtuală pe tranzacție (USDT)</label>
      <input id="margin" type="number" min="10" step="10" value="${s.margin}">
      <div class="switch"><span><b>Notificări</b><small>La semnale, profit parțial și închideri, cât timp aplicația e deschisă sau în fundal.</small></span><input id="notif" type="checkbox" ${s.notify ? 'checked' : ''}></div>
      <button class="btn ghost" data-act="export">Exportă istoricul (CSV)</button>
      <button class="btn ghost danger" data-act="reset">Șterge simularea</button>
    </div>
    <div class="note"><b>Reguli:</b> ${P.RULES_VERSION}. Levier maxim x5: la x5, o mișcare de ~20% împotrivă lichidează, la x2 ~50%. Comision 0.05% pe parte, inclus. Simulare pornită ${time(S.startedAt)}.</div>
    <div class="note"><b>Banii stau în Pionex.</b> Depunerea o faci în aplicația Pionex. Ordinele directe din aplicația asta cer un server privat care ține cheia API (niciodată pe telefon sau pe GitHub) și funcții de futures pe care clientul tău Pionex încă nu le are. Le construim când pragul e atins.</div>`;
}

// ---------- grafic TradingView ----------
let chartSym = 'BTC', chartIv = '60';
function renderChart() {
  $('#chartTabs').innerHTML = SYMBOLS.map(s => `<button data-chart="${s}" class="${s === chartSym ? 'on' : ''}">${s}</button>`).join('');
  $('#chartIv').innerHTML = [['60', '1h'], ['240', '4h'], ['D', '1D']].map(([v, l]) => `<button data-iv="${v}" class="${v === chartIv ? 'on' : ''}">${l}</button>`).join('');
  embed('#tvChart', 'advanced-chart', {
    symbol: `BINANCE:${chartSym}USDT`, interval: chartIv, theme: 'dark', style: '1', locale: 'ro', timezone: 'Europe/Bucharest',
    autosize: true, hide_side_toolbar: true, allow_symbol_change: false, backgroundColor: 'rgba(7,11,20,1)',
    studies: [20, 50, 100, 200].map(length => ({ id: 'MAExp@tv-basicstudies', inputs: { length } })).concat(['RSI@tv-basicstudies', 'MACD@tv-basicstudies']),
  });
  embed('#tvTech', 'technical-analysis', {
    interval: chartIv === '60' ? '1h' : chartIv === '240' ? '4h' : '1D', width: '100%', height: 420, isTransparent: true,
    symbol: `BINANCE:${chartSym}USDT`, showIntervalTabs: true, displayMode: 'single', locale: 'ro', colorTheme: 'dark',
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
function go(t) { tab = t; render(); if (t === 'grafic' && !$('#tvChart').childElementCount) renderChart(); window.scrollTo(0, 0); }
document.addEventListener('click', async e => {
  const g = e.target.closest('[data-goto]');
  if (g) { sigSym = g.dataset.goto; go('semnale'); return; }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab) go(b.dataset.tab);
  if (b.dataset.sym) { sigSym = b.dataset.sym; render(); }
  if (b.dataset.chart) { chartSym = b.dataset.chart; renderChart(); }
  if (b.dataset.iv) { chartIv = b.dataset.iv; renderChart(); }
  if (b.dataset.lev) { S.settings.leverage = Math.min(P.MAX_LEVERAGE, +b.dataset.lev); save(); render(); }
  if (b.dataset.copy) { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copiat ✓'; } catch (_) {} }
  if (b.dataset.act === 'refresh') { b.textContent = 'Se actualizează…'; refresh(); }
  if (b.dataset.act === 'export') exportCsv();
  if (b.dataset.act === 'reset' && confirm('Ștergi toate pozițiile și istoricul simulării?')) { S = defaults(); save(); refresh(); }
});
document.addEventListener('change', async e => {
  if (e.target.id === 'margin') { S.settings.margin = Math.max(10, +e.target.value || 100); save(); }
  if (e.target.id === 'autoSw') { S.settings.auto = e.target.checked; save(); }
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
