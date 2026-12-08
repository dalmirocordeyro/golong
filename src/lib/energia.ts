// Energía y minería: datos que no salen de Yahoo.
// - Hierro, carbón y gas natural licuado de Asia: precios mensuales del FMI, publicados en FRED.
// Los combustibles en surtidor no se bajan acá: el servidor de Energía no atiende conexiones desde
// fuera del país, así que la página los pide al Worker (/api/combustibles, ver src/lib/surtidor.ts).
// Se descargan una vez por día y se reusan de .cache si la fuente no responde.
import { mkdir } from 'node:fs/promises';
import { fetchText } from './upstream';
import { addDays, lastBefore } from './series';
import { conCacheDiaria, type Indicador } from './indicadores';
import type { Point } from './types';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/ind' : '.cache/yahoo/ind';
const DESDE = '2016-01-01';

// ───────────── Precios mensuales (FMI vía FRED) ─────────────

const MENSUALES = [
  { id: 'hierro', serie: 'PIORECRUSDM', nombre: 'Mineral de hierro', detalle: 'US$ por tonelada · 62% Fe, puesto en China · promedio mensual' },
  { id: 'carbon', serie: 'PCOALAUUSDM', nombre: 'Carbón térmico', detalle: 'US$ por tonelada · Newcastle, Australia · promedio mensual' },
  { id: 'gnl-asia', serie: 'PNGASJPUSDM', nombre: 'Gas natural licuado (Asia)', detalle: 'US$ por millón de BTU · importado por Japón · promedio mensual' },
];

async function fred(serie: string): Promise<Point[]> {
  const csv = await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${serie}&cosd=${DESDE}`, { timeoutMs: 20000, retries: 1 });
  const pts: Point[] = [];
  for (const linea of csv.split(/\r?\n/).slice(1)) {
    const [d, v] = linea.split(',');
    const n = Number(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && v && v !== '.' && Number.isFinite(n) && d >= DESDE) pts.push([d, Math.round(n * 100) / 100]);
  }
  if (pts.length < 13) throw new Error(`FRED ${serie}: pocos datos`);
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
    const series = await Promise.all(MENSUALES.map((d) => conCacheDiaria(`fred-${d.serie}`, 20, () => fred(d.serie))));
    const mensuales = MENSUALES.flatMap((d, i) => (series[i]?.length ? [mensual(d, series[i]!)] : []));
    console.log(`[energia] mensuales: ${mensuales.map((m) => m.id).join(', ') || 'ninguno'}`);
    return { mensuales };
  })();
  return memo;
}
