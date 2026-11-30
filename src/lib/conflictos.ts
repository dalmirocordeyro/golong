// Rutas marítimas en zonas de conflicto: barcos que cruzan cada paso, según PortWatch (FMI),
// que estima los cruces con datos satelitales (AIS) y publica con algunos días de demora.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchJSON } from './upstream';
import { addDays } from './series';
import type { Point } from './types';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/ind' : '.cache/yahoo/ind';
const PORTWATCH = 'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query';

export const PASOS = [
  { id: 'chokepoint6', slug: 'ormuz', nombre: 'Estrecho de Ormuz', zona: 'Golfo Pérsico · Irán' },
  { id: 'chokepoint4', slug: 'bab-el-mandeb', nombre: 'Estrecho de Bab el-Mandeb', zona: 'Mar Rojo · Yemen' },
  { id: 'chokepoint1', slug: 'suez', nombre: 'Canal de Suez', zona: 'Egipto · Mar Rojo' },
  { id: 'chokepoint7', slug: 'buena-esperanza', nombre: 'Cabo de Buena Esperanza', zona: 'Ruta alternativa al Mar Rojo' },
  { id: 'chokepoint3', slug: 'bosforo', nombre: 'Estrecho del Bósforo', zona: 'Mar Negro · Turquía' },
  { id: 'chokepoint28', slug: 'kerch', nombre: 'Estrecho de Kerch', zona: 'Mar Negro · Rusia y Ucrania' },
  { id: 'chokepoint11', slug: 'taiwan', nombre: 'Estrecho de Taiwán', zona: 'China · Taiwán' },
] as const;

export interface Paso {
  slug: string;
  nombre: string;
  zona: string;
  /** Último día con datos */
  fecha: string;
  /** Barcos en los últimos 7 días y en los mismos 7 días de un año antes */
  u7: number;
  u7Tanker: number;
  a1: number | null;
  /** Barcos por semana (lunes a domingo): total y petroleros */
  semanal: Point[];
  semanalTanker: Point[];
}

/** Suma por semana (lunes a domingo), con la fecha del lunes. Descarta semanas incompletas. */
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

const suma = (pts: Point[], desde: string, hasta: string) => pts.filter((p) => p[0] > desde && p[0] <= hasta).reduce((a, p) => a + p[1], 0);

async function descargar(p: (typeof PASOS)[number]): Promise<Paso> {
  const q = new URLSearchParams({
    where: `portid='${p.id}'`,
    outFields: 'date,n_total,n_tanker',
    orderByFields: 'date DESC',
    resultRecordCount: '900',
    f: 'json',
  });
  const j = await fetchJSON<{ features?: { attributes: { date: string | number; n_total: number | null; n_tanker: number | null } }[] }>(`${PORTWATCH}?${q}`, {
    timeoutMs: 15000,
    retries: 1,
  });
  const rows = (j.features ?? [])
    .map((f) => f.attributes)
    .map((a) => ({ d: typeof a.date === 'number' ? new Date(a.date).toISOString().slice(0, 10) : String(a.date).slice(0, 10), t: a.n_total ?? 0, k: a.n_tanker ?? 0 }))
    .sort((a, b) => a.d.localeCompare(b.d));
  if (rows.length < 400) throw new Error(`PortWatch: pocos datos de ${p.nombre}`);
  const total: Point[] = rows.map((r) => [r.d, r.t]);
  const tanker: Point[] = rows.map((r) => [r.d, r.k]);
  const fecha = rows[rows.length - 1].d;
  const haceUnAnio = addDays(fecha, -364);
  return {
    slug: p.slug,
    nombre: p.nombre,
    zona: p.zona,
    fecha,
    u7: suma(total, addDays(fecha, -7), fecha),
    u7Tanker: suma(tanker, addDays(fecha, -7), fecha),
    a1: rows[0].d <= addDays(haceUnAnio, -7) ? suma(total, addDays(haceUnAnio, -7), haceUnAnio) : null,
    semanal: porSemana(total),
    semanalTanker: porSemana(tanker),
  };
}

let memo: Promise<Paso[]> | null = null;

export function getPasos(): Promise<Paso[]> {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const out = await Promise.all(
      PASOS.map(async (p) => {
        const file = join(DIR, `paso-${p.slug}.json`);
        try {
          const v = await descargar(p);
          await writeFile(file, JSON.stringify(v));
          return v;
        } catch (e) {
          console.warn(`[conflictos] ${p.nombre}: ${(e as Error).message}; uso la copia guardada si hay.`);
          try {
            return JSON.parse(await readFile(file, 'utf8')) as Paso;
          } catch {
            return null;
          }
        }
      }),
    );
    const pasos = out.filter((p): p is Paso => p != null);
    console.log(`[conflictos] pasos marítimos: ${pasos.length}/${PASOS.length}`);
    return pasos;
  })();
  return memo;
}
