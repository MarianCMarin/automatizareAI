// Crypto AI — semnale live, simulare x2/x5 și poarta spre bani reali.
// Toată logica de tranzacționare e în pilot.js (copie fidelă a pilotului bracket).
'use strict';
const { P } = Pilot;
const CORE = ['BTC', 'ETH', 'SOL', 'XRP'];
const NEW = ['BNB', 'DOGE', 'ADA', 'AVAX', 'LINK']; // adăugate 2026-12-29, încă în backtest
const SYMBOLS = CORE.concat(NEW);
const HOUR = 3600000;
const STORE = 'pilot-crypto-v1';

// Două piste separate, fiecare cu pozițiile și statistica ei.
// 1h e pista principală (singura care poate descuia banii reali); 15m e un experiment.
const TRACKS = {
  h1: { label: '1h', name: '1h · principal', iv: '1h', pionex: '60M', ms: HOUR, fine: '5m', finePionex: '5M', fineMs: 300000, real: true },
  m15: { label: '15m', name: '15m · experiment', iv: '15m', pionex: '15M', ms: 15 * 60000, fine: '1m', finePionex: '1M', fineMs: 60000, real: false },
};
const TRACK_IDS = Object.keys(TRACKS);

// ---------- stare ----------
const emptyTrack = () => ({ cursor: {}, positions: {}, log: [] });
const defaults = () => ({
  settings: { leverage: 5, margin: 100, auto: true, notify: false, feeRate: P.FEE_PER_SIDE, feeMaker: 0.0002, slip: 'baza', funding8h: 0.0001, balance: 100 },
  tracks: { h1: emptyTrack(), m15: emptyTrack() }, startedAt: Date.now(),
  rapid: { cursor: {}, open: {}, log: [] },
});
let S = load();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s && s.settings) {
      if (!s.tracks) { // versiunea 1 avea o singură pistă, cea de 1h
        s.tracks = { h1: { cursor: s.cursor || {}, positions: s.positions || {}, log: s.log || [] }, m15: emptyTrack() };
        delete s.cursor; delete s.positions; delete s.log;
      }
      return Object.assign(defaults(), s);
    }
  } catch (e) {}
  return defaults();
}
const save = () => localStorage.setItem(STORE, JSON.stringify(S));
const market = { h1: {}, m15: {} }; // pista -> simbol -> { candles, closed, read, lastClosed, price }
let source = null, lastUpdate = null, lastError = null;

// ---------- date de piață ----------
// Prima sursă e Pionex (aceeași ca pilotul); dacă browserul nu o poate citi, folosim datele publice Binance.
const PIONEX_IV = { '1d': '1D', '4h': '4H', '1h': '60M', '15m': '15M', '5m': '5M', '1m': '1M' };
const SOURCES = [
  {
    name: 'Pionex',
    url: (s, iv, n) => `https://api.pionex.com/api/v1/market/klines?symbol=${s}_USDT&interval=${PIONEX_IV[iv]}&limit=${n}`,
    parse: j => j.data.klines.map(k => ({ time: +k.time, open: +k.open, high: +k.high, low: +k.low, close: +k.close, volume: +k.volume || 0 })),
  },
  {
    name: 'Binance',
    url: (s, iv, n) => `https://data-api.binance.vision/api/v3/klines?symbol=${s}USDT&interval=${iv}&limit=${n}`,
    parse: j => j.map(k => ({ time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] || 0 })),
  },
  {
    name: 'Binance',
    url: (s, iv, n) => `https://api.binance.com/api/v3/klines?symbol=${s}USDT&interval=${iv}&limit=${n}`,
    parse: j => j.map(k => ({ time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] || 0 })),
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
      rows.src = src.name;
      return rows;
    } catch (e) { err = e; }
  }
  throw err;
}

// ---------- funding publicat (referință) ----------
// Pionex nu oferă în clientul public folosit aici rata de funding pentru futures. Ca referință citim rata publică
// Binance Futures (premiumIndex, fără cheie). Rata se notează pentru decontarea la care se aplică; dacă aplicația n-a
// citit-o la timp, simularea folosește rata presupusă din Profil și marchează funding-ul ca „estimat”.
let fundingAt = 0;
function fundingRate(sym, s) { const m = S.fundingSeen && S.fundingSeen[sym]; return m && m[s] != null ? m[s] : null; }
async function refreshFunding(now) {
  if (now - fundingAt < 5 * 60000) return;
  fundingAt = now;
  try {
    const r = await fetch('https://fapi.binance.com/fapi/v1/premiumIndex', { cache: 'no-store' });
    if (!r.ok) return;
    const all = await r.json();
    S.fundingSeen = S.fundingSeen || {};
    for (const x of all) {
      const sym = SYMBOLS.find(s => x.symbol === s + 'USDT'); if (!sym || !x.nextFundingTime) continue;
      const m = S.fundingSeen[sym] = S.fundingSeen[sym] || {};
      m[+x.nextFundingTime] = +x.lastFundingRate;
      Object.keys(m).sort((a, b) => a - b).slice(0, -12).forEach(k => delete m[k]);
    }
    S.fundingSrc = { name: 'Binance Futures (referință)', at: now };
  } catch (e) { /* fără funding live: rămâne rata presupusă */ }
}

// ---------- calitatea datelor ----------
// Semnal nou doar pe date complete și proaspete: ultima lumânare închisă trebuie să fie cea de dinainte de acum
// și nu trebuie să lipsească lumânări în istoricul folosit de indicatori (210 lumânări).
function dataCheck(closed, T, now) {
  if (closed.length < 210) return 'prea puțin istoric';
  const last = closed[closed.length - 1];
  if (now - (last.time + T.ms) > T.ms + 3 * 60000) return 'ultima lumânare închisă e veche';
  for (let i = closed.length - 209; i < closed.length; i++) if (closed[i].time - closed[i - 1].time !== T.ms) return 'lipsesc lumânări în istoric';
  return null;
}

// ---------- motorul de simulare ----------
// Reia fiecare lumânare închisă de la ultima verificare: întâi ieșirile pe lumânări fine
// (5m pentru pista de 1h, 1m pentru 15m; lumânarea mare dacă aplicația a stat închisă mult), apoi intrarea.
function path(big, fine, from, until) {
  const fineStart = fine.length ? fine[0].time : Infinity;
  const coarse = big.filter(k => k.time >= from && k.time < Math.min(fineStart, until));
  const f = fine.filter(k => k.time >= from && k.time < until);
  return coarse.concat(f);
}
// Pozițiile vechi (deschise înainte de modelul realist) se termină după regulile cu care au fost deschise.
function walkAny(pos, candles, events) { return pos.model === 'real' ? Pilot.walkReal(pos, candles, events, fundingRate) : Pilot.walk(pos, candles, events); }
function finish(rec, big, tid) {
  rec.track = tid; rec.src = big.src; rec.iv = TRACKS[tid].iv;
  rec.recovered = Date.now() - rec.closedAt > 2 * TRACKS[tid].ms; // închisă din istoric, nu în timp real
  return rec;
}
function replay(tid, sym, big, fine, now, events) {
  const T = TRACKS[tid], st = S.tracks[tid];
  const closed = big.filter(k => k.time + T.ms <= now);
  if (closed.length < 210) return;
  const ok = !dataCheck(closed, T, now);
  if (st.cursor[sym] == null) st.cursor[sym] = closed[closed.length - 1].time; // pornim de acum, fără semnale vechi
  for (let i = 0; i < closed.length; i++) {
    const c = closed[i];
    if (c.time <= st.cursor[sym]) continue;
    const closeTime = c.time + T.ms;
    let pos = st.positions[sym];
    if (pos) {
      const rec = walkAny(pos, path(big, fine, pos.checkedFrom, closeTime), events);
      if (rec) { st.log.push(finish(rec, big, tid)); delete st.positions[sym]; events.push({ type: 'closed', rec, tid }); pos = null; }
      else pos.checkedFrom = closeTime;
    }
    if (!pos && S.settings.auto && ok) {
      const r = Pilot.read(closed.slice(0, i + 1).map(k => k.close));
      if (r.side) {
        // Intrarea e la deschiderea lumânării următoare; dacă n-a început încă, reluăm la verificarea următoare.
        const next = big.find(k => k.time === closeTime);
        if (!next) break;
        const np = Pilot.openReal(sym, r.side, c, next, S.settings.leverage, S.settings.margin, Pilot.costs(S.settings));
        if (np) { np.track = tid; np.src = big.src; np.iv = T.iv; st.positions[sym] = np; events.push({ type: 'opened', pos: np, tid }); }
        else { events.push({ type: 'invalid', sym, side: r.side, tid }); (S.invalidAt = S.invalidAt || {})[tid + ':' + sym] = c.time; }
      }
    }
    st.cursor[sym] = c.time;
  }
  const pos = st.positions[sym];
  if (pos) {
    const rec = walkAny(pos, path(big, fine, pos.checkedFrom, Infinity), events);
    if (rec) { st.log.push(finish(rec, big, tid)); delete st.positions[sym]; events.push({ type: 'closed', rec, tid }); }
  }
  // Stopul urmărește prețul (trailing): anunțăm când s-a mutat cu cel puțin 0,25R față de ultimul anunț.
  const op = st.positions[sym];
  if (op && op.partialTaken) {
    const told = op.toldStop == null ? op.entry : op.toldStop;
    if (Math.abs(op.stop - told) >= 0.25 * op.risk) { op.toldStop = op.stop; events.push({ type: 'stopmove', pos: op, tid }); }
  }
}

// Lumânările fine se cer doar când e nevoie: poziție deschisă sau un semnal nou de la ultima verificare.
function needsFine(tid, sym, closed) {
  const st = S.tracks[tid];
  if (st.positions[sym]) return true;
  if (!S.settings.auto || st.cursor[sym] == null) return false;
  const closes = closed.map(k => k.close);
  for (let i = closed.length - 1; i >= 209 && closed[i].time > st.cursor[sym]; i--) {
    if (Pilot.read(closes.slice(0, i + 1)).side) return true;
  }
  return false;
}

async function refreshOne(tid, sym, now, events) {
  const T = TRACKS[tid];
  const big = await klines(sym, T.iv, 260);
  const closed = big.filter(k => k.time + T.ms <= now);
  const fine = needsFine(tid, sym, closed) ? await klines(sym, T.fine, 500) : [];
  const bad = dataCheck(closed, T, now);
  market[tid][sym] = {
    candles: big, closed, lastClosed: closed[closed.length - 1], src: big.src, fetchedAt: now, bad,
    read: bad ? { side: null, missing: true } : Pilot.read(closed.map(k => k.close)),
    price: (fine.length ? fine[fine.length - 1] : big[big.length - 1]).close,
  };
  replay(tid, sym, big, fine, now, events);
}

let busy = false;
async function refresh() {
  // Ecranul principal are datele lui și nu așteaptă pistele vechi.
  const pe = [];
  paperRefresh(pe).catch(() => { paperBusy = false; }).then(() => { pe.forEach(notifyEvent); if (tab === 'azi' || tab === 'rezultate') render(); });
  if (busy) return;
  busy = true;
  const now = Date.now(), events = [], errors = [];
  await refreshFunding(now);
  const jobs = [];
  for (const tid of TRACK_IDS) for (const sym of SYMBOLS) jobs.push([tid, sym]);
  // câte 6 cereri deodată, ca să nu lovim limitele surselor publice
  for (let i = 0; i < jobs.length; i += 6) {
    await Promise.all(jobs.slice(i, i + 6).map(([tid, sym]) => refreshOne(tid, sym, now, events).catch(e => errors.push(`${sym} ${TRACKS[tid].label}: ${e.message}`))));
  }
  lastError = errors.length === jobs.length ? errors[0] : null;
  if (!lastError) lastUpdate = now;
  busy = false;
  save();
  await Promise.all(Object.keys((S.rapid && S.rapid.open) || {}).map(sym => klines(sym, '1m', 40).then(r => { rapidFine[sym] = r; }).catch(() => {})));
  SYMBOLS.forEach(sym => { try { rapidStep(sym, events); } catch (e) {} });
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
const DIR = { LONG: 'LONG (Buy)', SHORT: 'SHORT (Sell)' };
function notifyEvent(e) {
  if (!e.type.startsWith('paper') && !S.settings.notifyOld) return; // semnalele vechi (v5, Rapid) nu mai anunță singure
  const tf = e.tid ? ` · ${TRACKS[e.tid].label}` : '';
  if (e.type === 'opened') { const p = e.pos, part = p.entry + (p.side === 'LONG' ? 1 : -1) * P.PARTIAL_R * p.risk;
    notify(`${LABEL[p.side]} ${p.sym} x${p.leverage}${tf}`, `Pe hârtie: intrare ${fmt(p.entry)} · stop-loss ${fmt(p.stop)} · jumătate la ${fmt(part)}`); }
  if (e.type === 'paperOpen') notify(`PE HÂRTIE · INTRĂ LONG ${e.x.sym} (futures)`, `Intrare ${fmt(e.x.entry)} · stop ${fmt(e.x.entry * (1 - e.x.riskFrac))}. Suma e în aplicație.`);
  if (e.type === 'paperClose') notify(`PE HÂRTIE · IEȘI din ${e.x.sym} (futures)`, `${e.x.reason} la ${fmt(e.x.exit)} · ${num(e.x.net / e.x.riskFrac)} R`);
  if (e.type === 'invalid') notify(`${LABEL.INVALID} ${e.sym}${tf}`, `Setup ${DIR[e.side]}, dar prețul de intrare era deja dincolo de stop. Nu intru.`);
  if (e.type === 'partial') notify(`ÎNCHIDE JUMĂTATE ${e.sym}`, `Prețul a atins ${fmt(e.price)}. Închide 50% și mută stop-loss-ul la intrare.`);
  if (e.type === 'stopmove') notify(`MUTĂ STOP-LOSS ${e.pos.sym}`, `Mută stop-loss-ul la ${fmt(e.pos.stop)} (urmărește prețul, profitul rămas e protejat).`);
  if (e.type === 'rapidOpen') { const p = e.pos; notify(`RAPID · EXPERIMENT: ${DIR[p.dir > 0 ? 'LONG' : 'SHORT']} ${p.sym} x${p.leverage}`, `Intrare ${fmt(p.entry)} · țintă ${fmt(p.tp)} · stop-loss ${fmt(p.sl)} · ieși cel târziu la ${new Date(p.openedAt + 15 * 60000).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })}`); }
  if (e.type === 'rapidClose') notify(`RAPID · EXPERIMENT: IEȘI din ${e.rec.sym}`, `Ieșire la ${fmt(e.rec.exit)} (${e.rec.reason}) · ${pct(e.rec.net)} pe marjă`);
  if (e.type === 'closed') notify(`IEȘI din ${e.rec.sym} ${DIR[e.rec.side]}${tf}`, `Ieșire la ${fmt(e.rec.exit)} (${e.rec.reason}) · ${pct(e.rec.net)} pe marjă`);
}

// Ce faci acum cu pozițiile deschise și ce s-a închis recent: aceleași reguli ca pilotul, ca instrucțiuni.
function actionBoard() {
  const open = TRACK_IDS.flatMap(tid => Object.values(S.tracks[tid].positions).map(p => ({ p, tid })));
  const recent = TRACK_IDS.flatMap(tid => S.tracks[tid].log.map(r => ({ r, tid }))).filter(x => Date.now() - x.r.closedAt < 6 * HOUR).sort((a, b) => b.r.closedAt - a.r.closedAt);
  if (!open.length && !recent.length) return '';
  const card = ({ p, tid }) => {
    const long = p.side === 'LONG', part = p.entry + (long ? 1 : -1) * P.PARTIAL_R * p.risk;
    const price = market[tid][p.sym] && market[tid][p.sym].price, live = price ? unrealized(p, price) : null;
    const todo = !p.partialTaken
      ? `<b>ȚINE poziția.</b> Stop-loss la <b class="neg">${fmt(p.stop)}</b>. Când prețul ajunge la <b class="pos">${fmt(part)}</b>, închizi jumătate.`
      : `<b>Jumătate luată.</b> Stop-loss-ul trebuie să fie la <b>${fmt(p.stop)}</b> ${p.stop === p.entry ? '(la intrare, nu mai poți pierde)' : `(${long ? 'urcă' : 'coboară'} după preț)`}. Restul îl ții până îl atinge.`;
    return `<div class="entry ${long ? 'long' : 'short'} act" data-pick="${tid}:${p.sym}">
      <div class="eh"><b>${long ? '⬆' : '⬇'} ${DIR[p.side]} ${p.sym} x${p.leverage}</b><span class="tag">${TRACKS[tid].label}${tid === 'h1' ? '' : ' · experiment'}</span></div>
      <div class="ep"><span>Intrare<br><b>${fmt(p.entry)}</b></span><span>Acum<br><b>${fmt(price)}</b></span><span>Pe marjă<br><b class="${live >= 0 ? 'pos' : 'neg'}">${live == null ? '–' : pct(live)}</b></span></div>
      <p class="todo">${todo}</p></div>`;
  };
  const done = ({ r, tid }) => `<div class="exit"><b>IEȘIT ${r.side === 'LONG' ? '⬆' : '⬇'} ${r.sym}</b> la ${fmt(r.exit)} · ${esc(r.reason)} · <b class="${r.net >= 0 ? 'pos' : 'neg'}">${pct(r.net)}</b> <small class="muted">${TRACKS[tid].label}, ${ago(r.closedAt)}</small></div>`;
  return `<div class="board"><h3>Reguli vechi v5 <small>${open.length} ${open.length === 1 ? 'poziție deschisă' : 'poziții deschise'}</small></h3>
    <p class="note"><b>Experiment pe hârtie, nu recomandare.</b> Regulile v5 au pierdut la test, după costuri. Ce urmezi e în <b>Azi</b>.</p>
    ${open.map(card).join('')}${recent.length ? `<div class="exits">${recent.slice(0, 4).map(done).join('')}</div>` : ''}</div>`;
}

// ---------- formatare ----------
const fmt = x => x == null ? '–' : (d => x.toLocaleString('ro-RO', { minimumFractionDigits: d, maximumFractionDigits: d }))(x >= 1000 ? 1 : x >= 1 ? 3 : 5);
const pct = (x, d = 2) => (x >= 0 ? '+' : '') + (x * 100).toFixed(d) + '%';
const usd = x => (x >= 0 ? '+' : '') + x.toFixed(2) + ' USDT';
const time = ms => new Date(ms).toLocaleString('ro-RO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const hm = ms => new Date(ms).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
const cls = x => x > 0 ? 'up' : x < 0 ? 'down' : '';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NAMES = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', XRP: 'XRP', BNB: 'BNB', DOGE: 'Dogecoin', ADA: 'Cardano', AVAX: 'Avalanche', LINK: 'Chainlink' };
const COLORS = { BTC: '#f7931a', ETH: '#7b8cff', SOL: '#14f195', XRP: '#c9d1e3', BNB: '#f3ba2f', DOGE: '#c2a633', ADA: '#3c8cff', AVAX: '#e84142', LINK: '#2a5ada' };
const allOpen = () => TRACK_IDS.flatMap(t => Object.values(S.tracks[t].positions));
const allLog = () => TRACK_IDS.flatMap(t => S.tracks[t].log);
const WORD = { LONG: 'CUMPĂRĂ', SHORT: 'VINDE' };
// Etapa 5: aceleași cinci etichete peste tot. Un SETUP e doar ce dau regulile pe lumânarea închisă, nu o recomandare.
const LABEL = { LONG: 'SETUP LONG', SHORT: 'SETUP SHORT', WAIT: 'AȘTEAPTĂ', INVALID: 'SETUP INVALIDAT', DATA: 'DATE INSUFICIENTE' };
function stateOf(tid, sym) {
  const m = market[tid][sym];
  if (!m || m.bad || !m.lastClosed || m.read.missing) return 'DATA';
  if (!m.read.side) return 'WAIT';
  return S.invalidAt && S.invalidAt[tid + ':' + sym] === m.lastClosed.time ? 'INVALID' : m.read.side;
}
const badge = st => `<span class="lbl-${st.toLowerCase()}">${LABEL[st]}</span>`;
// Dacă testul walk-forward a arătat că regulile de bază pierd pe lunile nevăzute, o spunem lângă fiecare setup.
const wfLoses = () => wfResult && wfResult.scen && wfResult.scen[wfResult.main] && wfResult.scen[wfResult.main].expRAll < 0;
const SLIP_NAME = { optimist: 'Optimist', baza: 'De bază', stresat: 'Stresat' };
const SLIP_TXT = {
  optimist: 'Optimist: 0,01% la fiecare ordin de piață, 0,02% la stop.',
  baza: 'De bază: 0,03% la fiecare ordin de piață, 0,06% la stop.',
  stresat: 'Stresat: 0,10% la fiecare ordin de piață, 0,20% la stop.',
};

function unrealized(pos, price) {
  if (pos.model === 'real') return Pilot.markReal(pos, price);
  const remaining = pos.partialTaken ? 1 - P.PARTIAL_FRACTION : 1;
  return pos.realizedNet + Pilot.netLeg(pos.side, pos.entry, price, remaining, pos.leverage);
}

// Statistica pe un cont simulat (stats.js): sold inițial din Profil, poziții simultane, capital disponibil.
// Intră doar tranzacțiile simulate cu execuție realistă; cele vechi rămân în istoric, dar nu în statistică.
const balance = () => S.settings.balance || 100;
function stats(tid = 'h1') {
  const rows = S.tracks[tid].log.filter(r => r.rules === P.RULES_VERSION && r.model === 'real').sort((a, b) => a.closedAt - b.closedAt);
  const pf = Stats.perf(rows, balance());
  const ci = Stats.blockBootstrapCI(pf.account.taken.slice().sort((a, b) => a.closedAt - b.closedAt).map(r => r.net / r.leverage));
  const gross = pf.account.taken.reduce((a, r) => a + (r.gross || 0) * r.margin, 0);
  return { ...pf, rows, ci, old: S.tracks[tid].log.length - rows.length, gross };
}

// ---------- cele 8 citiri ----------
// Semnalul îl dau doar regulile pilotului (trend + RSI + MACD). Celelalte citiri arată contextul,
// ca să vezi dintr-o privire încotro înclină piața.
function readings(m, tid = 'h1') {
  const T = TRACKS[tid], perHour = HOUR / T.ms;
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
  const move = price / closes[n - perHour] - 1;
  const momLabel = T.ms * 6 >= HOUR ? `${T.ms * 6 / HOUR}h` : `${T.ms * 6 / 60000}m`;
  const lows = tail(c, 20).map(k => k.low), highs = tail(c, 20).map(k => k.high);
  const sup = Math.min(...lows), res = Math.max(...highs);
  const dSup = price / sup - 1, dRes = res / price - 1;
  const tiles = [
    { k: `Trend · ${T.label}`, ic: '📈', v: price > e200 ? 'în sus ↑' : 'în jos ↓', dir: price > e200 ? 1 : -1, s: tail(closes, 48) },
    { k: 'EMA 50/200', ic: '〰️', v: e50 > e200 ? 'în sus ↑' : 'în jos ↓', dir: e50 > e200 ? 1 : -1, s: tail(Pilot.emaSeries(closes, 50), 48) },
    { k: `Momentum ${momLabel}`, ic: '⚡', v: pct(mom, 1), dir: mom > 0.003 ? 1 : mom < -0.003 ? -1 : 0, s: tail(closes, 7) },
    { k: 'RSI', ic: '◎', v: rsiNow.toFixed(0), dir: rsiNow > 55 ? 1 : rsiNow < 45 ? -1 : 0, s: rsiS },
    { k: 'MACD', ic: '⇅', v: hist > 0 ? 'peste semnal' : 'sub semnal', dir: hist > 0 ? 1 : -1, s: histS },
    { k: 'Mișcare în 1h', ic: '↕', v: pct(move, 2), dir: move > 0.001 ? 1 : move < -0.001 ? -1 : 0, s: tail(closes, perHour + 1).concat([price]) },
    { k: 'Nivel dedesubt', ic: '⤓', v: `${fmt(sup)} · ${pct(-dSup, 1)}`, dir: dSup < 0.01 ? 1 : 0, s: lows },
    { k: 'Nivel deasupra', ic: '⤒', v: `${fmt(res)} · ${pct(dRes, 1)}`, dir: dRes < 0.01 ? -1 : 0, s: highs },
  ];
  const up = tiles.filter(t => t.dir > 0).length, down = tiles.filter(t => t.dir < 0).length;
  const lean = up > down ? 1 : down > up ? -1 : 0;
  return { tiles, up, down, lean, agree: Math.max(up, down), change24: price / closes[n - 24 * perHour] - 1, spark24: tail(closes, 24 * perHour).filter((_, i, a) => (a.length - 1 - i) % perHour === 0) };
}

function spark(values, dir, w = 120, h = 30) {
  const v = values.filter(x => x != null && isFinite(x));
  if (v.length < 2) return '';
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((x, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(h - 3 - (x - lo) / span * (h - 6)).toFixed(1)}`).join(' ');
  const col = dir > 0 ? 'var(--up)' : dir < 0 ? 'var(--down)' : 'var(--wait)';
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}

// Sesiunile pieței (ore UTC aproximative): crypto merge non-stop, dar volumul vine în valuri.
function sessions(now = new Date()) {
  const h = now.getUTCHours(), out = [];
  if (h >= 0 && h < 9) out.push('Asia');
  if (h >= 7 && h < 16) out.push('Europa');
  if (h >= 13 && h < 22) out.push('SUA');
  return out.length ? out.join(' + ') : 'liniște (între sesiuni)';
}
// Următoarea verificare de semnal = închiderea lumânării în curs.
const nextCheck = tid => { const m = market[tid][sigSym]; return m ? m.lastClosed.time + 2 * TRACKS[tid].ms : null; };
// Toate numărătorile de pe pagină (Azi și Semnale pot exista în același timp).
function tickCountdown() {
  document.querySelectorAll('.cdnum').forEach(el => {
    const left = Math.max(0, +el.dataset.at - Date.now());
    const s = Math.floor(left / 1000);
    el.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    const btn = el.closest('.btn'), bar = btn && btn.querySelector('.cdbar');
    if (bar) bar.style.width = (100 - left / (+el.dataset.ms || TRACKS[sigTid].ms) * 100).toFixed(1) + '%';
    if (left === 0 && !busy && Date.now() - (lastUpdate || 0) > 15000) refresh();
  });
}
setInterval(tickCountdown, 1000);

// ---------- randare ----------
const ADV = ['semnale', 'piata', 'auto'];
let tab = 'azi', advTab = 'semnale', sigSym = 'BTC', sigTid = 'h1', autoTid = 'h1';
function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === (ADV.includes(tab) || tab === 'rezultate' ? 'profil' : tab)));
  $('#advSeg').hidden = !ADV.includes(tab);
  document.querySelectorAll('#advSeg button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== tab);
  $('#status').innerHTML = lastError
    ? `<span class="down">Fără date</span><br>${esc(lastError).slice(0, 40)}`
    : lastUpdate ? `<span class="live">Live</span> · ${esc(source)}<br>${new Date(lastUpdate).toLocaleTimeString('ro-RO')} · v${APP_VERSION}` : 'Se încarcă…';
  if (tab === 'azi') { renderMine(); renderAzi(); }
  if (tab === 'piata') { renderPiata(); tickCountdown(); }
  if (tab === 'rezultate') $('#rezultate').innerHTML = paperTrack();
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
    <small class="muted">Prețul de mai sus e închiderea lumânării de semnal. În simulare, intrarea se face la deschiderea lumânării următoare, cu slippage, deci poate diferi puțin. Pierderea la stop nu include slippage și funding.</small>
  </div>`;
}

const ORB = {
  LONG: '<svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-7"/><path d="M15 8h5v5"/></svg>',
  SHORT: '<svg viewBox="0 0 24 24"><path d="M4 7l6 6 4-4 6 7"/><path d="M15 16h5v-5"/></svg>',
  WAIT: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
};

// Sursa, prospețimea și intervalul datelor din care vine semnalul.
function dataLine(m, T) {
  const age = Date.now() - (m.fetchedAt || 0);
  const state = m.bad ? 'DATE INSUFICIENTE' : age < 3 * 60000 ? 'live' : 'întârziat';
  return `Date: ${esc(m.src || '–')} · actualizat ${m.fetchedAt ? new Date(m.fetchedAt).toLocaleTimeString('ro-RO') : '–'} · lumânări ${T.label} închise · ${state}${m.bad ? ' (' + esc(m.bad) + ')' : ''}`;
}
function hero(tid, sym) {
  if (market[tid][sym].bad) {
    const T = TRACKS[tid], m = market[tid][sym];
    return `<div class="hero wait"><div class="row1"><div class="orb">${ORB.WAIT}</div>
      <div><div class="word" style="font-size:24px">${LABEL.DATA}</div><div class="sub">${esc(sym)}/USDT · ${T.label}</div></div></div>
      <div class="why">Nu emit semnal nou pe date incomplete sau vechi: ${esc(m.bad)}. Reîncerc la următoarea actualizare.</div>
      <div class="dataline">${dataLine(m, T)}</div></div>`;
  }
  const T = TRACKS[tid], m = market[tid][sym], r = m.read, x = readings(m, tid), st = stateOf(tid, sym);
  const side = st === 'LONG' || st === 'SHORT' ? st : null;
  const kind = side ? side.toLowerCase() : 'wait';
  const label = x.agree >= 7 ? 'puternic' : x.agree >= 5 ? 'mediu' : 'slab';
  const leanTxt = x.lean > 0 ? 'în sus' : x.lean < 0 ? 'în jos' : 'neutru';
  const validTo = m.lastClosed.time + 2 * T.ms;
  const pos = S.tracks[tid].positions[sym];
  const sub = side
    ? `Setup după regulile ${P.RULES_VERSION.split('_')[0]} · ${sym}/USDT · ${T.label} · valabil până la ${hm(validTo)}`
    : `${sym}/USDT · ${T.label} · piața înclină ${leanTxt} (${x.agree} din 8)`;
  let action = '';
  if (side) action = pos && pos.openedAt === m.lastClosed.time + T.ms
    ? `Auto-trade pe hârtie a intrat ${WORD[side]} la ${fmt(pos.entry)}, x${pos.leverage}.`
    : !T.real ? 'Experiment 15m: doar pe hârtie, nu pentru bani reali.'
    : wfLoses() ? 'Doar pe hârtie. În testul walk-forward, regulile de bază au pierdut pe lunile nevăzute: setup-ul nu e o recomandare de intrare.'
    : `Setup, nu recomandare: dacă intri, doar cu stop-loss, x${S.settings.leverage} maxim. Nicio regulă nu e încă confirmată pe profit după costuri.`;
  else if (st === 'INVALID') action = `${LABEL.INVALID}: semnal ${WORD[r.side]}, dar lumânarea următoare a deschis deja dincolo de stop. Nu se intră.`;
  else if (pos) action = `Poziție ${WORD[pos.side]} deschisă pe hârtie: <span class="${cls(unrealized(pos, m.price))}">${pct(unrealized(pos, m.price))}</span>`;
  return `<div class="hero ${kind}">
    <div class="row1"><div class="orb">${ORB[side || 'WAIT']}</div>
      <div><div class="word" ${st === 'INVALID' ? 'style="font-size:26px"' : ''}>${LABEL[st]}</div><div class="sub">${esc(sub)}</div></div></div>
    <div class="why">${esc(Pilot.explain(r))}</div>
    <div class="strength"><div class="lbl"><span>Forța semnalului</span><b>${label}</b></div>
      <div class="segbar">${Array.from({ length: 8 }, (_, i) => `<i class="${i < x.agree ? 'on' : ''}"></i>`).join('')}</div></div>
    ${action ? `<div class="action">${action}</div>` : ''}
    ${side ? planBox(side, m.lastClosed) : ''}
    <div class="dataline">${dataLine(m, T)}</div>
  </div>`;
}

// ---------- semnale de intrare acum, pe toate monedele ----------
// Semnalul e cel al pilotului, pe ultima lumânare închisă; e valabil până se închide următoarea.
const lastSigCache = {};
function lastSignal(tid, sym) {
  const m = market[tid][sym]; if (!m || !m.lastClosed) return null;
  const key = tid + sym + m.lastClosed.time;
  if (key in lastSigCache) return lastSigCache[key];
  const c = m.closed.map(k => k.close); let found = null;
  for (let i = c.length - 2; i >= Math.max(210, c.length - 72); i--) {
    const r = Pilot.read(c.slice(0, i + 1));
    if (r.side) { found = { sym, tid, side: r.side, time: m.closed[i].time + TRACKS[tid].ms, price: c[i] }; break; }
  }
  return (lastSigCache[key] = found);
}
function ago(t) {
  const min = Math.round((Date.now() - t) / 60000);
  return min < 60 ? `acum ${min} min` : min < 1440 ? `acum ${Math.round(min / 60)} h` : `acum ${Math.round(min / 1440)} zile`;
}
function entryBoard() {
  const live = [];
  for (const tid of TRACK_IDS) for (const sym of SYMBOLS) {
    const m = market[tid][sym];
    const st = stateOf(tid, sym);
    if (st === 'LONG' || st === 'SHORT' || st === 'INVALID') live.push({ tid, sym, m, st, p: st === 'INVALID' ? null : Pilot.plan(m.read.side, m.lastClosed, S.settings.leverage) });
  }
  live.sort((a, b) => (a.tid === 'h1' ? 0 : 1) - (b.tid === 'h1' ? 0 : 1));
  const loaded = SYMBOLS.filter(s => market.h1[s]).length;
  if (!loaded) return '';
  const card = ({ tid, sym, m, p, st }) => {
    const long = m.read.side === 'LONG', until = m.lastClosed.time + 2 * TRACKS[tid].ms;
    return `<div class="entry ${st === 'INVALID' ? '' : long ? 'long' : 'short'}" data-pick="${tid}:${sym}">
      <div class="eh"><b>${st === 'INVALID' ? '✕' : long ? '⬆' : '⬇'} ${LABEL[st]} · ${sym}</b><span class="tag">${TRACKS[tid].label}${tid === 'h1' ? '' : ' · experiment'}</span></div>
      ${p ? `<div class="ep"><span>Intrare<br><b>${fmt(p.entry)}</b></span><span>Stop-loss<br><b class="neg">${fmt(p.stop)}</b></span><span>Profit parțial<br><b class="pos">${fmt(p.partial)}</b></span></div>` : ''}
      <small class="muted">Valabil până la ${new Date(until).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })} · atinge pentru detalii</small>
    </div>`;
  };
  if (live.length) return `<div class="board"><h3>Setup-uri acum <small>${live.length}</small></h3>${live.map(card).join('')}
    <p class="muted">Un setup înseamnă doar că regulile ${P.RULES_VERSION.split('_')[0]} s-au îndeplinit pe lumânarea închisă. ${wfLoses() ? 'În testul walk-forward aceste reguli au pierdut: nu sunt recomandări de intrare.' : 'Nu e o recomandare de intrare.'}</p></div>`;
  const last = TRACK_IDS.flatMap(tid => SYMBOLS.map(s => lastSignal(tid, s))).filter(Boolean).sort((a, b) => b.time - a.time);
  const l1 = last.find(x => x.tid === 'h1'), l15 = last.find(x => x.tid === 'm15');
  const line = (x, span) => x ? `<b>${LABEL[x.side]} ${x.sym}</b> pe ${TRACKS[x.tid].label}, ${ago(x.time)} (la ${fmt(x.price)})` : `niciunul în ultimele ${span}`;
  return `<div class="board none"><h3>Setup-uri acum</h3>
    <p><b>${LABEL.WAIT}</b>: niciun setup pe cele ${loaded} monede.</p>
    <p class="muted">Ultimul setup pe 1h: ${line(l1, '3 zile')}.<br>Ultimul pe 15m (experiment): ${line(l15, '18 ore')}.</p>
    <p class="muted">Verific la fiecare lumânare închisă. ${S.settings.notify ? 'Îți trimit notificare când apare unul.' : 'Pornește notificările din Profil ca să afli imediat.'}</p></div>`;
}
function renderSemnale() {
  const T = TRACKS[sigTid], mk = market[sigTid];
  const seg = `<div class="seg">${TRACK_IDS.map(t => `<button data-sigtid="${t}" class="${t === sigTid ? 'on' : ''}">${TRACKS[t].name}</button>`).join('')}</div>`;
  const chips = SYMBOLS.map(s => {
    const st0 = mk[s] ? stateOf(sigTid, s) : 'DATA', sd = st0 === 'LONG' || st0 === 'SHORT' ? st0 : null;
    return `<button data-sym="${s}" class="${s === sigSym ? 'on' : ''}">${s}${NEW.includes(s) ? '<sup>nou</sup>' : ''}${sd ? `<span class="dot ${sd.toLowerCase()}"></span>` : ''}</button>`;
  }).join('');
  const m = mk[sigSym];
  if (!m) { $('#semnale').innerHTML = `${actionBoard()}${entryBoard()}${seg}<div class="chips">${chips}</div><p class="muted">Se încarcă cotațiile…</p>`; return; }
  const x = readings(m, sigTid);
  const tiles = x.tiles.map(t => `<div class="tile ${t.dir > 0 ? 'up' : t.dir < 0 ? 'down' : ''}">
      <div class="t"><span class="ic">${t.ic}</span>${esc(t.k)}</div><div class="v">${esc(t.v)}</div>${spark(t.s, t.dir)}</div>`).join('');
  const at = nextCheck(sigTid);
  $('#semnale').innerHTML = `${actionBoard()}${entryBoard()}${seg}<div class="chips">${chips}</div>
    <div class="card" style="display:flex;justify-content:space-between;align-items:baseline;padding:10px 14px">
      <span><b>${NAMES[sigSym]}</b> <small class="muted">${sigSym}/USDT</small></span>
      <span><b style="font-size:20px">${fmt(m.price)}</b> <small class="${cls(x.change24)}">${pct(x.change24)} 24h</small></span></div>
    ${hero(sigTid, sigSym)}
    <button class="btn cd" data-act="refresh"><i class="cdbar"></i><span>Următorul semnal în <b class="cdnum" data-at="${at}">--:--</b></span></button>
    <div class="sessline">Sesiune acum: <b>${sessions()}</b> · verific la închiderea fiecărei lumânări de ${T.label}</div>
    <h3>Citiri · cotații reale <small>${x.agree} din 8 ${x.lean > 0 ? 'în sus' : x.lean < 0 ? 'în jos' : ''}</small></h3>
    <div class="tiles">${tiles}</div>
    <p class="note">Semnalul vine doar din regulile pilotului tău (${P.RULES_VERSION}): trend EMA200, revenire RSI 40/60 și confirmare MACD. ${T.real ? 'Pe 1h, ca în pilot.' : 'Pe 15m e un experiment: aceleași reguli, statistică separată, nu descuie niciodată banii reali.'} ${NEW.includes(sigSym) ? `${sigSym} e monedă nouă, încă în backtest.` : ''} Nicio strategie nu e încă confirmată pe profit după comisioane.</p>`;
  tickCountdown();
}

// ---------- direcția în următoarele 15 minute ----------
// Șase „voturi” de trend, toate pe lumânări închise: pe 15m prețul față de EMA20, EMA20 față de EMA50,
// RSI 14 peste/sub 50, histograma MACD; pe 1h prețul față de EMA50 și EMA20 față de EMA50.
// Scor +6..-6. SUS dacă scorul e cel puțin +4 (5 din 6 de acord), JOS dacă e cel mult -4, altfel nehotărât.
// Aceeași regulă se verifică pe istoricul încărcat: a ghicit lumânarea următoare și cât rămânea după comisioane.
const CMP_MIN = 4, CMP_FEE = 0.0005;
const sgn = x => x > 0 ? 1 : x < 0 ? -1 : 0;
function macdHist(c) {
  const e12 = emaFull(c, 12), e26 = emaFull(c, 26);
  const m = c.map((_, i) => e12[i] != null && e26[i] != null ? e12[i] - e26[i] : null);
  const m0 = m.findIndex(v => v != null); if (m0 < 0) return m.map(() => null);
  const sg = Pilot.emaSeries(m.slice(m0), 9);
  return c.map((_, i) => i - m0 >= 8 ? m[i] - sg[i - m0 - 8] : null);
}
// ---------- modul Rapid: 15 minute într-o poziție (EXPERIMENT) ----------
// Semnal la închiderea lumânării de 15m cu direcție clară (5 din 6 voturi). Intrare la deschiderea lumânării următoare
// (ordin de piață, cu slippage). Țintă (ordin limită) și stop-loss (ordin de piață, slippage dublu) la 0,6 × ATR14 de 15m
// de prețul de intrare. Ieșire în cel mult 15 minute: țintă, stop sau la închiderea lumânării (ordin de piață).
// Ordinea în lumânare se citește din lumânările de 1 minut când le avem; altfel presupunem stopul întâi (prudent).
// Dacă lumânarea deschide dincolo de stop, ieșirea e la deschidere. Comisioanele sunt pe notional, la intrare și ieșire.
const RAPID_K = 0.6;
function atrSeries(k, p = 14) {
  const out = new Array(k.length).fill(null); let a = null;
  for (let i = 1; i < k.length; i++) {
    const tr = Math.max(k[i].high - k[i].low, Math.abs(k[i].high - k[i - 1].close), Math.abs(k[i].low - k[i - 1].close));
    if (i < p) { a = (a || 0) + tr / p; if (i === p - 1) out[i] = a; } else { a = (a * (p - 1) + tr) / p; out[i] = a; }
  }
  return out;
}
function rapidPlan(next, dir, atrVal, c) {
  const entryTrigger = next.open, entry = Pilot.buyFill(dir, entryTrigger, c.slip), d = RAPID_K * atrVal;
  return { entryTrigger, entry, tp: entry + dir * d, sl: entry - dir * d, dir, costs: c, entryAt: next.time };
}
// bars = lumânările de 1m din fereastra de 15 minute (ordinea exactă) sau [lumânarea de 15m] (ordine necunoscută).
function rapidExit(pl, bars, L) {
  const dir = pl.dir, c = pl.costs || Pilot.costs(null);
  let trig = null, fill, reason;
  for (const k of bars) {
    if (dir > 0 ? k.open <= pl.sl : k.open >= pl.sl) { trig = k.open; reason = 'stop-loss (gap)'; break; }
    if (dir > 0 ? k.low <= pl.sl : k.high >= pl.sl) { trig = pl.sl; reason = 'stop-loss'; break; }
    if (dir > 0 ? k.high >= pl.tp : k.low <= pl.tp) { trig = pl.tp; fill = pl.tp; reason = 'țintă atinsă'; break; }
  }
  if (trig == null) { trig = bars[bars.length - 1].close; fill = Pilot.sellFill(dir, trig, c.slip); reason = 'timp expirat (15 min)'; }
  else if (fill == null) fill = Pilot.sellFill(dir, trig, c.slip * c.stopMult);
  const gross = dir * (fill / pl.entry - 1) * L;
  const exitFee = reason === 'țintă atinsă' && c.feeMaker != null ? c.feeMaker : c.fee; // ținta e ordin limită (maker)
  const fees = L * (c.fee + exitFee * fill / pl.entry);
  const slip = dir * (trig / pl.entryTrigger - 1) * L - gross;
  return { exitTrigger: trig, exit: fill, reason, gross, fees, slip, net: gross - fees, precise: bars.length > 1 };
}
function rapidMark(p, price) {
  const c = p.costs || Pilot.costs(null), fill = Pilot.sellFill(p.dir, price, c.slip);
  return p.dir * (fill / p.entry - 1) * p.leverage - c.fee * p.leverage * (1 + fill / p.entry);
}
function compassSeries(sym) {
  const a = market.m15[sym], b = market.h1[sym];
  if (!a || !b || a.closed.length < 60 || b.closed.length < 60) return null;
  const k15 = a.closed, c15 = k15.map(k => k.close), k1 = b.closed, c1 = k1.map(k => k.close);
  const e20 = emaFull(c15, 20), e50 = emaFull(c15, 50), r = rsiWilder(c15), h = macdHist(c15), atr = atrSeries(k15);
  const f20 = emaFull(c1, 20), f50 = emaFull(c1, 50);
  const at = i => {
    const end = k15[i].time + 15 * 60000;
    let j = -1; while (j + 1 < k1.length && k1[j + 1].time + HOUR <= end) j++;
    if (j < 50 || e50[i] == null || r[i] == null || h[i] == null || atr[i] == null) return null;
    const v = [sgn(c15[i] - e20[i]), sgn(e20[i] - e50[i]), sgn(r[i] - 50), sgn(h[i]), sgn(c1[j] - f50[j]), sgn(f20[j] - f50[j])];
    const score = v.reduce((x, y) => x + y, 0);
    return { score, votes: v, dir: score >= CMP_MIN ? 1 : score <= -CMP_MIN ? -1 : 0 };
  };
  return { k15, atr, at };
}
function compass(sym) {
  const cs = compassSeries(sym); if (!cs) return null;
  const { k15, atr, at } = cs, L = S.settings.leverage, c = Pilot.costs(S.settings), hist = [];
  let last = null;
  for (let i = 60; i < k15.length; i++) {
    const x = at(i); if (!x) continue;
    if (i === k15.length - 1) { last = { ...x, time: k15[i].time, price: k15[i].close }; break; }
    if (x.dir) { const t = rapidExit(rapidPlan(k15[i + 1], x.dir, atr[i], c), [k15[i + 1]], L); hist.push({ dir: x.dir, hit: t.net > 0, net: t.net }); }
  }
  return last && { ...last, hist, sr: srLevels(k15) };
}
// Simularea live a modului Rapid, pe lumânările de 15m închise, de la prima deschidere încoace.
const rapidFine = {}; // simbol -> lumânări de 1m, cerute doar pentru pozițiile Rapid deschise
function rapidStep(sym, events) {
  if (!S.rapid) S.rapid = { cursor: {}, open: {}, log: [] };
  const R = S.rapid, cs = compassSeries(sym); if (!cs) return;
  const { k15, atr, at } = cs, L = S.settings.leverage, all = market.m15[sym].candles, bad = market.m15[sym].bad;
  if (R.cursor[sym] == null) { R.cursor[sym] = k15[k15.length - 1].time; return; }
  for (let i = 1; i < k15.length; i++) {
    if (k15[i].time <= R.cursor[sym]) continue;
    const op = R.open[sym];
    if (op && op.model === 'real' && op.entryAt === k15[i].time) {
      const win = (rapidFine[sym] || []).filter(k => k.time >= op.entryAt && k.time < op.entryAt + 15 * 60000);
      const t = rapidExit(op, win.length === 15 ? win : [k15[i]], op.leverage);
      const rec = { model: 'real', sym, side: op.dir > 0 ? 'LONG' : 'SHORT', leverage: op.leverage, margin: op.margin, openedAt: op.entryAt, closedAt: k15[i].time + 15 * 60000,
        signalAt: op.signalAt, entryTrigger: op.entryTrigger, entry: op.entry, ...t, netUsdt: t.net * op.margin, costs: op.costs, src: market.m15[sym].src, iv: '15m',
        recovered: Date.now() - (k15[i].time + 15 * 60000) > 20 * 60000 };
      R.log.push(rec); delete R.open[sym]; if (!rec.recovered) events.push({ type: 'rapidClose', rec });
    } else if (op && (op.model !== 'real' || op.entryAt < k15[i].time)) delete R.open[sym]; // poziție din versiunea veche sau ratată: fără rezultat inventat
    const x = at(i);
    if (x && x.dir && !R.open[sym] && !bad) {
      const next = all.find(k => k.time === k15[i].time + 15 * 60000);
      if (!next) break; // intrarea e la deschiderea lumânării următoare: reluăm când începe
      const pl = rapidPlan(next, x.dir, atr[i], Pilot.costs(S.settings));
      R.open[sym] = { ...pl, model: 'real', sym, signalAt: k15[i].time, openedAt: next.time, leverage: L, margin: S.settings.margin };
      if (Date.now() - next.time < 15 * 60000) events.push({ type: 'rapidOpen', pos: R.open[sym] });
    }
    R.cursor[sym] = k15[i].time;
  }
}
function compassStats(list) {
  const all = list.flatMap(x => x.hist);
  if (!all.length) return null;
  const hits = all.filter(t => t.hit).length, sum = all.reduce((a, t) => a + t.net, 0);
  return { n: all.length, hit: hits / all.length, avg: sum / all.length, wins: all.filter(t => t.net > 0).length / all.length };
}
const cmpSeen = {};
function compassNotify(sym, x) {
  const key = sym + x.time;
  if (!S.settings.notifyOld || !x.dir || cmpSeen[sym] === key) return;
  const first = cmpSeen[sym] === undefined; cmpSeen[sym] = key;
  if (!first) notify(`${sym}: ${x.dir > 0 ? 'SUS ⬆' : 'JOS ⬇'} în următoarele 15 min`, `${Math.abs(x.score)} din 6 semnale de trend de acord · preț ${fmt(x.price)}`);
}
function rapidBoard() {
  const R = S.rapid || { open: {}, log: [] }, open = Object.values(R.open).filter(p => p.model === 'real'), log = R.log.filter(r => r.model === 'real');
  const st = Stats.perf(log.slice().sort((a, b) => a.closedAt - b.closedAt), balance());
  const card = p => {
    const long = p.dir > 0, price = market.m15[p.sym] && market.m15[p.sym].price, end = p.openedAt + 15 * 60000;
    const live = price ? rapidMark(p, price) : null;
    return `<div class="entry ${long ? 'long' : 'short'} act">
      <div class="eh"><b>${long ? '⬆' : '⬇'} ${DIR[long ? 'LONG' : 'SHORT']} ${p.sym} x${p.leverage}</b><span class="tag">ieși în <b class="cdnum" data-at="${end}" data-ms="${15 * 60000}">--:--</b></span></div>
      <div class="ep"><span>Intrare<br><b>${fmt(p.entry)}</b></span><span>Țintă<br><b class="pos">${fmt(p.tp)}</b></span><span>Stop-loss<br><b class="neg">${fmt(p.sl)}</b></span><span>Acum<br><b class="${live >= 0 ? 'pos' : 'neg'}">${live == null ? '–' : pct(live)}</b></span></div>
      <p class="todo">Pui ținta și stop-loss-ul în Pionex. Dacă nu se atinge niciunul, <b>ieși la ${new Date(end).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })}</b>.</p></div>`;
  };
  const last = log.slice(-3).reverse().map(r => `<div class="exit"><b>IEȘIT ${r.side === 'LONG' ? '⬆' : '⬇'} ${r.sym}</b> la ${fmt(r.exit)} · ${esc(r.reason)} · <b class="${r.net >= 0 ? 'pos' : 'neg'}">${pct(r.net)}</b> <small class="muted">${ago(r.closedAt)}</small></div>`).join('');
  return `<div class="rapid"><h4>⚡ Mod Rapid · EXPERIMENT · 15 min într-o poziție · pe hârtie</h4>
    <p class="muted">Direcția pe 15 minute a ghicit ~50% pe telefonul tău: nu e un avantaj demonstrat. Rezultatele includ comisioane și slippage (${esc(SLIP_NAME[Pilot.costs(S.settings).slipName])}).</p>
    ${open.length ? open.map(card).join('') : '<p class="muted">Nicio poziție Rapid deschisă. Se deschide singură la următoarea direcție clară (SUS sau JOS mai jos).</p>'}
    ${last ? `<div class="exits">${last}</div>` : ''}
    ${st.n < Stats.MIN_SAMPLE ? `<p class="warnline">EȘANTION INSUFICIENT — ${st.n} din ${Stats.MIN_SAMPLE} tranzacții. Nu se poate trage o concluzie.</p>` : ''}
    <div class="tiles3"><div><small>Net (${st.n} tranz.)</small><b class="${st.net >= 0 ? 'pos' : 'neg'}">${st.n ? usd(st.net) : '–'}</b></div><div><small>Medie / tranz.</small><b class="${(st.expUsdt || 0) >= 0 ? 'pos' : 'neg'}">${st.expUsdt == null ? '–' : usd(st.expUsdt)}</b></div><div><small>Profit factor</small><b>${num(st.pf)}</b></div></div>
    <div class="tiles3" style="margin-top:8px"><div><small>Scădere maximă</small><b class="neg">${st.n ? '−' + st.maxDD.toFixed(2) : '–'}</b></div><div><small>Serie pierderi</small><b>${st.lossStreak}</b></div><div><small>Câștigătoare</small><b>${st.winRate == null ? '–' : Math.round(st.winRate * 100) + '%'}</b></div></div>
  </div>`;
}
function renderCompass() {
  const list = SYMBOLS.map(s => ({ s, x: compass(s) })).filter(r => r.x);
  if (!list.length) return '<div class="card"><h3>Încotro în următoarele 15 min</h3><p class="muted">Se încarcă lumânările de 15m și 1h…</p></div>';
  list.forEach(r => compassNotify(r.s, r.x));
  list.sort((p, q) => Math.abs(q.x.score) - Math.abs(p.x.score));
  const st = compassStats(list.map(r => r.x));
  const next = list[0].x.time + 30 * 60000;
  const dots = v => v.map(d => `<i class="vd ${d > 0 ? 'u' : d < 0 ? 'd' : ''}"></i>`).join('');
  const row = ({ s, x }) => {
    const cls = x.dir > 0 ? 'up' : x.dir < 0 ? 'down' : 'flat';
    const word = x.dir > 0 ? '⬆ SUS' : x.dir < 0 ? '⬇ JOS' : 'nehotărât';
    const res = x.sr.res.sort((a, b) => a.avg - b.avg)[0], sup = x.sr.sup.sort((a, b) => b.avg - a.avg)[0];
    const mine = x.hist.length ? `${Math.round(x.hist.filter(t => t.hit).length / x.hist.length * 100)}% din ${x.hist.length}` : '–';
    return `<div class="cmp ${cls}" data-goto="${s}">
      <div class="l"><b>${s}</b><small>${fmt(x.price)}</small></div>
      <div class="m"><span class="w">${word}</span><span class="votes">${dots(x.votes)}</span></div>
      <div class="r"><small>${sup ? 'sup ' + fmt(sup.avg) : ''}</small><small>${res ? 'rez ' + fmt(res.avg) : ''}</small><small>pe plus ${mine}</small></div>
    </div>`;
  };
  const verdict = !st ? 'Încă nu sunt destule semnale în istoric ca să știm cum iese.'
    : `<b>Test pe ultimele ~2,5 zile</b>, cu regula Rapid (intrare la deschiderea lumânării următoare, ieșire în cel mult 15 min la țintă, stop sau timp; comisioane și slippage incluse; ordinea în lumânare nu se cunoaște, deci stopul e considerat primul): <b>${st.n}</b> tranzacții, <b>${Math.round(st.hit * 100)}%</b> pe plus după comisioane,
       în medie <b class="${st.avg >= 0 ? 'pos' : 'neg'}">${st.avg >= 0 ? '+' : ''}${(st.avg * 100).toFixed(2)}%</b> din marjă pe tranzacție la x${S.settings.leverage}.
       ${st.avg < 0 ? '<br><b>Iese pe minus după comisioane: nu pune bani pe ea.</b>' : st.n < 100 ? '<br>Iese pe plus, dar sunt prea puține tranzacții ca să fie sigur.' : '<br>Iese pe plus pe istoric; urmărește și rezultatul live de mai sus.'}`;
  return `<div class="card compass">
    <h3>Încotro în următoarele 15 min <small class="exp">EXPERIMENT</small></h3>
    <p class="muted" style="margin-top:-4px">Separat de regulile ${P.RULES_VERSION.split('_')[0]}: nu e testat walk-forward, nu intră în statistica principală și nu deblochează nimic.</p>
    <button class="btn cd"><i class="cdbar"></i><span>Următoarea citire în <b class="cdnum" data-at="${next}" data-ms="${15 * 60000}">--:--</b></span></button>
    ${rapidBoard()}
    ${list.map(row).join('')}
    <p class="note">Cele 6 buline: pe 15m prețul față de EMA20, EMA20 față de EMA50, RSI peste 50, MACD; pe 1h prețul față de EMA50 și EMA20 față de EMA50. Verde = în sus, roșu = în jos. SUS sau JOS apare doar când cel puțin 5 din 6 sunt de acord.</p>
    <p class="note">${verdict}</p>
  </div>`;
}
function renderPiata() {
  const now = new Date(), day0 = new Date(now).setHours(0, 0, 0, 0);
  const mk = market.h1, ready = SYMBOLS.filter(s => mk[s]);
  if (!ready.length) { $('#piataDyn').innerHTML = '<p class="muted">Se încarcă cotațiile…</p>'; return; }
  const rows = ready.map(s => ({ s, m: mk[s], x: readings(mk[s], 'h1') }))
    .sort((a, b) => (!!b.m.read.side - !!a.m.read.side) || (b.x.agree - a.x.agree));
  const active = rows.filter(r => ['LONG', 'SHORT'].includes(stateOf('h1', r.s)));
  const downs = rows.filter(r => r.x.lean < 0).length, ups = rows.filter(r => r.x.lean > 0).length;
  const head = active.length
    ? `${active.length === 1 ? 'Un setup activ' : active.length + ' setup-uri active'}: ${active.map(r => `${LABEL[r.m.read.side]} ${r.s}`).join(', ')}`
    : `${LABEL.WAIT}: niciun setup acum. ${downs > ups ? `Piața înclină în jos pe ${downs} din ${rows.length} monede.` : ups > downs ? `Piața înclină în sus pe ${ups} din ${rows.length} monede.` : 'Piața e mixtă.'}`;
  const todayClosed = allLog().filter(r => r.closedAt >= day0);
  const m15 = SYMBOLS.filter(s => market.m15[s] && market.m15[s].read.side);
  const todayUsd = todayClosed.reduce((a, r) => a + r.net * r.margin, 0);
  const marks = [...todayClosed.map(r => ({ t: r.closedAt, c: r.net >= 0 ? 'var(--up)' : 'var(--down)' })),
    ...allOpen().filter(p => p.openedAt >= day0).map(p => ({ t: p.openedAt, c: 'var(--gold)' }))];
  const at = t => ((t - day0) / 864e5 * 100).toFixed(2) + '%';
  $('#piataDyn').innerHTML = renderCompass() + `
    <div class="today">
      <div class="date">${now.toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      <div class="head">${esc(head)}</div>
      <div class="timeline"><div class="track"></div>${marks.map(k => `<i class="mk" style="left:${at(k.t)};background:${k.c}"></i>`).join('')}<div class="now" style="left:${at(Date.now())}"></div></div>
      ${m15.length ? `<div class="date" style="margin-top:8px">Experiment 15m: ${m15.map(s => `${LABEL[stateOf('m15', s)]} ${s}`).join(', ')}</div>` : ''}
      <div class="timeline labels" style="height:auto"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
    </div>
    <div class="kpis" style="margin-top:12px">
      <div><small>Poziții deschise</small><b>${allOpen().length}</b></div>
      <div><small>Închise azi</small><b>${todayClosed.length}</b></div>
      <div><small>Rezultat azi</small><b class="${cls(todayUsd)}">${todayClosed.length ? usd(todayUsd) : '–'}</b></div>
    </div>
    <h3>Cele mai bune perechi acum <small>1h · după forța semnalului</small></h3>
    <div class="card" style="padding:4px 12px">${rows.map(({ s, m, x }) => {
      const sd = m.read.side, lean = sd || (x.lean > 0 ? 'LONG' : x.lean < 0 ? 'SHORT' : null);
      return `<div class="pair" data-goto="${s}">
        <div class="coin" style="background:${COLORS[s]}22;color:${COLORS[s]}">${s[0]}</div>
        <div class="nm"><b>${s}/USDT${NEW.includes(s) ? ' <sup class="muted">nou</sup>' : ''}</b><small>${(st => st === 'WAIT' ? `${LABEL.WAIT} · ${x.agree} din 8 ${x.lean > 0 ? 'în sus' : x.lean < 0 ? 'în jos' : ''}` : badge(st))(stateOf('h1', s))}</small></div>
        ${spark(x.spark24, x.change24)}
        <div class="ch"><div>${fmt(m.price)}</div><small class="${cls(x.change24)}">${pct(x.change24)}</small></div>
        </div>`;
    }).join('')}</div>`;
  if (!$('#tvEvents').childElementCount) {
    embed('#tvEvents', 'events', { colorTheme: 'dark', isTransparent: true, width: '100%', height: '100%', locale: 'ro', importanceFilter: '0,1', countryFilter: 'us,eu' });
    embed('#tvNews', 'timeline', { feedMode: 'market', market: 'crypto', colorTheme: 'dark', isTransparent: true, displayMode: 'regular', width: '100%', height: '100%', locale: 'ro' });
  }
}

const num = (x, d = 2) => x == null ? '–' : x === Infinity ? '∞' : x.toFixed(d);
function sampleBanner(n) {
  if (n < Stats.MIN_SAMPLE) return `<div class="verdict warn"><b>EȘANTION INSUFICIENT — NU SE POATE TRAGE O CONCLUZIE</b><div class="bar"><i style="width:${n / Stats.MIN_SAMPLE * 100}%"></i></div><small>${n} din minimum ${Stats.MIN_SAMPLE} tranzacții. Orice cifră de mai jos e încă zgomot.</small></div>`;
  if (n < Stats.GOOD_SAMPLE) return `<div class="verdict"><b>Eșantion mic: ${n} tranzacții</b><small>Cifrele încep să spună ceva, dar sub ${Stats.GOOD_SAMPLE} tranzacții pot încă înșela.</small></div>`;
  return '';
}
// Cele trei cazuri ale intervalului: tot peste zero, tot sub zero, sau zero înăuntru.
function ciText(ci) {
  if (ci.lo > 0) return 'Intervalul e peste zero, dar nu e o dovadă: piața se poate schimba.';
  if (ci.hi < 0) return 'Tot intervalul e sub zero: pierderea nu se explică prin ghinion, regula pierde pe aceste date.';
  return 'Zero e în interval: rezultatul se poate explica prin noroc.';
}
// Monte Carlo pe blocuri: doar informativ. Nu deblochează nimic și nu e dovadă de profit.
function verdict(st) {
  if (!st.ci) return '';
  const L = S.settings.leverage;
  return `<div class="verdict"><b>Monte Carlo pe blocuri (informativ)</b><small>Interval 90% pentru media pe tranzacție: ${pct(st.ci.lo * L)} … ${pct(st.ci.hi * L)} din marjă la x${L} (${st.ci.iterations} reeșantionări, blocuri de ${st.ci.block} tranzacții consecutive). ${ciText(st.ci)}</small></div>`;
}
function perfPanel(st, label) {
  const a = st.account, coin = st.byCoin.map(c => `<tr><td>${c.key}</td><td>${c.n}</td><td class="${cls(c.net)}">${usd(c.net)}</td></tr>`).join('');
  const weeks = st.byWeek.map(w => `<tr><td>săpt. ${new Date(w.key).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' })}</td><td>${w.n}</td><td class="${cls(w.net)}">${usd(w.net)}</td></tr>`).join('');
  return `${sampleBanner(st.n)}
    <div class="card acct">
      <div class="acc-h"><span>Cont simulat ${esc(label)}</span><small>pe ${st.n} tranzacții</small></div>
      <div class="acc-big"><span>${a.start.toFixed(2)} USDT →</span> <b class="${cls(a.end - a.start)}">${a.end.toFixed(2)} USDT</b> <small class="${cls(a.end - a.start)}">${st.retOnStart == null ? '' : pct(st.retOnStart, 1)}</small></div>
      <div class="kpis k4">
        <div><small>Net</small><b class="${cls(st.net)}">${st.n ? usd(st.net) : '–'}</b></div>
        <div><small>Medie / tranzacție</small><b class="${cls(st.expUsdt)}">${st.expUsdt == null ? '–' : usd(st.expUsdt)}</b><small>${st.expR == null ? '' : num(st.expR) + ' R'}</small></div>
        <div><small>Profit factor</small><b>${num(st.pf)}</b></div>
        <div><small>Scădere maximă</small><b class="${st.maxDD ? 'down' : ''}">${st.n ? '−' + st.maxDD.toFixed(2) : '–'}</b><small>${st.n ? pct(-st.maxDDpct, 1) : ''}</small></div>
      </div>
      <table class="mini">
        <tr><td>Câștig mediu / pierdere medie</td><td><span class="up">${st.avgWin == null ? '–' : usd(st.avgWin)}</span> / <span class="down">${st.avgLoss == null ? '–' : usd(st.avgLoss)}</span></td></tr>
        <tr><td>Cea mai lungă serie de pierderi</td><td>${st.lossStreak}</td></tr>
        <tr><td>Tranzacții câștigătoare</td><td>${st.winRate == null ? '–' : Math.round(st.winRate * 100) + '%'} <small class="muted">(nu spune singur nimic)</small></td></tr>
        <tr><td>Randament pe marja folosită</td><td class="${cls(st.retOnMargin)}">${st.retOnMargin == null ? '–' : pct(st.retOnMargin)}</td></tr>
        <tr><td>Comisioane / slippage / funding</td><td>${usd(-st.fees)} / ${usd(-st.slip)} / ${usd(st.funding)}</td></tr>
        <tr><td>Poziții deodată (max) / în aceeași direcție</td><td>${a.maxConcurrent} / ${a.maxSameDir}</td></tr>
        <tr><td>Risc deschis maxim (până la stopuri)</td><td>${a.maxOpenRisk ? a.maxOpenRisk.toFixed(2) + ' USDT' : '–'}</td></tr>
        ${st.scaled ? `<tr><td>Micșorate: sold liber sub marja setată</td><td>${st.scaled}</td></tr>` : ''}
        ${st.skipped ? `<tr><td>Sărite: sold liber insuficient</td><td>${st.skipped}</td></tr>` : ''}
      </table>
      ${S.settings.margin > 0.25 * a.start ? `<p class="muted">Marja pe tranzacție (${S.settings.margin} USDT) e ${Math.round(S.settings.margin / a.start * 100)}% din soldul inițial. La x${S.settings.leverage}, câteva stopuri la rând îți iau o parte mare din cont: de aici vine scăderea maximă mare.</p>` : ''}
      ${a.maxSameDir >= 3 ? `<p class="muted">Ai avut ${a.maxSameDir} poziții deodată în aceeași direcție. Monedele crypto se mișcă de obicei împreună, deci riscul real e mai mare decât pare.</p>` : ''}
      ${coin ? `<details><summary>Pe monede</summary><table class="mini"><tr><th>Monedă</th><th>Tranz.</th><th>Net</th></tr>${coin}</table></details>` : ''}
      ${weeks ? `<details><summary>Pe săptămâni</summary><table class="mini"><tr><th>Perioadă</th><th>Tranz.</th><th>Net</th></tr>${weeks}</table></details>` : ''}
    </div>`;
}

// ---------- testarea walk-forward (Etapa 3) ----------
// Istoric lung pe 1h (36 de luni), cerut în pagini de câte 1000 de lumânări de la datele publice Binance (fără cheie).
// Regula se alege pe 90 de zile și se verifică pe următoarele 30, nevăzute; fereastra se mută cu 30 de zile.
// Contează doar perioadele de test, puse cap la cap. Rezultatul e salvat separat: nu atinge istoricul simulării.
const WF_KEY = 'pilot-crypto-wf', WF_MONTHS = 36;
const WF_SOURCES = [
  (s, from) => `https://data-api.binance.vision/api/v3/klines?symbol=${s}USDT&interval=1h&startTime=${from}&limit=1000`,
  (s, from) => `https://api.binance.com/api/v3/klines?symbol=${s}USDT&interval=1h&startTime=${from}&limit=1000`,
];
let wfState = { running: false, msg: '', err: null };
let wfResult = (() => { try { return JSON.parse(localStorage.getItem(WF_KEY)); } catch (e) { return null; } })();
// O pagină care eșuează (rețea, limită de cereri) se reîncearcă de 3 ori, cu pauză tot mai lungă.
async function fetchJsonRetry(url, tries = 3) {
  let err;
  for (let k = 0; k < tries; k++) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { err = e; await new Promise(res => setTimeout(res, 1500 * (k + 1))); }
  }
  throw err;
}
async function wfHistory(sym, from, until) {
  for (const url of WF_SOURCES) {
    try {
      const rows = [];
      for (let t = from; t < until;) {
        const page = (await fetchJsonRetry(url(sym, t))).map(k => ({ time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4] }));
        if (!page.length) break;
        rows.push(...page);
        t = page[page.length - 1].time + HOUR;
      }
      return rows.filter(k => k.time + HOUR <= until); // doar lumânări închise
    } catch (e) { /* încerc sursa următoare */ }
  }
  throw new Error('istoricul nu poate fi citit');
}
async function wfFunding(sym, from, until) {
  const rows = [];
  try {
    for (let t = from; t < until;) {
      const r = await fetch(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${sym}USDT&startTime=${t}&limit=1000`, { cache: 'no-store' });
      if (!r.ok) break;
      const page = await r.json();
      if (!page.length) break;
      rows.push(...page);
      t = +page[page.length - 1].fundingTime + 1;
      if (page.length < 1000) break;
    }
  } catch (e) { /* fără rate istorice: rămâne rata presupusă, marcată estimată */ }
  return WalkForward.fundingMap(rows);
}
async function runWalkForward() {
  if (wfState.running || oldState.running) return;
  wfState = { running: true, msg: 'Pornesc…', err: null }; render();
  const s = S.settings, until = Math.floor(Date.now() / HOUR) * HOUR, from = until - WF_MONTHS * 30 * WalkForward.DAY;
  // candidații: baza (v5) și variantele A–I (Etapa 4); fiecare schimbă o regulă, în afară de combinația H aprobată de Marian
  const CANDS = ['v5', ...WalkForward.VARIANTS.map(v => v.id)];
  const scen = Object.keys(Pilot.SLIPPAGE), trades = Object.fromEntries(scen.map(k => [k, Object.fromEntries(CANDS.map(c => [c, []]))]));
  const stratTrades = {}, stratInfo = {};
  const info = { coins: [], missing: [], fundingKnown: 0, fundingEst: 0, invalid: 0, openAtEnd: 0, first: Infinity, last: 0 };
  try {
    // o monedă al cărei istoric n-a putut fi citit se mai încearcă o dată la final
    const queue = SYMBOLS.map(sym => ({ sym, again: true }));
    while (queue.length) {
      const { sym, again } = queue.shift();
      wfState.msg = `Citesc istoricul ${sym} (${SYMBOLS.indexOf(sym) + 1}/${SYMBOLS.length})${again ? '' : ', a doua încercare'}…`; render();
      let K;
      try { K = await wfHistory(sym, from, until); } catch (e) { K = null; }
      if (!K || K.length < 24 * 150) { if (again) queue.push({ sym, again: false }); else info.missing.push(sym); continue; }
      const fm = await wfFunding(sym, from, until);
      wfState.msg = `Calculez semnalele ${sym}…`; render();
      await new Promise(r => setTimeout(r, 0));
      const sig = WalkForward.signals(K, HOUR);
      wfState.msg = `Testez variantele A–I pe ${sym}…`; render();
      await new Promise(r => setTimeout(r, 0));
      const vs = WalkForward.variantSignals(K, HOUR, sig);
      for (const k of scen) for (const c of CANDS) {
        const v = WalkForward.VARIANTS.find(x => x.id === c);
        const res = WalkForward.simulate(sym, K, vs[c], { ms: HOUR, leverage: s.leverage, margin: s.margin, costs: Pilot.costs({ ...s, slip: k }), cfg: v && v.cfg, variant: c, iv: v && v.tf4h ? '4h' : '1h', src: 'Binance (istoric)', funding: (x, t) => fm.has(t) ? fm.get(t) : null });
        trades[k][c].push(...res.trades);
        if (c === 'I' && k === Pilot.costs(s).slipName) info.unfilled = (info.unfilled || 0) + res.unfilled;
        if (c === 'v5' && k === Pilot.costs(s).slipName) { info.invalid += res.invalid; info.openAtEnd += res.openAtEnd; res.trades.forEach(r => { info.fundingKnown += r.fundingN - r.fundingEst; info.fundingEst += r.fundingEst; }); }
      }
      // Strategiile noi (ideile ChatGPT), pe 4h și pe 1 zi, separat: semnalele o dată, simularea pe fiecare scenariu de slippage.
      wfState.msg = `Testez strategiile noi pe ${sym}…`; render();
      await new Promise(r => setTimeout(r, 0));
      const fundList = [...fm.entries()].map(([t, r]) => ({ t, r }));
      for (const tf of Object.keys(Strategies.TF)) {
        const T = Strategies.TF[tf], ms = T.h * HOUR, bars = Strategies.aggregate(K, T.h);
        for (const st of Strategies.LIST) {
          if (st.only && st.only !== tf) continue;
          const cnt = ((stratInfo[tf] = stratInfo[tf] || {})[st.id] = stratInfo[tf][st.id] || { filtered: 0, kept: 0, events: 0, confirmed: 0 });
          const sig = st.sig(bars, ms, fundList, cnt);
          for (const k of scen) {
            const res = Strategies.simulate(sym, bars, ms, sig, { costs: Pilot.costs({ ...s, slip: k }), leverage: s.leverage, margin: s.margin, id: st.id, iv: tf, funding: (x, t) => fm.has(t) ? fm.get(t) : null });
            (((stratTrades[k] = stratTrades[k] || {})[tf] = stratTrades[k][tf] || {})[st.id] = stratTrades[k][tf][st.id] || []).push(...res.trades);
          }
        }
      }
      info.coins.push(sym); info.first = Math.min(info.first, K[0].time); info.last = Math.max(info.last, K[K.length - 1].time + HOUR);
    }
    if (!info.coins.length) throw new Error('Nu am putut citi istoricul pentru nicio monedă. Încearcă din nou mai târziu.');
    // ferestrele încep după cele 210 lumânări de încălzire ale indicatorilor
    const fs = WalkForward.folds(info.first + WalkForward.WF.CONTIGUOUS * HOUR, info.last);
    const out = { at: Date.now(), rules: P.RULES_VERSION, leverage: s.leverage, margin: s.margin, balance: balance(), main: Pilot.costs(s).slipName, info, wf: WalkForward.WF, scen: {} };
    for (const k of scen) {
      const wf = WalkForward.walkForward({ v5: trades[k].v5 }, 'v5', fs);
      const sm = WalkForward.summarize(wf, balance());
      delete sm.perf.account.taken; delete sm.perf.account.skipped; delete sm.perf.account.curve;
      // Etapa 4: fiecare variantă față de bază pe aceleași luni, plus alegerea walk-forward între toți candidații
      const cmp = WalkForward.compare(trades[k], 'v5', fs);
      Object.values(cmp).forEach(c => { if (c.ci) c.ci = { lo: c.ci.lo, hi: c.ci.hi }; });
      const swf = WalkForward.walkForward(trades[k], 'v5', fs), ss = WalkForward.summarize(swf, balance());
      const sel = { nAll: ss.nAll, expRAll: ss.expRAll, netAll: ss.netAll, ciR: ss.ciR, positiveFolds: ss.positiveFolds, foldsWithTrades: ss.foldsWithTrades,
        picks: swf.folds.map(f => ({ testFrom: f.testFrom, pick: f.pick, trainR: f.train.expR, testR: f.test.expR, testN: f.test.n, testNet: f.test.net })) };
      out.scen[k] = { ...sm, folds: wf.folds.map(f => ({ testFrom: f.testFrom, testTo: f.testTo, train: f.train, test: f.test, enough: f.enough, pick: f.pick })), cmp, sel };
    }
    // Criteriul fix: o variantă trece doar dacă rămâne pe plus și cu slippage stresat.
    for (const k of scen) for (const [id, c] of Object.entries(out.scen[k].cmp)) c.passesAll = c.passes && out.scen.stresat.cmp[id].expR > 0;
    out.strat = stratSummary(stratTrades, stratInfo, trades, scen, info, out.main);
    wfResult = out;
    try { localStorage.setItem(WF_KEY, JSON.stringify(out)); } catch (e) {}
    wfState = { running: false, msg: '', err: null };
  } catch (e) { wfState = { running: false, msg: '', err: e.message }; }
  render();
}
// ---------- verificarea pe anii vechi (2020 – începutul testului principal) ----------
// Aceleași strategii, aceleași reguli și același criteriu fix, pe o perioadă pe care n-a văzut-o niciun test de până acum.
// Perioada se termină exact unde începe istoricul testului principal (36 de luni), deci nu se suprapune cu el.
// Nimic nu se ajustează după rezultatul de aici: e doar confirmarea (sau infirmarea) celor văzute pe ultimii 3 ani.
const OLD_KEY = 'pilot-crypto-wf-old', OLD_FROM = Date.UTC(2020, 0, 1);
let oldState = { running: false, msg: '', err: null };
let oldResult = (() => { try { return JSON.parse(localStorage.getItem(OLD_KEY)); } catch (e) { return null; } })();
async function runOldPeriod() {
  if (oldState.running || wfState.running) return;
  oldState = { running: true, msg: 'Pornesc…', err: null }; render();
  const s = S.settings, until = Math.floor(Date.now() / HOUR) * HOUR - WF_MONTHS * 30 * WalkForward.DAY, from = OLD_FROM;
  const scen = Object.keys(Pilot.SLIPPAGE), trades = Object.fromEntries(scen.map(k => [k, { v5: [] }]));
  const stratTrades = {}, stratInfo = {};
  const info = { coins: [], missing: [], late: {}, first: Infinity, last: 0 };
  try {
    const queue = SYMBOLS.map(sym => ({ sym, again: true }));
    while (queue.length) {
      const { sym, again } = queue.shift();
      oldState.msg = `Citesc anii vechi ${sym} (${SYMBOLS.indexOf(sym) + 1}/${SYMBOLS.length})${again ? '' : ', a doua încercare'}…`; render();
      let K;
      try { K = await wfHistory(sym, from, until); } catch (e) { K = null; }
      if (!K) { if (again) queue.push({ sym, again: false }); else info.missing.push(sym); continue; }
      if (K.length < 24 * 200) { info.missing.push(sym); continue; } // moneda nu exista încă pe Binance în perioada asta
      if (K[0].time > from + 30 * WalkForward.DAY) info.late[sym] = K[0].time;
      const fm = await wfFunding(sym, from, until);
      oldState.msg = `Testez ${sym} pe anii vechi…`; render();
      await new Promise(r => setTimeout(r, 0));
      const sig = WalkForward.signals(K, HOUR);
      for (const k of scen) trades[k].v5.push(...WalkForward.simulate(sym, K, sig, { ms: HOUR, leverage: s.leverage, margin: s.margin, costs: Pilot.costs({ ...s, slip: k }), variant: 'v5', iv: '1h', src: 'Binance (istoric)', funding: (x, t) => fm.has(t) ? fm.get(t) : null }).trades);
      const fundList = [...fm.entries()].map(([t, r]) => ({ t, r }));
      for (const tf of Object.keys(Strategies.TF)) {
        const T = Strategies.TF[tf], ms = T.h * HOUR, bars = Strategies.aggregate(K, T.h);
        for (const st of Strategies.LIST) {
          if (st.only && st.only !== tf) continue;
          const cnt = ((stratInfo[tf] = stratInfo[tf] || {})[st.id] = stratInfo[tf][st.id] || { filtered: 0, kept: 0, events: 0, confirmed: 0 });
          const ss = st.sig(bars, ms, fundList, cnt);
          for (const k of scen) {
            const res = Strategies.simulate(sym, bars, ms, ss, { costs: Pilot.costs({ ...s, slip: k }), leverage: s.leverage, margin: s.margin, id: st.id, iv: tf, funding: (x, t) => fm.has(t) ? fm.get(t) : null });
            (((stratTrades[k] = stratTrades[k] || {})[tf] = stratTrades[k][tf] || {})[st.id] = stratTrades[k][tf][st.id] || []).push(...res.trades);
          }
        }
      }
      info.coins.push(sym); info.first = Math.min(info.first, K[0].time); info.last = Math.max(info.last, K[K.length - 1].time + HOUR);
    }
    if (!info.coins.length) throw new Error('Nu am putut citi istoricul vechi pentru nicio monedă. Încearcă din nou mai târziu.');
    const main = Pilot.costs(s).slipName;
    oldResult = { at: Date.now(), rules: P.RULES_VERSION, leverage: s.leverage, margin: s.margin, main, info, wf: WalkForward.WF, from, until,
      strat: stratSummary(stratTrades, stratInfo, trades, scen, info, main) };
    try { localStorage.setItem(OLD_KEY, JSON.stringify(oldResult)); } catch (e) {}
    oldState = { running: false, msg: '', err: null };
  } catch (e) { oldState = { running: false, msg: '', err: e.message }; }
  render();
}
function oldPanel() {
  const d = t => new Date(t).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const until = Math.floor(Date.now() / HOUR) * HOUR - WF_MONTHS * 30 * WalkForward.DAY;
  const btn = `<button class="btn ghost" data-act="wfold" ${oldState.running || wfState.running ? 'disabled' : ''}>${oldState.running ? esc(oldState.msg) : oldResult ? 'Refă verificarea pe anii vechi' : 'Verifică pe anii vechi (2020 – ' + new Date(until).getFullYear() + ')'}</button>`;
  const intro = `<p class="note">Aceleași strategii noi, cu exact aceleași reguli și același criteriu, pe ${d(OLD_FROM)} – ${d(until)}: ani pe care niciun test de până acum nu i-a folosit. Dacă o strategie e bună, trebuie să rămână pe plus și aici. Nu ajustăm nimic după rezultat. Durează mai mult decât testul de sus (citește ~4 ani de istoric).</p>`;
  const err = oldState.err ? `<p class="note down">${esc(oldState.err)}</p>` : '';
  if (!oldResult) return intro + err + btn;
  const R = oldResult, i = R.info, name = id => (Strategies.LIST.find(x => x.id === id) || {}).name || id;
  // ambele perioade, una lângă alta
  const N = wfResult && wfResult.strat, rows = [];
  for (const tf of Object.keys(R.strat)) for (const id of Object.keys(R.strat[tf].cmp[R.main]).filter(x => x !== 'v5')) {
    const o = R.strat[tf].cmp[R.main][id], n = N && N[tf] && N[tf].cmp[wfResult.main] && N[tf].cmp[wfResult.main][id];
    const both = n && n.expR > 0 && o.expR > 0 && R.strat[tf].cmp.stresat[id].expR > 0 && N[tf].cmp.stresat[id].expR > 0;
    rows.push(`<tr><td><b>${esc(name(id))}</b> ${tf === '1d' ? '1 zi' : tf}</td><td class="${cls(n && n.expR)}">${n ? num(n.expR) + ' (' + n.n + ')' : '–'}</td><td class="${cls(o.expR)}">${num(o.expR)} (${o.n})</td><td>${both ? '<b class="up">da</b>' : '<span class="down">nu</span>'}</td></tr>`);
  }
  const late = Object.entries(i.late).map(([k, t]) => `${k} de la ${d(t)}`).join(', ');
  return `${intro}
    <div class="card" style="padding:6px 10px"><b>Ambele perioade, una lângă alta</b><table class="mini"><tr><th>Strategie</th><th>Ultimii 3 ani: R (n)</th><th>Anii vechi: R (n)</th><th>Pe plus în ambele, și stresat</th></tr>${rows.join('')}</table>
      <small class="muted">„Pe plus în ambele” e doar o primă privire. Contează verdictul cu criteriul fix de mai jos, pe anii vechi.</small></div>
    ${stratPanel(R, 'Anii vechi')}
    <p class="note">Date: Binance, lumânări de 1h, ${d(i.first)} – ${d(i.last)}, monede ${i.coins.join(', ')}${late ? ` (${late}, de când există pe Binance)` : ''}${i.missing.length ? `; fără istoric în perioada asta: ${i.missing.join(', ')}` : ''}. Levier x${R.leverage}, marjă ${R.margin} USDT, reguli de bază ${esc(R.rules)}. Rulat ${time(R.at)}.</p>
    ${err}${btn}`;
}

// Strategiile noi: fiecare interval (4h, 1 zi) are ferestrele lui (antrenare 180 / 365 de zile, test 30, pas 30).
// Baza v5 se măsoară pe aceleași luni de test. Același criteriu fix; în plus, detaliile cerute: long/short, costuri,
// risc, pe monede, pe ferestre și rezultatul fără cele mai bune 2 tranzacții.
function stratSummary(stratTrades, stratInfo, trades, scen, info, main) {
  const out = {}, D = WalkForward.DAY;
  const rOf = r => r.riskFrac > 0 ? r.net / r.riskFrac : 0;
  for (const tf of Object.keys(Strategies.TF)) {
    const T = Strategies.TF[tf];
    const fs = WalkForward.folds(info.first + T.warmDays * D, info.last, { TRAIN_DAYS: T.trainDays, TEST_DAYS: 30, STEP_DAYS: 30 });
    if (!fs.length || !stratTrades[main] || !stratTrades[main][tf]) continue;
    const res = { nFolds: fs.length, firstTest: fs[0].testFrom, trainDays: T.trainDays, cmp: {}, extra: {}, info: stratInfo[tf] };
    for (const k of scen) res.cmp[k] = WalkForward.compare({ v5: trades[k].v5, ...stratTrades[k][tf] }, 'v5', fs);
    for (const [id, c] of Object.entries(res.cmp[main])) { c.passesAll = c.passes && res.cmp.stresat[id].expR > 0; if (c.ci) c.ci = { lo: c.ci.lo, hi: c.ci.hi }; }
    for (const k of scen) if (k !== main) for (const c of Object.values(res.cmp[k])) delete c.ci;
    for (const id of Object.keys(stratTrades[main][tf])) {
      const rows = fs.flatMap(f => WalkForward.inTest(stratTrades[main][tf][id], f.testFrom, f.testTo)).sort((a, b) => a.closedAt - b.closedAt);
      const pf = Stats.perf(rows, 1e9), side = sd => { const x = rows.filter(r => r.side === sd); return { n: x.length, expR: WalkForward.expR(x), net: x.reduce((a, r) => a + r.netUsdt, 0) }; };
      const rs = rows.map(rOf).sort((a, b) => b - a), top2 = rs.slice(2);
      res.extra[id] = { n: rows.length, pf: pf.pf, maxDD: pf.maxDD, lossStreak: pf.lossStreak, fees: pf.fees, slip: pf.slip, funding: pf.funding,
        long: side('LONG'), short: side('SHORT'), byCoin: pf.byCoin.map(c => ({ key: c.key, n: c.n, net: c.net })),
        exTop2: top2.length ? top2.reduce((a, x) => a + x, 0) / top2.length : null, perFold: fs.map(f => WalkForward.inTest(stratTrades[main][tf][id], f.testFrom, f.testTo).length) };
    }
    out[tf] = res;
  }
  return out;
}
function stratPanel(R, label = 'Strategii noi') {
  if (!R.strat) return '<p class="note">Rezultatul salvat e dinaintea strategiilor noi. Apasă „Refă testul walk-forward”.</p>';
  const name = id => (Strategies.LIST.find(x => x.id === id) || {}).name || id;
  const ci = c => c.ci ? `${num(c.ci.lo)} … ${num(c.ci.hi)}` : '–';
  return Object.entries(R.strat).map(([tf, x]) => {
    const c = x.cmp[R.main], st = x.cmp.stresat, b = c.v5;
    const ids = Object.keys(c).filter(id => id !== 'v5');
    const pass = ids.filter(id => c[id].passesAll);
    const rows = ids.map(id => `<tr><td><b>${esc(name(id))}</b></td><td>${c[id].n}</td><td class="${cls(c[id].expR)}">${num(c[id].expR)}</td><td class="${cls(c[id].net)}">${usd(c[id].net)}</td><td>${ci(c[id])}</td><td class="${cls(st[id].expR)}">${num(st[id].expR)}</td><td>${c[id].passesAll ? '<b class="up">trece</b>' : '<span class="down">nu</span>'}</td></tr>`).join('');
    const det = ids.map(id => {
      const e = x.extra[id], inf = x.info && x.info[id];
      const coins = e.byCoin.sort((p, q) => q.net - p.net).map(k => `${k.key} ${usd(k.net)} (${k.n})`).join(' · ');
      return `<details><summary>${esc(name(id))} · detalii</summary><table class="mini">
        <tr><td>LONG / SHORT</td><td>${e.long.n} tr., ${num(e.long.expR)} R, ${usd(e.long.net)} / ${e.short.n} tr., ${num(e.short.expR)} R, ${usd(e.short.net)}</td></tr>
        <tr><td>Profit factor</td><td>${num(e.pf)}</td></tr>
        <tr><td>Scădere maximă / serie de pierderi</td><td>−${e.maxDD.toFixed(2)} USDT / ${e.lossStreak}</td></tr>
        <tr><td>Comisioane / slippage / funding</td><td>${usd(-e.fees)} / ${usd(-e.slip)} / ${usd(e.funding)}</td></tr>
        <tr><td>Medie fără cele mai bune 2 tranzacții</td><td class="${cls(e.exTop2)}">${num(e.exTop2)} R</td></tr>
        ${inf && (inf.kept || inf.filtered) ? `<tr><td>Spargeri eliminate de compresie</td><td>${inf.filtered} din ${inf.filtered + inf.kept}</td></tr>` : ''}
        ${inf && inf.events ? `<tr><td>Evenimente funding extrem / confirmate de preț</td><td>${inf.events} / ${inf.confirmed}</td></tr>` : ''}
        <tr><td>Tranzacții pe fiecare lună de test</td><td>${e.perFold.join(' · ')}</td></tr>
        <tr><td>Pe monede</td><td>${coins || '–'}</td></tr></table></details>`;
    }).join('');
    return `<h3>${esc(label)} · ${tf === '1d' ? '1 zi' : tf}</h3>
      <div class="verdict ${pass.length ? 'ok' : ''}"><b>${pass.length ? `${pass.map(name).join(', ')} ${pass.length === 1 ? 'trece' : 'trec'} criteriul fix.` : 'Niciuna nu trece criteriul fix.'}</b><small>${x.nFolds} luni de test (antrenare ${x.trainDays} de zile, test 30, pas 30), de la ${new Date(x.firstTest).toLocaleDateString('ro-RO')}. Baza v5 pe aceleași luni: ${b.n} tranzacții, ${num(b.expR)} R. ${pass.length ? 'Urmează confirmarea pe hârtie, live, câteva săptămâni; decizia despre bani reali e a ta.' : 'Rezultatul e „niciuna nu trece”: nu ajustăm pragurile până apare una pe plus.'}</small></div>
      <div class="card" style="padding:6px 10px"><table class="mini"><tr><th>Strategie</th><th>n</th><th>R medie</th><th>Net</th><th>MC 90% (R)</th><th>Stresat R</th><th></th></tr>${rows}</table>
      <small class="muted">Toate cu ordine de piață (taker) la intrare. Trece doar cu medie peste bază, tot intervalul peste zero, minimum ${R.wf.MIN_PASS_TRADES || 100} de tranzacții și pe plus cu slippage stresat.</small>${det}</div>`;
  }).join('');
}

// Etapa 4: fiecare variantă pe aceleași luni de test ca baza. „Trece” = medie peste bază, tot intervalul Monte Carlo
// peste zero și cel puțin 20 de tranzacții. Chiar și așa, schimbarea regulilor live e decizia lui Marian.
function variantsPanel(R, x) {
  if (!x.cmp) return '<p class="note">Rezultatul salvat e dinaintea variantelor. Apasă „Refă testul walk-forward” ca să vezi variantele.</p>';
  const V = WalkForward.VARIANTS, b = x.cmp.v5, n = x.folds.length;
  const ci = c => c.ci ? `${num(c.ci.lo)} … ${num(c.ci.hi)}` : '–';
  const row = (id, name, c) => `<tr><td><b>${id}</b></td><td>${esc(name)}</td><td>${c.n}</td><td class="${cls(c.expR)}">${num(c.expR)}</td><td class="${cls(c.net)}">${usd(c.net)}</td><td>${c.beatMonths == null ? '–' : c.beatMonths + '/' + n}</td><td>${ci(c)}</td><td>${c.beatMonths == null ? 'bază' : ok(c) ? '<b class="up">trece</b>' : '<span class="down">nu</span>'}</td></tr>`;
  const ok = c => c.passesAll != null ? c.passesAll : c.passes;
  const passed = V.filter(v => x.cmp[v.id] && ok(x.cmp[v.id]));
  const best = V.filter(v => x.cmp[v.id]).sort((p, q) => (x.cmp[q.id].expR ?? -9) - (x.cmp[p.id].expR ?? -9))[0];
  const verdictTxt = passed.length
    ? `<b>${passed.map(v => v.id).join(', ')} ${passed.length === 1 ? 'trece' : 'trec'} testul pe lunile nevăzute.</b><small>Cu ${V.length} variante testate deodată, una poate trece și din noroc. O variantă devine candidat doar dacă o confirmă și lunile următoare, pe hârtie. Schimbarea regulilor live e decizia ta: aplicația rămâne pe ${esc(R.rules)} până spui tu.</small>`
    : `<b>Nicio variantă nu trece.</b><small>Niciuna nu are, pe lunile nevăzute, o medie peste bază cu tot intervalul Monte Carlo peste zero. Cea mai bună medie: ${best ? `${best.id} (${esc(best.name)}), ${num(x.cmp[best.id].expR)} R` : '–'}, față de baza ${num(b.expR)} R. Nu există încă o regulă cu avantaj demonstrat după costuri.</small>`;
  const sel = x.sel, d = t => new Date(t).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' });
  const picks = sel.picks.map(f => `<tr><td>${d(f.testFrom)}</td><td><b>${f.pick === 'v5' ? 'bază' : f.pick}</b></td><td class="${cls(f.trainR)}">${num(f.trainR)}</td><td>${f.testN}</td><td class="${cls(f.testR)}">${num(f.testR)}</td><td class="${cls(f.testNet)}">${usd(f.testNet)}</td></tr>`).join('');
  return `<div class="verdict ${passed.length ? 'ok' : ''}">${verdictTxt}</div>
    <div class="card" style="padding:6px 10px"><table class="mini"><tr><th></th><th>Varianta</th><th>n</th><th>R medie</th><th>Net</th><th>Peste bază</th><th>MC 90% (R)</th><th></th></tr>
      ${row('–', 'Baza ' + R.rules.split('_')[0], b)}${V.map(v => x.cmp[v.id] ? row(v.id, v.name, x.cmp[v.id]) : '').join('')}</table>
      <small class="muted">Aceleași ${n} luni de test pentru toate, fiecare tranzacție cu marja de ${R.margin} USDT. „Peste bază” = în câte luni varianta a câștigat mai mult (sau a pierdut mai puțin) decât baza. Criteriul fix: trece doar cu medie peste bază, tot intervalul peste zero, minimum ${R.wf.MIN_PASS_TRADES || Stats.MIN_SAMPLE} tranzacții și medie pe plus și cu slippage stresat.${x.cmp.I && R.info.unfilled != null ? ` La I, ${R.info.unfilled} ordine limită nu s-au executat.` : ''}</small>
      <details><summary>Ce schimbă fiecare variantă</summary><table class="mini">${V.map(v => `<tr><td><b>${v.id}</b></td><td>${esc(v.name)}: ${esc(v.what)}</td></tr>`).join('')}</table></details></div>
    <div class="card" style="padding:6px 10px"><b>Alegerea walk-forward între bază și variante</b>
      <p class="muted" style="margin:4px 0">În fiecare lună de test se folosește candidatul cu cea mai bună medie în R pe cele 90 de zile dinainte (minimum ${R.wf.MIN_TRAIN_TRADES} tranzacții). Așa se vede dacă „alegerea celei mai bune” ar fi mers pe date nevăzute: ${sel.nAll} tranzacții, medie <b class="${cls(sel.expRAll)}">${num(sel.expRAll)} R</b>, net ${usd(sel.netAll)}, ${sel.positiveFolds} din ${sel.foldsWithTrades} luni pe plus${sel.ciR ? `, Monte Carlo ${num(sel.ciR.lo)} … ${num(sel.ciR.hi)} R. ${ciText(sel.ciR)}` : '.'}</p>
      <table class="mini"><tr><th>Luna din</th><th>Ales</th><th>Antr. R</th><th>Test n</th><th>Test R</th><th>Test net</th></tr>${picks}</table></div>`;
}
function wfPanel() {
  const btn = `<button class="btn ghost" data-act="wf" ${wfState.running ? 'disabled' : ''}>${wfState.running ? esc(wfState.msg) : wfResult ? 'Refă testul walk-forward' : `Rulează testul walk-forward (${WF_MONTHS} luni, 1h)`}</button>`;
  const intro = `<p class="note">Regula se alege pe 90 de zile și se verifică pe următoarele 30, pe care nu le-a văzut. Apoi fereastra se mută cu o lună. Contează doar lunile de test, puse cap la cap. Candidații sunt regulile de bază (${P.RULES_VERSION}) și variantele A–I (Etapa 4): fiecare schimbă o regulă, în afară de H, combinația A + G cerută de tine. Testul nu atinge istoricul simulării, nu schimbă regulile live și nu deblochează nimic.</p>`;
  const err = wfState.err ? `<p class="note down">${esc(wfState.err)}</p>` : '';
  if (!wfResult) return intro + err + btn;
  const R = wfResult, x = R.scen[R.main], p = x.perf, i = R.info;
  const d = t => new Date(t).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit', year: '2-digit' });
  const rows = x.folds.map(f => `<tr><td>${d(f.testFrom)}</td><td>${f.train.n}${f.enough ? '' : '*'}</td><td class="${cls(f.train.expR)}">${num(f.train.expR)}</td><td>${f.test.n}</td><td class="${cls(f.test.expR)}">${num(f.test.expR)}</td><td class="${cls(f.test.net)}">${usd(f.test.net)}</td></tr>`).join('');
  const other = Object.keys(R.scen).filter(k => k !== R.main).map(k => `${SLIP_NAME[k]}: ${num(R.scen[k].expRAll)} R, net ${usd(R.scen[k].netAll)}`).join(' · ');
  const kept = x.trainExpR != null && x.testExpR != null ? (x.trainExpR <= 0 ? 'Pe antrenare media nu era pozitivă: nu era niciun avantaj de păstrat.' : x.testExpR <= 0 ? 'Pe test media a ieșit negativă: avantajul de pe antrenare nu s-a păstrat.' : `Pe test s-a păstrat ${Math.round(x.testExpR / x.trainExpR * 100)}% din media de pe antrenare.`) : '';
  const ci = x.ciR ? `Monte Carlo pe blocuri (informativ), interval 90% pentru media pe tranzacție: ${num(x.ciR.lo)} … ${num(x.ciR.hi)} R. ${ciText(x.ciR)}` : '';
  return `${intro}
    ${i.missing.length ? `<div class="verdict warn"><b>Lipsește istoricul pentru ${i.missing.join(', ')}</b><small>Testul a rulat fără ${i.missing.length === 1 ? 'această monedă' : 'aceste monede'}, deci nu e comparabil exact cu un test pe toate cele ${SYMBOLS.length}. Apasă „Refă testul walk-forward” când ai semnal bun.</small></div>` : ''}
    <div class="verdict"><b>Rezultat doar pe perioadele nevăzute · ${x.nFolds} luni de test</b><small><strong>${x.nAll} tranzacții</strong> în lunile de test, fiecare cu marja de ${R.margin} USDT: medie <strong class="${cls(x.expRAll)}">${num(x.expRAll)} R</strong>, net ${usd(x.netAll)}${x.nAll < Stats.MIN_SAMPLE ? ' · EȘANTION INSUFICIENT' : x.nAll < Stats.GOOD_SAMPLE ? ' · eșantion mic' : ''}. ${x.positiveFolds} din ${x.foldsWithTrades} luni cu tranzacții au ieșit pe plus. Media în R: antrenare ${num(x.trainExpR)}, test ${num(x.testExpR)}. ${kept} ${ci}</small></div>
    <p class="note">Mai jos, aceleași luni de test într-un cont simulat cu soldul tău: o tranzacție nouă se face doar dacă mai e sold liber pentru marjă.</p>
    ${perfPanel(p, 'walk-forward · ' + SLIP_NAME[R.main].toLowerCase())}
    <div class="card" style="padding:6px 10px"><table class="mini"><tr><th>Luna de test din</th><th>Antr. n</th><th>Antr. R</th><th>Test n</th><th>Test R</th><th>Test net</th></tr>${rows}</table>
      ${x.insufficientFolds ? `<small class="muted">* sub ${R.wf.MIN_TRAIN_TRADES} tranzacții pe antrenare: alegerea nu are încredere, rămâne regula de bază.</small>` : ''}</div>
    <h3>Etapa 4 · variantele față de bază</h3>
    ${variantsPanel(R, x)}
    ${stratPanel(R)}
    <p class="note">Alte scenarii de slippage, pe aceleași luni de test (baza): ${other}.<br>
      Date: Binance, lumânări de 1h, ${d(i.first)} – ${d(i.last)}, monede ${i.coins.join(', ')}${i.missing.length ? ` (fără istoric: ${i.missing.join(', ')})` : ''}. Levier x${R.leverage}, marjă ${R.margin} USDT, sold ${R.balance} USDT, reguli ${esc(R.rules)}. Funding: ${i.fundingKnown} decontări cu rata istorică Binance Futures, ${i.fundingEst} presupuse. Setup-uri invalidate: ${i.invalid}. Rulat ${time(R.at)}.<br>
      <b>Limite:</b> ieșirile se verifică pe lumânări de 1h; când stopul și ținta sunt în aceeași lumânare, stopul e considerat primul (prudent). Prețurile sunt de la Binance spot, nu de la Pionex futures. Regulile v5 au fost alese înainte, pe date care se suprapun parțial cu acest istoric; doar lunile de după alegerea lor sunt cu adevărat nevăzute.</p>
    ${err}${btn}`;
}

// ---------- pista pe hârtie: Donchian 4h, doar LONG (paper.js) ----------
// Se recalculează de la data fixă de start, din lumânări Binance de 4h (aceeași sursă ca testul istoric).
// Se salvează separat: când a văzut aplicația fiecare intrare/ieșire și la ce preț, ca să comparăm simularea cu piața.
const PAPER_KEY = 'pilot-crypto-paper';
let paper = (() => { try { const x = JSON.parse(localStorage.getItem(PAPER_KEY)); if (x && x.coins) return x; } catch (e) {} return { coins: {}, seen: {}, fund: {}, mismatch: [], at: 0 }; })();
let paperBusy = false, paperErr = [];
async function paperBars(sym, now) {
  let err;
  for (const url of WF_SOURCES) {
    try {
      const rows = [];
      for (let t = Paper.FROM; t < now;) {
        const page = (await fetchJsonRetry(url(sym, t).replace('interval=1h', 'interval=4h'), 2)).map(k => ({ time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4] }));
        rows.push(...page);
        if (page.length < 1000) break;
        t = page[page.length - 1].time + Paper.MS;
      }
      if (!rows.length || now - rows[rows.length - 1].time > Paper.MS + 10 * 60000) throw new Error('date incomplete');
      return rows;
    } catch (e) { err = e; }
  }
  throw err;
}
async function paperRefresh(events) {
  const now = Date.now();
  if (paperBusy || (now - paper.at < 10 * 60000 && Math.floor(now / Paper.MS) === Math.floor(paper.at / Paper.MS))) return;
  paperBusy = true; const errs = [];
  for (const sym of SYMBOLS) {
    try {
      const bars = await paperBars(sym, now), last = bars[bars.length - 1].close;
      const F = paper.fund[sym] = paper.fund[sym] || {};
      if (now > Paper.CFG.START) for (const [t, r] of await wfFunding(sym, Paper.CFG.START, now)) F[t] = r;
      const rate = (x, t) => F[t] != null ? F[t] : null, res = {};
      for (const { id, n, main } of Paper.RULES) {
        const b = Paper.runRule(sym, bars, n, rate), st = Paper.runRule(sym, bars, n, rate, 'stresat');
        res[id] = { trades: b.trades, open: b.open, stress: st.trades.map(t => ({ net: t.net, riskFrac: t.riskFrac })) };
        const live = new Set();
        for (const x of b.trades.concat(b.open || [])) {
          const key = `${id}:${sym}:${x.openedAt}`, was = paper.seen[key]; live.add(key);
          if (!was) {
            paper.seen[key] = { at: now, px: last, entry: x.entryTrigger };
            if (main && now - x.openedAt < Paper.MS) events.push({ type: 'paperOpen', x });
          } else if (Math.abs(was.entry / x.entryTrigger - 1) > 1e-9 && !paper.mismatch.includes(key)) paper.mismatch.push(key);
          const s = paper.seen[key];
          if (x.closedAt != null && !s.outAt) { s.outAt = now; s.outPx = last; if (main && now - x.closedAt < 2 * Paper.MS) events.push({ type: 'paperClose', x }); }
        }
        // o intrare văzută live care dispare la recalculare = semnalul live nu corespunde regulii
        Object.keys(paper.seen).forEach(k => { if (k.startsWith(`${id}:${sym}:`) && !live.has(k) && !paper.mismatch.includes(k)) paper.mismatch.push(k); });
      }
      paper.coins[sym] = { rules: res, price: last, at: now, watch: Paper.watch(bars, now) };
    } catch (e) { errs.push(sym); }
  }
  // abia după toate monedele se știe pe care le ia contul (cel mult 2 poziții, oprit la −10%)
  const acc = paperData('D100').acc;
  events.splice(0, events.length, ...events.filter(e => Paper.inAccount(acc, e.x)));
  paperErr = errs;
  // cu monede lipsă reîncearcă peste ~2 minute
  paper.at = errs.length ? now - 8 * 60000 : now;
  try { localStorage.setItem(PAPER_KEY, JSON.stringify(paper)); } catch (e) {}
  paperBusy = false;
}
function paperData(id) {
  const C = SYMBOLS.filter(x => paper.coins[x]).map(x => paper.coins[x].rules[id]);
  const trades = C.flatMap(c => c.trades), open = C.map(c => c.open).filter(Boolean), stress = C.flatMap(c => c.stress);
  const acc = Paper.account(trades, open, SYMBOLS);
  return { trades, open, acc, ev: Paper.evaluate(trades, stress, acc, Date.now()) };
}
function paperTrack() {
  const C = Paper.CFG, now = Date.now(), D = Object.fromEntries(Paper.RULES.map(r => [r.id, paperData(r.id)])), m = D.D100, e = m.ev, a = m.acc;
  const upnl = o => { const p = paper.coins[o.sym].price; return p / o.entry - 1; };
  const STATE = {
    curs: ['În desfășurare: încă nu se judecă', `Ziua ${Math.floor(e.days)} din minimum ${C.MIN_DAYS} · ${e.n} din minimum ${C.MIN_TRADES} de tranzacții închise. Până atunci, orice cifră de mai jos poate fi noroc sau ghinion.`],
    insuficient: ['Prea puține tranzacții', `Au trecut ${C.REVIEW_DAYS} de zile, dar sunt doar ${e.n} tranzacții închise din ${C.MIN_TRADES}. Nu se poate trage o concluzie.`],
    promitator: ['Promițător pe hârtie', 'Toate condițiile fixate la start sunt îndeplinite. Asta nu garantează profit; decizia despre bani reali e a ta.'],
    neconfirmat: ['Neconfirmat', 'Sunt destule date, dar nu toate condițiile fixate la start sunt îndeplinite.'],
    oprit: ['Oprit: contul a scăzut cu 10% de la vârf', 'Contul virtual nu mai intră în tranzacții. Se analizează ce s-a întâmplat; nu repornește singur.'],
  }[e.state];
  const wait = now < C.START, loaded = SYMBOLS.filter(x => paper.coins[x]).length;
  const cmp = Paper.RULES.map(r => { const d = D[r.id], v = d.ev; return `<tr><td><b>${r.id}</b>${r.main ? ' principal' : ''}</td><td>${v.n}</td><td class="${cls(v.expR)}">${num(v.expR)}</td><td>${d.open.length}</td><td class="${cls(d.acc.eq - C.BALANCE)}">${d.acc.eq.toFixed(2)}</td><td>−${(d.acc.maxDD * 100).toFixed(1)}%</td></tr>`; }).join('');
  const openHtml = m.open.map(o => { const inAcc = a.open.find(x => x.sym === o.sym), u = upnl(o);
    return `<div class="card"><div style="display:flex;gap:10px;align-items:center"><div class="coin" style="background:${COLORS[o.sym]}22;color:${COLORS[o.sym]}">${o.sym[0]}</div><div style="flex:1"><b>${o.sym}</b> <span class="lean long">LONG</span></div><b class="${cls(u)}">${num(u / o.riskFrac)} R</b></div>
      <div class="grid3" style="margin-top:10px"><div><small>Intrare</small><b>${fmt(o.entry)}</b></div><div><small>Preț</small><b>${fmt(paper.coins[o.sym].price)}</b></div><div><small>Stop</small><b>${fmt(o.stop)}</b></div></div>
      <small class="muted">${time(o.openedAt)} · ${inAcc ? `în cont: poziție de ${inAcc.notional.toFixed(2)} USDT, risc ${inAcc.risk.toFixed(2)} USDT` : 'doar urmărită: contul nu avea loc sau era oprit'}. Fără costurile de ieșire.</small></div>`; }).join('');
  const log = m.trades.slice().sort((x, y) => y.closedAt - x.closedAt).slice(0, 50).map(t => { const s = paper.seen[`D100:${t.sym}:${t.openedAt}`], inAcc = a.taken.find(x => x.sym === t.sym && x.openedAt === t.openedAt);
    return `<tr><td>${t.sym}</td><td>${esc(t.reason)}</td><td class="${cls(t.net)}">${num(t.net / t.riskFrac)} R</td><td>${inAcc ? usd(inAcc.pnl) : 'nu în cont'}</td><td>${time(t.closedAt)}</td></tr>
      <tr class="det"><td colspan="5">intrare ${time(t.openedAt)}: ${fmt(t.entryTrigger)} → ${fmt(t.entry)} · ieșire ${fmt(t.exitTrigger)} → ${fmt(t.exit)} · comision ${pct(-t.fees)} · slippage ${pct(-t.slip)} · funding ${pct(t.funding)}${t.fundingEst ? ` (${t.fundingEst} estimate)` : ''}${s && s.at - t.openedAt < 15 * 60000 ? ` · preț văzut live la intrare ${fmt(s.px)}` : ' · intrare recuperată din istoric'}</td></tr>`; }).join('');
  // comparația cu piața: doar intrările văzute în primele 15 minute
  const on = m.trades.concat(m.open).map(x => ({ x, s: paper.seen[`D100:${x.sym}:${x.openedAt}`] })).filter(o => o.s && o.s.at - o.x.openedAt < 15 * 60000);
  const drift = on.length ? on.reduce((q, o) => q + (o.s.px / o.x.entry - 1), 0) / on.length : null;
  const bad = paper.mismatch.filter(k => k.startsWith('D100:')).length;
  return `
    <div class="verdict ${e.state === 'promitator' ? 'ok' : e.state === 'oprit' ? 'warn' : ''}"><b>${wait ? 'Pornește ' + time(C.START) : STATE[0]}</b><small>${wait ? 'Startul e fixat dinainte, ca pista să fie verificată doar pe prețuri care încă nu există.' : STATE[1]}</small></div>
    ${loaded < SYMBOLS.length || paperErr.length ? `<p class="note">${loaded < SYMBOLS.length ? `Date încărcate pentru ${loaded} din ${SYMBOLS.length} monede.` : ''} ${paperErr.length ? `Nu am putut actualiza: ${paperErr.join(', ')}. Reîncerc singur.` : 'Se încarcă…'}</p>` : ''}
    <div class="card"><div style="display:flex;justify-content:space-between"><small class="muted">Cont virtual · D100</small><small class="muted">pe ${a.taken.length} tranzacții închise</small></div>
      <div style="font-size:24px;margin:6px 0"><small>${C.BALANCE.toFixed(2)} → </small><b class="${cls(a.eq - C.BALANCE)}">${a.eq.toFixed(2)} USDT</b></div>
      <table class="mini"><tr><td>Scădere de la vârf (oprire la −10%)</td><td>−${(a.maxDD * 100).toFixed(1)}%</td></tr>
      <tr><td>Semnale sărite: fără loc / cont oprit</td><td>${a.skipped.locuri} / ${a.skipped.oprit}</td></tr>
      <tr><td>Mărimea medie a poziției</td><td>${a.avgNotional ? a.avgNotional.toFixed(2) + ' USDT' : '–'}</td></tr>
      <tr><td>Poziții sub minimul Pionex al monedei</td><td>${a.belowMin}</td></tr></table>
      <small class="muted">Doar rezultatul închis; pozițiile deschise nu sunt incluse. O poziție sub minimul exchange-ului nu s-ar putea face cu bani reali: pe hârtie o păstrez, ca să avem ce măsura, dar o număr separat.</small></div>
    <h3>Regula, pe toate semnalele</h3>
    <div class="card" style="padding:6px 10px"><table class="mini"><tr><th>Regulă</th><th>n</th><th>R medie</th><th>Deschise</th><th>Cont</th><th>Scădere</th></tr>${cmp}</table>
      <small class="muted">D55 și D20 sunt doar comparatoare, cu conturi virtuale separate. Candidatul principal rămâne D100, orice ar arăta ele.</small></div>
    <div class="card" style="padding:6px 10px"><table class="mini">
      <tr><td>Monte Carlo 90% (R)</td><td>${e.ci ? `${num(e.ci.lo)} … ${num(e.ci.hi)}` : 'de la 20 de tranzacții'}</td></tr>
      <tr><td>Medie cu slippage stresat</td><td>${num(e.stressR)} R</td></tr>
      <tr><td>Medie fără cele mai bune 2</td><td>${num(e.exTop2)} R</td></tr>
      <tr><td>Profit factor (în R) / serie de pierderi</td><td>${num(e.pf)} / ${e.lossStreak}</td></tr>
      <tr><td>BTC și ETH / celelalte 7 monede</td><td>${num(e.major)} R / ${num(e.minor)} R</td></tr>
      <tr><td>Intrări văzute la timp / preț live față de cel simulat</td><td>${on.length} din ${m.trades.length + m.open.length} / ${drift == null ? '–' : pct(drift)}</td></tr>
      <tr><td>Semnale live care nu corespund regulii</td><td class="${bad ? 'down' : ''}">${bad}</td></tr></table></div>
    <h3>Poziții deschise · D100</h3>${openHtml || '<p class="muted">Nicio poziție deschisă.</p>'}
    <h3>Istoric · D100</h3>${log ? `<div class="card" style="padding:6px 10px"><table>${log}</table></div>` : '<p class="muted">Încă nimic închis.</p>'}
    <button class="btn ghost" data-act="paperexport">Exportă pista (CSV)</button>
    <div class="note"><b>Reguli fixate la start.</b> LONG când o lumânare de 4h închide peste maximul ultimelor 100. Stop la 2×ATR20, ieșire când închide sub minimul ultimelor 20. Risc ${String(C.RISK * 100).replace(".", ",")}% din cont pe tranzacție, maximum ${C.MAX_POS} poziții și ${C.MAX_RISK * 100}% risc în total, levier total cel mult x${C.MAX_LEV}. „Promițător” cere, toate deodată: minimum ${C.MIN_DAYS} de zile și ${C.MIN_TRADES} de tranzacții, medie pe plus, Monte Carlo tot peste zero, pe plus cu slippage stresat și fără cele mai bune 2 tranzacții.<br><b>Răbdare:</b> în testul istoric D100 LONG a făcut cam 8 tranzacții pe lună, deci 100 pot dura în jur de un an. Pragul nu se coboară.<br>Prețuri Binance spot, nu Pionex futures. Schimbările din Profil și „Șterge simularea” nu ating pista.</div>`;
}
// ---------- poziția mea reală din Pionex, trecută de mână (mine.js) ----------
// Separată de simulare: „Șterge simularea” nu o atinge. Fără cheie API, aplicația nu vede contul, deci nu știe singură când s-a închis.
const MINE_KEY = 'crypto-ai-mine';
let mine = (() => { try { const x = JSON.parse(localStorage.getItem(MINE_KEY)); if (Array.isArray(x)) return x; } catch (e) {} return []; })();
const saveMine = () => { try { localStorage.setItem(MINE_KEY, JSON.stringify(mine)); } catch (e) {} };
const minePx = {}; // simbol -> { price, at, src }
let mineBusy = false, mineEdit = null;
const openD = {}; // ce secțiuni pliate a deschis, ca să nu se închidă la fiecare actualizare
const more = (k, title, html) => `<details class="more" data-k="${k}"${openD[k] ? ' open' : ''}><summary>${title}</summary>${html}</details>`;
document.addEventListener('toggle', e => { const k = e.target.dataset && e.target.dataset.k; if (k) openD[k] = e.target.open; }, true);
const usd2 = x => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(2).replace('.', ',')} USDT`;
// Binance Futures e cel mai aproape de futures din Pionex (Pionex nu poate fi citit din browser). Rezervă: prețurile aplicației.
async function mineBars(sym, iv, n) {
  try {
    const r = await fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}USDT&interval=${iv}&limit=${n}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const rows = (await r.json()).map(k => ({ time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4] }));
    if (!rows.length) throw new Error('gol');
    rows.src = 'Binance Futures'; return rows;
  } catch (e) { return klines(sym, iv, n); }
}
async function mineTick() {
  if (link) return linkTick();
  if (mineBusy || !mine.length) return;
  mineBusy = true;
  const now = Date.now();
  for (const sym of new Set(mine.map(p => p.sym))) {
    try {
      const mins = Math.ceil((now - Math.min(...mine.filter(p => p.sym === sym).map(p => p.from))) / 60000) + 2;
      const rows = mins <= 900 ? await mineBars(sym, '1m', Math.max(2, mins)) : await mineBars(sym, '1h', Math.min(1000, Math.ceil(mins / 60) + 1));
      const price = rows[rows.length - 1].close; minePx[sym] = { price, at: Date.now(), src: rows.src };
      for (const p of mine.filter(x => x.sym === sym && !x.hit)) {
        // Lumânarea în curs rămâne de verificat și data viitoare.
        const hit = Mine.firstHit(p, rows, mins <= 900 ? 60000 : HOUR), st = Mine.calc(p, price).state;
        if (hit || st === 'sl' || st === 'tp') {
          p.hit = hit || { k: st, at: now };
          notify(p.hit.k === 'sl' ? `${p.sym}: prețul a atins STOPUL` : `${p.sym}: prețul a atins ȚINTA`, 'Verifică în Pionex dacă poziția s-a închis și anulează ordinele rămase.');
        } else {
          if (st === 'near' && !p.warned) { p.warned = true; notify(`${p.sym}: aproape de stop`, `Preț ${fmt(price)}, stop ${fmt(p.sl)}.`); }
          if (st === 'plus') p.warned = false;
          p.from = Math.max(p.from, rows[rows.length - 1].time);
        }
      }
    } catch (e) { /* păstrez ultimul preț; cardul arată că e vechi */ }
  }
  saveMine(); mineBusy = false;
  if (tab === 'azi') renderMine();
}
const MINE_TXT = { plus: 'Ești pe plus.', minus: 'Ești pe minus, dar stopul nu e atins.', near: 'Aproape de stop. Nu muta stopul mai departe.', nosl: 'Nu ai trecut niciun stop. Pune unul în Pionex acum.', sl: 'Prețul a atins stopul.', tp: 'Prețul a atins ținta.' };
function mineCard(p) {
  const q = minePx[p.sym], head = `<div class="mh"><b>${p.side} ${p.sym}</b><span>x${p.lev} · ${String(p.margin).replace('.', ',')} USDT puși</span></div>`;
  const acts = `<div class="mb"><button data-mine="edit:${p.id}">Modifică</button><button data-mine="close:${p.id}">Am închis-o</button></div>`;
  if (!q) return `<div class="my">${head}<p class="muted">Citesc prețul…</p>${acts}</div>`;
  const c = Mine.calc(p, q.price), old = Date.now() - q.at > 60000, done = c.state === 'sl' || c.state === 'tp';
  const warn = ['near', 'nosl', 'sl'].includes(c.state);
  return `<div class="my ${c.pnl >= 0 ? 'plus' : 'minus'}">${head}
    <div class="big ${c.pnl >= 0 ? 'up' : 'down'}">${usd2(c.pnl)}</div>
    <div class="say ${warn ? 'warn' : ''}">${MINE_TXT[c.state]}${done ? ` (${time(p.hit ? p.hit.at : q.at)}) Verifică în Pionex dacă s-a închis și anulează ordinele rămase.` : ''}</div>
    ${c.pos != null && !done ? `<div class="bar2"><i style="left:${(c.pos * 100).toFixed(1)}%"></i></div>` : ''}
    <div class="ends"><span>Stop<b class="down">${p.sl ? fmt(p.sl) : 'lipsă'}</b>${p.sl ? `<small>${usd2(c.slPnl)}</small>` : ''}</span><span>Preț acum<b>${fmt(q.price)}</b><small>intrare ${fmt(p.entry)}</small></span><span>Țintă<b class="up">${p.tp ? fmt(p.tp) : 'fără'}</b>${p.tp ? `<small>${usd2(c.tpPnl)}</small>` : ''}</span></div>
    ${acts}<small class="muted">${old ? '<b class="down">Preț vechi, reîncerc.</b> ' : ''}${esc(q.src)}, ${new Date(q.at).toLocaleTimeString('ro-RO')}. Fără comisioane; suma exactă e în Pionex.</small></div>`;
}
function renderMine() {
  if (link) return renderLink();
  $('#mine').innerHTML = `<h3 style="margin-top:4px">Poziția mea din Pionex</h3>${mine.map(mineCard).join('')}
    ${mineEdit ? '' : `<button class="btn ${mine.length ? 'ghost' : ''}" data-mine="add">+ Adaugă ${mine.length ? 'altă poziție' : 'poziția din Pionex'}</button><button class="btn ghost" data-tab="profil">Leagă Pionex, să apară singură</button>`}`;
}
function mineFormShow(p) {
  mineEdit = p ? p.id : 'nou';
  const v = x => x == null ? '' : String(x).replace('.', ','), cur = p || { sym: 'ETH', side: 'SHORT', lev: 5 };
  const inp = (id, label, val, hint) => `<label class="f" for="${id}">${label}</label><input id="${id}" type="text" inputmode="decimal" autocomplete="off" value="${v(val)}"><small class="muted">${hint}</small>`;
  const seg = (k, opts, on) => `<div class="seg" data-seg="${k}">${opts.map(([a, b]) => `<button type="button" data-val="${a}" class="${String(a) === String(on) ? 'on' : ''}">${b}</button>`).join('')}</div>`;
  $('#mineForm').innerHTML = `<div class="card"><b>${p ? 'Modifică poziția' : 'Copiază din Pionex'}</b>
    <label class="f" for="mSym">Moneda</label><select id="mSym">${SYMBOLS.map(s => `<option${s === cur.sym ? ' selected' : ''}>${s}</option>`).join('')}</select>
    <label class="f">Direcția</label>${seg('side', [['SHORT', 'SHORT'], ['LONG', 'LONG']], cur.side)}
    <label class="f">Levier</label>${seg('lev', [1, 2, 3, 4, 5].map(x => [x, 'x' + x]), cur.lev)}
    ${inp('mEntry', 'Preț de intrare', cur.entry, 'În Pionex: prețul mediu de intrare al poziției.')}
    ${inp('mMargin', 'Câți USDT ai pus', cur.margin, 'În Pionex: marja poziției.')}
    ${inp('mSl', 'Stop (SL)', cur.sl, 'Unde se închide pe minus.')}
    ${inp('mTp', 'Țintă (TP)', cur.tp, 'Unde se închide pe plus. Poți lăsa gol.')}
    <p id="mErr" class="down" role="alert"></p>
    <button class="btn" data-mine="save">Salvează</button><button class="btn ghost" data-mine="cancel">Renunță</button></div>`;
  $('#mineForm').hidden = false; renderMine(); $('#mineForm').scrollIntoView({ block: 'start' });
}
function mineFormHide() { mineEdit = null; $('#mineForm').hidden = true; $('#mineForm').innerHTML = ''; renderMine(); window.scrollTo(0, 0); }
async function mineAct(cmd) {
  const [a, id] = cmd.split(':'), p = mine.find(x => String(x.id) === id);
  if (a === 'add') return mineFormShow(null);
  if (a === 'edit' && p) return mineFormShow(p);
  if (a === 'cancel') return mineFormHide();
  if (a === 'close' && p) { if (confirm(`Ai închis ${p.side} ${p.sym} în Pionex? O scot de pe ecran. Aplicația nu închide nimic în Pionex.`)) { mine = mine.filter(x => x !== p); saveMine(); mineEdit ? mineFormHide() : renderMine(); } return; }
  if (a !== 'save') return;
  const sel = k => $(`#mineForm [data-seg="${k}"] .on`).dataset.val, sym = $('#mSym').value;
  let ref = null;
  try { const rows = await mineBars(sym, '1m', 2); ref = rows[rows.length - 1].close; minePx[sym] = { price: ref, at: Date.now(), src: rows.src }; } catch (e) {}
  if (!mineEdit) return; // a renunțat între timp
  const num1 = (q, r) => Mine.parseNum($(q).value, r), entry = num1('#mEntry', ref), was = mine.find(x => x.id === mineEdit);
  const n = { id: was ? was.id : Date.now(), sym, side: sel('side'), lev: +sel('lev'), entry, margin: num1('#mMargin'), sl: num1('#mSl', ref || entry) || null, tp: num1('#mTp', ref || entry) || null };
  const err = Mine.check(n, ref);
  if (err) { $('#mErr').textContent = err; return; }
  n.from = n.added = Math.ceil(Date.now() / 60000) * 60000; // atingerile se caută doar de acum înainte
  mine = was ? mine.map(x => x === was ? n : x) : mine.concat(n);
  saveMine(); mineFormHide(); mineTick();
}

// ---------- poziția citită automat din Pionex, prin cloudul privat (cloud/worker.js, live.js) ----------
// Pe telefon stau doar adresa cloudului și codul aplicației. Cheia Pionex stă doar în Cloudflare.
const LINK_KEY = 'crypto-ai-pionex', LINK_CODE = 'crypto-ai-pionex-cod';
let link = (() => { try { const x = JSON.parse(localStorage.getItem(LINK_KEY)); if (x && x.url) return { auto: [], warned: {}, wait: [], ...x }; } catch (e) {} return null; })();
let linkBusy = false, linkPause = 0;
const saveLink = () => { try { link ? localStorage.setItem(LINK_KEY, JSON.stringify(link)) : localStorage.removeItem(LINK_KEY); } catch (e) {} };
const myPos = () => link ? link.auto : mine; // pozițiile reale de arătat: automate sau trecute de mână
function linkCode() {
  let c = localStorage.getItem(LINK_CODE);
  if (!c) { c = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem(LINK_CODE, c); }
  return c;
}
const LINK_ERR = { COD_GRESIT: 'codul din Cloudflare (APP_CODE) nu e cel din aplicație', LIPSESC_SECRETE: 'în Cloudflare lipsește una dintre cele 3 valori', LIMITA: 'Pionex a cerut o pauză de un minut', INVALID_APIKEY: 'Pionex nu recunoaște cheia', APIKEY_LOST: 'Pionex nu recunoaște cheia', INVALID_SIGNATURE: 'PIONEX_SECRET nu se potrivește cu cheia', PERMISSION_DENIED: 'cheia nu are bifat Enable reading', RETEA: 'cloudul nu răspunde' };
const linkErr = e => LINK_ERR[e] || `Pionex a răspuns: ${e}`;
async function linkGet(url, path) {
  let r, j;
  try { r = await fetch(url + path, { cache: 'no-store', headers: { authorization: 'Bearer ' + linkCode() }, signal: AbortSignal.timeout(12000) }); j = await r.json(); } catch (e) { throw new Error('RETEA'); }
  if (!r.ok || !Array.isArray(j.positions)) throw new Error(j.error || 'RETEA');
  return j;
}
async function linkTick() {
  if (linkBusy || Date.now() < linkPause) return;
  linkBusy = true; const L = link;
  try {
    const now = Live.positions(await linkGet(L.url, '/stare'));
    if (link !== L) return; // deconectat între timp
    const first = !L.at;
    for (const p of Live.gone(L.auto, now)) L.wait.push({ id: p.id, sym: p.sym, side: p.side, n: 0 });
    if (!first) now.filter(p => !L.auto.some(q => q.id === p.id)).forEach(p => notify(`${p.side} ${p.sym} e în aplicație`, `Intrare ${fmt(p.entry)}, x${p.lev}.`));
    L.auto = now; L.at = Date.now(); L.err = null;
    const w = {};
    for (const p of now) {
      const st = Mine.calc(p, p.mark).state, was = L.warned[p.id], k = st === 'nosl' && (p.noTriggers || Date.now() - p.since < 120000) ? null : ['near', 'sl', 'nosl'].includes(st) ? st : null;
      if (k && k !== was) notify(...(k === 'near' ? [`${p.sym}: aproape de stop`, `Preț ${fmt(p.mark)}, stop ${fmt(p.sl)}.`] : k === 'sl' ? [`${p.sym}: a trecut de stop`, 'Poziția e încă deschisă în Pionex. Verifică acum.'] : [`${p.side} ${p.sym} fără stop`, 'Nu văd niciun stop în Pionex. Pune unul acum.']));
      if (k || st === 'plus') w[p.id] = k; else if (was) w[p.id] = was;
    }
    L.warned = w;
    if (first || L.wait.length) {
      await new Promise(f => setTimeout(f, 1200)); // Pionex acceptă puține cereri pe secundă
      const H = (await linkGet(L.url, '/inchise')).positions.map(Live.closed);
      if (link !== L) return;
      if (first && H.length) L.last = H.sort((a, b) => b.at - a.at)[0];
      L.wait = L.wait.filter(x => {
        const h = H.find(y => y.id === x.id);
        if (h) { L.last = { ...h, side: x.side }; notify(`${x.side} ${x.sym} s-a închis`, `Rezultat: ${usd2(h.pnl)}.`); return false; }
        return ++x.n < 12;
      });
    }
  } catch (e) {
    if (link === L) { L.err = e.message; linkPause = Date.now() + (e.message === 'RETEA' ? 10000 : 60000); }
  } finally { linkBusy = false; }
  if (link === L) { saveLink(); if (tab === 'azi') renderMine(); }
}
const LINK_TXT = { ...MINE_TXT, nosl: 'Nu văd niciun stop în Pionex. Pune unul acum.', sl: 'Prețul a trecut de stop, dar poziția e încă deschisă în Pionex. Verifică acum.', tp: 'Prețul a ajuns la țintă, dar poziția e încă deschisă.' };
function linkCard(p) {
  const c = Mine.calc(p, p.mark), blind = p.noTriggers && c.state === 'nosl', warn = ['near', 'nosl', 'sl'].includes(c.state);
  return `<div class="my ${c.pnl >= 0 ? 'plus' : 'minus'}"><div class="mh"><b>${p.side} ${esc(p.sym)}</b><span>x${p.lev} · ${p.margin.toFixed(2).replace('.', ',')} USDT puși</span></div>
    <div class="big ${c.pnl >= 0 ? 'up' : 'down'}">${usd2(c.pnl)}</div>
    <div class="say ${warn ? 'warn' : ''}">${blind ? 'Nu pot citi stopul acum. Verifică-l în Pionex.' : LINK_TXT[c.state]}</div>
    ${c.pos != null ? `<div class="bar2"><i style="left:${(c.pos * 100).toFixed(1)}%"></i></div>` : ''}
    <div class="ends"><span>Stop<b class="down">${p.sl ? fmt(p.sl) : blind ? '?' : 'lipsă'}</b>${p.sl ? `<small>${usd2(c.slPnl)}</small>` : ''}</span><span>Preț acum<b>${fmt(p.mark)}</b><small>intrare ${fmt(p.entry)}</small></span><span>Țintă<b class="up">${p.tp ? fmt(p.tp) : blind ? '?' : 'fără'}</b>${p.tp ? `<small>${usd2(c.tpPnl)}</small>` : ''}</span></div></div>`;
}
function renderLink() {
  const L = link, z = L.last && Date.now() - L.last.at < 24 * HOUR ? L.last : null, old = !L.at || Date.now() - L.at > 90000;
  $('#mine').innerHTML = `<h3 style="margin-top:4px">Poziția mea din Pionex</h3>
    ${L.err ? `<p class="note"><b class="down">Nu pot citi Pionex:</b> ${esc(linkErr(L.err))}. Reîncerc singur.</p>` : ''}
    ${L.auto.map(linkCard).join('') || (L.at ? '<div class="today"><div class="head">Nicio poziție deschisă</div><div class="date">Când deschizi una în Pionex, apare aici singură.</div></div>' : L.err ? '' : '<p class="muted">Citesc Pionex…</p>')}
    ${z ? `<p class="note">Ultima închisă: <b>${z.side ? z.side + ' ' : ''}${esc(z.sym)}</b>, ${time(z.at)}, rezultat aproximativ <b class="${z.pnl >= 0 ? 'up' : 'down'}">${usd2(z.pnl)}</b>.</p>` : ''}
    ${L.at ? `<small class="muted">${old ? '<b class="down">Date vechi.</b> ' : ''}Citit din Pionex la ${new Date(L.at).toLocaleTimeString('ro-RO')}.</small>` : ''}`;
}
const DEPLOY = 'https://deploy.workers.cloudflare.com/?url=https://github.com/MarianCMarin/automatizareAI/tree/main/trading/cloud';
function renderLinkBox(msg) {
  $('#linkBox').innerHTML = link ? `<div class="card"><b>Pionex e legat</b><p class="muted">Pozițiile apar singure în Acasă. Aplicația doar citește, nu poate pune ordine.</p><button class="btn ghost" data-link="off">Dezleagă</button></div>`
    : more('leaga', 'Leagă Pionex, să apară poziția singură', `<div class="card">
      <p><b>1. Cheia din Pionex.</b> În Pionex: profil → API → cheie nouă. Bifează <b>doar Enable reading</b>. Fără tranzacționare, fără transfer.</p>
      <p><b>2. Codul aplicației.</b> Îl lipești în Cloudflare, la APP_CODE.</p><button class="btn ghost" data-link="copy">Copiază codul</button>
      <p><b>3. Cloudul.</b> Completezi acolo PIONEX_KEY, PIONEX_SECRET și APP_CODE, apoi Deploy.</p><a class="btn ghost" href="${DEPLOY}" target="_blank" rel="noopener">Deschide Cloudflare</a>
      <label class="f" for="linkUrl">4. Adresa primită (se termină în workers.dev)</label><input id="linkUrl" type="text" inputmode="url" autocomplete="off" placeholder="crypto-ai-pozitii.….workers.dev">
      <p id="linkMsg" class="down" role="alert">${msg || ''}</p><button class="btn" data-link="on">Leagă</button>
      <small class="muted">Nu scrie cheia Pionex aici și nu o trimite nimănui. Locul ei e doar în Cloudflare.</small></div>`);
}
async function linkAct(a, b) {
  if (a === 'copy') { try { await navigator.clipboard.writeText(linkCode()); b.textContent = 'Copiat ✓'; } catch (e) { b.textContent = linkCode(); } return; }
  if (a === 'off') { if (confirm('Dezleg aplicația de Pionex? Poziția ta din Pionex nu se schimbă.')) { link = null; saveLink(); renderLinkBox(); } return; }
  const url = Live.address($('#linkUrl').value), say = t => { const m = $('#linkMsg'); if (m) m.textContent = t; };
  if (!url) return say('Adresa trebuie să se termine în workers.dev.');
  say('Verific…'); b.disabled = true;
  try { await linkGet(url, '/stare'); link = { url, auto: [], warned: {}, wait: [] }; linkPause = 0; saveLink(); renderLinkBox(); setTimeout(mineTick, 1200); go('azi'); }
  catch (e) { say(`Nu merge încă: ${linkErr(e.message)}.`); b.disabled = false; }
}
let mineAt = 0;
setInterval(() => { if (document.hidden && Date.now() - mineAt < 55000) return; mineAt = Date.now(); mineTick(); }, 5000);

// ---------- ecranul principal: ce faci cu fiecare monedă ----------
const futBal = () => S.settings.futBalance || Paper.CFG.BALANCE, futLev = () => S.settings.futLev === 5 ? 5 : 2;
const ACT = { INTRA: 'INTRĂ LONG', TINE: 'ȚINE', IESI: 'IEȘI', ASTEAPTA: 'AȘTEAPTĂ', DATE: 'DATE INSUFICIENTE' };
function renderAzi() {
  const now = Date.now(), C = Paper.CFG, d = paperData('D100'), a = d.acc, bal = futBal(), L = futLev();
  const got = SYMBOLS.filter(s => paper.coins[s]);
  if (!got.length) { $('#aziDyn').innerHTML = `<p class="muted">${paperErr.length ? 'Nu am putut citi prețurile. Reîncerc singur.' : 'Se încarcă prețurile…'}</p>`; return; }
  const rows = SYMBOLS.map(s => ({ s, c: paper.coins[s], st: Paper.status(s, a, paper.coins[s] && paper.coins[s].watch, now) }));
  const by = k => rows.filter(r => r.st.k === k), wait = now < C.START;
  const buy = ({ s, c, st }) => { const x = st.x, rf = (c.price - x.stop) / c.price;
    if (!(rf > 0)) return `<p class="todo">Prețul a ajuns deja la stop. <b>Nu intra.</b></p>`;
    const q = Paper.size(bal, rf, L, s, c.price), qty = q.qty.toLocaleString('ro-RO', { maximumFractionDigits: 4 });
    return `<div class="ep"><span>Preț acum<br><b>${fmt(c.price)}</b></span><span>Stop<br><b class="neg">${fmt(x.stop)}</b></span><span>Marja x${L}<br><b>${q.margin.toFixed(2).replace('.', ',')} USDT</b></span></div>
      <p class="todo">${q.ok ? `Pe futures: LONG ${s} x${L}, marjă <b>${q.margin.toFixed(2).replace('.', ',')} USDT</b> (cantitate <b>${qty} ${s}</b>, adică ${q.amount.toFixed(2).replace('.', ',')} USDT), stop la <b class="neg">${fmt(x.stop)}</b>. La stop pierzi cam <b>${q.loss.toFixed(2).replace('.', ',')} USDT</b>, plus costuri.`
        : `<b>Doar pe hârtie:</b> poziția ar fi de ${q.amount.toFixed(2).replace('.', ',')} USDT, sub minimul Pionex la ${s} (~${q.min.toFixed(2).replace('.', ',')} USDT). Pentru semnalul ăsta ar trebui un sold de cel puțin <b>${Math.ceil(q.needBalance)} USDT</b>.`}${q.safe ? '' : ` <b class="neg">La x${L}, lichidarea e prea aproape de stop: alege un levier mai mic.</b>`} Valabil până la ${hm(x.openedAt + Paper.MS)}.</p>`; };
  const card = r => { const { s, c, st } = r, x = st.x, u = x && c.price / x.entry - 1;
    const body = st.k === 'INTRA' ? buy(r)
      : st.k === 'TINE' ? `<div class="ep"><span>Intrare<br><b>${fmt(x.entry)}</b></span><span>Acum<br><b>${fmt(c.price)}</b></span><span>Pe marjă x${L}<br><b class="${u >= 0 ? 'pos' : 'neg'}">${pct(u * L)}</b></span></div>
        <p class="todo">Ții până când prețul atinge stopul <b class="neg">${fmt(x.stop)}</b> sau o lumânare de 4h închide sub <b>${fmt(c.watch.exit)}</b>. Dacă n-ai intrat la semnal, nu intra acum.</p>`
      : `<div class="ep"><span>Intrare<br><b>${fmt(x.entry)}</b></span><span>Ieșire<br><b>${fmt(x.exit)}</b></span><span>Pe marjă x${L}<br><b class="${x.net >= 0 ? 'pos' : 'neg'}">${pct(x.net * L)}</b></span></div>
        <p class="todo">${esc(x.reason[0].toUpperCase() + x.reason.slice(1))}, ${ago(x.closedAt)}. Dacă poziția e încă deschisă, regula spune să o închizi.</p>`;
    return `<div class="entry ${st.k === 'IESI' ? 'short' : 'long'} act"><div class="eh"><b>${ACT[st.k]} · ${s}</b><span class="tag">futures x${L} · pe hârtie</span></div>${body}</div>`; };
  const quiet = by('ASTEAPTA').sort((p, q) => p.c.watch.level / p.c.price - q.c.watch.level / q.c.price).map(({ s, c }) => { const skip = d.open.some(o => o.sym === s);
    return `<div class="pair"><div class="coin" style="background:${COLORS[s]}22;color:${COLORS[s]}">${s[0]}</div>
      <div class="nm"><b>${s}</b><small>${skip ? 'semnal pornit, dar contul nu are loc' : `intră dacă închide peste ${fmt(c.watch.level)}`}</small></div>
      <div class="ch"><div>${fmt(c.price)}</div><small class="muted">${skip ? '' : c.price < c.watch.level ? `mai are ${((c.watch.level / c.price - 1) * 100).toFixed(1)}%` : 'peste prag, aștept închiderea'}</small></div></div>`; }).join('');
  const n = k => by(k).length, act = n('INTRA') + n('IESI'), next = (Math.floor(now / Paper.MS) + 1) * Paper.MS;
  const head = a.haltedAt != null ? 'OPRIT: contul a scăzut cu 10% de la vârf. Nu se mai intră.' : n('INTRA') ? `INTRĂ LONG: ${by('INTRA').map(r => r.s).join(', ')}` : n('IESI') ? `IEȘI: ${by('IESI').map(r => r.s).join(', ')}` : n('TINE') ? `ȚINE: ${by('TINE').map(r => r.s).join(', ')}` : n('ASTEAPTA') ? 'AȘTEAPTĂ' : 'DATE INSUFICIENTE. Reîncerc singur.';
  $('#aziDyn').innerHTML = `
    <h3>Semnalul aplicației <small>pe hârtie, doar LONG</small></h3>
    <div class="today"><div class="head">${head}</div>
      <div class="date">${wait ? `Pornește ${time(C.START)}. Până atunci nu apar semnale.` : `${act || n('ASTEAPTA') + n('TINE') === 0 ? '' : 'Nicio intrare nouă acum. '}Verific din nou la ${hm(next)}.`}</div></div>
    ${['INTRA', 'IESI', 'TINE'].flatMap(by).map(card).join('')}
    ${n('DATE') ? `<p class="note"><b>${ACT.DATE}:</b> ${by('DATE').map(r => r.s).join(', ')}. Nu dau semnal pe date vechi. Reîncerc singur.</p>` : ''}
    ${quiet ? more('monede', 'Vezi monedele și prețurile', `<div class="card" style="padding:4px 12px">${quiet}</div>`) : ''}
    ${more('calcul', 'Levier și sold pentru semnale', `<div class="seg">${[2, 5].map(v => `<button data-futlev="${v}" class="${v === L ? 'on' : ''}">x${v}</button>`).join('')}</div>
    <button class="btn ghost" data-act="futbal">Sold pentru calcul: ${bal} USDT · schimbă</button>
    <p class="note">Levierul schimbă marja, nu riscul: ${String(C.RISK * 100).replace('.', ',')}% din sold la fiecare intrare. Regula pierde des câte puțin și câștigă rar mai mult; în test au fost și peste 20 de pierderi la rând. Încă nu e confirmată pe date noi.</p>`)}`;
}

function paperCsv() {
  const head = 'regula,simbol,semnal_lumanare_inchisa,intrare_la,intrare_trigger,intrare_executie,stop_initial,iesire_la,iesire_trigger,iesire_executie,motiv,comision_pct,slippage_pct,funding_pct,net_pct,rezultat_R,vazut_la,pret_live_intrare,iesire_vazuta_la,pret_live_iesire';
  const iso = t => t ? new Date(t).toISOString() : '', p = x => x == null ? '' : (x * 100).toFixed(4);
  const lines = Paper.RULES.flatMap(r => { const d = paperData(r.id); return d.trades.concat(d.open).sort((x, y) => x.openedAt - y.openedAt).map(t => { const s = paper.seen[`${r.id}:${t.sym}:${t.openedAt}`] || {};
    return [r.id, t.sym, iso(t.openedAt), iso(t.openedAt), t.entryTrigger, t.entry, t.entry * (1 - t.riskFrac), iso(t.closedAt), t.exitTrigger ?? '', t.exit ?? '', t.reason || 'deschisă', p(t.fees), p(t.slip), p(t.funding), p(t.net), t.net == null ? '' : (t.net / t.riskFrac).toFixed(3), iso(s.at), s.at - t.openedAt < 15 * 60000 ? s.px : '', iso(s.outAt), s.outAt - t.closedAt < 15 * 60000 ? s.outPx : ''].join(','); }); });
  const el = document.createElement('a');
  el.href = URL.createObjectURL(new Blob([[head, ...lines].join('\n')], { type: 'text/csv' }));
  el.download = 'pista-donchian-4h.csv'; el.click();
}

function renderAuto() {
  const seg = `<div class="seg">${TRACK_IDS.map(t => `<button data-autotid="${t}" class="${t === autoTid ? 'on' : ''}">${TRACKS[t].name}</button>`).join('')}</div>`;
  const T = TRACKS[autoTid], st = stats(autoTid), s = S.settings;
  const open = Object.values(S.tracks[autoTid].positions);
  const openHtml = open.length ? open.map(pos => {
    const mm = market[autoTid][pos.sym], price = mm ? mm.price : pos.entry;
    const u = unrealized(pos, price);
    return `<div class="card"><div style="display:flex;gap:10px;align-items:center">
        <div class="coin" style="background:${COLORS[pos.sym]}22;color:${COLORS[pos.sym]}">${pos.sym[0]}</div>
        <div style="flex:1"><b>${pos.sym}</b> <span class="lean ${pos.side.toLowerCase()}">${WORD[pos.side]} x${pos.leverage}</span></div>
        <b class="${cls(u)}">${pct(u)}</b></div>
      <div class="grid3" style="margin-top:10px"><div><small>Intrare</small><b>${fmt(pos.entry)}</b></div><div><small>Acum</small><b>${fmt(price)}</b></div><div><small>Stop</small><b>${fmt(pos.stop)}</b></div></div>
      <small class="muted">${pos.partialTaken ? 'Parțial luat · stop la breakeven/trailing' : 'Aștept profitul parțial la ' + fmt(pos.entry + (pos.side === 'LONG' ? 1 : -1) * P.PARTIAL_R * pos.risk)} · ${time(pos.openedAt)} · ${usd(u * pos.margin)}</small></div>`;
  }).join('') : '<p class="muted">Nicio poziție deschisă. Se deschide singură la următorul semnal.</p>';
  const allRows = S.tracks[autoTid].log.filter(r => r.rules === P.RULES_VERSION);
  const logHtml = allRows.slice().reverse().slice(0, 50).map(r => {
    const main = `<tr><td>${r.sym}</td><td class="${r.side === 'LONG' ? 'up' : 'down'}">${r.side === 'LONG' ? 'CUMP' : 'VINDE'} x${r.leverage}</td><td>${esc(r.reason)}</td><td class="${cls(r.net)}">${pct(r.net, 1)}</td><td>${time(r.closedAt)}</td></tr>`;
    const det = r.model === 'real'
      ? `brut ${usd(r.gross * r.margin)} · comision ${usd(-r.fees * r.margin)} · slippage ${usd(-r.slip * r.margin)} · funding ${usd(r.funding * r.margin)}${r.fundingN ? ` (${r.fundingN} decontări${r.fundingEst ? ', ' + r.fundingEst + ' estimate' : ''})` : ''} · <b>net ${usd(r.netUsdt)}</b><br>semnal ${fmt(r.signalPrice)} → intrare ${fmt(r.entry)} · ieșire ${fmt(r.exitTrigger)} → ${fmt(r.exit)} · ${esc(r.src || '–')} ${esc(r.iv || '')}${r.recovered ? ' · recuperat din istoric' : ''}`
      : 'model vechi: intrare la închiderea semnalului, fără slippage și funding · nu intră în statistică';
    return main + `<tr class="det"><td colspan="5">${det}</td></tr>`;
  }).join('');
  const signals = SYMBOLS.filter(x => market.h1[x] && market.h1[x].read.side);
  // Poarta e doar informativă: nicio cifră din simulare nu deblochează bani reali sau ordine automate.
  const real = `<div class="card lock"><div class="big">🔒</div><h2>Bani reali: încuiat</h2>
      <p>Aplicația rămâne în simulare. Testul Monte Carlo de mai sus e doar informativ și nu deblochează nimic: decizia despre bani reali e a ta, după o validare pe date noi, nevăzute.</p></div>`;
  $('#auto').innerHTML = `
    <div class="card">
      <div class="switch" style="padding-top:0"><span><b>Auto-trade pe hârtie</b><small>Intră și iese singur la fiecare semnal, pe prețuri reale.</small></span><input id="autoSw" type="checkbox" ${s.auto ? 'checked' : ''}></div>
      <label class="f">Levier pentru pozițiile noi</label>
      <div class="seg" style="margin:0">${[2, 5].map(L => `<button data-lev="${L}" class="${s.leverage === L ? 'on' : ''}">x${L}</button>`).join('')}</div>
    </div>
    ${seg}
    ${perfPanel(st, T.label)}
    ${st.n ? `<p class="note">Brut ${usd(st.gross)}, apoi comisioane, slippage și funding. Scenariu: ${esc(SLIP_TXT[Pilot.costs(s).slipName])} Sold inițial ${balance()} USDT, marjă ${s.margin} USDT pe tranzacție (se schimbă din Profil).</p>` : ''}
    ${st.old ? `<p class="note">${st.old} tranzacții mai vechi au fost simulate fără slippage și funding: rămân în istoric, dar nu intră în statistică.</p>` : ''}
    ${verdict(st)}
    ${T.real ? '' : '<p class="note">Experiment 15m: aceleași reguli, statistică separată. Arată dacă intervalul mai scurt merge, dar nu descuie banii reali.</p>'}
    <h3>Poziții deschise · ${T.label}</h3>${openHtml}
    <h3>Istoric</h3>${logHtml ? `<div class="card" style="padding:6px 10px"><table><tr><th></th><th></th><th>Ieșire</th><th>Marjă</th><th>Închis</th></tr>${logHtml}</table></div>` : '<p class="muted">Încă nimic închis.</p>'}
    ${T.real ? `<h3>Test walk-forward · Etapele 3 și 4</h3>${wfPanel()}<h3>Verificare pe anii vechi</h3>${oldPanel()}` : ''}
    <h3>Bani reali</h3>${real}
    <a class="btn gold" href="https://www.pionex.com/" target="_blank" rel="noopener">Deschide Pionex (depuneri și ordine)</a>`;
}

function renderProfil() {
  const s = S.settings;
  if (!$('#linkBox').innerHTML) renderLinkBox();
  $('#profilDyn').innerHTML = `
    <div class="card"><div class="switch"><span><b>Notificări</b><small>Poziția ta aproape de stop, la stop sau la țintă, și semnalele noi. Doar cât timp aplicația rulează.</small></span><input id="notif" type="checkbox" ${s.notify ? 'checked' : ''}></div></div>
    <p class="note">Crypto AI v${APP_VERSION}. Aplicația nu pune ordine: banii și ordinele stau în Pionex.</p>
    ${more('tehnic', 'Pentru detalii: rezultate, teste și setări tehnice', `<button class="btn ghost" data-tab="rezultate">Rezultatele semnalelor pe hârtie</button><button class="btn ghost" data-tab="avansat">Semnale vechi și teste</button>
    <div class="card" style="margin-top:12px">
      <label class="f" style="margin-top:0">Marjă virtuală pe tranzacție (USDT)</label>
      <input id="margin" type="number" min="10" step="10" value="${s.margin}">
      <label class="f">Sold inițial al contului simulat (USDT)</label>
      <input id="balance" type="number" min="10" step="10" value="${balance()}">
      <label class="f">Comision pe execuție (%, din valoarea notională)</label>
      <input id="feeRate" type="number" min="0" max="0.5" step="0.005" value="${+(Pilot.costs(s).fee * 100).toFixed(4)}">
      <small class="muted">Taker: ordine de piață și stop-loss. Pionex futures, fără VIP: 0,05%.</small>
      <label class="f">Comision ordine limită (maker, %)</label>
      <input id="feeMaker" type="number" min="0" max="0.5" step="0.005" value="${+(Pilot.costs(s).feeMaker * 100).toFixed(4)}">
      <small class="muted">Folosit la profitul parțial și la ținta Rapid. Pionex futures, fără VIP: 0,02%.</small>
      <label class="f">Slippage (scenariu)</label>
      <div class="seg" style="margin:0">${Object.keys(Pilot.SLIPPAGE).map(k => `<button data-slip="${k}" class="${Pilot.costs(s).slipName === k ? 'on' : ''}">${SLIP_NAME[k]}</button>`).join('')}</div>
      <small class="muted">${esc(SLIP_TXT[Pilot.costs(s).slipName])}</small>
      <label class="f">Funding presupus (% la 8 ore)</label>
      <input id="funding8h" type="number" step="0.001" value="${+(Pilot.costs(s).funding8h * 100).toFixed(4)}">
      <small class="muted">Folosit doar când nu am rata publicată pentru decontarea respectivă. ${S.fundingSrc ? `Ultima rată citită: ${esc(S.fundingSrc.name)}, ${time(S.fundingSrc.at)}.` : 'Încă nicio rată citită.'}</small>
      <div class="switch"><span><b>Și semnalele vechi</b><small>v5 și Rapid, din Avansat. În teste au pierdut.</small></span><input id="notifOld" type="checkbox" ${s.notifyOld ? 'checked' : ''}></div>
      <button class="btn ghost" data-act="export">Exportă istoricul (CSV)</button>
      <button class="btn ghost danger" data-act="reset">Șterge simularea</button>
    </div>
    <div class="note"><b>Cum simulez execuția.</b> Semnalul se confirmă doar pe lumânări închise. Intrarea e la deschiderea lumânării următoare, ca ordin de piață, cu slippage. Stopul e ordin de piață cu slippage dublu; dacă piața deschide dincolo de stop, ies la deschidere. Profitul parțial e ordin limită, fără slippage. Comisionul se plătește la intrare și la ieșire, din valoarea notională (marjă × levier). Funding la 00, 08 și 16 UTC cât poziția e deschisă: rata citită de la Binance Futures ca referință (Pionex nu o oferă în clientul public folosit), altfel rata presupusă, marcată „estimată”.</div>
    <div class="note"><b>Reguli:</b> ${P.RULES_VERSION}. Levier maxim x5: la x5, o mișcare de ~20% împotrivă lichidează, la x2 ~50%. Monede: ${CORE.join(', ')}, plus ${NEW.join(', ')} (noi, în backtest). Simulare pornită ${time(S.startedAt)}. Versiunea aplicației: ${APP_VERSION}.</div>
    <div class="note"><b>Banii stau în Pionex.</b> Depunerea o faci în aplicația Pionex. Ordinele directe din aplicația asta cer un server privat care ține cheia API (niciodată pe telefon sau pe GitHub) și funcții de futures pe care clientul tău Pionex încă nu le are. Le construim când pragul e atins.</div>`)}`;
}

// ---------- grafic live (desenat de aplicație, din aceleași prețuri ca semnalele) ----------
// TradingView rămâne dedesubt, ca grafic avansat opțional.
let chartSym = 'BTC', chartPicked = false, chartIv = '1h', chartErr = null, chartTimer = null;
const TV_IV = { '5m': '5', '10m': '10', '15m': '15', '1h': '60', '4h': '240', '1d': 'D' };
function renderChart() {
  $('#chartTabs').innerHTML = SYMBOLS.map(s => `<button data-chart="${s}" class="${s === chartSym ? 'on' : ''}">${s}</button>`).join('');
  $('#chartIv').innerHTML = [['5m', '5m'], ['10m', '10m'], ['15m', '15m'], ['1h', '1h'], ['4h', '4h'], ['1d', '1 zi']].map(([v, l]) => `<button data-iv="${v}" class="${v === chartIv ? 'on' : ''}">${l}</button>`).join('');
  if (lw && lw.key !== chartSym + chartIv) { $('#idea').innerHTML = ''; lw.chart.remove(); lw = null; $('#liveChart').innerHTML = ''; } legend(); toolbar(); loadChart();
  if ($('#tvChart').childElementCount) showTv();
}
// Graficul folosește TradingView Lightweight Charts (biblioteca open-source a TradingView,
// inclusă în aplicație): același aspect ca pe TradingView, cu prețurile pe care le folosesc semnalele.
const LWC = window.LightweightCharts;
const TVC = { up: '#26a69a', down: '#ef5350', ema: { 20: '#f7c548', 50: '#2962ff', 100: '#ab47bc', 200: '#ff6d00' } };
let lw = null;
// ---------- suport și rezistență ----------
// Automat: vârfuri și minime locale (5 lumânări de fiecare parte), grupate când sunt la mai puțin de 0,6%;
// păstrăm cele mai atinse 3 niveluri deasupra prețului și 3 dedesubt. Manual: liniile tale, salvate pe telefon.
let drawMode = false, autoSR = true;
const LINES_KEY = 'crypto-ai-lines';
function myLines() { try { return (JSON.parse(localStorage.getItem(LINES_KEY)) || {})[chartSym] || []; } catch (e) { return []; } }
function saveLines(L) { let all = {}; try { all = JSON.parse(localStorage.getItem(LINES_KEY)) || {}; } catch (e) {} all[chartSym] = L; localStorage.setItem(LINES_KEY, JSON.stringify(all)); }
const srLevels = rows => SR.levels(rows);
function drawSR() {
  if (!lw || !lw.data) return;
  (lw.sr || []).forEach(l => lw.candle.removePriceLine(l)); lw.sr = [];
  const add = (price, color, title, style) => lw.sr.push(lw.candle.createPriceLine({ price, color, lineWidth: 2, lineStyle: style, axisLabelVisible: true, title }));
  if (autoSR) { const L = srLevels(lw.data.k); L.res.forEach(c => add(c.avg, '#ef5350', `rezistență ×${c.n}`, LWC.LineStyle.Solid)); L.sup.forEach(c => add(c.avg, '#26a69a', `suport ×${c.n}`, LWC.LineStyle.Solid)); }
  myLines().forEach(v => add(v, '#f7c548', 'linia mea', LWC.LineStyle.Solid));
}
function toolbar() {
  const t = $('#chartTools'); if (!t) return;
  t.innerHTML = `<button data-act="draw" class="${drawMode ? 'on' : ''}">${drawMode ? 'Atinge graficul la preț…' : '✎ Trage o linie'}</button>
    <button data-act="autosr" class="${autoSR ? 'on' : ''}">Suport/rezistență auto</button>
    <button data-act="clearlines">Șterge liniile mele</button>`;
}
// Testul ideii pe istoric (SIMULARE.md): câte cazuri și cât s-a pierdut în medie la 1 USDT riscat, după costuri.
const SR_TEST = { '5m': ['18.222', '0,60', 'un an'], '10m': ['11.837', '0,50', 'un an'], '15m': ['9.133', '0,42', 'un an'], '1h': ['8.875', '0,24', 'aproape 3 ani'] };
const IV_MS = { '5m': 300000, '10m': 600000, '15m': 900000, '1h': HOUR, '4h': 4 * HOUR, '1d': 24 * HOUR };
const tzShift = t => Math.floor(t / 1000) - new Date(t).getTimezoneOffset() * 60;
function rsiWilder(c, p = 14) {
  const out = new Array(c.length).fill(null); if (c.length <= p) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= p; i++) { const d = c[i] - c[i - 1]; d > 0 ? g += d : l -= d; }
  g /= p; l /= p; out[p] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = p + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (p - 1) + Math.max(d, 0)) / p; l = (l * (p - 1) + Math.max(-d, 0)) / p; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  return out;
}
function emaFull(c, p) { const s = Pilot.emaSeries(c, p); return c.map((_, i) => i >= p - 1 ? s[i - (p - 1)] : null); }
function buildChart() {
  const box = $('#liveChart');
  if (lw) { lw.chart.remove(); lw = null; }
  box.innerHTML = '';
  const chart = LWC.createChart(box, {
    autoSize: true,
    layout: { background: { type: 'solid', color: '#131722' }, textColor: '#b2b5be', fontSize: 11, panes: { separatorColor: '#2a2e39' }, attributionLogo: true },
    grid: { vertLines: { color: '#1e222d' }, horzLines: { color: '#1e222d' } },
    crosshair: { mode: LWC.CrosshairMode.Normal },
    rightPriceScale: { borderColor: '#2a2e39' },
    timeScale: { borderColor: '#2a2e39', timeVisible: chartIv !== '1d', secondsVisible: false, rightOffset: 4 },
    localization: { locale: 'ro-RO' },
  });
  const candle = chart.addSeries(LWC.CandlestickSeries, { upColor: TVC.up, downColor: TVC.down, borderVisible: false, wickUpColor: TVC.up, wickDownColor: TVC.down });
  const vol = chart.addSeries(LWC.HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false });
  vol.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  const ema = {};
  [20, 50, 100, 200].forEach(p => ema[p] = chart.addSeries(LWC.LineSeries, { color: TVC.ema[p], lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }));
  const rsi = chart.addSeries(LWC.LineSeries, { color: '#7e57c2', lineWidth: 1, priceLineVisible: false }, 1);
  [70, 30].forEach(v => rsi.createPriceLine({ price: v, color: '#787b86', lineStyle: LWC.LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false }));
  const hist = chart.addSeries(LWC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, 2);
  const macd = chart.addSeries(LWC.LineSeries, { color: '#2962ff', lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, 2);
  const signal = chart.addSeries(LWC.LineSeries, { color: '#ff6d00', lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, 2);
  const panes = chart.panes(); if (panes[1]) panes[1].setHeight(100); if (panes[2]) panes[2].setHeight(100);
  lw = { chart, candle, vol, ema, rsi, macd, signal, hist, lines: [], key: chartSym + chartIv, data: null };
  chart.subscribeCrosshairMove(prm => legend(prm && prm.time));
  chart.subscribeClick(prm => {
    if (!drawMode || !prm.point) return;
    const v = candle.coordinateToPrice(prm.point.y); if (v == null) return;
    const L = myLines(); L.push(+v.toPrecision(6)); saveLines(L);
    drawMode = false; drawSR(); toolbar();
  });
}
function legend(t) {
  const info = $('#chartInfo'); if (!lw || !lw.data) { info.innerHTML = chartErr || 'Se încarcă prețurile…'; return; }
  const d = lw.data, i = t == null ? d.k.length - 1 : d.t.indexOf(t);
  if (i < 0) return;
  const k = d.k[i], ch = (k.close / k.open - 1) * 100, cl = ch >= 0 ? 'pos' : 'neg';
  const e = p => `<span style="color:${TVC.ema[p]}">EMA${p} ${fmt(d.ema[p][i])}</span>`;
  info.innerHTML = `<b>${chartSym}/USDT · ${chartIv === '1d' ? '1 zi' : chartIv} · ${source || ''}</b><br>
    D <span class="${cl}">${fmt(k.open)}</span> Max <span class="${cl}">${fmt(k.high)}</span> Min <span class="${cl}">${fmt(k.low)}</span> Î <span class="${cl}">${fmt(k.close)}</span> <span class="${cl}">${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%</span><br>
    ${e(20)} ${e(50)} ${e(100)} ${e(200)}<br>
    <span style="color:#7e57c2">RSI 14: ${d.rsi[i] == null ? '–' : d.rsi[i].toFixed(1)}</span> · <span style="color:#2962ff">MACD ${d.macd[i] == null ? '–' : d.macd[i].toPrecision(3)}</span> <span style="color:#ff6d00">semnal ${d.sig[i] == null ? '–' : d.sig[i].toPrecision(3)}</span>`;
}
async function loadChart() {
  const sym = chartSym, iv = chartIv;
  let rows;
  try { rows = iv === '10m' ? SR.aggregate(await klines(sym, '5m', 1000), IV_MS['10m']) : await klines(sym, iv, 520); chartErr = null; }
  catch (e) { chartErr = 'Nu pot citi prețurile acum. Reîncerc în câteva secunde.'; if (!lw || !lw.data) legend(); return; }
  if (sym !== chartSym || iv !== chartIv || !LWC) return;
  if (!lw || lw.key !== sym + iv) buildChart();
  const last = rows[rows.length - 1].close, prec = last >= 1000 ? 1 : last >= 10 ? 2 : last >= 1 ? 3 : 5;
  lw.candle.applyOptions({ priceFormat: { type: 'price', precision: prec, minMove: Math.pow(10, -prec) } });
  const c = rows.map(k => k.close), T = rows.map(k => tzShift(k.time));
  const ema = {}; [20, 50, 100, 200].forEach(p => ema[p] = emaFull(c, p));
  const rsi = rsiWilder(c), e12 = emaFull(c, 12), e26 = emaFull(c, 26);
  const macd = c.map((_, i) => e12[i] != null && e26[i] != null ? e12[i] - e26[i] : null);
  const m0 = macd.findIndex(v => v != null), sigS = Pilot.emaSeries(macd.slice(m0), 9);
  const sig = c.map((_, i) => i - m0 >= 8 ? sigS[i - m0 - 8] : null);
  const first = !lw.data;
  lw.data = { k: rows, t: T, ema, rsi, macd, sig };
  const pts = arr => arr.map((v, i) => v == null ? { time: T[i] } : { time: T[i], value: v });
  lw.candle.setData(rows.map((k, i) => ({ time: T[i], open: k.open, high: k.high, low: k.low, close: k.close })));
  lw.vol.setData(rows.map((k, i) => ({ time: T[i], value: k.volume, color: k.close >= k.open ? 'rgba(38,166,154,.45)' : 'rgba(239,83,80,.45)' })));
  [20, 50, 100, 200].forEach(p => lw.ema[p].setData(pts(ema[p])));
  lw.rsi.setData(pts(rsi)); lw.macd.setData(pts(macd)); lw.signal.setData(pts(sig));
  lw.hist.setData(macd.map((v, i) => v == null || sig[i] == null ? { time: T[i] } : { time: T[i], value: v - sig[i], color: v - sig[i] >= 0 ? '#26a69a' : '#ef5350' }));
  drawSR();
  lw.lines.forEach(l => lw.candle.removePriceLine(l)); lw.lines = [];
  myPos().filter(p => p.sym === sym).flatMap(p => [[p.entry, '#b2b5be', `${p.side} intrare`], [p.sl, '#ef5350', 'stop'], [p.tp, '#26a69a', 'țintă']]).forEach(([v, col, title]) => { if (v) lw.lines.push(lw.candle.createPriceLine({ price: v, color: col, lineStyle: LWC.LineStyle.Dashed, lineWidth: 2, axisLabelVisible: true, title })); });
  const idea = ideaNow(rows, iv);
  if (idea && !myPos().some(p => p.sym === sym)) [[idea.sl, '#ef5350', 'stop idee'], ...idea.tps.map((v, i) => [v, '#26a69a', `TP${i + 1}`])].forEach(([v, col, title]) => lw.lines.push(lw.candle.createPriceLine({ price: v, color: col, lineStyle: LWC.LineStyle.Dashed, lineWidth: 2, axisLabelVisible: true, title })));
  renderIdea(rows, iv, idea);
  if (first) lw.chart.timeScale().setVisibleLogicalRange({ from: rows.length - 90, to: rows.length + 3 });
  legend();
}
// ---------- ideea de pe grafic: străpungere și revenire la suport/rezistență (sr.js) ----------
function ideaNow(rows, iv) {
  const now = Date.now(), closed = rows.filter(k => k.time + IV_MS[iv] <= now), last = closed[closed.length - 1];
  if (!SR_TEST[iv] || closed.length < 210 || now - last.time > 3 * IV_MS[iv]) return null; // date puține sau vechi: nicio idee
  return SR.setup(closed, rows[rows.length - 1].close);
}
function renderIdea(rows, iv, x) {
  const el = $('#idea'); if (!el) return;
  if (!SR_TEST[iv]) { el.innerHTML = ''; return; } // 4h și 1 zi nu sunt testate
  const price = rows[rows.length - 1].close, per = v => `${Math.round(v * 100)}%`;
  if (!x) {
    const L = SR.levels(rows), by = (a, b) => Math.abs(a.avg - price) - Math.abs(b.avg - price), s = L.sup.sort(by)[0], q = L.res.sort(by)[0];
    el.innerHTML = `<div class="today"><div class="head">Aștept · ${chartSym} pe ${iv}</div><div class="date">${s ? `<b class="up">LONG</b> dacă prețul coboară puțin sub suportul <b>${fmt(s.avg)}</b> și revine peste el.<br>` : ''}${q ? `<b class="down">SHORT</b> dacă urcă puțin peste rezistența <b>${fmt(q.avg)}</b> și revine sub ea.` : ''}${!s && !q ? 'Nu văd un suport sau o rezistență clară aici.' : ''}</div></div>`;
    return;
  }
  const long = x.d > 0, ago1 = x.age ? `acum ${x.age} ${x.age === 1 ? 'lumânare' : 'lumânări'}` : 'la ultima lumânare închisă';
  el.innerHTML = `<div class="my ${long ? 'plus' : 'minus'}"><div class="mh"><b class="${long ? 'up' : 'down'}">${x.side} ${chartSym}</b><span>${iv} · de test</span></div>
    <div class="say">Prețul a trecut ${long ? 'sub suportul' : 'peste rezistența'} ${fmt(x.level)} și a revenit, ${ago1}.</div>
    <div class="ends"><span>Preț acum<b>${fmt(price)}</b></span><span>Stop<b class="down">${fmt(x.sl)}</b></span><span>Șansă la ${long ? 'rezistență' : 'suport'}<b>${per(x.p[2])}</b></span></div>
    <table class="mini"><tr><th>Ținte</th><th>Preț</th><th>Șansă înainte de stop</th></tr>${x.tps.map((t, i) => `<tr><td>${i === 2 ? `TP3, cel mare` : `TP${i + 1}, o treime`}</td><td>${fmt(t)}</td><td>${x.p[i] == null ? 'depășit' : per(x.p[i])}</td></tr>`).join('')}</table>
    <small class="muted">Șansa vine din distanța până la stop și țintă și s-a potrivit pe ${SR_TEST[iv][0]} de cazuri din ${SR_TEST[iv][2]}. <b>După comisioane, ideea a pierdut în medie ${SR_TEST[iv][1]} USDT la fiecare 1 USDT riscat</b>, deci e de test, nu recomandare de intrare.</small></div>`;
}
function chartLoop() {
  clearInterval(chartTimer);
  chartTimer = setInterval(() => { if (tab === 'grafic' && !document.hidden) loadChart(); }, 5000);
}
function showTv() {
  embed('#tvChart', 'advanced-chart', {
    symbol: `BINANCE:${chartSym}USDT`, interval: TV_IV[chartIv], theme: 'dark', style: '1', locale: 'ro', timezone: 'Europe/Bucharest',
    autosize: true, hide_side_toolbar: true, allow_symbol_change: false, backgroundColor: 'rgba(7,11,20,1)',
    studies: [20, 50, 100, 200].map(length => ({ id: 'MAExp@tv-basicstudies', inputs: { length } })).concat(['RSI@tv-basicstudies', 'MACD@tv-basicstudies']),
  });
  $('#tvChart').hidden = false;
  embed('#tvTech', 'technical-analysis', {
    interval: chartIv === '1d' ? '1D' : chartIv, width: '100%', height: 420, isTransparent: true,
    symbol: `BINANCE:${chartSym}USDT`, showIntervalTabs: true, displayMode: 'single', locale: 'ro', colorTheme: 'dark',
  });
}
// Marcajul oficial TradingView. Dacă widgetul nu apare (blocat sau fără rețea),
// arătăm un buton care deschide graficul direct în TradingView.
function embed(sel, name, cfg) {
  const box = $(sel);
  box.innerHTML = '<div class="tradingview-widget-container" style="height:100%;width:100%"><div class="tradingview-widget-container__widget" style="height:100%;width:100%"></div></div>';
  const sc = document.createElement('script');
  sc.type = 'text/javascript';
  sc.src = `https://s3.tradingview.com/external-embedding/embed-widget-${name}.js`;
  sc.async = true;
  sc.textContent = JSON.stringify(cfg);
  box.firstChild.appendChild(sc);
  const sym = (cfg.symbol || 'BINANCE:BTCUSDT');
  setTimeout(() => {
    if (box.querySelector('iframe')) return;
    const url = name === 'events' ? 'https://www.tradingview.com/economic-calendar/' : name === 'timeline' ? 'https://www.tradingview.com/news/markets/crypto/' : `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(sym)}`;
    box.innerHTML = `<div class="tvfail"><p>TradingView nu s-a încărcat în pagină.</p><a class="btn" href="${url}" target="_blank" rel="noopener">Deschide în TradingView</a></div>`;
  }, 12000);
}

// ---------- evenimente ----------
function go(t) { if (t === 'avansat') t = advTab; if (ADV.includes(t)) advTab = t; tab = t; render(); if (t === 'grafic') { const my = myPos().find(p => SYMBOLS.includes(p.sym)); if (!chartPicked && my) chartSym = my.sym; renderChart(); chartLoop(); } window.scrollTo(0, 0); }
document.addEventListener('click', async e => {
  const pk = e.target.closest('[data-pick]');
  if (pk) { [sigTid, sigSym] = pk.dataset.pick.split(':'); render(); document.querySelector('#semnale .seg') && document.querySelector('#semnale .seg').scrollIntoView({ behavior: 'smooth' }); return; }
  const g = e.target.closest('[data-goto]');
  if (g) { sigSym = g.dataset.goto; sigTid = 'h1'; go('semnale'); return; }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.mine) { mineAct(b.dataset.mine); return; }
  if (b.dataset.link) { linkAct(b.dataset.link, b); return; }
  if (b.dataset.val) { b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); return; }
  if (b.dataset.tab) go(b.dataset.tab);
  if (b.dataset.sym) { sigSym = b.dataset.sym; render(); }
  if (b.dataset.sigtid) { sigTid = b.dataset.sigtid; render(); }
  if (b.dataset.autotid) { autoTid = b.dataset.autotid; render(); }
  if (b.dataset.chart) { chartPicked = true; chartSym = b.dataset.chart; renderChart(); }
  if (b.dataset.iv) { chartIv = b.dataset.iv; renderChart(); }
  if (b.dataset.slip) { S.settings.slip = b.dataset.slip; save(); render(); }
  if (b.dataset.lev) { S.settings.leverage = Math.min(P.MAX_LEVERAGE, +b.dataset.lev); save(); render(); }
  if (b.dataset.copy) { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copiat ✓'; } catch (_) {} }
  if (b.dataset.act === 'refresh') { b.textContent = 'Se actualizează…'; refresh(); }
  if (b.dataset.act === 'export') exportCsv();
  if (b.dataset.futlev) { S.settings.futLev = +b.dataset.futlev; save(); render(); }
  if (b.dataset.act === 'futbal') { const v = parseFloat((prompt('Câți USDT iei în calcul pe futures?', futBal()) || '').replace(',', '.')); if (v > 0) { S.settings.futBalance = v; save(); render(); } }
  if (b.dataset.act === 'paperexport') paperCsv();
  if (b.dataset.act === 'wf') runWalkForward();
  if (b.dataset.act === 'wfold') runOldPeriod();
  if (b.dataset.act === 'draw') { drawMode = !drawMode; toolbar(); }
  if (b.dataset.act === 'autosr') { autoSR = !autoSR; drawSR(); toolbar(); }
  if (b.dataset.act === 'clearlines') { saveLines([]); drawSR(); }
  if (b.dataset.act === 'tv') { b.hidden = true; showTv(); }
  if (b.dataset.act === 'reset' && confirm('Ștergi toate pozițiile și istoricul simulării?')) { S = defaults(); save(); refresh(); }
});
document.addEventListener('change', async e => {
  if (e.target.id === 'balance') { S.settings.balance = Math.max(10, +e.target.value || 100); save(); }
  if (e.target.id === 'feeMaker') { const v = +e.target.value; if (v >= 0 && v <= 0.5) { S.settings.feeMaker = v / 100; save(); } }
  if (e.target.id === 'feeRate') { const v = +e.target.value; if (v >= 0 && v <= 0.5) { S.settings.feeRate = v / 100; save(); } }
  if (e.target.id === 'funding8h') { const v = +e.target.value; if (Math.abs(v) <= 1) { S.settings.funding8h = v / 100; save(); } }
  if (e.target.id === 'margin') { S.settings.margin = Math.max(10, +e.target.value || 100); save(); }
  if (e.target.id === 'notifOld') { S.settings.notifyOld = e.target.checked; save(); }
  if (e.target.id === 'autoSw') { S.settings.auto = e.target.checked; save(); }
  if (e.target.id === 'notif') {
    let ok = e.target.checked;
    if (ok && 'Notification' in window && Notification.permission !== 'granted') ok = (await Notification.requestPermission()) === 'granted';
    S.settings.notify = ok; e.target.checked = ok; save();
  }
});
function exportCsv() {
  const head = 'pista,model,simbol,directie,levier,marja,reguli,deschis,inchis,pret_semnal,intrare_trigger,intrare_executie,iesire_trigger,iesire_executie,motiv,ore,brut_usdt,comision_usdt,slippage_usdt,funding_usdt,net_usdt,net_pe_marja_pct,rezultat_R,sursa,interval';
  const u = (r, k) => r[k] == null ? '' : (r[k] * r.margin).toFixed(4);
  const lines = allLog().map(r => [r.track || 'h1', r.model || 'vechi', r.sym, r.side, r.leverage, r.margin, r.rules, new Date(r.openedAt).toISOString(), new Date(r.closedAt).toISOString(),
    r.signalPrice ?? '', r.entryTrigger ?? '', r.entry, r.exitTrigger ?? '', r.exit, r.reason, r.hours, u(r, 'gross'), u(r, 'fees'), u(r, 'slip'), u(r, 'funding'), (r.net * r.margin).toFixed(4), (r.net * 100).toFixed(4), r.riskFrac ? (r.net / r.riskFrac).toFixed(3) : '', r.src || '', r.iv || ''].join(','));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([[head, ...lines].join('\n')], { type: 'text/csv' }));
  a.download = 'pilot-crypto-istoric.csv'; a.click();
}

// Actualizare automată: când pe server apare o versiune nouă, pagina se reîncarcă singură.
var APP_VERSION = '29';
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
}
async function checkVersion() {
  try {
    const v = (await (await fetch('version.txt?t=' + Date.now(), { cache: 'no-store' })).text()).trim();
    if (v && v !== APP_VERSION) {
      const reg = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
      location.reload();
    }
  } catch (e) {}
}
checkVersion();
setInterval(checkVersion, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkVersion(); refresh(); } });
render();
refresh();
setInterval(refresh, 60000);
mineTick();
