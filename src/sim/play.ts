/**
 * What makes it a game: a plan to choose each year, decisions that stop the clock, a rival to chase and milestones.
 * It only reads the simulation and changes it in small, visible ways. Everything here is plain data, so it is saved as it is.
 * Amounts inside a text are written as {1234} and shown in the player's currency.
 */
import { answer, meets, propose } from './partners.ts';
import { cargoCities, flowOf } from './cargo.ts';
import type { Sim } from './sim.ts';
import type { Airline, Leg } from './state.ts';
import { I } from './state.ts';
import { CFG, STYLES, clamp } from './config.ts';
import { Rng, dateOf } from './util.ts';
import { aircraftFor, evaluate } from './planner.ts';
import { rentAt } from './costs.ts';
import { purse } from './finance.ts';

export interface Choice { label: string; note: string }
export interface Situation { kind: string; title: string; text: string; choices: Choice[]; data: Record<string, number>; plans?: Target[] }
export interface Target { kind: 'pax' | 'cities' | 'profit' | 'fleet' | 'beat' | 'full'; text: string; goal: number; from: number; prize: number; days: number; until: number; rival?: number }
type Effect =
  | { kind: 'fuel'; until: number; oil: number; part: number }
  | { kind: 'grant'; until: number; a: number; b: number; monthly: number; by: number; fine: number; started: boolean }
  | { kind: 'crack'; day: number; cost: number; odds: number }
  | { kind: 'sold'; until: number; a: number; b: number };
export interface Play {
  rng: number; closed: number; next: number; last: Record<string, number>; open: Situation | null;
  target: Target | null; part?: number; streak: number; kept: number; missed: number; pax: number; rival: number; effects: Effect[]; goals: Record<string, number>; eventDay: number;
}
export interface Goal { id: string; text: string; done: number | null; prize: number; now: number; of: number; money?: boolean }

const sum = (a: number[], n = 12) => a.slice(-n).reduce((p, q) => p + q, 0);
const m = (x: number) => `{${Math.round(x)}}`;
/** Two figures are enough for an offer. */
const round = (x: number) => { const k = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, Math.abs(x)))) - 1); return Math.round(x / k) * k; };
const yearly = (h: number[]) => h.length ? sum(h) * 12 / Math.min(12, h.length) : 0;
const city = (s: Sim, ap: number) => s.world.cities[s.cityOf[ap]].name;
const trip = (s: Sim, a: number, b: number) => `${city(s, a)} to ${city(s, b)}`;
const places = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** Costs and gains show under one-off costs. */
const pay = (al: Airline, x: number) => { al.now[I.ONEOFF] += x; };
const serves = (s: Sim, al: Airline) => new Set(s.legsOf(al).flatMap(l => [s.cityOf[l.a], s.cityOf[l.b]])).size;
const kind = (al: Airline, x: number) => { al.image = clamp(al.image + x, 0.05, 1); };

export const newPlay = (s: Sim, seed: number): Play => ({ rng: seed, closed: s.state.months ?? 0, next: s.state.day + 75, last: {}, open: null, target: null, streak: 0, kept: 0, missed: 0, pax: 0, rival: -1, effects: [], goals: {}, eventDay: s.state.day });

// ---------- milestones ----------
const rankOf = (s: Sim, al: Airline) => s.state.airlines.filter(x => x.value > al.value).length + 1;
const top = (s: Sim, al: Airline, f: (x: Airline) => boolean) => Math.max(0, ...s.state.airlines.filter(x => x !== al && f(x)).map(x => x.value));
/** Places in the world ranking mean little until this many airlines fly. */
const CROWD = 30;
/** Each gives how far along the player is, and how far it goes. */
const GOALS: { id: string; text: string; goods?: string; prize: number; money?: boolean; at: (s: Sim, al: Airline) => [number, number] }[] = [
  { id: 'plane', text: 'Get your first aircraft', prize: 0, at: (s, al) => [s.fleetSize(al), 1] },
  { id: 'route', text: 'Open your first route', prize: 0, at: (s, al) => [s.legsOf(al).length, 1] },
  { id: 'month', text: 'Make a profit in one month', prize: 100e3, at: (_, al) => [al.op.some((x, i) => x > 0 && al.revenue[i] > 0) ? 1 : 0, 1] },
  { id: 'five', text: 'Fly to 5 cities', prize: 200e3, at: (s, al) => [serves(s, al), 5] },
  { id: 'profit', text: 'Make a profit over a full year', prize: 500e3, at: (_, al) => [al.op.length >= 12 && sum(al.op) > 0 ? 1 : 0, 1] },
  { id: 'abroad', text: 'Open your first international route', prize: 300e3, at: (s, al) => [s.legsOf(al).some(l => s.world.cities[s.cityOf[l.a]].country !== s.world.cities[s.cityOf[l.b]].country) ? 1 : 0, 1] },
  { id: 'ten', text: 'Fly 10 aircraft', prize: 1e6, at: (s, al) => [s.fleetSize(al), 10] },
  { id: 'million', text: 'Carry a million passengers in a year', goods: 'Carry 20,000 tonnes in a year', prize: 2e6, at: (_, al) => [Math.max(al.paxYear ?? 0, ...al.years.map(y => y.pax)), al.style === 'cargo' ? 20e3 : 1e6] },
  { id: 'home', text: 'Become the most valuable airline in your country', prize: 3e6, money: true, at: (s, al) => [al.op.length >= 36 && top(s, al, x => x.country === al.country) ? al.value : 0, Math.max(1, top(s, al, x => x.country === al.country))] },
  { id: 'fifty', text: 'Fly 50 aircraft', prize: 5e6, at: (s, al) => [s.fleetSize(al), 50] },
  { id: 'top20', text: 'Reach the world top 20', prize: 10e6, at: (s, al) => [al.op.length >= 36 && s.state.airlines.length >= CROWD ? clamp(s.state.airlines.length - rankOf(s, al), 0, 1e9) : 0, Math.max(1, s.state.airlines.length - 20)] },
  { id: 'hundred', text: 'Fly 100 aircraft', prize: 10e6, at: (s, al) => [s.fleetSize(al), 100] },
  { id: 'us', text: 'Overtake the biggest US airline', prize: 25e6, money: true, at: (s, al) => [al.op.length >= 36 && al.country !== 'US' && top(s, al, x => x.country === 'US') ? al.value : 0, Math.max(1, top(s, al, x => x.country === 'US'))] },
  { id: 'first', text: 'Become the most valuable airline in the world', prize: 50e6, money: true, at: (s, al) => [al.op.length >= 36 && s.state.airlines.length >= CROWD ? al.value : 0, Math.max(1, top(s, al, () => true))] },
];
/** Marks milestones that are newly reached. A quiet check pays nothing, for games saved before there were prizes. */
export function checkGoals(s: Sim, p: Play, id: number, quiet = false): Goal[] {
  const al = s.byId.get(id);
  return GOALS.map(g => {
    const [now, of] = al ? g.at(s, al) : [0, 1], text = al?.style === 'cargo' && g.goods || g.text;
    if (al && !(g.id in p.goals) && now >= of) { p.goals[g.id] = s.state.day; if (!quiet) { pay(al, -g.prize); s.news(`Milestone: ${text.toLowerCase()}.${g.prize ? ` Your backers send ${m(g.prize)}.` : ''}`, al.id); } }
    return { id: g.id, text, prize: g.prize, done: p.goals[g.id] ?? null, now, of, money: g.money };
  });
}

// ---------- the yearly plan ----------
export function progress(s: Sim, p: Play, al: Airline): { now: number; of: number } {
  const t = p.target!; switch (t.kind) {
    case 'pax': return { now: p.pax, of: t.goal };
    case 'cities': return { now: serves(s, al), of: t.goal };
    case 'fleet': return { now: s.fleetSize(al), of: t.goal };
    case 'profit': return { now: p.pax, of: t.goal };
    case 'full': return { now: p.pax / Math.max(1, p.part ?? 0), of: t.goal };
    case 'beat': return { now: al.value, of: s.byId.get(t.rival!)?.value ?? 0 };
  }
}
function plans(s: Sim, p: Play, al: Airline, rng: Rng): Target[] {
  const rev = Math.max(2e6, yearly(al.revenue)), op = yearly(al.op), bonus = 1 + Math.min(5, p.streak) * 0.1, prize = (r: number) => round(Math.max(150e3, rev * r) * bonus), fleet = s.fleetSize(al), net = serves(s, al), all: Target[] = [];
  const add = (kind: Target['kind'], text: string, goal: number, from: number, r: number, days = 365, rival?: number) => all.push({ kind, text, goal, from, prize: prize(r), days, until: s.state.day + days, rival });
  const more = net + Math.max(2, Math.round(net * 0.2)), goods = al.style === 'cargo', pax = Math.max(goods ? 200 : 8000, round(al.pax * 12 * rng.range(1.15, 1.35))), planes = fleet + Math.max(1, Math.round(fleet * 0.25));
  add('pax', `Carry ${pax.toLocaleString('en-US')} ${goods ? 'tonnes' : 'passengers'} in a year`, pax, 0, 0.02);
  add('cities', `Fly to ${more} cities`, more, net, 0.018);
  add('fleet', `Fly ${places(planes, 'aircraft').replace('aircrafts', 'aircraft')}`, planes, fleet, 0.022);
  const win = round(Math.max(op > 0 ? op * 1.25 : 0, rev * 0.05)); add('profit', `Make ${m(win)} profit on flying in a year`, win, 0, 0.035);
  const goal = Math.round(clamp(Math.max(al.load + 0.04, goods ? 0.5 : s.loadGoal(al) + 0.04), 0.5, 0.9) * 100) / 100; if (al.load < goal - 0.02) add('full', `Fill ${Math.round(goal * 100)}% of your ${goods ? 'space' : 'seats'} over a year`, goal, al.load, 0.018);
  const r = s.state.airlines.filter(x => x !== al && x.value > al.value && x.value < al.value * 1.7).sort((a, b) => a.value - b.value).slice(1, 6); if (r.length) { const x = r[rng.int(r.length)]; add('beat', `Be worth more than ${x.name} within two years`, 0, 0, 0.05, 730, x.id); }
  while (all.length > 3) all.splice(rng.int(all.length), 1); return all;
}

// ---------- decisions ----------
interface Ctx { s: Sim; al: Airline; p: Play; r: Rng; legs: Leg[]; D: number; rev: number }
type Made = Omit<Situation, 'kind' | 'choices'> & { choices: [string, string][] };
interface Def { wait: number; weight: number; make: (c: Ctx) => Made | null; pick: (c: Ctx, n: number, d: Record<string, number>) => string }
const monthly = (s: Sim, al: Airline, l: Leg) => l.pax * 30.4 * s.usualFare(s.pair(s.cityOf[l.a], s.cityOf[l.b])) * s.fareRatio(al, l.fare);
const set = (s: Sim, l: Leg, fare: number) => { l.fare = clamp(fare, 0.5, 2); l.flown.fare = l.fare; s.dirty = true; };
const leg = (c: Ctx, id: number) => c.legs.find(l => l.id === id);
const lucky = (c: Ctx, odds: number) => c.r.next() < odds;

const DEFS: Record<string, Def> = {
  farewar: {
    wait: 420, weight: 3,
    make({ s, al, legs: every, r }) {
      const legs = every.filter(l => !s.freight(l.type)), list: [Leg, Leg][] = []; const at = new Map(legs.filter(l => l.pax > 0).map(l => [s.pair(s.cityOf[l.a], s.cityOf[l.b]), l]));
      for (const x of s.state.legs) if (x.al !== al.id && x.end > s.state.day + 60 && !s.freight(x.type)) { const l = at.get(s.pair(s.cityOf[x.a], s.cityOf[x.b])); if (l) list.push([l, x]); }
      if (!list.length) return null; const [l, x] = list[r.int(list.length)], who = s.byId.get(x.al)!, ad = round(clamp(monthly(s, al, l) * 0.6, 60e3, 5e6)); set(s, x, x.fare * 0.78);
      return { title: `${who.name} cuts its fares`, text: `It now charges 22% less from ${trip(s, l.a, l.b)}, where you carry ${Math.round(l.pax)} people a day. Price cuts like this usually fade within a year.`, data: { l: l.id, ad }, choices: [['Match the cut', 'Your fare on this route drops 18%. You keep your passengers and earn less from each.'], ['Hold your fare', 'You earn more from each passenger, but some will leave.'], ['Advertise instead', `Costs ${m(ad)}. People think better of your airline on every route for about a year.`]] };
    },
    pick(c, n, d) { const l = leg(c, d.l); if (n === 0) { if (l) set(c.s, l, l.fare * 0.82); return 'You match the cut. Remember to raise the fare again when they do.'; } if (n === 2) { pay(c.al, d.ad); kind(c.al, 0.1); return 'Your posters are up all over town.'; } return 'You hold your fare. Watch how full the flights are next month.'; },
  },
  pay: {
    wait: 1000, weight: 2,
    make({ s, al, rev }) { if (s.fleetSize(al) < 3 || al.op.length < 14 || al.change) return null; const wages = yearly([...al.last12.map(x => x[I.CREW])]), strike = round(rev * 0.035); if (wages < 100e3) return null;
      return { title: 'Your crews want more pay', text: `They ask for 8% more. Crew wages cost you ${m(wages)} a year.`, data: { strike }, choices: [['Agree', `About ${m(wages * 0.08)} more a year at first. Happy crews keep flights on time.`], ['Offer half', 'They accept about two times in three. If not, they strike.'], ['Refuse', `They strike about two times in three, which would cost about ${m(strike)}.`]] }; },
    pick(c, n, d) { const { al } = c; if (n === 0) { al.crewFactor *= 1.08; al.punctual = clamp(al.punctual + 0.03, 0.5, 0.97); return 'Your crews are pleased, and it shows.'; } if (lucky(c, n === 1 ? 0.65 : 0.35)) { if (n === 1) al.crewFactor *= 1.04; return n === 1 ? 'They accept your offer.' : 'They grumble, and keep flying.'; } pay(al, d.strike); al.punctual = clamp(al.punctual - 0.08, 0.5, 0.97); if (n === 1) al.crewFactor *= 1.04; return `They strike for nine days. It costs ${m(d.strike)}, and passengers remember.`; },
  },
  cracks: {
    wait: 800, weight: 2,
    make({ s, al, r }) { const old = al.fleet.filter(l => s.yearFrac - l.built > 4); if (!old.length) return null; const f = old[r.int(old.length)], t = s.world.aircraft[f.type], n = Math.min(f.n, 1 + r.int(3)), cost = round(rentAt(t, 3, 1) * n * 0.9);
      return { title: 'Mechanics find cracks', text: `A check finds small cracks in ${n === 1 ? `a ${t.name}` : `${n} of your ${t.name}s`}. It is safe to fly for now.`, data: { cost }, choices: [['Repair now', `Costs ${m(cost)}.`], ['Wait for the next big check', `Free today. About two times in five it fails first, and costs ${m(cost * 4)} and your good name.`]] }; },
    pick(c, n, d) { if (n === 0) { pay(c.al, d.cost); return 'Repaired and back in the air.'; } c.p.effects.push({ kind: 'crack', day: c.D + 60 + c.r.int(120), cost: d.cost * 4, odds: 0.4 }); return 'You wait, and keep your fingers crossed.'; },
  },
  charter: {
    wait: 300, weight: 2.5,
    make({ s, al, r, rev }) { if (!al.fleet.length) return null; const spare = Math.max(...[...s.fleetCount(al).keys()].map(t => s.spare(al, t))), fee = round(clamp(rev * r.range(0.012, 0.025), 60e3, 20e6)), who = ['A cricket team and its fans want', 'A film company wants', 'A pilgrims’ group wants', 'A trade fair wants', 'A wedding party wants', 'The government wants'][r.int(6)], free = spare >= 0.25 ? 1 : 0;
      return { title: 'Someone wants a whole plane', text: `${who} to hire one for two weeks, and will pay ${m(fee)}. ${free ? 'You have an aircraft with time to spare.' : 'All your aircraft are busy.'}`, data: { fee, free }, choices: [['Take the job', free ? 'Easy money from idle hours.' : 'You would have to cancel some flights, and your regular passengers will mind.'], ['Say no', 'Your timetable stays as it is.']] }; },
    pick(c, n, d) { if (n) return 'You turn it down politely.'; pay(c.al, -d.fee); if (!d.free) { kind(c.al, -0.05); c.al.punctual = clamp(c.al.punctual - 0.04, 0.5, 0.97); } return `The job pays ${m(d.fee)}.${d.free ? '' : ' Some regular passengers are cross.'}`; },
  },
  grant: {
    wait: 700, weight: 3,
    make({ s, al, r, p }) {
      if (p.effects.some(e => e.kind === 'grant') || !al.fleet.length) return null; const a = al.bases[0], ca = s.cityOf[a], types = [...s.fleetCount(al).keys()], list: [number, number][] = [];
      for (const cb of s.partners(ca).slice(4, 60)) { if (s.world.cities[cb].country !== al.country || s.flies(al, s.pair(ca, cb)) || s.market.flights[s.pair(ca, cb)] > 0.6) continue; const b = s.mainAirport(cb); if (b < 0) continue; let best = -Infinity; for (const t of types) { const e = evaluate(s, al, a, b, t, 1e9, 1, 1, { freq: 3, fare: 1 }); if (e) best = Math.max(best, e.profit * 30.4); } if (best > -3e5) list.push([b, best]); }
      if (!list.length) return null; const [b, profit] = list[r.int(list.length)], monthly = round(Math.max(0, -profit) * 1.3 + Math.max(25e3, yearly(al.revenue) / 12 * 0.012));
      return { title: `${city(s, b)} wants flights`, text: `The government will pay ${m(monthly)} a month for two years if you fly ${trip(s, a, b)} at least three times a week. ${profit < 0 ? 'Without the money the route would lose a little.' : 'It could even pay without the money.'}`, data: { a, b, monthly }, choices: [['Sign the deal', `You have four months to start. Not starting, or stopping early, costs ${m(monthly * 2)}.`], ['Not for us', 'Your aircraft stay free for other routes.']] };
    },
    pick(c, n, d) { if (n) return 'Someone else may take it.'; c.p.effects.push({ kind: 'grant', a: d.a, b: d.b, monthly: d.monthly, by: c.D + 122, until: c.D + 122 + 730, fine: d.monthly * 2, started: false }); return `Signed. Open ${trip(c.s, d.a, d.b)} within four months.`; },
  },
  bargain: {
    wait: 600, weight: 2,
    make({ s, al, r }) { const own = [...s.fleetCount(al).keys()]; if (!own.length || al.op.length < 3) return null; const big = Math.max(...own.map(t => s.world.aircraft[t].seats)), list = s.world.aircraft.map((t, i) => i).filter(i => s.freight(i) === (al.style === 'cargo') && s.mayBuy(al.country, i) && s.poolCount(i) > 0 && s.world.aircraft[i].seats <= big * 1.7 && s.world.aircraft[i].seats >= big * 0.6); const t = r.next() < 0.6 ? own[r.int(own.length)] : list[r.int(list.length)]; if (t === undefined || !s.poolCount(t)) return null; const T = s.world.aircraft[t], age = Math.round(s.yearFrac - Math.min(...s.state.pool.filter(p => p.type === t).map(p => p.built))), rent = round(rentAt(T, age, s.state.tight) * 0.65);
      return { title: `A cheap ${T.name}`, text: `Another airline has backed out of a lease. You can have its ${T.name}, ${age < 1 ? 'almost new' : places(age, 'year') + ' old'}, with ${T.freight ? `room for ${T.freight} tonnes` : `${T.seats} seats`}, for ${m(rent)} a month. That is about a third off, with no deposit, and the offer ends today.`, data: { t, rent }, choices: [['Take it', own.includes(t) ? 'You already fly this type.' : 'It would be a new type for you, which costs more to run.'], ['Leave it', 'An idle aircraft still costs rent.']] }; },
    pick(c, n, d) { const t = c.s.world.aircraft[d.t]; if (n) return 'The plane goes to someone else.'; if (!c.s.bargain(c.al, d.t, d.rent)) return 'Someone else was quicker.'; return `The ${t.name} is yours. Find it some work.`; },
  },
  fuel: {
    wait: 900, weight: 1.6,
    make({ s, al, p }) { const bill = yearly(al.last12.map(x => x[I.FUEL])); if (bill > 0 || bill < 400e3 || p.effects.some(e => e.kind === 'fuel')) return null; const oil = Math.round(s.oil() * 1.03);
      return { title: 'Fix your fuel price?', text: `Oil is ${m(s.oil())} a barrel, and fuel costs you ${m(bill)} a year. A bank will fix your price at ${m(oil)} for 18 months. If oil rises you win, and if it falls you pay too much.`, data: { oil }, choices: [['Fix all of it', 'No surprises either way.'], ['Fix half', 'Half the risk, half the gain.'], ['Take your chances', 'You pay whatever oil costs.']] }; },
    pick(c, n, d) { if (n === 2) return 'You stay with the market price.'; c.p.effects.push({ kind: 'fuel', oil: d.oil, part: n ? 0.5 : 1, until: c.D + 548 }); return `Your price is fixed for 18 months${n ? ' on half your fuel' : ''}.`; },
  },
  investor: {
    wait: 1500, weight: 1.5,
    make({ s, al, r }) { if (al.stake < 0.55 || al.value < 3e6 || al.op.length < 12) return null; const offer = round(al.value * 0.15 * r.range(0.95, 1.25));
      return { title: 'An investor calls', text: `They offer ${m(offer)} for 15% of your airline, which is worth about ${m(al.value)} in all. You own ${Math.round(al.stake * 100)}% today.`, data: { offer }, choices: [['Sell 15%', 'Cash now, and a smaller share of everything later.'], ['Ask for a third more', 'They agree about half the time. If not, they leave.'], ['Keep it', 'It stays yours.']] }; },
    pick(c, n, d) { if (n === 2) return 'You keep your share.'; if (n === 1 && !lucky(c, 0.5)) return 'They laugh, and walk away.'; const x = d.offer * (n ? 1.33 : 1); c.al.cash += x; c.al.equity += x; c.al.stake *= 0.85; return `${m(x)} is in the bank. You now own ${Math.round(c.al.stake * 100)}%.`; },
  },
  partner: {
    wait: 800, weight: 2.2,
    make({ s, al, r }) { if (al.op.length < 6 || s.fleetSize(al) < 4 || al.stage) return null; const near = meets(s, al).filter(b => !b.player && b.stage === 0).slice(0, 14), ok: [Airline, number, number, number][] = []; for (let i = 0; i < 5 && near.length; i++) { const b = near.splice(r.int(near.length), 1)[0], w = answer(s, al, b, 1); if (w.yes && w.a.gain > Math.max(5e3, w.a.risk * 1.5)) ok.push([b, w.a.gain, w.a.risk, w.b.gain]); } if (!ok.length) return null; const [b, gain, risk, theirs] = ok.sort((p, q) => q[1] - p[1])[0];
      return { title: `${b.name} wants to work with you`, text: `They propose that each of you sells trips on the other's flights. You would earn about ${m(gain)} a month from people who change planes between you, and give up about ${m(risk)}. They would earn about ${m(theirs)}.`, data: { id: b.id }, choices: [['Agree', 'Either side can leave with six months\' notice.'], ['No, thanks', 'You can still ask them later, under Service.']] }; },
    pick(c, n, d) { if (n) return 'You stay on your own.'; const b = c.s.byId.get(d.id); if (!b) return 'They have closed in the meantime.'; const e = propose(c.s, c.al, b, 1); return e ?? `You and ${b.name} are partners now.`; },
  },
  storm: {
    wait: 400, weight: 2,
    make({ s, al, legs: every, r }) { const legs = every.filter(l => !s.freight(l.type)), l = legs.filter(l => l.pax > 5)[r.int(Math.max(1, legs.filter(l => l.pax > 5).length))]; if (!l) return null; const ap = l.a === al.bases[0] ? l.b : l.a, near = legs.filter(x => x.a === ap || x.b === ap), cost = round(Math.max(20e3, near.reduce((t, x) => t + monthly(s, al, x), 0) * 0.14));
      return { title: `A storm reaches ${city(s, ap)}`, text: `Forecasters expect four bad days. You have ${places(near.reduce((t, x) => t + x.freq, 0), 'flight')} a week there.`, data: { cost }, choices: [['Cancel the flights', `Costs ${m(cost)} in refunds.`], ['Fly when you can', `Nothing to pay if it passes. One time in three it goes badly, and costs ${m(cost * 2.5)} and some goodwill.`]] }; },
    pick(c, n, d) { if (n === 0) { pay(c.al, d.cost); c.al.safety = clamp(c.al.safety + 0.01, 0.6, 0.97); return 'Everyone is refunded and safe at home.'; } if (!lucky(c, 1 / 3)) return 'The storm turns away. Your flights were the only ones to leave.'; pay(c.al, d.cost * 2.5); kind(c.al, -0.05); c.al.punctual = clamp(c.al.punctual - 0.06, 0.5, 0.97); return `Hundreds are stranded overnight. It costs ${m(d.cost * 2.5)}, and it makes the papers.`; },
  },
  press: {
    wait: 900, weight: 1.4,
    make({ rev, al }) { if (al.op.length < 6) return null; const cost = round(clamp(rev * 0.006, 30e3, 20e6)); return { title: 'A bad story in the papers', text: 'A passenger’s lost luggage is front-page news, and your airline looks careless.', data: { cost }, choices: [['Say sorry and pay', `Costs ${m(cost)}. People like an honest airline.`], ['Say nothing', 'Free, but fewer people will choose you for a while.']] }; },
    pick(c, n, d) { if (n === 0) { pay(c.al, d.cost); kind(c.al, 0.02); return 'The next story is about how well you handled it.'; } kind(c.al, -0.09); return 'The story runs for a week.'; },
  },
  buyroute: {
    wait: 900, weight: 1.6,
    make({ s, al, legs, r }) { const good = legs.filter(l => l.avg > 15e3 && l.load > 0.5); if (good.length < 2 || legs.length < 4) return null; const l = good[r.int(good.length)], near = s.state.airlines.filter(x => x !== al && x.country === al.country && x.stage === 0), who = near[r.int(Math.max(1, near.length))]; if (!who) return null; const offer = round(l.avg * r.range(14, 26));
      return { title: `${who.name} wants your route`, text: `It offers ${m(offer)} if you stop flying ${trip(s, l.a, l.b)} for three years. The route earns you about ${m(l.avg)} a month.`, data: { l: l.id, a: l.a, b: l.b, offer }, choices: [['Sell it', 'Cash now, and its aircraft are free for other routes.'], ['Keep it', 'You stay and compete.']] }; },
    pick(c, n, d) { if (n) return 'You keep the route.'; const l = leg(c, d.l); if (!l) return 'The route is already closed.'; c.s.closeLeg(l, true); c.al.cash += d.offer; c.al.equity += d.offer; c.p.effects.push({ kind: 'sold', a: d.a, b: d.b, until: c.D + 1095 }); return `Sold for ${m(d.offer)}. Put those aircraft to work.`; },
  },
  cash: {
    wait: 330, weight: 0,
    make({ s, al }) { const loan = round(s.costPerDay(al) * 75), sale = round(Math.max(al.value * 0.2 * 0.7, s.costPerDay(al) * 30)); return { title: 'The money is running out', text: `You have ${m(purse(al))}, enough for about ${Math.max(0, Math.round(s.cashDays(al)))} days. If it reaches zero your creditors step in and take half the airline, and they only do that once.`, data: { loan, sale }, choices: [['Take an emergency loan', `${m(loan)} now, paid back over ten years with interest.`], ['Sell a fifth of the airline', `${m(sale)} now. You own ${Math.round(al.stake * 80)}% afterwards.`], ['Fix it yourself', 'Close losing routes and hand back idle aircraft.']] }; },
    pick(c, n, d) { const { al } = c; if (n === 0) { al.cash += d.loan; al.loans += d.loan; return 'The bank saves the day, at a price.'; } if (n === 1) { al.cash += d.sale; al.equity += d.sale; al.stake *= 0.8; return 'New owners, new money. Spend it well.'; } return 'It is up to you now.'; },
  },
  slump: {
    wait: 0, weight: 0, make: () => null,
    pick(c, n) { if (n === 0) { for (const l of c.legs) set(c.s, l, l.fare * 0.9); return 'Fares are down 10% everywhere. Raise them again when people come back.'; } if (n === 1) { for (const l of c.legs) { c.s.setFreq(l, Math.max(1, Math.round(l.freq * 0.75))); l.flown.freq = l.freq; } c.s.dirty = true; return 'A quarter of your flights are cut. You can hand back idle aircraft under Fleet.'; } return 'You carry on as before.'; },
  },
  plan: {
    wait: 0, weight: 0, make: () => null,
    pick(c, n) { const t = c.p.open!.plans![n]; c.p.target = { ...t, until: c.D + t.days }; c.p.pax = 0; c.p.part = 0; return `Your plan: ${t.text[0].toLowerCase()}${t.text.slice(1)}.`; },
  },
};
const ctx = (s: Sim, p: Play, al: Airline, r: Rng): Ctx => ({ s, al, p, r, legs: s.legsOf(al), D: s.state.day, rev: Math.max(5e5, yearly(al.revenue)) });
const offer = (c: Ctx, kind: string, x: Made, plans?: Target[]) => { c.p.open = { ...x, kind, choices: x.choices.map(([label, note]) => ({ label, note })), plans }; c.p.last[kind] = c.D; };

/** Runs after every step of the clock. Returns true when a decision is waiting. */
export function tick(s: Sim, p: Play, id: number): boolean {
  const al = s.byId.get(id); if (!al) { p.open = null; return false; } const r = new Rng(0); r.s = p.rng; const c = ctx(s, p, al, r), D = c.D;
  const done = s.state.months ?? 0; if (done > p.closed) { month(c, done - p.closed); p.closed = done; }
  if (!p.open) {
    const e = s.world.events.find(e => e.start > p.eventDay && e.start <= D && e.demand < 0.92 && e.scope.some(x => x === '*' || x === al.country));
    if (e && c.legs.length && al.style !== 'cargo') offer(c, 'slump', { title: e.name, text: 'Far fewer people will fly to and from your country for a while. How do you answer?', data: {}, choices: [['Cut fares by 10%', 'Keeps more people flying. You earn less from each.'], ['Cut a quarter of your flights', 'Saves fuel and fees. Aircraft rent still has to be paid.'], ['Carry on', 'You have the cash to wait it out, or you hope so.']] });
    else if (al.stage === 2 && c.legs.length && D - (p.last.cash ?? -1e6) > DEFS.cash.wait) offer(c, 'cash', DEFS.cash.make(c)!);
    else if (!p.target && al.op.length >= 2 && c.legs.length && al.stage < 2) { const t = plans(s, p, al, r); offer(c, 'plan', { title: 'What is your plan for the year?', text: p.streak ? `You kept your last ${places(p.streak, 'plan')}, so the prizes are higher.` : 'Pick one. Your backers pay a prize if you keep it. If you miss it, people trust you a little less.', data: {}, choices: t.map(x => [x.text, `Prize ${m(x.prize)}`]) }, t); }
    else if (D >= p.next && c.legs.length && al.op.length >= 1) {
      const ok = Object.entries(DEFS).filter(([k, d]) => d.weight && (al.style !== 'cargo' || ['pay', 'cracks', 'bargain', 'investor', 'buyroute'].includes(k)) && D - (p.last[k] ?? -1e6) > d.wait);
      while (ok.length && !p.open) { const i = r.weighted(ok.map(x => x[1].weight)), [k, d] = ok.splice(i, 1)[0], x = d.make(c); if (x) offer(c, k, x); }
      p.next = D + 70 + r.int(90);
    }
  }
  p.eventDay = D; p.rng = r.s; return !!p.open;
}
/** What happens once a month: deals in force, the plan, pay and the rival. */
function month(c: Ctx, n: number): void {
  const { s, al, p, D } = c; if (!al.change) al.crewFactor += (STYLES[al.style].crew - al.crewFactor) * 0.02 * n;
  for (const e of p.effects.slice()) {
    let over = false;
    if (e.kind === 'fuel') { pay(al, al.last[I.FUEL] * e.part * (e.oil / Math.max(1, s.barrel) - 1)); if (D >= e.until) { over = true; s.news('Your fixed fuel price has ended.', al.id); } }
    else if (e.kind === 'grant') {
      const on = c.legs.some(l => s.pair(s.cityOf[l.a], s.cityOf[l.b]) === s.pair(s.cityOf[e.a], s.cityOf[e.b]) && l.freq >= 3);
      if (on) { if (!e.started) s.news(`The first payment for ${trip(s, e.a, e.b)} arrives.`, al.id); e.started = true; pay(al, -e.monthly); } else if (e.started || D > e.by) { pay(al, e.fine); over = true; s.news(`You broke your deal for ${trip(s, e.a, e.b)}. It costs ${m(e.fine)}.`, al.id); }
      if (D >= e.until && !over) { over = true; s.news(`The payments for ${trip(s, e.a, e.b)} have ended. Keep the route only if it pays.`, al.id); }
    } else if (e.kind === 'crack') { if (D >= e.day) { over = true; if (lucky(c, e.odds)) { pay(al, e.cost); kind(al, -0.06); al.safety = clamp(al.safety - 0.05, 0.6, 0.97); s.news(`An aircraft with known cracks breaks down. Repairs cost ${m(e.cost)}, and people hear about it.`, al.id); } else s.news('The cracks are repaired at the next big check. You got away with it.', al.id); } }
    else if (D >= e.until) over = true;
    if (over) p.effects.splice(p.effects.indexOf(e), 1);
  }
  const t = p.target; if (t) {
    if (t.kind === 'pax') p.pax += al.pax; if (t.kind === 'profit') p.pax += al.op[al.op.length - 1] ?? 0; if (t.kind === 'full') { p.pax += al.load; p.part = (p.part ?? 0) + 1; }
    const { now, of } = progress(s, p, al), last = D >= t.until, won = t.kind === 'profit' || t.kind === 'full' ? last && now >= of : now >= of;
    if (won) { p.target = null; p.streak++; p.kept++; pay(al, -t.prize); kind(al, 0.02); s.news(`You kept your plan: ${t.text[0].toLowerCase()}${t.text.slice(1)}. The prize is ${m(t.prize)}.`, al.id); }
    else if (last) { p.target = null; p.streak = 0; p.missed++; kind(al, -0.03); s.news('You missed your plan for the year. Your backers are disappointed.', al.id); }
  }
  const was = s.byId.get(p.rival); if (was && al.value > was.value) s.news(`You have overtaken ${was.name}.`, al.id);
  if (!was || al.value > was.value || was.value > al.value * 4) { const up = s.state.airlines.filter(x => x !== al && x.value > al.value).sort((a, b) => a.value - b.value); p.rival = (up.slice(0, 6).find(x => x.country === al.country) ?? up[0])?.id ?? -1; }
}
/** Carries out the player's choice and says what came of it. */
export function decide(s: Sim, p: Play, id: number, n: number): string {
  const al = s.byId.get(id), o = p.open; if (!al || !o) return ''; if (!o.choices[n]) throw new Error('No such choice'); const r = new Rng(0); r.s = p.rng;
  s.book(); const said = DEFS[o.kind].pick(ctx(s, p, al, r), n, o.data); p.open = null; p.rng = r.s; s.touch(); return said;
}
/** A route the player agreed to stay away from. */
export const soldRoute = (s: Sim, p: Play, a: number, b: number) => p.effects.some(e => e.kind === 'sold' && e.until > s.state.day && s.pair(s.cityOf[e.a], s.cityOf[e.b]) === s.pair(s.cityOf[a], s.cityOf[b]));

// ---------- finding routes ----------
export interface Found { to: number; km: number; people: number; rivals: number; seats: number; type: number; freq: number; profit: number; load: number; aircraft: number; free: boolean }
/** Every place worth a look from one airport, with the best aircraft for each. */
export function finder(s: Sim, al: Airline, from: number, types: number[], own: Set<number>): Found[] {
  const ca = s.cityOf[from], goods = types.length > 0 && types.every(t => s.freight(t)), flow = goods ? flowOf(s) : null, out: Found[] = [], rivals = new Map<number, Set<number>>();
  for (const l of s.state.legs) if (l.al !== al.id && l.end > s.state.day && s.freight(l.type) === goods && (s.cityOf[l.a] === ca || s.cityOf[l.b] === ca)) { const k = s.pair(s.cityOf[l.a], s.cityOf[l.b]); (rivals.get(k) ?? rivals.set(k, new Set()).get(k)!).add(l.al); }
  for (const cb of goods ? cargoCities(s) : s.partners(ca)) {
    if (cb === ca) continue; const k = s.pair(ca, cb); if (!s.mayFly(al, ca, cb) || s.flies(al, k, goods)) continue; const b = s.airportIn(al, cb); if (b < 0) continue;
    let best: ReturnType<typeof evaluate> = null; for (const t of types) { const e = evaluate(s, al, from, b, t, 4); if (e && (!best || e.profit > best.profit)) best = e; } if (!best) continue;
    out.push({ to: b, km: s.airportKm(from, b), people: flow ? (flow.out[cb] + flow.in[cb]) * s.state.cargo!.size / 2 : s.demandNow[k] * s.stim[k] / 365, rivals: rivals.get(k)?.size ?? 0, seats: s.market.seatsOn[k], type: best.type, freq: best.freq, profit: best.profit * 30.4, load: goods ? 0 : best.pax / Math.max(1, 2 * best.freq / 7 * s.seats(al, best.type)), aircraft: best.aircraft, free: own.has(best.type) && s.spare(al, best.type) >= best.aircraft - 0.05 });
  }
  return out.sort((x, y) => y.profit - x.profit);
}
void aircraftFor; void dateOf;
