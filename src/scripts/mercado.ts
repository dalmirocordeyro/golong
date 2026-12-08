// Precios de BYMA en vivo (acciones, bonos, CEDEARs, ADRs): cada minuto, mientras la página está
// visible, pide el panel de data912 a /api/mercado (ver worker/index.js) y actualiza las celdas
// marcadas con data-m="SÍMBOLO:dato". Fuera del horario de mercado consulta cada 5 minutos.
import { compact, direction, pct, price } from '../lib/format';
import { deltaHtml } from '../lib/html';
import { marketOpen, refreshTimes } from './relative-time';

type Fila = [string, number, number, number, number, number]; // símbolo, precio, var %, compra, venta, volumen

const tablas = [...document.querySelectorAll<HTMLElement>('[data-mercado]')];
const paneles = [...new Set(tablas.flatMap((t) => (t.dataset.mercado || '').split(',')).filter(Boolean))];
// Solo las especies que muestra la página (el MEP implícito necesita también la especie D)
const especies = [
  ...new Set(
    [...document.querySelectorAll<HTMLElement>('[data-m]')].flatMap((el) => {
      const [sym, dato] = (el.dataset.m || '').split(':');
      return dato === 'mep' ? [sym, sym + 'D'] : [sym];
    }),
  ),
].sort();

/** Valor de una celda: "AL30:c", "AL30D:pct", "AL30:mep" (pesos ÷ dólares), "AL30:monto100" (bonos: precio cada 100). */
function valor(expr: string, m: Map<string, Fila>): number | null {
  const [sym, dato] = expr.split(':');
  const f = m.get(sym);
  if (!f) return null;
  const [, c, pctv, bid, ask, v] = f;
  switch (dato) {
    case 'c':
      return c > 0 ? c : null;
    case 'pct':
      return c > 0 ? pctv : null;
    case 'bid':
      return bid > 0 ? bid : null;
    case 'ask':
      return ask > 0 ? ask : null;
    case 'monto':
      return v * c;
    case 'monto100':
      return (v * c) / 100;
    case 'mep': {
      const d = m.get(sym + 'D');
      return c > 0 && d && d[1] > 0 ? c / d[1] : null;
    }
    default:
      return null;
  }
}

const ARROWS = {
  up: '<path d="M5 1.5L9 7.5H1z" fill="currentColor"/>',
  down: '<path d="M5 8.5L1 2.5h8z" fill="currentColor"/>',
  flat: '<rect x="1.5" y="4.25" width="7" height="1.5" rx=".75" fill="currentColor"/>',
};

function pintar(el: HTMLElement, v: number) {
  const fmt = el.dataset.mf;
  if (fmt === 'pct') {
    const d = el.querySelector<HTMLElement>('.delta');
    if (d) {
      const dir = direction(v, 0.005);
      d.dataset.dir = dir;
      const svg = d.querySelector('svg.arr');
      if (svg) svg.innerHTML = ARROWS[dir];
      const sr = d.querySelector('.visually-hidden');
      if (sr) sr.textContent = dir === 'up' ? 'sube' : dir === 'down' ? 'baja' : 'sin cambios';
      const dv = d.querySelector('.dv');
      if (dv) dv.textContent = pct(v);
    } else el.innerHTML = deltaHtml(v, { plain: true });
  } else {
    const antes = Number(el.dataset.v);
    el.textContent = fmt === 'usd' ? `US$${price(v)}` : fmt === 'ars-c' ? `$${compact(v)}` : fmt === 'usd-c' ? `US$${compact(v)}` : `$${price(v)}`;
    if ((fmt === 'ars' || fmt === 'usd') && Number.isFinite(antes) && el.dataset.v !== '' && Math.abs(antes - v) > 1e-9) {
      el.dataset.liveFlash = v > antes ? 'up' : 'down';
      setTimeout(() => delete el.dataset.liveFlash, 1400);
    }
  }
  el.dataset.v = String(v);
}

async function actualizar() {
  const r = await fetch(`/api/mercado?p=${paneles.join(',')}&s=${encodeURIComponent(especies.join(','))}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  const d: Record<string, { t: number; r: Fila[] }> = await r.json();
  const m = new Map<string, Fila>();
  let t = 0;
  for (const p of paneles) {
    for (const f of d[p]?.r ?? []) m.set(f[0], f);
    t = Math.max(t, d[p]?.t ?? 0);
  }
  if (!m.size) throw new Error('sin datos');
  document.querySelectorAll<HTMLElement>('[data-m]').forEach((el) => {
    const v = valor(el.dataset.m!, m);
    if (v != null && Number.isFinite(v)) pintar(el, v);
  });
  // Las páginas que calculan algo con los precios (TIR de bonos, tasas de letras) escuchan este evento.
  document.dispatchEvent(new CustomEvent('mercado', { detail: m }));
  if (t) {
    const iso = new Date(t).toISOString();
    document.querySelectorAll<HTMLTimeElement>('time[data-live="mercado"]').forEach((el) => (el.dateTime = iso));
    refreshTimes();
  }
}

if (paneles.length) {
  let timer: number | undefined;
  let fallas = 0;
  const correr = async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      await actualizar();
      fallas = 0;
    } catch {
      fallas++;
    }
    clearTimeout(timer);
    const base = marketOpen() ? 60_000 : 300_000;
    timer = window.setTimeout(correr, base * Math.min(8, 2 ** fallas));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') correr();
  });
  correr();
}
