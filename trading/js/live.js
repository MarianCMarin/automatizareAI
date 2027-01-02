// Crypto AI — pozițiile reale citite automat din Pionex, prin cloudul privat (cloud/worker.js). Aici e doar calculul.
(function (root) {
  'use strict';
  const num = x => { const v = Number(x); return Number.isFinite(v) ? v : 0; }, coin = s => String(s || '').split('_')[0];
  // Poziția Pionex în forma folosită de cardul „Poziția mea” (mine.js). Stopul și ținta vin din ordinele TP/SL active.
  function positions(data) {
    const T = data.triggers;
    return (data.positions || []).filter(x => num(x.netSize) && num(x.avgPrice) > 0).map(x => {
      const net = num(x.netSize), d = net > 0 ? 1 : -1, entry = num(x.avgPrice), lev = num(x.leverage) || 1, mark = num(x.markPrice) || entry;
      const own = (T || []).filter(t => t.symbol === x.symbol && num(t.triggerPrice) > 0 && (t.triggerPositionId ? t.triggerPositionId === x.positionId : t.side === (d > 0 ? 'SELL' : 'BUY')));
      const at = k => own.filter(t => t.triggerType === k).map(t => num(t.triggerPrice)), down = at('LESS_EQUAL'), up = at('GREATER_EQUAL');
      const low = down.length ? Math.max(...down) : null, high = up.length ? Math.min(...up) : null; // cel mai apropiat de preț
      return { id: String(x.positionId), sym: coin(x.symbol), side: d > 0 ? 'LONG' : 'SHORT', entry, lev, margin: Math.abs(net) * entry / lev, mark,
        sl: d > 0 ? low : high, tp: d > 0 ? high : low, noTriggers: !T, liq: num(x.liquidationPrice) || null, since: num(x.createTime) };
    });
  }
  // Ce a dispărut între două citiri reușite = s-a închis.
  const gone = (before, now) => before.filter(p => !now.some(q => q.id === p.id));
  // Rezultatul unei poziții închise: tot ce s-a încasat minus tot ce s-a plătit.
  function closed(h) {
    const long = num(h.sizeLong), short = Math.abs(num(h.sizeShort));
    return { id: String(h.positionId), sym: coin(h.symbol), at: num(h.updateTime), pnl: ['amountLong', 'amountShort', 'amountSettled', 'amountLiquidated'].reduce((s, k) => s + num(h[k]), 0), liquidated: !!num(h.amountLiquidated), ok: long > 0 || short > 0 };
  }
  // Codul se trimite doar spre o adresă https de la Cloudflare Workers.
  function address(txt) {
    try { const u = new URL(/^https?:/i.test(txt.trim()) ? txt.trim() : 'https://' + txt.trim()); return u.protocol === 'https:' && u.hostname.endsWith('.workers.dev') ? u.origin : null; } catch (e) { return null; }
  }
  const api = { positions, gone, closed, address };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Live = api;
})(typeof self !== 'undefined' ? self : this);
