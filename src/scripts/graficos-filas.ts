// Al tocar una fila de la tabla se abre, debajo, el gráfico histórico de esa especie
// (cierre diario de data912, vía /api/historia del Worker; las ONs, directo de BYMA). Lo usan las páginas de bonos,
// acciones, letras y obligaciones negociables.
import { mount } from './charts';
import { BYMA_HISTORIA_URL } from '../lib/sources-client';

export interface FilaGrafico {
  /** Título del cuadro, p. ej. "AL30 · Bonar 2030" */
  titulo: string;
  /** Aclaración debajo del título */
  nota: string;
  /** Especie en data912 (AL30D para el precio en dólares) */
  especie: string;
  formato: 'usd' | 'ars';
  /** Panel de data912: bonos (por defecto) o acciones; byma para las ONs */
  tipo?: 'bonds' | 'stocks' | 'byma';
}

type Punto = [string, number];
const cache = new Map<string, Promise<Punto[]>>();
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
let abierta: { tr: HTMLTableRowElement; detalle: HTMLTableRowElement; ro: ResizeObserver } | null = null;

function cerrar() {
  if (!abierta) return;
  abierta.ro.disconnect();
  abierta.detalle.remove();
  abierta.tr.classList.remove('open');
  abierta.tr.setAttribute('aria-expanded', 'false');
  abierta = null;
}

/** Cierres diarios de BYMA de los últimos cinco años, en plazo 24 hs. */
async function historiaByma(especie: string): Promise<Punto[]> {
  const hasta = Math.floor(Date.now() / 1000);
  const r = await fetch(`${BYMA_HISTORIA_URL}?symbol=${encodeURIComponent(`${especie} 24HS`)}&resolution=D&from=${hasta - 1830 * 86400}&to=${hasta}`);
  if (!r.ok) throw new Error(String(r.status));
  const j: { s?: string; t?: number[]; c?: number[] } = await r.json();
  if (j.s === 'no_data') throw new Error('sin-historia');
  // Cada rueda viene a la medianoche de Buenos Aires (03:00 UTC).
  const p = (j.t ?? []).map((t, i) => [new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10), j.c?.[i] ?? 0] as Punto).filter(([, v]) => v > 0);
  if (p.length < 5) throw new Error('sin datos');
  return p;
}

function historia(g: FilaGrafico): Promise<Punto[]> {
  const clave = `${g.tipo ?? 'bonds'}/${g.especie}`;
  if (!cache.has(clave) && g.tipo === 'byma') cache.set(clave, historiaByma(g.especie));
  if (!cache.has(clave)) {
    cache.set(
      clave,
      fetch(`/api/historia?t=${encodeURIComponent(g.especie)}&c=${g.tipo ?? 'bonds'}`).then(async (r) => {
        if (r.status === 404) throw new Error('sin-historia');
        if (!r.ok) throw new Error(String(r.status));
        const j: { p?: Punto[] } = await r.json();
        if (!j.p || j.p.length < 5) throw new Error('sin datos');
        return j.p;
      }),
    );
  }
  return cache.get(clave)!;
}

function abrir(table: HTMLTableElement, tr: HTMLTableRowElement, g: FilaGrafico) {
  const wrap = table.closest<HTMLElement>('.tbl-wrap')!;
  const detalle = document.createElement('tr');
  detalle.className = 'hist-row';
  const td = document.createElement('td');
  td.colSpan = tr.cells.length;
  const box = document.createElement('div');
  box.className = 'hist-box';
  box.innerHTML = `
    <div class="chart-card" data-chart>
      <div class="chart-toolbar">
        <div>
          <h3>${esc(g.titulo)}</h3>
          <p class="muted">${esc(g.nota)}</p>
        </div>
        <div class="seg" role="group" aria-label="Período del gráfico">
          <button type="button" data-range="1m" aria-pressed="false">1M</button>
          <button type="button" data-range="6m" aria-pressed="false">6M</button>
          <button type="button" data-range="1a" aria-pressed="true">1A</button>
          <button type="button" data-range="5a" aria-pressed="false">5A</button>
        </div>
      </div>
      <div class="chart" tabindex="0" role="img" aria-label="Precio de ${esc(g.especie)}. Usá las flechas para recorrer los valores."><p class="muted hist-msg">Cargando…</p></div>
      <div class="chart-stats" data-chart-stats>
        <div><span>Variación del período</span><b data-k="chg">—</b></div>
        <div><span>Máximo · <span data-k="maxd">—</span></span><b data-k="max">—</b></div>
        <div><span>Mínimo · <span data-k="mind">—</span></span><b data-k="min">—</b></div>
        <div><span>Al inicio del período</span><b data-k="first">—</b></div>
      </div>
    </div>`;
  td.append(box);
  detalle.append(td);
  tr.after(detalle);
  tr.classList.add('open');
  tr.setAttribute('aria-expanded', 'true');

  // El cuadro ocupa el ancho visible de la tabla aunque la tabla se deslice hacia los costados.
  const ajustar = () => {
    const cs = getComputedStyle(wrap);
    box.style.width = `${wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)}px`;
  };
  const ro = new ResizeObserver(ajustar);
  ro.observe(wrap);
  ajustar();
  abierta = { tr, detalle, ro };

  const card = box.querySelector<HTMLElement>('[data-chart]')!;
  historia(g).then(
    (points) => {
      if (abierta?.tr !== tr) return;
      const s = document.createElement('script');
      s.type = 'application/json';
      s.textContent = JSON.stringify({
        type: 'line',
        series: [{ key: g.especie, label: g.especie, slot: 1, points }],
        format: g.formato,
        area: true,
        refLine: null,
        height: 240,
        range: '1a',
      });
      card.append(s);
      mount(card);
    },
    (e: Error) => {
      const sinHistoria = e?.message === 'sin-historia';
      // Si la fuente no tiene historia de esa especie, no tiene sentido volver a pedirla.
      if (!sinHistoria) cache.delete(`${g.tipo ?? 'bonds'}/${g.especie}`);
      const msg = card.querySelector('.hist-msg');
      if (msg) msg.textContent = sinHistoria ? `No hay historia de precios de ${g.especie}.` : 'No se pudo cargar el gráfico. Probá de nuevo más tarde.';
    },
  );
}

/** Activa el gráfico en las filas de la tabla que tengan data-key presente en `index`. */
export function graficosEnFilas(table: HTMLTableElement, index: Record<string, FilaGrafico>) {
  table.addEventListener('tbl:sort', cerrar);
  for (const tr of [...table.tBodies[0].rows]) {
    const g = tr.dataset.key ? index[tr.dataset.key] : undefined;
    if (!g) continue;
    tr.classList.add('has-hist');
    tr.tabIndex = 0;
    tr.setAttribute('aria-expanded', 'false');
    const alternar = () => {
      const estaba = abierta?.tr === tr;
      cerrar();
      if (!estaba) abrir(table, tr, g);
    };
    tr.addEventListener('click', alternar);
    tr.addEventListener('keydown', (e) => {
      if (e.target !== tr || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      alternar();
    });
  }
}
