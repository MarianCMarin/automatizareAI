// Cloudul Crypto AI: citește pozițiile din Pionex cu o cheie „doar citire” și le dă numai aplicației care știe codul.
// Știe să ceară de la Pionex doar cele 3 adrese de mai jos, toate GET. Nu există cod care pune ordine sau mută bani.
// Secrete (doar în Cloudflare, niciodată aici): PIONEX_KEY, PIONEX_SECRET, APP_CODE.
const ORIGIN = 'https://mariancmarin.github.io';
const API = 'https://api.pionex.com';
const POS = ['positionId', 'symbol', 'isolatedMode', 'netSize', 'avgPrice', 'markPrice', 'liquidationPrice', 'leverage', 'createTime', 'updateTime'];
const TRG = ['symbol', 'triggerType', 'triggerPrice', 'triggerPositionId', 'state', 'type', 'side'];
const OLD = ['positionId', 'symbol', 'sizeLong', 'sizeShort', 'amountLong', 'amountShort', 'amountSettled', 'amountLiquidated', 'createTime', 'updateTime'];

const enc = new TextEncoder();
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
const reply = (o, status = 200) => new Response(status === 204 ? null : JSON.stringify(o), { status, headers: {
  'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': ORIGIN, vary: 'Origin',
  'access-control-allow-headers': 'authorization', 'access-control-allow-methods': 'GET', 'access-control-max-age': '86400' } });

async function same(a, b) {
  const h = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
// Semnătura Pionex: HMAC-SHA256 hex peste METODĂ + cale + ? + parametri în ordine alfabetică, cu timestamp.
export async function sign(secret, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function ask(env, path, params = {}) {
  const q = { ...params, timestamp: Date.now() }, url = `${path}?${Object.keys(q).sort().map(k => `${k}=${q[k]}`).join('&')}`;
  const r = await fetch(API + url, { method: 'GET', headers: { 'PIONEX-KEY': env.PIONEX_KEY.trim(), 'PIONEX-SIGNATURE': await sign(env.PIONEX_SECRET.trim(), 'GET' + url) } });
  if (r.status === 429) throw new Error('LIMITA');
  const j = await r.json().catch(() => null);
  if (!j || j.result !== true) throw new Error(String((j && j.code) || `HTTP_${r.status}`).slice(0, 60));
  return j.data || {};
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return reply(null, 204);
    if (req.method !== 'GET') return reply({ error: 'DOAR_CITIRE' }, 405);
    if (!env.PIONEX_KEY || !env.PIONEX_SECRET || String(env.APP_CODE || '').trim().length < 20) return reply({ error: 'LIPSESC_SECRETE' }, 503);
    const code = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!await same(code, env.APP_CODE.trim())) return reply({ error: 'COD_GRESIT' }, 401);
    const path = new URL(req.url).pathname;
    try {
      if (path === '/stare') {
        const [p, t] = await Promise.all([
          ask(env, '/uapi/v1/account/positions'),
          ask(env, '/uapi/v1/trade/allTriggers', { limit: 500, triggerFunction: 'NORMAL,POSITION' }).catch(() => null), // fără ele, aplicația spune că nu vede stopul
        ]);
        return reply({ at: Date.now(), positions: (p.positions || []).map(x => pick(x, POS)),
          triggers: t && (t.triggers || []).filter(x => x.state === 'SUBMITTED' || x.state === 'WAITING').map(x => pick(x, TRG)) });
      }
      if (path === '/inchise') {
        const h = await ask(env, '/uapi/v1/account/historyPositions', { limit: 10 });
        return reply({ at: Date.now(), positions: (h.positions || []).map(x => pick(x, OLD)) });
      }
      return reply({ error: 'NU_EXISTA' }, 404);
    } catch (e) { return reply({ error: e.message }, e.message === 'LIMITA' ? 429 : 502); }
  },
};
