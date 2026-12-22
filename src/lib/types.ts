import type { AnalisisRiesgo } from './riesgo-analisis';

/** [fecha "YYYY-MM-DD", valor] */
export type Point = [string, number];

export type DollarSlug = 'blue' | 'oficial' | 'mep' | 'ccl' | 'cripto' | 'tarjeta' | 'mayorista';

export interface Dollar {
  slug: DollarSlug;
  /** clave en DolarApi / ArgentinaDatos */
  casa: string;
  nombre: string;
  nombreCorto: string;
  compra: number | null;
  venta: number;
  /** ISO de la última actualización de la fuente */
  fecha: string;
  /** Cierre anterior (venta) y su fecha */
  prev: number | null;
  prevFecha: string | null;
  varPct: number | null;
  /** Historial de venta: diario el último año y semanal hacia atrás */
  history: Point[];
}

export interface Riesgo {
  valor: number;
  fecha: string;
  prev: number | null;
  prevFecha: string | null;
  varPts: number | null;
  history: Point[];
  /** Dónde está hoy respecto de toda la serie (ver src/lib/riesgo-analisis.ts). Puede faltar en snapshots viejos. */
  analisis?: AnalisisRiesgo | null;
}

export interface Inflacion {
  mensual: Point[];
  interanual: Point[];
  ultimo: Point;
  ultimoInteranual: Point;
  /** acumulado en el año calendario del último dato */
  acumuladoAnio: number;
  mesesAcumulados: number;
}

export interface Quote {
  symbol: string;
  price: number;
  pct: number;
  /** monto operado en la moneda del precio */
  monto: number;
  bid: number | null;
  ask: number | null;
}

export interface Bond extends Quote {
  /** precio en dólares (especie D) si existe */
  priceUsd: number | null;
  pctUsd: number | null;
  /** MEP implícito = precio ARS / precio USD */
  mep: number | null;
  ley: 'NY' | 'AR' | null;
  nombre: string;
}

/** Letra o bono del Tesoro a tasa fija en pesos, con su precio de mercado. */
export interface Letra {
  ticker: string;
  tipo: 'LECAP' | 'BONCAP';
  /** AAAA-MM-DD */
  vencimiento: string;
  /** Pesos que paga al vencimiento cada 100 VN */
  pagoFinal: number;
  /** Precio de mercado cada 100 VN */
  price: number;
  pct: number;
  /** Monto operado en pesos */
  monto: number;
}

export interface Crypto {
  id: string;
  symbol: string;
  name: string;
  price: number;
  pct24h: number | null;
  pct7d: number | null;
  mcap: number | null;
  volume: number | null;
  high24h: number | null;
  low24h: number | null;
}

export interface FxRate {
  moneda: string;
  nombre: string;
  compra: number;
  venta: number;
  fecha: string;
}

/** Compras netas de divisas del BCRA en el mercado de cambios, en millones de USD. */
export interface ComprasBcra {
  /** Fecha del último dato publicado (AAAA-MM-DD). El BCRA publica con 2 o 3 días hábiles de demora. */
  fecha: string;
  /** Monto de cada día hábil (último año y medio). */
  diario: Point[];
  /** Suma de cada mes (clave AAAA-MM-01). */
  mensual: Point[];
}

/** Caución bursátil en BYMA (una fila por plazo con operaciones en el día). Tasas en %. */
export interface Caucion {
  moneda: 'ARS' | 'USD' | 'CCL';
  dias: number;
  /** Fecha de vencimiento AAAA-MM-DD */
  vence: string;
  /** Tasa nominal anual de la última operación */
  tna: number;
  /** Tasa promedio del día, ponderada por monto */
  prom: number | null;
  /** Tasa de cierre del día anterior */
  anterior: number | null;
  /** Monto operado en la moneda de la caución */
  monto: number;
}

/** Futuro de dólar en A3 Mercados (una fila por posición, datos al cierre). */
export interface FuturoDolar {
  /** DLR/DIC26 */
  symbol: string;
  /** Mes de vencimiento AAAA-MM */
  mes: string;
  /** Precio de ajuste */
  ajuste: number;
  /** Variación contra el ajuste anterior, en pesos y en % */
  variacion: number | null;
  varPct: number | null;
  /** Tasa implícita informada por el mercado, en % (null cerca del vencimiento) */
  tna: number | null;
  /** Contratos operados en el día (cada uno de US$ 1.000) */
  volumen: number;
  /** Interés abierto: contratos vigentes */
  ia: number;
  iaVar: number | null;
}

export interface Futuros {
  /** Fecha del cierre AAAA-MM-DD */
  fecha: string;
  contratos: FuturoDolar[];
  /** Interés abierto total de futuros y opciones de dólar, por día */
  iaHistory: Point[];
}

export type SourceKey = 'dolarapi' | 'argentinadatos' | 'data912' | 'coingecko' | 'bcra' | 'byma' | 'a3';

export interface SourceStatus {
  ok: boolean;
  /** true si se usaron datos de un build anterior porque la fuente falló */
  stale: boolean;
  error?: string;
}

export interface SiteData {
  generatedAt: string;
  dollars: Record<DollarSlug, Dollar>;
  riesgo: Riesgo;
  inflacion: Inflacion;
  stocks: Quote[];
  panelLider: string[];
  bonds: Bond[];
  bondsPesos: Quote[];
  letras: Letra[];
  /** Letras y bonos en pesos (CER, dólar linked, TAMAR) con su precio de mercado. Puede faltar en snapshots viejos. */
  pesos?: Quote[];
  /** Obligaciones negociables en dólares MEP (especie D), las más operadas. Puede faltar en snapshots viejos. */
  ons?: Quote[];
  cedears: Quote[];
  adrs: Quote[];
  crypto: Crypto[];
  fx: FxRate[];
  /** Puede faltar en snapshots viejos o si la API del BCRA no respondió nunca. */
  bcra?: ComprasBcra | null;
  /** Puede faltar en snapshots viejos. */
  cauciones?: Caucion[];
  /** Puede faltar en snapshots viejos. */
  futuros?: Futuros | null;
  /** MSCI Merval de BYMA. Puede faltar en snapshots viejos. */
  merval?: Merval | null;
  sources: Record<SourceKey, SourceStatus>;
}

export interface Merval {
  valor: number;
  /** Variación contra el cierre anterior, en % */
  variacion: number | null;
  /** Fecha de la rueda (AAAA-MM-DD) */
  fecha: string;
  /** Un cierre por rueda: BYMA no publica la historia del índice, así que se arma de un snapshot al siguiente. */
  historia: Point[];
}
