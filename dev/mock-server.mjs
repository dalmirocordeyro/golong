// Servidor de datos falsos para desarrollo sin internet.
// Sirve las mismas rutas que las APIs reales bajo /<host>/<ruta>, usando
// una captura real (dev/fixtures) + historiales sintéticos deterministas.
// Uso: node dev/mock-server.mjs   (luego MOCK_UPSTREAM=http://localhost:4599 npm run build)
import http from 'node:http';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';

const fx = JSON.parse(readFileSync(new URL('./fixtures/snapshot-2026-09-20.json', import.meta.url), 'utf8'));
const PORT = Number(process.env.MOCK_PORT || 4599);
const FAIL = new Set((process.env.MOCK_FAIL || '').split(',').filter(Boolean)); // p.ej. MOCK_FAIL=data912.com

function rng(seedStr) {
  let h = 2166136261;
  for (const c of seedStr) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

function walkBack(key, endValue, days, yearlyFactor, vol) {
  const r = rng(key);
  const drift = Math.log(yearlyFactor) / 365;
  const out = [endValue];
  let v = endValue;
  for (let i = 1; i < days; i++) {
    const shock = (r() - 0.5) * 2 * vol;
    v = v / Math.exp(drift + shock);
    out.push(v);
  }
  return out.reverse();
}

const TAIL_END = '2026-09-20';
function dollarHistory(casa) {
  const tail = fx.histTail[casa];
  const start = fx.histStart[casa] > '2019-01-02' ? fx.histStart[casa] : '2019-01-02';
  const days = Math.round((new Date(TAIL_END) - new Date(start)) / 864e5) - tail.length + 1;
  const [, c0, v0] = tail[0];
  const ratio = c0 / v0;
  const vol = { blue: 0.012, cripto: 0.012, contadoconliqui: 0.01, bolsa: 0.01 }[casa] ?? 0.004;
  const series = walkBack('d-' + casa, v0, days, 1.45, vol);
  const out = series.slice(0, -1).map((v, i) => ({
    casa, compra: +(v * ratio).toFixed(2), venta: +v.toFixed(2), fecha: addDays(start, i),
  }));
  for (const [fecha, compra, venta] of tail) out.push({ casa, compra, venta, fecha });
  return out;
}

function riesgoHistory() {
  const start = '2019-01-02';
  const tail = fx.rpTail;
  const days = Math.round((new Date(tail[0].fecha) - new Date(start)) / 864e5);
  const r = rng('rp');
  const out = [];
  let v = tail[0].valor;
  const vals = [];
  for (let i = 0; i < days; i++) {
    // sube hacia atrás hasta ~2500 en 2020-2023 y vuelve
    const t = i / days;
    const target = t < 0.25 ? 900 + t * 8000 : t < 0.65 ? 2400 - (t - 0.25) * 1500 : 1800 - (t - 0.65) * 3700;
    v = v + (Math.max(target, 480) - v) * 0.01 + (r() - 0.5) * 40;
    vals.push(Math.max(350, Math.round(v)));
  }
  vals.reverse().forEach((valor, i) => out.push({ valor, fecha: addDays(start, i) }));
  return [...out, ...tail];
}

// Especies que no estaban en el snapshot (bonares nuevos, letras de 2027, dólar linked, CER y TAMAR).
// [símbolo, q_bid, px_bid, px_ask, q_ask, v, q_op, c, pct]
const EXTRA_BONOS = [
  ['AO27', 1, 0, 0, 1, 150000, 90, 161500, 0.1], ['AO27D', 1, 0, 0, 1, 90000, 40, 100.2, 0.05],
  ['AO28', 1, 0, 0, 1, 120000, 70, 158200, -0.2], ['AO28D', 1, 0, 0, 1, 80000, 30, 98.1, -0.1],
  ['AO29', 1, 0, 0, 1, 110000, 60, 155300, 0.3], ['AO29D', 1, 0, 0, 1, 70000, 25, 96.4, 0.2],
  ['AN29', 1, 0, 0, 1, 90000, 50, 159000, 0.2], ['AN29D', 1, 0, 0, 1, 60000, 20, 98.9, 0.1],
  ['T15E7', 1, 0, 0, 1, 900000000, 900, 157.5, 0.1], ['T30A7', 1, 0, 0, 1, 500000000, 600, 144.2, 0.05], ['T31Y7', 1, 0, 0, 1, 400000000, 500, 136.9, 0.04], ['T30J7', 1, 0, 0, 1, 300000000, 400, 138.6, 0.02],
  ['TZV27', 1, 0, 0, 1, 20000000, 100, 158000, 0.2], ['TZV28', 1, 0, 0, 1, 10000000, 50, 150500, 0.1],
  ['TZXY7', 1, 0, 0, 1, 50000000, 120, 132.5, 0.3], ['TZXS7', 1, 0, 0, 1, 40000000, 90, 128.1, 0.2], ['TTD26', 1, 0, 0, 1, 30000000, 60, 210.4, 0.1],
];
const EXTRA_NOTAS = [
  ['S29E7', 1, 0, 0, 1, 2000000000, 900, 108.5, 0.1], ['S16F7', 1, 0, 0, 1, 1500000000, 800, 101.9, 0.08], ['S26F7', 1, 0, 0, 1, 1200000000, 700, 104.1, 0.07], ['S16L7', 1, 0, 0, 1, 800000000, 500, 106.2, 0.05],
  ['D15E7', 1, 0, 0, 1, 30000000, 80, 161300, 0.1], ['D29E7', 1, 0, 0, 1, 20000000, 60, 161000, 0.05], ['D12M7', 1, 0, 0, 1, 15000000, 40, 161990, 0.2],
  ['X29E7', 1, 0, 0, 1, 25000000, 70, 108.2, 0.1], ['M10Y7', 1, 0, 0, 1, 10000000, 30, 100.99, 0.1],
];
// Obligaciones negociables, tasas de bancos centrales (BIS) y monedas contra el peso (BCRA).
const EXTRA_ONS = ['YM34', 'YMCX', 'VSCX', 'MGCR', 'TSC3', 'TLCP', 'IRCP', 'TTCD', 'PN36', 'GN49', 'CS47', 'DNC7', 'OTS6', 'HJCH'].flatMap((t, i) => [
  [t + 'O', 1, 0, 0, 1, 2000 + i * 300, 20, 160000 + i * 900, 0.1 * (i % 3 - 1)],
  [t + 'D', 1, 99 + i * 0.2, 100 + i * 0.2, 1, 90000 - i * 5000, 40, 99.5 + i * 0.4, 0.05 * (i % 4 - 1.5)],
]);
function bisCsv() {
  const filas = ['FREQ,REF_AREA,UNIT_MEASURE,UNIT_MULT,TIME_FORMAT,COMPILATION,DECIMALS,SOURCE_REF,SUPP_INFO_BREAKS,TITLE,TIME_PERIOD,OBS_VALUE,OBS_STATUS,OBS_CONF,OBS_PRE_BREAK'];
  const base = { US: 4.375, XM: 2.5, GB: 4.25, JP: 1, CN: 3, CA: 2.75, CH: 0, AU: 4.85, IN: 5.5, BR: 14.25, MX: 6.75, CL: 4.75, CO: 12.25, PE: 4.5, TR: 38, ZA: 7.25 };
  for (const [pais, v] of Object.entries(base)) {
    for (let i = 700; i >= 3; i -= 7) {
      const d = addDays(TAIL_END, -i);
      const tasa = i < 60 ? v - 0.25 : v;
      filas.push(`D,${pais},368,0,,"texto, con coma",4,,,,${d},${tasa},A,F,`);
    }
  }
  return { __raw: filas.join('\n') + '\n', type: 'text/csv' };
}
function bcraMoneda(codigo, url) {
  const base = { EUR: 1755, BRL: 285, GBP: 2105, CHF: 1902, JPY: 10.08, CNY: 243, UYU: 39.28, CLP: 1.567, PYG: 0.257, BOB: 134.3, MXP: 82.16, COP: 0.4626, PEN: 466.4, CAD: 1140, AUD: 1067 }[codigo] ?? 100;
  const results = [];
  for (let i = 380; i >= 3; i--) {
    const d = addDays(TAIL_END, -i);
    const dia = new Date(d + 'T12:00:00Z').getUTCDay();
    if (dia === 0 || dia === 6) continue;
    const v = base * (1 - i * 0.0006) * (1 + Math.sin(i / 9) * 0.01);
    results.unshift({ fecha: d, detalle: [{ codigoMoneda: codigo, descripcion: codigo, tipoPase: v / 1621, tipoCotizacion: Math.round(v * 10000) / 10000 }] });
  }
  return { status: 200, metadata: { resultset: { count: results.length } }, results };
}
function expand(rows) {
  return rows.map(([symbol, q_bid, px_bid, px_ask, q_ask, v, q_op, c, pct_change]) => ({ symbol, q_bid, px_bid, px_ask, q_ask, v, q_op, c, pct_change }));
}
function tickerHistory(kind, ticker) {
  const all = [...fx.stocks, ...fx.bonds, ...fx.cedears];
  const row = all.find((x) => x[0] === ticker);
  const end = row ? row[7] : 1000;
  const n = 520;
  const series = walkBack(kind + ticker, end, n, 1.6, 0.02);
  const r = rng('v' + ticker);
  const out = [];
  let d = '2024-10-01';
  let i = 0;
  while (out.length < n) {
    const wd = new Date(d + 'T12:00:00Z').getUTCDay();
    if (wd !== 0 && wd !== 6) {
      const c = series[i++];
      const o = c * (1 + (r() - 0.5) * 0.02);
      out.push({ date: d, o: +o.toFixed(2), h: +(Math.max(o, c) * 1.01).toFixed(2), l: +(Math.min(o, c) * 0.99).toFixed(2), c: +c.toFixed(2), v: Math.round(r() * 5e6), dr: 0, sa: 0.4 });
    }
    d = addDays(d, 1);
  }
  return out;
}

// Compras de divisas del BCRA (variable 78), días hábiles. Forma aproximada a la real:
// compras a comienzos de 2025, ventas en mar-abr y sep 2025, sin intervención el resto
// de 2025 y compras sostenidas en 2026. Termina 3 días hábiles antes de TAIL_END.
function bcraCompras() {
  const r = rng('bcra');
  const detalle = [];
  let habiles = 0;
  for (let f = TAIL_END; f >= '2023-09-01'; f = addDays(f, -1)) {
    const dow = new Date(f + 'T12:00:00Z').getUTCDay();
    if (dow === 0 || dow === 6) continue;
    if (++habiles <= 3) continue;
    const ym = f.slice(0, 7);
    let v;
    if (ym < '2025-01') v = (r() - 0.35) * 160;
    else if (ym < '2025-03') v = 20 + r() * 140;
    else if (ym < '2025-05') v = -(10 + r() * 180);
    else if (ym === '2025-09') v = -(r() * 260);
    else if (ym < '2026-01') v = 0;
    else v = 20 + r() * 150 - (r() < 0.12 ? 120 : 0);
    detalle.push({ fecha: f, valor: Math.round(v * 10) / 10 });
  }
  return { status: 200, metadata: { resultset: { count: detalle.length, offset: 0, limit: 3000 } }, results: [{ idVariable: 78, detalle }] };
}

// Yahoo Finance: cierre semanal de 5 años, en la forma de /v8/finance/chart.
function yahooChart(sym) {
  const base = sym.replace(/\.SA$/, '').replace('-', '');
  const row = fx.cedears.find((x) => x[0] === base);
  const end = row ? Math.max(5, row[7] / 900) : 100;
  const n = 262;
  const series = walkBack('y' + sym, end, n, 1.18, 0.045);
  const t0 = Date.UTC(2021, 8, 20, 4) / 1000;
  return {
    chart: {
      result: [{
        meta: { currency: sym.endsWith('.SA') ? 'BRL' : 'USD', symbol: sym },
        timestamp: series.map((_, i) => t0 + i * 7 * 86400),
        indicators: { quote: [{ close: series.map((v, i) => (i === 40 ? null : +v.toFixed(4))) }] },
      }],
      error: null,
    },
  };
}

// BCRA: series de la API de estadísticas monetarias (orden descendente, como la real).
const BCRA_BASE = { 1: 47434, 4: 1643.53, 5: 1617.59, 7: 23.31, 8: 23.6, 11: 22.7, 12: 20.86, 13: 26.8, 14: 62.9, 15: 49208724, 16: 30259106, 17: 27693397, 21: 268590908, 24: 119931041, 25: 26.3, 26: 157387024, 30: 882.78, 31: 2227.68, 32: 1624.27, 40: 37.97, 43: 28137.76, 44: 24.25, 1187: 696.44, 1188: 1994.71, 1197: 175396.05, 1198: 99488.44, 1221: 44.89, 1227: 1.13, 1239: 88924360, 27: 2.2, 28: 33.1, 29: 21.8, 1199: 37.84, 1215: 77.19, 1216: 30.95, 1217: 31.51, 1218: 17.6, 1219: 62.96, 1240: 6.79 };
const BCRA_MENSUALES = new Set([27, 28, 29, 1199, 1215, 1216, 1217, 1218, 1219, 1240]);
function bcraSerie(id, url) {
  const base = BCRA_BASE[id];
  if (base == null) return { status: 404, results: [] };
  const hoy = new Date().toISOString().slice(0, 10);
  const desde = url.searchParams.get('desde') || '2016-01-01';
  const hasta = url.searchParams.get('hasta') || hoy;
  const limit = Number(url.searchParams.get('limit') || 1000);
  const r = rng('bcra-serie' + id);
  const tasa = base < 100;
  const detalle = [];
  let v = base;
  if (BCRA_MENSUALES.has(id)) {
    let [y, m] = [Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 1];
    while (true) {
      if (m === 0) { m = 12; y--; }
      const f = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      if (f < desde) break;
      if (f <= hasta) detalle.push({ fecha: f, valor: +v.toFixed(2) });
      v = Math.max(0.1, v * (1 + (r() - 0.5) * 0.12));
      m--;
    }
  } else {
    for (let f = addDays(hoy, -3); f >= desde; f = addDays(f, -1)) {
      if ([0, 6].includes(new Date(f + 'T12:00:00Z').getUTCDay())) continue;
      if (f <= hasta) detalle.push({ fecha: f, valor: +v.toFixed(tasa ? 2 : 4) });
      v = tasa ? Math.max(0.1, v + (r() - 0.5) * 0.4) : v / (1 + 0.0009 + (r() - 0.5) * 0.004);
    }
  }
  return { status: 200, metadata: { resultset: { count: detalle.length, offset: 0, limit } }, results: [{ idVariable: id, detalle: detalle.slice(0, limit) }] };
}

// Mercado Agroganadero: tablas HTML en Windows-1252, como el sitio real. Martes, miércoles y viernes
// son ruedas grandes; lunes y jueves entra poca hacienda y no se publica el INMAG ("- *").
const arN = (v, d) => v.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
const DIAS_AB = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sa'];
const isoMag = (dmy) => `${dmy.slice(6, 10)}-${dmy.slice(3, 5)}-${dmy.slice(0, 2)}`;
function diaMag(f) {
  const r = rng('mag' + f);
  const dow = new Date(f + 'T12:00:00Z').getUTCDay();
  if (dow === 0 || dow === 6) return null;
  const grande = [2, 3, 5].includes(dow);
  const dias = (Date.parse('2026-12-01') - Date.parse(f)) / 864e5;
  const base = 3900 * Math.exp(-dias * 0.00157) * (1 + (r() - 0.5) * 0.06);
  return { f, dow, cabezas: grande ? Math.round(4000 + r() * 7000) : Math.round(20 + r() * 40), inmag: grande ? base : null, igmag: grande ? base * 0.9 : null };
}
function magHtml(filasHtml) {
  const html = `<html><head><meta charset="windows-1252"><title>Mercado Agroganadero</title></head><body><table><tr><td>Fecha Inicial</td><td><input name="txtFechaIni"></td></tr></table><table width="100%">${filasHtml}</table></body></html>`;
  return { __raw: Buffer.from(html, 'latin1'), type: 'text/html' };
}
function magIndice(body, nombre) {
  const p = new URLSearchParams(body);
  const desde = isoMag(p.get('txtFechaIni') || '01/01/2026');
  const hasta = isoMag(p.get('txtFechaFin') || '01/01/2026');
  let filas = `<tr><td>Fecha</td><td>Cab. ingresadas</td><td>Importe</td><td>${nombre}</td><td>Variación</td></tr>`;
  for (let f = desde; f <= hasta; f = addDays(f, 1)) {
    const d = diaMag(f);
    if (!d) continue;
    const v = nombre === 'I.N.M.A.G.' ? d.inmag : d.igmag;
    filas += `<tr><td>${DIAS_AB[d.dow]} ${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}</td><td>${arN(d.cabezas, 0)}</td><td>${arN(d.cabezas * 1500000, 2)}</td><td>${v ? arN(v, 3) : '- *'}</td><td></td></tr><tr><td></td><td></td></tr>`;
  }
  return magHtml(filas + '<tr><td>Totales</td><td>1</td><td>1</td><td>1</td><td></td></tr>');
}
const MAG_CATS = [
  ['NOVILLOS', [['Esp.Joven + 430', 1.04, 1095, 487], ['Regular h 430', 0.88, 144, 463], ['Regular + 430', 0.93, 373, 496]]],
  ['NOVILLITOS', [['Esp. h 390', 1.15, 1208, 358], ['Esp. + 390', 1.09, 818, 410], ['Regular', 0.94, 297, 379]]],
  ['VAQUILLONAS', [['Esp. h 390', 1.07, 1893, 339], ['Esp. + 390', 0.91, 478, 426], ['Regular', 0.88, 571, 383]]],
  ['VACAS', [['Esp.Joven h 430', 0.68, 136, 400], ['Esp.Joven + 430', 0.74, 1099, 524], ['Regular', 0.68, 1347, 493], ['Conserva Buena', 0.61, 283, 450], ['Conserva Inferior', 0.56, 177, 414]]],
  ['TOROS', [['Esp.', 0.83, 265, 642], ['Regular', 0.72, 66, 602]]],
  ['MEJ', [['Esp. h 430', 0.99, 186, 405], ['Regular', 0.88, 56, 395]]],
];
function magCategorias(body) {
  const d = diaMag(isoMag(new URLSearchParams(body).get('txtFechaIni') || '01/01/2026'));
  let filas = '<tr><td>Categoría</td><td>Precios</td><td></td><td></td><td></td><td>Totales</td><td></td><td></td><td>Prom.</td></tr><tr><td></td><td>Mínimo</td><td>Máximo</td><td>Promedio</td><td>Mediana</td><td>Cabezas</td><td>Importe</td><td>Kgs</td><td>Kgs</td></tr>';
  if (d?.inmag) {
    let tc = 0, tk = 0, ti = 0;
    for (const [g, cats] of MAG_CATS) {
      let gc = 0, gk = 0, gi = 0;
      for (const [n, k, cab, kg] of cats) {
        const prom = d.inmag * k;
        filas += `<tr><td>${g} ${n}</td><td>${arN(Math.round(prom * 0.8 / 100) * 100, 3).replace(/\./g, '')}</td><td>${arN(Math.round(prom * 1.15 / 100) * 100, 3).replace(/\./g, '')}</td><td>${arN(prom, 3).replace(/\./g, '')}</td><td>${arN(Math.round(prom / 50) * 50, 3).replace(/\./g, '')}</td><td>${arN(cab, 0)}</td><td>$${arN(prom * cab * kg, 2)}</td><td>${arN(cab * kg, 0)}</td><td>${kg}</td></tr>`;
        gc += cab; gk += cab * kg; gi += prom * cab * kg;
      }
      filas += `<tr><td></td><td></td><td></td><td>-------</td><td></td><td>--------</td><td>--------------------</td><td>-------------</td><td>------</td></tr>`;
      filas += `<tr><td></td><td></td><td></td><td>${arN(gi / gk, 3)}</td><td></td><td>${arN(gc, 0)}</td><td>$${arN(gi, 2)}</td><td>${arN(gk, 0)}</td><td>${Math.round(gk / gc)}</td></tr>`;
      tc += gc; tk += gk; ti += gi;
    }
    filas += `<tr><td>Totales</td><td></td><td></td><td>${arN(ti / tk, 3)}</td><td></td><td>${arN(tc, 0)}</td><td>$${arN(ti, 2)}</td><td>${arN(tk, 0)}</td><td>${Math.round(tk / tc)}</td></tr>`;
  }
  return magHtml(filas);
}
// Bolsa de Comercio de Rosario: pizarra de los últimos 5 días hábiles.
function bcrPizarra() {
  const fechas = [];
  for (let f = addDays(new Date().toISOString().slice(0, 10), -1); fechas.length < 5; f = addDays(f, -1)) if (![0, 6].includes(new Date(f + 'T12:00:00Z').getUTCDay())) fechas.push(f);
  const dmy = (f) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
  const base = { Soja: 575000, Sorgo: 297110, Girasol: 0, Trigo: 313170, 'Maíz': 282660 };
  const en = { Soja: 'Soybean', Sorgo: 'Grain sorghum', Girasol: 'Sunseed', Trigo: 'Wheat', 'Maíz': 'Yellow corn' };
  let filas = `<tr><th>Fecha Negociación</th><th>Trading date</th>${fechas.map((f) => `<th>${dmy(f)}</th>`).join('')}</tr>`;
  for (const [p, v] of Object.entries(base)) {
    const r = rng('bcr' + p);
    filas += `<tr><td>${p}</td><td>${en[p]}</td>${fechas.map((f, i) => `<td>${!v || (p === 'Sorgo' && i > 0) ? 'S/C' : '$ ' + arN(v * (1 - i * 0.004 + (r() - 0.5) * 0.01), 2)}</td>`).join('')}</tr>`;
  }
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Cotizaciones Locales</title></head><body><main><h2>Precios Cámara Arbitral de Cereales de Rosario*</h2><table class="table"><tbody>${filas}</tbody></table></main></body></html>`;
  return { __raw: html, type: 'text/html; charset=utf-8' };
}

// BYMA: cauciones en pesos, dólares y cable (tasas como fracción, como la API real).
function bymaCauciones() {
  const r = rng('byma');
  const out = [];
  for (const [sym, ccy, base] of [['PESOS', 'ARS', 0.24], ['DOLAR', 'USD', 0.018], ['CABLE', 'EXT', 0.03]]) {
    for (const d of [1, 2, 3, 4, 7, 8, 14, 21, 28, 30, 35, 60, 90, 120]) {
      const operada = d <= 8 || r() < (sym === 'CABLE' ? 0.1 : 0.6);
      const t = +(base * (1 + d / 400) + (r() - 0.5) * base * 0.15).toFixed(4);
      out.push({
        symbol: `${sym}-${String(d).padStart(4, '0')}-U-CT-${ccy}`, underlyingSymbol: sym, denominationCcy: ccy, securityType: 'QS',
        daysToMaturity: d, maturityDate: addDays(TAIL_END, d), trade: operada ? t : 0, closingPrice: t,
        vwap: operada ? +(t * (0.97 + r() * 0.06)).toFixed(6) : 0, previousClosingPrice: +(t * (0.95 + r() * 0.1)).toFixed(4),
        volumeAmount: operada ? Math.round((sym === 'PESOS' ? 5e12 : 8e8) / d ** 1.4 * (0.5 + r())) : 0,
      });
    }
  }
  return out;
}

// Ámbito: riesgo país del día siguiente al último cierre del fixture.
function ambitoRiesgo() {
  const last = fx.rpTail[fx.rpTail.length - 1];
  const [y, m, d] = addDays(last.fecha, 1).split('-');
  return { ultimo: String(last.valor + 12), fecha: `${d}-${m}-${y}`, variacion: '1,10%', 'class-variacion': 'up-red' };
}

// A3 Mercados (CEM): cierres de futuros de dólar e interés abierto diario.
const MOCK_A3_FECHA = '2026-09-18';
function a3Cierres() {
  const r = rng('a3');
  const spot = 1450;
  const data = [];
  for (let k = 0; k < 10; k++) {
    const d = new Date(Date.UTC(2026, 8 + k, 1));
    const sym = `DLR${String(d.getUTCMonth() + 1).padStart(2, '0')}${d.getUTCFullYear()}`;
    const ajuste = Math.round(spot * (1 + 0.022 * (k + 0.5)) * 2) / 2;
    const ia = k < 6 ? Math.round(2e6 / (k + 1) ** 1.3 * (0.8 + r() * 0.4)) : Math.round(r() * 30000);
    data.push({
      dateTime: `${MOCK_A3_FECHA}T00:00:00.000Z`, symbol: sym, settlement: ajuste, close: ajuste, change: +(r() * 10 - 3).toFixed(1),
      changePercent: +(r() * 0.6 - 0.2).toFixed(4), openInterest: ia, openInterestChange: Math.round((r() - 0.4) * ia * 0.05),
      volume: Math.round(ia * (0.1 + r() * 0.5)), impliedRate: k === 0 ? -20.5 : +(21 + k * 0.4 + r()).toFixed(4), optionType: null, product: 'DLR',
    });
  }
  data.push({ dateTime: `${MOCK_A3_FECHA}T00:00:00.000Z`, symbol: 'DLR102026 Call 1500', settlement: 12, openInterest: 500, openInterestChange: 0, change: 0, changePercent: 0, volume: 0, impliedRate: null, optionType: 'Call', product: 'DLR' });
  return { data, page: 1, pageSize: 1000, totalEntries: data.length };
}
function a3Posiciones() {
  const vals = walkBack('a3oi', 5.2e6, 400, 1.4, 0.03);
  const data = [];
  vals.forEach((v, i) => {
    const f = addDays(MOCK_A3_FECHA, i - vals.length + 1);
    const dow = new Date(f + 'T12:00:00Z').getUTCDay();
    if (dow !== 0 && dow !== 6) data.push({ segment: 'Monedas', product: 'DLR', date: f, openInterest: Math.round(v) });
  });
  return { data: data.reverse(), page: 1, pageSize: 1000, totalEntries: data.length };
}

// Cboe: precios de ajuste de futuros (CSV). PortWatch: cruces diarios por paso marítimo. GPR: planilla de Excel.
function cboeSettlement() {
  const r = rng('vx');
  const filas = ['Product,Symbol,Expiration Date,Price', 'VX,VX40/V6,2026-09-30,19.5'];
  const meses = ['V6', 'X6', 'Z6', 'F7', 'G7', 'H7', 'J7', 'K7'];
  meses.forEach((m, i) => filas.push(`VX,VX/${m},${addDays('2026-10-21', i * 30)},${(18 + i * 0.6 + r()).toFixed(4)}`));
  filas.push('VXM,VXM/V6,2026-10-21,18.4');
  return { __raw: filas.join('\r\n') + '\r\n', type: 'text/csv' };
}
function portwatch(url) {
  const id = (url.searchParams.get('where') || '').match(/chokepoint\d+/)?.[0] ?? 'chokepoint6';
  const r = rng(id);
  const base = 20 + r() * 120;
  const caida = id === 'chokepoint6' || id === 'chokepoint4';
  const features = [];
  for (let i = 0; i < 900; i++) {
    const d = addDays(TAIL_END, -i - 5);
    const total = Math.round(caida && i < 120 ? 3 + r() * 4 : base * (0.85 + r() * 0.3));
    features.push({ attributes: { date: d, n_total: total, n_tanker: Math.round(total * (0.35 + r() * 0.15)) } });
  }
  return { features };
}

function gpr() {
  const r = rng('gpr');
  const filas = [['DAY', 'N10D', 'GPRD', 'GPRD_ACT', 'GPRD_THREAT', 'date', 'GPRD_MA30', 'GPRD_MA7', 'event']];
  let v = 110;
  for (let i = 4000; i >= 3; i--) {
    const d = addDays(TAIL_END, -i);
    v = Math.max(40, v + (r() - 0.5) * 18 + (i < 150 ? 1.2 : 0) - (v - 115) * 0.05);
    const t = Date.parse(d + 'T00:00:00Z');
    // MOCK_GPR_FECHA prueba otros formatos de fecha: excel, stata o texto (por defecto aaaammdd).
    const dia = { excel: new Date(t), stata: Math.round((t - Date.UTC(1960, 0, 1)) / 864e5), texto: d }[process.env.MOCK_GPR_FECHA] ?? Number(d.replaceAll('-', ''));
    filas.push([dia, 5000, Math.round(v * 100) / 100, v * 0.9, v * 1.1, d, v, Math.round(v * 100) / 100, '']);
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filas, { cellDates: true }), 'Sheet1');
  return { __raw: XLSX.write(wb, { type: 'buffer', bookType: 'biff8' }), type: 'application/vnd.ms-excel' };
}

// BLS: inflación de EE.UU. y precios al productor de chips (JSON, pedido POST con años).
function blsJson(body) {
  const pedido = JSON.parse(body || '{}');
  const desde = Number(pedido.startyear), hasta = Number(pedido.endyear);
  const series = (pedido.seriesid || []).map((id) => {
    const r = rng('bls' + id);
    let v = id === 'CUSR0000SA0' ? 215 : 58;
    const data = [];
    for (let a = 2010; a <= 2026; a++) for (let m = 1; m <= 12; m++) {
      const d = `${a}-${String(m).padStart(2, '0')}`;
      if (d > TAIL_END.slice(0, 7)) break;
      v *= 1 + (id === 'CUSR0000SA0' ? 0.0022 : 0) + (r() - 0.5) * 0.01;
      if (a >= desde && a <= hasta) data.unshift({ year: String(a), period: `M${String(m).padStart(2, '0')}`, value: v.toFixed(3) });
    }
    return { seriesID: id, data };
  });
  return { status: 'REQUEST_SUCCEEDED', message: [], Results: { series } };
}

// Departamento del Tesoro: curva de rendimientos diaria de un año (CSV, más reciente primero).
function tesoroCsv(anio) {
  const cols = ['1 Mo', '1.5 Month', '2 Mo', '3 Mo', '4 Mo', '6 Mo', '1 Yr', '2 Yr', '3 Yr', '5 Yr', '7 Yr', '10 Yr', '20 Yr', '30 Yr'];
  const base = [4.3, 4.3, 4.28, 4.25, 4.2, 4.1, 3.95, 3.7, 3.65, 3.7, 3.85, 4.05, 4.5, 4.6];
  const filas = [];
  for (let d = `${anio}-01-02`; d <= `${anio}-12-31` && d <= TAIL_END; d = addDays(d, 1)) {
    const dia = new Date(d + 'T12:00:00Z').getUTCDay();
    if (dia === 0 || dia === 6) continue;
    const k = (Date.parse(d) - Date.parse('2025-01-01')) / 864e5 / 365;
    filas.unshift([`${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`, ...base.map((b, i) => (b - k * (0.6 - i * 0.03)).toFixed(2))].join(','));
  }
  return { __raw: ['Date,' + cols.map((c) => `"${c}"`).join(','), ...filas].join('\n') + '\n', type: 'text/csv' };
}

// Banco Mundial: página con el enlace a la planilla y la planilla mensual de precios (Pink Sheet).
function bancoMundialPagina() {
  return { __raw: '<a href="https://thedocs.worldbank.org/en/doc/x-0050012026/related/CMO-Historical-Data-Monthly.xlsx">Monthly prices</a>', type: 'text/html' };
}
function bancoMundialPlanilla() {
  const r = rng('bancomundial');
  const filas = [['World Bank Commodity Price Data (The Pink Sheet)'], ['Monthly prices in nominal US dollars, 1960 to present'], [], [],
    ['', 'Crude oil, average', 'Coal, Australian', 'Liquefied natural gas, Japan', 'Iron ore, cfr spot'],
    ['', '($/bbl)', '($/mt)', '($/mmbtu)', '($/dmtu)'],
    ['', 'CRUDE_PETRO', 'COAL_AUS', 'NGAS_JP', 'IRON_ORE']];
  const v = [70, 130, 11, 105];
  for (let a = 2014; a <= 2026; a++) for (let m = 1; m <= 12; m++) {
    const d = `${a}-${String(m).padStart(2, '0')}`;
    if (d >= TAIL_END.slice(0, 7)) break;
    filas.push([`${a}M${String(m).padStart(2, '0')}`, ...v.map((x, i) => (v[i] = x * (1 + (r() - 0.5) * 0.08)))]);
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Notes']]), 'AFOSHEET');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filas), 'Monthly Prices');
  return { __raw: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
}

// Banco de Corea (ECOS): cuadros, ítems y series mensuales con nombres en coreano.
const ECOS_TABLAS = [
  { STAT_CODE: '401Y015', STAT_NAME: '4.2.1.1. 수입물가지수(기본분류)', CYCLE: 'M', SRCH_YN: 'Y' },
  { STAT_CODE: '402Y014', STAT_NAME: '4.2.2.1. 수출물가지수(기본분류)', CYCLE: 'M', SRCH_YN: 'Y' },
  { STAT_CODE: '403Y001', STAT_NAME: '4.2.3.1. 수출물량지수 및 수출금액지수(기본분류)', CYCLE: 'M', SRCH_YN: 'Y' },
];
const ECOS_ITEMS = {
  '402Y014': [
    { GRP_CODE: 'Group1', ITEM_CODE: '*AA', ITEM_NAME: '총지수', CYCLE: 'M' },
    { GRP_CODE: 'Group1', ITEM_CODE: '3091AA', ITEM_NAME: 'D램', CYCLE: 'M' },
    { GRP_CODE: 'Group1', ITEM_CODE: '3092AA', ITEM_NAME: '플래시메모리', CYCLE: 'M' },
    { GRP_CODE: 'Group2', ITEM_CODE: 'W', ITEM_NAME: '원화기준', CYCLE: 'M' },
    { GRP_CODE: 'Group2', ITEM_CODE: 'D', ITEM_NAME: '달러기준', CYCLE: 'M' },
  ],
  '403Y001': [
    { GRP_CODE: 'Group1', ITEM_CODE: '*AA', ITEM_NAME: '총지수', CYCLE: 'M' },
    { GRP_CODE: 'Group1', ITEM_CODE: '309AA', ITEM_NAME: '반도체', CYCLE: 'M' },
    { GRP_CODE: 'Group2', ITEM_CODE: 'QB', ITEM_NAME: '수출물량지수', CYCLE: 'M' },
    { GRP_CODE: 'Group2', ITEM_CODE: 'VB', ITEM_NAME: '수출금액지수', CYCLE: 'M' },
  ],
};
function ecos(servicio, resto) {
  const partes = resto.split('/').filter(Boolean).map(decodeURIComponent);
  const fila = (rows) => ({ [servicio]: { list_total_count: rows.length, row: rows } });
  if (servicio === 'StatisticTableList') return fila(ECOS_TABLAS);
  if (servicio === 'StatisticItemList') return fila(ECOS_ITEMS[partes[0]] ?? []);
  const [cuadro, , desde, hasta, item1] = partes;
  const items = (ECOS_ITEMS[cuadro] ?? []).filter((i) => i.GRP_CODE === 'Group1' && (!item1 || i.ITEM_CODE === item1));
  const variantes = (ECOS_ITEMS[cuadro] ?? []).filter((i) => i.GRP_CODE === 'Group2');
  const rows = [];
  for (const it of items) for (const va of variantes) {
    const r = rng(cuadro + it.ITEM_CODE + va.ITEM_CODE);
    let v = 80;
    for (let y = Number(desde.slice(0, 4)); y <= Number(hasta.slice(0, 4)); y++) for (let m = 1; m <= 12; m++) {
      const t = `${y}${String(m).padStart(2, '0')}`;
      if (t < desde || t > '202610') continue;
      const crisis = t >= '202509';
      const memoria = /D램|플래시/.test(it.ITEM_NAME);
      v = Math.max(30, v * (1 + (r() - 0.5) * 0.08 + (crisis ? (memoria ? 0.13 : 0.035) : 0)));
      rows.push({ STAT_CODE: cuadro, ITEM_CODE1: it.ITEM_CODE, ITEM_NAME1: it.ITEM_NAME, ITEM_CODE2: va.ITEM_CODE, ITEM_NAME2: va.ITEM_NAME, UNIT_NAME: '2020=100', TIME: t, DATA_VALUE: v.toFixed(2) });
    }
  }
  return rows.length ? fila(rows) : { RESULT: { CODE: 'INFO-200', MESSAGE: '해당하는 데이터가 없습니다.' } };
}


// Índice Big Mac de The Economist: dos mediciones por año para algunos países.
function bigMacCsv() {
  const paises = [['ARG', 'ARS', 'Argentina', 0.95], ['USA', 'USD', 'United States', 1], ['BRA', 'BRL', 'Brazil', 0.85], ['CHL', 'CLP', 'Chile', 0.8], ['EUZ', 'EUR', 'Euro area', 0.92], ['CHE', 'CHF', 'Switzerland', 1.3], ['JPN', 'JPY', 'Japan', 0.6]];
  const filas = ['date,iso_a3,currency_code,name,local_price,dollar_ex,dollar_price,USD_raw'];
  for (let y = 2000; y <= 2026; y++) for (const m of ['01', '07']) {
    const us = 2.5 + (y - 2000) * 0.14;
    for (const [iso, cur, name, k] of paises) {
      const r = rng(`bm${iso}${y}${m}`)();
      const usd = us * k * (0.85 + r * 0.3);
      const tc = iso === 'USA' ? 1 : iso === 'ARG' ? Math.max(1, Math.exp((y - 2000) * 0.27)) : 1.5 + r;
      filas.push(`${y}-${m}-01,${iso},${cur},${name},${(usd * tc).toFixed(2)},${tc.toFixed(4)},${usd.toFixed(4)},${(usd / us - 1).toFixed(5)}`);
    }
  }
  return { __raw: filas.join('\n') + '\n', type: 'text/csv' };
}

const routes = [
  [/^\/raw\.githubusercontent\.com\/TheEconomist\/big-mac-data\/master\/output-data\/big-mac-full-index\.csv$/, () => bigMacCsv()],
  [/^\/api\.bls\.gov\/publicAPI\/v1\/timeseries\/data\/$/, (m, url, body) => blsJson(body)],
  [/^\/home\.treasury\.gov\/resource-center\/data-chart-center\/interest-rates\/daily-treasury-rates\.csv\/(\d{4})\/all$/, (m) => tesoroCsv(Number(m[1]))],
  [/^\/www\.worldbank\.org\/en\/research\/commodity-markets$/, () => bancoMundialPagina()],
  [/^\/thedocs\.worldbank\.org\/en\/doc\/[^/]+\/related\/CMO-Historical-Data-Monthly\.xlsx$/, () => bancoMundialPlanilla()],
  [/^\/ecos\.bok\.or\.kr\/api\/(StatisticTableList|StatisticItemList|StatisticSearch)\/[^/]+\/json\/kr\/\d+\/\d+\/?(.*)$/, (m) => ecos(m[1], m[2])],
  [/^\/www\.matteoiacoviello\.com\/gpr_files\/data_gpr_daily_recent\.xls$/, () => gpr()],
  [/^\/www\.cboe\.com\/us\/futures\/market_statistics\/settlement\/csv$/, () => cboeSettlement()],
  [/^\/services9\.arcgis\.com\/weJ1QsnbMYJlCHdG\/arcgis\/rest\/services\/Daily_Chokepoints_Data\/FeatureServer\/0\/query$/, (m, url) => portwatch(url)],
  [/^\/apicem\.matbarofex\.com\.ar\/api\/v2\/closing-prices$/, () => a3Cierres()],
  [/^\/apicem\.matbarofex\.com\.ar\/api\/v2\/market-position-data$/, () => a3Posiciones()],
  [/^\/mercados\.ambito\.com\/riesgopais\/variacion$/, () => ambitoRiesgo()],
  [/^\/open\.bymadata\.com\.ar\/vanoms-be-core\/rest\/api\/bymadata\/free\/cauciones$/, () => bymaCauciones()],
  [/^\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/([A-Za-z0-9.\-%^=]+)$/, (m) => yahooChart(decodeURIComponent(m[1]))],
  [/^\/dolarapi\.com\/v1\/dolares$/, () => fx.dol],
  [/^\/dolarapi\.com\/v1\/cotizaciones$/, () => fx.cot],
  [/^\/api\.argentinadatos\.com\/v1\/cotizaciones\/dolares\/([a-z]+)$/, (m) => dollarHistory(m[1])],
  [/^\/api\.argentinadatos\.com\/v1\/finanzas\/indices\/riesgo-pais\/ultimo$/, () => fx.rpu],
  [/^\/api\.argentinadatos\.com\/v1\/finanzas\/indices\/riesgo-pais$/, () => riesgoHistory()],
  [/^\/api\.argentinadatos\.com\/v1\/finanzas\/indices\/inflacion$/, () => fx.inf],
  [/^\/api\.argentinadatos\.com\/v1\/finanzas\/indices\/inflacionInteranual$/, () => fx.ia],
  [/^\/data912\.com\/live\/arg_stocks$/, () => expand(fx.stocks)],
  [/^\/data912\.com\/live\/arg_bonds$/, () => expand([...fx.bonds, ...EXTRA_BONOS])],
  [/^\/data912\.com\/live\/arg_notes$/, () => expand([...fx.notes, ...EXTRA_NOTAS])],
  [/^\/data912\.com\/live\/arg_cedears$/, () => expand(fx.cedears)],
  [/^\/data912\.com\/live\/arg_corp$/, () => expand(EXTRA_ONS)],
  [/^\/stats\.bis\.org\/api\/v1\/data\/WS_CBPOL\/.+$/, () => bisCsv()],
  [/^\/api\.bcra\.gob\.ar\/estadisticascambiarias\/v1\.0\/Cotizaciones\/([A-Z]{3})$/, (m, url) => bcraMoneda(m[1], url)],
  [/^\/data912\.com\/live\/usa_adrs$/, () => expand(fx.adrs.filter((a) => !['MELI', 'GLOB', 'VIST', 'DESP', 'BIOX', 'CAAP'].includes(a[0])))],
  [/^\/data912\.com\/live\/usa_stocks$/, () => expand(fx.adrs.filter((a) => ['MELI', 'GLOB', 'VIST', 'DESP', 'BIOX', 'CAAP'].includes(a[0])))],
  [/^\/data912\.com\/historical\/(stocks|bonds|cedears)\/([A-Z0-9.]+)$/, (m) => tickerHistory(m[1], m[2])],
  [/^\/api\.bcra\.gob\.ar\/estadisticas\/v4\.0\/monetarias\/78$/, () => bcraCompras()],
  [/^\/api\.bcra\.gob\.ar\/estadisticas\/v4\.0\/monetarias\/(\d+)$/, (m, url) => bcraSerie(Number(m[1]), url)],
  [/^\/api\.coingecko\.com\/api\/v3\/coins\/markets$/, () => fx.cg],
  [/^\/www\.mercadoagroganadero\.com\.ar\/dll\/hacienda2\.dll\/haciinfo000011$/, (m, url, body) => magIndice(body, 'I.N.M.A.G.')],
  [/^\/www\.mercadoagroganadero\.com\.ar\/dll\/hacienda2\.dll\/haciinfo000014$/, (m, url, body) => magIndice(body, 'I.G.M.A.G.')],
  [/^\/www\.mercadoagroganadero\.com\.ar\/dll\/hacienda1\.dll\/haciinfo000502$/, (m, url, body) => magCategorias(body)],
  [/^\/www\.bcr\.com\.ar\/es\/mercados\/mercado-de-granos\/cotizaciones\/cotizaciones-locales-0$/, () => bcrPizarra()],
];

http.createServer(async (req, res) => {
  let body = '';
  for await (const parte of req) body += parte;
  const url = new URL(req.url, 'http://x');
  const host = url.pathname.split('/')[1];
  if (FAIL.has(host)) { res.writeHead(503); return res.end('mock failure'); }
  for (const [re, fn] of routes) {
    const m = url.pathname.match(re);
    if (m) {
      const out = fn(m, url, body);
      if (out && out.__raw != null) {
        res.writeHead(200, { 'content-type': out.type, 'access-control-allow-origin': '*' });
        return res.end(out.__raw);
      }
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      return res.end(JSON.stringify(out));
    }
  }
  res.writeHead(404); res.end('not mocked: ' + url.pathname);
}).listen(PORT, () => console.log(`mock upstream en http://localhost:${PORT}`));
