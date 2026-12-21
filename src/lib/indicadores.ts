// Indicadores internacionales: volatilidad, dólar global, tasas de EE.UU., índices, materias primas,
// acciones de defensa y el índice de riesgo geopolítico.
// - Precios e historia diaria de 5 años: Yahoo Finance (en cada actualización del sitio;
//   en el navegador se refrescan cada minuto con /api/cotizaciones, ver worker/index.js).
// - Curva de futuros del VIX: precios de ajuste de Cboe Futures Exchange.
// - Riesgo geopolítico: índice GPR diario de Caldara e Iacoviello (se descarga una vez por día).
// Si una fuente no responde se usa la última copia guardada en .cache (el workflow la conserva).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as XLSX from 'xlsx';
import { fetchBytes, fetchJSON, fetchText } from './upstream';
import { addDays, lastBefore } from './series';
import type { ValueFormat } from './chart';
import type { Point } from './types';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/ind' : '.cache/yahoo/ind';
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; dolarahora-build/1.0)' };

export type Grupo = 'macro' | 'indices' | 'materias' | 'guerra' | 'riesgo' | 'chips' | 'chips-precios' | 'agro' | 'monedas' | 'bolsas' | 'tasas' | 'energia';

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
    { id: 'tasa10', nombre: 'Tasa del bono del Tesoro de EE.UU. a 10 años - US10T', detalle: 'Rendimiento anual', grupo: 'macro', yahoo: '^TNX', format: 'pct' },
    // El futuro de rendimiento (10Y=F) casi no tiene historia en Yahoo: se usa el futuro del T-Note, que cotiza en precio.
    { id: 'tasa10-fut', nombre: 'Bono a 10 años, futuro', detalle: 'T-Note (CBOT) · precio: se mueve al revés que la tasa', grupo: 'macro', yahoo: 'ZN=F', format: 'num' },
    { id: 'spx', nombre: 'S&P 500', detalle: 'Índice', grupo: 'indices', yahoo: '^GSPC', format: 'num' },
    { id: 'spx-fut', nombre: 'S&P 500, futuro', detalle: 'E-mini (CME)', grupo: 'indices', yahoo: 'ES=F', format: 'num' },
    { id: 'nasdaq', nombre: 'Nasdaq', detalle: 'Índice compuesto', grupo: 'indices', yahoo: '^IXIC', format: 'num' },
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
    { id: 'ita', nombre: 'Defensa EE.UU. (ITA)', detalle: 'ETF de empresas aeroespaciales y de defensa', grupo: 'guerra', yahoo: 'ITA', format: 'usd' },
    { id: 'euad', nombre: 'Defensa Europa (EUAD)', detalle: 'ETF de empresas aeroespaciales y de defensa europeas', grupo: 'guerra', yahoo: 'EUAD', format: 'usd' },
    { id: 'ttf', nombre: 'Gas natural Europa (TTF)', detalle: 'Euros por MWh · futuro (Ámsterdam)', grupo: 'guerra', yahoo: 'TTF=F', format: 'num' },
    { id: 'trigo', nombre: 'Trigo', detalle: 'US$ por tonelada · futuro (Chicago)', grupo: 'guerra', yahoo: 'ZW=F', format: 'usd', factor: 0.367437 },
    // Página Kilo Vivo y Agro. Maíz: 1 tonelada = 39,3679 bushels. Harina: US$ por tonelada corta (907 kg).
    // Aceite: centavos por libra. Novillo en pie de EE.UU.: centavos por libra de peso vivo → US$ por kilo.
    { id: 'maiz', nombre: 'Maíz', detalle: 'US$ por tonelada · futuro (Chicago)', grupo: 'agro', yahoo: 'ZC=F', format: 'usd', factor: 0.393679 },
    { id: 'harina-soja', nombre: 'Harina de soja', detalle: 'US$ por tonelada · futuro (Chicago)', grupo: 'agro', yahoo: 'ZM=F', format: 'usd', factor: 1.102311 },
    { id: 'aceite-soja', nombre: 'Aceite de soja', detalle: 'US$ por tonelada · futuro (Chicago)', grupo: 'agro', yahoo: 'ZL=F', format: 'usd', factor: 22.0462 },
    { id: 'novillo-eeuu', nombre: 'Novillo en pie (EE.UU.)', detalle: 'US$ por kilo vivo · futuro (Chicago)', grupo: 'agro', yahoo: 'LE=F', format: 'usd', factor: 0.0220462 },
    { id: 'mu', nombre: 'Micron', detalle: 'Memoria DRAM y flash · acción (Nasdaq)', grupo: 'chips', yahoo: 'MU', format: 'usd' },
    { id: 'hynix', nombre: 'SK Hynix', detalle: 'Memoria DRAM y HBM · acción en wones (Seúl)', grupo: 'chips', yahoo: '000660.KS', format: 'num' },
    { id: 'samsung', nombre: 'Samsung Electronics', detalle: 'Memoria y chips · acción en wones (Seúl)', grupo: 'chips', yahoo: '005930.KS', format: 'num' },
    { id: 'sndk', nombre: 'Sandisk', detalle: 'Memoria flash · acción (Nasdaq)', grupo: 'chips', yahoo: 'SNDK', format: 'usd' },
    { id: 'nvda', nombre: 'Nvidia', detalle: 'Chips para inteligencia artificial · acción (Nasdaq)', grupo: 'chips', yahoo: 'NVDA', format: 'usd' },
    { id: 'tsm', nombre: 'TSMC', detalle: 'Fabricación de chips · ADR (Nueva York)', grupo: 'chips', yahoo: 'TSM', format: 'usd' },
    { id: 'sox', nombre: 'Índice de semiconductores (SOX)', detalle: 'Bolsa de Filadelfia', grupo: 'chips', yahoo: '^SOX', format: 'num' },
    // Monedas contra el dólar
    { id: 'eur', nombre: 'Euro', detalle: 'Dólares por euro', grupo: 'monedas', yahoo: 'EURUSD=X', format: 'fx' },
    { id: 'gbp', nombre: 'Libra esterlina', detalle: 'Dólares por libra', grupo: 'monedas', yahoo: 'GBPUSD=X', format: 'fx' },
    { id: 'jpy', nombre: 'Yen', detalle: 'Yenes por dólar', grupo: 'monedas', yahoo: 'JPY=X', format: 'fx' },
    { id: 'cny', nombre: 'Yuan', detalle: 'Yuanes por dólar', grupo: 'monedas', yahoo: 'CNY=X', format: 'fx' },
    { id: 'chf', nombre: 'Franco suizo', detalle: 'Francos por dólar', grupo: 'monedas', yahoo: 'CHF=X', format: 'fx' },
    { id: 'brl', nombre: 'Real', detalle: 'Reales por dólar', grupo: 'monedas', yahoo: 'BRL=X', format: 'fx' },
    { id: 'mxn', nombre: 'Peso mexicano', detalle: 'Pesos mexicanos por dólar', grupo: 'monedas', yahoo: 'MXN=X', format: 'fx' },
    { id: 'clp', nombre: 'Peso chileno', detalle: 'Pesos chilenos por dólar', grupo: 'monedas', yahoo: 'CLP=X', format: 'fx' },
    { id: 'cop', nombre: 'Peso colombiano', detalle: 'Pesos colombianos por dólar', grupo: 'monedas', yahoo: 'COP=X', format: 'fx' },
    { id: 'pen', nombre: 'Sol peruano', detalle: 'Soles por dólar', grupo: 'monedas', yahoo: 'PEN=X', format: 'fx' },
    { id: 'uyu', nombre: 'Peso uruguayo', detalle: 'Pesos uruguayos por dólar', grupo: 'monedas', yahoo: 'UYU=X', format: 'fx' },
    // Bolsas del mundo
    { id: 'bovespa', nombre: 'Bovespa', detalle: 'San Pablo', grupo: 'bolsas', yahoo: '^BVSP', format: 'num' },
    { id: 'ipc-mx', nombre: 'IPC', detalle: 'México', grupo: 'bolsas', yahoo: '^MXX', format: 'num' },
    { id: 'stoxx50', nombre: 'Euro Stoxx 50', detalle: 'Zona euro', grupo: 'bolsas', yahoo: '^STOXX50E', format: 'num' },
    { id: 'dax', nombre: 'DAX', detalle: 'Fráncfort', grupo: 'bolsas', yahoo: '^GDAXI', format: 'num' },
    { id: 'ftse', nombre: 'FTSE 100', detalle: 'Londres', grupo: 'bolsas', yahoo: '^FTSE', format: 'num' },
    { id: 'cac', nombre: 'CAC 40', detalle: 'París', grupo: 'bolsas', yahoo: '^FCHI', format: 'num' },
    { id: 'ibex', nombre: 'IBEX 35', detalle: 'Madrid', grupo: 'bolsas', yahoo: '^IBEX', format: 'num' },
    { id: 'nikkei', nombre: 'Nikkei 225', detalle: 'Tokio', grupo: 'bolsas', yahoo: '^N225', format: 'num' },
    { id: 'hsi', nombre: 'Hang Seng', detalle: 'Hong Kong', grupo: 'bolsas', yahoo: '^HSI', format: 'num' },
    { id: 'shanghai', nombre: 'Shanghái Compuesto', detalle: 'Shanghái', grupo: 'bolsas', yahoo: '000001.SS', format: 'num' },
    { id: 'kospi', nombre: 'KOSPI', detalle: 'Seúl', grupo: 'bolsas', yahoo: '^KS11', format: 'num' },
    { id: 'sensex', nombre: 'Sensex', detalle: 'Bombay', grupo: 'bolsas', yahoo: '^BSESN', format: 'num' },
    { id: 'eem', nombre: 'Emergentes (EEM)', detalle: 'ETF de acciones de países emergentes', grupo: 'bolsas', yahoo: 'EEM', format: 'usd' },
    // Tasas del Tesoro de EE.UU.
    { id: 'tasa3m', nombre: 'Letra del Tesoro a 13 semanas', detalle: 'Rendimiento anual', grupo: 'tasas', yahoo: '^IRX', format: 'pct' },
    { id: 'tasa5', nombre: 'Bono del Tesoro a 5 años', detalle: 'Rendimiento anual', grupo: 'tasas', yahoo: '^FVX', format: 'pct' },
    { id: 'tasa30', nombre: 'Bono del Tesoro a 30 años', detalle: 'Rendimiento anual', grupo: 'tasas', yahoo: '^TYX', format: 'pct' },
    // Energía y minería
    { id: 'plata', nombre: 'Plata', detalle: 'US$ por onza · futuro (COMEX)', grupo: 'energia', yahoo: 'SI=F', format: 'usd' },
    { id: 'platino', nombre: 'Platino', detalle: 'US$ por onza · futuro (NYMEX)', grupo: 'energia', yahoo: 'PL=F', format: 'usd' },
    { id: 'acero', nombre: 'Acero laminado en caliente', detalle: 'US$ por tonelada · bobina HRC, EE.UU. · futuro (COMEX)', grupo: 'energia', yahoo: 'HRC=F', format: 'usd', factor: 1.102311 },
    { id: 'diesel', nombre: 'Diésel (gasoil)', detalle: 'US$ por litro · ULSD, Nueva York · futuro (NYMEX)', grupo: 'energia', yahoo: 'HO=F', format: 'usd', factor: 0.264172 },
    { id: 'gas-hh', nombre: 'Gas natural (Henry Hub)', detalle: 'US$ por millón de BTU · futuro (NYMEX)', grupo: 'energia', yahoo: 'NG=F', format: 'usd' },
    { id: 'uranio', nombre: 'Uranio (URA)', detalle: 'ETF de empresas de uranio', grupo: 'energia', yahoo: 'URA', format: 'usd' },
    { id: 'litio', nombre: 'Litio (LIT)', detalle: 'ETF de empresas de litio y baterías', grupo: 'energia', yahoo: 'LIT', format: 'usd' },
    { id: 'ypf-adr', nombre: 'YPF', detalle: 'ADR en Nueva York', grupo: 'energia', yahoo: 'YPF', format: 'usd' },
    { id: 'vista-adr', nombre: 'Vista Energy', detalle: 'ADR en Nueva York', grupo: 'energia', yahoo: 'VIST', format: 'usd' },
    { id: 'pampa-adr', nombre: 'Pampa Energía', detalle: 'ADR en Nueva York', grupo: 'energia', yahoo: 'PAM', format: 'usd' },
  ];
}

export interface Indicador extends Def {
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

// ---- Riesgo geopolítico: índice GPR diario (Caldara e Iacoviello) ----
const GPR_URL = 'https://www.matteoiacoviello.com/gpr_files/data_gpr_daily_recent.xls';

// Las fechas de la planilla pueden venir como número (aaaammdd, serie de Excel o de Stata),
// como texto o como fecha. Se elige la lectura que deja el último dato en el último año.
const isoUtc = (t: number) => new Date(t).toISOString().slice(0, 10);
const LECTURAS: ((v: unknown) => string | null)[] = [
  // Fecha de Excel: se redondea al día más cercano (la conversión puede quedar segundos antes de medianoche).
  (v) => (v instanceof Date && !isNaN(+v) ? isoUtc(Math.round((v.getTime() - v.getTimezoneOffset() * 6e4) / 864e5) * 864e5) : null),
  (v) => (typeof v === 'number' && v > 18000000 && v < 30000000 ? `${String(Math.round(v)).slice(0, 4)}-${String(Math.round(v)).slice(4, 6)}-${String(Math.round(v)).slice(6, 8)}` : null),
  (v) => (typeof v === 'number' && v > 1e11 ? isoUtc(Date.UTC(1960, 0, 1) + v) : null), // Stata %tc (milisegundos desde 1960)
  (v) => (typeof v === 'number' && v < 1e6 ? isoUtc(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5) : null), // Excel
  (v) => (typeof v === 'number' && v < 1e6 ? isoUtc(Date.UTC(1960, 0, 1) + Math.round(v) * 864e5) : null), // Stata %td
  (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v.trim()) ? v.trim().slice(0, 10) : null),
  (v) => (typeof v === 'string' && /^\d{8}$/.test(v.trim()) ? `${v.trim().slice(0, 4)}-${v.trim().slice(4, 6)}-${v.trim().slice(6, 8)}` : null),
  (v) => {
    if (typeof v !== 'string' || !v.trim()) return null;
    const t = Date.parse(v);
    return Number.isFinite(t) ? isoUtc(t + 12 * 3600e3) : null;
  },
];

function lectorDeFechas(valores: unknown[]): ((v: unknown) => string | null) | null {
  const ultimo = [...valores].reverse().find((v) => v != null && v !== '');
  const hoy = Date.now();
  return (
    LECTURAS.find((leer) => {
      const d = leer(ultimo);
      const t = d ? Date.parse(d + 'T12:00:00Z') : NaN;
      return t > hoy - 400 * 864e5 && t < hoy + 7 * 864e5;
    }) ?? null
  );
}

/** Promedio de 7 días del índice diario, últimos 10 años. 100 = promedio 1985-2019. */
async function descargarGpr(): Promise<Point[]> {
  const wb = XLSX.read(await fetchBytes(GPR_URL, { timeoutMs: 30000, retries: 1, headers: UA }), { type: 'array', cellDates: true });
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true });
  const h = rows.findIndex((r) => Array.isArray(r) && r.some((c) => typeof c === 'string' && c.trim().toUpperCase() === 'GPRD'));
  if (h < 0) throw new Error('GPR: no encuentro las columnas');
  const head = (rows[h] as unknown[]).map((c) => (typeof c === 'string' ? c.trim().toUpperCase() : ''));
  const iMa7 = head.indexOf('GPRD_MA7');
  const iGpr = head.indexOf('GPRD');
  const datos = rows.slice(h + 1).filter((r): r is unknown[] => Array.isArray(r) && (typeof r[iMa7] === 'number' || typeof r[iGpr] === 'number'));
  // Columna de fecha: DAY o, si no sirve, DATE.
  let iFecha = -1;
  let leer: ((v: unknown) => string | null) | null = null;
  for (const nombre of ['DAY', 'DATE']) {
    const i = head.indexOf(nombre);
    const l = i >= 0 ? lectorDeFechas(datos.map((r) => r[i])) : null;
    if (l) {
      iFecha = i;
      leer = l;
      break;
    }
  }
  if (!leer) {
    const muestra = datos.slice(-1)[0];
    throw new Error(`GPR: no reconozco las fechas (${JSON.stringify(head)} / ${JSON.stringify(muestra)?.slice(0, 200)})`);
  }
  const desde = addDays(new Date().toISOString().slice(0, 10), -3653);
  const pts: Point[] = [];
  for (const r of datos) {
    const d = leer(r[iFecha]);
    const v = typeof r[iMa7] === 'number' ? (r[iMa7] as number) : (r[iGpr] as number);
    if (d && Number.isFinite(v) && d >= desde) pts.push([d, Math.round(v * 100) / 100]);
  }
  pts.sort((a, b) => a[0].localeCompare(b[0]));
  if (pts.length < 100) throw new Error(`GPR: muy pocos datos (${pts.length} de ${datos.length})`);
  return pts;
}

/**
 * Serie que se arma de a un punto por corrida, para datos sin historia publicada (por ejemplo el Merval de BYMA).
 * Si el valor es igual al último guardado no agrega nada (fines de semana y feriados); si es del mismo día, lo reemplaza.
 */
export async function acumular(nombre: string, [fecha, valor]: Point, maximo = 400): Promise<Point[]> {
  const file = join(DIR, `${nombre}.json`);
  let serie: Point[] = [];
  try {
    serie = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    serie = [];
  }
  const ultimo = serie[serie.length - 1];
  if (ultimo?.[0] === fecha) serie[serie.length - 1] = [fecha, valor];
  else if (ultimo?.[1] !== valor) serie.push([fecha, valor]);
  serie = serie.slice(-maximo);
  try {
    await mkdir(DIR, { recursive: true });
    await writeFile(file, JSON.stringify(serie));
  } catch (e) {
    console.warn(`[indicadores] ${nombre}: no pude guardar (${(e as Error).message})`);
  }
  return serie;
}

/** Como conCache, pero solo descarga si la copia guardada tiene más de `horas`. */
export async function conCacheDiaria<T>(nombre: string, horas: number, fn: () => Promise<T>): Promise<T | null> {
  const file = join(DIR, `${nombre}.json`);
  let guardada: { at: string; v: T } | null = null;
  try {
    guardada = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    guardada = null;
  }
  if (guardada?.at && Date.now() - Date.parse(guardada.at) < horas * 3600e3) return guardada.v;
  try {
    const v = await fn();
    await writeFile(file, JSON.stringify({ at: new Date().toISOString(), v }));
    return v;
  } catch (e) {
    console.warn(`[indicadores] ${nombre}: ${(e as Error).message}; uso la copia guardada si hay.`);
    return guardada?.v ?? null;
  }
}

export interface DatosIndicadores {
  items: Indicador[];
  vix: CurvaVix | null;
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
        items.push({
          ...d,
          ultimo: last[1],
          fecha: last[0],
          var1d: variacion(points, last[0], d.format),
          var1m: variacion(points, addDays(last[0], -30), d.format),
          var1a: variacion(points, addDays(last[0], -365), d.format),
          points,
        });
      }
    };
    const [vix, gpr] = await Promise.all([conCache('vix-curva', curvaVix), conCacheDiaria('gpr', 20, descargarGpr), Promise.all(Array.from({ length: 4 }, worker))]);
    items.sort((a, b) => defs.findIndex((d) => d.id === a.id) - defs.findIndex((d) => d.id === b.id));
    if (gpr?.length) {
      const last = gpr[gpr.length - 1];
      items.push({
        id: 'gpr', nombre: 'Riesgo geopolítico (GPR)', detalle: 'Índice de Caldara e Iacoviello, promedio de 7 días · 100 = promedio 1985-2019',
        grupo: 'riesgo', yahoo: '', format: 'num', ultimo: last[1], fecha: last[0],
        var1d: variacion(gpr, last[0], 'num'), var1m: variacion(gpr, addDays(last[0], -30), 'num'), var1a: variacion(gpr, addDays(last[0], -365), 'num'), points: gpr,
      });
    }
    console.log(`[indicadores] ${items.length - (gpr?.length ? 1 : 0)}/${defs.length} de Yahoo · curva VIX: ${vix ? 'sí' : 'no'} · GPR: ${gpr ? 'sí' : 'no'}`);
    return { items, vix };
  })();
  return memo;
}
