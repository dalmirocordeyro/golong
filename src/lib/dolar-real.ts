// ¿El dólar está caro o barato?
// - Dólar a precios de hoy: promedio mensual del blue y del oficial corregido por la inflación de
//   Argentina (IPC, ArgentinaDatos) y de EE.UU. (CPI, FRED). Es un tipo de cambio real bilateral
//   expresado en pesos del último mes con inflación publicada.
// - Inflación en dólares: cuánto subieron los precios medidos en dólares en los últimos meses.
// - Dólar de convertibilidad: base monetaria dividida por las reservas brutas (BCRA).
// - Índice Big Mac de The Economist (dos veces por año).
// Se descargan una vez por día y se reusan de .cache si la fuente no responde.
import { mkdir } from 'node:fs/promises';
import { fetchJSON, fetchText } from './upstream';
import { conCacheDiaria } from './indicadores';
import { getBcraDatos } from './bcra-datos';
import type { Point } from './types';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/ind' : '.cache/yahoo/ind';

// ───────────── Descargas ─────────────

async function historiaDolar(casa: string): Promise<Point[]> {
  const filas = await fetchJSON<{ fecha: string; venta: number }[]>(`https://api.argentinadatos.com/v1/cotizaciones/dolares/${casa}`, { timeoutMs: 30000, retries: 1 });
  const p = filas.filter((f) => f.venta > 0 && /^\d{4}-\d{2}-\d{2}$/.test(f.fecha)).map((f) => [f.fecha, f.venta] as Point);
  if (p.length < 100) throw new Error(`${casa}: pocos datos`);
  return p.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

async function ipcArgentina(): Promise<Point[]> {
  const filas = await fetchJSON<{ fecha: string; valor: number }[]>('https://api.argentinadatos.com/v1/finanzas/indices/inflacion', { timeoutMs: 30000, retries: 1 });
  const p = filas.filter((f) => Number.isFinite(f.valor)).map((f) => [f.fecha.slice(0, 7), f.valor] as Point);
  if (p.length < 24) throw new Error('IPC: pocos datos');
  return p.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

async function cpiEeuu(): Promise<Point[]> {
  const csv = await fetchText('https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCSL&cosd=2000-01-01', { timeoutMs: 20000, retries: 1 });
  const p: Point[] = [];
  for (const l of csv.split(/\r?\n/).slice(1)) {
    const [d, v] = l.split(',');
    const n = Number(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && v && v !== '.' && Number.isFinite(n)) p.push([d.slice(0, 7), n]);
  }
  if (p.length < 24) throw new Error('CPI: pocos datos');
  return p;
}

export interface FilaBigMac {
  fecha: string;
  iso: string;
  moneda: string;
  precioLocal: number;
  tipoCambio: number;
  precioUsd: number;
  /** Sobre (+) o subvaluación (−) contra el dólar, en % */
  desvio: number;
}

async function bigMac(): Promise<FilaBigMac[]> {
  const csv = await fetchText('https://raw.githubusercontent.com/TheEconomist/big-mac-data/master/output-data/big-mac-full-index.csv', { timeoutMs: 30000, retries: 1 });
  const [cab, ...filas] = csv.trim().split(/\r?\n/);
  const h = cab.split(',');
  const i = (n: string) => {
    const k = h.indexOf(n);
    if (k < 0) throw new Error(`Big Mac: falta ${n}`);
    return k;
  };
  const [iF, iIso, iMon, iLoc, iTc, iUsd, iRaw] = ['date', 'iso_a3', 'currency_code', 'local_price', 'dollar_ex', 'dollar_price', 'USD_raw'].map(i);
  const out: FilaBigMac[] = [];
  for (const f of filas) {
    const c = f.split(',');
    const precioUsd = Number(c[iUsd]);
    if (!(precioUsd > 0)) continue;
    out.push({
      fecha: c[iF], iso: c[iIso], moneda: c[iMon], precioLocal: Number(c[iLoc]), tipoCambio: Number(c[iTc]),
      precioUsd, desvio: Number(c[iRaw]) * 100,
    });
  }
  if (!out.some((r) => r.iso === 'ARG')) throw new Error('Big Mac: sin Argentina');
  return out;
}

// ───────────── Cálculos ─────────────

const mes = (f: string) => f.slice(0, 7);
const sumarMeses = (m: string, n: number) => {
  const [a, b] = m.split('-').map(Number);
  const t = a * 12 + (b - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

/** Promedio mensual de una serie diaria, ['AAAA-MM', valor] */
function promedioMensual(p: Point[]): Point[] {
  const m = new Map<string, [number, number]>();
  for (const [f, v] of p) {
    const k = mes(f);
    const a = m.get(k) ?? [0, 0];
    m.set(k, [a[0] + v, a[1] + 1]);
  }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, [s, n]]) => [k, s / n]);
}

/** Índice de precios acumulado a partir de variaciones mensuales en % */
function indiceDesdeVariaciones(p: Point[]): Map<string, number> {
  const m = new Map<string, number>();
  let i = 100;
  for (const [k, v] of p) {
    i *= 1 + v / 100;
    m.set(k, i);
  }
  return m;
}

/** Valor de un índice mensual en el mes pedido, o el último anterior */
function valorEn(m: Map<string, number>, k: string): number | null {
  if (m.has(k)) return m.get(k)!;
  let mejor: string | null = null;
  for (const c of m.keys()) if (c <= k && (!mejor || c > mejor)) mejor = c;
  return mejor ? m.get(mejor)! : null;
}

export interface SerieReal {
  id: 'blue' | 'oficial';
  nombre: string;
  /** Promedio mensual a precios del mes base, fechado el día 15 de cada mes */
  puntos: Point[];
  hoy: number;
  promedio: number;
  max: Point;
  min: Point;
  /** Hoy contra el promedio, en % */
  vsPromedio: number;
  desde: string;
}

export interface FilaInflacionUsd {
  meses: number;
  desde: string;
  hasta: string;
  ipc: number;
  oficial: number;
  blue: number;
  usdOficial: number;
  usdBlue: number;
}

export interface Convertibilidad {
  puntos: Point[];
  mayorista: Point[];
  hoy: number;
  mayoristaHoy: number;
  fecha: string;
}

export interface BigMac {
  fecha: string;
  arg: FilaBigMac;
  usa: FilaBigMac;
  implicito: number;
  historia: Point[];
  paises: FilaBigMac[];
}

export interface DolarReal {
  base: string;
  /** Si se corrigió también por la inflación de EE.UU. */
  conEeuu: boolean;
  reales: SerieReal[];
  inflacionUsd: FilaInflacionUsd[];
  convertibilidad: Convertibilidad | null;
  bigmac: BigMac | null;
}

function serieReal(id: SerieReal['id'], nombre: string, diaria: Point[], ipc: Map<string, number>, cpi: Map<string, number>, base: string, hoyNominal: number): SerieReal | null {
  const ib = ipc.get(base);
  const ub = valorEn(cpi, base);
  if (!ib || !ub) return null;
  const puntos: Point[] = [];
  for (const [k, v] of promedioMensual(diaria)) {
    const ia = k > base ? ib : ipc.get(k);
    const ua = k > base ? ub : valorEn(cpi, k);
    if (!ia || !ua) continue;
    puntos.push([`${k}-15`, Math.round(v * (ib / ia) * (ua / ub) * 100) / 100]);
  }
  if (puntos.length < 24) return null;
  // El último mes es el corriente: se reemplaza su promedio por el precio de hoy
  puntos[puntos.length - 1] = [puntos[puntos.length - 1][0], hoyNominal];
  const vals = puntos.map((p) => p[1]);
  const promedio = vals.reduce((a, b) => a + b, 0) / vals.length;
  const max = puntos.reduce((a, b) => (b[1] > a[1] ? b : a));
  const min = puntos.reduce((a, b) => (b[1] < a[1] ? b : a));
  return { id, nombre, puntos, hoy: hoyNominal, promedio, max, min, vsPromedio: (hoyNominal / promedio - 1) * 100, desde: puntos[0][0] };
}

function inflacionEnDolares(ipcVar: Point[], oficial: Point[], blue: Point[]): FilaInflacionUsd[] {
  const pmO = new Map(promedioMensual(oficial));
  const pmB = new Map(promedioMensual(blue));
  const ultimo = ipcVar[ipcVar.length - 1][0];
  const out: FilaInflacionUsd[] = [];
  for (const n of [1, 3, 6, 12]) {
    const meses = ipcVar.slice(-n);
    if (meses.length < n) continue;
    const ipc = (meses.reduce((a, [, v]) => a * (1 + v / 100), 1) - 1) * 100;
    const ini = sumarMeses(meses[0][0], -1);
    const o0 = pmO.get(ini), o1 = pmO.get(ultimo), b0 = pmB.get(ini), b1 = pmB.get(ultimo);
    if (!o0 || !o1 || !b0 || !b1) continue;
    const oficialVar = (o1 / o0 - 1) * 100;
    const blueVar = (b1 / b0 - 1) * 100;
    out.push({
      meses: n, desde: meses[0][0], hasta: ultimo, ipc, oficial: oficialVar, blue: blueVar,
      usdOficial: ((1 + ipc / 100) / (1 + oficialVar / 100) - 1) * 100,
      usdBlue: ((1 + ipc / 100) / (1 + blueVar / 100) - 1) * 100,
    });
  }
  return out;
}

async function convertibilidad(): Promise<Convertibilidad | null> {
  const vars = await getBcraDatos();
  const base = vars.find((v) => v.id === 15);
  const reservas = vars.find((v) => v.id === 1);
  const may = vars.find((v) => v.id === 5);
  if (!base?.points.length || !reservas?.points.length || !may?.points.length) return null;
  const r = new Map(reservas.points);
  const puntos: Point[] = [];
  let ultR: number | null = null;
  const fechasR = [...r.keys()].sort();
  let j = 0;
  for (const [f, b] of base.points) {
    while (j < fechasR.length && fechasR[j] <= f) ultR = r.get(fechasR[j++])!;
    if (ultR && ultR > 0) puntos.push([f, Math.round((b / ultR) * 100) / 100]);
  }
  if (!puntos.length) return null;
  const desde = puntos[0][0];
  const mayorista = may.points.filter((p) => p[0] >= desde);
  return { puntos, mayorista, hoy: puntos[puntos.length - 1][1], mayoristaHoy: mayorista[mayorista.length - 1][1], fecha: puntos[puntos.length - 1][0] };
}

/** Países que se muestran en la tabla del Big Mac */
export const PAISES_BIGMAC: Record<string, string> = {
  ARG: 'Argentina', BRA: 'Brasil', CHL: 'Chile', URY: 'Uruguay', MEX: 'México', COL: 'Colombia', PER: 'Perú',
  USA: 'Estados Unidos', CAN: 'Canadá', EUZ: 'Zona euro', GBR: 'Reino Unido', CHE: 'Suiza', NOR: 'Noruega',
  JPN: 'Japón', CHN: 'China', IND: 'India', AUS: 'Australia', ZAF: 'Sudáfrica', TUR: 'Turquía',
};

function armarBigMac(filas: FilaBigMac[]): BigMac | null {
  const fecha = filas.filter((f) => f.iso === 'ARG').map((f) => f.fecha).sort().at(-1);
  if (!fecha) return null;
  const delMes = filas.filter((f) => f.fecha === fecha);
  const arg = delMes.find((f) => f.iso === 'ARG');
  const usa = delMes.find((f) => f.iso === 'USA');
  if (!arg || !usa) return null;
  return {
    fecha, arg, usa,
    implicito: arg.precioLocal / usa.precioLocal,
    historia: filas.filter((f) => f.iso === 'ARG').map((f) => [f.fecha, Math.round(f.desvio * 10) / 10] as Point),
    paises: delMes.filter((f) => PAISES_BIGMAC[f.iso]).sort((a, b) => b.precioUsd - a.precioUsd),
  };
}

let memo: Promise<DolarReal | null> | null = null;

export function getDolarReal(hoyBlue: number, hoyOficial: number): Promise<DolarReal | null> {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const [blue, oficial, ipcVar, cpi, bm, conv] = await Promise.all([
      conCacheDiaria('hist-blue-todo', 20, () => historiaDolar('blue')),
      conCacheDiaria('hist-oficial-todo', 20, () => historiaDolar('oficial')),
      conCacheDiaria('ipc-ar-todo', 20, ipcArgentina),
      conCacheDiaria('fred-CPIAUCSL', 20, cpiEeuu),
      conCacheDiaria('bigmac', 20, bigMac),
      convertibilidad().catch(() => null),
    ]);
    if (!blue || !oficial || !ipcVar) {
      console.warn('[dolar-real] faltan datos del dólar o de la inflación');
      return null;
    }
    const ipc = indiceDesdeVariaciones(ipcVar);
    const base = ipcVar[ipcVar.length - 1][0];
    // Sin CPI de EE.UU. se corrige solo por la inflación argentina
    const cpiM = cpi?.length ? new Map(cpi) : new Map(ipcVar.map(([k]) => [k, 1]));
    const reales = [serieReal('blue', 'Dólar blue', blue, ipc, cpiM, base, hoyBlue), serieReal('oficial', 'Dólar oficial', oficial, ipc, cpiM, base, hoyOficial)].filter((s): s is SerieReal => !!s);
    const out: DolarReal = {
      base,
      conEeuu: !!cpi?.length,
      reales,
      inflacionUsd: inflacionEnDolares(ipcVar, oficial, blue),
      convertibilidad: conv,
      bigmac: bm ? armarBigMac(bm) : null,
    };
    console.log(`[dolar-real] base ${base} · reales ${reales.map((r) => `${r.id} desde ${r.desde}`).join(', ')} · convertibilidad ${conv ? conv.hoy : 'no'} · Big Mac ${out.bigmac?.fecha ?? 'no'}`);
    return out;
  })();
  return memo;
}
