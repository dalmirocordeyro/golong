// Historia de cada indicador (diaria o mensual). Las páginas la piden al tocar una fila o al comparar.
import type { GetStaticPaths } from 'astro';
import { getIndicadores, type Indicador } from '../../../lib/indicadores';
import { getChips } from '../../../lib/chips';

export const getStaticPaths: GetStaticPaths = async () => {
  const [{ items }, { precios }] = await Promise.all([getIndicadores(), getChips()]);
  return [...items, ...precios].map((i) => ({ params: { id: i.id }, props: { i } }));
};

export function GET({ props }: { props: { i: Indicador } }) {
  const { id, nombre, format, fecha, points } = props.i;
  return new Response(JSON.stringify({ id, nombre, format, fecha, points }), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
