// Favoritos: una estrella en cada fila de las tablas de mercado y "Mi panel" en la portada.
// Se guardan en este navegador (localStorage), sin cuentas. Los precios de Mi panel los
// actualiza scripts/mercado.ts igual que en las tablas (por eso este módulo corre antes).

interface Fav {
  /** clave de la fila (ticker) */
  k: string;
  /** texto que acompaña al ticker */
  n: string;
  /** página de origen */
  u: string;
  /** panel(es) de data912 */
  p: string;
  /** dato del precio para scripts/mercado.ts, su formato y el último valor visto */
  pm: string;
  pf: string;
  pv: string;
  /** dato de la variación y su último valor visto (HTML) */
  cm: string;
  cv: string;
}

const CLAVE = 'mi-panel';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function leer(): Fav[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) || '[]');
    return Array.isArray(v) ? v.filter((f) => f && f.k && f.u) : [];
  } catch {
    return [];
  }
}
function guardar(l: Fav[]) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(l));
  } catch {}
}
const id = (f: Pick<Fav, 'k' | 'u'>) => `${f.u}#${f.k}`;

const ESTRELLA = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 16.6l-5.3 2.9 1.1-5.9-4.4-4.1 6-.8z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';

function boton(activo: boolean, k: string) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'fav';
  b.innerHTML = ESTRELLA;
  marcar(b, activo, k);
  return b;
}
function marcar(b: HTMLButtonElement, activo: boolean, k: string) {
  b.setAttribute('aria-pressed', String(activo));
  b.setAttribute('aria-label', activo ? `Quitar ${k} de Mi panel` : `Agregar ${k} a Mi panel`);
  b.title = activo ? 'Quitar de Mi panel' : 'Agregar a Mi panel';
}

/** Datos de la fila para guardarla como favorita. */
function desdeFila(tr: HTMLTableRowElement, table: HTMLTableElement): Fav | null {
  const k = tr.dataset.key;
  if (!k) return null;
  const precio = [...tr.querySelectorAll<HTMLElement>('td[data-m]')].find((td) => td.dataset.mf === 'ars' || td.dataset.mf === 'usd');
  const varia = tr.querySelector<HTMLElement>('td[data-m][data-mf="pct"]');
  if (!precio) return null;
  const small = tr.cells[0]?.querySelector('small');
  return {
    k,
    n: small?.textContent?.trim() ?? '',
    u: location.pathname.replace(/\.html$/, ''),
    p: table.dataset.mercado || '',
    pm: precio.dataset.m!,
    pf: precio.dataset.mf!,
    pv: precio.textContent?.trim() ?? '',
    cm: varia?.dataset.m ?? '',
    cv: varia?.innerHTML ?? '',
  };
}

// Estrellas en las tablas de mercado
const favs = leer();
const activos = new Set(favs.map(id));
for (const table of document.querySelectorAll<HTMLTableElement>('table[data-mercado]:not([data-mi-panel-tabla])')) {
  for (const tr of table.tBodies[0]?.rows ?? []) {
    const k = tr.dataset.key;
    const th = tr.cells[0];
    if (!k || !th || !tr.querySelector('td[data-m]')) continue;
    const u = location.pathname.replace(/\.html$/, '');
    const b = boton(activos.has(`${u}#${k}`), k);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const l = leer();
      const i = l.findIndex((f) => id(f) === `${u}#${k}`);
      if (i >= 0) l.splice(i, 1);
      else {
        const f = desdeFila(tr, table);
        if (f) l.push(f);
      }
      guardar(l);
      marcar(b, i < 0, k);
    });
    b.addEventListener('keydown', (e) => e.stopPropagation());
    th.classList.add('con-fav');
    th.prepend(b);
  }
}

// Mi panel (portada)
const panel = document.querySelector<HTMLElement>('[data-mi-panel]');
function pintarPanel() {
  if (!panel) return;
  const l = leer();
  const tabla = panel.querySelector<HTMLTableElement>('table')!;
  panel.hidden = !l.length;
  tabla.dataset.mercado = [...new Set(l.flatMap((f) => f.p.split(',')).filter(Boolean))].join(',');
  tabla.tBodies[0].innerHTML = l
    .map(
      (f) => `<tr data-key="${esc(f.k)}">
        <th scope="row"><a class="sym" href="${esc(f.u)}#${esc(f.k)}">${esc(f.k)}<small>${esc(f.n)}</small></a></th>
        <td data-m="${esc(f.pm)}" data-mf="${esc(f.pf)}">${esc(f.pv)}</td>
        <td ${f.cm ? `data-m="${esc(f.cm)}" data-mf="pct"` : ''}>${f.cv}</td>
        <td class="fav-q"><button type="button" class="fav" aria-pressed="true" aria-label="Quitar ${esc(f.k)} de Mi panel" title="Quitar de Mi panel" data-quitar="${esc(id(f))}">${ESTRELLA}</button></td>
      </tr>`,
    )
    .join('');
}
if (panel) {
  pintarPanel();
  panel.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-quitar]');
    if (!b) return;
    guardar(leer().filter((f) => id(f) !== b.dataset.quitar));
    b.closest('tr')?.remove();
    panel.hidden = !leer().length;
  });
}
