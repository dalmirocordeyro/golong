// Bonos: con cada precio nuevo (evento "mercado" de scripts/mercado.ts) recalcula TIR, duration y
// paridad de cada soberano en dólares y vuelve a dibujar la curva de rendimientos.
import { curvaSvg, liquidacion, metricas } from '../lib/bonos-calc';

type Fila = [string, number, number, number, number, number];

const fmt = (v: number, d: number) => v.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
const ley: Record<string, 'NY' | 'AR' | null> = JSON.parse(document.getElementById('bonos-ley')?.textContent || '{}');
const curva = document.querySelector<HTMLElement>('[data-curva-bonos]');

document.addEventListener('mercado', (e) => {
  const m = (e as CustomEvent<Map<string, Fila>>).detail;
  const liq = liquidacion();
  const puntos: Parameters<typeof curvaSvg>[0] = [];
  for (const sym of Object.keys(ley)) {
    const precio = m.get(`${sym}D`)?.[1];
    const x = precio && precio > 0 ? metricas(sym, precio, liq) : null;
    if (!x) continue;
    const valores: Record<string, [string, number]> = {
      tir: [`${fmt(x.tir * 100, 1)}%`, x.tir],
      md: [fmt(x.md, 2), x.md],
      paridad: [`${fmt(x.paridad * 100, 1)}%`, x.paridad],
    };
    document.querySelectorAll<HTMLElement>(`[data-bono="${sym}"]`).forEach((el) => {
      const v = valores[el.dataset.k || ''];
      if (!v) return;
      el.textContent = v[0];
      const td = el.closest('td');
      if (td) td.dataset.v = String(v[1]);
    });
    puntos.push({ x: x.md, y: x.tir * 100, label: sym, serie: ley[sym] === 'NY' ? 2 : 1 });
  }
  if (curva && puntos.length > 1) curva.innerHTML = curvaSvg(puntos, { xLabel: 'Duration modificada (años)', yLabel: 'TIR', leyenda: ['Ley local', 'Ley NY'] });
});
