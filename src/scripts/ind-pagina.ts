// Páginas armadas con tablas de indicadores (bolsas, monedas, tasas, energía): gráfico al tocar una
// fila, precios en vivo y, en las bolsas, si cada mercado está abierto ahora.
import { detalleHistoria, initComparar, initFilas, initVivo, leerJson, type Meta } from './indicadores-ui';

const meta = leerJson<Record<string, Meta>>('ind-meta', {});
initFilas((id) => detalleHistoria(id, meta[id]));
initVivo(meta);
if (document.querySelector('[data-comparar]')) initComparar(meta);

const DIAS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function abierto(tz: string, horas: string, ahora = new Date()): boolean {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ahora).map((x) => [x.type, x.value]),
  );
  const dia = DIAS.indexOf(p.weekday);
  const min = Number(p.hour) * 60 + Number(p.minute);
  const [a, c] = horas.split('-').map((h) => h.split(':').map(Number)).map(([h, m]) => h * 60 + m);
  return dia >= 1 && dia <= 5 && min >= a && min < c;
}
function horarios() {
  document.querySelectorAll<HTMLElement>('.mkt[data-tz]').forEach((el) => {
    const si = abierto(el.dataset.tz!, el.dataset.h!);
    el.hidden = false;
    el.dataset.state = si ? 'open' : 'closed';
    el.textContent = si ? 'Abierta' : 'Cerrada';
    el.title = `Horario local: ${el.dataset.h} (no contempla feriados)`;
  });
}
horarios();
setInterval(horarios, 60_000);
