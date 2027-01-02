/**
 * The people and the long climb: a rival boss who answers what the player does, fights over single routes,
 * takeovers, chapters with a lasting reward, and a front page for the moments that matter.
 * Like play.ts it only reads the simulation and changes it in visible ways, and all of it is plain data.
 */
import { CHAPTERS, PERKS, perkOf } from './chapters.ts';
import type { Sim } from './sim.ts';
import type { Airline, Leg } from './state.ts';
import { I } from './state.ts';
import { clamp } from './config.ts';
import { evaluate } from './planner.ts';
import { rentAt } from './costs.ts';
import { balance, purse } from './finance.ts';
import { lastDay } from './lets.ts';
import { pass } from './planes.ts';
import { Rng } from './util.ts';
import { city, kind, m, pay, rankOf, round, serves, trip, type Ctx, type Play } from './play.ts';

export type Mood = 'proud' | 'sly' | 'hot';
/** Two airlines fight over one route. The one that carries more passengers at the end wins. */
export interface Fight { a: number; b: number; start: number; until: number; share: number; past: number[]; turned?: boolean }
/** A bet on whose airline grows more in a year. Both values are from the day it was made. */
export interface Dare { until: number; stake: number; me: number; them: number }
export interface Feud {
  id: number; boss: string; mood: Mood; heat: number; met: number; next: number; won: number; lost: number;
  fares: Record<number, number>; log: { day: number; text: string }[]; fight?: Fight; dare?: Dare; truce?: number; asked?: number; /** The route of the last fight. */ was?: [number, number];
}
export interface Award { name: string; who: string; mine: boolean; note: string }
/** A front page. Figures inside a text are written as {1234}, like everywhere else. */
export interface Moment { kind: 'first' | 'rival' | 'won' | 'lost' | 'bought' | 'gone' | 'top' | 'chapter' | 'year'; day: number; title: string; text: string; stats?: [string, string, string?][]; awards?: Award[] }

const NAMES: Record<string, string[]> = {
  IN: ['Rao', 'Mehta', 'Kapadia', 'Sengupta', 'Nambiar', 'Chawla', 'Deshmukh', 'Iyengar'], SA: ['Rahman', 'Perera', 'Thapa', 'Chaudhry', 'Wickrama', 'Siddiqi'], NA: ['Holloway', 'Brandt', 'Mercer', 'Whitlock', 'Delgado', 'Sutter', 'Kincaid', 'Okafor'], EU: ['Lindqvist', 'Moreau', 'Castellani', 'Van der Berg', 'Novak', 'Ashworth', 'Keller', 'Duarte'],
  ME: ['Haddad', 'Farouk', 'Al-Sayed', 'Karimi', 'Demir', 'Nasser'], EA: ['Tanaka', 'Lin', 'Park', 'Mori', 'Zhao', 'Kwon', 'Sato', 'Huang'], SE: ['Santoso', 'Nguyen', 'Reyes', 'Wongsa', 'Tan', 'Salleh'], LA: ['Vargas', 'Montoya', 'Salazar', 'Ferreira', 'Quiroga', 'Ibarra'], AF: ['Mensah', 'Okonkwo', 'Diallo', 'Banda', 'Tesfaye', 'Mokoena'], OC: ['Whitford', 'Tamahori', 'Kelso', 'Marchetti', 'Drummond'],
};
const SAY: Record<Mood, Record<'hi' | 'raid' | 'won' | 'lost' | 'cut' | 'idle' | 'sell', string[]>> = {
  proud: { hi: ['There is room for one great airline here. We are already it.'], raid: ['We go where we please. You were keeping the seat warm.', 'This route deserves a proper airline.', 'Consider it an inspection.'], won: ['You fought well. I did not expect to say that.', 'We were leaving anyway.', 'Enjoy your moment. I have had many.'], lost: ['The public has chosen. It usually does.', 'I would send flowers, but you need the money.', 'Quality tells, in the end.'], cut: ['Cheap fares? How desperate.'], idle: ['You again. How charming.'], sell: ['Everything has a price. Even this. Make it quick.'] },
  sly: { hi: ['I have been watching you. Carry on, it is very useful.'], raid: ['I noticed how well that route does for you. Thank you for the research.', 'Your timetable was lying around. I read it.', 'Look up. Those are mine.'], won: ['Interesting. I will remember how you did that.', 'You won the route. Have you checked the others?', 'I only wanted to see what you would do.'], lost: ['You looked at the fare. I looked at the whole board.', 'Half your crew bought shares in us.', 'It was never about this route.'], cut: ['I hoped you would do that.'], idle: ['I was here first. You did not see me.'], sell: ['My owners are tired. I can be persuaded.'] },
  hot: { hi: ['You? I will fly you into the ground.'], raid: ['Your best route? Mine by winter!', 'I am coming for your breakfast flight and your dinner flight!', 'Nobody flies there without asking me!'], won: ['Enjoy it. I am coming back for you.', 'I broke a chair. It was your fault.', 'Next time I bring bigger planes!'], lost: ['Ha! Go home!', 'I am having the map framed!', 'Louder! I cannot hear your engines!'], cut: ['You want a price war? You HAVE a price war!'], idle: ['Get off my route!'], sell: ['Take it. Take it before I change my mind.'] },
};
export const say = (f: Feud, k: keyof typeof SAY.hot) => { const x = SAY[f.mood][k]; return x[(f.won + f.lost) % x.length]; };
const low = (t: string) => t[0].toLowerCase() + t.slice(1);
const set = (s: Sim, l: Leg, fare: number) => { l.fare = clamp(fare, 0.5, 2); l.flown.fare = l.fare; s.dirty = true; };
const pairOf = (s: Sim, l: { a: number; b: number }) => s.pair(s.cityOf[l.a], s.cityOf[l.b]);
const note = (c: Ctx, text: string, tell = true) => { const f = c.p.feud!; f.log.push({ day: c.D, text }); if (f.log.length > 30) f.log.shift(); if (tell) c.s.news(text, c.al.id); };
/** Puts a front page in the archive under News, and its headline in the news. It never covers the game. */
const moment = (s: Sim, al: Airline, p: Play, x: Moment) => { (p.moments ??= []).push(x); if (p.moments.length > 24) p.moments.shift(); s.news(`Front page: ${x.title}`, al.id); };
const foeOf = (c: Ctx) => c.p.feud && c.s.byId.get(c.p.feud.id);
const warm = (f: Feud, x: number) => { f.heat = clamp(f.heat + x, 0, 100); };

// ---------- the fight over a route ----------
/** Passengers a day each side carried on a pair of cities last month. */
export function carried(s: Sim, a: number, b: number, me: number, foe: number): [number, number] {
  const k = s.pair(s.cityOf[a], s.cityOf[b]); let x = 0, y = 0; for (const l of s.state.legs) if ((l.al === me || l.al === foe) && l.end > s.state.day && !s.freight(l.type) && pairOf(s, l) === k) { if (l.al === me) x += l.pax; else y += l.pax; } return [x, y];
}
const shared = (c: Ctx, foe: Airline) => { const his = new Map(c.s.legsOf(foe).filter(l => !c.s.freight(l.type)).map(l => [pairOf(c.s, l), l])); return c.legs.filter(l => !c.s.freight(l.type)).flatMap(l => { const x = his.get(pairOf(c.s, l)); return x ? [[l, x] as [Leg, Leg]] : []; }); };
/** Routes where both fly, for the rival's page. */
export const meeting = (s: Sim, al: Airline, foe: Airline) => shared({ s, legs: s.legsOf(al) } as Ctx, foe);
const begin = (c: Ctx, a: number, b: number) => { const f = c.p.feud!, [x, y] = carried(c.s, a, b, c.al.id, f.id); f.fight = { a, b, start: c.D, until: c.D + 183, share: x + y ? x / (x + y) : 0.5, past: [] }; f.next = c.D + 200; };
/** Backers give the rival what it needs to fly one of the player's routes. */
function raid(c: Ctx, foe: Airline, l: Leg): Leg | null {
  const { s } = c, ca = s.cityOf[l.a], cb = s.cityOf[l.b]; if (s.flies(foe, s.pair(ca, cb)) || !s.mayFly(foe, ca, cb)) return null; const a = s.airportIn(foe, ca), b = s.airportIn(foe, cb); if (a < 0 || b < 0) return null;
  const own = s.fleetCount(foe), size = s.world.aircraft[l.type].seats, types = s.world.aircraft.map((_, i) => i).filter(i => !s.freight(i) && (own.has(i) || s.mayBuy(foe.country, i) && s.onOffer(foe, i) > 0) && s.world.aircraft[i].seats < size * 2 && s.world.aircraft[i].seats > size * 0.4);
  const freq = clamp(Math.round(l.freq * 0.8), 2, 28), best = types.map(t => evaluate(s, foe, a, b, t, 1e9, 1, 1, { freq, fare: 0.85 })).filter(x => !!x).sort((x, y) => y!.profit - x!.profit)[0]; if (!best) return null;
  const need = Math.ceil(best.aircraft - Math.max(0, s.spare(foe, best.type)) - 0.05); if (need > 0) {
    if (s.onOffer(foe, best.type) < need || need > 6) return null; const cost = rentAt(s.world.aircraft[best.type], 2, s.state.tight) * need * 12; if (purse(foe) < cost) { foe.cash += cost; foe.equity += cost; }
    if (!s.acquire(foe, best.type, need, 'lease')) return null; }
  if (!s.slotFree(foe, a, freq) || !s.slotFree(foe, b, freq) || !s.pactFree(foe, a, b, freq)) return null; const x = s.openLeg(foe, a, b, best.type, freq, 0.85, true); x.locked = true; s.dirty = true; return x;
}
const legsAt = (c: Ctx, id: number, f: { a: number; b: number }) => { const k = c.s.pair(c.s.cityOf[f.a], c.s.cityOf[f.b]), al = c.s.byId.get(id); return al ? c.s.legsOf(al).filter(l => !c.s.freight(l.type) && pairOf(c.s, l) === k) : []; };
function settle(c: Ctx, f: Feud, foe: Airline, won: boolean, why = ''): void {
  const { s, al, p } = c, x = f.fight!, where = trip(s, x.a, x.b), [me, them] = carried(s, x.a, x.b, al.id, foe.id); delete f.fight; f.next = c.D + 60 + c.r.int(60);
  for (const l of legsAt(c, foe.id, x)) { l.locked = false; if (won) s.closeLeg(l); else set(s, l, Math.max(l.fare, 0.95)); }
  const quote = say(f, won ? 'won' : 'lost'); if (won) f.won++; else f.lost++; f.was = [x.a, x.b];
  if (won) { const prize = round(Math.max(150e3, c.rev * 0.015)) * (p.perks?.includes('backers') ? 1.5 : 1); warm(f, 15); pay(al, -prize); kind(al, 0.04); note(c, `You win ${where}. ${foe.name} gives up the route.`, false); moment(s, al, p, { kind: 'won', day: c.D, title: `${al.name} wins ${where}`, text: `${why || `After six months of fighting, ${foe.name} takes its aircraft off the route.`} ${f.boss} told this paper: “${quote}” Your backers send ${m(prize)}.`, stats: [['You carried a day', String(Math.round(me))], [`${foe.name} carried`, String(Math.round(them))], ['Fights won and lost', `${f.won} and ${f.lost}`]] }); }
  else { warm(f, -10); kind(al, -0.03); note(c, `You lose the fight for ${where}.`, false); moment(s, al, p, { kind: 'lost', day: c.D, title: `${foe.name} takes ${where}`, text: `${why || 'More people now fly with them than with you.'} ${f.boss} told this paper: “${quote}” You can keep flying the route, or send those aircraft somewhere better.`, stats: [['You carried a day', String(Math.round(me))], [`${foe.name} carried`, String(Math.round(them))], ['Fights won and lost', `${f.won} and ${f.lost}`]] }); }
}

// ---------- takeovers ----------
export const buyPrice = (al: Airline, t: Airline, p: Play) => round(Math.max(t.value * 1.3, 3e6) * (p.feud?.id === t.id ? 1.15 : 1) * (p.perks?.includes('deals') ? 0.85 : 1));
/** Why another airline cannot be bought now, or null. */
export function buyWhy(s: Sim, al: Airline, t: Airline, p: Play): string | null {
  if (t.player) return 'This is your own airline'; if ((t.style === 'cargo') !== (al.style === 'cargo')) return 'Cargo and passenger airlines do not mix'; if (al.op.length < 12) return 'Banks want to see a full year of your results first'; if (al.change) return 'Finish changing your own type of airline first';
  if (p.bought !== undefined && s.state.day - p.bought < 365) return `You are still fitting in the last one. Try again in ${Math.ceil((365 - s.state.day + p.bought) / 30.4)} months`; if (t.value > al.value * 0.66) return 'It is too big for you. You must be worth at least one and a half times as much';
  if (t.country !== al.country) { const L = s.legsOf(t), ok = L.filter(l => s.mayFly(al, s.cityOf[l.a], s.cityOf[l.b])).length; if (ok < L.length / 2) return 'Their country does not let a foreign airline take over its routes'; }
  const x = buyPrice(al, t, p); return purse(al) < x ? `It costs ${m(x)}, and you have ${m(purse(al))}` : null;
}
/** Buys another airline whole. Its aircraft, routes, debts and orders become the player's. */
export function buyOut(s: Sim, al: Airline, id: number, p: Play, price?: number): string | null {
  const t = s.byId.get(id); if (!t) return 'They have closed in the meantime'; const why = price === undefined ? buyWhy(s, al, t, p) : purse(al) < price ? `It costs ${m(price)}, and you have ${m(purse(al))}` : null; if (why) return why; const cost = price ?? buyPrice(al, t, p), planes = s.fleetSize(t); let kept = 0;
  s.book(); lastDay(s, t); const worth = balance(t), points = t.club?.owed ?? 0; al.cash += t.cash - cost; al.loans += t.loans; al.unearned += t.unearned; al.taxDue += t.taxDue; al.equity += worth.totalAssets - worth.totalDebts + points - cost; if (al.ytd !== undefined) al.ytd += t.ytd ?? 0;
  for (let i = 0; i < t.now.length; i++) al.now[i] += t.now[i]; al.mPax += t.mPax; al.mRpk += t.mRpk; al.mAsk += t.mAsk; al.paxYear = (al.paxYear ?? 0) + (t.paxYear ?? 0);
  // Both pasts count together, so the new size does not look like reckless growth.
  for (const k of ['rpk', 'ebitdar'] as const) for (let i = 1; i <= Math.min(al[k].length, t[k].length); i++) al[k][al[k].length - i] += t[k][t[k].length - i];
  for (const lot of t.fleet) { pass(s.state, lot.ids, al.id, al.country, s.state.day); al.fleet.push(lot); } t.fleet = []; for (const x of t.shop ?? []) { pass(s.state, x.lot.ids, al.id, al.country, s.state.day); (al.shop ??= []).push(x); } delete t.shop;
  for (const o of t.orders) { const q = s.state.types[o.type].queue.find(q => q.al === t.id && q.day === o.day); if (!q || al.orders.some(x => x.type === o.type && x.day === o.day)) { al.cash += o.paid; continue; } q.al = al.id; al.orders.push(o); } t.orders = [];
  for (const b of t.bases) if (!al.bases.includes(b)) al.bases.push(b);
  for (const l of s.legsOf(t)) if (s.hand(l, al)) kept++;
  for (const [c, x] of Object.entries(t.known)) al.known[c] = Math.max(al.known[c] ?? 0, x * 0.7); s.merge(al); s.gone(t, `bought by ${al.name}`); s.touch(); p.bought = s.state.day; p.buys = (p.buys ?? 0) + 1;
  moment(s, al, p, { kind: 'bought', day: s.state.day, title: `${al.name} buys ${t.name}`, text: `The price is ${m(cost)}. Its aircraft get your colours this week.${p.feud?.id === t.id ? ` ${p.feud.boss} clears the desk and says: “${say(p.feud, 'sell')}”` : ''}`, stats: [['Aircraft', `+${planes}`], ['Routes', `+${kept}`], ['You fly to', `${serves(s, al)} cities`]] });
  if (p.feud?.id === t.id) { delete p.feud; p.calm = s.state.day + 120; } return null;
}

// ---------- chapters and lasting rewards ----------
const DO: Record<string, { month?: (c: Ctx) => void; once?: (c: Ctx) => void }> = {
  fuel: { month: c => pay(c.al, -c.al.last[I.FUEL] * 0.04) },
  hangar: { month: c => pay(c.al, -c.al.last[I.MAINT] * 0.12) },
  friends: { month: c => pay(c.al, -c.al.last[I.AIRPORT] * 0.07) },
  academy: { month: c => { pay(c.al, -c.al.last[I.CREW] * 0.04); c.al.punctual = clamp(c.al.punctual + 0.005, 0.5, 0.97); } },
  tenant: { month: c => pay(c.al, -c.al.last[I.RENT] * 0.06) },
  fame: { once: c => { c.al.known[c.al.country] = clamp((c.al.known[c.al.country] ?? 0) + 0.25, 0, 0.98); }, month: c => { c.al.known[c.al.country] = clamp((c.al.known[c.al.country] ?? 0) + 0.01, 0, 0.98); } },
  charm: { once: c => kind(c.al, 0.06), month: c => kind(c.al, 0.003) },
};
/** Gives a lasting reward, once. */
export function takePerk(c: Ctx, k: string): void { if (c.p.perks?.includes(k)) return; (c.p.perks ??= []).push(k); DO[k]?.once?.(c); }
/** How many chapters are complete, counting from the first. */
export const chaptersDone = (p: Play, can: (id: string) => boolean) => { let n = 0; while (n < CHAPTERS.length && CHAPTERS[n].goals.every(g => g in p.goals || !can(g))) n++; return n; };

// ---------- what the rival does ----------
const CARDS: Record<Mood, string[]> = {
  proud: ['I read your results over breakfast. Short breakfast.', 'Happy new year. We kept a chair for you, near the door.', 'My accountants send their thanks.', 'One of us will be in the history books.'],
  sly: ['You should lock your office at night.', 'I liked your January plan. All four pages.', 'We have a friend in common. He works for you.', 'Do not change a thing. Really.'],
  hot: ['Every plane you paint, I paint two.', 'This is the year I bury you!', 'I punched a wall when I saw your results.', 'Sleep well. I do not.'],
};
/** Whether an airline could fly any of the player's routes, so that the two can meet at all. */
const reaches = (c: Ctx, x: Airline) => c.legs.some(l => !c.s.freight(l.type) && c.s.mayFly(x, c.s.cityOf[l.a], c.s.cityOf[l.b]));
/** When nobody near could be a rival, somebody founds an airline to take the player on. */
function newcomer(c: Ctx): Airline | undefined {
  const { s, al, r } = c; if (s.state.alone) return; const home = s.cityOf[al.bases[0]], near = s.world.cities.map((x, i) => [i, x.country === al.country && s.mainAirport(i) >= 0 ? s.demandNow[s.pair(i, s.partners(i)[0] ?? i)] * (i === home ? 0.5 : 1) * r.range(0.5, 1) : 0] as const).sort((p, q) => q[1] - p[1])[0];
  return s.challenger(s.mainAirport(near && near[1] > 0 ? near[0] : home), (['hub', 'regional', 'lowcost'] as const)[r.int(3)], clamp(al.value * 0.35, 40e6, 1.5e9)) ?? undefined;
}
/** Picks a rival worth having: near in size, and close to where the player flies. */
function choose(c: Ctx, not?: Airline): Airline | undefined {
  const { s, al, legs } = c, here = new Set(legs.flatMap(l => [s.cityOf[l.a], s.cityOf[l.b]])), home = s.regionOf(al), vmax = Math.max(1e6, al.value);
  return s.state.airlines.filter(x => x !== al && x !== not && !x.player && x.style !== 'cargo' && x.stage < 2 && x.op.length >= 1 && x.value > 0 && s.legsOf(x).length && x.value > al.value * 0.1 && reaches(c, x)).map(x => { const meet = s.legsOf(x).filter(l => here.has(s.cityOf[l.a]) || here.has(s.cityOf[l.b])).length, size = Math.abs(Math.log(Math.max(1e6, x.value) / (vmax * 1.2))); return [x, Math.min(3, meet) + (x.country === al.country ? 3 : s.regionOf(x) === home ? 1 : 0) - size * 1.6] as const; }).sort((p, q) => q[1] - p[1])[0]?.[0];
}
/** Meets a rival when there is none, and now and then sends them after one of the player's routes. Finished chapters pay out. Nothing waits for the player. */
export function rivalMoves(c: Ctx, can: (id: string) => boolean): void {
  const { s, al, p, D, r } = c;
  while ((p.chapter ?? 0) < CHAPTERS.length && chaptersDone(p, can) > (p.chapter ?? 0)) {
    const n = p.chapter ?? 0, k = perkOf(al.style, n), next = CHAPTERS[n + 1]; s.book(); takePerk(c, k); s.later(); p.chapter = n + 1;
    moment(s, al, p, { kind: 'chapter', day: D, title: `Chapter ${n + 1} complete: ${CHAPTERS[n].name}`, text: `${al.name} earns something that lasts: ${low(PERKS[k].name)}. ${PERKS[k].note} ${next ? `Next comes “${next.name}”.` : 'There is nothing left to prove.'}` });
  }
  if (al.style === 'cargo' || al.op.length < 2 || !c.legs.length) return; const f = p.feud;
  if (!f) {
    if (D < (p.calm ?? 0)) return; const foe = choose(c) ?? newcomer(c); if (!foe) { p.calm = D + 30; return; }
    const q = new Rng(foe.id * 7919 + s.state.seed), list = NAMES[s.regionOf(foe)] ?? NAMES.EU, x = p.feud = { id: foe.id, boss: `${'ABCDEFGHIJKLMNOPRSTVW'[q.int(21)]}. ${list[q.int(list.length)]}`, mood: (['proud', 'sly', 'hot'] as const)[q.int(3)], heat: 35, met: D, next: D + 60 + r.int(60), won: 0, lost: 0, fares: {}, log: [] };
    moment(s, al, p, { kind: 'rival', day: D, title: `${x.boss} of ${foe.name} takes you on`, text: `${foe.name} flies from ${city(s, foe.bases[0])}, and its boss has noticed ${al.name}. “${say(x, 'hi')}”`, stats: [[`${foe.name} is worth`, foe.value > 0 ? m(foe.value) : 'just founded'], ['You are worth', m(al.value)]] }); return;
  }
  const foe = s.byId.get(f.id); if (!foe || D < f.next || f.fight || al.stage === 2) return; f.next = D + 100 + r.int(90) - Math.round(f.heat * 0.4);
  // A rival left far behind makes room for a bigger one.
  if (foe.value < al.value * 0.15 && D - f.met > 365) { const x = choose(c, foe); if (x && x.value > al.value * 0.35) { note(c, `You have outgrown ${foe.name}. ${f.boss} stops calling.`); delete p.feud; p.calm = D + 30; return; } }
  s.book(); if (!raids(c, f, foe)) f.next = D + 30; s.later();
}
/** The rival goes after one of the player's best routes. */
function raids(c: Ctx, f: Feud, foe: Airline): boolean {
  const { s, legs, r } = c, good = legs.filter(l => !s.freight(l.type) && l.pax > 3 && l.opened < c.D - 60 && !(f.was && legs.length > 1 && l.a === f.was[0] && l.b === f.was[1])).sort((p, q) => q.profit - p.profit).slice(0, 7); let l: Leg | undefined, his: Leg | null = null;
  for (let i = 0; i < 5 && good.length && !his; i++) { const x = good.splice(Math.min(good.length - 1, r.int(3)), 1)[0]; his = legsAt(c, foe.id, x)[0] ?? raid(c, foe, x); l = x; } if (!l || !his) return false;
  const old = his.opened < c.D; if (old) { set(s, his, Math.min(his.fare, 0.85)); his.locked = true; } begin(c, l.a, l.b); note(c, `${foe.name} goes after ${trip(s, l.a, l.b)}. ${old ? 'It cuts its fares there' : `It starts ${his.freq} flights a week`}. ${f.boss}: “${say(f, 'raid')}”`); return true;
}

/** Once a month: the fight, the bet, answers to the player's fares, lasting rewards, and the front page at new year. */
export function storyMonth(c: Ctx, n: number): void {
  const { s, al, p, D } = c; for (const k of p.perks ?? []) for (let i = 0; i < n; i++) DO[k]?.month?.(c);
  if (!p.flown && c.legs.some(l => l.pax > 0)) { p.flown = true; const l = c.legs.filter(l => l.pax > 0).sort((a, b) => b.pax - a.pax)[0]; if (al.op.length < 4 && al.style !== 'cargo') moment(s, al, p, { kind: 'first', day: D, title: `${al.name} is in the air`, text: `The first flights between ${city(s, l.a)} and ${city(s, l.b)} have landed. A small crowd came to look.`, stats: [['People a day', String(Math.round(l.pax))], ['Seats filled', `${Math.round(l.load * 100)}%`], ['Aircraft', s.world.aircraft[l.type].name]] }); }
  const rank = rankOf(s, al); if (rank === 1 && !p.top && s.state.airlines.length >= 30 && al.op.length >= 12) { p.top = true; moment(s, al, p, { kind: 'top', day: D, title: `Number one in the world`, text: `No airline is worth more than ${al.name}. Everyone below you has just read the same sentence.`, stats: [['Worth', m(al.value)], ['Airlines below you', String(s.state.airlines.length - 1)], ['Aircraft', String(s.fleetSize(al))]] }); }
  const f = p.feud, foe = f && s.byId.get(f.id);
  if (f && !foe) { const shut = s.state.closed.find(x => x.id === f.id); if (shut) moment(s, al, p, { kind: 'gone', day: D, title: `${shut.name} is gone`, text: `It ${shut.reason}. ${f.boss} leaves by the back door. The sky is quieter, but not for long.`, stats: [['Fights won and lost', `${f.won} and ${f.lost}`]] }); delete p.feud; p.calm = D + 90 + c.r.int(60); }
  else if (f && foe) {
    const x = f.fight, both = shared(c, foe);
    if (x) {
      const [me, them] = carried(s, x.a, x.b, al.id, foe.id); x.share = me + them ? me / (me + them) : 0.5; x.past.push(Math.round(x.share * 100) / 100); const his = legsAt(c, foe.id, x), mine = legsAt(c, al.id, x);
      if (!mine.length) settle(c, f, foe, false, 'You left the route.'); else if (!his.length) settle(c, f, foe, true, `${foe.name} has left the route.`); else if (D >= x.until) settle(c, f, foe, x.share >= 0.5);
      // Halfway, a rival that is losing throws in more.
      else if (!x.turned && D > x.start + 85 && x.share > 0.55) { x.turned = true; const l = his[0], more = Math.max(1, Math.round(l.freq * 0.35)); if (c.r.next() < 0.5 && s.spare(foe, l.type) > 0.2 && s.slotFree(foe, l.a, more) && s.slotFree(foe, l.b, more) && s.pactFree(foe, l.a, l.b, more)) { s.setFreq(l, l.freq + more); l.flown.freq = l.freq; s.dirty = true; note(c, `${foe.name} adds ${more} ${more === 1 ? 'flight' : 'flights'} a week to ${trip(s, x.a, x.b)}. It is losing, and it knows.`); } else { set(s, l, l.fare * 0.88); note(c, `${foe.name} cuts its fare again from ${trip(s, x.a, x.b)}. It is losing, and it knows.`); } }
    }
    for (const [l, h] of both) { const was = f.fares[l.id]; if (was === undefined) { if (D - l.opened < 45 && h.opened < l.opened) { warm(f, 12); f.truce = undefined; note(c, `${f.boss} notices you on ${trip(s, l.a, l.b)}. “${say(f, 'idle')}”`); } } else if (l.fare < was * 0.93 && h.fare > 0.72 && !(f.truce && f.truce > D)) { set(s, h, h.fare * 0.94); warm(f, 4); note(c, `${foe.name} answers your fare cut from ${trip(s, l.a, l.b)}. “${say(f, 'cut')}”`); } }
    f.fares = Object.fromEntries(both.map(([l]) => [l.id, l.fare])); if (!f.fight) warm(f, -1);
    const d = f.dare; if (d && D >= d.until) { const mine = al.value / d.me - 1, his = foe.value / d.them - 1, won = mine >= his, per = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`; delete f.dare; pay(al, won ? -d.stake : d.stake); if (won) { foe.now[I.ONEOFF] += d.stake; kind(al, 0.02); } else foe.now[I.ONEOFF] -= d.stake; note(c, won ? `You win the bet with ${f.boss}.` : `You lose the bet with ${f.boss}.`, false);
      moment(s, al, p, { kind: won ? 'won' : 'lost', day: D, title: won ? `${f.boss} pays up` : `You owe ${f.boss}`, text: won ? `You grew more in a year, and ${m(d.stake)} changes hands. “${say(f, 'won')}”` : `${foe.name} grew more in a year, and ${m(d.stake)} changes hands. “${say(f, 'lost')}”`, stats: [['You grew', per(mine)], [`${foe.name} grew`, per(his)]] }); }
  }
  if (s.month === 0 && p.paper !== s.year && al.op.length >= 3) { p.paper = s.year; moment(s, al, p, newYear(c)); }
}
/** The front page of 1 January: the year in figures, and prizes that every airline competes for. */
function newYear(c: Ctx): Moment {
  const { s, al, p } = c, y = al.years[al.years.length - 1], b = al.years[al.years.length - 2], year = s.year - 1, rank = rankOf(s, al), goods = al.style === 'cargo', who = s.state.airlines.filter(x => x.op.length >= 6 && (x.style === 'cargo') === goods && s.fleetSize(x) >= 2), awards: Award[] = [];
  const give = (name: string, f: (x: Airline) => number, say: (v: number) => string, among = who) => { const best = among.map(x => [x, f(x)] as const).sort((p, q) => q[1] - p[1])[0]; if (best && best[1] > 0) awards.push({ name, who: best[0].name, mine: best[0] === al, note: say(best[1]) }); }, last = (x: Airline) => x.years[x.years.length - 1];
  if (who.length >= 3) {
    give('Airline of the year', x => { const a = last(x); return a && a.rev > 0 && a.op > 0 ? clamp(a.op / a.rev, 0, 0.4) * 2 + x.image + x.punctual * 0.5 + Math.min(1, Math.log10(1 + a.pax / 1e5) * 0.3) : 0; }, () => 'for profit, service and size together');
    give(goods ? 'Most carried' : 'Most passengers', x => last(x)?.pax ?? 0, v => `${Math.round(v).toLocaleString('en-US')} ${goods ? 'tonnes' : 'people'}`); if (!goods) give('Best loved', x => x.image, v => `${Math.round(v * 100)} of 100 from passengers`); give('Most on time', x => x.punctual, v => `${Math.round(v * 100)}% of flights`);
    give('Fastest growing', x => { const n = x.valueHist.length; return n > 12 && x.valueHist[n - 13] > 1e6 ? x.value / x.valueHist[n - 13] - 1 : 0; }, v => `worth ${Math.round(v * 100)}% more`);
  }
  const mine = awards.filter(a => a.mine); if (awards[0]?.mine && awards[0].name === 'Airline of the year') p.crowns = (p.crowns ?? 0) + 1; if (mine.length) kind(al, 0.01 * mine.length);
  const up = b && b.rev ? y.rev / b.rev - 1 : 0, was = p.place, title = awards[0]?.mine && awards[0].name === 'Airline of the year' ? `${al.name} is airline of the year` : rank === 1 && s.state.airlines.length > 5 ? `${al.name} ends ${year} on top` : was && rank < was - 2 ? `${al.name} climbs ${was - rank} places` : y.op < 0 ? `A hard ${year} for ${al.name}` : up > 0.5 ? `${al.name} grows by ${Math.round(up * 100)}%` : y.op > 0 ? `${al.name} ends ${year} in profit` : `${year} is over`;
  const first = !b, move = was ? rank < was ? `up from ${was}` : rank > was ? `down from ${was}` : 'the same as last year' : ''; p.place = rank;
  return { kind: 'year', day: c.D, title, text: `${first ? `The first new year of ${al.name}.` : y.op >= b.op ? 'A better year than the last.' : 'The last year was better.'} ${mine.length ? `You take home ${mine.length === 1 ? 'a prize' : `${mine.length} prizes`}.` : awards.length ? 'The prizes went to others.' : 'There is nobody to compare you with yet.'}${p.feud ? ` ${p.feud.boss} sends a card: “${CARDS[p.feud.mood][s.year % 4]}”` : ''}`, awards,
    stats: [['Sales', m(y.rev), b && m(b.rev)], ['Profit on flying', m(y.op), b && m(b.op)], [goods ? 'Tonnes' : 'Passengers', y.pax.toLocaleString('en-US'), b && b.pax.toLocaleString('en-US')], ['Aircraft', String(y.fleet), b && String(b.fleet)], ['Worth', m(al.value), b && m(b.value)], ['World rank', `${rank} of ${s.state.airlines.length}`, move]].map(x => x.map(v => v ?? '')) as [string, string, string][] };
}

// ---------- what the player can start ----------
/** Starts a fight on a route both fly. */
export function challenge(c: Ctx, id: number): string | null {
  const f = c.p.feud, foe = foeOf(c), l = c.legs.find(l => l.id === id); if (!f || !foe) return 'You have no rival now'; if (!l) return 'The route is closed'; if (f.fight) return 'One fight at a time'; const his = legsAt(c, foe.id, l)[0]; if (!his) return `${foe.name} does not fly there`; c.s.book(); delete f.truce; his.locked = true; set(c.s, his, Math.min(his.fare, 0.92)); warm(f, 15); begin(c, l.a, l.b); note(c, `You challenge ${foe.name} on ${trip(c.s, l.a, l.b)}.`, false); c.s.touch(); return null;
}
/** Asks for peace. Angry rivals may refuse. */
export function peace(c: Ctx): string {
  const f = c.p.feud; if (!f) throw new Error('You have no rival now'); if (f.fight) throw new Error('Not in the middle of a fight'); if (f.truce && f.truce > c.D) throw new Error('You already have a truce'); if (f.asked && c.D - f.asked < 180) throw new Error('You asked not long ago. Wait a few months'); f.asked = c.D; const yes = c.p.perks?.includes('deals') || c.r.next() > f.heat / 110; if (!yes) { warm(f, 5); return `${f.boss} hangs up on you.`; } f.truce = c.D + 365; f.next = c.D + 365; warm(f, -25); note(c, `You and ${f.boss} agree to a year of peace.`, false); return `${f.boss} agrees. A year of peace.`;
}
/** Bets on whose airline grows more in a year. */
export function bet(c: Ctx): string | null {
  const f = c.p.feud, foe = foeOf(c); if (!f || !foe) return 'You have no rival now'; if (f.dare) return 'You already have a bet'; if (c.al.op.length < 6) return 'Fly for half a year first'; const stake = stakeOf(c); if (purse(c.al) < stake * 2) return 'You could not pay if you lost';
  f.dare = { until: c.D + 365, stake, me: Math.max(1, c.al.value), them: Math.max(1, foe.value) }; warm(f, 6); note(c, `You bet ${f.boss} ${m(stake)} that you will grow more in a year.`, false); return null;
}
export const stakeOf = (c: Ctx) => round(clamp(c.rev * 0.02, 100e3, 50e6));
