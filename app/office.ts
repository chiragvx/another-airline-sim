/** The office: money, and what the managers are told and did. */
import { Raw, cash, date, html, pct, plural } from './ui.ts';
import { SIZES, TEAM, cashMoves } from '../src/sim/managers.ts';
import { INCOME } from '../src/sim/state.ts';
import type { Deed, Pref } from '../src/sim/state.ts';
import { S, act, city, nav, plane, sign, told, world, yearOf } from './ctx.ts';

const mine = () => S.me!;
export function income() {
    const m = S.me!, L = ['Tickets', 'Extras', 'Fuel', 'Crew', 'Maintenance', 'Airports', 'Air traffic control', 'Selling', 'Head office', 'Service on board', 'Aircraft rent', 'Wear on owned aircraft', 'Interest', 'One-off costs', 'Tax', 'Cargo', 'Cargo handling', 'Aircraft rented out'], ORDER = [0, 1, 15, 17, 2, 3, 4, 5, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14], line = (a: number[], i: number) => INCOME.includes(i) ? a[i] : -a[i], tot = (a: number[]) => a.reduce((t, _, i) => t + line(a, i), 0);
  return html`<h3>Income</h3><table><thead><tr><th></th><th>Last month</th><th>${m.months < 12 ? plural(m.months, 'month') : '12 months'}</th></tr></thead><tbody>${ORDER.map(i => m.year[i] || m.month[i] ? html`<tr><td>${L[i]}</td><td>${cash(line(m.month, i))}</td><td>${cash(line(m.year, i))}</td></tr>` : '')}<tr class="sum"><td>Result</td><td class="${sign(tot(m.month))}">${cash(tot(m.month))}</td><td class="${sign(tot(m.year))}">${cash(tot(m.year))}</td></tr></tbody></table>`;
}
/** Cash, loans and what could still be borrowed. */
export function debt() {
  const m = S.me!, room = m.creditLeft; return html`<h3>Cash and debt</h3><dl class="figs"><div><dt>Cash</dt><dd>${cash(m.cash)}</dd></div><div><dt>Lasts for</dt><dd>${m.cashDays > 730 ? 'over 2 years' : plural(Math.round(m.cashDays), 'day')}</dd></div><div><dt>Loans</dt><dd>${cash(m.loans)}</dd></div><div><dt>Leases still to pay</dt><dd>${cash(m.leases)}</dd></div><div><dt>Your share</dt><dd>${pct(m.stake)}</dd></div></dl>
      <div class="row"><button data-do="borrow" ${room > 1e5 ? '' : new Raw('disabled')}>Borrow</button><button data-do="repay" ${m.loans > 0 ? '' : new Raw('disabled')}>Repay</button></div><p class="quiet">${room > 1e5 ? `Lenders would give you up to ${cash(room)} more.` : 'Lenders will not add more until your yearly earnings grow.'}</p>`;
}
/** Every year so far. */
export function history() {
  const m = S.me!; return html`${m.years.length ? html`<h3>Year by year</h3><div class="wide"><table><thead><tr><th>Year</th><th>Sales</th><th>Profit on flying</th><th>Aircraft</th><th>Worth</th></tr></thead><tbody>${m.years.slice(-60).reverse().map(y => html`<tr><td>${y.y}</td><td>${cash(y.rev)}</td><td class="${sign(y.op)}">${cash(y.op)}</td><td>${y.fleet}</td><td>${cash(y.value)}</td></tr>`)}</tbody></table></div>` : ''}`;
}
/** What the airline owns and owes at the end of last month, against the earliest month end of the last twelve. */
export function balanceSheet() {
  const m = mine(), S = m.sheets, b = S[S.length - 1], a = S[0], has = S.length > 1, own = (x: number[]) => x[0] + x[1] + x[2] + x[3], owe = (x: number[]) => x[4] + x[5] + x[6] + x[7] + (x[12] ?? 0) + (x[13] ?? 0), when = (x: number[]) => date(x[9], true);
  const row = (n: string, f: (x: number[]) => number, sum = false) => f(a) || f(b) || sum ? html`<tr class="${sum ? 'sum' : ''}"><td>${n}</td><td>${cash(f(b))}</td>${has ? html`<td>${cash(f(a))}</td><td class="${sum && n !== 'Total you owe' ? sign(f(b) - f(a)) : ''}">${cash(f(b) - f(a), true)}</td>` : ''}</tr>` : '';
  const head = (n: string) => html`<thead><tr><th>${n}</th><th>${when(b)}</th>${has ? html`<th>${when(a)}</th><th>Change</th>` : ''}</tr></thead>`, mv = has ? cashMoves(S) : null, line = (n: string, x: number) => Math.abs(x) >= 1 ? html`<tr><td>${n}</td><td>${cash(x, true)}</td></tr>` : '';
  return html`<h3 class="top">Balance sheet</h3><p class="lead">You own ${cash(own(b))} and owe ${cash(owe(b))}, which leaves <b class="${sign(b[8])}">${cash(b[8])}</b>.</p>
    <div class="wide"><table class="sheet">${head('What you own')}<tbody>${row('Cash', x => x[0])}${row('Your own aircraft', x => x[1])}${row('Leased aircraft', x => x[2])}${row('Deposits paid', x => x[3])}${row('Total you own', own, true)}</tbody>${head('What you owe')}<tbody>${row('Loans', x => x[4])}${row('Leases still to pay', x => x[5])}${row('Tickets sold but not flown', x => x[6])}${row('Tax due', x => x[7])}${row('Points owed to members', x => x[12] ?? 0)}${row('Deposits from airlines that rent from you', x => x[13] ?? 0)}${row('Total you owe', owe, true)}</tbody><tbody>${row('What is left', x => x[8], true)}</tbody></table></div>
    <p class="quiet">Leased aircraft are on both sides, because you can use them but must keep paying for them. The airline is worth ${cash(m.value)}, which also counts what it is expected to earn.</p>
    ${mv ? html`<h3>Why your cash changed</h3><p class="quiet">From ${when(a)} to ${when(b)}.</p><table><tbody>${line('Flying and running the airline', mv.result)}${line('Buying and selling aircraft', mv.aircraft)}${line('Deposits on aircraft', mv.deposits)}${line(mv.loans < 0 ? 'Loans repaid' : 'New loans', mv.loans)}${line('New shares, investors and rescues', mv.owners)}${line('Tickets sold ahead', mv.tickets)}${line('Tax not paid yet', mv.tax)}${line('Points not used yet', mv.points)}<tr class="sum"><td>Change in cash</td><td class="${sign(mv.total)}">${cash(mv.total, true)}</td></tr></tbody></table>` : html`<p class="quiet">After your first full month, this also shows what changed and why.</p>`}
    ${m.yearSheets.length ? html`<h3>At the end of each year</h3><div class="wide"><table><thead><tr><th>Year</th><th>Cash</th><th>Own</th><th>Owe</th><th>Left</th></tr></thead><tbody>${m.yearSheets.slice(-20).reverse().map(x => html`<tr><td>${yearOf(x[9])}</td><td>${cash(x[0])}</td><td>${cash(own(x))}</td><td>${cash(owe(x))}</td><td class="${sign(x[8])}">${cash(x[8])}</td></tr>`)}</tbody></table></div>` : ''}`;
}
export const MORE = { shown: 40, team: '', how: 'prefer', what: '' };
/** One thing a manager did, in plain words. */
function deed(d: Deed): { what: string; effect: string } {
  const r = d.a !== undefined && d.b !== undefined ? `${city(d.a).name} to ${city(d.b).name}` : '', t = d.type !== undefined ? plane(d.type) : '', n = d.n ?? 0, many = `${n} × ${t}`, paid = d.cash && Math.abs(d.cash) >= 1 ? ` ${d.cash < 0 ? 'Paid' : 'Got'} ${cash(Math.abs(d.cash))}.` : '', rent = d.rent && Math.abs(d.rent) >= 1 ? ` Rent ${d.rent > 0 ? 'up' : 'down'} ${cash(Math.abs(d.rent))} a month.` : '';
  const route = d.was === undefined ? '' : d.kind === 'close' ? '' : d.kind === 'open' ? d.now ? `The route now makes ${cash(d.now)} a month.` : 'No result yet.' : `The route made ${cash(d.was)} a month before and ${cash(d.now ?? 0)} after.`;
  switch (d.kind) {
    case 'open': return { what: `Opened ${r} with ${/^[AEIOU]/.test(t) ? 'an' : 'a'} ${t}, ${d.to} flights a week`, effect: route };
    case 'close': return { what: `Closed ${r}`, effect: '' };
    case 'flights': return { what: `${d.to! > d.from! ? 'Added' : 'Cut'} flights on ${r}, from ${d.from} to ${d.to} a week`, effect: route };
    case 'swap': return { what: `Changed the aircraft on ${r} from ${plane(d.from!)} to ${plane(d.to!)}`, effect: route };
    case 'fares': return { what: `${d.from ? `Raised fares on ${plural(d.from, 'route')}` : ''}${d.from && d.to ? ' and lowered' : d.to ? 'Lowered fares' : ''}${d.to ? (d.from ? ` them on ${d.to}` : ` on ${plural(d.to, 'route')}`) : ''}`, effect: `${Math.abs(n * 100).toFixed(1)}% ${n < 0 ? 'lower' : 'higher'} on average, on the routes that changed.` };
    case 'get': return { what: `Leased ${many}`, effect: (paid + rent).trim() }; case 'order': return { what: `Ordered ${many} from the factory`, effect: paid.trim() };
    case 'arrive': return { what: `Received ${many} from the factory`, effect: (paid + rent).trim() }; case 'return': return { what: `Gave up ${many}`, effect: (paid + rent).trim() };
    case 'base': return { what: `Made ${city(d.a!).name} a home city`, effect: '' }; case 'borrow': return { what: `Borrowed ${cash(d.cash!)}`, effect: '' }; case 'repay': return { what: `Repaid ${cash(-d.cash!)} of loans`, effect: '' };
    case 'shares': return { what: `Sold new shares for ${cash(d.cash!)}`, effect: `Your share went from ${pct(d.from!)} to ${pct(d.to!)}.` };
  }
}
export function managersDid() {
  const m = S.me!, x = m.did, on = m.strategy.autopilot; if (!m.log.length) return html`<h3 class="top">What your managers did</h3><p class="quiet">${on ? 'They have not changed anything yet. They go through the airline once a month.' : 'You run everything yourself, so there is nothing to show.'}</p>`;
  const aircraft = (n: number) => `${n} aircraft`, join = (a: (string | false | 0)[]) => a.filter(Boolean).join(', ') || 'Nothing', up = Math.round((x.fares - 1) * 1000) / 10;
  const say: Record<string, [string, string, string]> = {
    network: [join([x.opened && `${x.opened} opened`, x.closed && `${x.closed} closed`, x.changed && plural(x.changed, 'other change')]), x.opened + x.closed + x.changed ? cash(x.routes, true) + ' a month' : '', sign(x.routes)], sales: [up ? `Fares ${Math.abs(up)}% ${up > 0 ? 'higher' : 'lower'} overall` : 'Fares about the same', '', ''],
    fleet: [join([x.got && `${aircraft(x.got)} added`, x.ordered && `${x.ordered} ordered`, x.returned && `${x.returned} given up`]), x.paid || x.rent ? `${cash(x.paid, true)}${Math.abs(x.rent) >= 1 ? `, and rent ${cash(x.rent, true)} a month` : ''}` : '', ''], finance: [join([x.borrowed > 1 && `Borrowed ${cash(x.borrowed)}`, x.borrowed < -1 && `Repaid ${cash(-x.borrowed)}`, x.shares > 1 && 'Sold shares']), x.borrowed + x.shares ? cash(x.borrowed + x.shares, true) : '', ''],
  };
  const list = m.log.filter(d => !MORE.team || TEAM.find(t => t[0] === MORE.team)![2].includes(d.kind)), cut = list.slice(0, MORE.shown); let last = '';
  return html`<h3 class="top">What your managers did</h3><p class="quiet">${on ? '' : 'They no longer work for you. '}This covers ${x.days > 330 ? 'the last twelve months' : 'the time since they started, up to twelve months'}.</p>
    <table class="team"><thead><tr><th>Manager</th><th>Did</th><th>Money</th></tr></thead><tbody>${TEAM.map(([k, n]) => html`<tr><td>${n}</td><td>${say[k][0]}</td><td class="${say[k][2]}">${say[k][1]}</td></tr>`)}</tbody></table>
    <p class="quiet">For Network, the money is how much more or less the changed routes earn now. Rivals, seasons and oil are part of that too.</p>
    ${x.swayed ? html`<p>Your preferences changed ${x.swayed} of their ${plural(x.choices, 'aircraft choice')}. ${x.lost > 0 ? `By their own guess, the other choices would have earned about ${cash(x.lost)} more a month.` : 'By their own guess, that cost you nothing.'}</p>` : ''}
    <h3>Every change</h3><div class="chips" role="group" aria-label="Which manager">${[['', 'All'], ...TEAM].map(t => html`<button data-do="team" data-id="${t[0]}" data-key="tm${t[0]}" aria-pressed="${String(MORE.team === t[0])}">${t[1]}</button>`)}</div>
    ${cut.length ? html`<ul class="news">${cut.map(d => { const w = date(d.day, true), e = deed(d), h = w !== last; last = w; return html`<li>${h ? html`<time>${w}</time>` : ''}<b>${e.what}</b><span class="s">${told(d.why)}</span>${e.effect ? html`<span>${e.effect}</span>` : ''}</li>`; })}</ul>` : html`<p class="quiet">Nothing yet.</p>`}${list.length > cut.length ? html`<button data-do="moreDeeds">Show more</button>` : ''}`;
}
/** Preferences in words, and the choices for a new one. */
export function preferences() {
  const list = S.me!.strategy.prefs ?? [], y = yearOf(S.F!.day), now = world.aircraft.filter(t => !t.freight && t.first <= y + 1 && (t.last ?? 9999) >= y - 15), makers = [...new Set(now.map(t => t.maker))].sort(), name = (w: string) => { const v = w.slice(w.indexOf(':') + 1); return w.startsWith('maker:') ? `aircraft by ${v}` : w.startsWith('type:') ? `the ${world.aircraft.find(t => t.id === v)?.name ?? v}` : WHAT[w] ?? v; }, opt = (w: string, n: string) => html`<option value="${w}" ${w === MORE.what ? new Raw('selected') : ''}>${n}</option>`, HOW = { prefer: 'Prefer', avoid: 'Avoid', only: 'Only', never: 'Never' };
  return html`<h3>Their preferences</h3><p class="quiet">${list.length ? 'They follow these when they choose aircraft and routes. Aircraft you already have keep flying.' : 'None. They pick whatever they expect to earn the most, whoever built it.'}</p>
    ${list.length ? html`<ul class="list prefs">${list.map((p, i) => html`<li><span class="t"><b>${HOW[p.how]} ${name(p.what)}</b><button class="link" data-do="dropPref" data-id="${i}" data-key="dp${p.what}">Remove</button></span></li>`)}</ul>` : ''}
    <div class="two"><label for="w-how">Tell them to<select id="w-how">${Object.entries(HOW).map(([k, n]) => html`<option value="${k}" ${k === MORE.how ? new Raw('selected') : ''}>${n}</option>`)}</select></label>
    <label for="w-what">What<select id="w-what"><optgroup label="Maker">${makers.map(x => opt('maker:' + x, x))}</optgroup><optgroup label="Size">${Object.entries(SIZES).map(([k, v]) => opt('size:' + k, v[2]))}</optgroup><optgroup label="Engine">${opt('power:jet', 'Jets')}${opt('power:prop', 'Propeller aircraft')}</optgroup><optgroup label="Age">${opt('age:new', 'New aircraft')}${opt('age:used', 'Used aircraft')}</optgroup><optgroup label="Routes">${opt('route:home', 'Routes at home')}${opt('route:abroad', 'Routes abroad')}${opt('route:alone', 'Routes nobody else flies')}</optgroup><optgroup label="One aircraft type">${now.map(t => opt('type:' + t.id, t.name))}</optgroup></select></label></div>
    <button data-do="addPref">Add this preference</button><p class="quiet">Prefer and avoid are a nudge, so a much better plan can still win. Only and never are rules. All of them can cost you money, and the record shows when it changed a choice.</p>`;
}
const WHAT: Record<string, string> = { 'size:small': 'small aircraft, under 90 seats', 'size:middle': 'mid-size aircraft, 90 to 199 seats', 'size:large': 'large aircraft, 200 seats or more', 'power:jet': 'jets', 'power:prop': 'propeller aircraft', 'age:new': 'new aircraft', 'age:used': 'used aircraft', 'route:home': 'routes at home', 'route:abroad': 'routes abroad', 'route:alone': 'routes nobody else flies' };
export async function setPrefs(list: Pref[]) { await act('strategy', { prefs: list }); nav.draw(); }
