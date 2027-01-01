/**
 * The world's list of aircraft. Every aircraft has one record and one id for life. Only `build` can make one and only `scrap` can end one,
 * so for every type: built = with airlines + with leasing companies + scrapped. `census` checks it.
 * Airlines and leasing companies hold aircraft in lots of the same type and year, and each lot lists its aircraft by id.
 */
import type { Sim } from './sim.ts';
import type { Airline, Leg, Plane, State } from './state.ts';
import { ITEMS } from './state.ts';
import { CFG } from './config.ts';
import { USUAL } from './service.ts';
import { aircraftFor } from './planner.ts';

/** Nationality marks, for the letters painted on the side. Other countries use their two-letter code. */
const MARK: Record<string, string> = { IN: 'VT', GB: 'G', FR: 'F', DE: 'D', IE: 'EI', IT: 'I', ES: 'EC', PT: 'CS', NL: 'PH', BE: 'OO', CH: 'HB', AT: 'OE', SE: 'SE', NO: 'LN', DK: 'OY', FI: 'OH', IS: 'TF', PL: 'SP', CZ: 'OK', HU: 'HA', RO: 'YR', GR: 'SX', TR: 'TC', RU: 'RA', UA: 'UR', CA: 'C', MX: 'XA', BR: 'PR', AR: 'LV', CL: 'CC', CO: 'HK', PE: 'OB', AU: 'VH', NZ: 'ZK', JP: 'JA', KR: 'HL', CN: 'B', HK: 'B', TW: 'B', SG: '9V', MY: '9M', TH: 'HS', ID: 'PK', PH: 'RP', VN: 'VN', PK: 'AP', BD: 'S2', LK: '4R', NP: '9N', AE: 'A6', QA: 'A7', SA: 'HZ', OM: 'A4O', KW: '9K', BH: 'A9C', IR: 'EP', IQ: 'YI', IL: '4X', JO: 'JY', LB: 'OD', EG: 'SU', MA: 'CN', DZ: '7T', TN: 'TS', ZA: 'ZS', KE: '5Y', ET: 'ET', NG: '5N', GH: '9G', TZ: '5H', CU: 'CU', PA: 'HP', VE: 'YV' };
const LET = (n: number, k: number) => { let s = ''; for (let i = 0; i < k; i++) { s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); } return s; };
/** The next free registration in a country. Numbers are stepped through so neighbours do not look alike. */
function register(st: State, country: string): string {
  const mark = MARK[country] ?? country, n = st.regs[mark] = (st.regs[mark] ?? 0) + 1; if (country === 'US') return `N${100 + (n * 389) % 900}${LET((n * 211 + Math.floor(n / 900)) % 676, 2)}`;
  return `${mark}-${n < 17576 ? LET(n * 7919 % 17576, 3) : LET(n, 4)}`;
}
/** Makes an aircraft. Nothing else may. `owner` is an airline's id, or 0 for a leasing company. */
export function build(st: State, type: number, built: number, owner: number, country: string, day: number): number {
  const id = st.nextPlane++; st.planes[id] = { t: type, s: ++st.types[type].serial, b: Math.round(built * 100) / 100, r: register(st, country), c: country, o: [[day, owner]] }; return id;
}
export const buildMany = (st: State, type: number, built: number, n: number, owner: number, country: string, day: number) => Array.from({ length: n }, () => build(st, type, built, owner, country, day));
/** Hands aircraft to an airline or a leasing company. The registration changes with the country, and a name does not travel. */
export function pass(st: State, ids: number[], owner: number, country: string | null, day: number): void {
  for (const id of ids) { const p = st.planes[id]; p.o.push([day, owner]); if (p.o.length > 12) p.o.splice(1, 1); delete p.name; delete p.earn; delete p.cab; if (country && country !== p.c) { p.c = country; p.r = register(st, country); } }
}
/** Turns a passenger aircraft into a cargo one. It stays the same aircraft, with the same id and past, and gets a new build plate. */
export function convert(st: State, id: number, to: number): void { const p = st.planes[id]; st.types[p.t].scrapped++; p.t = to; p.s = ++st.types[to].serial; delete p.cab; }
export function scrap(st: State, ids: number[]): void { for (const id of ids) { st.types[st.planes[id].t].scrapped++; delete st.planes[id]; } }
/** The code painted on a plate inside the door: type and build number. */
export const plate = (s: Sim, p: Plane) => `${s.world.aircraft[p.t].id}-${String(p.s).padStart(5, '0')}`;
/** Counts the whole world. Returns what is wrong, or nothing. */
export function census(s: Sim): string[] {
  const st = s.state, bad: string[] = [], seen = new Set<number>(), held = st.types.map(() => 0);
  const look = (ids: number[], n: number, type: number, who: string) => { if (ids.length !== n) bad.push(`${who} says ${n} ${s.world.aircraft[type].id} but lists ${ids.length}`); for (const id of ids) { if (seen.has(id)) bad.push(`aircraft ${id} is in two places`); seen.add(id); const p = st.planes[id]; if (!p) bad.push(`aircraft ${id} at ${who} has no record`); else if (p.t !== type) bad.push(`aircraft ${id} is the wrong type`); held[type]++; } };
  for (const a of st.airlines) { for (const l of a.fleet) look(l.ids, l.n, l.type, a.name); for (const x of a.shop ?? []) look(x.lot.ids, 1, x.lot.type, `${a.name}'s workshop`); } for (const l of st.pool) look(l.ids, l.n, l.type, 'leasing companies');
  for (const a of st.airlines) { for (const x of a.lets ?? []) if (x.to && !st.airlines.find(b => b.id === x.to)?.fleet.some(l => l.sub === a.id && l.ids[0] === x.id)) bad.push(`aircraft ${x.id} is rented out but not with its renter`); for (const l of a.fleet) if (l.sub && !st.airlines.find(b => b.id === l.sub)?.lets?.some(x => x.id === l.ids[0] && x.to === a.id)) bad.push(`aircraft ${l.ids[0]} has no owner`); }
  st.types.forEach((t, i) => { if (t.serial !== held[i] + t.scrapped) bad.push(`${s.world.aircraft[i].id}: built ${t.serial}, held ${held[i]}, scrapped ${t.scrapped}`); });
  if (Object.keys(st.planes).length !== seen.size) bad.push(`${Object.keys(st.planes).length} records for ${seen.size} aircraft`);
  const regs = Object.values(st.planes).map(p => p.r); if (new Set(regs).size !== regs.length) bad.push('two aircraft share a registration'); return bad;
}
/** Games saved before aircraft had ids: each group becomes that many single aircraft. */
export function adopt(st: State, types: number): void {
  // Games saved before service and marketing start with what is usual for each type.
  for (const a of st.airlines) if (!a.set) { a.set = { ...USUAL[a.style] }; a.tier = a.image; a.known = { [a.country]: a.player ? 0.5 : 0.6 }; a.most = a.fleet.reduce((n, l) => n + l.n, 0); }
  // Cargo aircraft joined the list of types later, and so did two lines of the accounts.
  for (const a of st.airlines) for (const r of [a.now, a.last, ...a.last12]) while (r.length < ITEMS) r.push(0);
  while (st.types.length < types) st.types.push({ rate: 0, made: 0, queue: [], active: 0, serial: 0, scrapped: 0 });
  if (st.planes) return; st.planes = {}; st.nextPlane = 1; st.regs = {}; for (const t of st.types) { t.serial = 0; t.scrapped = 0; }
  const all = [...st.airlines.flatMap(a => a.fleet.map(l => ({ l, al: a.id, c: a.country }))), ...st.pool.map(l => ({ l, al: 0, c: 'IE' }))].sort((p, q) => p.l.built - q.l.built);
  for (const { l, al, c } of all) l.ids = buildMany(st, l.type, l.built, l.n, al, c, st.day);
}

// ---------- who flies what ----------
/** Routes of one type, sorted into groups that one aircraft could fly in turn because they all touch the same airport. Each route gives its need in aircraft. */
export function groups(s: Sim, al: Airline, type: number, legs: Leg[] = s.legsOf(al)): { home: number; need: number; legs: [Leg, number][] }[] {
  let left = legs.filter(l => l.type === type && l.end > s.state.day).map(l => [l, aircraftFor(s, al, type, s.legKm[l.id], l.freq)] as [Leg, number]); const out: { home: number; need: number; legs: [Leg, number][] }[] = [];
  while (left.length) {
    const at = new Map<number, number>(); for (const [l, u] of left) for (const p of [l.a, l.b]) at.set(p, (at.get(p) ?? 0) + u + (al.bases.includes(p) ? 1e-3 : 0));
    const home = [...at].reduce((m, x) => x[1] > m[1] ? x : m)[0], mine = left.filter(([l]) => l.a === home || l.b === home); out.push({ home, need: mine.reduce((t, x) => t + x[1], 0), legs: mine }); left = left.filter(([l]) => l.a !== home && l.b !== home);
  }
  return out;
}
const DAY = 1 - CFG.cost.spareShare;
/** Whole aircraft needed to fly a list of routes. */
export const aircraftNeeded = (s: Sim, al: Airline, type: number, legs?: Leg[]) => groups(s, al, type, legs).reduce((n, g) => n + Math.ceil(g.need / DAY - 0.05), 0);
/** Time lost because an aircraft at one airport cannot start flights from another. The group with most room left keeps its free time usable. */
export function stranded(s: Sim, al: Airline, type: number): number {
  const g = groups(s, al, type); if (g.length < 2) return 0; const waste = g.map(x => Math.max(0, Math.ceil(x.need / DAY - 0.05) * DAY - x.need)); return waste.reduce((a, b) => a + b, 0) - Math.max(...waste);
}
export interface Duty { id: number; home: number; busy: number; legs: { leg: number; flights: number; share: number }[] }
/** Gives every aircraft of an airline a home airport and its flights for a usual week. Routes that never meet go to different aircraft. */
export function rota(s: Sim, al: Airline): Duty[] {
  const out: Duty[] = [];
  for (const type of s.fleetCount(al).keys()) {
    const all = al.fleet.filter(l => l.type === type).flatMap(l => l.ids).sort((a, b) => a - b), show = new Set((al.lets ?? []).filter(x => !x.to).map(x => x.id)), ids = all.filter(i => !show.has(i)), open: Duty[] = ids.map(id => ({ id, home: al.bases[0], busy: 0, legs: [] })); let i = 0;
    for (const g of groups(s, al, type)) {
      if (i >= open.length) i = open.length - 1; if (i < 0) break; let d = open[i]; d.home = g.home; let started = i;
      for (const [l, u] of g.legs) { let rest = u; while (rest > 1e-6) { const last = i >= open.length - 1, take = last ? rest : Math.min(rest, DAY - d.busy); if (take > 1e-6) { d.busy += take; d.legs.push({ leg: l.id, flights: l.freq * take / u, share: take / u }); rest -= take; } if (rest > 1e-6) { d = open[++i]; d.home = g.home; } } }
      void started; i++;
    }
    out.push(...open, ...all.filter(i => show.has(i)).map(id => ({ id, home: al.bases[0], busy: 0, legs: [] })));
  }
  return out;
}
/** Books last month's route results to the aircraft that flew them. */
export function credit(s: Sim, al: Airline): void {
  const by = new Map(s.legsOf(al).map(l => [l.id, l])); for (const d of rota(s, al)) { const p = s.state.planes[d.id]; p.earn = (p.earn ?? 0) + d.legs.reduce((t, x) => t + (by.get(x.leg)?.profit ?? 0) * x.share, 0); }
}

// ---------- saving ----------
/** The list column by column, which takes far less room than one object for each aircraft. */
export function pack(planes: Record<number, Plane>) {
  const id = Object.keys(planes).map(Number), P = id.map(i => planes[i]), rare = (k: 'name' | 'earn' | 'cab') => P.flatMap((p, i) => p[k] === undefined ? [] : [[i, p[k]]]);
  return { id: id.map((x, i) => i ? x - id[i - 1] : x), t: P.map(p => p.t), s: P.map(p => p.s), b: P.map(p => p.b), r: P.map(p => p.r).join(' '), c: P.map(p => p.c).join(''), o: P.map(p => p.o.flat()), name: rare('name'), earn: rare('earn'), cab: rare('cab') };
}
export function unpack(x: ReturnType<typeof pack>): Record<number, Plane> {
  const out: Record<number, Plane> = {}, r = x.r.split(' '), P: Plane[] = []; let id = 0;
  x.id.forEach((d, i) => { id += d; const o: [number, number][] = []; for (let k = 0; k < x.o[i].length; k += 2) o.push([x.o[i][k], x.o[i][k + 1]]); P.push(out[id] = { t: x.t[i], s: x.s[i], b: x.b[i], r: r[i], c: x.c.slice(i * 2, i * 2 + 2), o }); });
  for (const [i, v] of x.name) P[i as number].name = v as string; for (const [i, v] of x.earn) P[i as number].earn = v as number; for (const [i, v] of x.cab ?? []) P[i as number].cab = v as [number, number]; return out;
}
