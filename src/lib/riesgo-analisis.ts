// Dónde está el riesgo país respecto de su historia.
// - Tiempo por encima y por debajo del nivel de hoy, pesado por días corridos.
// - Subas: un aumento de al menos 20% desde un mínimo, que termina cuando el índice baja 20% desde el máximo
//   (zigzag del 20%). Se miden en puntos básicos y en %, del mínimo al máximo.
import type { Point } from './types';

export const UMBRAL_SUBA = 0.2;

export interface Suba {
  /** Mínimo donde empieza la suba */
  desde: Point;
  /** Máximo donde termina */
  hasta: Point;
  pb: number;
  pct: number;
  meses: number;
}

export interface AnalisisRiesgo {
  nivel: number;
  fecha: string;
  /** Primer dato de la serie */
  inicio: string;
  anios: number;
  aniosEncima: number;
  /** Parte del tiempo con el riesgo país por encima del nivel de hoy (0 a 1) */
  encima: number;
  /** Subas completas, de la más vieja a la más nueva */
  subas: Suba[];
  resumen: {
    medianaPb: number; medianaPct: number;
    promedioPb: number; promedioPct: number;
    p25Pb: number; p75Pb: number; p25Pct: number; p75Pct: number;
    maxPb: number; maxPct: number;
    mesesMediana: number;
  } | null;
  /** Lo que pasa ahora: una suba en curso, o la baja desde el último máximo */
  ahora:
    | { tipo: 'suba'; desde: Point; pb: number; pct: number; /** Parte de las subas completas que fueron más chicas (0 a 1) */ mayorQue: number }
    | { tipo: 'baja'; pico: Point; minimo: Point }
    | null;
}

const DIA = 864e5;
const dias = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DIA;

/** Cuantil con interpolación lineal entre los dos valores más cercanos. */
function cuantil(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.min(lo + 1, s.length - 1);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

export function analizarRiesgo(serie: Point[], umbral = UMBRAL_SUBA): AnalisisRiesgo | null {
  const pts = serie.filter(([, v]) => Number.isFinite(v) && v > 0);
  if (pts.length < 500) return null;
  const [fecha, nivel] = pts[pts.length - 1];

  // Tiempo por encima del nivel de hoy: cada dato vale los días que dura hasta el siguiente.
  let total = 0;
  let encima = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = dias(pts[i][0], pts[i + 1][0]);
    total += d;
    if (pts[i][1] > nivel) encima += d;
  }

  // Zigzag: en baja se sigue el mínimo; con un 20% arriba del mínimo empieza una suba,
  // que se cierra cuando el índice cae 20% desde el máximo.
  const subas: Suba[] = [];
  let fase: 'baja' | 'suba' = 'baja';
  let minimo = pts[0];
  let maximo = pts[0];
  let ultimoPico: Point | null = null;
  for (const p of pts) {
    if (fase === 'baja') {
      if (p[1] < minimo[1]) minimo = p;
      if (p[1] >= minimo[1] * (1 + umbral)) {
        fase = 'suba';
        maximo = p;
      }
    } else {
      if (p[1] > maximo[1]) maximo = p;
      if (p[1] <= maximo[1] * (1 - umbral)) {
        subas.push({
          desde: minimo,
          hasta: maximo,
          pb: maximo[1] - minimo[1],
          pct: (maximo[1] / minimo[1] - 1) * 100,
          meses: dias(minimo[0], maximo[0]) / 30.44,
        });
        ultimoPico = maximo;
        fase = 'baja';
        minimo = p;
      }
    }
  }

  const pb = subas.map((s) => s.pb);
  const pct = subas.map((s) => s.pct);
  const prom = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const resumen = subas.length
    ? {
        medianaPb: cuantil(pb, 0.5), medianaPct: cuantil(pct, 0.5),
        promedioPb: prom(pb), promedioPct: prom(pct),
        p25Pb: cuantil(pb, 0.25), p75Pb: cuantil(pb, 0.75), p25Pct: cuantil(pct, 0.25), p75Pct: cuantil(pct, 0.75),
        maxPb: Math.max(...pb), maxPct: Math.max(...pct),
        mesesMediana: cuantil(subas.map((s) => s.meses), 0.5),
      }
    : null;

  let ahora: AnalisisRiesgo['ahora'] = null;
  if (fase === 'suba') {
    const sube = nivel - minimo[1];
    const subePct = (nivel / minimo[1] - 1) * 100;
    ahora = { tipo: 'suba', desde: minimo, pb: sube, pct: subePct, mayorQue: pct.length ? pct.filter((x) => x < subePct).length / pct.length : 0 };
  } else if (ultimoPico) {
    ahora = { tipo: 'baja', pico: ultimoPico, minimo };
  }

  return {
    nivel,
    fecha,
    inicio: pts[0][0],
    anios: total / 365.25,
    aniosEncima: encima / 365.25,
    encima: total ? encima / total : 0,
    subas,
    resumen,
    ahora,
  };
}
