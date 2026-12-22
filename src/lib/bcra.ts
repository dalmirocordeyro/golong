// Riesgo país y compras de divisas del BCRA: las dos series alineadas (por día y por mes) y lecturas
// que se recalculan solas en cada actualización del sitio.
import type { ComprasBcra, Point } from './types';
import { dmy, monthYear, num } from './format';

/** Millones de dólares: "US$ 1.300 M", "−US$ 45 M". */
export function musd(v: number): string {
  return `${v < 0 ? '−' : ''}US$ ${num(Math.abs(v), 0)} M`;
}

/** "+35 pts", "−22 pts" */
function pts(v: number): string {
  const r = Math.round(v);
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${num(Math.abs(r), 0)} pts`;
}

/** Último día hábil (lunes a viernes) del mes de la fecha dada. */
function ultimoHabil(fecha: string): string {
  const [y, m] = fecha.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0, 12));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Clave del mes `atras` meses antes del de la fecha (AAAA-MM-01). */
function mesAtras(fecha: string, atras: number): string {
  const [y, m] = fecha.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - atras, 1));
  return d.toISOString().slice(0, 10);
}

/** Último valor con fecha menor o igual a `hasta`. */
function valorAl(serie: Point[], hasta: string): number | null {
  for (let i = serie.length - 1; i >= 0; i--) if (serie[i][0] <= hasta) return serie[i][1];
  return null;
}

/** Riesgo país y compras netas acumuladas del BCRA, desde el primer día del mes de inicio. */
export function cruceDiario(riesgo: Point[], bcra: ComprasBcra, meses = 24): { desde: string; riesgo: Point[]; acum: Point[] } {
  const desde = mesAtras(bcra.fecha, meses - 1);
  let total = 0;
  const acum: Point[] = bcra.diario.filter(([f]) => f >= desde).map(([f, v]) => [f, Math.round((total += v) * 10) / 10] as Point);
  return { desde: acum[0]?.[0] ?? desde, riesgo: riesgo.filter(([f]) => f >= (acum[0]?.[0] ?? desde)), acum };
}

export interface MesCruce {
  /** Clave del mes: AAAA-MM-01 */
  mes: string;
  /** Compras netas del BCRA en el mes (millones de US$); negativo = ventas */
  compras: number;
  /** Cambio del riesgo país en el mes: último dato del mes contra el último del mes anterior (puntos) */
  cambio: number;
  /** El mes todavía no terminó */
  parcial: boolean;
}

/** Los últimos `meses` meses que terminan en el mes del último dato del BCRA. */
export function cruceMensual(riesgo: Point[], bcra: ComprasBcra, meses = 24): MesCruce[] {
  const compras = new Map(bcra.mensual);
  const out: MesCruce[] = [];
  for (let i = meses - 1; i >= 0; i--) {
    const mes = mesAtras(bcra.fecha, i);
    const c = compras.get(mes);
    const fin = valorAl(riesgo, `${mes.slice(0, 7)}-31`);
    const antes = valorAl(riesgo, `${mesAtras(mes, 1).slice(0, 7)}-31`);
    if (c == null || fin == null || antes == null) continue;
    out.push({ mes, compras: c, cambio: fin - antes, parcial: i === 0 && bcra.fecha < ultimoHabil(bcra.fecha) });
  }
  return out;
}

/** Correlación de Pearson entre dos series del mismo largo (null si no alcanza). */
export function correlacion(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 6) return null;
  const mx = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const my = ys.slice(0, n).reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Cómo se lee una correlación, en palabras. */
export function fuerza(r: number): string {
  const a = Math.abs(r);
  return a < 0.2 ? 'Casi nula' : a < 0.4 ? 'Débil' : a < 0.6 ? 'Moderada' : 'Fuerte';
}

export interface Lectura {
  titulo: string;
  valor: string;
  detalle: string;
}

/** Lecturas en lenguaje simple. Describen lo que pasó; no hacen pronósticos ni recomendaciones. */
export function lecturas(meses: MesCruce[], bcra: ComprasBcra, riesgo: Point[]): Lectura[] {
  const out: Lectura[] = [];
  const anio = bcra.fecha.slice(0, 4);

  // 1) Lo que compró el BCRA en el año
  const delAnio = bcra.diario.filter((p) => p[0].startsWith(anio));
  if (delAnio.length) {
    const total = delAnio.reduce((s, p) => s + p[1], 0);
    const conCompras = delAnio.filter((p) => p[1] > 0).length;
    const conVentas = delAnio.filter((p) => p[1] < 0).length;
    out.push({
      titulo: total >= 0 ? `El BCRA compró en ${anio}` : `El BCRA vendió en ${anio}`,
      valor: musd(Math.abs(total)),
      detalle: `${conCompras} ruedas con compras${conVentas ? ` y ${conVentas} con ventas` : ''}, al ${dmy(bcra.fecha)}.`,
    });
  }

  // 2) Lo que hizo el riesgo país en el mismo año
  const rpAnio = riesgo.filter((p) => p[0].startsWith(anio));
  const rpAntes = valorAl(riesgo, `${Number(anio) - 1}-12-31`);
  if (rpAnio.length && rpAntes != null) {
    const hoy = rpAnio[rpAnio.length - 1];
    out.push({
      titulo: `El riesgo país en ${anio}`,
      valor: pts(hoy[1] - rpAntes),
      detalle: `Empezó el año en ${num(rpAntes, 0)} puntos y está en ${num(hoy[1], 0)} (${dmy(hoy[0])}).`,
    });
  }

  // 3) Meses con compras y ventas: cuántas veces bajó el riesgo país
  const con = meses.filter((m) => m.compras > 0);
  const sin = meses.filter((m) => m.compras < 0);
  const bajo = (xs: MesCruce[]) => xs.filter((m) => m.cambio < 0).length;
  if (con.length >= 3) {
    out.push({
      titulo: 'Meses en que el BCRA compró',
      valor: `Bajó en ${bajo(con)} de ${con.length}`,
      detalle: `El riesgo país bajó en ${bajo(con)} y subió en ${con.length - bajo(con)}.${sin.length ? ` En los ${sin.length} meses con ventas, bajó en ${bajo(sin)} y subió en ${sin.length - bajo(sin)}.` : ''}`,
    });
  }

  // 4) Relación mes a mes: correlación entre lo comprado y el cambio del riesgo país
  const r = correlacion(meses.map((m) => m.compras), meses.map((m) => m.cambio));
  if (r != null) {
    // Con un mes de demora: las compras de un mes contra el cambio del riesgo país del mes siguiente.
    const r1 = correlacion(meses.slice(0, -1).map((m) => m.compras), meses.slice(1).map((m) => m.cambio));
    const lectura = Math.abs(r) < 0.2
      ? 'El tamaño de las compras casi no se relaciona con lo que hizo el riesgo país en el mes.'
      : r < 0
        ? 'Los meses de más compras tendieron a coincidir con bajas del riesgo país.'
        : 'Los meses de más compras tendieron a coincidir con subas del riesgo país.';
    out.push({
      titulo: 'Relación mes a mes',
      valor: `${fuerza(r)} (r = ${num(r, 2)})`,
      detalle: `${lectura}${r1 != null ? ` Contra el mes siguiente: r = ${num(r1, 2)}.` : ''}`,
    });
  }
  return out;
}

/** "dic 2026" con mayúscula inicial: "Dic 2026". */
export function mesCorto(mes: string): string {
  return monthYear(mes).replace(/^./, (c) => c.toUpperCase());
}
