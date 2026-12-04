// Datos BCRA (/bcra): variables diarias y mensuales de la API de estadísticas monetarias del Banco Central
// (v4.0). Diarias: últimos 5 años; mensuales: desde 2016. En el navegador, los últimos valores se refrescan
// con /api/bcra (ver worker/index.js). Si la API no responde se usa la copia guardada en .cache.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchJSON } from './upstream';
import { addDays, lastBefore } from './series';
import { VARIABLES_BCRA, type DefBcra } from './bcra-fmt';
import type { Point } from './types';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/bcra' : '.cache/yahoo/bcra';
const API = 'https://api.bcra.gob.ar/estadisticas/v4.0/monetarias';
const FRESCA_MS = 60 * 60e3;

export interface VarBcra extends DefBcra {
  ultimo: number;
  fecha: string;
  anterior: number | null;
  /** Valor de hace un mes y de hace un año (o el último anterior a esa fecha) */
  hace1m: number | null;
  hace1a: number | null;
  points: Point[];
}

interface Respuesta {
  results?: { detalle?: { fecha: string; valor: number }[] }[];
}

const hoy = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);

async function serie(d: DefBcra): Promise<Point[]> {
  const archivo = join(DIR, `${d.id}.json`);
  let guardada: { at: string; v: Point[] } | null = null;
  try {
    guardada = JSON.parse(await readFile(archivo, 'utf8'));
  } catch {
    guardada = null;
  }
  if (guardada && Date.now() - Date.parse(guardada.at) < FRESCA_MS) return guardada.v;
  try {
    const desde = d.mensual ? '2016-01-01' : addDays(hoy(), -1830);
    const j = await fetchJSON<Respuesta>(`${API}/${d.id}?desde=${desde}&hasta=${hoy()}&limit=3000`, { timeoutMs: 20000, retries: 2 });
    const v = (j.results?.[0]?.detalle ?? [])
      .filter((x) => typeof x.valor === 'number' && Number.isFinite(x.valor) && /^\d{4}-\d{2}-\d{2}/.test(x.fecha))
      .map((x) => [x.fecha.slice(0, 10), x.valor] as Point)
      .sort((a, b) => a[0].localeCompare(b[0]));
    if (!v.length) throw new Error('serie vacía');
    await writeFile(archivo, JSON.stringify({ at: new Date().toISOString(), v }));
    return v;
  } catch (e) {
    console.warn(`[bcra] ${d.id} ${d.nombre}: ${(e as Error).message}; ${guardada ? `uso la copia de ${guardada.at}` : 'sin copia'}.`);
    return guardada?.v ?? [];
  }
}

let memo: Promise<VarBcra[]> | null = null;

export function getBcraDatos(): Promise<VarBcra[]> {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const out = new Map<number, VarBcra>();
    const cola = [...VARIABLES_BCRA];
    const trabajador = async () => {
      while (cola.length) {
        const d = cola.shift()!;
        const points = await serie(d);
        if (!points.length) continue;
        const [fecha, ultimo] = points[points.length - 1];
        out.set(d.id, {
          ...d,
          ultimo,
          fecha,
          anterior: points[points.length - 2]?.[1] ?? null,
          hace1m: lastBefore(points, addDays(fecha, d.mensual ? -27 : -29))?.[1] ?? null,
          hace1a: lastBefore(points, addDays(fecha, -364))?.[1] ?? null,
          points,
        });
      }
    };
    await Promise.all(Array.from({ length: 4 }, trabajador));
    const items = VARIABLES_BCRA.map((d) => out.get(d.id)).filter((v): v is VarBcra => !!v);
    const ultima = items.filter((v) => !v.mensual).reduce((a, v) => (v.fecha > a ? v.fecha : a), '');
    console.log(`[bcra] ${items.length}/${VARIABLES_BCRA.length} variables · último dato diario: ${ultima || '—'}`);
    return items;
  })();
  return memo;
}
