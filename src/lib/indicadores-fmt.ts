// Formato de valores y variaciones de los indicadores. Lo usan el build y el navegador (precios en vivo).
import { num, pct, price, signedNum } from './format';
import type { ValueFormat } from './chart';

export function valorHtml(v: number, f: ValueFormat): string {
  return f === 'usd' ? `US$&nbsp;${price(v, 2)}` : f === 'pct' ? `${num(v, 3)}%` : f === 'fx' ? num(v, Math.abs(v) < 10 ? 4 : 2) : f === 'ars' ? `$${num(v, Math.abs(v) < 10 ? 4 : 2)}` : num(v, 2);
}

/** Variación: en puntos porcentuales para tasas, en % para el resto. */
export function variacionHtml(v: number | null, f: ValueFormat): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const dir = v > 0.0001 ? 'up' : v < -0.0001 ? 'down' : 'flat';
  const txt = f === 'pct' ? `${signedNum(v, 2)} pp` : pct(v);
  return `<span class="delta plain" data-dir="${dir}"><span class="dv">${txt}</span></span>`;
}

export function variacion(actual: number, anterior: number | null, f: ValueFormat): number | null {
  if (anterior == null || !anterior) return null;
  return f === 'pct' ? actual - anterior : (actual / anterior - 1) * 100;
}
