// Bonos soberanos en dólares: flujos de fondos y cálculo de TIR, duration, paridad y próximo pago.
// Sin dependencias del navegador ni de Node: se usa en el build y en el cliente.
//
// Condiciones de emisión:
//  - Bonares (AL) y Globales (GD) 2029-2046: canje de 2020. Pagan el 9 de enero y el 9 de julio,
//    con cupones que suben por escalones y amortizaciones semestrales. Base 30/360.
//  - AN29 (Bonar 2029N): 6,5% anual, cupones el 30 de mayo y el 30 de noviembre, todo el capital
//    el 30/11/2029. Base 30/360.
//  - AO27, AO28 y AO29: 6% anual con cupón mensual y todo el capital al vencimiento
//    (29/10/2027, 31/10/2028 y 31/10/2029).
// Todos los montos son por cada 100 de valor nominal original.

export type Flujo = [fecha: string, interes: number, amort: number];

const DIA = 864e5;
const t = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, '0');

function dias360(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, dd2] = b.split('-').map(Number);
  const da = Math.min(d1, 30);
  const db = dd2 === 31 && da === 30 ? 30 : dd2;
  return (y2 - y1) * 360 + (m2 - m1) * 30 + (db - da);
}

/** Fechas semestrales (día fijo, meses m y m+6) desde `desde` hasta `hasta`, inclusive. */
function semestrales(dia: number, desde: string, hasta: string): string[] {
  const out: string[] = [];
  let [y, m] = [+desde.slice(0, 4), +desde.slice(5, 7)];
  for (;;) {
    const f = `${y}-${pad(m)}-${pad(dia)}`;
    if (f > hasta) break;
    if (f >= desde) out.push(f);
    m += 6;
    if (m > 12) [m, y] = [m - 12, y + 1];
  }
  return out;
}

/** Fechas mensuales: el día indicado (o el último del mes si no existe) desde `desde` hasta `hasta`. */
function mensuales(dia: number, desde: string, hasta: string): string[] {
  const out: string[] = [];
  let [y, m] = [+desde.slice(0, 4), +desde.slice(5, 7)];
  for (;;) {
    const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const f = `${y}-${pad(m)}-${pad(Math.min(dia, ultimo))}`;
    if (f > hasta) break;
    if (f >= desde) out.push(f);
    m += 1;
    if (m > 12) [m, y] = [1, y + 1];
  }
  return out;
}

interface Esquema {
  emision: string;
  fechas: string[];
  /** Tasa anual (%) del período que empieza en cada fecha */
  tasas: [desde: string, tasa: number][];
  amort: Record<string, number>;
  /** Cupón mensual: tasa/12 por período */
  mensual?: boolean;
}

function canje2020(tasas: [string, number][], amortDesde: string, vto: string, cuotas: number | Record<string, number>): Esquema {
  const fechas = semestrales(9, '2021-01-09', vto);
  const amort: Record<string, number> = {};
  if (typeof cuotas === 'number') {
    const f = semestrales(9, amortDesde, vto);
    for (const d of f) amort[d] = 100 / cuotas;
  } else Object.assign(amort, cuotas);
  return { emision: '2020-09-04', fechas, tasas, amort };
}

const AL30_AMORT: Record<string, number> = { '2024-07-09': 4, ...Object.fromEntries(semestrales(9, '2025-01-09', '2030-07-09').map((d) => [d, 8])) };

const T29: [string, number][] = [['2020-09-04', 1]];
const T30: [string, number][] = [['2020-09-04', 0.125], ['2021-07-09', 0.5], ['2023-07-09', 0.75], ['2027-07-09', 1.75]];
const T35: [string, number][] = [['2020-09-04', 0.125], ['2021-07-09', 1.125], ['2022-07-09', 1.5], ['2023-07-09', 3.625], ['2024-07-09', 4.125], ['2027-07-09', 4.75], ['2028-07-09', 5]];
const T38: [string, number][] = [['2020-09-04', 0.125], ['2021-07-09', 2], ['2022-07-09', 3.875], ['2023-07-09', 4.25], ['2024-07-09', 5]];
const T41: [string, number][] = [['2020-09-04', 0.125], ['2021-07-09', 2.5], ['2022-07-09', 3.5], ['2029-07-09', 4.875]];
const T46: [string, number][] = [['2020-09-04', 0.125], ['2021-07-09', 1.125], ['2022-07-09', 1.5], ['2023-07-09', 3.625], ['2024-07-09', 4.125], ['2027-07-09', 4.375], ['2028-07-09', 5]];

function bullet(emision: string, fechas: string[], tasa: number, mensual = false): Esquema {
  return { emision, fechas, tasas: [[emision, tasa]], amort: { [fechas[fechas.length - 1]]: 100 }, mensual };
}

const ESQUEMAS: Record<string, Esquema> = {
  AL29: canje2020(T29, '2025-01-09', '2029-07-09', 10),
  AL30: canje2020(T30, '', '2030-07-09', AL30_AMORT),
  AL35: canje2020(T35, '2031-01-09', '2035-07-09', 10),
  AE38: canje2020(T38, '2027-07-09', '2038-01-09', 22),
  AL41: canje2020(T41, '2028-01-09', '2041-07-09', 28),
  GD46: canje2020(T46, '2025-01-09', '2046-07-09', 44),
  AN29: bullet('2025-12-12', semestrales(30, '2026-05-30', '2029-11-30'), 6.5),
  AO27: bullet('2026-02-27', mensuales(29, '2026-03-29', '2027-10-29'), 6, true),
  AO28: bullet('2026-03-31', mensuales(31, '2026-04-30', '2028-10-31'), 6, true),
  AO29: bullet('2026-07-17', mensuales(31, '2026-08-31', '2029-10-31'), 6, true),
};
// Los Globales tienen las mismas condiciones que los Bonares del mismo año.
Object.assign(ESQUEMAS, { GD29: ESQUEMAS.AL29, GD30: ESQUEMAS.AL30, GD35: ESQUEMAS.AL35, GD38: ESQUEMAS.AE38, GD41: ESQUEMAS.AL41 });

export const BONOS_CON_FLUJO = Object.keys(ESQUEMAS);

const memo = new Map<string, Flujo[]>();

/** Todos los pagos del bono (también los ya cobrados). */
export function flujos(ticker: string): Flujo[] {
  const e = ESQUEMAS[ticker];
  if (!e) return [];
  if (memo.has(ticker)) return memo.get(ticker)!;
  const out: Flujo[] = [];
  let residual = 100;
  let prev = e.emision;
  for (const f of e.fechas) {
    const tasa = [...e.tasas].reverse().find(([d]) => d <= prev)?.[1] ?? e.tasas[0][1];
    const interes = e.mensual ? (residual * tasa) / 1200 : (residual * tasa * dias360(prev, f)) / 36000;
    const am = e.amort[f] ?? 0;
    out.push([f, interes, am]);
    residual -= am;
    prev = f;
  }
  memo.set(ticker, out);
  return out;
}

/** Fecha de liquidación de una compra de hoy en plazo 24 horas (día hábil siguiente; no contempla feriados). */
export function liquidacion(hoy: Date = new Date()): string {
  const ar = new Date(hoy.getTime() - 3 * 36e5); // hora argentina
  let ms = Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate()) + DIA;
  while ([0, 6].includes(new Date(ms).getUTCDay())) ms += DIA;
  return iso(ms);
}

export interface Metricas {
  /** TIR anual efectiva (0,085 = 8,5%) */
  tir: number;
  /** Duration modificada, en años (con tasa semestral, como la publican los brokers) */
  md: number;
  /** Intereses corridos */
  corrido: number;
  /** Valor residual (capital que falta pagar) */
  residual: number;
  /** Valor técnico = residual + intereses corridos */
  vt: number;
  /** Precio con intereses ÷ valor técnico */
  paridad: number;
  /** Próximo pago: fecha y monto (interés + amortización) */
  prox: { fecha: string; monto: number } | null;
}

/** Métricas a partir del precio de pantalla (limpio, cada 100 VN, en dólares). */
export function metricas(ticker: string, precio: number, liq: string = liquidacion()): Metricas | null {
  const fl = flujos(ticker);
  if (!fl.length || !(precio > 0)) return null;
  const e = ESQUEMAS[ticker];
  const futuros = fl.filter(([f]) => f > liq);
  if (!futuros.length) return null;
  const pagado = fl.filter(([f]) => f <= liq).reduce((s, [, , a]) => s + a, 0);
  const residual = 100 - pagado;
  const i = fl.indexOf(futuros[0]);
  const desde = i > 0 ? fl[i - 1][0] : e.emision;
  const [hasta, cupon] = futuros[0];
  const corrido = e.mensual
    ? (cupon * (t(liq) - t(desde))) / (t(hasta) - t(desde))
    : (cupon * dias360(desde, liq)) / Math.max(1, dias360(desde, hasta));
  const sucio = precio + corrido;
  const tl = t(liq);
  const plazos = futuros.map(([f, int, am]) => [(t(f) - tl) / (365 * DIA), int + am] as const);
  const valor = (y: number) => plazos.reduce((s, [a, c]) => s + c / (1 + y) ** a, 0);
  let lo = -0.9;
  let hi = 5;
  for (let k = 0; k < 120; k++) {
    const mid = (lo + hi) / 2;
    if (valor(mid) > sucio) lo = mid;
    else hi = mid;
  }
  const tir = (lo + hi) / 2;
  const pv = plazos.map(([a, c]) => [a, c / (1 + tir) ** a] as const);
  const total = pv.reduce((s, [, v]) => s + v, 0);
  const mac = pv.reduce((s, [a, v]) => s + a * v, 0) / total;
  const vt = residual + corrido;
  return {
    tir,
    md: mac / Math.sqrt(1 + tir),
    corrido,
    residual,
    vt,
    paridad: sucio / vt,
    prox: { fecha: futuros[0][0], monto: futuros[0][1] + futuros[0][2] },
  };
}

// ───────────── Letras ─────────────

/** Día de vencimiento a partir del ticker (S16F7 → 2027-02-16). Sirve para letras S, D, X y T con día. */
const MES: Record<string, number> = { E: 1, F: 2, M: 3, A: 4, Y: 5, J: 6, L: 7, G: 8, S: 9, O: 10, N: 11, D: 12 };
export function vtoDesdeTicker(ticker: string): string | null {
  const m = /^[A-Z](\d{2})([EFMAYJLGSOND])(\d)$/.exec(ticker);
  if (!m) return null;
  const y = 2020 + Number(m[3]);
  const f = `${y}-${pad(MES[m[2]])}-${m[1]}`;
  return iso(t(f)) === f ? f : null;
}

/** Días entre la liquidación y el vencimiento. */
export function diasHasta(vto: string, liq: string = liquidacion()): number {
  return Math.round((t(vto) - t(liq)) / DIA);
}

/** Rendimiento de una letra a descuento o capitalizable: paga `final` al vencimiento por cada 100 VN. */
export function rendLetra(final: number, precio: number, vto: string, liq: string = liquidacion()) {
  const dias = diasHasta(vto, liq);
  if (!(precio > 0) || dias < 1) return null;
  const directo = final / precio - 1;
  return {
    dias,
    directo,
    tna: (directo * 365) / dias,
    tem: (1 + directo) ** (30 / dias) - 1,
    tirea: (1 + directo) ** (365 / dias) - 1,
  };
}

// ───────────── Curva de rendimientos (SVG) ─────────────

export interface PuntoCurva {
  x: number;
  y: number;
  label: string;
  /** 1 = primera serie (color --s1), 2 = segunda (--s2) */
  serie: 1 | 2;
}

/**
 * Gráfico de dispersión con etiquetas: rendimiento (eje vertical, en %) contra plazo o duration.
 * Mismo código en el build y en el navegador (al cambiar los precios se vuelve a dibujar).
 */
export function curvaSvg(p: PuntoCurva[], o: { xLabel: string; yLabel: string; leyenda?: [string, string] }): string {
  const W = 680;
  const H = 300;
  const m = { l: 46, r: 16, t: 26, b: 38 };
  const pts = p.filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y));
  if (pts.length < 2) return '';
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  const xMax = Math.max(...xs) * 1.08;
  const step = (span: number) => [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50].find((s) => span / s <= 6) ?? 100;
  const yS = step(Math.max(...ys) - Math.min(...ys) || 1);
  const yMin = Math.floor(Math.min(...ys) / yS) * yS;
  const yMax = Math.ceil(Math.max(...ys) / yS) * yS + (Math.max(...ys) % yS === 0 ? yS : 0);
  const xS = step(xMax);
  const X = (v: number) => m.l + (v / xMax) * (W - m.l - m.r);
  const Y = (v: number) => H - m.b - ((v - yMin) / (yMax - yMin || 1)) * (H - m.t - m.b);
  const f = (v: number) => (Math.round(v * 10) / 10).toLocaleString('es-AR');
  let s = `<svg viewBox="0 0 ${W} ${H}" class="curva-svg" role="img" aria-label="${o.yLabel} según ${o.xLabel}">`;
  for (let v = yMin; v <= yMax + 1e-9; v += yS) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" class="g"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end" class="tk">${f(v)}%</text>`;
  }
  for (let v = 0; v <= xMax + 1e-9; v += xS) {
    s += `<text x="${X(v)}" y="${H - m.b + 18}" text-anchor="middle" class="tk">${f(v)}</text>`;
  }
  s += `<text x="${W - m.r}" y="${H - 4}" text-anchor="end" class="tk ax">${o.xLabel}</text>`;
  // Etiquetas: arriba del punto; si se pisan con otra etiqueta o con otro punto, abajo o más lejos.
  const usados: [number, number][] = [];
  const centros = pts.map((q) => [X(q.x), Y(q.y)] as const);
  const libre = (cx: number, ly: number) =>
    !usados.some(([ux, uy]) => Math.abs(ux - cx) < 36 && Math.abs(uy - ly) < 12) &&
    !centros.some(([px, py]) => Math.abs(px - cx) < 20 && py > ly - 12 && py < ly + 4);
  for (const q of [...pts].sort((a, b) => a.x - b.x)) {
    const cx = X(q.x);
    const cy = Y(q.y);
    const ly = [cy - 9, cy + 17, cy - 21, cy + 29, cy - 33, cy + 41].find((y) => libre(cx, y)) ?? cy - 9;
    usados.push([cx, ly]);
    s += `<circle cx="${cx}" cy="${cy}" r="4.5" class="p s${q.serie}"><title>${q.label}: ${f(q.y)}%</title></circle><text x="${cx}" y="${ly}" text-anchor="middle" class="lb">${q.label}</text>`;
  }
  if (o.leyenda) {
    s += `<circle cx="${m.l + 6}" cy="10" r="4.5" class="p s1"/><text x="${m.l + 15}" y="14" class="tk">${o.leyenda[0]}</text>`;
    s += `<circle cx="${m.l + 112}" cy="10" r="4.5" class="p s2"/><text x="${m.l + 121}" y="14" class="tk">${o.leyenda[1]}</text>`;
  }
  return s + '</svg>';
}
