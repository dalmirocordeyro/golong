// Última copia buena de los pasos marítimos. La usa la próxima actualización del sitio si PortWatch falla.
import { getPasos } from '../../lib/conflictos';

export async function GET() {
  const pasos = await getPasos();
  return new Response(JSON.stringify({ generado: new Date().toISOString(), pasos }), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
