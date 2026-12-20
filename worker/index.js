// Worker de Cloudflare. Los archivos del sitio se sirven directo (sin pasar por acá); el Worker atiende
// /api/* y las páginas (configurado en wrangler.jsonc, run_worker_first). De cada página que se sirve
// registra la visita: IP, país, ciudad, red, página, de dónde vino y navegador. Queda en los registros del
// Worker (panel de Cloudflare) y, si está la base D1 "dolarahora-visitas" (binding VISITAS), en la tabla visitas.
//
// /api/cotizaciones?s=^VIX,GC=F,...  → último precio y cierre anterior de cada símbolo (Yahoo Finance).
// Yahoo no deja que el navegador lo consulte directo; este Worker hace de intermediario,
// solo para los símbolos que usa el sitio y con un minuto de caché por símbolo.
//
// /api/mercado?p=arg_bonds,arg_notes&s=AL30,AL30D → panel de data912 (acciones, bonos, CEDEARs, ADRs) en formato
// compacto: { panel: { t, r: [[símbolo, precio, var %, compra, venta, volumen], ...] } }. s (opcional) filtra especies.
// 30 segundos de caché: todos los visitantes comparten la misma consulta.
//
// /api/historia?t=AL30D&c=bonds|stocks → cierres diarios de los últimos 5 años en data912: { t, p: [[fecha, cierre], ...] }. Una hora de caché.
//
// /api/combustibles → precios en surtidor por producto y provincia (ver más abajo).
// /api/fred?id=SERIE&cosd=AAAA-MM-DD → CSV de FRED tal cual (ver más abajo).
// /api/agro → última rueda del Mercado Agroganadero (kilo vivo por categoría, INMAG, IGMAG) y pizarra de granos
// de Rosario: { t, hacienda, pizarra }. Cinco minutos de caché. Los lectores están en src/lib/agro-fuentes.ts.
//
// /api/bcra?ids=1,5,44 → dos últimos valores de cada variable de la API de estadísticas monetarias del BCRA:
// { t, v: { id: [[fecha, valor], [fecha, valor]] } }. Quince minutos de caché.

import { BCR_PIZARRA, hacienda, leerPizarra } from '../src/lib/agro-fuentes.ts';
import { ENERGIA_PAQUETE, resumirSurtidor, urlPreciosVigentes } from '../src/lib/surtidor.ts';

const PERMITIDOS = new Set([
  '^VIX', 'DX-Y.NYB', '^TNX', 'ZN=F', '^GSPC', 'ES=F', 'QQQ', 'NQ=F', '^DJI', 'YM=F',
  'GC=F', 'BZ=F', 'CL=F', 'ZS=F', 'HG=F', 'ITA', 'EUAD', 'TTF=F', 'ZW=F',
  'MU', '000660.KS', '005930.KS', 'SNDK', 'NVDA', 'TSM', '^SOX',
  'ZC=F', 'ZM=F', 'ZL=F', 'LE=F',
  'EURUSD=X', 'GBPUSD=X', 'JPY=X', 'CNY=X', 'CHF=X', 'BRL=X', 'MXN=X', 'CLP=X', 'COP=X', 'PEN=X', 'UYU=X',
  '^MERV', '^BVSP', '^MXX', '^IPSA', '^STOXX50E', '^GDAXI', '^FTSE', '^FCHI', '^IBEX', '^N225', '^HSI', '000001.SS', '^KS11', '^BSESN', 'EEM',
  '^IRX', '^FVX', '^TYX', 'SI=F', 'PL=F', 'NG=F', 'URA', 'LIT', 'YPF', 'VIST', 'PAM', 'HRC=F', 'HO=F',
]);
const FUTURO_DXY = /^DX[HMUZ]\d{2}\.NYB$/;
const CACHE_SEG = 60;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/cotizaciones') return cotizaciones(url, ctx);
    if (url.pathname === '/api/mercado') return mercado(url, ctx);
    if (url.pathname === '/api/historia') return historia(url, ctx);
    if (url.pathname === '/api/agro') return agro(ctx);
    if (url.pathname === '/api/bcra') return bcra(url, ctx);
    if (url.pathname === '/api/combustibles') return combustibles(ctx);
    if (url.pathname === '/api/fred') return fred(url, ctx);
    const res = await env.ASSETS.fetch(request);
    if (request.method === 'GET' && !url.pathname.startsWith('/api/') && (res.headers.get('content-type') || '').includes('text/html')) {
      ctx.waitUntil(registrarVisita(request, url, res.status, env));
    }
    return res;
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

const PANELES = new Set(['arg_stocks', 'arg_bonds', 'arg_cedears', 'arg_notes', 'arg_corp', 'usa_adrs', 'usa_stocks']);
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

const HISTORIA_SEG = 3600;

async function historia(url, ctx) {
  const t = (url.searchParams.get('t') || '').toUpperCase();
  const tipo = { stocks: 'stocks', cedears: 'cedears' }[url.searchParams.get('c')] || 'bonds';
  const respuesta = (cuerpo, status = 200, seg = HISTORIA_SEG) =>
    new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${seg}` } });
  if (!/^[A-Z0-9.]{2,10}$/.test(t)) return respuesta({ error: 'especie inválida' }, 400, 60);
  const cache = caches.default;
  const clave = new Request(`https://cache.dolarahora.com.ar/historia/${tipo}/${t}`);
  const guardada = await cache.match(clave);
  if (guardada) return guardada;
  try {
    const r = await fetch(`https://data912.com/historical/${tipo}/${encodeURIComponent(t)}`, { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (compatible; dolarahora/1.0)' } });
    if (!r.ok) return respuesta({ error: `data912 ${r.status}` }, 502, 60);
    const filas = await r.json();
    const p = (Array.isArray(filas) ? filas : [])
      .filter((f) => f && typeof f.date === 'string' && typeof f.c === 'number' && f.c > 0)
      .map((f) => [f.date.slice(0, 10), f.c])
      .sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (p.length) {
      // Solo los últimos 5 años (las acciones traen historia desde 2001)
      const desde = new Date(Date.parse(p[p.length - 1][0]) - 1830 * 864e5).toISOString().slice(0, 10);
      p.splice(0, p.findIndex((x) => x[0] >= desde));
    }
    if (!p.length) return respuesta({ error: 'sin datos' }, 404, 600);
    const res = respuesta({ t, p });
    ctx.waitUntil(cache.put(clave, res.clone()));
    return res;
  } catch {
    return respuesta({ error: 'data912 no responde' }, 502, 60);
  }
}

const AGRO_SEG = 300;
const NAVEGADOR = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'accept-language': 'es-AR,es;q=0.9',
};

async function agro(ctx) {
  const cache = caches.default;
  const clave = new Request('https://cache.dolarahora.com.ar/agro');
  const guardada = await cache.match(clave);
  if (guardada) return guardada;
  const pedir = async (u, cuerpo) => {
    const r = await fetch(u, { method: 'POST', body: cuerpo, headers: { ...NAVEGADOR, 'content-type': 'application/x-www-form-urlencoded' } });
    if (!r.ok) throw new Error(`MAG ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const [h, p] = await Promise.allSettled([
    hacienda(pedir),
    fetch(BCR_PIZARRA, { headers: NAVEGADOR }).then(async (r) => {
      if (!r.ok) throw new Error(`BCR ${r.status}`);
      return leerPizarra(await r.text());
    }),
  ]);
  const cuerpo = {
    t: Date.now(),
    hacienda: h.status === 'fulfilled' ? h.value : null,
    pizarra: p.status === 'fulfilled' ? p.value : null,
    errores: [h, p].filter((x) => x.status === 'rejected').map((x) => String(x.reason?.message ?? x.reason)),
  };
  const ok = cuerpo.hacienda || cuerpo.pizarra;
  const res = new Response(JSON.stringify(cuerpo), {
    status: ok ? 200 : 502,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${ok ? AGRO_SEG : 60}` },
  });
  if (ok) ctx.waitUntil(cache.put(clave, res.clone()));
  return res;
}

// /api/combustibles → mediana de los precios en surtidor por producto y provincia (src/lib/surtidor.ts).
// La pide la página: el servidor de Energía no atiende conexiones desde fuera del país, así que solo
// responde cuando el pedido entra a Cloudflare en la Argentina. Seis horas de caché.
const COMBUSTIBLES_SEG = 21600;

async function combustibles(ctx) {
  const cache = caches.default;
  const clave = new Request('https://cache.dolarahora.com.ar/combustibles');
  const guardada = await cache.match(clave);
  if (guardada) return guardada;
  try {
    const pkg = await fetch(ENERGIA_PAQUETE, { headers: NAVEGADOR });
    if (!pkg.ok) throw new Error(`Energía ${pkg.status}`);
    const r = await fetch(urlPreciosVigentes(await pkg.json()), { headers: NAVEGADOR });
    if (!r.ok) throw new Error(`Energía ${r.status}`);
    const res = new Response(JSON.stringify({ t: Date.now(), ...resumirSurtidor(new Uint8Array(await r.arrayBuffer())) }), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${COMBUSTIBLES_SEG}` },
    });
    ctx.waitUntil(cache.put(clave, res.clone()));
    return res;
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
}

// /api/fred → planilla CSV de una serie de FRED, tal cual. La usa el build (src/lib/upstream.ts):
// FRED rechaza los pedidos que salen de GitHub. Seis horas de caché.
const FRED_SEG = 21600;

async function fred(url, ctx) {
  const id = url.searchParams.get('id') || '';
  const cosd = url.searchParams.get('cosd') || '';
  if (!/^[A-Z0-9]{2,24}$/.test(id) || (cosd && !/^\d{4}-\d{2}-\d{2}$/.test(cosd))) {
    return new Response('serie inválida', { status: 400, headers: { 'cache-control': 'no-store' } });
  }
  const destino = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}${cosd ? `&cosd=${cosd}` : ''}`;
  const cache = caches.default;
  const clave = new Request(destino);
  const guardada = await cache.match(clave);
  if (guardada) return guardada;
  const r = await fetch(destino, { headers: { ...NAVEGADOR, accept: 'text/csv,*/*' } });
  const texto = r.ok ? await r.text() : '';
  if (!r.ok || !/^observation_date,|^DATE,/i.test(texto)) {
    return new Response(`FRED ${r.status}`, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
  const res = new Response(texto, { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': `public, max-age=${FRED_SEG}` } });
  ctx.waitUntil(cache.put(clave, res.clone()));
  return res;
}

const BCRA_SEG = 900;

async function bcra(url, ctx) {
  const ids = [...new Set((url.searchParams.get('ids') || '').split(','))].filter((x) => /^\d{1,4}$/.test(x)).sort((a, b) => a - b).slice(0, 45);
  const cache = caches.default;
  const clave = new Request(`https://cache.dolarahora.com.ar/bcra/${ids.join(',')}`);
  const guardada = await cache.match(clave);
  if (guardada) return guardada;
  const v = {};
  await Promise.all(
    ids.map(async (id) => {
      try {
        const r = await fetch(`https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/${id}?limit=2`, { headers: { accept: 'application/json' } });
        if (!r.ok) return;
        const j = await r.json();
        const d = (j.results?.[0]?.detalle ?? []).filter((x) => typeof x.valor === 'number' && /^\d{4}-\d{2}-\d{2}/.test(x.fecha));
        if (d.length) v[id] = d.slice(0, 2).map((x) => [x.fecha.slice(0, 10), x.valor]);
      } catch {
        // sin dato para esta variable
      }
    }),
  );
  const ok = Object.keys(v).length > 0;
  const res = new Response(JSON.stringify({ t: Date.now(), v }), {
    status: ok ? 200 : 502,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${ok ? BCRA_SEG : 60}` },
  });
  if (ok) ctx.waitUntil(cache.put(clave, res.clone()));
  return res;
}

// ---- Registro de visitas ----

const ESQUEMA_VISITAS = [
  'CREATE TABLE IF NOT EXISTS visitas (id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT NOT NULL, ip TEXT, pais TEXT, region TEXT, ciudad TEXT, red TEXT, pagina TEXT, viene_de TEXT, navegador TEXT, estado INTEGER)',
  'CREATE INDEX IF NOT EXISTS visitas_fecha ON visitas (fecha)',
  'CREATE INDEX IF NOT EXISTS visitas_ip ON visitas (ip)',
];
let tablaVisitas = false;

async function registrarVisita(request, url, estado, env) {
  const cf = request.cf || {};
  const v = {
    fecha: new Date().toISOString(),
    ip: request.headers.get('cf-connecting-ip') || '',
    pais: cf.country || '',
    region: cf.region || '',
    ciudad: cf.city || '',
    red: cf.asOrganization || (cf.asn ? `AS${cf.asn}` : ''),
    pagina: url.pathname + url.search,
    viene_de: (request.headers.get('referer') || '').slice(0, 500),
    navegador: (request.headers.get('user-agent') || '').slice(0, 500),
    estado,
  };
  console.log(JSON.stringify({ visita: v }));
  if (!env.VISITAS) return;
  try {
    if (!tablaVisitas) {
      await env.VISITAS.batch(ESQUEMA_VISITAS.map((q) => env.VISITAS.prepare(q)));
      tablaVisitas = true;
    }
    await env.VISITAS.prepare(
      'INSERT INTO visitas (fecha, ip, pais, region, ciudad, red, pagina, viene_de, navegador, estado) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)',
    )
      .bind(v.fecha, v.ip, v.pais, v.region, v.ciudad, v.red, v.pagina, v.viene_de, v.navegador, v.estado)
      .run();
  } catch (e) {
    console.error(`visitas: no se pudo guardar en D1: ${e?.message ?? e}`);
  }
}
