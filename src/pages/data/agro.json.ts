// Última copia buena de hacienda, historia del INMAG/IGMAG y pizarra de granos.
// La usa la próxima actualización del sitio si el Mercado Agroganadero o la Bolsa de Rosario no responden.
import { getAgro } from '../../lib/agro';

export async function GET() {
  const { hacienda, inmag, igmag, pizarra } = await getAgro();
  return new Response(JSON.stringify({ generado: new Date().toISOString(), hacienda, inmag, igmag, pizarra }), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
