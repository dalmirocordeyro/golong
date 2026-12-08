// Combustibles en surtidor: resumen del archivo de precios vigentes de la Secretaría de Energía
// (Resolución 314/2016). Lo usan el Worker (/api/combustibles, ver worker/index.js) y la página
// (src/scripts/combustibles.ts), así que no depende de Node ni de Astro.
// Se toma la mediana de los precios diurnos informados en los últimos 45 días, por producto y lugar.

export const ENERGIA_PAQUETE = 'https://datos.energia.gob.ar/api/3/action/package_show?id=precios-en-surtidor';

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

/** URL del archivo de precios vigentes, dentro de la respuesta de package_show. */
export function urlPreciosVigentes(paquete: { result?: { resources?: { name: string; url: string }[] } }): string {
  const rec = paquete.result?.resources?.find((r) => /314/.test(r.name) && !/hist/i.test(r.name));
  if (!rec || !/^https?:\/\/datos\.energia\.gob\.ar\//.test(rec.url)) throw new Error('Energía: no está el archivo de precios vigentes');
  return rec.url.replace(/^http:/, 'https:');
}

function sumarDias(fecha: string, n: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Campos de una línea de texto del CSV (se usa para el encabezado). */
function campos(linea: string): string[] {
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

const COMA = 44;
const COMILLA = 34;
const NL = 10;
const decoder = new TextDecoder();

/** Texto de los bytes [a, z), sin comillas alrededor. */
function texto(b: Uint8Array, a: number, z: number): string {
  if (b[a] === COMILLA && z - a >= 2 && b[z - 1] === COMILLA) {
    a++;
    z--;
  }
  let ascii = true;
  for (let i = a; i < z; i++) if (b[i] > 127) {
    ascii = false;
    break;
  }
  return ascii ? String.fromCharCode(...b.subarray(a, z)) : decoder.decode(b.subarray(a, z));
}

/** Año y mes (aaaamm) de los primeros 7 bytes de una línea, o 0 si no son una fecha. */
function anioMes(b: Uint8Array, p: number): number {
  if (b[p + 4] !== 45) return 0;
  return ((b[p] - 48) * 1000 + (b[p + 1] - 48) * 100 + (b[p + 2] - 48) * 10 + (b[p + 3] - 48)) * 100 + (b[p + 5] - 48) * 10 + (b[p + 6] - 48);
}

/**
 * Recorre el archivo como bytes, sin convertirlo entero a texto (el Worker tiene muy poco tiempo
 * de procesador): solo lee las columnas necesarias de las líneas de los últimos meses.
 */
function leer(b: Uint8Array, h: string[], corte: number) {
  const col = (n: string) => {
    const i = h.indexOf(n);
    if (i < 0) throw new Error(`Energía: falta la columna ${n}`);
    return i;
  };
  const [iProv, iIdProd, iProd, iIdHor, iHor, iPrecio, iFecha, iEst] = ['provincia', 'idproducto', 'producto', 'idtipohorario', 'tipohorario', 'precio', 'fecha_vigencia', 'idempresa'].map(col);
  const n = Math.max(iProv, iIdProd, iProd, iIdHor, iHor, iPrecio, iFecha, iEst) + 1;
  const lim = new Int32Array(2 * n);
  // Los nombres de producto y horario se leen una sola vez por código.
  const productoDe = new Map<string, number>();
  const diurnoDe = new Map<string, boolean>();
  const d = { provs: [] as string[], prods: [] as number[], precios: [] as number[], fechas: [] as string[], ests: [] as string[], hasta: '' };
  let pos = b.indexOf(NL) + 1;
  while (pos > 0 && pos < b.length) {
    let fin = b.indexOf(NL, pos);
    if (fin < 0) fin = b.length;
    if (!corte || anioMes(b, pos) >= corte) {
      let k = 0;
      let ini = pos;
      let q = false;
      for (let i = pos; i < fin && k < n; i++) {
        const c = b[i];
        if (c === COMILLA) q = !q;
        else if (c === COMA && !q) {
          lim[2 * k] = ini;
          lim[2 * k + 1] = i;
          k++;
          ini = i + 1;
        }
      }
      if (k < n) {
        lim[2 * k] = ini;
        lim[2 * k + 1] = fin;
        k++;
      }
      if (k >= n) {
        const f = (i: number) => texto(b, lim[2 * i], lim[2 * i + 1]);
        const idHor = f(iIdHor);
        let diurno = diurnoDe.get(idHor);
        if (diurno == null) diurnoDe.set(idHor, (diurno = f(iHor).trim() === 'Diurno'));
        if (diurno) {
          const idProd = f(iIdProd);
          let prod = productoDe.get(idProd);
          if (prod == null) productoDe.set(idProd, (prod = PRODUCTOS.findIndex((p) => p.clave === f(iProd).trim())));
          const precio = Number(f(iPrecio));
          const fecha = f(iFecha).slice(0, 10);
          if (prod >= 0 && precio > 0 && fecha.length === 10) {
            d.provs.push(f(iProv));
            d.prods.push(prod);
            d.precios.push(precio);
            d.fechas.push(fecha);
            d.ests.push(f(iEst));
            if (fecha > d.hasta) d.hasta = fecha;
          }
        }
      }
    }
    pos = fin + 1;
  }
  return d;
}

/** Resume el archivo de precios vigentes (bytes o texto). */
export function resumirSurtidor(datos: Uint8Array | string, hoy = new Date()): Surtidor {
  const b = typeof datos === 'string' ? new TextEncoder().encode(datos) : datos;
  const fin0 = b.indexOf(NL);
  const h = campos(decoder.decode(b.subarray(0, fin0 < 0 ? b.length : fin0)).replace(/^\uFEFF/, '').replace(/\r$/, ''));
  const hace = new Date(hoy.getTime() - 120 * 864e5);
  const corte = h[0] === 'indice_tiempo' ? hace.getUTCFullYear() * 100 + hace.getUTCMonth() + 1 : 0;
  let d = leer(b, h, corte);
  // Si el archivo dejó de actualizarse y no hay meses recientes, se lee entero.
  if (!d.hasta && corte) d = leer(b, h, 0);
  const { provs, prods, precios, fechas, ests, hasta } = d;
  if (!hasta) throw new Error('Energía: archivo sin precios');
  const desde = sumarDias(hasta, -DIAS);

  const recientes: number[] = [];
  for (let k = 0; k < fechas.length; k++) if (fechas[k] >= desde) recientes.push(k);
  // Se descartan cargas con errores evidentes: menos de la mitad o más del doble de la mediana del país.
  const ref = PRODUCTOS.map((_, p) => {
    const a = recientes.filter((k) => prods[k] === p).map((k) => precios[k]);
    return a.length ? mediana(a) : 0;
  });
  const validos = recientes.filter((k) => ref[prods[k]] && precios[k] >= ref[prods[k]] / 2 && precios[k] <= ref[prods[k]] * 2);

  const fila = (lugar: string, ks: number[]): FilaSurtidor => ({
    lugar,
    precios: PRODUCTOS.map((_, p) => {
      const a = ks.filter((k) => prods[k] === p).map((k) => precios[k]);
      return a.length >= MIN_ESTACIONES ? Math.round(mediana(a) * 10) / 10 : null;
    }),
    estaciones: new Set(ks.map((k) => ests[k])).size,
  });
  const filas = [fila('Todo el país', validos)];
  for (const p of PROVINCIAS) {
    const f = fila(p.nombre, validos.filter((k) => provs[k] === p.clave));
    if (f.precios.some((x) => x != null)) filas.push(f);
  }
  if (filas[0].precios.every((x) => x == null)) throw new Error('Energía: pocos precios recientes');
  return { desde, hasta, filas };
}

/** Si una respuesta tiene la forma de un resumen válido. */
export function esSurtidor(x: unknown): x is Surtidor {
  const s = x as Surtidor;
  return !!s && typeof s.hasta === 'string' && Array.isArray(s.filas) && s.filas.length > 0 && s.filas.every((f) => Array.isArray(f.precios) && f.precios.length === PRODUCTOS.length);
}

// ───────────── HTML de la tabla (página y navegador) ─────────────

const miles = (n: number, dec: number) => n.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const dmy = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;

export function filasSurtidorHtml(s: Surtidor): string {
  return s.filas
    .map(
      (f) =>
        `<tr><th scope="row" style="text-align:left">${f.lugar}</th>${f.precios
          .map((v) => `<td class="num">${v == null ? '—' : `$${miles(v, v % 1 ? 1 : 0)}`}</td>`)
          .join('')}<td class="num opt">${miles(f.estaciones, 0)}</td></tr>`,
    )
    .join('');
}

export function pieSurtidorHtml(s: Surtidor): string {
  return `Mediana de los precios que las estaciones informaron a la Secretaría de Energía entre el ${dmy(s.desde)} y el ${dmy(s.hasta)}, en horario diurno. "—": menos de cinco estaciones informaron.`;
}
