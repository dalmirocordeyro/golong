// Interacción de las páginas de indicadores y de conflictos:
// gráfico al tocar una fila, comparación en base 100 y precios en vivo cada minuto.
import { mount } from './charts';
import { RANGES, sliceRange } from '../lib/series';
import { valorHtml, variacion, variacionHtml } from '../lib/indicadores-fmt';
import type { ValueFormat } from '../lib/chart';
import type { Point } from '../lib/types';

/** Datos de cada indicador que viajan en la página: nombre, formato, detalle, símbolo de Yahoo, factor y si es mensual. */
export type Meta = { n: string; f: ValueFormat; d: string; y: string; k: number; m?: 1 };

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const leerJson = <T>(id: string, vacio: T): T => JSON.parse(document.getElementById(id)?.textContent || 'null') ?? vacio;

const cache = new Map<string, Promise<{ points: Point[] }>>();
export function datos(id: string) {
  if (!cache.has(id)) {
    const p = fetch(`/data/ind/${encodeURIComponent(id)}.json`).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    });
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return cache.get(id)!;
}

function tarjeta(titulo: string, subtitulo: string, rangos: string[], conStats: boolean, rango: string) {
  const seg = rangos.length
    ? `<div class="seg" role="group" aria-label="Período del gráfico">${rangos
        .map((r) => `<button type="button" data-range="${r}" aria-pressed="${r === rango ? 'true' : 'false'}">${RANGES.find((x) => x.id === r)?.label ?? r}</button>`)
        .join('')}</div>`
    : '';
  const stats = conStats
    ? `<div class="chart-stats" data-chart-stats>
        <div><span>Variación del período</span><b data-k="chg">—</b></div>
        <div><span>Máximo · <span data-k="maxd">—</span></span><b data-k="max">—</b></div>
        <div><span>Mínimo · <span data-k="mind">—</span></span><b data-k="min">—</b></div>
        <div><span>Al inicio del período</span><b data-k="first">—</b></div>
      </div>`
    : '';
  return `<div class="chart-card" data-chart>
    <div class="chart-toolbar"><div><h3>${titulo}</h3><p class="muted">${subtitulo}</p></div>${seg}</div>
    <div class="chart" tabindex="0" role="img" aria-label="${titulo}. Usá las flechas para recorrer los valores."><p class="muted hist-msg">Cargando…</p></div>
    ${stats}
  </div>`;
}

function activar(card: HTMLElement, cfg: object) {
  const s = document.createElement('script');
  s.type = 'application/json';
  s.textContent = JSON.stringify(cfg);
  card.append(s);
  mount(card);
}

export interface Detalle {
  titulo: string;
  subtitulo: string;
  rangos: string[];
  rango: string;
  stats: boolean;
  /** Configuración del gráfico (ver scripts/charts.ts) */
  cfg: () => Promise<object>;
}

/** Al tocar una fila [data-ind] de una tabla [data-ind-tabla], abre su gráfico debajo. */
export function initFilas(detalle: (id: string) => Detalle | null) {
  let abierta: { tr: HTMLTableRowElement; fila: HTMLTableRowElement; ro: ResizeObserver } | null = null;
  const cerrar = () => {
    if (!abierta) return;
    abierta.ro.disconnect();
    abierta.fila.remove();
    abierta.tr.classList.remove('open');
    abierta.tr.setAttribute('aria-expanded', 'false');
    abierta = null;
  };
  const abrir = (tr: HTMLTableRowElement, d: Detalle) => {
    const wrap = tr.closest<HTMLElement>('.tbl-wrap')!;
    const fila = document.createElement('tr');
    fila.className = 'hist-row';
    const td = document.createElement('td');
    td.colSpan = tr.cells.length;
    const box = document.createElement('div');
    box.className = 'hist-box';
    box.innerHTML = tarjeta(d.titulo, d.subtitulo, d.rangos, d.stats, d.rango);
    td.append(box);
    fila.append(td);
    tr.after(fila);
    tr.classList.add('open');
    tr.setAttribute('aria-expanded', 'true');
    const ajustar = () => {
      const cs = getComputedStyle(wrap);
      box.style.width = `${wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)}px`;
    };
    const ro = new ResizeObserver(ajustar);
    ro.observe(wrap);
    ajustar();
    abierta = { tr, fila, ro };
    const card = box.querySelector<HTMLElement>('[data-chart]')!;
    d.cfg().then(
      (cfg) => {
        if (abierta?.tr === tr) activar(card, cfg);
      },
      () => {
        const msg = card.querySelector('.hist-msg');
        if (msg) msg.textContent = 'No se pudo cargar el gráfico. Probá de nuevo más tarde.';
      },
    );
  };
  document.querySelectorAll<HTMLTableRowElement>('[data-ind-tabla] tr[data-ind]').forEach((tr) => {
    const d = detalle(tr.dataset.ind!);
    if (!d) return;
    tr.classList.add('has-hist');
    tr.tabIndex = 0;
    tr.setAttribute('aria-expanded', 'false');
    const alternar = () => {
      const estaba = abierta?.tr === tr;
      cerrar();
      if (!estaba) abrir(tr, detalle(tr.dataset.ind!)!);
    };
    tr.addEventListener('click', alternar);
    tr.addEventListener('keydown', (e) => {
      if (e.target !== tr || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      alternar();
    });
  });
}

/** Detalle estándar: historia diaria del indicador, desde /data/ind/{id}.json. */
export function detalleHistoria(id: string, m: Meta | undefined): Detalle | null {
  if (!m) return null;
  return {
    titulo: esc(m.n),
    subtitulo: `${esc(m.d)}. ${m.m ? 'Dato mensual.' : 'Cierre diario.'}`,
    rangos: m.m ? ['1a', '5a', 'max'] : ['1m', '3m', '6m', '1a', '5a'],
    rango: m.m ? '5a' : '1a',
    stats: true,
    cfg: async () => {
      const d = await datos(id);
      return { type: 'line', series: [{ key: id, label: m.n, slot: 1, points: d.points }], format: m.f, area: true, refLine: null, height: 240, range: m.m ? '5a' : '1a' };
    },
  };
}

/** Comparación en base 100 dentro de [data-comparar]. */
export function initComparar(meta: Record<string, Meta>) {
  const cmp = document.querySelector<HTMLElement>('[data-comparar]');
  if (!cmp) return;
  const host = cmp.querySelector<HTMLElement>('[data-cmp-chart]')!;
  let elegidos = [...cmp.querySelectorAll<HTMLButtonElement>('[data-cmp][aria-pressed="true"]')].map((b) => b.dataset.cmp!);
  let rango = '1a';
  let turno = 0;

  const dibujar = async () => {
    const mio = ++turno;
    cmp.querySelectorAll<HTMLButtonElement>('[data-cmp]').forEach((b) => {
      const i = elegidos.indexOf(b.dataset.cmp!);
      b.setAttribute('aria-pressed', i >= 0 ? 'true' : 'false');
      b.className = `chip${i >= 0 ? ` s${i + 1}` : ''}`;
    });
    cmp.querySelectorAll<HTMLButtonElement>('[data-cmp-range]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.cmpRange === rango ? 'true' : 'false'));
    if (!elegidos.length) {
      host.innerHTML = '<p class="muted hist-msg">Elegí al menos un indicador.</p>';
      return;
    }
    let series;
    try {
      const ds = await Promise.all(elegidos.map((id) => datos(id)));
      if (mio !== turno) return;
      const dias = RANGES.find((r) => r.id === rango)?.days ?? 366;
      // Todas arrancan el mismo día: el más reciente de los inicios.
      const cortes = ds.map((d) => sliceRange(d.points, dias));
      const desde = cortes.reduce((a, c) => (c[0] && c[0][0] > a ? c[0][0] : a), '');
      series = cortes.map((c, i) => {
        const pts = c.filter((p) => p[0] >= desde);
        const base = pts[0]?.[1] || 1;
        return { key: elegidos[i], label: meta[elegidos[i]]?.n ?? elegidos[i], slot: i + 1, points: pts.map((p) => [p[0], Math.round((p[1] / base) * 10000) / 100] as Point) };
      });
    } catch {
      host.innerHTML = '<p class="muted hist-msg">No se pudo cargar la comparación. Probá de nuevo más tarde.</p>';
      return;
    }
    host.innerHTML = `<div class="chart-card" data-chart>
      <div class="legend">${series.map((s) => `<span class="s${s.slot}"><i></i>${esc(s.label)}</span>`).join('')}</div>
      <div class="chart" tabindex="0" role="img" aria-label="Comparación de indicadores, base 100. Usá las flechas para recorrer los valores."></div>
    </div>`;
    activar(host.querySelector<HTMLElement>('[data-chart]')!, { type: 'line', series, format: 'num', area: false, refLine: 100, height: 300, range: 'max' });
  };

  cmp.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b) return;
    if (b.dataset.cmpRange) rango = b.dataset.cmpRange;
    else if (b.dataset.cmp) {
      const id = b.dataset.cmp;
      elegidos = elegidos.includes(id) ? elegidos.filter((x) => x !== id) : [...elegidos, id].slice(-4);
    } else return;
    dibujar();
  });
  dibujar();
}

/**
 * Precios en vivo: cada minuto, mientras la página está visible, pide a /api/cotizaciones
 * el último precio de cada fila con símbolo de Yahoo y actualiza "Último" y "Día".
 */
export function initVivo(meta: Record<string, Meta>) {
  const filas = [...document.querySelectorAll<HTMLTableRowElement>('tr[data-ind]')].filter((tr) => meta[tr.dataset.ind!]?.y);
  if (!filas.length) return;
  const simbolos = [...new Set(filas.map((tr) => meta[tr.dataset.ind!].y))];
  const estado = document.querySelectorAll<HTMLElement>('[data-ind-vivo]');
  let timer: number | undefined;
  let fallas = 0;

  const actualizar = async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      const r = await fetch(`/api/cotizaciones?s=${simbolos.map(encodeURIComponent).join(',')}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      const q: Record<string, { p: number; c: number | null }> = await r.json();
      let alguno = false;
      for (const tr of filas) {
        const m = meta[tr.dataset.ind!];
        const x = q[m.y];
        if (!x) continue;
        alguno = true;
        const p = x.p * (m.k || 1);
        const c = x.c != null ? x.c * (m.k || 1) : null;
        const celda = tr.querySelector<HTMLElement>('[data-v="ultimo"]');
        if (celda) {
          const antes = Number(celda.dataset.n);
          celda.dataset.n = String(p);
          celda.innerHTML = valorHtml(p, m.f);
          if (Number.isFinite(antes) && Math.abs(antes - p) > 1e-9) {
            celda.dataset.liveFlash = p > antes ? 'up' : 'down';
            setTimeout(() => delete celda.dataset.liveFlash, 1400);
          }
        }
        const dia = tr.querySelector<HTMLElement>('[data-v="dia"]');
        if (dia) dia.innerHTML = variacionHtml(variacion(p, c, m.f), m.f);
      }
      if (alguno) {
        const hora = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
        estado.forEach((el) => {
          el.hidden = false;
          el.textContent = `Precios en vivo · última consulta ${hora}`;
        });
      }
      fallas = 0;
    } catch {
      fallas++;
    }
    clearTimeout(timer);
    timer = window.setTimeout(actualizar, 60_000 * Math.min(8, 2 ** fallas));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') actualizar();
  });
  actualizar();
}
