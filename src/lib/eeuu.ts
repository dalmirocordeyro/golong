// Datos oficiales de EE.UU. que no piden clave:
// - BLS (Oficina de Estadísticas Laborales): inflación y precios al productor, por su API pública.
// - Departamento del Tesoro: curva de rendimientos diaria, en CSV.
// Antes se bajaban de FRED, que desde diciembre de 2026 pide una clave para descargar datos.
import { fetchJSON, fetchText } from './upstream';
import type { Point } from './types';

/** Inflación de EE.UU. (IPC de consumidores urbanos, desestacionalizado). Es la serie CPIAUCSL de FRED. */
export const BLS_IPC = 'CUSR0000SA0';
/** Precios al productor de semiconductores y componentes electrónicos. Es la serie PCU33443344 de FRED. */
export const BLS_CHIPS = 'PCU3344--3344--';

const BLS_DESDE = 2010;

interface RespuestaBls {
  status: string;
  message?: string[];
  Results?: { series: { seriesID: string; data: { year: string; period: string; value: string }[] }[] };
}

/** Series mensuales del BLS desde 2010, con fecha AAAA-MM-01. Sin clave, la API da hasta 10 años por pedido. */
async function descargarBls(series: string[]): Promise<Map<string, Point[]>> {
  const out = new Map<string, Point[]>(series.map((s) => [s, []]));
  const hasta = new Date().getUTCFullYear();
  for (let desde = BLS_DESDE; desde <= hasta; desde += 10) {
    const r = await fetchJSON<RespuestaBls>('https://api.bls.gov/publicAPI/v1/timeseries/data/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ seriesid: series, startyear: String(desde), endyear: String(Math.min(desde + 9, hasta)) }),
      timeoutMs: 30000,
      retries: 1,
    });
    if (r.status !== 'REQUEST_SUCCEEDED' || !r.Results) throw new Error(`BLS: ${r.status} ${(r.message ?? []).join(' ')}`);
    for (const s of r.Results.series) {
      const pts = out.get(s.seriesID);
      for (const d of s.data) {
        const n = Number(d.value);
        if (pts && /^M(0[1-9]|1[0-2])$/.test(d.period) && d.value.trim() && Number.isFinite(n)) pts.push([`${d.year}-${d.period.slice(1)}-01`, n]);
      }
    }
  }
  for (const p of out.values()) p.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return out;
}

// Las dos series van en el mismo pedido: la API sin clave tiene un tope de pedidos por día.
let memoBls: Promise<Map<string, Point[]>> | null = null;

export async function bls(serie: typeof BLS_IPC | typeof BLS_CHIPS): Promise<Point[]> {
  memoBls ??= descargarBls([BLS_IPC, BLS_CHIPS]);
  const p = (await memoBls).get(serie) ?? [];
  if (p.length < 24) throw new Error(`BLS ${serie}: pocos datos`);
  return p;
}

/** Curva de rendimientos del Tesoro: una fila por día hábil, con la tasa de cada plazo en %. */
export interface DiaTesoro {
  fecha: string;
  /** Por nombre de columna del Tesoro: '1 Mo', '3 Mo', '1 Yr', '10 Yr'… */
  tasas: Record<string, number>;
}

export async function curvaTesoro(anios: number[]): Promise<DiaTesoro[]> {
  const dias: DiaTesoro[] = [];
  for (const a of anios) {
    const csv = await fetchText(
      `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${a}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${a}&page&_format=csv`,
      { timeoutMs: 30000, retries: 1 },
    );
    const [cab, ...filas] = csv.trim().split(/\r?\n/);
    const limpiar = (s: string) => s.replace(/"/g, '').trim();
    const nombres = cab.split(',').map(limpiar);
    for (const fila of filas) {
      const c = fila.split(',').map(limpiar);
      const f = c[0].match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (!f) continue;
      const tasas: Record<string, number> = {};
      nombres.forEach((n, i) => {
        if (i > 0 && c[i] && Number.isFinite(Number(c[i]))) tasas[n] = Number(c[i]);
      });
      dias.push({ fecha: `${f[3]}-${f[1]}-${f[2]}`, tasas });
    }
  }
  return dias.sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
}
