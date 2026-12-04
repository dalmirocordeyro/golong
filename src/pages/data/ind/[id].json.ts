// Historia de cada indicador (diaria o mensual). Las páginas la piden al tocar una fila o al comparar.
// Incluye las variables del BCRA (bcra-<id>); las de millones de pesos van en billones.
import type { GetStaticPaths } from 'astro';
import { getIndicadores } from '../../../lib/indicadores';
import { getChips } from '../../../lib/chips';
import { getBcraDatos } from '../../../lib/bcra-datos';
import type { ValueFormat } from '../../../lib/chart';
import type { Point } from '../../../lib/types';

interface Serie { id: string; nombre: string; format: ValueFormat; fecha: string; points: Point[] }

export const getStaticPaths: GetStaticPaths = async () => {
  const [{ items }, { precios }, bcra] = await Promise.all([getIndicadores(), getChips(), getBcraDatos()]);
  const series: Serie[] = [
    ...[...items, ...precios].map(({ id, nombre, format, fecha, points }) => ({ id, nombre, format, fecha, points })),
    ...bcra.map((v) => ({
      id: `bcra-${v.id}`,
      nombre: v.nombre,
      format: (v.fmt === 'ars' ? 'ars' : v.fmt === 'pct' ? 'pct' : 'num') as ValueFormat,
      fecha: v.fecha,
      points: v.fmt === 'mars' ? v.points.map(([f, x]) => [f, Math.round(x / 1e3) / 1e3] as Point) : v.points,
    })),
  ];
  return series.map((i) => ({ params: { id: i.id }, props: { i } }));
};

export function GET({ props }: { props: { i: Serie } }) {
  const { id, nombre, format, fecha, points } = props.i;
  return new Response(JSON.stringify({ id, nombre, format, fecha, points }), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
