// Obligaciones negociables: empresa emisora según las primeras letras del ticker.
// Solo las que se pudieron confirmar; el resto se muestra sin nombre.
const EMISORES: [prefijo: string, empresa: string][] = [
  ['YMC', 'YPF'], ['YM', 'YPF'], ['YCA', 'YPF'],
  ['VSC', 'Vista Energy'],
  ['MGC', 'Pampa Energía'],
  ['TSC', 'TGS'],
  ['TLC', 'Telecom'],
  ['TTC', 'Tecpetrol'],
  ['IRC', 'IRSA'],
  ['CS', 'Cresud'],
  ['PN', 'Pan American Energy'],
  ['GN', 'Genneia'],
  ['DNC', 'Edenor'],
];

export function emisorOn(ticker: string): string {
  return EMISORES.find(([p]) => ticker.startsWith(p))?.[1] ?? '';
}
