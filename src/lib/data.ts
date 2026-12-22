// Arma todos los datos del sitio una sola vez por build.
// Si una fuente falla, reutiliza esa parte del último snapshot publicado
// (https://<dominio>/data/snapshot.json) y la marca como "stale".
import { readFile } from 'node:fs/promises';
import { SITE } from '../site.config';
import {
  buildDollars, fetchCauciones, fetchComprasBcra, fetchFuturos, fetchCrypto, fetchDollarHistories, fetchDollarQuotes, fetchFx, fetchInflacion, fetchMarket, fetchMerval, fetchRiesgo,
} from './sources';
import { fetchJSON } from './upstream';
import type { Merval, SiteData, SourceKey, SourceStatus, Point } from './types';

type Settled<T> = { ok: true; value: T } | { ok: false; error: string };
const settle = <T>(p: Promise<T>): Promise<Settled<T>> =>
  p.then((value) => ({ ok: true as const, value })).catch((e) => ({ ok: false as const, error: String(e?.message ?? e) }));

async function loadPrevious(): Promise<SiteData | null> {
  try {
    if (process.env.PREV_SNAPSHOT_FILE) return JSON.parse(await readFile(process.env.PREV_SNAPSHOT_FILE, 'utf8'));
    if (process.env.MOCK_UPSTREAM && !process.env.PREV_SNAPSHOT_URL) return null;
    const url = process.env.PREV_SNAPSHOT_URL || `${SITE.url}/data/snapshot.json`;
    const data = await fetchJSON<SiteData>(url, { timeoutMs: 10000, retries: 0 });
    return data?.dollars ? data : null;
  } catch {
    return null;
  }
}

async function build(): Promise<SiteData> {
  const prevP = loadPrevious();
  const [quotes, fx, hist, riesgo, inflacion, market, crypto, bcra, cauciones, futuros, merval] = await Promise.all([
    settle(fetchDollarQuotes()),
    settle(fetchFx()),
    settle(fetchDollarHistories()),
    settle(fetchRiesgo()),
    settle(fetchInflacion()),
    settle(fetchMarket()),
    settle(fetchCrypto()),
    settle(fetchComprasBcra()),
    settle(fetchCauciones()),
    settle(fetchFuturos()),
    settle(fetchMerval()),
  ]);
  const prev = await prevP;

  const status = (...parts: Settled<unknown>[]): SourceStatus => {
    const failed = parts.filter((p) => !p.ok) as { ok: false; error: string }[];
    return failed.length ? { ok: false, stale: true, error: failed.map((f) => f.error).join(' | ') } : { ok: true, stale: false };
  };
  const sources: Record<SourceKey, SourceStatus> = {
    dolarapi: status(quotes, fx),
    argentinadatos: status(hist, riesgo, inflacion),
    data912: status(market),
    coingecko: status(crypto),
    bcra: status(bcra),
    byma: status(cauciones, merval),
    a3: status(futuros),
  };

  /** Datos esenciales: sin fuente ni snapshot previo, el build falla (y queda publicado el sitio anterior). */
  function pick<T>(s: Settled<T>, fallback: (p: SiteData) => T, label: string): T {
    if (s.ok) return s.value;
    if (prev) {
      console.warn(`[DolarAhora] ${label}: fuente caída (${s.error}); uso datos del snapshot anterior.`);
      return fallback(prev);
    }
    throw new Error(`[DolarAhora] ${label}: fuente caída y no hay snapshot anterior. ${s.error}`);
  }
  /** Datos opcionales: si no hay nada, la sección se muestra vacía en lugar de frenar el sitio entero. */
  function pickOr<T>(s: Settled<T>, fallback: (p: SiteData) => T, empty: T, label: string): T {
    if (s.ok || prev) return pick(s, fallback, label);
    console.warn(`[DolarAhora] ${label}: fuente caída y sin snapshot anterior; la sección queda vacía.`);
    return empty;
  }

  // Dólares: cotización (DolarApi) + historial (ArgentinaDatos), cada uno con su respaldo.
  let histories: Record<string, Point[]> | null = hist.ok ? hist.value : null;
  if (!histories && prev) {
    console.warn(`[DolarAhora] historial de dólares: uso snapshot anterior.`);
    histories = Object.fromEntries(Object.values(prev.dollars).map((d) => [d.casa, d.history]));
  }
  let q = quotes.ok ? quotes.value : null;
  if (!q && prev) {
    console.warn(`[DolarAhora] cotizaciones: uso snapshot anterior.`);
    q = Object.values(prev.dollars).map((d) => ({ casa: d.casa, nombre: d.nombre, compra: d.compra, venta: d.venta, fechaActualizacion: d.fecha }));
  }
  if (!q && !histories) throw new Error('[DolarAhora] No hay datos de dólar (DolarApi y ArgentinaDatos caídos, sin snapshot previo).');
  const dollars = buildDollars(q ?? [], histories ?? {});

  const m = pickOr(
    market,
    (p) => ({ stocks: p.stocks, panelLider: p.panelLider, bonds: p.bonds, bondsPesos: p.bondsPesos, cedears: p.cedears, adrs: p.adrs, letras: p.letras ?? [], pesos: p.pesos ?? [], ons: p.ons ?? [] }),
    { stocks: [], panelLider: [], bonds: [], bondsPesos: [], cedears: [], adrs: [], letras: [], pesos: [], ons: [] },
    'mercado (data912)',
  );

  const data: SiteData = {
    generatedAt: new Date().toISOString(),
    dollars,
    riesgo: pick(riesgo, (p) => p.riesgo, 'riesgo país'),
    inflacion: pick(inflacion, (p) => p.inflacion, 'inflación'),
    ...m,
    crypto: pickOr(crypto, (p) => p.crypto, [], 'cripto (CoinGecko)'),
    fx: pickOr(fx, (p) => p.fx, [], 'otras monedas'),
    bcra: pickOr(bcra, (p) => p.bcra ?? null, null, 'compras de divisas (BCRA)'),
    cauciones: pickOr(cauciones, (p) => p.cauciones ?? [], [], 'cauciones (BYMA)'),
    futuros: pickOr(futuros, (p) => p.futuros ?? null, null, 'dólar futuro (A3)'),
    merval: armarMerval(merval, prev?.merval ?? null),
    sources,
  };

  const bad = Object.entries(sources).filter(([, s]) => !s.ok);
  console.log(`[DolarAhora] datos listos ${data.generatedAt}. Fuentes con problemas: ${bad.length ? bad.map(([k]) => k).join(', ') : 'ninguna'}`);
  return data;
}

/**
 * Merval con su historia: a la del snapshot anterior se le suma el cierre de hoy (uno por rueda).
 * Si BYMA no responde, queda el del snapshot anterior.
 */
function armarMerval(s: Settled<{ valor: number; variacion: number | null; fecha: string }>, previo: Merval | null): Merval | null {
  if (!s.ok) {
    console.warn(`[DolarAhora] Merval (BYMA): fuente caída (${s.error}); ${previo ? 'uso el del snapshot anterior' : 'sin snapshot anterior'}.`);
    return previo;
  }
  const { valor, variacion, fecha } = s.value;
  const historia = (previo?.historia ?? []).filter(([f]) => f !== fecha);
  // El mismo cierre informado otro día (fin de semana o feriado) no es una rueda nueva.
  if (historia[historia.length - 1]?.[1] !== valor) historia.push([fecha, valor]);
  historia.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { valor, variacion, fecha, historia: historia.slice(-400) };
}

let cache: Promise<SiteData> | null = null;
export function getSiteData(): Promise<SiteData> {
  return (cache ??= build());
}
