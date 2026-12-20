// Acceso a las APIs externas durante el build (Node).
// MOCK_UPSTREAM=http://localhost:4599 redirige todo al servidor de pruebas (dev/mock-server.mjs).

const MOCK = process.env.MOCK_UPSTREAM?.replace(/\/$/, '');
const UA = 'dolarahora-build/1.0 (+https://github.com)';

function resolve(url: string): string {
  if (!MOCK) return url;
  const u = new URL(url);
  return `${MOCK}/${u.host}${u.pathname}${u.search}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface FetchOpts { timeoutMs?: number; retries?: number; headers?: Record<string, string>; method?: string; body?: string }

export function fetchJSON<T = unknown>(url: string, opts: FetchOpts = {}): Promise<T> {
  return request(url, opts, 'application/json', (res) => res.json() as Promise<T>);
}

/** Igual que fetchJSON, para archivos binarios (planillas de Excel). */
export function fetchBytes(url: string, opts: FetchOpts = {}): Promise<Uint8Array> {
  return request(url, opts, '*/*', async (res) => new Uint8Array(await res.arrayBuffer()));
}

/** Igual que fetchJSON, para respuestas de texto (CSV). */
export async function fetchText(url: string, opts: FetchOpts = {}): Promise<string> {
  const leer = (res: Response) => res.text();
  try {
    return await request(url, opts, 'text/csv, text/plain, */*', leer);
  } catch (e) {
    const alt = MOCK ? null : desvio(url);
    if (!alt) throw e;
    console.warn(`[upstream] ${(e as Error).message}; pruebo por el Worker del sitio.`);
    return request(alt, { ...opts, retries: 1 }, 'text/csv, text/plain, */*', leer);
  }
}

/**
 * FRED rechaza los pedidos que salen de GitHub desde diciembre de 2026: si el pedido directo falla,
 * se hace a través del Worker del sitio (/api/fred, ver worker/index.js), que sale desde Cloudflare.
 */
function desvio(url: string): string | null {
  const m = url.match(/^https:\/\/fred\.stlouisfed\.org\/graph\/fredgraph\.csv\?(.*)$/);
  return m ? `${(process.env.SITE_URL || 'https://dolarahora.com.ar').replace(/\/$/, '')}/api/fred?${m[1]}` : null;
}

async function request<T>(url: string, { timeoutMs = 20000, retries = 2, headers = {}, method = 'GET', body }: FetchOpts, accept: string, read: (res: Response) => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(resolve(url), { method, body, signal: ctrl.signal, headers: { 'user-agent': UA, accept, ...headers } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await read(res);
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await sleep(800 * (attempt + 1));
    } finally {
      clearTimeout(t);
    }
  }
  const safeUrl = url.replace(/(api_key=)[^&]+/gi, '$1***');
  throw new Error(`No se pudo obtener ${safeUrl}: ${(lastErr as Error)?.message ?? lastErr}`);
}
