/** Runs the simulation away from the screen, so neither blocks the other. */
import type { World } from '../src/sim/world-types.ts';
import { INCHES, PITCH, RANGE, adGain, adPrice, advertise, belief, effect, groupOf, holds, leaving, opened, partsOf, refit, refitCost, refitWeeks, score, screensMost, seenGain, setChoice, tripsIn, type Ad, type Effect, type Leaving } from '../src/sim/service.ts';
import { carry, regionIdx, spaceOf, withFreighters } from '../src/sim/cargo.ts';
import { FIRST_YEAR, answer, foundGroup, groupWith, joinGroup, leaveGroup, leavePact, levelOf, links, meets, propose, welcome } from '../src/sim/partners.ts';
import { LC, clubPlan, clubWorth, cutPoints, endClub, mayCard, mayClub, setClub, startClub } from '../src/sim/loyalty.ts';
import { barrelAt, fix, fixedPrice, fixedShare, surcharge } from '../src/sim/fuel.ts';
import { endFee, letCost, offer, quote, recall, withdraw, type Terms } from '../src/sim/lets.ts';
import { I, ITEMS, type Airline, type Leg, type Patch, type Strategy } from '../src/sim/state.ts';
import { Sim } from '../src/sim/sim.ts';
import { CFG, RUNWAY_SLACK, STYLES, type StyleId } from '../src/sim/config.ts';
import { aircraftFor, evaluate } from '../src/sim/planner.ts';
import { plate, rota, type Duty } from '../src/sim/planes.ts';
import { sheet, summary } from '../src/sim/managers.ts';
import { buySlots, climate, coming, controlled, crowding, expectedPax, fund, giveSlots, growOffer, lateOf, lost, mayTrade, moves, nightRule, partFree, partLoad, partRoom, refuses, slotPrice, slotSeller } from '../src/sim/airports.ts';
import { leaseDebt, lenderLeases, purse } from '../src/sim/finance.ts';
import { blockHours, marketValue, rentAt, fuelPrice } from '../src/sim/costs.ts';
import { checkGoals, ctx, finder, newPlay, soldRoute, tick, type Play } from '../src/sim/play.ts';
import { Rng, dateOf, dayOf } from '../src/sim/util.ts';
import { bet, buyOut, buyPrice, buyWhy, carried, challenge, meeting, peace, say, stakeOf } from '../src/sim/story.ts';
import type { AirlineInfo, FeudView, Past, Run, Setup, AirportInfo, Full, Me, PlaneInfo, PlaneRow, LetRow, Preview, Rank, RouteIdea, RouteRow, Cargo, ClubInfo, PartnerIdea, Partners, Fuel, Service, Speed, Tick, TypeOffer, Network, TypeRow, Gone } from './protocol.ts';

interface Begin { airport: string; style: StyleId; name: string; capital: number; edge: number; all?: boolean }
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, t);
const sum = (a: number[], n = 12) => a.slice(-n).reduce((p, q) => p + q, 0);

let world: World, s: Sim | null = null, meId = -1, speed: Speed = 'pause', timer = 0, slow = true, held = false, play: Play | null = null, sentMonth = -1, sentAt = 0, running: Run | null = null;

// ---------- describing the game ----------
const price = (al: Airline, l: { a: number; b: number; group?: string }, fare: number) => s!.usualFare(s!.pair(s!.cityOf[l.a], s!.cityOf[l.b])) * s!.fareRatio(al, fare, l);
function rivalsOn(al: Airline, a: number, b: number, goods = false) {
  const k = s!.pair(s!.cityOf[a], s!.cityOf[b]); let n = 0, p = 0, f = 0;
  for (const l of s!.state.legs) if (l.al !== al.id && l.end > s!.state.day && s!.freight(l.type) === goods && s!.pair(s!.cityOf[l.a], s!.cityOf[l.b]) === k) { const o = s!.byId.get(l.al)!; n++; p += price(o, l, l.fare) * l.freq; f += l.freq; }
  return { n, price: f ? p / f : 0, flights: f };
}
/** Why a route makes or loses money, in one sentence. */
function why(al: Airline, l: Leg, r: { n: number; price: number }): string {
  if (s!.freight(l.type)) return whyCargo(l); const mine = price(al, l, l.fare), gap = r.n ? mine / r.price - 1 : 0, goal = s!.loadGoal(al), full = Math.round(l.load * 100), who = r.n === 1 ? 'One rival flies' : `${r.n} rivals fly`;
  const against = Math.abs(gap) < 0.04 ? 'your fare is about the same as theirs' : `your fare is ${Math.round(Math.abs(gap) * 100)}% ${gap > 0 ? 'above' : 'below'} theirs`;
  if (l.start > s!.state.day || !l.pax) return 'Flights have not started yet.';
  if (l.profit < 0) {
    if (s!.state.day - l.opened < 120) return `This route is new and ${full}% full. Give it a few months.`;
    if (l.load < goal - 0.08) return r.n ? gap < -0.04 ? `${who} here too. Even with your fare ${Math.round(-gap * 100)}% below theirs, your flights are only ${full}% full.` : `${who} here too and ${against}, so your flights are only ${full}% full.` : `Too few people make this trip for the seats you offer. Your flights are ${full}% full.`;
    return r.n && gap < -0.08 ? `Flights are ${full}% full, but ${against}, which is too low to cover the cost.` : `Flights are ${full}% full, but the fare does not cover the cost. Try a higher fare or a cheaper aircraft.`;
  }
  if (l.load > 0.9) return 'Nearly every seat is taken and people are being turned away. Add flights or raise the fare.';
  return r.n ? `${who} here too and ${against}. Your flights are ${full}% full and pay their way.` : `You have this route to yourself, and flights are ${full}% full.`;
}
function whyCargo(l: Leg): string {
  if (l.start > s!.state.day || !l.cargo) return 'Flights have not started yet.'; const full = Math.round(l.load * 100), [o, b] = l.cargo, a = world.cities[s!.cityOf[l.a]].name, c = world.cities[s!.cityOf[l.b]].name;
  const lean = Math.max(o, b) > Math.min(o, b) * 1.6 ? ` Much more leaves ${o > b ? a : c} than comes back${l.via === undefined ? ', so a trip home through a third city may do better' : ''}.` : '';
  return l.profit < 0 ? `The space is ${full}% full, which does not cover the cost.${lean}` : `The space is ${full}% full and pays its way.${lean}`;
}
const REGIONS: Record<string, string> = { AF: 'Africa', EA: 'East Asia', EU: 'Europe', IN: 'India and its neighbours', LA: 'Central America', ME: 'Middle East', NA: 'North America', OC: 'Australia and the Pacific', SA: 'South America', SE: 'Southeast Asia' };
function cargoFacts(al: Airline, legs: Leg[], year: number[]): Cargo {
  const S = s!, K = S.state.cargo!, home = regionIdx(world, S.cityOf[al.bases[0]]), at = new Map(world.cities.map((c, i) => [regionIdx(world, i), c.region])), idle = rota(S, al).filter(d => d.busy < 0.02).map(d => d.id);
  return { lanes: [...at].map(([r, code]) => ({ region: REGIONS[code] ?? code, out: K.rate[home * 10 + r], back: K.rate[r * 10 + home] })).sort((p, q) => q.out - p.out), past: K.past, haul: al.haul ?? {}, express: 0, income: year[I.CARGO], handling: year[I.HANDLE], tonnes: legs.reduce((t, l) => t + (l.cargo ? l.cargo[0] + l.cargo[1] : 0), 0),
    best: legs.filter(l => l.cargo).sort((p, q) => q.cargo![2] - p.cargo![2]).slice(0, 5).map(l => ({ id: l.id, a: l.a, b: l.b, left: l.cargo![2] })), freighters: al.fleet.reduce((t, l) => t + (S.freight(l.type) ? l.n : 0), 0),
    parcel: al.parcel ? { share: al.parcel.share, level: al.parcel.level, until: al.parcel.until, fined: al.parcel.fined ?? 0 } : null, why: S.parcelOffer(al, 0.25, 1).why, shop: (al.shop ?? []).map(x => ({ reg: S.state.planes[x.lot.ids[0]].r, to: x.to, until: x.until })),
    could: idle.flatMap(id => { const lot = al.fleet.find(l => l.ids.includes(id))!, to = lot.owned ? S.freighterOf(lot.type) : -1; return to < 0 ? [] : [{ id, reg: S.state.planes[id].r, type: lot.type, to, cost: S.convertCost(lot.type) }]; }).slice(0, 12) };
}
function partnerFacts(al: Airline): Partners {
  const S = s!, g = groupWith(S, al.id), rows = links(S).filter(([a, b]) => a === al || b === al).map(([a, b, level]) => { const o = a === al ? b : a, p = S.state.pacts?.find(p => p.a === o.id && p.b === al.id || p.b === o.id && p.a === al.id); return { id: o.id, name: o.name, country: o.country, level, trust: p?.trust ?? 1, since: p?.since ?? g?.since ?? 0, until: p?.until ?? 0, income: al.joint?.[o.id] ?? 0 }; }).sort((p, q) => q.income - p.income);
  return { open: opened(S, al, 'partners'), list: rows, year: sum(al.jointYear ?? []), months: (al.jointYear ?? []).length, group: g ? { id: g.id, name: g.name, members: g.members.map(id => ({ id, name: S.byId.get(id)?.name ?? '' })), leaving: g.out?.[al.id] ?? 0 } : null, groups: (S.state.groups ?? []).map(g => ({ id: g.id, name: g.name, members: g.members.length })), era: S.year >= FIRST_YEAR };
}
function clubFacts(al: Airline): ClubInfo {
  const S = s!, c = al.club, w = c ? clubWorth(S, al) : null; return { why: mayClub(S, al), card: mayCard(S, al), club: c ? { since: c.since, give: c.give, top: c.top, card: c.card, members: c.members, owed: c.owed, angry: c.cut !== undefined && S.state.day - c.cut < LC.sulk ? c.cut + LC.sulk : 0, last: c.last ?? null, drew: w?.drew ?? 0, cost: w?.cost ?? 0, bank: w?.bank ?? 0 } : null };
}
function describe(): Me | null {
  const al = s!.byId.get(meId); if (!al) return null;
  const legs = s!.legsOf(al), n = Math.min(12, al.ebitdar.length), year = n ? sum(al.ebitdar) * 12 / n : 0, D = s!.state.day;
  const routes: RouteRow[] = legs.map(l => { const goods = s!.freight(l.type), r = rivalsOn(al, l.a, l.b, goods); return { goods, via: l.via ?? -1, cargo: l.cargo ?? null, id: l.id, a: l.a, b: l.b, type: l.type, freq: l.freq, fare: l.fare, price: price(al, l, l.fare), km: s!.legKm[l.id], load: l.load, pax: l.pax, profit: l.profit, locked: l.locked, rivals: r.n, why: why(al, l, r), starting: l.start > D || !l.pax, when: l.when ?? -1, late: lateOf(s!, l.a, l.b, l.when), exp: l.exp ?? -1, img: belief(al, l), group: groupOf(s!, al, l), own: l.group ?? '', set: l.set ?? null, seats: s!.seats(al, l.type, l) }; });
  const lines = al.last12.reduce((t, m) => t.map((x, i) => x + m[i]), new Array(ITEMS).fill(0) as number[]);
  return {
    service: service(al, legs), fuel: fuelFacts(al, legs), cargo: cargoFacts(al, legs, lines), partners: partnerFacts(al), club: clubFacts(al),
    id: al.id, name: al.name, country: al.country, style: al.style, base: al.bases[0], founded: al.founded, strategy: { ...al.strategy },
    fortune: al.value * al.stake, cash: purse(al), loans: al.loans, leases: leaseDebt(al), value: al.value, stake: al.stake, stage: al.stage, rescued: al.rescued, cashDays: s!.cashDays(al), leverage: s!.leverage(al), creditLeft: Math.max(0, year * CFG.finance.maxLeverage - al.loans - lenderLeases(al)),
    image: al.image, punctual: al.punctual, safety: al.safety, change: al.change ? { to: al.change.to, part: al.change.cabin ? al.change.refit : Math.min(1, al.change.months / CFG.change.crewMonths) } : null, changeWait: Math.max(0, CFG.change.yearsBetween - (D - al.lastChange) / 365),
    rank: s!.state.airlines.filter(x => x.value > al.value).length + 1, load: al.load, pax: al.pax,
    fleet: [...s!.fleetCount(al)].map(([type, k]) => { const lots = al.fleet.filter(l => l.type === type); return { type, n: k, owned: lots.reduce((t, l) => t + (l.owned ? l.n : 0), 0), age: s!.ageOf(al, type), rent: lots.reduce((t, l) => t + l.rent * l.n, 0), spare: Math.max(0, s!.spare(al, type)) }; }).sort((p, q) => q.n - p.n),
    orders: al.orders.map(o => ({ type: o.type, n: o.n, months: wait(o.type, o.day), day: o.day, ahead: (x => x && { name: x.al.name, fee: x.fee })(s!.placeAhead(al, o.type, o.day)) })), planes: planeRows(al), lets: letRows(al), routes,
    month: al.last, year: lines, months: al.last12.length, years: al.years, valueHist: al.valueHist, revenue: al.revenue, op: al.op,
    sheets: al.sheets?.length ? al.sheets : [sheet(s!, al)], yearSheets: al.yearSheets ?? [], log: (al.log ?? []).slice(-200).reverse(), did: summary(s!, al),
  };
}
function fuelFacts(al: Airline, legs: Leg[]): Fuel {
  const S = s!, i = S.monthIndex, now = fuelPrice(S.barrel), was = fuelPrice(S.fareFuel), home = S.homeFuel(al), fixed = fixedShare(S, al), burn = al.burn ?? 0;
  return { barrel: S.barrel, was: barrelAt(S, i - 3), past: Array.from({ length: 37 }, (_, k) => barrelAt(S, i - 36 + k)), offer: fixedPrice(S), burn, fixed, bill: burn * home * now, extra: burn * home * (now - was) * (1 - fixed), add: surcharge(S, { ...al, surcharge: 1 }) - 1, surcharge: al.surcharge ?? 0, slow: !!al.slow, tanker: !!al.tanker,
    hedges: (al.hedges ?? []).map(h => ({ share: h.share, price: h.price, until: h.until, gain: h.kg * home * (now - fuelPrice(h.price)) })), hedged: al.hedged ?? [], losers: now > was * 1.05 ? legs.filter(l => l.profit < 0 && l.opened < S.state.day - 60).sort((p, q) => p.profit - q.profit).slice(0, 3).map(l => ({ id: l.id, a: l.a, b: l.b })) : [], news: al.fuelNews && S.state.day - al.fuelNews.day < 45 ? { was: al.fuelNews.was, now: al.fuelNews.now } : null };
}
function service(al: Airline, legs: Leg[]): Service {
  const routes: Record<string, number> = {}; for (const l of legs) { const g = groupOf(s!, al, l); routes[g] = (routes[g] ?? 0) + 1; } const cab = new Map<string, Service['cabins'][0]>(), busy = new Set((al.refits ?? []).flatMap(r => r.ids));
  for (const lot of al.fleet) if (!s!.freight(lot.type)) for (const id of lot.ids) { const c = s!.state.planes[id].cab ?? [al.density, 0], k = [lot.type, c[0], c[1], busy.has(id)].join(); (cab.get(k) ?? cab.set(k, { type: lot.type, density: c[0], rows: c[1], ids: [], busy: busy.has(id) }).get(k)!).ids.push(id); }
  const seen = new Map<string, number>(); for (const l of legs) for (const p of [l.a, l.b]) { const c = world.cities[s!.cityOf[p]].country; seen.set(c, (seen.get(c) ?? 0) + l.pax * 30.4); } for (const c of [al.country, ...Object.keys(al.spend ?? {}), ...Object.keys(al.known)]) if (!seen.has(c)) seen.set(c, 0);
  const open = (w: 'service' | 'marketing' | 'groups' | 'cabins') => opened(s!, al, w);
  return {
    set: al.set, range: RANGE[al.style], groups: al.groups ?? {}, exp: al.exp ?? score(s!, partsOf(s!, al)), parts: partsOf(s!, al), screens: screensMost(s!.year), opens: { service: open('service'), marketing: open('marketing'), groups: open('groups'), cabins: open('cabins') }, all: !!al.all, routes, house: al.density, layouts: al.layouts ?? [], cabins: [...cab.values()],
    known: [...seen].sort((p, q) => q[1] - p[1]).slice(0, 30).map(([c, n]) => { const t = tripsIn(s!, c), b = al.spend?.[c] ?? 0; return { country: c, share: al.known[c] ?? 0, budget: b, trips: t, suggest: t * CFG.marketing.price, holds: holds(adGain(s!, c, b) + seenGain(s!, n, c)) }; }),
    ads: (al.ads ?? []).map(a => ({ kind: a.kind, leg: a.leg ?? 0, country: a.country ?? '', until: a.until, cost: a.cost })), autoAds: !!al.autoAds, adCost: al.adCost ?? 0,
  };
}
/** Idle aircraft are counted type by type: as many as the flights can do without, and only ones with nothing to do. */
function planeRows(al: Airline): PlaneRow[] { const left = new Map([...s!.fleetCount(al).keys()].map(t => [t, Math.floor(s!.spare(al, t) + 0.3)])), show = new Set(al.lets?.map(x => x.id)); return rota(s!, al).map(d => { const r = planeRow(al, d), n = left.get(r.type) ?? 0; r.idle = false; if (d.busy < 0.02 && n > 0 && !show.has(d.id) && !al.refits?.some(x => x.ids.includes(d.id))) { r.idle = true; left.set(r.type, n - 1); } return r; }); }
function letRows(al: Airline): LetRow[] {
  return (al.lets ?? []).flatMap(x => { const lot = x.lot ?? al.fleet.find(l => l.ids.includes(x.id)); if (!lot) return []; const p = s!.state.planes[x.id], q = letCost(s!, lot); return [{ id: x.id, type: lot.type, reg: p.r, name: x.name ?? p.name ?? '', built: p.b, owned: lot.owned, to: x.to ? s!.byId.get(x.to)!.name : '', rent: x.rent ?? 0, left: x.left ?? 0, held: x.held ?? 0, paid: x.paid ?? 0, market: q.market, cost: q.cost, fee: endFee(x), ask: x.ask, years: x.years, raise: x.raise, dep: x.dep, safe: x.safe, again: x.again }]; });
}
function planeRow(al: Airline, d: Duty): PlaneRow {
  const p = s!.state.planes[d.id], lot = al.fleet.find(l => l.ids.includes(d.id))!; return { id: d.id, type: p.t, plate: plate(s!, p), reg: p.r, name: p.name ?? '', built: p.b, owned: lot.owned, home: d.home, busy: d.busy, earn: p.earn ?? 0, idle: s!.spare(al, p.t) >= 0.7 };
}
/** Months until a new order placed now, or on an earlier day, is delivered. */
function wait(type: number, upTo = Infinity): number { const t = s!.state.types[type], q = t.queue.reduce((n, o) => n + (o.day <= upTo ? o.n : 0), 0); return Math.max(1, Math.ceil((300 - (upTo === Infinity ? 0 : s!.state.day - upTo)) / 30.4), Math.ceil(q / Math.max(0.5, t.rate || 4))) + (upTo === Infinity ? 1 : 0); }
function ranks(): Rank[] {
  return s!.state.airlines.slice().sort((a, b) => b.value - a.value).map(a => ({ id: a.id, name: a.name, country: a.country, style: a.style, value: a.value, fleet: s!.fleetSize(a), pax: a.pax, margin: sum(a.op) / Math.max(1, sum(a.revenue)), mine: a.id === meId, rise: a.valueHist.length > 12 ? a.value - a.valueHist[a.valueHist.length - 13] : 0 }));
}
/** The rival boss and how things stand between the two airlines. */
function feudOf(al: Airline): FeudView | null {
  const S = s!, p = play!, f = p.feud, foe = f && S.byId.get(f.id); if (!f || !foe) return null; const c = ctx(S, al, p, new Rng(1)), price = (x: Leg, o: Airline) => S.usualFare(S.pair(S.cityOf[x.a], S.cityOf[x.b])) * S.fareRatio(o, x.fare), both = meeting(S, al, foe), at = f.fight && both.find(([l]) => S.pair(S.cityOf[l.a], S.cityOf[l.b]) === S.pair(S.cityOf[f.fight!.a], S.cityOf[f.fight!.b]));
  const count = f.fight && carried(S, f.fight.a, f.fight.b, al.id, foe.id);
  return { id: foe.id, name: foe.name, boss: f.boss, seed: f.id * 7919 + S.state.seed, mood: f.mood, heat: f.heat, quote: say(f, f.fight ? 'raid' : 'hi'), won: f.won, lost: f.lost, met: f.met, truce: f.truce && f.truce > S.state.day ? f.truce : 0, value: foe.value, stake: stakeOf(c),
    fight: f.fight && count ? { a: f.fight.a, b: f.fight.b, leg: at?.[0].id ?? -1, until: f.fight.until, share: count[0] + count[1] ? count[0] / (count[0] + count[1]) : 0.5, past: f.fight.past, me: count[0], them: count[1], fares: at ? [price(at[0], al), price(at[1], foe)] : [0, 0] } : null,
    bet: f.dare ? { until: f.dare.until, stake: f.dare.stake, me: al.value / f.dare.me - 1, them: foe.value / f.dare.them - 1 } : null,
    both: both.map(([l, h]) => ({ leg: l.id, a: l.a, b: l.b, me: l.pax, them: h.pax, mine: price(l, al), theirs: price(h, foe) })), log: f.log.slice(-12).reverse() };
}
/** The rival and the deals in force, for the overview. */
function gameOf(): Full['game'] {
  const al = s!.byId.get(meId), p = play!; if (!al) return null; const r = s!.byId.get(p.rival);
  return {
    feud: feudOf(al), rival: r ? { id: r.id, name: r.name, value: r.value } : null,
    deals: p.effects.filter(e => e.kind !== 'crack').map(e => e.kind === 'grant' ? { kind: 'grant', a: e.a, b: e.b, amount: e.monthly, until: e.started ? e.until : e.by, started: e.started } : e.kind === 'fuel' ? { kind: 'fuel', a: -1, b: -1, amount: e.oil, until: e.until, started: true } : { kind: 'sold', a: (e as { a: number }).a, b: (e as { b: number }).b, amount: 0, until: (e as { until: number }).until, started: true }),
  };
}
function sendFull() {
  const st = s!.state, L = st.legs.filter(l => l.end > st.day && l.start <= st.day), legs = new Int32Array(L.length * 7);
  L.forEach((l, i) => legs.set([l.id, l.al, l.a, l.b, l.flown.type, l.flown.freq, Math.round(blockHours(world.aircraft[l.flown.type], s!.legKm[l.id]) * 60)], i * 7));
  const gone = s!.byId.has(meId) ? null : st.closed.find(c => c.id === meId) ?? null;
  const full: Full = {
    day: st.day, me: describe(), ended: gone && { name: gone.name, reason: gone.reason, peak: gone.peak, founded: gone.founded, closed: gone.closed, years: gone.years }, legs, airportPax: Int32Array.from(st.airportYear.map((x, i) => x || (st.fresh ? st.airportPax[i] : expectedPax(s!, i)))), airportWant: Int32Array.from(world.airports, (_, i) => expectedPax(s!, i)), slotUse: Float32Array.from(world.airports.map((_, i) => s!.slotLoad(i))), delay: Float32Array.from(st.air.delay), growth: Float32Array.from(world.airports.map((_, i) => growth(i))),
    ranks: ranks(), news: st.news.slice(-120), goals: checkGoals(s!, play!, meId), pages: play!.moments ?? [], run: running, game: gameOf(), oil: s!.oil(), price: st.price, active: st.airlines.length, ever: st.airlines.length + st.closed.length, alone: !!st.alone, year: s!.year, worldPax: st.worldPax,
  };
  sentMonth = s!.month; post({ ev: 'full', full }, [legs.buffer]);
}
/** Yearly growth an airport expects over the next five years. */
const growth = (i: number) => { const a = expectedPax(s!, i), b = expectedPax(s!, i, s!.yearFrac + 5); return a > 0 && b > 0 ? (b / a) ** 0.2 - 1 : 0; };
function sendTick(took = 0) { const t: Tick = { day: s!.state.day, speed, cash: (al => al ? purse(al) : 0)(s!.byId.get(meId)), took }; post({ ev: 'tick', tick: t }); }

/** Everything about an airport beyond its traffic. */
function airportFacts(i: number, known: boolean) {
  const a = world.airports[i], A = s!.state.air, al = s!.byId.get(meId), load = partLoad(s!, i), c = coming(s!, i), b = al?.slots?.[i], sell = al ? slotSeller(s!, al, i) : null, used = al ? s!.slotsOf(al, i) : 0, rented = (b?.rented ?? []).reduce((t, r) => t + r.n, 0), y = s!.year;
  return {
    parts: load.map((x, p) => ({ load: x, delay: A.late[i * 4 + p], free: al ? partRoom(s!, al, i, p) : partFree(s!, i, p) })), delay: A.delay[i], moves: moves(s!, i), other: A.other[i], cap: s!.capacity(i), room: al ? s!.slotRoom(al, i) : 0,
    land: CFG.cost.landingSeat * 180 * A.fee[i], head: CFG.cost.paxFee * A.fee[i], weather: Array.from({ length: 12 }, (_, m) => climate(a.lat, a.lon, m)), sky: A.sky[i],
    night: nightRule(a.iata, y), crowd: crowding(s!, i), growth: growth(i), work: s!.demand.work(a.city), runway: a.runway, tooLong: world.aircraft.map((_, t) => t).filter(t => world.aircraft[t].runway > a.runway + RUNWAY_SLACK && world.aircraft[t].first <= y && (world.aircraft[t].last ?? 9999) >= y - 10),
    coming: c && { add: c.add, year: c.year, state: c.state, mine: c.mine === meId }, refused: refuses(s!, i), held: A.held[i]?.n ?? 0, known: { pax: known }, share: s!.slotsAt(i) ? used / (moves(s!, i) * 3.5) : 0,
    mine: al && (used || b) ? { used, spare: b?.n ?? 0, sell: b ? mayTrade(b) : 0, out: b?.out ?? 0, rented, rent: (b?.rented ?? []).reduce((t, r) => t + r.rent, 0), lose: b && b.n > 0 && controlled(s!, i) && used < (used + b.n) * CFG.slots.useShare ? Math.max(0, CFG.slots.useDays - (s!.state.day - b.since)) : -1 } : null,
    price: slotPrice(s!, i), seller: sell && { name: sell.al.name, n: sell.n, price: sell.price }, grow: al ? growOffer(s!, i) : null,
  };
}

// ---------- the clock ----------
const PACE: Record<Speed, number> = { pause: 0, watch: 20000, cruise: 1000, fast: 2000, max: 0 };
function run() {
  clearTimeout(timer); if (!s || speed === 'pause') return;
  timer = setTimeout(step, PACE[speed]) as unknown as number;
}
/** True when a world event reaches an airline's country. */
function touches(name: string, home: string): boolean { const e = s!.fate.events(s!.year).find(e => e.name === name); return !!e && e.scope.some(x => x === '*' || x === home || (x.includes('~') && x.split('~').some(r => r === home || (r === 'EUR' && world.countries.find(c => c.code === home)?.region === 'EU')))); }
function step() {
  if (!s || speed === 'pause') return;
  const self = !!running?.auto;
  // Time stands still while a window is open, unless the airline runs itself.
  if (held && !self) { timer = setTimeout(step, 150) as unknown as number; return; }
  const t0 = performance.now(), was = s.state.news.length ? s.state.news[s.state.news.length - 1] : null, alive = s.byId.has(meId), stage = s.byId.get(meId)?.stage ?? 0, months = speed === 'fast' || speed === 'max';
  if (months) s.stepMonth(); else s.stepDay();
  const fresh = s.state.news.slice(was ? s.state.news.indexOf(was) + 1 : 0), al = s.byId.get(meId), big = al && fresh.some(n => n.al === null && touches(n.text, al.country)), over = !!running?.until && s.state.day >= running.until;
  if (over || alive && !al && !self) speed = 'pause';
  // A world event or a cash crisis brings the game down to a pace you can react to.
  else if (slow && !self && speed === 'fast' && (big || (al && al.stage === 2 && stage < 2))) speed = 'cruise';
  tick(s, play!, meId);
  // One more day, so that the last year is in the books and in the charts.
  if (over) { s.stepDay(); tick(s, play!, meId); s.news(`The run is over. It is ${dateOf(s.state.day).y}.`, null); running!.until = 0; }
  // At full speed the screen follows about once a second. Drawing more often would only slow the years down.
  const now = performance.now(); if (over || speed === 'pause' || (alive && !al) || (speed === 'max' ? now - sentAt > 900 : months || s.month !== sentMonth)) { sentAt = now; sendFull(); }
  const took = performance.now() - t0; sendTick(took);
  clearTimeout(timer); if (speed !== 'pause') timer = setTimeout(step, speed === 'max' ? 0 : Math.max(10, PACE[speed] - took)) as unknown as number;
}
/** The run so far, for its charts and its list of events. */
function past(): Past {
  const S = s!, st = S.state, al = S.byId.get(meId), c = al ? null : st.closed.find(c => c.id === meId), me = al ?? c, from = dayOf(st.startYear), home = me?.country, marks: Past['marks'] = [];
  for (const e of S.fate.events(S.year)) if (e.start >= from && e.start <= st.day && e.demand !== 1 && (e.scope[0] === '*' || home && touches(e.name, home))) marks.push({ day: e.start, text: e.name, mine: false });
  if (me) { marks.push({ day: me.founded, text: `${me.name} is founded`, mine: true }); for (const g of checkGoals(S, play!, meId)) if (g.done !== null) marks.push({ day: g.done, text: `Milestone: ${g.text}`, mine: true }); for (const x of play!.story ?? []) marks.push({ day: x.day, text: x.text, mine: true }); }
  if (c) marks.push({ day: c.closed, text: `${c.name} closes: ${c.reason}`, mine: true });
  return { start: st.startYear, world: st.past ?? [], run: running, marks: marks.sort((p, q) => q.day - p.day), mine: me ? { name: me.name, style: me.style, founded: me.founded, closed: c?.closed ?? 0, reason: c?.reason ?? '', years: me.years, places: al?.places ?? c?.places ?? [], bought: play!.buys ?? 0 } : null };
}

/** Who decides about everything in an airline: its managers, or the player. */
function own(al: Airline, auto: boolean) { Object.assign(al.strategy, { all: auto, autopilot: auto, mayOpen: auto, mayOrder: auto }); al.autoAds = auto; if (auto) al.all = true; }
// ---------- questions and actions from the screen ----------
const ops: Record<string, (...a: any[]) => unknown> = {
  world(w: World) { world = withFreighters(w); },
  /** Opens a world. Nobody has founded an airline in it yet. */
  start(o: Setup) {
    clearTimeout(timer); s = new Sim(world, { seed: o.luck, startYear: o.year, empty: true, rules: o.rules }); meId = -1; held = false; running = { until: 0, auto: !o.air || o.air.auto, setup: o, from: s.state.day }; if (o.years) running.until = dayOf(o.year + o.years);
    const a = o.air; if (a) { const al = s.found({ airport: a.airport, style: a.style, name: a.name || undefined, capital: a.capital, edge: a.edge, empty: !a.auto, strategy: a.strategy }); if (a.auto) own(al, true); meId = al.id; }
    play = newPlay(s, o.luck); speed = 'pause'; sendFull(); sendTick();
  },
  past,
  /** Carries on for some more years, or with no end. */
  more(years: number) { running ??= { until: 0, auto: false, setup: null, from: s!.state.day }; running.until = years ? dayOf(s!.year + years, s!.month) : 0; speed = 'max'; run(); sendFull(); sendTick(); return null; },
  /** Hands the airline to its managers, or back to the player. */
  auto(v: boolean) { const al = s!.mine(meId); own(al, v); running ??= { until: 0, auto: v, setup: null, from: s!.state.day }; running.auto = v; sendFull(); return null; },
  /** Founds the player's airline in the world that is open, the first one or another after the last one closed. */
  found(o: Begin) { if (s!.byId.has(meId)) return 'You already run an airline here.'; if (s!.state.airlines.length >= CFG.maxActive) return 'The world is full right now. Let some time pass and try again.'; const al = s!.found({ airport: o.airport, style: o.style, name: o.name || undefined, capital: o.capital, edge: o.edge, empty: true }); if (o.all) al.all = true; meId = al.id; if (running) running.auto = false; play = newPlay(s!, Math.floor(s!.state.day * 7919 + al.id)); sendFull(); sendTick(); return null; },
  load(text: string) { const o = JSON.parse(text); if (o.game !== 'airline-game' || !o.sim) throw new Error('This is not a saved game'); s = Sim.load(world, o.sim); meId = o.me; running = o.run ?? null; clearTimeout(timer); play = o.play ?? null; if (play) delete play.open;
    // Games saved before there were targets and prizes: what is already reached pays nothing.
    if (!play) { play = newPlay(s, s.state.seed + s.state.day); play.goals = o.goals ?? {}; checkGoals(s, play, meId, true); }
    speed = 'pause'; sendFull(); sendTick(); },
  save() { return JSON.stringify({ game: 'airline-game', version: 2, me: meId, play, run: running, sim: s!.save() }); },
  speed(v: Speed) { speed = v; run(); sendTick(); },
  hold(v: boolean) { held = v; },
  challenge(id: number) { const e = challenge(ctx(s!, s!.mine(meId), play!, new Rng(1)), id); sendFull(); return e; },
  bet() { const e = bet(ctx(s!, s!.mine(meId), play!, new Rng(1))); sendFull(); return e; },
  peace() { const r = new Rng(0); r.s = play!.rng; const said = peace(ctx(s!, s!.mine(meId), play!, r)); play!.rng = r.s; sendFull(); return said; },
  buyOut(id: number) { const e = buyOut(s!, s!.mine(meId), id, play!); sendFull(); sendTick(); return e; },
  /** Destinations from an airport. Without a type, every aircraft the airline could get today is tried. */
  find(from: number, type: number): RouteIdea[] { const al = s!.mine(meId), own = new Set(s!.fleetCount(al).keys()), all = world.aircraft.map((_, i) => i).filter(i => own.has(i) || s!.mayBuy(al.country, i) && s!.onOffer(al, i) > 0).filter(i => s!.freight(i) === (al.style === 'cargo' || type === -2 && [...own].every(t => s!.freight(t)))); return finder(s!, al, from, type >= 0 ? [type] : type === -2 ? [...own] : all, own).filter(f => !soldRoute(s!, play!, from, f.to)); },
  slow(v: boolean) { slow = v; },
  airport(i: number): AirportInfo {
    const c = s!.cityOf[i], by = new Map<number, number>(), D = s!.state.day; for (const l of s!.state.legs) if ((l.a === i || l.b === i) && l.end > D) by.set(l.al, (by.get(l.al) ?? 0) + l.freq);
    const a = world.airports[i], ys = world.targetYears, y = Math.min(ys.length - 1, Math.max(0, Math.round((s!.year - ys[0]) / 5)));
    const best = s!.partners(c).slice(0, 8).map(to => { const k = s!.pair(c, to); let f = 0; const r = new Set<number>(); for (const l of s!.state.legs) if (l.end > D && s!.pair(s!.cityOf[l.a], s!.cityOf[l.b]) === k) { f += l.freq; if (l.al !== meId) r.add(l.al); } return { to: s!.mainAirport(to), people: s!.demandNow[k] * s!.stim[k] / 365, flights: f, rivals: r.size }; }).filter(x => x.to >= 0);
    return { i, pax: s!.state.airportYear[i] || s!.state.airportPax[i], expected: a.target[y], slot: s!.slotLoad(i), best, ...airportFacts(i, a.mark[y] === 'known'), mayBase: a.open <= s!.year && !(a.close && a.close <= s!.year), airlines: [...by].sort((p, q) => q[1] - p[1]).slice(0, 8).map(([id, flights]) => ({ id, name: s!.byId.get(id)!.name, flights, mine: id === meId })) };
  },
  airline(id: number): AirlineInfo | null { const a = s!.byId.get(id); if (!a) return null; const me = s!.byId.get(meId); return { buy: me ? buyPrice(me, a, play!) : 0, buyWhy: me ? buyWhy(s!, me, a, play!) : '', debt: a.loans, id, name: a.name, country: a.country, style: a.style, base: a.bases[0], founded: a.founded, value: a.value, peak: a.peak, fleet: s!.fleetSize(a), routes: s!.legsOf(a).length, margin: sum(a.op) / Math.max(1, sum(a.revenue)), image: a.image, exp: a.exp ?? -1, known: a.known[a.country] ?? 0, pax: a.pax, stage: a.stage, years: a.years, mine: id === meId }; },
  /** An airline's aircraft by type and its routes, for its page. */
  network(id: number): Network | null { const a = s!.byId.get(id); if (!a) return null; return { fleet: [...s!.fleetCount(a)].map(([type, n]) => ({ type, n, age: s!.ageOf(a, type) })).sort((p, q) => q.n - p.n), routes: s!.legsOf(a).filter(l => l.end > s!.state.day).map(l => ({ a: l.a, b: l.b, type: l.type, freq: l.freq, load: l.load, km: s!.legKm[l.id], price: s!.freight(l.type) ? 0 : price(a, l, l.fare) })).sort((p, q) => q.freq - p.freq) }; },
  /** Every aircraft type that exists by now or soon will, whoever may buy it. */
  catalog(): TypeRow[] {
    const al = s!.byId.get(meId), own = al ? s!.fleetCount(al) : new Map<number, number>(), flying = world.aircraft.map(() => 0); for (const a of s!.state.airlines) for (const l of a.fleet) flying[l.type] += l.n;
    return world.aircraft.map((t, type) => { const made = t.first <= s!.year && (t.last === null || t.last >= s!.year + 1), lots = s!.state.pool.filter(p => p.type === type), stock = lots.reduce((n, p) => n + p.n, 0), age = lots.length ? s!.yearFrac - Math.max(...lots.map(p => p.built)) : 0; return { type, used: al ? s!.onOffer(al, type) : stock, rent: rentAt(t, age, s!.state.tight), price: t.price, months: wait(type), made, own: own.get(type) ?? 0, fits: !al || s!.mayBuy(al.country, type) && (al.style !== 'cargo' || !!t.freight), flying: flying[type], stock }; }).filter(o => { const t = world.aircraft[o.type]; return o.flying || o.stock || o.made || t.first > s!.year && t.first <= s!.year + 3; });
  },
  /** Airlines that are gone, newest first. */
  closed(): Gone[] { return s!.state.closed.slice().reverse().map(c => ({ id: c.id, name: c.name, country: c.country, style: c.style, founded: c.founded, closed: c.closed, peak: c.peak, reason: c.reason, mine: c.player })); },
  offers(): TypeOffer[] {
    const al = s!.mine(meId), own = s!.fleetCount(al);
    return world.aircraft.map((t, type) => { const made = t.first <= s!.year && (t.last === null || t.last >= s!.year + 1), lots = s!.state.pool.filter(p => p.type === type), used = s!.onOffer(al, type), age = lots.length ? s!.yearFrac - Math.max(...lots.map(p => p.built)) : 0; return { type, used, rent: rentAt(t, age, s!.state.tight), price: t.price, months: wait(type), made, own: own.get(type) ?? 0, fits: s!.mayBuy(al.country, type) }; }).filter(o => (al.style !== 'cargo' || world.aircraft[o.type].freight) && o.fits && (o.made || o.used > 0)).sort((p, q) => world.aircraft[p.type].seats - world.aircraft[q.type].seats);
  },
  preview(a: number, b: number, type: number, freq: number, fare: number, legId = 0, at = -1, back = -1): Preview {
    const when = at < 0 ? undefined : at;
    const al = s!.mine(meId), ca = s!.cityOf[a], cb = s!.cityOf[b], t = world.aircraft[type], goods = !!t.freight, via = back < 0 || !goods ? undefined : back, km = s!.airportKm(a, b), k = s!.pair(ca, cb), r = rivalsOn(al, a, b, goods), old = s!.state.legs.find(l => l.id === legId), more = freq - (old?.freq ?? 0);
    const problem = soldRoute(s!, play!, a, b) ? 'You sold this route and agreed to stay away for now.' : ca === cb ? 'Both airports serve the same city.' : !s!.mayFly(al, ca, cb) ? 'Your airline may only fly to and from its own country.' : !legId && s!.flies(al, k, goods) ? 'You already fly this route.' : km > t.range * 0.95 ? `The ${t.name} cannot fly ${Math.round(km)} km.` : (more > 0 || old?.type !== type) && s!.shortRunway(type, a, b, via) ? s!.shortRunway(type, a, b, via) + '.' : more > 0 && !s!.slotFree(al, a, more) ? `${world.airports[a].iata} has no free slots.` : more > 0 && !s!.slotFree(al, b, more) ? `${world.airports[b].iata} has no free slots.` : more > 0 && !s!.pactFree(al, a, b, more, goods) ? 'The agreement between these countries has no flights left.' : via !== undefined && s!.viaBad(al, type, a, b, via, freq) ? s!.viaBad(al, type, a, b, via, freq) + '.' : s!.fullAt(al, a, b, when, old && old.when === when ? more : freq);
    const p = ca === cb ? null : evaluate(s!, al, a, b, type, 1e9, 1, 1, { freq, fare, when, leg: old, via }), load = ca === cb ? null : carry(s!, al, type, a, b, freq, goods ? fare : 1, via, old ? spaceOf(s!, old) : 0), seats = 2 * freq / 7 * s!.seats(al, type, old && old.type === type ? old : undefined); let best = -1;
    if (!legId && ca !== cb) { let v = -Infinity; const own = s!.fleetCount(al); world.aircraft.forEach((_, i) => { if (!world.aircraft[i].freight !== (al.style !== 'cargo')) return; if (own.size ? !own.has(i) : !(s!.mayBuy(al.country, i) && s!.onOffer(al, i) > 0)) return; const q = evaluate(s!, al, a, b, i, 4); if (q && q.score > v) { v = q.score; best = i; } }); }
    const cargo = load && { out: load.out, back: load.back, cap: load.cap / (via === undefined ? 2 : 3), rate: load.rate, left: (load.money - load.cost - load.fuel) * freq / 7 * 30.4 };
    return { cargo, profit: (p?.profit ?? 0) * 30.4, pax: p?.pax ?? 0, load: !p ? 0 : goods ? p.pax / Math.max(0.1, load!.cap * freq / 7) : p.pax / Math.max(1, seats), aircraft: aircraftFor(s!, al, type, km, freq), spare: s!.spare(al, type) + (old && old.type === type ? aircraftFor(s!, al, type, km, old.freq) : 0), price: price(al, old ?? { a, b }, fare), rivals: r.n, rivalPrice: r.price, people: goods ? 0 : s!.demandNow[k] * s!.stim[k] / 365, km, problem, best, short: ca === cb ? 0 : Math.max(0, s!.shortBy(al, type, a, b, freq, legId, via)), late: lateOf(s!, a, b, when), lost: lost(s!, a, b), free: [0, 1, 2, 3].map(p => Math.min(partRoom(s!, al, a, p), partRoom(s!, al, b, p)) + (old?.when === p ? old.freq : 0)) };
  },
  openRoute(a: number, b: number, type: number, freq: number, fare: number, lease: number, at = -1, back = -1) {
    const al = s!.mine(meId), A = world.airports[a].iata, B = world.airports[b].iata, id = world.aircraft[type].id;
    if (soldRoute(s!, play!, a, b)) return 'You sold this route and agreed to stay away for now.';
    const low = s!.shortRunway(type, a, b, back < 0 ? undefined : back); if (low) return low;
    if (lease > 0) { const e = s!.getAircraft(al.id, id, lease, 'lease'); if (e) return e; }
    const e = s!.openRoute(al.id, A, B, id, freq, fare, at < 0 ? undefined : at, back < 0 ? undefined : world.airports[back].iata); sendFull(); return e;
  },
  setHaul(k: 'off' | 'express' | 'wait', v: boolean) { const al = s!.mine(meId), h = { ...al.haul }; if (v) h[k] = true; else delete h[k]; if (k === 'wait' && v) { al.haul = h; const over = [...s!.fleetCount(al).keys()].find(t => s!.spare(al, t) < -0.02); if (over !== undefined) { delete h.wait; al.haul = h; return `Your ${world.aircraft[over].name} fleet has no time left for longer stops. Cut a flight or add an aircraft first.`; } } if (Object.keys(h).length) al.haul = h; else delete al.haul; s!.touch(); sendFull(); return null; },
  parcelOffer(share: number, years: number) { return s!.parcelOffer(s!.mine(meId), share, years); },
  signParcel(share: number, years: number) { const e = s!.signParcel(s!.mine(meId), share, years); sendFull(); return e; },
  convertPlanes(ids: number[]) { const e = s!.convertPlanes(meId, ids); sendFull(); return e; },
  /** Airlines worth asking, with what both sides would gain. */
  partnerIdeas(): PartnerIdea[] { const al = s!.mine(meId); return meets(s!, al).slice(0, 30).map(b => { const w = answer(s!, al, b, 1); return { id: b.id, name: b.name, country: b.country, fleet: s!.fleetSize(b), gain: w.a.gain, cost: w.a.risk, theirs: w.b.gain, yes: w.yes, why: w.why, best: w.best }; }).sort((p, q) => Number(q.yes) - Number(p.yes) || q.gain - q.cost - p.gain + p.cost).slice(0, 15); },
  partnerAsk(id: number, level: 1 | 2): PartnerIdea | null { const al = s!.mine(meId), b = s!.byId.get(id); if (!b) return null; const w = answer(s!, al, b, level), now = levelOf(s!, al.id, id) ? answer(s!, al, b, 1) : null; return { id, name: b.name, country: b.country, fleet: s!.fleetSize(b), gain: w.a.gain - (now?.a.gain ?? 0), cost: w.a.risk - (now?.a.risk ?? 0), theirs: w.b.gain - (now?.b.gain ?? 0), yes: w.yes, why: w.why, best: w.best }; },
  propose(id: number, level: 1 | 2) { const b = s!.byId.get(id), e = b ? propose(s!, s!.mine(meId), b, level) : 'They have closed'; sendFull(); return e; },
  leavePact(id: number) { const e = leavePact(s!, s!.mine(meId), id); sendFull(); return e; },
  welcome(id: number) { const g = s!.state.groups?.find(g => g.id === id); return g ? { ...welcome(s!, g, s!.mine(meId)), name: g.name, members: g.members.map(i => s!.byId.get(i)?.name ?? '') } : null; },
  joinGroup(id: number) { const e = joinGroup(s!, s!.mine(meId), id); sendFull(); return e; },
  foundGroup(name: string) { const e = foundGroup(s!, s!.mine(meId), name); sendFull(); return e; },
  leaveGroup() { const e = leaveGroup(s!, s!.mine(meId)); sendFull(); return e; },
  clubPlan(give: 0 | 1 | 2, top: boolean, card: boolean) { return clubPlan(s!, s!.mine(meId), give, top, card); },
  startClub() { const e = startClub(s!, s!.mine(meId)); sendFull(); return e; },
  setClub(k: 'give' | 'top' | 'card', v: number | boolean) { const e = setClub(s!, s!.mine(meId), k, v); sendFull(); return e; },
  cutPoints() { const e = cutPoints(s!, s!.mine(meId)); sendFull(); return e; },
  endClub() { const e = endClub(s!, s!.mine(meId)); sendFull(); return e; },
  setRoute(id: number, o: { freq?: number; fare?: number; locked?: boolean; type?: number; when?: number }) { const e = s!.setRoute(meId, id, o); sendFull(); return e; },
  closeRoute(id: number) { s!.closeRoute(meId, id); sendFull(); return null; },
  getAircraft(type: number, n: number, how: 'lease' | 'order') { const e = s!.getAircraft(meId, world.aircraft[type].id, n, how); sendFull(); return e; },
  plane(id: number): PlaneInfo | null {
    const al = s!.mine(meId), d = rota(s!, al).find(x => x.id === id); if (!d) return null; const p = s!.state.planes[id], lot = al.fleet.find(l => l.ids.includes(id))!, t = world.aircraft[p.t], legs = new Map(s!.legsOf(al).map(l => [l.id, l])), names = new Map(s!.state.closed.map(c => [c.id, c.name]));
    return { ...planeRow(al, d), seats: t.seats * (p.cab ? p.cab[0] * (1 - p.cab[1] * CFG.service.rowCost) : al.density), rent: lot.rent, left: lot.left, book: lot.book, worth: marketValue(t, s!.yearFrac - p.b, s!.state.tight), week: d.legs.map(x => { const l = legs.get(x.leg)!; return { a: l.a === d.home ? l.a : l.b, b: l.a === d.home ? l.b : l.a, flights: x.flights, leg: l.id }; }), past: p.o.map(([day, o]) => ({ day, who: o ? s!.byId.get(o)?.name ?? names.get(o) ?? 'An airline that closed' : 'A leasing company', mine: o === meId })), cabin: { legroom: INCHES[PITCH.reduce((b, x, i) => Math.abs(x - (p.cab?.[0] ?? al.density)) < Math.abs(PITCH[b] - (p.cab?.[0] ?? al.density)) ? i : b, 0)], rows: p.cab?.[1] ?? 0 }, refitting: !!al.refits?.some(r => r.ids.includes(id)), convert: (to => to < 0 || !lot.owned ? null : { to, cost: s!.convertCost(p.t), months: t.cls === 'W' ? 5 : 4 })(s!.freighterOf(p.t)) };
  },
  /** One of the aircraft that fly a route, for a tap on the map. */
  planeOn(leg: number, n: number): number { const d = rota(s!, s!.mine(meId)).filter(x => x.legs.some(l => l.leg === leg)); return d.length ? d[n % d.length].id : -1; },
  namePlane(id: number, name: string) { const e = s!.namePlane(meId, id, name); sendFull(); return e; },
  letQuote(id: number, t: Terms) { return quote(s!, s!.mine(meId), id, t); },
  offerPlanes(ids: number[], t: Terms) { const e = offer(s!, s!.mine(meId), ids, t); sendFull(); return e; },
  withdraw(id: number) { const e = withdraw(s!.mine(meId), id); sendFull(); return e; },
  recall(id: number) { const e = recall(s!, s!.mine(meId), id); sendFull(); return e; },
  returnPlane(id: number) { const e = s!.returnPlane(meId, id); sendFull(); return e; },
  buyPlace(type: number, day: number) { const e = s!.buyPlace(meId, type, day); sendFull(); return e; },
  buySlots(i: number, n: number, lease: boolean) { const e = buySlots(s!, s!.mine(meId), i, n, lease); sendFull(); return e; },
  giveSlots(i: number, n: number, how: 'sell' | 'let' | 'back' | 'recall') { const e = giveSlots(s!, s!.mine(meId), i, n, how); sendFull(); return e; },
  fund(i: number) { const e = fund(s!, s!.mine(meId), i); sendFull(); return e; },
  setChoice(where: string | number, p: Patch) { const al = s!.mine(meId); const e = where === 'all' && p.fare !== undefined ? (s!.setStrategy(meId, { fare: Math.max(0.6, Math.min(1.6, p.fare)) }), setChoice(s!, al, where, { ...p, fare: undefined })) : setChoice(s!, al, where, p); sendFull(); return e; },
  effect(where: string | number, p: Patch): Effect { const al = s!.mine(meId); if (where !== 'all' || p.fare === undefined) return effect(s!, al, where, p); const was = al.strategy.fare, a = effect(s!, al, 'all', { ...p, fare: p.fare / was }); return a; },
  /** Puts a route in a group of the player's own, or back in its usual one. */
  setGroup(id: number, g: string) { const al = s!.mine(meId), l = s!.state.legs.find(l => l.id === id && l.al === meId); if (!l) return 'No such route'; const n = g.trim().slice(0, 24); if (n && !['home', 'near', 'far'].includes(n)) { (al.groups ??= {})[n] ??= { name: n }; l.group = n; } else delete l.group; s!.touch(); sendFull(); return null; },
  dropGroup(g: string) { const al = s!.mine(meId); if (al.groups) { delete al.groups[g]; if (!Object.keys(al.groups).length) delete al.groups; } for (const l of s!.state.legs) if (l.al === meId && l.group === g) delete l.group; s!.touch(); sendFull(); return null; },
  spend(c: string, x: number) { const al = s!.mine(meId); if (x > 0) (al.spend ??= {})[c] = x; else if (al.spend) delete al.spend[c]; sendFull(); return null; },
  fixFuel(share: number, months: number) { const e = fix(s!, s!.mine(meId), share, months); sendFull(); return e; },
  fuelSet(k: 'surcharge' | 'slow' | 'tanker', v: number | boolean) { const al = s!.mine(meId); if (k === 'surcharge') { if (v) al.surcharge = Math.min(1, Number(v)); else delete al.surcharge; } else if (k === 'slow' && v) { al.slow = true; const over = [...s!.fleetCount(al).keys()].find(t => s!.spare(al, t) < -0.02); if (over !== undefined) { delete al.slow; return `Your ${world.aircraft[over].name} fleet has no time left for slower flights. Cut a flight or add an aircraft first.`; } } else if (v) al[k] = true; else delete al[k]; s!.touch(); sendFull(); return null; },
  openAll() { s!.mine(meId).all = true; sendFull(); return null; },
  autoAds(v: boolean) { const al = s!.mine(meId); if (v) al.autoAds = true; else delete al.autoAds; sendFull(); return null; },
  adPrice(kind: Ad['kind'], leg?: number, c?: string) { return adPrice(s!, s!.mine(meId), kind, leg, c); },
  advertise(kind: Ad['kind'], leg?: number, c?: string) { const e = advertise(s!, s!.mine(meId), kind, leg, c); sendFull(); return e; },
  leaving(id: number): Leaving | null { const al = s!.mine(meId), l = s!.state.legs.find(l => l.id === id && l.al === meId); return l ? leaving(s!, al, l) : null; },
  refit(ids: number[], legroom: number, rows: number) { const e = refit(s!, s!.mine(meId), ids, legroom, rows); s!.touch(); sendFull(); return e; },
  refitPrice(ids: number[]) { let c = 0, w = 0; for (const i of ids) { const t = world.aircraft[s!.state.planes[i].t]; c += refitCost(t); w = Math.max(w, refitWeeks(t)); } return { cost: c, weeks: w }; },
  saveLayout(name: string, legroom: number, rows: number) { const al = s!.mine(meId), n = name.trim().slice(0, 24); if (!n) return 'Give the layout a name'; al.layouts = [...(al.layouts ?? []).filter(x => x.name !== n), { name: n, legroom, rows }].slice(-12); sendFull(); return null; },
  returnAircraft(type: number, n: number) { const e = s!.returnAircraft(meId, world.aircraft[type].id, n); sendFull(); return e; },
  strategy(o: Partial<Strategy>) { s!.setStrategy(meId, o); sendFull(); return null; },
  borrow(x: number) { const e = s!.borrow(meId, x); sendFull(); return e; },
  repay(x: number) { const e = s!.repay(meId, x); sendFull(); return e; },
  changeCost(to: StyleId) { return s!.changeCost(s!.mine(meId), to); },
  changeStyle(to: StyleId) { const e = s!.changeStyle(meId, to); sendFull(); return e; },
  cancelChange() { const e = s!.cancelChange(meId); sendFull(); return e; },
};
/** Questions that change nothing. */
const ASKS = new Set(['world', 'start', 'load', 'save', 'speed', 'hold', 'find', 'slow', 'airport', 'airline', 'network', 'catalog', 'closed', 'offers', 'preview', 'parcelOffer', 'partnerIdeas', 'partnerAsk', 'welcome', 'clubPlan', 'plane', 'planeOn', 'letQuote', 'effect', 'adPrice', 'leaving', 'refitPrice', 'changeCost']);
self.onmessage = (m: MessageEvent<{ id: number; op: string; args: unknown[] }>) => {
  const { id, op, args } = m.data;
  // Days already flown are booked as they were flown, before anything changes.
  if (!ASKS.has(op)) s?.book();
  try { post({ id, ok: ops[op](...args) ?? null }); } catch (e) { post({ id, err: e instanceof Error ? e.message : String(e) }); }
};
