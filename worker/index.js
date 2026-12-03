// Worker de Cloudflare. Los archivos del sitio se sirven directo (sin pasar por acá);
// el Worker solo atiende /api/*, configurado en wrangler.jsonc (run_worker_first).
//
// /api/cotizaciones?s=^VIX,GC=F,...  → último precio y cierre anterior de cada símbolo (Yahoo Finance).
// Yahoo no deja que el navegador lo consulte directo; este Worker hace de intermediario,
// solo para los símbolos que usa el sitio y con un minuto de caché por símbolo.
//
// /api/mercado?p=arg_bonds,arg_notes&s=AL30,AL30D → panel de data912 (acciones, bonos, CEDEARs, ADRs) en formato
// compacto: { panel: { t, r: [[símbolo, precio, var %, compra, venta, volumen], ...] } }. s (opcional) filtra especies.
// 30 segundos de caché: todos los visitantes comparten la misma consulta.

const PERMITIDOS = new Set([
  '^VIX', 'DX-Y.NYB', '^TNX', 'ZN=F', '^GSPC', 'ES=F', 'QQQ', 'NQ=F', '^DJI', 'YM=F',
  'GC=F', 'BZ=F', 'CL=F', 'ZS=F', 'HG=F', 'ITA', 'EUAD', 'TTF=F', 'ZW=F',
  'MU', '000660.KS', '005930.KS', 'SNDK', 'NVDA', 'TSM', '^SOX',
]);
const FUTURO_DXY = /^DX[HMUZ]\d{2}\.NYB$/;
const CACHE_SEG = 60;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/cotizaciones') return cotizaciones(url, ctx);
    if (url.pathname === '/api/mercado') return mercado(url, ctx);
    return env.ASSETS.fetch(request);
  },
};

async function cotizaciones(url, ctx) {
  const pedidos = (url.searchParams.get('s') || '').split(',').filter((s) => PERMITIDOS.has(s) || FUTURO_DXY.test(s));
  const simbolos = [...new Set(pedidos)].slice(0, 25);
  const out = {};
  await Promise.all(
    simbolos.map(async (s) => {
      const q = await cotizacion(s, ctx);
      if (q) out[s] = q;
    }),
  );
  return new Response(JSON.stringify(out), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${CACHE_SEG}` },
  });
}

async function cotizacion(simbolo, ctx) {
  const cache = caches.default;
  const clave = new Request(`https://cache.dolarahora.com.ar/cotizacion/${encodeURIComponent(simbolo)}`);
  const guardada = await cache.match(clave);
  if (guardada) return guardada.json();
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?range=1d&interval=1h`, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; dolarahora/1.0)', accept: 'application/json' },
    });
    if (!r.ok) return null;
    const m = (await r.json())?.chart?.result?.[0]?.meta;
    if (!m || !(m.regularMarketPrice > 0)) return null;
    const q = { p: m.regularMarketPrice, c: m.chartPreviousClose ?? m.previousClose ?? null, t: m.regularMarketTime ?? null };
    ctx.waitUntil(cache.put(clave, new Response(JSON.stringify(q), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${CACHE_SEG}` } })));
    return q;
  } catch {
    return null;
  }
}

const PANELES = new Set(['arg_stocks', 'arg_bonds', 'arg_cedears', 'arg_notes', 'usa_adrs', 'usa_stocks']);
const MERCADO_SEG = 30;

async function mercado(url, ctx) {
  const pedidos = [...new Set((url.searchParams.get('p') || '').split(','))].filter((p) => PANELES.has(p)).slice(0, 4);
  const s = (url.searchParams.get('s') || '').split(',').filter(Boolean);
  const solo = s.length ? new Set(s.slice(0, 600)) : null;
  const out = {};
  await Promise.all(
    pedidos.map(async (p) => {
      const d = await panel(p, ctx);
      if (d) out[p] = solo ? { t: d.t, r: d.r.filter((f) => solo.has(f[0])) } : d;
    }),
  );
  return new Response(JSON.stringify(out), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${MERCADO_SEG}` },
  });
}

async function panel(p, ctx) {
  const cache = caches.default;
  const clave = new Request(`https://cache.dolarahora.com.ar/mercado/${p}`);
  const guardada = await cache.match(clave);
  if (guardada) return guardada.json();
  try {
    const r = await fetch(`https://data912.com/live/${p}`, { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (compatible; dolarahora/1.0)' } });
    if (!r.ok) return null;
    const filas = await r.json();
    if (!Array.isArray(filas)) return null;
    const n = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
    const d = {
      t: Date.parse(r.headers.get('last-modified') || '') || Date.now(),
      r: filas.filter((f) => f && f.symbol).map((f) => [f.symbol, n(f.c), n(f.pct_change), n(f.px_bid), n(f.px_ask), n(f.v)]),
    };
    ctx.waitUntil(cache.put(clave, new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${MERCADO_SEG}` } })));
    return d;
  } catch {
    return null;
  }
}
