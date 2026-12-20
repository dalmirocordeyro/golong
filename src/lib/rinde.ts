// ¿Qué le ganó a la inflación? Rendimiento en pesos de inversiones simples en distintos plazos.
// - Dólar blue, oficial y MEP: precio de venta (ArgentinaDatos / DolarApi).
// - Plazo fijo a 30 días: renovado cada 30 días a la tasa promedio publicada por el BCRA ese día.
// - UVA: unidad que sigue a la inflación (BCRA); un plazo fijo UVA paga esto más una tasa chica.
// - TAMAR: tasa de los depósitos grandes (BCRA), renovada cada 30 días; los bonos TAMAR pagan esto más un margen.
// - CER: coeficiente que sigue a la inflación (BCRA); los bonos CER pagan esto más una tasa.
// - S&P 500 y oro en pesos: su precio en dólares por el dólar CCL (lo que siguen los CEDEARs).
// - Inflación: IPC de los últimos meses publicados.
import { getSiteData } from './data';
import { getBcraDatos } from './bcra-datos';
import { getIndicadores } from './indicadores';
import { addDays, lastBefore } from './series';
import type { Point } from './types';

export const PLAZOS = [
  { id: '1m', meses: 1, nombre: '1 mes' },
  { id: '3m', meses: 3, nombre: '3 meses' },
  { id: '6m', meses: 6, nombre: '6 meses' },
  { id: '1a', meses: 12, nombre: '1 año' },
  { id: '2a', meses: 24, nombre: '2 años' },
  { id: '3a', meses: 36, nombre: '3 años' },
];

export interface Instrumento {
  id: string;
  nombre: string;
  detalle: string;
  /** Rendimiento en % por plazo (null si no hay datos tan viejos) */
  rend: (number | null)[];
  /** Valor de $100 invertidos hace un año, día por día */
  curva: Point[];
}

export interface Rinde {
  hasta: string;
  instrumentos: Instrumento[];
  inflacion: { rend: (number | null)[]; hastaMes: string };
}

const restarMeses = (f: string, n: number) => {
  const d = new Date(`${f}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 10);
};

/** Multiplica dos series diarias tomando, para cada fecha de la primera, el último valor de la segunda */
function producto(a: Point[], b: Point[]): Point[] {
  const out: Point[] = [];
  let j = 0;
  let ub: number | null = null;
  for (const [f, v] of a) {
    while (j < b.length && b[j][0] <= f) ub = b[j++][1];
    if (ub != null) out.push([f, v * ub]);
  }
  return out;
}

function rendSerie(p: Point[], hasta: string, desde: string): number | null {
  if (!p.length || p[0][0] > addDays(desde, 7)) return null;
  const ini = lastBefore(p, addDays(desde, 1));
  const fin = lastBefore(p, addDays(hasta, 1));
  if (!ini || !fin || ini[1] <= 0) return null;
  return (fin[1] / ini[1] - 1) * 100;
}

/** Plazo fijo renovado cada 30 días desde `desde`: índice que arranca en 1 */
function plazoFijo(tna: Point[], desde: string, hasta: string): Point[] | null {
  if (!tna.length || tna[0][0] > addDays(desde, 7)) return null;
  const out: Point[] = [];
  let capital = 1;
  let inicio = desde;
  let tasa = lastBefore(tna, addDays(desde, 1))?.[1];
  if (tasa == null) return null;
  for (let f = desde; f <= hasta; f = addDays(f, 1)) {
    const dias = (Date.parse(f) - Date.parse(inicio)) / 864e5;
    if (dias >= 30) {
      capital *= 1 + (tasa / 100) * (30 / 365);
      inicio = f;
      tasa = lastBefore(tna, addDays(f, 1))?.[1] ?? tasa;
    }
    const corrido = (Date.parse(f) - Date.parse(inicio)) / 864e5;
    out.push([f, capital * (1 + (tasa / 100) * (corrido / 365))]);
  }
  return out;
}

function curvaBase100(p: Point[], desde: string, hasta: string): Point[] {
  const ini = lastBefore(p, addDays(desde, 1));
  if (!ini) return [];
  // La UVA se publica por adelantado: se corta en el día de hoy
  return p.filter((x) => x[0] >= desde && x[0] <= hasta).map(([f, v]) => [f, Math.round((v / ini[1]) * 10000) / 100] as Point);
}

let memo: Promise<Rinde> | null = null;

export function getRinde(): Promise<Rinde> {
  memo ??= (async () => {
    const [data, bcra, { items }] = await Promise.all([getSiteData(), getBcraDatos(), getIndicadores()]);
    const d = data.dollars;
    const hasta = d.blue.history.at(-1)?.[0] ?? new Date().toISOString().slice(0, 10);
    const desdes = PLAZOS.map((p) => restarMeses(hasta, p.meses));
    const hace1a = restarMeses(hasta, 12);
    const tna = bcra.find((v) => v.id === 12)?.points ?? [];
    const uva = bcra.find((v) => v.id === 31)?.points ?? [];
    const cer = bcra.find((v) => v.id === 30)?.points ?? [];
    const tamar = bcra.find((v) => v.id === 44)?.points ?? [];
    const ccl = d.ccl.history;
    const spx = items.find((i) => i.id === 'spx')?.points ?? [];
    const oro = items.find((i) => i.id === 'oro')?.points ?? [];

    const simples: { id: string; nombre: string; detalle: string; serie: Point[] }[] = [
      { id: 'blue', nombre: 'Dólar blue', detalle: 'Precio de venta', serie: d.blue.history },
      { id: 'mep', nombre: 'Dólar MEP', detalle: 'Precio de venta', serie: d.mep.history },
      { id: 'oficial', nombre: 'Dólar oficial', detalle: 'Precio de venta en bancos', serie: d.oficial.history },
      { id: 'uva', nombre: 'UVA', detalle: 'Sigue a la inflación; base del plazo fijo UVA', serie: uva },
      { id: 'cer', nombre: 'CER', detalle: 'Sigue a la inflación; base de los bonos CER', serie: cer },
      { id: 'spx', nombre: 'S&P 500 en pesos', detalle: 'Índice de EE.UU. por el dólar CCL', serie: producto(spx, ccl) },
      { id: 'oro', nombre: 'Oro en pesos', detalle: 'Onza en dólares por el dólar CCL', serie: producto(oro, ccl) },
    ];
    const instrumentos: Instrumento[] = [];
    // Plazo fijo y TAMAR: se arma un índice distinto para cada plazo, porque depende del día en que se constituye
    const aTasa: { id: string; nombre: string; detalle: string; tna: Point[] }[] = [
      { id: 'pf', nombre: 'Plazo fijo a 30 días', detalle: 'Renovado cada mes a la tasa promedio del BCRA', tna },
      { id: 'tamar', nombre: 'Tasa TAMAR', detalle: 'Depósitos grandes renovados cada mes; base de los bonos TAMAR', tna: tamar },
    ];
    for (const t of aTasa) {
      if (!t.tna.length) continue;
      instrumentos.push({
        id: t.id, nombre: t.nombre, detalle: t.detalle,
        rend: desdes.map((desde) => {
          const p = plazoFijo(t.tna, desde, hasta);
          return p?.length ? (p[p.length - 1][1] - 1) * 100 : null;
        }),
        curva: (plazoFijo(t.tna, hace1a, hasta) ?? []).map(([f, v]) => [f, Math.round(v * 10000) / 100] as Point),
      });
    }
    for (const s of simples) {
      if (s.serie.length < 30) continue;
      instrumentos.push({ id: s.id, nombre: s.nombre, detalle: s.detalle, rend: desdes.map((desde) => rendSerie(s.serie, hasta, desde)), curva: curvaBase100(s.serie, hace1a, hasta) });
    }

    // Inflación: los últimos N meses con IPC publicado
    const m = data.inflacion.mensual;
    const inflacion = {
      hastaMes: m.at(-1)?.[0].slice(0, 7) ?? '',
      rend: PLAZOS.map((p) => (m.length >= p.meses ? (m.slice(-p.meses).reduce((a, [, v]) => a * (1 + v / 100), 1) - 1) * 100 : null)),
    };
    console.log(`[rinde] hasta ${hasta} · ${instrumentos.map((i) => i.id).join(', ')}`);
    return { hasta, instrumentos, inflacion };
  })();
  return memo;
}
