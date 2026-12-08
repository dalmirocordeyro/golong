// Combustibles en surtidor: la página le pide el resumen al Worker (/api/combustibles). El servidor de
// Energía no atiende conexiones desde fuera del país, así que no se puede traer al armar el sitio.
import { esSurtidor, filasSurtidorHtml, pieSurtidorHtml } from '../lib/surtidor';

async function cargar(sec: HTMLElement) {
  try {
    const r = await fetch('/api/combustibles');
    if (!r.ok) return;
    const s = await r.json();
    if (!esSurtidor(s)) return;
    sec.querySelector('tbody')!.innerHTML = filasSurtidorHtml(s);
    sec.querySelector('.tbl-foot')!.innerHTML = pieSurtidorHtml(s);
    sec.hidden = false;
    if (location.hash === '#combustibles') sec.scrollIntoView();
  } catch {
    /* sin datos: la sección queda oculta */
  }
}

const sec = document.querySelector<HTMLElement>('[data-combustibles]');
if (sec) cargar(sec);
