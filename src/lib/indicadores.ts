// Indicadores internacionales: volatilidad, dólar global, tasas de EE.UU., índices, materias primas
// y el tránsito de barcos por el estrecho de Ormuz.
// - Precios e historia diaria de 5 años: Yahoo Finance (en cada actualización del sitio).
// - Curva de futuros del VIX: precios de ajuste de Cboe Futures Exchange.
// - Ormuz: PortWatch del FMI (cruces diarios de barcos, con unos días de demora).
// Si una fuente no responde se usa la última copia guardada en .cache (el workflow la conserva).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchJSON, fetchText } from './upstream';
import { addDays, lastBefore } from './series';
import type { ValueFormat } from './chart';
import type { Point } from './types';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/ind' : '.cache/yahoo/ind';
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; dolarahora-build/1.0)' };

export type Grupo = 'macro' | 'indices' | 'materias';

interface Def {
  id: string;
  nombre: string;
  /** Texto chico debajo del nombre */
  detalle: string;
  grupo: Grupo;
  yahoo: string;
  format: ValueFormat;
  /** Factor para convertir el precio de Yahoo a la unidad que se muestra */
  factor?: number;
}

/** Futuro del índice dólar más cercano: vence dos días hábiles antes del tercer miércoles de mar, jun, sep y dic. */
function dxFrontal(hoy = new Date()): { yahoo: string; nombre: string } {
  const MES = { 3: 'H', 6: 'M', 9: 'U', 12: 'Z' } as Record<number, string>;
  const NOMBRE = { 3: 'mar', 6: 'jun', 9: 'sep', 12: 'dic' } as Record<number, string>;
  for (let k = 0; k < 6; k++) {
    const y = hoy.getUTCFullYear() + Math.floor((Math.floor(hoy.getUTCMonth() / 3) + k) / 4);
    const m = (((Math.floor(hoy.getUTCMonth() / 3) + k) % 4) + 1) * 3;
    const primero = new Date(Date.UTC(y, m - 1, 1));
    const tercerMie = 1 + ((3 - primero.getUTCDay() + 7) % 7) + 14;
    const vence = new Date(Date.UTC(y, m - 1, tercerMie - 2));
    if (vence.getTime() > hoy.getTime() + 864e5) return { yahoo: `DX${MES[m]}${String(y).slice(2)}.NYB`, nombre: `${NOMBRE[m]}-${String(y).slice(2)}` };
  }
  return { yahoo: 'DX-Y.NYB', nombre: '' };
}

function definiciones(): Def[] {
  const dx = dxFrontal();
  return [
    { id: 'vix', nombre: 'VIX', detalle: 'Volatilidad esperada del S&P 500', grupo: 'macro', yahoo: '^VIX', format: 'num' },
    { id: 'dxy', nombre: 'Índice dólar (DXY)', detalle: 'Dólar contra una canasta de monedas', grupo: 'macro', yahoo: 'DX-Y.NYB', format: 'num' },
    { id: 'dxy-fut', nombre: 'Índice dólar, futuro', detalle: `Contrato ${dx.nombre} (ICE)`, grupo: 'macro', yahoo: dx.yahoo, format: 'num' },
    { id: 'tasa10', nombre: 'Tasa del bono a 10 años', detalle: 'Rendimiento del Tesoro de EE.UU.', grupo: 'macro', yahoo: '^TNX', format: 'pct' },
    // El futuro de rendimiento (10Y=F) casi no tiene historia en Yahoo: se usa el futuro del T-Note, que cotiza en precio.
    { id: 'tasa10-fut', nombre: 'Bono a 10 años, futuro', detalle: 'T-Note (CBOT) · precio: se mueve al revés que la tasa', grupo: 'macro', yahoo: 'ZN=F', format: 'num' },
    { id: 'spx', nombre: 'S&P 500', detalle: 'Índice', grupo: 'indices', yahoo: '^GSPC', format: 'num' },
    { id: 'spx-fut', nombre: 'S&P 500, futuro', detalle: 'E-mini (CME)', grupo: 'indices', yahoo: 'ES=F', format: 'num' },
    { id: 'qqq', nombre: 'QQQ', detalle: 'ETF del Nasdaq 100', grupo: 'indices', yahoo: 'QQQ', format: 'usd' },
    { id: 'ndx-fut', nombre: 'Nasdaq 100, futuro', detalle: 'E-mini (CME)', grupo: 'indices', yahoo: 'NQ=F', format: 'num' },
    { id: 'dow', nombre: 'Dow Jones', detalle: 'Índice', grupo: 'indices', yahoo: '^DJI', format: 'num' },
    { id: 'dow-fut', nombre: 'Dow Jones, futuro', detalle: 'Mini (CBOT)', grupo: 'indices', yahoo: 'YM=F', format: 'num' },
    { id: 'oro', nombre: 'Oro', detalle: 'US$ por onza · futuro (COMEX)', grupo: 'materias', yahoo: 'GC=F', format: 'usd' },
    { id: 'brent', nombre: 'Petróleo Brent', detalle: 'US$ por barril · futuro', grupo: 'materias', yahoo: 'BZ=F', format: 'usd' },
    { id: 'wti', nombre: 'Petróleo WTI', detalle: 'US$ por barril · futuro (NYMEX)', grupo: 'materias', yahoo: 'CL=F', format: 'usd' },
    // Chicago cotiza en centavos por bushel: 1 tonelada = 36,7437 bushels.
    { id: 'soja', nombre: 'Soja', detalle: 'US$ por tonelada · futuro (Chicago)', grupo: 'materias', yahoo: 'ZS=F', format: 'usd', factor: 0.367437 },
    { id: 'cobre', nombre: 'Cobre', detalle: 'US$ por libra · futuro (COMEX)', grupo: 'materias', yahoo: 'HG=F', format: 'usd' },
  ];
}

export interface Indicador extends Omit<Def, 'factor'> {
  ultimo: number;
  fecha: string;
  var1d: number | null;
  var1m: number | null;
  var1a: number | null;
  points: Point[];
}

interface YahooChart {
  chart: {
    result?: {
      meta: { regularMarketPrice?: number; regularMarketTime?: number };
      timestamp?: number[];
      indicators: { quote: { close: (number | null)[] }[] };
    }[];
  };
}

const dia = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);

/** Variación: en puntos porcentuales para tasas, en % para el resto. */
function variacion(points: Point[], desde: string, format: ValueFormat): number | null {
  const last = points[points.length - 1];
  const base = lastBefore(points, desde);
  if (!last || !base || !base[1]) return null;
  return format === 'pct' ? last[1] - base[1] : (last[1] / base[1] - 1) * 100;
}

async function descargar(d: Def): Promise<Point[]> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(d.yahoo)}?range=5y&interval=1d`;
  const j = await fetchJSON<YahooChart>(url, { timeoutMs: 12000, retries: 1, headers: UA });
  const r = j.chart.result?.[0];
  if (!r?.timestamp?.length) throw new Error(`sin datos para ${d.yahoo}`);
  const f = d.factor ?? 1;
  const close = r.indicators.quote[0]?.close ?? [];
  const byDay = new Map<string, number>();
  r.timestamp.forEach((t, i) => {
    const c = close[i];
    if (c != null && Number.isFinite(c) && c > 0) byDay.set(dia(t), c * f);
  });
  // Último precio (durante la rueda puede ser más nuevo que el último cierre diario).
  const { regularMarketPrice: p, regularMarketTime: t } = r.meta;
  if (p && t) byDay.set(dia(t), p * f);
  const pts = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k, Math.round(v * 10000) / 10000] as Point);
  if (pts.length < 20) throw new Error(`muy pocos datos para ${d.yahoo}`);
  return pts;
}

async function conCache<T>(nombre: string, fn: () => Promise<T>): Promise<T | null> {
  const file = join(DIR, `${nombre}.json`);
  try {
    const v = await fn();
    await writeFile(file, JSON.stringify(v));
    return v;
  } catch (e) {
    console.warn(`[indicadores] ${nombre}: ${(e as Error).message}; uso la copia guardada si hay.`);
    try {
      return JSON.parse(await readFile(file, 'utf8')) as T;
    } catch {
      return null;
    }
  }
}

// ---- VIX: curva de futuros (Cboe) ----
export interface CurvaVix {
  fecha: string;
  /** [vencimiento, precio de ajuste] de los contratos mensuales */
  points: Point[];
}

async function curvaVix(): Promise<CurvaVix> {
  // El ajuste del día se publica a la tarde de Chicago: antes de esa hora se usa el día hábil anterior.
  const inicio = new Date().getUTCHours() >= 23 ? 0 : 1;
  for (let atras = inicio; atras < inicio + 8; atras++) {
    const d = new Date(Date.now() - atras * 864e5);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    const f = d.toISOString().slice(0, 10);
    const csv = await fetchText(`https://www.cboe.com/us/futures/market_statistics/settlement/csv?dt=${f}`, { timeoutMs: 10000, retries: 0, headers: UA }).catch(() => '');
    const points: Point[] = csv
      .split(/\r?\n/)
      .map((l) => l.split(','))
      .filter((c) => c[0] === 'VX' && /^VX\/[FGHJKMNQUVXZ]\d$/.test(c[1] ?? '') && Number(c[3]) > 0)
      .map((c) => [c[2], Number(c[3])] as Point)
      .sort((a, b) => a[0].localeCompare(b[0]));
    if (points.length >= 3) return { fecha: f, points };
  }
  throw new Error('Cboe: sin precios de ajuste de VIX');
}

// ---- Estrecho de Ormuz: cruces de barcos (PortWatch, FMI) ----
export interface Ormuz {
  /** Cruces por día: total y petroleros */
  total: Point[];
  tanker: Point[];
}

async function ormuz(): Promise<Ormuz> {
  const q = new URLSearchParams({
    where: "portid='chokepoint6'",
    outFields: 'date,n_total,n_tanker',
    orderByFields: 'date DESC',
    resultRecordCount: '1900',
    f: 'json',
  });
  const j = await fetchJSON<{ features?: { attributes: { date: string | number; n_total: number | null; n_tanker: number | null } }[] }>(
    `https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query?${q}`,
    { timeoutMs: 15000, retries: 1 },
  );
  const rows = (j.features ?? [])
    .map((f) => f.attributes)
    .map((a) => ({ d: typeof a.date === 'number' ? new Date(a.date).toISOString().slice(0, 10) : String(a.date).slice(0, 10), t: a.n_total ?? 0, k: a.n_tanker ?? 0 }))
    .sort((a, b) => a.d.localeCompare(b.d));
  if (rows.length < 30) throw new Error('PortWatch: sin datos de Ormuz');
  return { total: rows.map((r) => [r.d, r.t] as Point), tanker: rows.map((r) => [r.d, r.k] as Point) };
}

/** Suma por semana (lunes a domingo), con la fecha del lunes. Descarta la semana en curso si está incompleta. */
export function porSemana(points: Point[]): Point[] {
  const out = new Map<string, number>();
  const dias = new Map<string, number>();
  for (const [d, v] of points) {
    const dow = (new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7;
    const lunes = addDays(d, -dow);
    out.set(lunes, (out.get(lunes) ?? 0) + v);
    dias.set(lunes, (dias.get(lunes) ?? 0) + 1);
  }
  return [...out.entries()].filter(([k]) => dias.get(k) === 7).map(([k, v]) => [k, v] as Point);
}

export interface DatosIndicadores {
  items: Indicador[];
  vix: CurvaVix | null;
  ormuz: Ormuz | null;
}

let memo: Promise<DatosIndicadores> | null = null;

export function getIndicadores(): Promise<DatosIndicadores> {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const defs = definiciones();
    const items: Indicador[] = [];
    const queue = [...defs];
    const worker = async () => {
      while (queue.length) {
        const d = queue.shift()!;
        const points = await conCache(d.id, () => descargar(d));
        if (!points?.length) continue;
        const last = points[points.length - 1];
        const { factor: _f, ...rest } = d;
        items.push({
          ...rest,
          ultimo: last[1],
          fecha: last[0],
          var1d: variacion(points, last[0], d.format),
          var1m: variacion(points, addDays(last[0], -30), d.format),
          var1a: variacion(points, addDays(last[0], -365), d.format),
          points,
        });
      }
    };
    const [vix, orm] = await Promise.all([conCache('vix-curva', curvaVix), conCache('ormuz', ormuz), Promise.all(Array.from({ length: 4 }, worker))]);
    items.sort((a, b) => defs.findIndex((d) => d.id === a.id) - defs.findIndex((d) => d.id === b.id));
    console.log(`[indicadores] ${items.length}/${defs.length} de Yahoo · curva VIX: ${vix ? 'sí' : 'no'} · Ormuz: ${orm ? 'sí' : 'no'}`);
    return { items, vix, ormuz: orm };
  })();
  return memo;
}
