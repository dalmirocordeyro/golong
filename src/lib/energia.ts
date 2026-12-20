// Energía y minería: datos que no salen de Yahoo.
// - Hierro, carbón y gas natural licuado de Asia: precios mensuales del Banco Mundial (Pink Sheet).
// Los combustibles en surtidor no se bajan acá: el servidor de Energía no atiende conexiones desde
// fuera del país, así que la página los pide al Worker (/api/combustibles, ver src/lib/surtidor.ts).
// Se descargan una vez por día y se reusan de .cache si la fuente no responde.
import { mkdir } from 'node:fs/promises';
import * as XLSX from 'xlsx';
import { fetchBytes, fetchText } from './upstream';
import { addDays, lastBefore } from './series';
import { conCacheDiaria, type Indicador } from './indicadores';
import type { Point } from './types';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/ind' : '.cache/yahoo/ind';
const DESDE = '2016-01-01';

// ───────────── Precios mensuales (Banco Mundial) ─────────────

const MENSUALES = [
  { id: 'hierro', codigo: /^IRON_ORE$|^iron ore/i, cache: 'fred-PIORECRUSDM', nombre: 'Mineral de hierro', detalle: 'US$ por tonelada · 62% Fe, puesto en China · promedio mensual' },
  { id: 'carbon', codigo: /^COAL_AUS$|^coal, austral/i, cache: 'fred-PCOALAUUSDM', nombre: 'Carbón térmico', detalle: 'US$ por tonelada · Newcastle, Australia · promedio mensual' },
  { id: 'gnl-asia', codigo: /^NGAS_JP$|^liquefied natural gas, japan/i, cache: 'fred-PNGASJPUSDM', nombre: 'Gas natural licuado (Asia)', detalle: 'US$ por millón de BTU · importado por Japón · promedio mensual' },
];

// La planilla cambia de dirección cada año: se busca en la página del Banco Mundial y, si no aparece, se usa la última conocida.
const PAGINA_BM = 'https://www.worldbank.org/en/research/commodity-markets';
const PLANILLA_BM = 'https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx';

async function planillaBancoMundial(): Promise<unknown[][]> {
  let url = PLANILLA_BM;
  try {
    const html = await fetchText(PAGINA_BM, { timeoutMs: 20000, retries: 1 });
    const m = html.match(/href="([^"]*CMO-Historical-Data-Monthly\.xlsx)"/i);
    if (m) url = new URL(m[1], PAGINA_BM).href;
  } catch (e) {
    console.warn(`[energia] ${(e as Error).message}; uso la planilla conocida.`);
  }
  const wb = XLSX.read(await fetchBytes(url, { timeoutMs: 40000, retries: 1 }), { type: 'array' });
  const hoja = wb.SheetNames.find((n) => /monthly prices/i.test(n)) ?? wb.SheetNames[1] ?? wb.SheetNames[0];
  return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[hoja], { header: 1, raw: true });
}

let memoBm: Promise<unknown[][]> | null = null;

/** Serie mensual de la planilla del Banco Mundial: la columna se busca por código o por nombre. */
async function bancoMundial(codigo: RegExp): Promise<Point[]> {
  memoBm ??= planillaBancoMundial();
  const filas = await memoBm;
  let col = -1;
  for (const f of filas.slice(0, 15)) {
    col = (f ?? []).findIndex((c) => typeof c === 'string' && codigo.test(c.trim()));
    if (col > 0) break;
  }
  if (col <= 0) throw new Error(`Banco Mundial: no encuentro ${codigo}`);
  const pts: Point[] = [];
  for (const f of filas) {
    const m = typeof f?.[0] === 'string' ? f[0].trim().match(/^(\d{4})M(\d{2})$/) : null;
    const v = typeof f?.[col] === 'number' ? (f[col] as number) : Number(String(f?.[col] ?? '').trim() || NaN);
    const d = m ? `${m[1]}-${m[2]}-01` : '';
    if (m && Number.isFinite(v) && v > 0 && d >= DESDE) pts.push([d, Math.round(v * 100) / 100]);
  }
  if (pts.length < 13) throw new Error(`Banco Mundial ${codigo}: pocos datos`);
  return pts;
}

function mensual(d: (typeof MENSUALES)[number], points: Point[]): Indicador {
  const last = points[points.length - 1];
  const vs = (p: Point | null) => (p && p[1] ? (last[1] / p[1] - 1) * 100 : null);
  const anterior = vs(lastBefore(points, last[0]));
  return {
    id: d.id, nombre: d.nombre, detalle: d.detalle, grupo: 'energia', yahoo: '', format: 'usd',
    ultimo: last[1], fecha: last[0],
    var1d: anterior, var1m: anterior, var1a: vs(lastBefore(points, addDays(last[0], -364))),
    points,
  };
}

// ───────────── Todo junto ─────────────

export interface DatosEnergia {
  mensuales: Indicador[];
}

let memo: Promise<DatosEnergia> | null = null;

export function getEnergia(): Promise<DatosEnergia> {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const series = await Promise.all(MENSUALES.map((d) => conCacheDiaria(d.cache, 20, () => bancoMundial(d.codigo))));
    const mensuales = MENSUALES.flatMap((d, i) => (series[i]?.length ? [mensual(d, series[i]!)] : []));
    console.log(`[energia] mensuales: ${mensuales.map((m) => m.id).join(', ') || 'ninguno'}`);
    return { mensuales };
  })();
  return memo;
}
