// Energía y minería: datos que no salen de Yahoo.
// - Hierro, carbón y gas natural licuado de Asia: precios mensuales del FMI, publicados en FRED.
// - Combustibles en Argentina: precios que las estaciones informan a la Secretaría de Energía
//   (Resolución 314/2016). Se toma la mediana de los precios informados en los últimos 45 días.
//   El servidor de Energía no atiende conexiones desde fuera del país, así que el archivo se pide
//   primero al Worker del sitio (/api/surtidor, ver worker/index.js) y, si no responde, directo.
// Se descargan una vez por día y se reusan de .cache si la fuente no responde.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchJSON, fetchText } from './upstream';
import { addDays, lastBefore } from './series';
import { conCacheDiaria, type Indicador } from './indicadores';
import type { Point } from './types';
import { SITE } from '../site.config';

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

// ───────────── Combustibles en surtidor ─────────────

export const PRODUCTOS = [
  { clave: 'Gas Oil Grado 2', nombre: 'Gasoil', unidad: 'litro' },
  { clave: 'Gas Oil Grado 3', nombre: 'Gasoil premium', unidad: 'litro' },
  { clave: 'Nafta (súper) entre 92 y 95 Ron', nombre: 'Nafta súper', unidad: 'litro' },
  { clave: 'Nafta (premium) de más de 95 Ron', nombre: 'Nafta premium', unidad: 'litro' },
  { clave: 'GNC', nombre: 'GNC', unidad: 'm³' },
];

export const PROVINCIAS = [
  { clave: 'CAPITAL FEDERAL', nombre: 'Ciudad de Buenos Aires' },
  { clave: 'BUENOS AIRES', nombre: 'Provincia de Buenos Aires' },
  { clave: 'CORDOBA', nombre: 'Córdoba' },
  { clave: 'SANTA FE', nombre: 'Santa Fe' },
  { clave: 'MENDOZA', nombre: 'Mendoza' },
  { clave: 'NEUQUEN', nombre: 'Neuquén' },
  { clave: 'TUCUMAN', nombre: 'Tucumán' },
  { clave: 'CHUBUT', nombre: 'Chubut' },
];

/** Mínimo de estaciones para mostrar una mediana */
const MIN_ESTACIONES = 5;
const DIAS = 45;

export interface FilaSurtidor {
  lugar: string;
  /** Mediana por producto, en el orden de PRODUCTOS (null si hay pocas estaciones) */
  precios: (number | null)[];
  estaciones: number;
}
export interface Surtidor {
  desde: string;
  hasta: string;
  filas: FilaSurtidor[];
}

function partir(linea: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i];
    if (ch === '"') {
      if (q && linea[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (ch === ',' && !q) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const mediana = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

async function bajarDirecto(): Promise<string> {
  const pkg = await fetchJSON<{ result: { resources: { name: string; url: string }[] } }>(
    'https://datos.energia.gob.ar/api/3/action/package_show?id=precios-en-surtidor',
    { timeoutMs: 15000, retries: 0 },
  );
  const rec = pkg.result.resources.find((r) => /314/.test(r.name) && !/hist/i.test(r.name));
  if (!rec) throw new Error('Energía: no encontré el archivo de precios vigentes');
  return fetchText(rec.url, { timeoutMs: 90000, retries: 0 });
}

async function bajarCsv(): Promise<string> {
  try {
    const t = await fetchText(`${SITE.url}/api/surtidor`, { timeoutMs: 90000, retries: 1 });
    if (!t.startsWith('indice_tiempo')) throw new Error('respuesta inesperada');
    return t;
  } catch (e) {
    console.warn(`[energia] surtidor por el Worker: ${(e as Error).message}; pruebo directo.`);
    return bajarDirecto();
  }
}

/** Si la descarga falló hace poco, no se reintenta en cada actualización del sitio. */
const FALLO = join(DIR, 'surtidor-fallo.txt');
async function surtidorConPausa(): Promise<Surtidor> {
  const ultimo = Date.parse(await readFile(FALLO, 'utf8').catch(() => ''));
  if (Date.now() - ultimo < 3 * 3600e3) throw new Error('falló hace menos de 3 horas; no reintento todavía');
  try {
    return await descargarSurtidor();
  } catch (e) {
    await writeFile(FALLO, new Date().toISOString()).catch(() => {});
    throw e;
  }
}

async function descargarSurtidor(): Promise<Surtidor> {
  const texto = await bajarCsv();
  const lineas = texto.split(/\r?\n/);
  const h = partir(lineas[0]);
  const col = (n: string) => {
    const i = h.indexOf(n);
    if (i < 0) throw new Error(`Energía: falta la columna ${n}`);
    return i;
  };
  const [iProv, iProd, iHor, iPrecio, iFecha, iEst] = ['provincia', 'producto', 'tipohorario', 'precio', 'fecha_vigencia', 'idempresa'].map(col);

  interface Dato { prov: string; prod: number; precio: number; fecha: string; est: string }
  const datos: Dato[] = [];
  let hasta = '';
  for (const l of lineas.slice(1)) {
    if (!l) continue;
    const c = partir(l);
    if (c[iHor] !== 'Diurno') continue;
    const prod = PRODUCTOS.findIndex((p) => p.clave === c[iProd]);
    const precio = Number(c[iPrecio]);
    const fecha = (c[iFecha] ?? '').slice(0, 10);
    if (prod < 0 || !(precio > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) continue;
    datos.push({ prov: c[iProv], prod, precio, fecha, est: c[iEst] });
    if (fecha > hasta) hasta = fecha;
  }
  if (!hasta) throw new Error('Energía: archivo sin precios');
  const desde = addDays(hasta, -DIAS);
  const recientes = datos.filter((d) => d.fecha >= desde);

  // Se descartan cargas con errores evidentes: menos de la mitad o más del doble de la mediana del país.
  const ref = PRODUCTOS.map((_, p) => {
    const a = recientes.filter((d) => d.prod === p).map((d) => d.precio);
    return a.length ? mediana(a) : 0;
  });
  const validos = recientes.filter((d) => ref[d.prod] && d.precio >= ref[d.prod] / 2 && d.precio <= ref[d.prod] * 2);

  const fila = (lugar: string, ds: Dato[]): FilaSurtidor => ({
    lugar,
    precios: PRODUCTOS.map((_, p) => {
      const a = ds.filter((d) => d.prod === p).map((d) => d.precio);
      return a.length >= MIN_ESTACIONES ? Math.round(mediana(a) * 10) / 10 : null;
    }),
    estaciones: new Set(ds.map((d) => d.est)).size,
  });
  const filas = [fila('Todo el país', validos)];
  for (const p of PROVINCIAS) {
    const f = fila(p.nombre, validos.filter((d) => d.prov === p.clave));
    if (f.precios.some((x) => x != null)) filas.push(f);
  }
  if (filas[0].precios.every((x) => x == null)) throw new Error('Energía: pocos precios recientes');
  return { desde, hasta, filas };
}

// ───────────── Todo junto ─────────────

export interface DatosEnergia {
  mensuales: Indicador[];
  surtidor: Surtidor | null;
}

let memo: Promise<DatosEnergia> | null = null;

export function getEnergia(): Promise<DatosEnergia> {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const [series, surtidor] = await Promise.all([
      Promise.all(MENSUALES.map((d) => conCacheDiaria(`fred-${d.serie}`, 20, () => fred(d.serie)))),
      conCacheDiaria('surtidor', 20, surtidorConPausa),
    ]);
    const mensuales = MENSUALES.flatMap((d, i) => (series[i]?.length ? [mensual(d, series[i]!)] : []));
    console.log(`[energia] mensuales: ${mensuales.map((m) => m.id).join(', ') || 'ninguno'} · surtidor: ${surtidor ? `${surtidor.filas.length} filas al ${surtidor.hasta}` : 'no'}`);
    return { mensuales, surtidor };
  })();
  return memo;
}
