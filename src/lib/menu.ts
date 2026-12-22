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
      { href: '/monedas', label: 'Euro, real y otras monedas' },
      { href: '/herramientas/conversor', label: 'Conversor de monedas' },
    ],
  },
  {
    id: 'mercados',
    label: 'Mercados',
    items: [
      { href: '/acciones', label: 'Acciones' },
      { href: '/cedears', label: 'CEDEARs' },
      { href: '/adrs', label: 'ADRs' },
      { href: '/cripto', label: 'Cripto' },
    ],
  },
  {
    id: 'bonos',
    label: 'Bonos y tasas',
    items: [
      { href: '/bonos', label: 'Bonos' },
      { href: '/letras', label: 'Letras y tasa fija' },
      { href: '/obligaciones-negociables', label: 'Obligaciones negociables' },
      { href: '/cauciones', label: 'Cauciones' },
      { href: '/riesgo-pais', label: 'Riesgo país' },
      { href: '/herramientas/carry-trade', label: 'Carry trade' },
    ],
  },
  {
    id: 'economia',
    label: 'Economía',
    items: [
      { href: '/inflacion', label: 'Inflación' },
      { href: '/que-rindio-mas', label: 'Qué le ganó a la inflación' },
      { href: '/herramientas/calculadora-inflacion', label: 'Calculadora de inflación' },
      { href: '/bcra', label: 'Datos BCRA' },
      { href: '/calendario', label: 'Calendario económico' },
    ],
  },
  {
    id: 'agro',
    label: 'Agro y energía',
    items: [
      { href: '/agro', label: 'Kilo Vivo y Agro' },
      { href: '/energia-mineria', label: 'Energía y minería' },
      { href: '/energia-mineria#combustibles', label: 'Nafta, gasoil y GNC' },
    ],
  },
  {
    id: 'mundo',
    label: 'Mundo',
    items: [
      { href: '/indicadores', label: 'Indicadores globales' },
      { href: '/bolsas', label: 'Bolsas del mundo' },
      { href: '/monedas#mundo', label: 'Monedas del mundo' },
      { href: '/tasas', label: 'Tasas y bancos centrales' },
      { href: '/conflictos', label: 'Conflictos' },
      { href: '/ram-chips', label: 'RAM y Chips' },
    ],
  },
];

export interface Destacado {
  href: string;
  icono: string;
  titulo: string;
  texto: string;
}

/** Secciones que se muestran aparte: en la portada, primeras en el cajón y en su propio submenú. */
export const DESTACADOS: Destacado[] = [
  { href: '/calendario', icono: '\u{1F4C5}', titulo: 'Calendario económico', texto: 'INDEC, Fed, BCE, pagos de bonos y vencimientos, en hora argentina' },
  { href: '/conflictos', icono: '\u{1F525}', titulo: 'Conflictos', texto: 'Riesgo geopolítico, rutas marítimas y precios que mueven las guerras' },
  { href: '/agro', icono: '\u{1F404}', titulo: 'Kilo Vivo y Agro', texto: 'Hacienda en Cañuelas y granos en Rosario y Chicago' },
  { href: '/riesgo-pais#en-perspectiva', icono: '\u{1F4C9}', titulo: 'Riesgo país', texto: 'Qué tan alto está comparado con todos los días desde 1999' },
  { href: '/que-rindio-mas', icono: '\u{1F3C6}', titulo: 'Qué le ganó a la inflación', texto: 'Plazo fijo, TAMAR, CER, dólar, S&P 500 y oro contra la inflación' },
  { href: '/bonos', icono: '\u{1F4C8}', titulo: 'Bonos', texto: 'TIR, duration, paridad y curva de los soberanos, en vivo' },
  { href: '/herramientas/carry-trade', icono: '\u{1F9EE}', titulo: 'Carry trade', texto: 'Rendimiento de cada letra y dólar MEP de equilibrio' },
  { href: '/ram-chips', icono: '\u{1F4BE}', titulo: 'RAM y Chips', texto: 'Precio de la memoria y acciones de los fabricantes' },
  { href: '/acciones', icono: '\u{1F4CA}', titulo: 'Merval', texto: 'El índice de la bolsa porteña y las acciones que lo forman' },
  { href: '/bolsas', icono: '\u{1F5FD}', titulo: 'S&P 500', texto: 'Las 500 empresas más grandes de EE.UU.' },
  { href: '/bolsas', icono: '\u{1F4BB}', titulo: 'Nasdaq', texto: 'El índice de las tecnológicas de EE.UU.' },
  { href: '/tasas', icono: '\u{1F4DC}', titulo: 'Bono a 10 años de EE.UU.', texto: 'Tasa del bono del Tesoro norteamericano, la referencia del mundo' },
];

/** Ruta sin ".html" ni barra final. */
export const rutaLimpia = (p: string) => p.replace(/\.html$/, '').replace(/\/(index)?$/, '') || '/';

export const itemActivo = (href: string, path: string) =>
  href === '/dolar' ? path === '/dolar' : path === href;

export const grupoActivo = (g: GrupoMenu, path: string) => g.items.some((i) => itemActivo(i.href, path));
