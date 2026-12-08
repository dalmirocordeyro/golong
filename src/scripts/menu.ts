// Menú: submenús en la compu (se abren al pasar el mouse o al tocar) y cajón en el celular.

const grupos = [...document.querySelectorAll<HTMLElement>('[data-menu-g]')];

function cerrarGrupos(salvo?: HTMLElement) {
  for (const g of grupos) {
    if (g === salvo) continue;
    g.classList.remove('open');
    g.querySelector('button')?.setAttribute('aria-expanded', 'false');
  }
}

for (const g of grupos) {
  const b = g.querySelector<HTMLButtonElement>('button')!;
  b.addEventListener('click', () => {
    const abrir = !g.classList.contains('open');
    cerrarGrupos(g);
    g.classList.toggle('open', abrir);
    b.setAttribute('aria-expanded', String(abrir));
  });
  // Con mouse, el submenú se abre al pasar por encima (CSS); al salir se cierra el que se abrió con clic.
  g.addEventListener('mouseleave', () => {
    if (matchMedia('(hover: hover)').matches) cerrarGrupos();
  });
  g.addEventListener('focusout', (e) => {
    if (!g.contains(e.relatedTarget as Node | null)) {
      g.classList.remove('open');
      b.setAttribute('aria-expanded', 'false');
    }
  });
}

document.addEventListener('click', (e) => {
  if (!(e.target as HTMLElement).closest('[data-menu-g]')) cerrarGrupos();
});

// Cajón del celular
const cajonBtn = document.querySelector<HTMLButtonElement>('[data-cajon-btn]');
const cajon = document.getElementById('cajon');

function cajonAbierto(abrir: boolean) {
  if (!cajon || !cajonBtn) return;
  cajon.hidden = !abrir;
  cajonBtn.setAttribute('aria-expanded', String(abrir));
  cajonBtn.setAttribute('aria-label', abrir ? 'Cerrar menú' : 'Menú');
  document.documentElement.classList.toggle('cajon-abierto', abrir);
}

cajonBtn?.addEventListener('click', () => cajonAbierto(!!cajon?.hidden));

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const abierto = grupos.find((g) => g.classList.contains('open'));
  if (abierto) {
    cerrarGrupos();
    abierto.querySelector('button')?.focus();
  }
  if (cajon && !cajon.hidden) {
    cajonAbierto(false);
    cajonBtn?.focus();
  }
});

// Si se agranda la ventana con el cajón abierto, se cierra.
matchMedia('(min-width: 1180px)').addEventListener('change', (m) => {
  if (m.matches) cajonAbierto(false);
});
