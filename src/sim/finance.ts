import type { Sim } from './sim.ts';
import type { Airline } from './state.ts';
import { I, INCOME, ITEMS } from './state.ts';
import { heldBy, kept, letIncome } from './lets.ts';
import { CFG, STYLES, clamp } from './config.ts';
import { marketValue, rentAt } from './costs.ts';
import { hedgeMonth } from './fuel.ts';
import { clubMonth } from './loyalty.ts';

const F = CFG.finance;
const sum = (a: number[], n = a.length) => { let s = 0; for (let i = Math.max(0, a.length - n); i < a.length; i++) s += a[i]; return s; };
export const fleetBook = (al: Airline) => kept(al).reduce((s, l) => s + (l.owned ? l.book * l.n : 0), 0) + (al.shop ?? []).reduce((s, x) => s + x.lot.book, 0);
export const depositsOf = (al: Airline) => kept(al).reduce((s, l) => s + (l.owned ? 0 : l.deposit * l.n), 0) + al.orders.reduce((s, o) => s + o.paid, 0);
export const leaseDebt = (al: Airline) => kept(al).reduce((s, l) => s + (l.owned ? 0 : l.rent * l.left * l.n), 0);
/** What the airline can really spend now. One-off costs, one-off income and campaigns reach the bank when the month closes, so they are counted here already and no dollar is spent twice. */
export const purse = (al: Airline) => al.cash - al.now[I.ONEOFF] - al.now[I.SELL];
/** Leases as a steady burden. Counting only the months left on today's contracts would make an airline look richer every month until they renew. Aircraft rented out to others weigh a full lease, so the value follows what they really earn. */
export const leaseLoad = (al: Airline) => { let t = 0; for (const l of al.fleet) if (!l.owned) t += l.rent * l.n * CFG.cost.leaseLoad; for (const x of al.lets ?? []) if (x.lot && !x.lot.owned) t += x.lot.rent * CFG.cost.leaseMonths; return t; };
/** What lenders count. A lease that is about to renew is no smaller than any other. */
export const lenderLeases = (al: Airline) => Math.max(leaseDebt(al), leaseLoad(al));
/** What the airline owns less what it owes. The remaining lease payments appear on both sides. */
export function balance(al: Airline) {
  const assets = { cash: al.cash, aircraft: fleetBook(al), leasedAircraft: leaseDebt(al), deposits: depositsOf(al) };
  const debts = { loans: al.loans, leases: leaseDebt(al), unearned: al.unearned, tax: al.taxDue, points: al.club?.owed ?? 0, held: heldBy(al) };
  const a = assets.cash + assets.aircraft + assets.leasedAircraft + assets.deposits, d = debts.loans + debts.leases + debts.unearned + debts.tax + debts.points + debts.held;
  return { assets, debts, totalAssets: a, totalDebts: d, equity: a - d, gap: a - d - al.equity };
}
/** A game saved when tax was worked out month by month: finds the year so far, and takes its months back out of the losses kept for later. */
function startYear(al: Airline, done: number, rate: number): void {
  al.ytd = 0; for (const m of done ? al.last12.slice(-done) : []) { const before = m.reduce((t, x, i) => t + (i === I.TAX ? 0 : INCOME.includes(i) ? x : -x), 0); al.ytd += before; if (before < 0) al.lossCarry = Math.max(0, al.lossCarry + before); else if (rate) al.lossCarry += Math.max(0, before - m[I.TAX] / rate); }
}
/** Closes one month's accounts. */
export function closeBooks(s: Sim, al: Airline): void {
  const n = al.now, st = STYLES[al.style], w = s.wage(al), days = s.monthDays;
  hedgeMonth(s, al); const owes = al.club?.owed ?? 0; clubMonth(s, al); const points = (al.club?.owed ?? 0) - owes; if (al.lets) { const part = s.shutdown() ? 1 - F.aidRent : 1; n[I.LET] += letIncome(al) * part; for (const x of al.lets) if (x.to) x.paid! += x.rent! * part; } const revenue = INCOME.reduce((t, i) => t + n[i], 0), types = new Set(al.fleet.map(l => l.type)).size;
  n[I.SELL] += n[I.TICKET] * s.sell * st.selling + (al.sold ?? 0); delete al.sold;
  n[I.HQ] += CFG.cost.hqFixed / 12 * (0.3 + 0.7 * w) + (revenue - n[I.LET]) * (CFG.cost.hqShare + Math.min(0.05, Math.max(0, types - 1) * st.typePenalty));
  // Growing too fast means new crews to train, late flights and wasted money.
  const h = al.rpk.length, lately = h >= 15 ? sum(al.rpk, 3) / Math.max(1, sum(al.rpk.slice(0, -12), 3)) - 1 : 0;
  if (s.fleetSize(al) >= 8 && lately > F.painFrom) n[I.HQ] += revenue * Math.min(F.painMost, (lately - F.painFrom) * F.pain);
  let rent = 0, dep = 0;
  for (const l of kept(al)) {
    if (l.owned) { const d = Math.min(l.price * (1 - F.residual) / F.life / 12, Math.max(0, l.book - l.price * F.residual)); l.book -= d; dep += d * l.n; }
    else { rent += l.rent * l.n; if (--l.left <= 0 && l.sub === undefined) { l.left = 24; l.rent = rentAt(s.world.aircraft[l.type], s.yearFrac - l.built, s.state.tight); } }
  }
  // In a worldwide shutdown, governments pay part of the wages and lessors accept reduced rent.
  if (s.shutdown()) { n[I.CREW] *= 1 - F.aidWages; n[I.HQ] *= 1 - F.aidWages; rent *= 1 - F.aidRent; }
  n[I.RENT] += rent; n[I.DEP] += dep; n[I.INTEREST] += al.loans * s.loanRate(al) / 12;
  if (al.change) s.changeMonth(al);
  const cost = n[I.FUEL] + n[I.CREW] + n[I.MAINT] + n[I.AIRPORT] + n[I.NAV] + n[I.SELL] + n[I.HQ] + n[I.SERVICE] + n[I.HANDLE];
  const ebitdar = revenue - cost, op = ebitdar - n[I.RENT] - n[I.DEP], before = op - n[I.INTEREST] - n[I.ONEOFF];
  // Tax follows the profit of the year so far. A bad month gives back what a good one added, and a year that ends in a loss costs nothing.
  const rate = s.world.countries[s.countryIdx.get(al.country)!].tax;
  if (al.ytd === undefined) startYear(al, s.month, rate);
  const year = al.ytd! + before, used = Math.min(al.lossCarry, Math.max(0, year) * F.lossUse), tax = (Math.max(0, year) - used) * rate - al.taxDue; al.ytd = year;
  n[I.TAX] = tax; al.taxDue += tax; al.equity += before - tax;
  // Tickets are paid for before the flight, so growth brings cash and a slump takes it away.
  const owed = n[I.TICKET] / days * F.advanceDays, step = owed - al.unearned; al.unearned += step;
  al.cash += before + n[I.DEP] + step + points;
  const pay = Math.min(al.loans, al.loans / F.loanMonths); al.loans -= pay; al.cash -= pay;
  if (s.month === 11) { al.cash -= al.taxDue; al.taxDue = 0; al.lossCarry += year < 0 ? -year : -used; al.ytd = 0; }
  al.last = n; al.now = new Array(ITEMS).fill(0);
  al.last12.push(n); if (al.last12.length > 12) al.last12.shift();
  for (const [h, v] of [[al.ebitdar, ebitdar], [al.revenue, revenue], [al.op, op], [al.rpk, al.mRpk]] as [number[], number][]) { h.push(v); if (h.length > 60) h.shift(); }
}
/** Loans, investors, warnings, rescue. Returns a reason when the airline must close. */
export function treasury(s: Sim, al: Airline): string | null {
  const st = STYLES[al.style], perDay = s.costPerDay(al), days = al.cash / perDay, need = st.cashDays * (1.5 - al.strategy.risk);
  const year = sum(al.ebitdar, 12) * 12 / Math.max(1, Math.min(12, al.ebitdar.length)), auto = !al.player || al.strategy.autopilot;
  if (al.cash < 0) {
    if (al.rescued) return 'ran out of cash after a rescue';
    if (al.equity < -Math.max(4 * Math.abs(year), sum(al.revenue, 12) * 0.5)) return 'debts too large to rescue';
    // Creditors forgive a third of the loans and put in new cash for half the airline.
    const cut = al.loans * F.rescueDebtCut, fresh = perDay * 45 - al.cash;
    al.loans -= cut; al.cash += fresh; al.equity += cut + fresh; al.stake *= 1 - F.rescueStake; al.rescued = true; al.stage = 1;
    s.news(`${al.name} is rescued by its creditors`, al.id); return null;
  }
  al.stage = days < F.crisisDays ? 2 : days < F.warnDays ? 1 : 0;
  if (!auto) return null;
  if (days < need * 0.8) {
    const room = Math.max(0, year * Math.min(F.maxLeverage, st.debtLimit) - al.loans - leaseDebt(al)), want = perDay * need - al.cash, get = Math.min(room, want);
    if (get > perDay) { al.loans += get; al.cash += get; }
    if (al.cash / perDay < F.warnDays && al.stake > 1 - F.maxSharesSold) {
      // Sell shares at a discount. Investors want to see a business, or a very young one.
      const worth = Math.max(al.value, 0) * 0.75, raise = Math.min(perDay * need - al.cash, worth * 0.4);
      if (raise > perDay * 3 && s.mood > 0.85) { al.stake *= 1 - raise / (worth + raise); al.cash += raise; al.equity += raise; }
    }
  } else if (days > need * 1.8 && al.loans > 0) { const p = Math.min(al.loans, al.cash - perDay * need * 1.5); al.loans -= p; al.cash -= p; }
  // Computer airlines pay out what they cannot use.
  else if (!al.player && days > need * 1.6) { const p = (al.cash - perDay * need * 1.5) * 0.2; al.cash -= p; al.equity -= p; }
  al.stage = al.cash / perDay < F.crisisDays ? 2 : al.cash / perDay < F.warnDays ? 1 : 0;
  return null;
}
/** Earning power times a multiple, less debt. */
export function appraise(s: Sim, al: Airline) {
  const n = al.ebitdar.length, y1 = n ? sum(al.ebitdar, 12) * 12 / Math.min(12, n) : 0, y5 = n ? sum(al.ebitdar) * 12 / n : 0;
  const power = CFG.value.recent * y1 + (1 - CFG.value.recent) * y5;
  let grow = 0;
  if (n >= 36) { const rec = sum(al.rpk, 12), old = sum(al.rpk.slice(0, -24), 12), wr = s.worldGrowth3(); grow = old > 0 ? clamp(((rec / old) ** 0.5 - 1 - wr) * 14, -2, 2.5) : 0; }
  const yr: number[] = []; for (let i = n; i >= 12; i -= 12) yr.push(sum(al.op.slice(i - 12, i)) / Math.max(1, sum(al.revenue.slice(i - 12, i))));
  let steady = 0; if (yr.length > 1) { const m = sum(yr) / yr.length, sd = Math.sqrt(yr.reduce((a, x) => a + (x - m) ** 2, 0) / yr.length); steady = clamp(1 - sd * 28, -1, 1); }
  const care = clamp((al.safety + al.punctual - 1.6) * 2, -0.5, 0.5);
  const multiple = clamp((CFG.value.base - (al.style === 'cargo' ? 1.5 : 0) + grow + steady + care) * clamp(s.mood, 0.8, 1.2), CFG.value.min, CFG.value.max);
  const netDebt = al.loans + leaseLoad(al) - (al.cash - al.unearned - (al.club?.owed ?? 0) - heldBy(al));
  let owned = 0; for (const l of kept(al)) if (l.owned) owned += l.n * marketValue(s.world.aircraft[l.type], s.yearFrac - l.built, s.state.tight);
  const breakup = Math.max(0, CFG.value.breakupAircraft * owned + al.cash - al.unearned - al.loans);
  return { power, multiple, netDebt, breakup, value: Math.max(breakup, multiple * power - netDebt), grow, steady, care };
}
