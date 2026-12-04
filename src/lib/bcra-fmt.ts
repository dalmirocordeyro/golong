// Variables del BCRA que muestra la página /bcra y su formato. Lo usan el armado del sitio y el navegador
// (scripts/bcra.ts), así que solo depende de funciones de formato.
import { num, price } from './format';
import { variacionHtml } from './indicadores-fmt';

/** musd: millones de dólares · mars: millones de pesos · ars: pesos · pct: porcentaje · idx: índice o coeficiente */
export type FmtBcra = 'musd' | 'mars' | 'ars' | 'pct' | 'idx';

export interface DefBcra {
  id: number;
  nombre: string;
  /** Aclaración debajo del nombre */
  detalle: string;
  grupo: string;
  fmt: FmtBcra;
  mensual?: boolean;
  /** Flujo diario (compras de divisas): no tiene sentido la variación porcentual */
  flujo?: boolean;
}

export const VARIABLES_BCRA: DefBcra[] = [
  { id: 1, nombre: 'Reservas internacionales', detalle: 'Millones de dólares', grupo: 'Reservas y tipo de cambio', fmt: 'musd' },
  { id: 78, nombre: 'Compras netas de divisas', detalle: 'Millones de dólares por día; negativo = ventas', grupo: 'Reservas y tipo de cambio', fmt: 'musd', flujo: true },
  { id: 5, nombre: 'Dólar mayorista de referencia', detalle: 'Pesos por dólar', grupo: 'Reservas y tipo de cambio', fmt: 'ars' },
  { id: 4, nombre: 'Dólar minorista', detalle: 'Promedio vendedor, pesos por dólar', grupo: 'Reservas y tipo de cambio', fmt: 'ars' },
  { id: 1187, nombre: 'Banda cambiaria: piso', detalle: 'Pesos por dólar', grupo: 'Reservas y tipo de cambio', fmt: 'ars' },
  { id: 1188, nombre: 'Banda cambiaria: techo', detalle: 'Pesos por dólar', grupo: 'Reservas y tipo de cambio', fmt: 'ars' },

  { id: 44, nombre: 'TAMAR bancos privados', detalle: 'Depósitos de más de $1.000 millones · TNA', grupo: 'Tasas de interés', fmt: 'pct' },
  { id: 7, nombre: 'BADLAR bancos privados', detalle: 'Depósitos de más de $1 millón · TNA', grupo: 'Tasas de interés', fmt: 'pct' },
  { id: 8, nombre: 'TM20 bancos privados', detalle: 'Depósitos de más de $20 millones · TNA', grupo: 'Tasas de interés', fmt: 'pct' },
  { id: 11, nombre: 'BAIBAR', detalle: 'Préstamos entre bancos privados · TNA', grupo: 'Tasas de interés', fmt: 'pct' },
  { id: 12, nombre: 'Plazo fijo a 30 días', detalle: 'Promedio de las entidades · TNA', grupo: 'Tasas de interés', fmt: 'pct' },
  { id: 1227, nombre: 'Plazo fijo UVA', detalle: 'TNA sobre el capital ajustado', grupo: 'Tasas de interés', fmt: 'pct' },
  { id: 13, nombre: 'Adelantos en cuenta corriente', detalle: 'TNA', grupo: 'Tasas de interés', fmt: 'pct' },
  { id: 14, nombre: 'Préstamos personales', detalle: 'TNA', grupo: 'Tasas de interés', fmt: 'pct' },

  { id: 15, nombre: 'Base monetaria', detalle: 'Circulación más encajes de los bancos en el BCRA', grupo: 'Dinero, depósitos y préstamos', fmt: 'mars' },
  { id: 16, nombre: 'Circulación monetaria', detalle: 'Billetes y monedas emitidos', grupo: 'Dinero, depósitos y préstamos', fmt: 'mars' },
  { id: 17, nombre: 'Billetes y monedas en poder del público', detalle: 'Fuera de los bancos', grupo: 'Dinero, depósitos y préstamos', fmt: 'mars' },
  { id: 1239, nombre: 'M2 privado', detalle: 'Efectivo, cuentas corrientes y cajas de ahorro del sector privado', grupo: 'Dinero, depósitos y préstamos', fmt: 'mars' },
  { id: 25, nombre: 'M2 privado: variación interanual', detalle: 'Promedio móvil de 30 días, en %', grupo: 'Dinero, depósitos y préstamos', fmt: 'pct' },
  { id: 21, nombre: 'Depósitos en pesos', detalle: 'Total en entidades financieras', grupo: 'Dinero, depósitos y préstamos', fmt: 'mars' },
  { id: 24, nombre: 'Depósitos a plazo', detalle: 'Plazos fijos e inversiones', grupo: 'Dinero, depósitos y préstamos', fmt: 'mars' },
  { id: 26, nombre: 'Préstamos al sector privado', detalle: 'En pesos', grupo: 'Dinero, depósitos y préstamos', fmt: 'mars' },
  { id: 1221, nombre: 'Liquidez en pesos de los bancos', detalle: 'Porcentaje de los depósitos', grupo: 'Dinero, depósitos y préstamos', fmt: 'pct' },

  { id: 30, nombre: 'CER', detalle: 'Coeficiente de estabilización de referencia · base 2/2/2002 = 1', grupo: 'Índices de actualización', fmt: 'idx' },
  { id: 31, nombre: 'UVA', detalle: 'Unidad de valor adquisitivo, en pesos', grupo: 'Índices de actualización', fmt: 'ars' },
  { id: 32, nombre: 'UVI', detalle: 'Unidad de vivienda, en pesos', grupo: 'Índices de actualización', fmt: 'ars' },
  { id: 40, nombre: 'ICL', detalle: 'Índice para contratos de locación · base 30/6/2020 = 1', grupo: 'Índices de actualización', fmt: 'idx' },

  { id: 43, nombre: 'Tasa de uso de justicia', detalle: 'Comunicado P 14.290 · porcentaje acumulado', grupo: 'Tasas para uso judicial', fmt: 'idx' },
  { id: 1197, nombre: 'Tasa de intereses moratorios (TIM)', detalle: 'Código Civil y Comercial, art. 768 c · porcentaje acumulado', grupo: 'Tasas para uso judicial', fmt: 'idx' },
  { id: 1198, nombre: 'Tasa pasiva Ley 27.802', detalle: 'Art. 55 a · porcentaje acumulado', grupo: 'Tasas para uso judicial', fmt: 'idx' },

  { id: 27, nombre: 'Inflación mensual', detalle: 'IPC, en %', grupo: 'Inflación', fmt: 'pct', mensual: true },
  { id: 28, nombre: 'Inflación interanual', detalle: 'IPC, en %', grupo: 'Inflación', fmt: 'pct', mensual: true },
  { id: 29, nombre: 'Inflación esperada a 12 meses', detalle: 'Mediana del relevamiento de expectativas (REM), en %', grupo: 'Inflación', fmt: 'pct', mensual: true },

  { id: 1215, nombre: 'Tarjetas de crédito', detalle: 'TNA', grupo: 'Tasas de préstamos', fmt: 'pct', mensual: true },
  { id: 1219, nombre: 'Préstamos personales a tasa fija', detalle: 'TNA', grupo: 'Tasas de préstamos', fmt: 'pct', mensual: true },
  { id: 1216, nombre: 'Documentos a sola firma a tasa fija', detalle: 'TNA', grupo: 'Tasas de préstamos', fmt: 'pct', mensual: true },
  { id: 1199, nombre: 'Adelantos en cuenta corriente a tasa fija', detalle: 'TNA', grupo: 'Tasas de préstamos', fmt: 'pct', mensual: true },
  { id: 1217, nombre: 'Hipotecarios a tasa fija', detalle: 'TNA', grupo: 'Tasas de préstamos', fmt: 'pct', mensual: true },
  { id: 1240, nombre: 'Hipotecarios UVA', detalle: 'TNA sobre el capital ajustado', grupo: 'Tasas de préstamos', fmt: 'pct', mensual: true },
  { id: 1218, nombre: 'Prendarios a tasa fija', detalle: 'TNA', grupo: 'Tasas de préstamos', fmt: 'pct', mensual: true },
];

export function valorBcra(v: number | null | undefined, f: FmtBcra): string {
  if (v == null || !Number.isFinite(v)) return '—';
  switch (f) {
    case 'musd':
      return `${v < 0 ? '−' : ''}US$&nbsp;${num(Math.abs(v), 0)}&nbsp;M`;
    case 'mars':
      return `$${num(v / 1e6, 2)}&nbsp;billones`;
    case 'ars':
      return `$${price(v, 2)}`;
    case 'pct':
      return `${num(v, 2)}%`;
    default:
      return num(v, v >= 1000 ? 2 : 4);
  }
}

/** Variación: puntos porcentuales para tasas y porcentajes, % para el resto. */
export function variacionBcra(actual: number | null | undefined, anterior: number | null | undefined, d: Pick<DefBcra, 'fmt' | 'flujo'>): string {
  if (d.flujo || actual == null || anterior == null) return '—';
  if (d.fmt === 'pct') return variacionHtml(actual - anterior, 'pct');
  return anterior ? variacionHtml((actual / anterior - 1) * 100, 'num') : '—';
}

/** "2026-11-30" → "30/11" (diario) o "nov 2026" (mensual) */
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const fechaBcra = (iso: string, mensual?: boolean) => (mensual ? `${MESES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : `${iso.slice(8, 10)}/${iso.slice(5, 7)}`);
