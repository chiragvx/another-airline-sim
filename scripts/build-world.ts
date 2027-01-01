/** Turns the public source files and the hand-made tables into data/world.json. */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCsv, readCsv } from './csv.ts';
import type { World, AirportData, CityData, CountryData, Mark } from '../src/sim/world-types.ts';

const D = new URL('../data/', import.meta.url).pathname;
const RAW = D + 'raw/', HAND = D + 'hand/', KNOWN = D + 'known/';
const FIRST = 1960, LAST = 2025;
const YEARS = Array.from({ length: 14 }, (_, i) => 1960 + i * 5);
const hand = JSON.parse(readFileSync(HAND + 'countries.json', 'utf8'));
const interp = (pts: [number, number][], x: number, log = true): number => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], t = (x - x0) / (x1 - x0);
    return log && y0 > 0 && y1 > 0 ? y0 * (y1 / y0) ** t : y0 + (y1 - y0) * t;
  }
  return pts[pts.length - 1][1];
};
const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const r = Math.PI / 180, s = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
};
const warn: string[] = [];

// ---------- countries ----------
const iso = readCsv(RAW + 'codes.csv');
const to2 = new Map(iso.map(r => [r['ISO3166-1-Alpha-3'], r['ISO3166-1-Alpha-2']]));
const cname = new Map(iso.map(r => [r['ISO3166-1-Alpha-2'], r['CLDR display name']]));
const gdpPts = new Map<string, [number, number][]>(), popPts = new Map<string, [number, number][]>();
for (const r of readCsv(RAW + 'maddison.csv')) {
  const c = to2.get(r.country_code) ?? (r.country_code === 'SUN' ? 'SU' : undefined), y = +r.year;
  if (!c || y < 1950 || !r.gdp_per_capita) continue;
  (gdpPts.get(c) ?? gdpPts.set(c, []).get(c)!).push([y, +r.gdp_per_capita]);
}
for (const r of readCsv(RAW + 'pop.csv')) {
  const c = to2.get(r['Country Code']); if (!c) continue;
  (popPts.get(c) ?? popPts.set(c, []).get(c)!).push([+r.Year, +r.Value]);
}
popPts.set('TW', [[1960, 10.8e6], [1980, 17.9e6], [2000, 22.2e6], [2025, 23.4e6]]);
for (const [c, p] of Object.entries(hand.gdpFallback) as [string, [number, number][]][]) if (!gdpPts.has(c)) gdpPts.set(c, p);
// Former Soviet states: before their own series starts, follow the Soviet average.
for (const c of hand.sameMarket.SU.members as string[]) {
  const own = gdpPts.get(c), su = gdpPts.get('SU'); if (!own || !su) continue;
  const f = own[0]; if (f[0] > 1961) gdpPts.set(c, [...su.filter(p => p[0] < f[0]).map(p => [p[0], p[1] * f[1] / interp(su, f[0])] as [number, number]), ...own]);
}
const gdpAt = (c: string, y: number) => {
  const p = gdpPts.get(c); if (!p) return 3000;
  const end = p[p.length - 1]; return y <= end[0] ? interp(p, y) : end[1] * (1 + (c === 'IN' ? 0.055 : c === 'CN' ? 0.045 : 0.018)) ** (y - end[0]);
};

// ---------- airports and cities ----------
type Oa = Record<string, string>;
const oa = new Map<string, Oa>(); const oaById = new Map<string, string>();
for (const r of readCsv(RAW + 'airports.csv')) if (r.iata_code && (!oa.has(r.iata_code) || r.type === 'large_airport')) { oa.set(r.iata_code, r); oaById.set(r.id, r.iata_code); }
const runways = new Map<string, number[]>();
for (const r of readCsv(RAW + 'runways.csv')) {
  const c = oaById.get(r.airport_ref), m = +r.length_ft * 0.3048;
  if (c && r.closed !== '1' && m >= 1400) (runways.get(c) ?? runways.set(c, []).get(c)!).push(m);
}
const places = (JSON.parse(readFileSync(RAW + 'places.json', 'utf8')).features as { properties: Record<string, any> }[]).map(f => f.properties);
const regionOf = (c: string): string => {
  if (c === 'IN') return 'IN';
  const r = iso.find(x => x['ISO3166-1-Alpha-2'] === c)!, sub = r['Sub-region Name'], reg = r['Region Name'], mid = r['Intermediate Region Name'];
  if (['US', 'CA'].includes(c)) return 'NA';
  if (['TR', 'CY', 'GE', 'AM', 'AZ', 'KZ', 'UZ'].includes(c)) return 'EU';
  if (c === 'EG' || c === 'IR' || sub === 'Western Asia') return 'ME';
  if (reg === 'Europe') return 'EU'; if (reg === 'Africa') return 'AF'; if (reg === 'Oceania') return 'OC';
  if (sub === 'Southern Asia') return 'SA'; if (sub === 'South-eastern Asia') return 'SE';
  if (sub === 'Eastern Asia' || c === 'TW') return 'EA';
  void mid; return 'LA';
};
interface Row { iata: string; city: string; pax: number; conn: number; tour: number; open: number; close: number | null }
const rows: Row[] = readFileSync(HAND + 'airports.txt', 'utf8').split('\n').filter(l => l && l[0] !== '#').map(l => {
  const p = l.trim().split(/\s+/);
  return { iata: p[0], city: p[1].replace(/_/g, ' '), pax: +p[2], conn: +p[3], tour: +p[4], open: p[5] && p[5] !== '-' ? +p[5] : 1900, close: p[6] && p[6] !== '-' ? +p[6] : null };
});
const known: Record<number, Map<string, number>> = {};
const loadKnown = (y: number, f: string, k = 1) => { const m = known[y] ??= new Map(); for (const r of readCsv(KNOWN + f)) m.set(r.iata, +r.passengers * k); };
loadKnown(2019, 'passengers-2019.csv'); loadKnown(2019, 'passengers-india-2019-20.csv'); loadKnown(2000, 'passengers-2000.csv');
loadKnown(2025, 'passengers-2025.csv'); loadKnown(2025, 'passengers-india-2025-26.csv');
loadKnown(1960, 'passengers-1961.csv', 0.95); known[1960].set('MDW', 6.9e6);
known[2025].set('NMI', 1e5);

const cityIdx = new Map<string, number>(); const cities: CityData[] = []; const airports: AirportData[] = [];
for (const r of rows) {
  const a = oa.get(r.iata); if (!a) { warn.push('no airport ' + r.iata); continue; }
  const lat = +a.latitude_deg, lon = +a.longitude_deg, country = a.iso_country;
  let ci = cityIdx.get(r.city);
  if (ci === undefined) {
    const near = places.filter(p => p.POP_MAX > 0 && Math.abs(p.LATITUDE - lat) < 1.2 && km({ lat, lon }, { lat: p.LATITUDE, lon: p.LONGITUDE }) < 85);
    const score = (p: any) => p.POP_MAX * Math.exp(-km({ lat, lon }, { lat: p.LATITUDE, lon: p.LONGITUDE }) / 40);
    const best = near.sort((x, y) => score(y) - score(x))[0];
    let pop: number[];
    if (best) {
      const pts = [1950, 1955, 1960, 1965, 1970, 1975, 1980, 1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025].filter(y => best['POP' + y] > 0).map(y => [y, best['POP' + y]] as [number, number]);
      // Cities the UN series leaves out follow their country's population.
      const cp = popPts.get(country);
      pop = YEARS.map(y => pts.length > 3 ? interp(pts, y) : best.POP_MAX / 1000 * (cp ? interp(cp, y) / interp(cp, 2010) : 1));
    } else { warn.push('no population for ' + r.city); pop = YEARS.map(() => 60); }
    ci = cities.length; cityIdx.set(r.city, ci);
    cities.push({ name: r.city.replace(/ (CR|UK)$/, ''), country, lat, lon, region: regionOf(country), tourism: r.tour, airports: [], pop: pop.map(x => Math.round(x)), od: [], connecting: [] });
  }
  cities[ci].airports.push(airports.length);
  airports.push({ iata: r.iata, name: a.name, city: ci, lat, lon, runway: Math.round(Math.max(1800, ...(runways.get(r.iata) ?? []))), open: r.open, close: r.close, target: [], mark: [], capacity: [], capacityMark: [] });
}

// ---------- traffic targets ----------
// Passengers carried worldwide, millions (ICAO totals, rounded; 1960-1969 include a Soviet estimate; 2020 is the trend without Covid).
const WORLD: [number, number][] = [[1960, 120], [1965, 215], [1970, 383], [1975, 534], [1980, 748], [1985, 899], [1990, 1165], [1995, 1304], [2000, 1674], [2005, 1970], [2010, 2628], [2015, 3560], [2019, 4460], [2020, 4540], [2025, 4950]];
const paxRows = parseCsv(readFileSync(RAW + 'pax.csv', 'utf8')); const ph = paxRows.find(r => r[0] === 'Country Name')!;
const wb = new Map<string, [number, number][]>();
for (const r of paxRows) { const c = to2.get(r[1]); if (c) { const p = r.slice(4).map((v, i) => [+ph[i + 4], +v] as [number, number]).filter(p => p[1] > 0 && p[0] <= 2019); if (p.length > 5) wb.set(c, p); } }
const GROW25: Record<string, number> = { NA: 1.05, EU: 1.05, IN: 1.28, SA: 1.2, ME: 1.18, EA: 1.06, SE: 0.98, LA: 1.12, AF: 1.15, OC: 1.02 };
const countryTotal = (c: string, y: number) => gdpAt(c, y) ** 1.35 * interp(popPts.get(c) ?? [[1960, 1e5]], y);
const fit = (y: number) => {
  // Raw estimate from country traffic, income, and how the city has grown relative to its country.
  const raw = airports.map((a, i) => {
    const r = rows[i], c = cities[a.city], base = known[2019].get(a.iata) ?? r.pax * 1e6;
    if (y < a.open || (a.close && y >= a.close)) return 0;
    if (y > 2019) {
      const p25 = known[2025].get(a.iata) ?? base * GROW25[c.region] * (c.country === 'RU' ? 0.85 : c.country === 'UA' ? 1 : 1) * (a.iata === 'CTU' ? 0.32 : 1);
      return y === 2025 ? p25 : base > 0 ? base * (p25 / base) ** ((y - 2019) / 6) : 0;
    }
    const model = countryTotal(c.country, y) / countryTotal(c.country, 2019);
    const w = wb.get(c.country); let idx = model * (y < 1995 ? 0.8 : 1);
    if (w && w[0][0] <= 1975) { const wy = Math.max(y, w[0][0]); let v = interp(w, wy) / interp(w, 2019); if (y < wy) v *= countryTotal(c.country, y) / countryTotal(c.country, wy) * 0.75; idx = v ** 0.65 * model ** 0.35; }
    const popC = interp(popPts.get(c.country) ?? [[1960, 1]], y) / interp(popPts.get(c.country) ?? [[1960, 1]], 2019);
    const k = YEARS.findIndex(t => t >= y), rel = (c.pop[k] / c.pop[12]) / popC;
    const resort = c.tourism === 3 ? Math.exp(-0.014 * (2019 - y)) : 1;
    const size = (base / 20e6) ** (0.22 * (2019 - y) / 59);
    return base * idx * Math.min(2, Math.max(0.3, rel)) ** 0.5 * resort * size;
  });
  // An airport that has not opened yet leaves its share with the city's other airports.
  if (y <= 2019) for (const c of cities) {
    const open = c.airports.filter(i => raw[i] > 0), shut = c.airports.filter(i => raw[i] === 0 && y < airports[i].open && rows[i].pax > 0);
    if (!open.length || !shut.length) continue;
    const s = open.reduce((t, i) => t + rows[i].pax, 0), all = s + shut.reduce((t, i) => t + rows[i].pax, 0), k = Math.min(3.2, (all / s) ** 0.9);
    for (const i of open) raw[i] *= k;
  }
  return raw;
};
const nearestKnown = (y: number) => y === 1960 || y === 2000 ? known[y] : y === 2025 ? known[2025] : undefined;
const raws = YEARS.map(fit);
// First match the published airport figures, spreading each correction over nearby years, then fit the rest to the world total.
const anchor: Record<number, Map<string, number>> = {};
for (const l of readFileSync(HAND + 'anchors.txt', 'utf8').split('\n')) { if (!l || l[0] === '#') continue; const p = l.trim().split(/\s+/), m = anchor[+p[0]] = new Map<string, number>(); for (let i = 1; i < p.length; i += 2) m.set(p[i], +p[i + 1] * 1e6); }
const pinAt = (y: number, c: string) => known[y]?.get(c) ?? anchor[y]?.get(c);
const corr = YEARS.map(() => new Map<number, number>());
airports.forEach((a, i) => {
  const pts: [number, number][] = [];
  for (const y of [1960, 1970, 1980, 1990, 2000, 2010]) { const k = pinAt(y, a.iata), v = raws[YEARS.indexOf(y)][i]; if (k && v) pts.push([y, k / v]); }
  if (!pts.length) return;
  pts.push([2019, 1]);
  YEARS.forEach((y, t) => { if (y < 2019) corr[t].set(i, interp(pts, y)); });
});
YEARS.forEach((y, t) => {
  const fixed = nearestKnown(y), v = raws[t].map((x, i) => x * (corr[t].get(i) ?? 1));
  const want = interp(WORLD, y) * 1e6 * 1.69 * (y < 1990 ? 0.97 : 1);
  if (y < 2019) {
    const pinned = (i: number) => fixed?.has(airports[i].iata) || corr[t].has(i);
    const sPin = v.reduce((s, x, i) => s + (pinned(i) ? x : 0), 0), sFree = v.reduce((s, x, i) => s + (pinned(i) ? 0 : x), 0);
    const k = Math.min(1.8, Math.max(0.35, (want - sPin) / sFree));
    v.forEach((x, i) => { if (!pinned(i)) v[i] = x * k; });
    console.log(y, 'free airports scaled by', k.toFixed(2), 'world', (v.reduce((s, x) => s + x, 0) / 1e6).toFixed(0), 'want', want / 1e6 | 0);
  }
  v.forEach((x, i) => { const k = fixed?.get(airports[i].iata); airports[i].target.push(Math.round(k ?? x)); airports[i].mark.push(k ? 'known' : 'estimated'); });
});

// ---------- capacity ----------
const capHand = new Map<string, [number, number][]>();
for (const r of readCsv(HAND + 'capacity.csv')) (capHand.get(r.iata) ?? capHand.set(r.iata, []).get(r.iata)!).push([+r.year, +r.moves_per_day]);
const EFF = [1, 1, 1.75, 2.3, 2.9, 3.3, 3.7, 4];
airports.forEach((a, i) => {
  const eff = EFF[Math.min(7, Math.max(1, runways.get(a.iata)?.length ?? 1))];
  let prev = 0;
  YEARS.forEach((y, t) => {
    const open = y >= a.open || (a.open < 2100 && y === 2025 && a.open === 2025);
    const pmove = interp([[1960, 34], [1970, 52], [1980, 72], [1990, 78], [2000, 86], [2010, 98], [2019, 108], [2025, 112]], y);
    const need = a.target[t] / 365 / pmove, rw = eff * interp([[1960, 330], [1980, 470], [2000, 610], [2025, 740]], y);
    const est = Math.max(need * 1.2, Math.min(rw, need * 1.7 + 40));
    const h = capHand.get(a.iata); let v = est;
    if (h && y >= h[0][0] - 9) v = y < h[0][0] ? Math.min(est, h[0][1]) : interp(h, y);
    v = open ? Math.round(Math.max(v, y <= 2019 && !h ? prev : 0)) : 0; prev = v;
    a.capacity.push(v); a.capacityMark.push('estimated');
  });
  void i;
});

// ---------- true origin and destination demand ----------
const connEra = (y: number) => interp([[1960, 0.5], [1978, 0.65], [1990, 0.95], [2000, 1], [2025, 1]], y, false);
for (const c of cities) YEARS.forEach((y, t) => {
  let all = 0, conn = 0;
  for (const i of c.airports) { all += airports[i].target[t]; conn += airports[i].target[t] * rows[i].conn * connEra(y); }
  c.od.push(Math.round(all - conn)); c.connecting.push(all ? +(conn / all).toFixed(3) : 0);
});

// ---------- economy ----------
const monthly = (rs: Record<string, string>[], d: string, v: string) => new Map(rs.filter(r => r[v]).map(r => [r[d].slice(0, 7), +r[v]]));
const oilN = monthly(readCsv(RAW + 'wti.csv'), 'observation_date', 'WTISPLC');
for (const [k, v] of monthly(readCsv(RAW + 'wti-recent.csv'), 'Date', 'Price')) if (!oilN.has(k)) oilN.set(k, v);
const cpiM = monthly(readCsv(RAW + 'cpi.csv'), 'Date', 'Index'), bond = monthly(readCsv(RAW + 'bond.csv'), 'Date', 'Rate');
const cpi25 = Array.from({ length: 12 }, (_, m) => cpiM.get(`2025-${String(m + 1).padStart(2, '0')}`)).filter((x): x is number => !!x).reduce((s, x, _, a) => s + x / a.length, 0);
const oil: number[] = [], cpi: number[] = [], realRate: number[] = [];
let lastC = 29.4, lastO = 3, lastB = 4.5;
for (let y = FIRST; y <= 2026; y++) for (let m = 1; m <= 12; m++) {
  const k = `${y}-${String(m).padStart(2, '0')}`; if (y === 2026 && !oilN.has(k)) break;
  lastC = cpiM.get(k) ?? lastC; lastO = oilN.get(k) ?? lastO; lastB = bond.get(k) ?? lastB;
  const c3 = cpiM.get(`${y - 3}-${String(m).padStart(2, '0')}`) ?? lastC;
  oil.push(+(lastO * cpi25 / lastC).toFixed(2)); cpi.push(+(lastC / cpi25).toFixed(4));
  realRate.push(+Math.max(0.005, Math.min(0.08, lastB / 100 - ((lastC / c3) ** (1 / 3) - 1) + 0.005)).toFixed(4));
}
const big = ['US', 'JP', 'DE', 'GB', 'FR', 'CN', 'IN', 'BR', 'IT', 'CA'];
const wg = (y: number) => big.reduce((s, c) => s + gdpAt(c, y) * interp(popPts.get(c)!, y), 0);
const mood = Array.from({ length: 2027 - FIRST }, (_, i) => { const y = FIRST + i, g = wg(y) / wg(y - 1) - 1, avg = (wg(y) / wg(y - 8)) ** (1 / 8) - 1; return +Math.max(0.8, Math.min(1.2, 1 + (g - avg) * 6)).toFixed(3); });

// ---------- the rest ----------
const day = (s: string) => Math.round((Date.parse(s + 'T00:00:00Z') - Date.UTC(1960, 0, 1)) / 864e5);
const used = new Set(cities.map(c => c.country));
const countries: CountryData[] = [...used].sort().map(c => {
  if (!gdpPts.has(c)) warn.push('no income data: ' + c);
  return { code: c, name: cname.get(c) ?? c, region: regionOf(c), tax: hand.taxRate[c] ?? hand.taxRate.default, fuelTax: hand.fuelTax[c] ?? 1, privateFrom: hand.privateFrom[c] ?? 1960, gdp: Array.from({ length: LAST - FIRST + 1 }, (_, i) => Math.round(gdpAt(c, FIRST + i))) };
});
const generic = new Set('air airline airlines airways aviation lines express jet cargo international national service services charter fly flight flights group aero regional transport the and of de limited ltd inc company wings sky north south east west new world royal american global trans blue red star sun'.split(' '));
const realNames = [...new Set(readFileSync(RAW + 'airlines.dat', 'utf8').split('\n').flatMap(l => { const r = parseCsv(l)[0] ?? []; return [r[1] ?? '', r[5] ?? '']; }).flatMap(s => s.toLowerCase().split(/[^a-z]+/)).filter(w => w.length > 3 && !generic.has(w)))].sort();
const world: World = {
  version: 1, firstYear: FIRST, targetYears: YEARS, countries, cities, airports,
  aircraft: readCsv(HAND + 'aircraft.csv').map(r => ({ id: r.id, name: r.name, maker: r.maker, cls: r.class as 'P', seats: +r.seats, range: +r.range_km, speed: +r.speed_kmh, fuel: +r.fuel_kg_km, runway: +r.runway_m, price: +r.price_m * 1e6, first: +r.first, last: r.last ? +r.last : null })),
  events: readCsv(HAND + 'events.csv').map(r => ({ id: r.id, name: r.name, start: day(r.start), peakEnd: day(r.peak_end), recoveryDays: +r.recovery_months * 30, scope: r.scope ? r.scope.split(' ') : [], demand: r.demand ? +r.demand : 1, grounds: r.note.startsWith('grounds=') ? r.note.slice(8) : null, note: r.note })),
  economy: { oil, cpi, realRate, mood }, seasons: hand.seasons, closed: hand.closed, blockedPairs: hand.blockedPairs, domesticShare: hand.domesticShare, sameMarket: hand.sameMarket, language: hand.language, ties: hand.ties, realNames,
};
writeFileSync(D + 'world.json', JSON.stringify(world));
console.log(`cities ${cities.length}, airports ${airports.length}, countries ${countries.length}, aircraft ${world.aircraft.length}, events ${world.events.length}, oil months ${oil.length}, real name words ${realNames.length}`);
if (warn.length) console.log('WARN', warn.join('; '));
