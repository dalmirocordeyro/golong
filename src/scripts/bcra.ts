// Datos BCRA en vivo: cada 15 minutos, mientras la página está visible, pide a /api/bcra (ver worker/index.js)
// los dos últimos valores de cada variable y actualiza las filas y los recuadros si hay un dato más nuevo.
import { VARIABLES_BCRA, fechaBcra, valorBcra, variacionBcra } from '../lib/bcra-fmt';
import { diaCorto } from '../lib/agro-html';
import { refreshTimes } from './relative-time';

const elementos = [...document.querySelectorAll<HTMLElement>('[data-bcra-id]')];
const ids = [...new Set(elementos.map((el) => el.dataset.bcraId!))];
const defs = new Map(VARIABLES_BCRA.map((d) => [String(d.id), d]));

async function actualizar() {
  const r = await fetch(`/api/bcra?ids=${ids.join(',')}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  const d: { t: number; v: Record<string, [string, number][]> } = await r.json();
  if (!Object.keys(d.v ?? {}).length) throw new Error('sin datos');
  for (const el of elementos) {
    const def = defs.get(el.dataset.bcraId!);
    const [ultimo, anterior] = d.v[el.dataset.bcraId!] ?? [];
    if (!def || !ultimo || ultimo[0] <= (el.dataset.fecha ?? '')) continue;
    el.dataset.fecha = ultimo[0];
    const celda = (c: string) => el.querySelector<HTMLElement>(`[data-c="${c}"]`);
    const u = celda('ultimo');
    if (u) {
      u.innerHTML = valorBcra(ultimo[1], def.fmt);
      u.dataset.liveFlash = 'up';
      setTimeout(() => delete u.dataset.liveFlash, 1400);
    }
    const f = celda('fecha');
    if (f) f.textContent = fechaBcra(ultimo[0], def.mensual);
    const v = celda('dia');
    if (v) v.innerHTML = variacionBcra(ultimo[1], anterior?.[1], def);
    const estado = document.querySelector<HTMLElement>('[data-bcra-ultimo]');
    const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    if (estado && !def.mensual && ultimo[0] <= hoy && ultimo[0] > (estado.dataset.bcraUltimo ?? '')) {
      estado.dataset.bcraUltimo = ultimo[0];
      estado.textContent = diaCorto(ultimo[0]);
    }
  }
  if (d.t) {
    const iso = new Date(d.t).toISOString();
    document.querySelectorAll<HTMLTimeElement>('time[data-live="bcra"]').forEach((el) => (el.dateTime = iso));
    refreshTimes();
  }
}

if (ids.length) {
  let timer: number | undefined;
  let fallas = 0;
  const correr = async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      await actualizar();
      fallas = 0;
    } catch {
      fallas++;
    }
    clearTimeout(timer);
    timer = window.setTimeout(correr, 900_000 * Math.min(4, 2 ** fallas));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') correr();
  });
  correr();
}
