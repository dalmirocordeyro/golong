// Datos del mundo que no salen de Yahoo:
// - Tasas de referencia de los bancos centrales: BIS (Banco de Pagos Internacionales), serie WS_CBPOL.
// - Curva de rendimientos del Tesoro de EE.UU.: FRED (Reserva Federal de St. Louis), series DGS*.
// - Cotización de otras monedas contra el peso: BCRA, API de estadísticas cambiarias.
// Se guardan en .cache y se reusan si una fuente no responde.
import { mkdir } from 'node:fs/promises';
import { fetchJSON, fetchText } from './upstream';
import { conCacheDiaria } from './indicadores';
import { addDays, lastBefore } from './series';
import type { Point } from './types';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/ind' : '.cache/yahoo/ind';
const hoy = () => new Date().toISOString().slice(0, 10);

function csv(texto: string): string[][] {
  return texto
    .trim()
    .split(/\r?\n/)
    .map((l) => {
      const out: string[] = [];
      let cur = '';
      let q = false;
      for (const ch of l) {
        if (ch === '"') q = !q;
        else if (ch === ',' && !q) {
          out.push(cur);
          cur = '';
        } else cur += ch;
      }
      out.push(cur);
      return out;
    });
}

// ───────────── Bancos centrales ─────────────

export const BANCOS: { pais: string; codigo: string; banco: string }[] = [
  { pais: 'Estados Unidos', codigo: 'US', banco: 'Reserva Federal' },
  { pais: 'Zona euro', codigo: 'XM', banco: 'Banco Central Europeo' },
  { pais: 'Reino Unido', codigo: 'GB', banco: 'Banco de Inglaterra' },
  { pais: 'Japón', codigo: 'JP', banco: 'Banco de Japón' },
  { pais: 'China', codigo: 'CN', banco: 'Banco Popular de China' },
  { pais: 'Canadá', codigo: 'CA', banco: 'Banco de Canadá' },
  { pais: 'Suiza', codigo: 'CH', banco: 'Banco Nacional Suizo' },
  { pais: 'Australia', codigo: 'AU', banco: 'Banco de la Reserva de Australia' },
  { pais: 'India', codigo: 'IN', banco: 'Banco de la Reserva de la India' },
  { pais: 'Brasil', codigo: 'BR', banco: 'Banco Central do Brasil (Selic)' },
  { pais: 'México', codigo: 'MX', banco: 'Banco de México' },
  { pais: 'Chile', codigo: 'CL', banco: 'Banco Central de Chile' },
  { pais: 'Colombia', codigo: 'CO', banco: 'Banco de la República' },
  { pais: 'Perú', codigo: 'PE', banco: 'Banco Central de Reserva del Perú' },
  { pais: 'Turquía', codigo: 'TR', banco: 'Banco Central de Turquía' },
  { pais: 'Sudáfrica', codigo: 'ZA', banco: 'Banco de la Reserva de Sudáfrica' },
];

export interface TasaBanco {
  pais: string;
  banco: string;
  tasa: number;
  fecha: string;
  /** Último cambio de la tasa: fecha y valor anterior */
  cambio: { fecha: string; antes: number } | null;
  /** Tasa de hace un año */
  haceUnAnio: number | null;
}

async function descargarBancos(): Promise<TasaBanco[]> {
  const desde = addDays(hoy(), -800);
  const codigos = BANCOS.map((b) => b.codigo).join('+');
  const t = await fetchText(`https://stats.bis.org/api/v1/data/WS_CBPOL/D.${codigos}/all?startPeriod=${desde}&format=csv`, { timeoutMs: 30000, retries: 1 });
  const filas = csv(t);
  const h = filas[0];
  const [iA, iT, iV] = ['REF_AREA', 'TIME_PERIOD', 'OBS_VALUE'].map((c) => h.indexOf(c));
  if (iA < 0 || iT < 0 || iV < 0) throw new Error('BIS: columnas inesperadas');
  const series = new Map<string, Point[]>();
  for (const f of filas.slice(1)) {
    const v = Number(f[iV]);
    if (f[iV] === '' || !Number.isFinite(v)) continue;
    if (!series.has(f[iA])) series.set(f[iA], []);
    series.get(f[iA])!.push([f[iT], v]);
  }
  const out: TasaBanco[] = [];
  for (const b of BANCOS) {
    const p = (series.get(b.codigo) ?? []).sort((x, y) => x[0].localeCompare(y[0]));
    if (!p.length) continue;
    const [fecha, tasa] = p[p.length - 1];
    let cambio: TasaBanco['cambio'] = null;
    for (let i = p.length - 1; i > 0; i--) {
      if (p[i - 1][1] !== p[i][1]) {
        cambio = { fecha: p[i][0], antes: p[i - 1][1] };
        break;
      }
    }
    out.push({ pais: b.pais, banco: b.banco, tasa, fecha, cambio, haceUnAnio: lastBefore(p, addDays(fecha, -365))?.[1] ?? null });
  }
  if (out.length < 5) throw new Error('BIS: muy pocos bancos');
  return out;
}

// ───────────── Curva del Tesoro de EE.UU. ─────────────

export const PLAZOS_TESORO: { serie: string; nombre: string; anios: number }[] = [
  { serie: 'DGS1MO', nombre: '1 mes', anios: 1 / 12 },
  { serie: 'DGS3MO', nombre: '3 meses', anios: 0.25 },
  { serie: 'DGS6MO', nombre: '6 meses', anios: 0.5 },
  { serie: 'DGS1', nombre: '1 año', anios: 1 },
  { serie: 'DGS2', nombre: '2 años', anios: 2 },
  { serie: 'DGS5', nombre: '5 años', anios: 5 },
  { serie: 'DGS10', nombre: '10 años', anios: 10 },
  { serie: 'DGS30', nombre: '30 años', anios: 30 },
];

export interface PuntoTesoro {
  nombre: string;
  anios: number;
  tasa: number;
  fecha: string;
  /** Misma tasa hace un año */
  antes: number | null;
}

async function descargarTesoro(): Promise<PuntoTesoro[]> {
  const desde = addDays(hoy(), -400);
  const out: PuntoTesoro[] = [];
  for (const p of PLAZOS_TESORO) {
    const t = await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${p.serie}&cosd=${desde}`, { timeoutMs: 20000, retries: 1 });
    const pts: Point[] = csv(t)
      .slice(1)
      .map((f) => [f[0], Number(f[1])] as Point)
      .filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v) && v > 0);
    if (!pts.length) continue;
    const [fecha, tasa] = pts[pts.length - 1];
    out.push({ nombre: p.nombre, anios: p.anios, tasa, fecha, antes: lastBefore(pts, addDays(fecha, -365))?.[1] ?? null });
  }
  if (out.length < 5) throw new Error('FRED: faltan plazos');
  return out;
}

// ───────────── Otras monedas contra el peso (BCRA) ─────────────

export const MONEDAS_BCRA: { codigo: string; nombre: string }[] = [
  { codigo: 'EUR', nombre: 'Euro' },
  { codigo: 'BRL', nombre: 'Real' },
  { codigo: 'GBP', nombre: 'Libra esterlina' },
  { codigo: 'CHF', nombre: 'Franco suizo' },
  { codigo: 'JPY', nombre: 'Yen' },
  { codigo: 'CNY', nombre: 'Yuan' },
  { codigo: 'UYU', nombre: 'Peso uruguayo' },
  { codigo: 'CLP', nombre: 'Peso chileno' },
  { codigo: 'PYG', nombre: 'Guaraní' },
  { codigo: 'BOB', nombre: 'Boliviano' },
  { codigo: 'MXP', nombre: 'Peso mexicano' },
  { codigo: 'COP', nombre: 'Peso colombiano' },
  { codigo: 'PEN', nombre: 'Sol peruano' },
  { codigo: 'CAD', nombre: 'Dólar canadiense' },
  { codigo: 'AUD', nombre: 'Dólar australiano' },
];

export interface MonedaBcra {
  id: string;
  codigo: string;
  nombre: string;
  /** Pesos por unidad */
  ultimo: number;
  /** Dólares por unidad */
  usd: number | null;
  fecha: string;
  var1d: number | null;
  var1m: number | null;
  var1a: number | null;
  points: Point[];
}

interface RespBcra {
  results: { fecha: string; detalle: { codigoMoneda: string; tipoPase: number; tipoCotizacion: number }[] }[];
}

const variacion = (p: Point[], desde: string) => {
  const last = p[p.length - 1];
  const base = lastBefore(p, desde);
  return last && base?.[1] ? (last[1] / base[1] - 1) * 100 : null;
};

async function descargarMonedas(): Promise<MonedaBcra[]> {
  const hasta = hoy();
  const desde = addDays(hasta, -400);
  const out: MonedaBcra[] = [];
  for (const m of MONEDAS_BCRA) {
    const j = await fetchJSON<RespBcra>(`https://api.bcra.gob.ar/estadisticascambiarias/v1.0/Cotizaciones/${m.codigo}?fechadesde=${desde}&fechahasta=${hasta}`, { timeoutMs: 20000, retries: 1 });
    const filas = (j.results ?? [])
      .map((r) => ({ fecha: r.fecha, d: r.detalle?.find((x) => x.codigoMoneda === m.codigo) }))
      .filter((r) => r.d && r.d.tipoCotizacion > 0)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    if (filas.length < 2) continue;
    const points: Point[] = filas.map((r) => [r.fecha, r.d!.tipoCotizacion]);
    const ultimaFila = filas[filas.length - 1];
    const [fecha, ultimo] = points[points.length - 1];
    out.push({
      id: `mon-${m.codigo.toLowerCase()}`,
      codigo: m.codigo,
      nombre: m.nombre,
      ultimo,
      usd: ultimaFila.d!.tipoPase > 0 ? ultimaFila.d!.tipoPase : null,
      fecha,
      var1d: variacion(points, fecha),
      var1m: variacion(points, addDays(fecha, -30)),
      var1a: variacion(points, addDays(fecha, -365)),
      points,
    });
  }
  if (out.length < 5) throw new Error('BCRA: muy pocas monedas');
  return out;
}

let memo: Promise<{ bancos: TasaBanco[]; tesoro: PuntoTesoro[]; monedas: MonedaBcra[] }> | null = null;

export function getMundo() {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const [bancos, tesoro, monedas] = await Promise.all([
      conCacheDiaria('bis-tasas', 12, descargarBancos),
      conCacheDiaria('fred-tesoro', 6, descargarTesoro),
      conCacheDiaria('bcra-monedas', 6, descargarMonedas),
    ]);
    return { bancos: bancos ?? [], tesoro: tesoro ?? [], monedas: monedas ?? [] };
  })();
  return memo;
}
