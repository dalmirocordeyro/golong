// Buscador (botón de la lupa, Ctrl+K o "/"): secciones, tickers e indicadores.
// Al elegir una especie se va a su página con "#TICKER": la fila se marca y se abre su gráfico.

type Entrada = [string, string, string, string]; // texto, aclaración, tipo, dirección

const dlg = document.querySelector<HTMLDialogElement>('[data-buscador]');
const input = dlg?.querySelector<HTMLInputElement>('input');
const lista = dlg?.querySelector<HTMLUListElement>('.buscador-r');
let indice: Promise<Entrada[]> | null = null;
let resultados: Entrada[] = [];
let sel = 0;

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function cargar() {
  indice ??= fetch('/data/buscar.json')
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => {
      indice = null;
      return [];
    });
  return indice;
}

function puntaje(e: Entrada, q: string): number {
  const t = norm(e[0]);
  const n = norm(e[1]);
  if (t === q) return 0;
  if (t.startsWith(q)) return 1;
  if (t.split(/[\s(·-]+/).some((w) => w.startsWith(q))) return 2;
  if (n.split(/[\s(·,-]+/).some((w) => w.startsWith(q))) return 3;
  if (t.includes(q) || n.includes(q)) return 4;
  return -1;
}

async function buscar() {
  if (!input || !lista) return;
  const q = norm(input.value.trim());
  if (!q) {
    resultados = [];
    lista.innerHTML = '';
    return;
  }
  const todo = await cargar();
  if (norm(input.value.trim()) !== q) return;
  resultados = todo
    .map((e) => [puntaje(e, q), e] as const)
    .filter(([p]) => p >= 0)
    .sort((a, b) => a[0] - b[0] || (a[1][2] === 'Sección' ? -1 : 0) - (b[1][2] === 'Sección' ? -1 : 0) || a[1][0].length - b[1][0].length)
    .slice(0, 30)
    .map(([, e]) => e);
  sel = 0;
  pintar();
}

function pintar() {
  if (!lista) return;
  if (!resultados.length) {
    lista.innerHTML = `<li class="vacio">Sin resultados.</li>`;
    return;
  }
  lista.innerHTML = resultados
    .map(
      (e, i) =>
        `<li role="option" id="br-${i}" aria-selected="${i === sel}"><a href="${esc(e[3])}"><span class="t">${esc(e[0])}</span><span class="n">${esc(e[1])}</span><span class="g">${esc(e[2])}</span></a></li>`,
    )
    .join('');
  input?.setAttribute('aria-activedescendant', `br-${sel}`);
}

function mover(d: number) {
  if (!resultados.length || !lista) return;
  sel = (sel + d + resultados.length) % resultados.length;
  lista.querySelectorAll('[role="option"]').forEach((li, i) => li.setAttribute('aria-selected', String(i === sel)));
  lista.children[sel]?.scrollIntoView({ block: 'nearest' });
  input?.setAttribute('aria-activedescendant', `br-${sel}`);
}

function ir(u: string) {
  dlg?.close();
  const url = new URL(u, location.href);
  if (url.pathname.replace(/\.html$/, '') === location.pathname.replace(/\.html$/, '') && url.hash) {
    history.replaceState(null, '', url.hash);
    irAFila(decodeURIComponent(url.hash.slice(1)));
  } else location.href = url.href;
}

function abrir() {
  if (!dlg || !input) return;
  if (!dlg.open) dlg.showModal();
  input.select();
  cargar();
}

document.querySelectorAll('[data-buscar]').forEach((b) => b.addEventListener('click', abrir));
document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  const escribiendo = t.closest('input, textarea, select, [contenteditable="true"]');
  if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !escribiendo)) {
    e.preventDefault();
    abrir();
  }
});
input?.addEventListener('input', buscar);
input?.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') mover(1);
  else if (e.key === 'ArrowUp') mover(-1);
  else if (e.key === 'Enter') {
    e.preventDefault();
    const r = resultados[sel];
    if (r) ir(r[3]);
    return;
  } else return;
  e.preventDefault();
});
lista?.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('a');
  if (!a) return;
  e.preventDefault();
  ir(a.getAttribute('href')!);
});
dlg?.addEventListener('click', (e) => {
  if (e.target === dlg) dlg.close();
});

/** Lleva a la fila con esa clave (ticker o indicador), la marca y abre su gráfico si tiene. */
export function irAFila(clave: string) {
  if (!clave) return;
  const css = `tr[data-key="${CSS.escape(clave)}"], tr[data-ind="${CSS.escape(clave)}"]`;
  const tr = document.querySelector<HTMLTableRowElement>(css);
  if (!tr) return;
  tr.scrollIntoView({ block: 'center' });
  tr.classList.remove('buscada');
  void tr.offsetWidth;
  tr.classList.add('buscada');
  const abierta = tr.classList.contains('open') || tr.getAttribute('aria-expanded') === 'true';
  if (!abierta && (tr.classList.contains('has-hist') || tr.hasAttribute('data-ind'))) tr.click();
}

function desdeHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h && h !== 'contenido') irAFila(h);
}
// Espera a que las tablas activen sus gráficos.
if (document.readyState === 'complete') setTimeout(desdeHash, 300);
else addEventListener('load', () => setTimeout(desdeHash, 300));
addEventListener('hashchange', desdeHash);
