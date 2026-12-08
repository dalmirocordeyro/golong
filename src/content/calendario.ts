// Calendario económico: fechas oficiales que se publican con anticipación.
// Fuentes: INDEC (calendario de difusión 2.º semestre 2026 y 1.er semestre 2027), Reserva Federal
// (reuniones del FOMC 2026-2027, revisado el 12/11/2026), BCE (calendario operativo 2027) y BLS
// (inflación y empleo de EE.UU.). Los pagos de bonos y los vencimientos de letras se calculan solos.
// Cuando el INDEC publique el calendario del 2.º semestre de 2027, sumar esas fechas acá.

export interface Evento {
  fecha: string;
  /** Hora argentina, si se conoce */
  hora?: string;
  titulo: string;
  detalle?: string;
  zona: 'ar' | 'mundo';
}

/** Hora argentina de un horario local de otra ciudad (tiene en cuenta el horario de verano de allá). */
function horaAr(fecha: string, hora: string, tz: string): string {
  const [h, m] = hora.split(':').map(Number);
  const guess = Date.UTC(+fecha.slice(0, 4), +fecha.slice(5, 7) - 1, +fecha.slice(8, 10), h, m);
  const parte = (ms: number, zona: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zona, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  };
  const real = guess - (parte(guess, tz) - guess); // instante en que en `tz` son las `hora`
  const ar = new Date(parte(real, 'America/Argentina/Buenos_Aires'));
  return `${String(ar.getUTCHours()).padStart(2, '0')}:${String(ar.getUTCMinutes()).padStart(2, '0')}`;
}

const indec = (fecha: string, titulo: string, detalle: string): Evento => ({ fecha, hora: '16:00', titulo, detalle, zona: 'ar' });
const ipc = (fecha: string, mes: string) => indec(fecha, `Inflación de ${mes} (IPC)`, 'INDEC · también canasta básica alimentaria y total');
const emae = (fecha: string, mes: string) => indec(fecha, `Actividad económica de ${mes} (EMAE)`, 'INDEC');
const ica = (fecha: string, mes: string) => indec(fecha, `Comercio exterior de ${mes}`, 'INDEC · exportaciones, importaciones y saldo');
const salarios = (fecha: string, mes: string) => indec(fecha, `Índice de salarios de ${mes}`, 'INDEC');
const fed = (fecha: string, extra = ''): Evento => ({ fecha, hora: horaAr(fecha, '14:00', 'America/New_York'), titulo: 'Reserva Federal: decisión de tasas', detalle: `Reunión del FOMC${extra}`, zona: 'mundo' });
const bce = (fecha: string): Evento => ({ fecha, hora: horaAr(fecha, '14:15', 'Europe/Berlin'), titulo: 'Banco Central Europeo: decisión de tasas', zona: 'mundo' });
const cpi = (fecha: string, mes: string): Evento => ({ fecha, hora: horaAr(fecha, '08:30', 'America/New_York'), titulo: `Inflación de EE.UU. de ${mes} (CPI)`, detalle: 'Oficina de Estadísticas Laborales (BLS)', zona: 'mundo' });
const empleo = (fecha: string, mes: string): Evento => ({ fecha, hora: horaAr(fecha, '08:30', 'America/New_York'), titulo: `Empleo de EE.UU. de ${mes}`, detalle: 'Informe de empleo (nóminas no agrícolas y desempleo) · BLS', zona: 'mundo' });

export const EVENTOS: Evento[] = [
  // INDEC, diciembre de 2026
  ipc('2026-12-15', 'noviembre'),
  salarios('2026-12-16', 'octubre'),
  indec('2026-12-16', 'PIB del tercer trimestre', 'INDEC · informe de avance del nivel de actividad'),
  ica('2026-12-18', 'noviembre'),
  indec('2026-12-18', 'Desempleo del tercer trimestre', 'INDEC · mercado de trabajo (EPH)'),
  emae('2026-12-21', 'octubre'),
  // INDEC, primer semestre de 2027
  ipc('2027-01-14', 'diciembre'),
  ica('2027-01-20', 'diciembre'),
  salarios('2027-01-20', 'noviembre'),
  emae('2027-01-21', 'noviembre'),
  ipc('2027-02-12', 'enero'),
  salarios('2027-02-17', 'diciembre'),
  ica('2027-02-19', 'enero'),
  emae('2027-02-23', 'diciembre'),
  ipc('2027-03-12', 'febrero'),
  salarios('2027-03-16', 'enero'),
  indec('2027-03-18', 'PIB del cuarto trimestre de 2026', 'INDEC · informe de avance del nivel de actividad'),
  indec('2027-03-18', 'Desempleo del cuarto trimestre de 2026', 'INDEC · mercado de trabajo (EPH)'),
  ica('2027-03-19', 'febrero'),
  emae('2027-03-23', 'enero'),
  indec('2027-03-31', 'Pobreza del segundo semestre de 2026', 'INDEC · incidencia de la pobreza y la indigencia'),
  ipc('2027-04-15', 'marzo'),
  salarios('2027-04-16', 'febrero'),
  ica('2027-04-20', 'marzo'),
  emae('2027-04-22', 'febrero'),
  ipc('2027-05-13', 'abril'),
  salarios('2027-05-18', 'marzo'),
  ica('2027-05-19', 'abril'),
  emae('2027-05-20', 'marzo'),
  ipc('2027-06-11', 'mayo'),
  salarios('2027-06-18', 'abril'),
  ica('2027-06-22', 'mayo'),
  indec('2027-06-22', 'PIB del primer trimestre', 'INDEC · informe de avance del nivel de actividad'),
  indec('2027-06-24', 'Desempleo del primer trimestre', 'INDEC · mercado de trabajo (EPH)'),
  emae('2027-06-29', 'abril'),
  // Reserva Federal (la reunión del 26-27 de octubre de 2027 no tiene decisión de tasas)
  fed('2026-12-09'),
  fed('2027-01-27'),
  fed('2027-03-17'),
  fed('2027-04-28'),
  fed('2027-06-09'),
  fed('2027-07-28'),
  fed('2027-09-15'),
  { fecha: '2027-10-27', titulo: 'Reserva Federal: reunión sobre estrategia', detalle: 'Reunión del FOMC sin decisión de tasas', zona: 'mundo' },
  fed('2027-11-17'),
  // Banco Central Europeo
  bce('2026-12-17'),
  bce('2027-02-04'),
  bce('2027-03-18'),
  bce('2027-04-29'),
  bce('2027-06-10'),
  // EE.UU.: inflación y empleo
  cpi('2026-12-10', 'noviembre'),
  cpi('2027-01-13', 'diciembre'),
  empleo('2027-02-05', 'enero'),
  cpi('2027-02-11', 'enero'),
  cpi('2027-03-10', 'febrero'),
  empleo('2027-04-02', 'marzo'),
  cpi('2027-04-13', 'marzo'),
  empleo('2027-05-07', 'abril'),
  cpi('2027-05-12', 'abril'),
  empleo('2027-06-04', 'mayo'),
  empleo('2027-07-02', 'junio'),
  cpi('2027-07-14', 'junio'),
];
