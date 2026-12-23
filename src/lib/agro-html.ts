// Partes de la página Kilo Vivo y Agro que se rearman cuando llegan datos nuevos.
// Las usan el armado del sitio y el navegador (scripts/agro.ts), así que solo dependen de funciones de formato.
import type { Grano, Hacienda } from './agro-fuentes';
import { num, price } from './format';
import { deltaHtml, escapeHtml } from './html';

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
/** "2026-12-02" → "mié 02/12" */
export const diaCorto = (iso: string) => `${DIAS[new Date(iso + 'T12:00:00Z').getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

const kilo = (v: number | null | undefined) => (v == null ? '—' : `$${price(v, Number.isInteger(v) ? 0 : 2)}`);
const variacion = (v: number | null | undefined, ant: number | null | undefined) => (v != null && ant ? (v / ant - 1) * 100 : null);

function tile(label: string, valor: string, opts: { delta?: number | null; nota?: string } = {}): string {
  const delta = opts.delta != null ? deltaHtml(opts.delta) : '';
  return `<article class="card stat"><div class="label"><span>${label}</span>${delta}</div><div class="value">${valor}</div>${opts.nota ? `<div class="note">${opts.nota}</div>` : ''}</article>`;
}

/** Recuadros de arriba: INMAG, IGMAG, cabezas y novillo en dólares. */
export function resumenHtml(h: Hacienda, mayorista: number | null): string {
  const partes: string[] = [];
  if (h.inmag) partes.push(tile(`INMAG · novillo · ${diaCorto(h.inmag.fecha)}`, `${kilo(h.inmag.valor)}<small> /kg</small>`, { delta: variacion(h.inmag.valor, h.inmag.anterior), nota: 'Índice Novillo del Mercado Agroganadero' }));
  if (h.igmag) partes.push(tile(`IGMAG · general · ${diaCorto(h.igmag.fecha)}`, `${kilo(h.igmag.valor)}<small> /kg</small>`, { delta: variacion(h.igmag.valor, h.igmag.anterior), nota: 'Índice General: todas las categorías' }));
  partes.push(tile(`Cabezas · ${diaCorto(h.fecha)}`, num(h.cabezas, 0), { nota: h.kg ? `Peso promedio ${num(h.kg, 0)} kg` : undefined }));
  if (h.inmag && mayorista) partes.push(tile('Novillo en dólares', `US$${price(h.inmag.valor / mayorista, 2)}<small> /kg</small>`, { nota: `INMAG al dólar mayorista ($${price(mayorista, 2)})` }));
  return partes.join('');
}

/** Aviso cuando la rueda que se muestra todavía no tiene su INMAG (el MAG lo calcula al cierre). */
export function notaRueda(h: Hacienda): string {
  return h.inmag && h.inmag.fecha < h.fecha
    ? ` El INMAG de esta rueda todavía no está: el Mercado Agroganadero lo publica al cierre y solo si entra suficiente hacienda.`
    : '';
}

/** Cuerpo de la tabla de precios por categoría: una fila por grupo y debajo sus categorías. */
export function categoriasHtml(h: Hacienda): string {
  const filas: string[] = [];
  for (const g of h.grupos) {
    const mins = g.categorias.map((c) => c.min).filter((v): v is number => v != null);
    const maxs = g.categorias.map((c) => c.max).filter((v): v is number => v != null);
    filas.push(
      `<tr class="agro-grupo"><th scope="row">${escapeHtml(g.grupo)}</th><td class="num"><b>${kilo(g.prom)}</b></td><td class="num">${kilo(mins.length ? Math.min(...mins) : null)}</td><td class="num">${kilo(maxs.length ? Math.max(...maxs) : null)}</td><td class="num">${num(g.cabezas, 0)}</td><td class="num opt">${g.kg ? `${num(g.kg, 0)} kg` : '—'}</td></tr>`,
    );
    for (const c of g.categorias)
      filas.push(
        `<tr class="agro-cat"><th scope="row">${escapeHtml(c.nombre)}</th><td class="num">${kilo(c.prom)}</td><td class="num">${kilo(c.min)}</td><td class="num">${kilo(c.max)}</td><td class="num">${num(c.cabezas, 0)}</td><td class="num opt">${c.kg ? `${num(c.kg, 0)} kg` : '—'}</td></tr>`,
      );
  }
  filas.push(`<tr class="agro-grupo"><th scope="row">Total de la rueda</th><td class="num"><b>${kilo(h.prom)}</b></td><td class="num"></td><td class="num"></td><td class="num">${num(h.cabezas, 0)}</td><td class="num opt">${h.kg ? `${num(h.kg, 0)} kg` : '—'}</td></tr>`);
  return filas.join('');
}

/** Cuerpo de la tabla de pizarra de Rosario. */
export function pizarraHtml(granos: Grano[], mayorista: number | null): string {
  return granos
    .map((g) => {
      const v = variacion(g.ultimo, g.anterior);
      return `<tr><th scope="row">${escapeHtml(g.producto)}</th><td class="num">${g.ultimo != null ? `$${price(g.ultimo, 0)}` : 'S/C'}</td><td class="num">${v != null ? deltaHtml(v, { plain: true }) : '—'}</td><td class="num">${g.ultimo != null && mayorista ? `US$${price(g.ultimo / mayorista, 0)}` : '—'}</td><td class="num">${g.fecha ? diaCorto(g.fecha) : '—'}</td></tr>`;
    })
    .join('');
}
