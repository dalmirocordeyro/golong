// Índice del buscador: secciones del sitio, especies de cada tabla e indicadores.
// Cada entrada: [texto principal, aclaración, tipo, dirección]. La dirección lleva
// "#CLAVE" cuando apunta a una fila: la página la busca, la marca y abre su gráfico.
import { getSiteData } from '../../lib/data';
import { getIndicadores, type Grupo } from '../../lib/indicadores';
import { VARIABLES_BCRA } from '../../lib/bcra-fmt';
import { MENU } from '../../lib/menu';
import { STOCK_NAMES, ADR_NAMES, ETF_INFO, CEDEAR_NAMES } from '../../content/names';
import { BOND_NAMES } from '../../lib/sources';
import { nombrePesos } from '../../lib/pesos';
import { emisorOn } from '../../content/ons';
import { getMundo } from '../../lib/mundo';
import { getEnergia } from '../../lib/energia';
import { PRODUCTOS } from '../../lib/surtidor';

type Entrada = [string, string, string, string];

const PAGINA_GRUPO: Record<Grupo, string> = {
  macro: '/indicadores',
  indices: '/indicadores',
  materias: '/indicadores',
  guerra: '/conflictos',
  riesgo: '/conflictos',
  chips: '/ram-chips',
  'chips-precios': '/ram-chips',
  agro: '/agro',
  monedas: '/monedas',
  bolsas: '/bolsas',
  tasas: '/tasas',
  energia: '/energia-mineria',
};

export async function GET() {
  const data = await getSiteData();
  const out: Entrada[] = [];
  const vistos = new Set<string>();
  const sumar = (e: Entrada) => {
    const k = `${e[0]}|${e[3]}`;
    if (vistos.has(k)) return;
    vistos.add(k);
    out.push(e);
  };

  for (const g of MENU) for (const i of g.items) sumar([i.label.replace(/^\P{L}+/u, '').trim(), g.label, 'Sección', i.href]);

  for (const s of data.stocks) sumar([s.symbol, STOCK_NAMES[s.symbol] ?? '', 'Acción', `/acciones#${s.symbol}`]);
  for (const b of data.bonds) sumar([b.symbol, b.nombre, 'Bono', `/bonos#${b.symbol}`]);
  for (const b of data.bondsPesos) sumar([b.symbol, BOND_NAMES[b.symbol] ?? '', 'Bono en pesos', `/bonos#${b.symbol}`]);
  for (const c of data.cedears) sumar([c.symbol, ETF_INFO[c.symbol]?.[0] ?? CEDEAR_NAMES[c.symbol] ?? '', 'CEDEAR', `/cedears#${c.symbol}`]);
  for (const a of data.adrs) sumar([a.symbol, ADR_NAMES[a.symbol] ?? '', 'ADR', `/adrs#${a.symbol}`]);
  for (const l of data.letras) sumar([l.ticker, l.tipo, 'Letra', `/letras#${l.ticker}`]);
  for (const q of data.pesos ?? []) sumar([q.symbol, nombrePesos(q.symbol), 'Título en pesos', `/letras#${q.symbol}`]);

  const { items } = await getIndicadores();
  for (const i of items) {
    const u = PAGINA_GRUPO[i.grupo];
    if (u) sumar([i.nombre, i.detalle, 'Indicador', `${u}#${i.id}`]);
  }
  for (const v of VARIABLES_BCRA) sumar([v.nombre, v.detalle, 'BCRA', `/bcra#bcra-${v.id}`]);
  for (const o of data.ons ?? []) sumar([o.symbol.replace(/D$/, ''), emisorOn(o.symbol), 'Obligación negociable', `/obligaciones-negociables#${o.symbol}`]);
  const { mensuales } = await getEnergia();
  for (const i of mensuales) sumar([i.nombre, i.detalle, 'Indicador', `/energia-mineria#${i.id}`]);
  for (const p of PRODUCTOS) sumar([`${p.nombre} en surtidor`, 'Precio por provincia', 'Combustible', '/energia-mineria#combustibles']);
  const { monedas } = await getMundo();
  for (const m of monedas) sumar([m.nombre, `${m.codigo} en pesos`, 'Moneda', `/monedas#${m.id}`]);

  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json; charset=utf-8' } });
}
