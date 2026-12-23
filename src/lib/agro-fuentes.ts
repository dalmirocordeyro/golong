// Hacienda y granos de la Argentina. Lo usan el armado del sitio (src/lib/agro.ts) y el Worker
// (/api/agro, ver worker/index.js), así que no depende de Node ni de Astro.
//
// - Mercado Agroganadero de Cañuelas (MAG): precio del kilo vivo por categoría e índices INMAG
//   (novillo) e IGMAG (general). El sitio no tiene API: se leen sus tablas HTML, que se piden con
//   un formulario (fecha inicial y final) y vienen en Windows-1252.
// - Bolsa de Comercio de Rosario: precios de pizarra de la Cámara Arbitral de Cereales (últimos 5 días).

export const MAG = 'https://www.mercadoagroganadero.com.ar';
export const MAG_CATEGORIAS = '/dll/hacienda1.dll/haciinfo000502';
export const MAG_INMAG = '/dll/hacienda2.dll/haciinfo000011';
export const MAG_IGMAG = '/dll/hacienda2.dll/haciinfo000014';
export const BCR_PIZARRA = 'https://www.bcr.com.ar/es/mercados/mercado-de-granos/cotizaciones/cotizaciones-locales-0';

/** Pide una página del MAG con el formulario de fechas; devuelve los bytes. */
export type PedirMag = (url: string, cuerpo: string) => Promise<Uint8Array>;

export interface DiaMag {
  fecha: string;
  cabezas: number | null;
  /** $/kg vivo; null cuando el MAG no lo publica (pocos novillos en la rueda) */
  inmag: number | null;
  igmag: number | null;
}

export interface CategoriaMag {
  nombre: string;
  min: number | null;
  max: number | null;
  prom: number | null;
  cabezas: number | null;
  kg: number | null;
}

export interface GrupoMag {
  /** Novillos, Novillitos, Vaquillonas, Vacas, Toros, MEJ */
  grupo: string;
  prom: number | null;
  cabezas: number | null;
  kg: number | null;
  categorias: CategoriaMag[];
}

export interface Hacienda {
  /** Última rueda con precios por categoría (AAAA-MM-DD) */
  fecha: string;
  cabezas: number | null;
  kg: number | null;
  /** Promedio general de la rueda, $/kg vivo */
  prom: number | null;
  grupos: GrupoMag[];
  inmag: { valor: number; fecha: string; anterior: number | null } | null;
  igmag: { valor: number; fecha: string; anterior: number | null } | null;
  /** Ruedas recientes (para el ingreso de la semana) */
  dias: DiaMag[];
}

export interface Grano {
  producto: string;
  /** [fecha, $/tn o null si no hubo cotización] de los últimos días, del más viejo al más nuevo */
  dias: [string, number | null][];
  ultimo: number | null;
  fecha: string | null;
  anterior: number | null;
}

// ---- utilidades ----

// Windows-1252: los bytes 0x80-0x9F no son Latin-1.
const CP1252 = '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';
export function deWindows1252(bytes: Uint8Array): string {
  const partes: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    const trozo = bytes.subarray(i, i + 8192);
    let s = '';
    for (const b of trozo) s += b >= 0x80 && b < 0xa0 ? CP1252[b - 0x80] : String.fromCharCode(b);
    partes.push(s);
  }
  return partes.join('');
}

const ENTIDADES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ' };
const texto = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d+|[a-zA-Z]+);/g, (m, e: string) => (e[0] === '#' ? String.fromCharCode(Number(e.slice(1))) : (ENTIDADES[e] ?? m)))
    .replace(/\s+/g, ' ')
    .trim();

/** Filas de todas las tablas del HTML, como listas de textos de celda. */
export function filas(html: string): string[][] {
  const out: string[][] = [];
  for (const tr of html.match(/<tr[\s>][\s\S]*?<\/tr>/gi) ?? []) {
    const celdas = [...tr.matchAll(/<t[dh](?:\s[^>]*)?>([\s\S]*?)<\/t[dh]>/gi)].map((m) => texto(m[1]));
    if (celdas.some(Boolean)) out.push(celdas);
  }
  return out;
}

/** Número en formato argentino ("1.095", "4.096,513", "$ 575.000,00"); null si no es un número. */
export function numAr(s: string | undefined): number | null {
  const t = String(s ?? '').replace(/[$\s]|US\$|u\$s/gi, '').replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

const isoDe = (dmy: string) => `${dmy.slice(6, 10)}-${dmy.slice(3, 5)}-${dmy.slice(0, 2)}`;
const dmyDe = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
export const sumarDias = (iso: string, n: number) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/** Fecha de hoy en la Argentina (AAAA-MM-DD). */
export const hoyAr = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);

// ---- Mercado Agroganadero ----

export function cuerpoMag(desde: string, hasta: string): string {
  return new URLSearchParams({ ID: '', CP: '', FLASH: '', USUARIO: 'SIN IDENTIFICAR', OPCIONMENU: '', OPCIONSUBMENU: '', txtFechaIni: dmyDe(desde), txtFechaFin: dmyDe(hasta) }).toString();
}

async function consultarMag(pedir: PedirMag, ruta: string, desde: string, hasta: string): Promise<string[][]> {
  return filas(deWindows1252(await pedir(MAG + ruta, cuerpoMag(desde, hasta))));
}

/** Tabla diaria de un índice ("Ma 01/12/2026 | 10.626 | 16.196.987.600,00 | 3.938,478"). */
export function leerIndice(rows: string[][]): { fecha: string; cabezas: number | null; valor: number | null }[] {
  const out: { fecha: string; cabezas: number | null; valor: number | null }[] = [];
  for (const c of rows) {
    const m = /(\d{2}\/\d{2}\/\d{4})$/.exec(c[0] ?? '');
    if (!m || c.length < 4) continue;
    const valor = numAr(c[3]);
    out.push({ fecha: isoDe(m[1]), cabezas: numAr(c[1]), valor: valor && valor > 0 ? valor : null });
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

const GRUPOS: Record<string, string> = { NOVILLOS: 'Novillos', NOVILLITOS: 'Novillitos', VAQUILLONAS: 'Vaquillonas', VACAS: 'Vacas', TOROS: 'Toros', MEJ: 'MEJ' };

/** "Esp.Joven + 430" → "Especial joven · más de 430 kg" */
export function nombreCategoria(s: string): string {
  let t = s
    .replace(/Esp\.\s*Joven/i, 'Especial joven')
    .replace(/\bEsp\.?(?=\s|$)/i, 'Especial')
    .replace(/Conserva Buena/i, 'Conserva buena')
    .replace(/Conserva Inferior/i, 'Conserva inferior')
    .trim();
  const peso = /\s*(h|\+)\s*(\d{3})\s*$/.exec(t);
  if (peso) t = `${t.slice(0, peso.index).trim()} · ${peso[1] === 'h' ? 'hasta' : 'más de'} ${peso[2]} kg`;
  return t;
}

/** Tabla "Precios por Categoría": filas por categoría, subtotal por grupo y total. */
export function leerCategorias(rows: string[][]): { grupos: GrupoMag[]; total: { prom: number | null; cabezas: number | null; kg: number | null } | null } {
  const grupos: GrupoMag[] = [];
  let total: { prom: number | null; cabezas: number | null; kg: number | null } | null = null;
  let actual = null as GrupoMag | null;
  for (const c of rows) {
    if (c.length < 9) continue;
    const primera = (c[0] ?? '').trim();
    const palabra = primera.split(' ')[0].toUpperCase();
    if (/^totales/i.test(primera)) {
      total = { prom: numAr(c[3]), cabezas: numAr(c[5]), kg: numAr(c[8]) };
      continue;
    }
    if (GRUPOS[palabra] && numAr(c[3]) != null) {
      if (actual?.grupo !== GRUPOS[palabra]) {
        actual = { grupo: GRUPOS[palabra], prom: null, cabezas: null, kg: null, categorias: [] };
        grupos.push(actual);
      }
      actual.categorias.push({ nombre: nombreCategoria(primera.slice(palabra.length)), min: numAr(c[1]), max: numAr(c[2]), prom: numAr(c[3]), cabezas: numAr(c[5]), kg: numAr(c[8]) });
      continue;
    }
    // Subtotal del grupo: fila sin nombre, con promedio, cabezas, importe y kilos.
    if (!primera && actual && actual.prom == null && numAr(c[3]) != null && numAr(c[5]) != null) {
      actual.prom = numAr(c[3]);
      actual.cabezas = numAr(c[5]);
      actual.kg = numAr(c[8]);
    }
  }
  return { grupos, total };
}

function ultimoYAnterior(dias: DiaMag[], k: 'inmag' | 'igmag'): Hacienda['inmag'] {
  const con = dias.filter((d) => d[k] != null);
  const u = con[con.length - 1];
  if (!u) return null;
  return { valor: u[k]!, fecha: u.fecha, anterior: con[con.length - 2]?.[k] ?? null };
}

/** Última rueda del MAG: índices de las últimas semanas y precios por categoría del último día con operaciones. */
export async function hacienda(pedir: PedirMag, hoy = hoyAr()): Promise<Hacienda> {
  const desde = sumarDias(hoy, -35);
  const [inmag, igmag] = await Promise.all([consultarMag(pedir, MAG_INMAG, desde, hoy), consultarMag(pedir, MAG_IGMAG, desde, hoy)]);
  const porFecha = new Map<string, DiaMag>();
  for (const r of leerIndice(inmag)) porFecha.set(r.fecha, { fecha: r.fecha, cabezas: r.cabezas, inmag: r.valor, igmag: null });
  for (const r of leerIndice(igmag)) {
    const d = porFecha.get(r.fecha) ?? { fecha: r.fecha, cabezas: r.cabezas, inmag: null, igmag: null };
    d.igmag = r.valor;
    porFecha.set(r.fecha, d);
  }
  const dias = [...porFecha.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
  // Rueda: el día más nuevo con hacienda vendida y precios por categoría. El MAG calcula el INMAG y el IGMAG
  // al cierre y solo si entra suficiente hacienda, así que la rueda de hoy aparece antes que sus índices.
  const ruedas = dias.filter((d) => (d.cabezas ?? 0) > 0);
  if (!ruedas.length) throw new Error(`MAG: no encuentro ruedas (${dias.length} días leídos)`);
  for (const r of ruedas.slice(-4).reverse()) {
    const { grupos, total } = leerCategorias(await consultarMag(pedir, MAG_CATEGORIAS, r.fecha, r.fecha));
    if (!grupos.length) continue;
    return {
      fecha: r.fecha,
      cabezas: total?.cabezas ?? r.cabezas,
      kg: total?.kg ?? null,
      prom: total?.prom ?? r.igmag,
      grupos,
      inmag: ultimoYAnterior(dias, 'inmag'),
      igmag: ultimoYAnterior(dias, 'igmag'),
      dias: dias.slice(-15),
    };
  }
  throw new Error('MAG: no encuentro precios por categoría');
}

/** INMAG e IGMAG diarios entre dos fechas. */
export async function historiaMag(pedir: PedirMag, desde: string, hasta = hoyAr()): Promise<{ inmag: [string, number][]; igmag: [string, number][] }> {
  const [a, b] = await Promise.all([consultarMag(pedir, MAG_INMAG, desde, hasta), consultarMag(pedir, MAG_IGMAG, desde, hasta)]);
  const serie = (rows: string[][]) => leerIndice(rows).filter((r) => r.valor != null).map((r) => [r.fecha, r.valor!] as [string, number]);
  return { inmag: serie(a), igmag: serie(b) };
}

// ---- Granos: pizarra de Rosario ----

const PRODUCTOS: Record<string, string> = { soja: 'Soja', maiz: 'Maíz', trigo: 'Trigo', girasol: 'Girasol', sorgo: 'Sorgo' };
const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function leerPizarra(html: string): Grano[] {
  const rows = filas(html);
  const cab = rows.find((c) => c.filter((x) => /^\d{2}\/\d{2}\/\d{4}$/.test(x)).length >= 2);
  if (!cab) throw new Error('BCR: no encuentro la tabla de pizarra');
  const fechas = cab.filter((x) => /^\d{2}\/\d{2}\/\d{4}$/.test(x)).map(isoDe);
  const out: Grano[] = [];
  for (const c of rows) {
    const clave = sinTildes(c[0] ?? '');
    if (!PRODUCTOS[clave] || out.some((g) => g.producto === PRODUCTOS[clave])) continue;
    const valores = c.slice(c.length - fechas.length).map((v) => numAr(v));
    const dias = fechas.map((f, i) => [f, valores[i] ?? null] as [string, number | null]).sort((a, b) => a[0].localeCompare(b[0]));
    const con = dias.filter((d) => d[1] != null);
    out.push({ producto: PRODUCTOS[clave], dias, ultimo: con[con.length - 1]?.[1] ?? null, fecha: con[con.length - 1]?.[0] ?? null, anterior: con[con.length - 2]?.[1] ?? null });
  }
  if (!out.length) throw new Error('BCR: tabla de pizarra vacía');
  const orden = Object.values(PRODUCTOS);
  return out.sort((a, b) => orden.indexOf(a.producto) - orden.indexOf(b.producto));
}
