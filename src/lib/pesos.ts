// Títulos públicos en pesos: a qué familia pertenece cada ticker y un nombre corto.
// Sin dependencias del navegador ni de Node.
import { vtoDesdeTicker } from './bonos-calc';

export type ClasePesos = 'cer' | 'dl' | 'tamar';

/** Vencimientos que no se pueden leer del ticker. */
export const VTO_PESOS: Record<string, string> = {
  TZV27: '2027-06-30',
  TZV28: '2028-06-30',
  TZX27: '2027-06-30',
  TZX28: '2028-06-30',
  TZXY7: '2027-05-31',
  TZXS7: '2027-09-30',
};

export function clasePesos(t: string): ClasePesos | null {
  if (/^D\d{2}[EFMAYJLGSOND]\d$/.test(t) || /^TZV[A-Z0-9]{2}$/.test(t)) return 'dl';
  if (/^X\d{2}[EFMAYJLGSOND]\d$/.test(t) || /^TZX[A-Z0-9]{1,2}$/.test(t) || /^TX\d{2}$/.test(t) || /^TXM[A-Z0-9]{2}$/.test(t) || ['DICP', 'PARP', 'CUAP'].includes(t)) return 'cer';
  if (/^M\d{2}[EFMAYJLGSOND]\d$/.test(t) || /^(TTM|TTD|TTS|TTJ|TMF|TMG|TML|TMV)[A-Z0-9]{2}$/.test(t)) return 'tamar';
  return null;
}

const NOMBRES: Record<string, string> = {
  TX26: 'Boncer 2026', TX28: 'Boncer 2028', TX31: 'Boncer 2031', DICP: 'Discount en pesos', PARP: 'Par en pesos', CUAP: 'Cuasipar',
};

export function vtoPesos(t: string): string | null {
  return VTO_PESOS[t] ?? (/^[DXM]\d{2}[A-Z]\d$/.test(t) ? vtoDesdeTicker(t) : null);
}

export function nombrePesos(t: string): string {
  if (NOMBRES[t]) return NOMBRES[t];
  const c = clasePesos(t);
  if (c === 'dl') return /^D/.test(t) ? 'Letra dólar linked' : 'Bono dólar linked';
  if (c === 'cer') return /^X/.test(t) ? 'Lecer' : 'Boncer';
  if (c === 'tamar') return /^M/.test(t) ? 'Letra TAMAR' : 'Bono TAMAR o dual';
  return '';
}
