// Letras: con cada precio nuevo (evento "mercado") recalcula días, TNA, TEM y TIREA de las LECAP y
// BONCAP, el rendimiento en dólares de las dólar linked y vuelve a dibujar la curva de tasa fija.
import { curvaSvg, diasHasta, liquidacion, rendLetra } from '../lib/bonos-calc';

type Fila = [string, number, number, number, number, number];
interface Vivo {
  mayorista: number;
  letras: Record<string, [pagoFinal: number, vto: string, tipo: string]>;
  dl: Record<string, string | null>;
}

const cfg: Vivo = JSON.parse(document.getElementById('letras-vivo')?.textContent || '{"letras":{},"dl":{}}');
const curva = document.querySelector<HTMLElement>('[data-curva-letras]');
const pct = (v: number) => `${(v * 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

function poner(t: string, k: string, txt: string, v: number) {
  document.querySelectorAll<HTMLElement>(`[data-letra="${t}"][data-k="${k}"]`).forEach((el) => {
    el.textContent = txt;
    const td = el.closest('td');
    if (td) td.dataset.v = String(v);
  });
}

document.addEventListener('mercado', (e) => {
  const m = (e as CustomEvent<Map<string, Fila>>).detail;
  const liq = liquidacion();
  const puntos: Parameters<typeof curvaSvg>[0] = [];
  for (const [t, [final, vto, tipo]] of Object.entries(cfg.letras)) {
    const precio = m.get(t)?.[1];
    const r = precio ? rendLetra(final, precio, vto, liq) : null;
    if (!r) continue;
    poner(t, 'dias', String(r.dias), r.dias);
    poner(t, 'tna', pct(r.tna), r.tna);
    poner(t, 'tem', pct(r.tem), r.tem);
    poner(t, 'tirea', pct(r.tirea), r.tirea);
    puntos.push({ x: r.dias, y: r.tem * 100, label: t, serie: tipo === 'BONCAP' ? 2 : 1 });
  }
  if (curva && puntos.length > 1) curva.innerHTML = curvaSvg(puntos, { xLabel: 'Días al vencimiento', yLabel: 'TEM', leyenda: ['LECAP', 'BONCAP'] });
  for (const [t, vto] of Object.entries(cfg.dl)) {
    const precio = m.get(t)?.[1];
    if (!precio || !(precio > 0)) continue;
    poner(t, 'tc', `$${(precio / 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, precio / 100);
    const d = vto ? diasHasta(vto, liq) : 0;
    if (vto && d > 0 && cfg.mayorista > 0) {
      const r = ((cfg.mayorista * 100) / precio) ** (365 / d) - 1;
      poner(t, 'rinde', pct(r), r);
    }
  }
});
