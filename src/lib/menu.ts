// Menú del sitio: grupos con submenú en la compu y un cajón desplegable en el celular.
// Para sumar una página, agregala en el grupo que corresponda. Un grupo con un solo
// link se muestra como link directo.

export interface ItemMenu {
  href: string;
  label: string;
}
export interface GrupoMenu {
  id: string;
  label: string;
  items: ItemMenu[];
}

export const MENU: GrupoMenu[] = [
  {
    id: 'dolar',
    label: 'Dólar',
    items: [
      { href: '/dolar', label: 'Todos los dólares' },
      { href: '/dolar/blue', label: 'Dólar blue' },
      { href: '/dolar/oficial', label: 'Dólar oficial' },
      { href: '/dolar/mep', label: 'Dólar MEP' },
      { href: '/dolar/ccl', label: 'Dólar CCL' },
      { href: '/dolar/tarjeta', label: 'Dólar tarjeta' },
      { href: '/dolar/cripto', label: 'Dólar cripto' },
      { href: '/dolar/mayorista', label: 'Dólar mayorista' },
      { href: '/brecha', label: 'Brecha cambiaria' },
      { href: '/dolar-futuro', label: 'Dólar futuro' },
      { href: '/monedas', label: 'Otras monedas' },
    ],
  },
  {
    id: 'mercados',
    label: 'Mercados',
    items: [
      { href: '/acciones', label: 'Acciones' },
      { href: '/cedears', label: 'CEDEARs' },
      { href: '/adrs', label: 'ADRs' },
      { href: '/obligaciones-negociables', label: 'Obligaciones negociables' },
    ],
  },
  {
    id: 'bonos',
    label: 'Bonos y tasas',
    items: [
      { href: '/bonos', label: 'Bonos' },
      { href: '/letras', label: 'Letras y tasa fija' },
      { href: '/cauciones', label: 'Cauciones' },
      { href: '/riesgo-pais', label: 'Riesgo país' },
    ],
  },
  {
    id: 'economia',
    label: 'Economía',
    items: [
      { href: '/inflacion', label: 'Inflación' },
      { href: '/bcra', label: 'Datos BCRA' },
      { href: '/calendario', label: 'Calendario económico' },
    ],
  },
  {
    id: 'agro',
    label: 'Agro y energía',
    items: [
      { href: '/agro', label: '🐄\u2009Kilo Vivo y Agro' },
      { href: '/energia-mineria', label: '\u26CF\uFE0F Energía y minería' },
    ],
  },
  {
    id: 'mundo',
    label: 'Mundo',
    items: [
      { href: '/indicadores', label: '🌎 Indicadores globales' },
      { href: '/bolsas', label: 'Bolsas del mundo' },
      { href: '/monedas#mundo', label: 'Monedas del mundo' },
      { href: '/tasas', label: 'Tasas y bancos centrales' },
      { href: '/conflictos', label: '🔥 Conflictos' },
      { href: '/ram-chips', label: '💾 RAM y Chips' },
      { href: '/cripto', label: 'Cripto' },
    ],
  },
  {
    id: 'herramientas',
    label: 'Herramientas',
    items: [
      { href: '/herramientas/carry-trade', label: 'Carry trade' },
      { href: '/herramientas/calculadora-inflacion', label: 'Calculadora de inflación' },
      { href: '/herramientas/conversor', label: 'Conversor de monedas' },
    ],
  },
];

/** Ruta sin ".html" ni barra final. */
export const rutaLimpia = (p: string) => p.replace(/\.html$/, '').replace(/\/(index)?$/, '') || '/';

export const itemActivo = (href: string, path: string) =>
  href === '/dolar' ? path === '/dolar' : path === href;

export const grupoActivo = (g: GrupoMenu, path: string) => g.items.some((i) => itemActivo(i.href, path));
