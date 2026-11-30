// Mapa de la guerra en Ucrania: el de Wikimedia Commons ("2022 Russian invasion of Ukraine.svg"),
// que mantienen editores de Wikipedia con licencia CC BY-SA 4.0, en su versión en castellano.
// Se descarga en las actualizaciones del sitio (copia de 6 horas) y se sirve desde el propio sitio.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchBytes, fetchJSON } from './upstream';

const DIR = process.env.MOCK_UPSTREAM ? '.cache/yahoo-mock/ind' : '.cache/yahoo/ind';
const ARCHIVO = '2022_Russian_invasion_of_Ukraine.svg';
const ANCHO = 1280;
// Wikimedia pide identificarse con un contacto.
const UA = { 'user-agent': 'DolarAhora/1.0 (https://dolarahora.com.ar)' };

export interface MapaUcrania {
  /** Última edición del mapa en Commons (aaaa-mm-dd) */
  fecha: string;
  autor: string;
  licencia: string;
  licenciaUrl: string;
  pagina: string;
  ancho: number;
  alto: number;
  tipo: 'webp' | 'png';
}

const limpiar = (html = '') => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();

async function descargar(): Promise<{ meta: MapaUcrania; bytes: Uint8Array }> {
  const api = `https://commons.wikimedia.org/w/api.php?action=query&titles=File:${ARCHIVO}&prop=imageinfo&iiprop=timestamp|url|size|extmetadata&format=json&formatversion=2`;
  const j = await fetchJSON<{ query?: { pages?: { imageinfo?: { timestamp: string; url: string; descriptionurl: string; width: number; height: number; extmetadata?: Record<string, { value: string }> }[] }[] } }>(api, {
    timeoutMs: 20000,
    retries: 1,
    headers: UA,
  });
  const ii = j.query?.pages?.[0]?.imageinfo?.[0];
  if (!ii?.url) throw new Error('Commons: sin datos del archivo');
  const m = ii.extmetadata ?? {};
  // Miniatura en PNG con los textos en castellano: /thumb/a/ab/ARCHIVO/langes-1280px-ARCHIVO.png
  const u = new URL(ii.url);
  const thumb = `${u.origin}${u.pathname.replace('/commons/', '/commons/thumb/')}/langes-${ANCHO}px-${ARCHIVO}.png`;
  let bytes = await fetchBytes(thumb, { timeoutMs: 30000, retries: 1, headers: UA });
  let tipo: 'webp' | 'png' = 'png';
  try {
    const { default: sharp } = await import('sharp');
    bytes = new Uint8Array(await sharp(bytes).webp({ quality: 82 }).toBuffer());
    tipo = 'webp';
  } catch {
    // Sin sharp se sirve el PNG tal cual.
  }
  return {
    bytes,
    meta: {
      fecha: ii.timestamp.slice(0, 10),
      autor: limpiar(m.Artist?.value) || 'colaboradores de Wikimedia Commons',
      licencia: limpiar(m.LicenseShortName?.value) || 'CC BY-SA 4.0',
      licenciaUrl: limpiar(m.LicenseUrl?.value) || 'https://creativecommons.org/licenses/by-sa/4.0/',
      pagina: ii.descriptionurl,
      ancho: ANCHO,
      alto: Math.round((ANCHO * ii.height) / ii.width),
      tipo,
    },
  };
}

let memo: Promise<{ meta: MapaUcrania; bytes: Uint8Array } | null> | null = null;

export function getMapaUcrania() {
  memo ??= (async () => {
    await mkdir(DIR, { recursive: true });
    const fMeta = join(DIR, 'ucrania.json');
    const fImg = join(DIR, 'ucrania.img');
    let guardado: { at: string; meta: MapaUcrania } | null = null;
    try {
      guardado = JSON.parse(await readFile(fMeta, 'utf8'));
    } catch {
      guardado = null;
    }
    if (guardado && Date.now() - Date.parse(guardado.at) < 6 * 3600e3) {
      try {
        return { meta: guardado.meta, bytes: new Uint8Array(await readFile(fImg)) };
      } catch {
        /* se vuelve a descargar */
      }
    }
    try {
      const r = await descargar();
      await writeFile(fImg, r.bytes);
      await writeFile(fMeta, JSON.stringify({ at: new Date().toISOString(), meta: r.meta }));
      console.log(`[ucrania] mapa de Commons del ${r.meta.fecha} (${r.meta.tipo}, ${Math.round(r.bytes.length / 1024)} KB)`);
      return r;
    } catch (e) {
      console.warn(`[ucrania] ${(e as Error).message}; uso la copia guardada si hay.`);
      if (!guardado) return null;
      try {
        return { meta: guardado.meta, bytes: new Uint8Array(await readFile(fImg)) };
      } catch {
        return null;
      }
    }
  })();
  return memo;
}
