// Memoria y chips: índices de precios mensuales.
// - Banco de Corea (ECOS): precio de exportación de la DRAM y de la memoria flash, y volumen exportado.
//   Corea es donde fabrican Samsung y SK Hynix. Pide una clave gratuita (BOK_API_KEY); sin clave no se muestra.
// - FRED: índice de precios al productor de semiconductores y componentes electrónicos de EE.UU. (BLS).
// Las fuentes publican una vez por mes: se descargan una vez por día.
import { mkdir } from 'node:fs/promises';
import { fetchJSON, fetchText } from './upstream';
import { addDays, lastBefore } from './series';
import { conCacheDiaria, type Indicador } from './indicadores';
import type { Point } from './types';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/ind' : '.cache/yahoo/ind';
const DESDE = '2016-01';

/** Arma un indicador mensual: variación contra el mes anterior y contra el mismo mes del año anterior. */
function mensual(id: string, nombre: string, detalle: string, points: Point[]): Indicador | null {
  if (points.length < 13) return null;
  const last = points[points.length - 1];
  const vs = (p: Point | null) => (p && p[1] ? (last[1] / p[1] - 1) * 100 : null);
  const anterior = vs(lastBefore(points, last[0]));
  return {
    id, nombre, detalle, grupo: 'chips-precios', yahoo: '', format: 'num',
    ultimo: last[1], fecha: last[0],
    var1d: anterior, var1m: anterior, var1a: vs(lastBefore(points, addDays(last[0], -364))),
    points,
  };
}

// ---- FRED ----
async function fred(serie: string): Promise<Point[]> {
  const csv = await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${serie}`, { timeoutMs: 20000, retries: 1 });
  const pts: Point[] = [];
  for (const linea of csv.split(/\r?\n/).slice(1)) {
    const [d, v] = linea.split(',');
    const n = Number(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && v && v !== '.' && Number.isFinite(n) && d >= `${DESDE}-01`) pts.push([d, n]);
  }
  if (pts.length < 13) throw new Error(`FRED ${serie}: pocos datos`);
  return pts;
}

// ---- Banco de Corea (ECOS) ----
type Fila = Record<string, string>;
const CLAVE = process.env.BOK_API_KEY?.trim() || '';
const ocultar = (s: string) => (CLAVE ? s.split(CLAVE).join('***').split(encodeURIComponent(CLAVE)).join('***') : s);

async function ecos(servicio: string, ...partes: string[]): Promise<Fila[]> {
  const url = `https://ecos.bok.or.kr/api/${servicio}/${encodeURIComponent(CLAVE)}/json/kr/1/10000/${partes.map(encodeURIComponent).join('/')}`;
  let j: Record<string, { row?: Fila[] } & Fila>;
  try {
    j = await fetchJSON(url, { timeoutMs: 25000, retries: 1 });
  } catch (e) {
    throw new Error(ocultar((e as Error).message));
  }
  if (!j[servicio]) {
    const r = (j as unknown as { RESULT?: { CODE?: string; MESSAGE?: string } }).RESULT;
    throw new Error(`ECOS ${servicio}: ${r?.CODE ?? '?'} ${r?.MESSAGE ?? ''}`);
  }
  return j[servicio].row ?? [];
}

interface Busqueda {
  /** Nombre del cuadro (en coreano) y, entre los que coinciden, cuáles van primero */
  cuadro: RegExp;
  cuadroPreferido: RegExp;
  /** Ítems a buscar, en orden de preferencia */
  items: RegExp[];
  /** Entre las variantes del ítem (moneda, tipo de índice), cuál se prefiere */
  variantes: RegExp[];
}

interface SerieEcos {
  cuadro: string;
  item: string;
  variante: string;
  points: Point[];
}

async function serieEcos(tablas: Fila[], b: Busqueda): Promise<SerieEcos> {
  const candidatos = tablas
    .filter((t) => t.CYCLE === 'M' && t.SRCH_YN !== 'N' && b.cuadro.test(t.STAT_NAME ?? ''))
    .sort((x, y) => Number(!b.cuadroPreferido.test(x.STAT_NAME)) - Number(!b.cuadroPreferido.test(y.STAT_NAME)))
    .slice(0, 6);
  if (!candidatos.length) throw new Error(`no hay cuadros que coincidan con ${b.cuadro}`);
  for (const patron of b.items) {
    for (const t of candidatos) {
      const items = await ecos('StatisticItemList', t.STAT_CODE);
      const it = items.find((i) => (i.CYCLE ?? 'M') === 'M' && patron.test(i.ITEM_NAME ?? ''));
      if (!it) continue;
      const grupo = Number((it.GRP_CODE ?? 'Group1').replace(/\D/g, '')) || 1;
      const hasta = new Date().toISOString().slice(0, 7).replace('-', '');
      const filas = await ecos('StatisticSearch', t.STAT_CODE, 'M', DESDE.replace('-', ''), hasta, ...(grupo === 1 ? [it.ITEM_CODE] : []));
      const propias = filas.filter((f) => f[`ITEM_CODE${grupo}`] === it.ITEM_CODE);
      // Variantes: el resto de las columnas de ítem (moneda, tipo de índice).
      const variante = (f: Fila) => [1, 2, 3, 4].filter((n) => n !== grupo).map((n) => f[`ITEM_NAME${n}`]).filter(Boolean).join(' · ');
      const nombres = [...new Set(propias.map(variante))];
      const puntaje = (v: string) => {
        const i = b.variantes.findIndex((re) => re.test(v));
        return i < 0 ? b.variantes.length : i;
      };
      const elegida = nombres.sort((x, y) => puntaje(x) - puntaje(y))[0] ?? '';
      const points: Point[] = propias
        .filter((f) => variante(f) === elegida && /^\d{6}$/.test(f.TIME) && f.DATA_VALUE !== '' && Number.isFinite(Number(f.DATA_VALUE)))
        .map((f) => [`${f.TIME.slice(0, 4)}-${f.TIME.slice(4, 6)}-01`, Number(f.DATA_VALUE)] as Point)
        .sort((x, y) => x[0].localeCompare(y[0]));
      if (points.length >= 13) return { cuadro: `${t.STAT_CODE} ${t.STAT_NAME}`, item: it.ITEM_NAME, variante: elegida, points };
    }
  }
  throw new Error(`sin datos para ${b.items.join(', ')} en ${candidatos.map((t) => t.STAT_CODE + ' ' + t.STAT_NAME).join(' | ')}`);
}

const PRECIO_EXPORTACION = { cuadro: /수출물가지수/, cuadroPreferido: /기본분류/, variantes: [/달러/, /계약/, /원화/] };

async function corea(): Promise<{ dram: SerieEcos | null; flash: SerieEcos | null; volumen: SerieEcos | null }> {
  const tablas = await ecos('StatisticTableList');
  const intento = async (nombre: string, b: Busqueda) => {
    try {
      const s = await serieEcos(tablas, b);
      console.log(`[chips] Banco de Corea, ${nombre}: ${s.cuadro} › ${s.item} › ${s.variante || '—'} (${s.points.length} meses)`);
      return s;
    } catch (e) {
      console.warn(`[chips] Banco de Corea, ${nombre}: ${ocultar((e as Error).message)}`);
      return null;
    }
  };
  const dram = await intento('DRAM', { ...PRECIO_EXPORTACION, items: [/^\s*D램/, /DRAM/i] });
  const flash = await intento('flash', { ...PRECIO_EXPORTACION, items: [/플래시/, /flash/i] });
  const volumen = await intento('volumen', {
    cuadro: /수출물량|무역지수/,
    cuadroPreferido: /기본분류|품목/,
    items: [/D램/, /메모리/, /반도체/, /컴퓨터.*전자/],
    variantes: [/물량/, /달러/],
  });
  if (!dram && !flash && !volumen) throw new Error('ninguna serie');
  return { dram, flash, volumen };
}

const NOMBRE_VOLUMEN: [RegExp, string][] = [
  [/D램/, 'DRAM'],
  [/메모리/, 'memoria'],
  [/반도체/, 'semiconductores'],
  [/컴퓨터/, 'computadoras, electrónica y óptica'],
];

export interface DatosChips {
  /** Índices mensuales: DRAM, flash, volumen exportado y precios al productor de EE.UU. */
  precios: Indicador[];
  /** Precio de la DRAM contra volumen exportado, mes a mes */
  curva: { fecha: string; precio: number; volumen: number }[];
  /** Qué mide el volumen exportado (DRAM, semiconductores...) */
  volumenDe: string | null;
}

let memo: Promise<DatosChips> | null = null;

export function getChips(): Promise<DatosChips> {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const [ppi, kr] = await Promise.all([
      conCacheDiaria('fred-ppi-chips', 20, () => fred('PCU33443344')),
      CLAVE ? conCacheDiaria('bok-chips', 20, corea) : Promise.resolve(null),
    ]);
    const volumenDe = kr?.volumen ? (NOMBRE_VOLUMEN.find(([re]) => re.test(kr.volumen!.item))?.[1] ?? kr.volumen.item) : null;
    const precios = [
      kr?.dram && mensual('dram', 'Precio de la DRAM', 'Índice de precios de exportación de Corea · 2020 = 100', kr.dram.points),
      kr?.flash && mensual('flash', 'Precio de la memoria flash', 'Índice de precios de exportación de Corea · 2020 = 100', kr.flash.points),
      kr?.volumen && mensual('chips-volumen', `Volumen exportado de ${volumenDe}`, 'Índice de cantidades exportadas por Corea · 2020 = 100', kr.volumen.points),
      ppi && mensual('ppi-chips', 'Precios al productor de chips (EE.UU.)', 'Semiconductores y componentes electrónicos · índice dic-1984 = 100', ppi),
    ].filter((i): i is Indicador => !!i);
    const vol = new Map(kr?.volumen?.points ?? []);
    const curva = (kr?.dram?.points ?? []).filter((p) => vol.has(p[0])).map((p) => ({ fecha: p[0], precio: p[1], volumen: vol.get(p[0])! }));
    console.log(`[chips] índices mensuales: ${precios.map((p) => p.id).join(', ') || 'ninguno'}${CLAVE ? '' : ' (sin clave del Banco de Corea)'}`);
    return { precios, curva, volumenDe };
  })();
  return memo;
}
