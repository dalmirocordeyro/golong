// Rutas marítimas en zonas de conflicto: buques que cruzan cada paso, según PortWatch (FMI),
// que estima los cruces con datos satelitales (AIS) y publica con algunos días de demora.
// PortWatch actualiza una vez por semana y su servicio a veces falla: cada paso se descarga como
// mucho cada 12 horas, de a uno y con reintentos. Si falla, se usa la última copia buena, que el
// propio sitio publica en /data/pasos.json.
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
  /** Cuándo se descargó de PortWatch */
  obtenido?: string;
  /** Buques en los últimos 7 días y en los mismos 7 días de un año antes */
  u7: number;
  u7Tanker: number;
  a1: number | null;
  /** Buques por semana (lunes a domingo): total y petroleros */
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

async function descargar(p: (typeof PASOS)[number], filas = 900): Promise<Paso> {
  const q = new URLSearchParams({
    where: `portid='${p.id}'`,
    outFields: 'date,n_total,n_tanker',
    orderByFields: 'date DESC',
    resultRecordCount: String(filas),
    f: 'json',
  });
  const j = await fetchJSON<{ error?: { message?: string }; features?: { attributes: { date: string | number; n_total: number | null; n_tanker: number | null } }[] }>(`${PORTWATCH}?${q}`, {
    timeoutMs: 15000,
    retries: 0,
  });
  if (j.error) throw new Error(`PortWatch: ${j.error.message ?? 'error'}`);
  const rows = (j.features ?? [])
    .map((f) => f.attributes)
    .map((a) => ({ d: typeof a.date === 'number' ? new Date(a.date).toISOString().slice(0, 10) : String(a.date).slice(0, 10), t: a.n_total ?? 0, k: a.n_tanker ?? 0 }))
    .sort((a, b) => a.d.localeCompare(b.d));
  if (rows.length < 380) throw new Error(`PortWatch: pocos datos de ${p.nombre}`);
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

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FRESCO_HORAS = 12;
const PUBLICADOS = `${(process.env.SITE_URL || 'https://dolarahora.com.ar').replace(/\/$/, '')}/data/pasos.json`;

async function conReintentos(p: (typeof PASOS)[number]): Promise<Paso> {
  let ultimo: unknown;
  // El último intento pide menos filas (poco más de un año): a veces el servicio solo responde pedidos chicos.
  const filas = [900, 900, 420];
  for (let i = 0; i < filas.length; i++) {
    try {
      return { ...(await descargar(p, filas[i])), obtenido: new Date().toISOString() };
    } catch (e) {
      ultimo = e;
      if (i < filas.length - 1) await espera(2000 * 2 ** i);
    }
  }
  throw ultimo;
}

/** Última copia buena de cada paso: la que publica el sitio o, si no, la guardada en .cache */
async function copias(): Promise<Map<string, Paso>> {
  const m = new Map<string, Paso>();
  try {
    const j = await fetchJSON<{ pasos?: Paso[] }>(PUBLICADOS, { timeoutMs: 10000, retries: 1 });
    for (const p of j.pasos ?? []) if (p?.slug && p.semanal?.length) m.set(p.slug, p);
  } catch {
    /* primera vez o sitio sin el archivo */
  }
  for (const p of PASOS) {
    try {
      const local = JSON.parse(await readFile(join(DIR, `paso-${p.slug}.json`), 'utf8')) as Paso;
      const prev = m.get(p.slug);
      if (!prev || (local.obtenido ?? '') > (prev.obtenido ?? '')) m.set(p.slug, local);
    } catch {
      /* sin copia local */
    }
  }
  return m;
}

let memo: Promise<Paso[]> | null = null;

export function getPasos(): Promise<Paso[]> {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const previos = await copias();
    const pasos: Paso[] = [];
    let descargas = 0;
    for (const p of PASOS) {
      const prev = previos.get(p.slug);
      if (prev?.obtenido && Date.now() - Date.parse(prev.obtenido) < FRESCO_HORAS * 3600e3) {
        pasos.push(prev);
        continue;
      }
      if (descargas++) await espera(1500);
      try {
        const v = await conReintentos(p);
        await writeFile(join(DIR, `paso-${p.slug}.json`), JSON.stringify(v));
        pasos.push(v);
      } catch (e) {
        console.warn(`[conflictos] ${p.nombre}: ${(e as Error).message}; ${prev ? 'uso la copia anterior' : 'sin copia anterior'}.`);
        if (prev) pasos.push(prev);
      }
    }
    console.log(`[conflictos] pasos marítimos: ${pasos.length}/${PASOS.length} (${descargas} consultas a PortWatch)`);
    return pasos;
  })();
  return memo;
}
