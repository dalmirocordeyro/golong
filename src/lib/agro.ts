// Datos de la página Kilo Vivo y Agro (/agro), en el armado del sitio:
// - Hacienda: última rueda del Mercado Agroganadero de Cañuelas e historia de 5 años del INMAG e IGMAG.
// - Granos: pizarra de la Cámara Arbitral de Cereales de Rosario.
// - Chicago (granos y novillo de EE.UU.): Yahoo Finance, desde los indicadores (ver indicadores.ts).
// En el navegador, hacienda y pizarra se refrescan con /api/agro (ver worker/index.js).
// Si una fuente no responde se usa la copia guardada en .cache o, si no hay, la publicada en el sitio.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchBytes, fetchJSON, fetchText } from './upstream';
import { BCR_PIZARRA, hacienda, historiaMag, hoyAr, leerPizarra, sumarDias, type Grano, type Hacienda, type PedirMag } from './agro-fuentes';
import { getIndicadores, type Indicador } from './indicadores';
import type { Point } from './types';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/agro' : '.cache/yahoo/agro';
const PUBLICADOS = `${(process.env.SITE_URL || 'https://dolarahora.com.ar').replace(/\/$/, '')}/data/agro.json`;
const NAVEGADOR = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'accept-language': 'es-AR,es;q=0.9' };

/** Indicadores de Chicago que muestra la página, en este orden. */
export const CHICAGO = ['soja', 'maiz', 'trigo', 'harina-soja', 'aceite-soja', 'novillo-eeuu'];

export interface DatosAgro {
  hacienda: Hacienda | null;
  /** Historia diaria, $/kg vivo */
  inmag: Point[];
  igmag: Point[];
  pizarra: Grano[] | null;
  chicago: Indicador[];
}

const pedirMag: PedirMag = (url, cuerpo) =>
  fetchBytes(url, { method: 'POST', body: cuerpo, timeoutMs: 25000, retries: 2, headers: { ...NAVEGADOR, 'content-type': 'application/x-www-form-urlencoded' } });

async function guardada<T>(nombre: string): Promise<{ at: string; v: T } | null> {
  try {
    return JSON.parse(await readFile(join(DIR, `${nombre}.json`), 'utf8'));
  } catch {
    return null;
  }
}
const guardar = (nombre: string, v: unknown) => writeFile(join(DIR, `${nombre}.json`), JSON.stringify({ at: new Date().toISOString(), v }));

let publicados: Promise<Partial<DatosAgro> | null> | null = null;
const copiaPublicada = () => (publicados ??= fetchJSON<Partial<DatosAgro>>(PUBLICADOS, { timeoutMs: 15000, retries: 1 }).catch(() => null));

/** Descarga; si falla, la copia guardada; si no hay, la publicada en el sitio. */
async function conRespaldo<T>(nombre: string, fn: () => Promise<T>, publicada: (p: Partial<DatosAgro>) => T | null | undefined): Promise<T | null> {
  try {
    const v = await fn();
    await guardar(nombre, v);
    return v;
  } catch (e) {
    const g = await guardada<T>(nombre);
    console.warn(`[agro] ${nombre}: ${(e as Error).message}; ${g ? `uso la copia de ${g.at}` : 'busco la copia publicada'}.`);
    if (g) return g.v;
    const p = await copiaPublicada();
    return (p && publicada(p)) ?? null;
  }
}

/** La historia larga se baja como mucho cada 12 horas; los últimos días los completa la rueda. */
async function historia(): Promise<{ inmag: Point[]; igmag: Point[] } | null> {
  const g = await guardada<{ inmag: Point[]; igmag: Point[] }>('historia');
  if (g && Date.now() - Date.parse(g.at) < 12 * 3600e3) return g.v;
  return conRespaldo(
    'historia',
    async () => {
      const h = await historiaMag(pedirMag, sumarDias(hoyAr(), -1830));
      if (h.inmag.length < 100) throw new Error(`MAG: historia muy corta (${h.inmag.length})`);
      return h;
    },
    (p) => (p.inmag?.length ? { inmag: p.inmag, igmag: p.igmag ?? [] } : null),
  );
}

/** Agrega a la historia los últimos días leídos en la rueda. */
function completar(serie: Point[], dias: Hacienda['dias'] | undefined, k: 'inmag' | 'igmag'): Point[] {
  const m = new Map(serie);
  for (const d of dias ?? []) if (d[k] != null) m.set(d.fecha, d[k]!);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

let memo: Promise<DatosAgro> | null = null;

export function getAgro(): Promise<DatosAgro> {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const [rueda, hist, pizarra, { items }] = await Promise.all([
      conRespaldo('hacienda', () => hacienda(pedirMag), (p) => p.hacienda),
      historia(),
      conRespaldo('pizarra', async () => leerPizarra(await fetchText(BCR_PIZARRA, { timeoutMs: 20000, retries: 2, headers: NAVEGADOR })), (p) => p.pizarra),
      getIndicadores(),
    ]);
    const chicago = CHICAGO.map((id) => items.find((i) => i.id === id)).filter((i): i is Indicador => !!i);
    const inmag = completar(hist?.inmag ?? [], rueda?.dias, 'inmag');
    const igmag = completar(hist?.igmag ?? [], rueda?.dias, 'igmag');
    console.log(
      `[agro] hacienda: ${rueda ? `rueda del ${rueda.fecha}, INMAG ${rueda.inmag?.valor ?? '—'}` : 'sin datos'} · historia: ${inmag.length} días · pizarra: ${pizarra ? pizarra.map((g) => `${g.producto} ${g.ultimo ?? 'S/C'}`).join(', ') : 'sin datos'} · Chicago: ${chicago.length}/${CHICAGO.length}`,
    );
    return { hacienda: rueda, inmag, igmag, pizarra, chicago };
  })();
  return memo;
}
