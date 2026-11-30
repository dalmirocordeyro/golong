// Mapa de la guerra en Ucrania (Wikimedia Commons), servido desde el sitio. Ver lib/ucrania.ts.
import type { GetStaticPaths } from 'astro';
import { getMapaUcrania } from '../../lib/ucrania';

export const getStaticPaths: GetStaticPaths = async () => {
  const m = await getMapaUcrania();
  return m ? [{ params: { archivo: `ucrania.${m.meta.tipo}` }, props: { bytes: m.bytes, tipo: m.meta.tipo } }] : [];
};

export function GET({ props }: { props: { bytes: Uint8Array; tipo: 'webp' | 'png' } }) {
  return new Response(props.bytes as unknown as BodyInit, { headers: { 'content-type': `image/${props.tipo}` } });
}
