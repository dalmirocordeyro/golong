// Hacienda y pizarra de granos en vivo: cada 5 minutos, mientras la página está visible, pide /api/agro
// (ver worker/index.js) y rearma los recuadros y las tablas si cambió algo.
import type { Grano, Hacienda } from '../lib/agro-fuentes';
import { categoriasHtml, diaCorto, notaRueda, pizarraHtml, resumenHtml } from '../lib/agro-html';
import { refreshTimes } from './relative-time';

const caja = document.querySelector<HTMLElement>('[data-agro-hacienda]');
const pizarra = document.querySelector<HTMLElement>('[data-agro="pizarra"]');
const mayorista = Number(document.querySelector<HTMLElement>('[data-mayorista]')?.dataset.mayorista) || null;
let previo = '';

async function actualizar() {
  const r = await fetch('/api/agro', { cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  const d: { t: number; hacienda: Hacienda | null; pizarra: Grano[] | null } = await r.json();
  if (!d.hacienda && !d.pizarra) throw new Error('sin datos');
  const firma = JSON.stringify([d.hacienda, d.pizarra]);
  if (firma !== previo) {
    previo = firma;
    const h = d.hacienda;
    if (h && caja && h.fecha >= (caja.dataset.fecha ?? '')) {
      caja.dataset.fecha = h.fecha;
      caja.hidden = false;
      document.querySelector('[data-agro-sin]')?.remove();
      document.querySelectorAll<HTMLElement>('[data-agro="fecha"]').forEach((el) => el.parentElement && (el.parentElement.hidden = false));
      const resumen = caja.querySelector<HTMLElement>('[data-agro="resumen"]');
      const categorias = caja.querySelector<HTMLElement>('[data-agro="categorias"]');
      if (resumen) resumen.innerHTML = resumenHtml(h, mayorista);
      if (categorias) categorias.innerHTML = categoriasHtml(h);
      document.querySelectorAll<HTMLElement>('[data-agro="fecha"]').forEach((el) => (el.textContent = diaCorto(h.fecha)));
      const nota = caja.querySelector<HTMLElement>('[data-agro="nota"]');
      if (nota) nota.textContent = notaRueda(h);
    }
    if (d.pizarra?.length && pizarra) {
      pizarra.innerHTML = pizarraHtml(d.pizarra, mayorista);
      pizarra.closest<HTMLElement>('[data-agro-pizarra]')!.hidden = false;
    }
  }
  if (d.t) {
    const iso = new Date(d.t).toISOString();
    document.querySelectorAll<HTMLTimeElement>('time[data-live="agro"]').forEach((el) => (el.dateTime = iso));
    refreshTimes();
  }
}

if (caja || pizarra) {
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
    timer = window.setTimeout(correr, 300_000 * Math.min(4, 2 ** fallas));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') correr();
  });
  correr();
}
