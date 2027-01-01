/** The Service tab: what passengers get, who has heard of the airline, and the cabins. */
import type { Choice, Patch } from '../src/sim/state.ts';
import type { World } from '../src/sim/world-types.ts';
import { cash, count, date, html, pct, plural, put, Raw } from './ui.ts';
import type { Effect, Full, Leaving, Me, RouteRow } from './protocol.ts';

type Ask = <T = string | null>(op: string, ...args: unknown[]) => Promise<T>;
export interface Tools { world: World; me(): Me; full(): Full; ask: Ask; act(op: string, ...args: unknown[]): Promise<boolean>; dialog(r: Raw): void; dlg: HTMLDialogElement; draw(): void; show(): void; place(i: number): string; country: Map<string, string>; toast(t: string, bad?: boolean): void }

const INCHES = [28, 30, 32, 34], off = (x: boolean) => x ? new Raw('disabled') : '', on = (x: boolean) => x ? new Raw('selected') : '', bar = (x: number, bad = false) => html`<span class="bar ${bad ? 'low' : ''}"><i style="width:${Math.round(Math.max(0, Math.min(1, x)) * 100)}%"></i></span>`;
type Key = keyof Choice;
/** Each setting: its name, and what each step means. */
const SET: [Key, string, string[]][] = [
  ['legroom', 'Legroom', ['28 inches, most seats', '30 inches', '32 inches', '34 inches, fewest seats']],
  ['food', 'Food and drink', ['None', 'For sale, which earns money', 'Free snack', 'Free hot meal']],
  ['crew', 'Cabin crew', ['The legal minimum', 'A normal crew', 'Extra crew, 7% more pay']],
  ['screens', 'Screens and wifi', ['None', 'Shared screens, $0.3m an aircraft', 'Own screen and wifi, $1m an aircraft']],
  ['ground', 'At the airport', ['Basic', 'Normal desks', 'Lounge and fast queues']],
  ['clean', 'Cleaning', ['Quick clean, $25 less a flight', 'Normal', 'Deep clean, $60 more a flight']],
  ['bags', 'Checked bags', ['Included', 'Paid for']], ['seat', 'Choosing a seat', ['Free', 'Paid for']], ['change', 'Changing a ticket', ['Free', 'Paid for']],
];
const LOCAL: Key[] = ['legroom', 'food', 'ground', 'bags', 'seat', 'change'];
const PARTS: [string, string, number][] = [['legroom', 'Legroom', 25], ['food', 'Food and drink', 15], ['crew', 'Cabin crew', 15], ['screens', 'Screens and wifi', 10], ['ground', 'At the airport', 10], ['age', 'Age and cleaning', 10], ['punctual', 'On time', 15]];
const GROUP: Record<string, string> = { home: 'Domestic', near: 'Short international', far: 'Long international' }, FARES = [0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.3, 1.4, 1.6];
const signed = (x: number) => Math.abs(x) < 50 ? 'no change' : cash(x, true), word = (x: number) => x < 50 && x > -50 ? '' : x < 0 ? 'down' : 'up';

export function serviceTab(t: Tools, more: { partners(): Raw; club(): Raw }) {
  let where: string | number = 'all', view: 'set' | 'ads' | 'cabins' | 'partners' | 'club' = 'set';
  const named = (w: string | number) => typeof w === 'number' ? (() => { const r = t.me().routes.find(r => r.id === w); return r ? `${t.place(r.a)} – ${t.place(r.b)}` : 'This route'; })() : w === 'all' ? 'Whole airline' : GROUP[w] ?? w;
  const lock = (what: string, n: number) => html`<div class="note"><p><b>${what} opens when you have had ${n} aircraft.</b></p><p>Small airlines start simple. <button class="link" data-do="openAll" data-key="oa">Open every option now</button></p></div>`;
  const patch = (w = where): Patch => { const m = t.me(), r = typeof w === 'number' ? m.routes.find(r => r.id === w) : null; return w === 'all' ? {} : r ? r.set ?? {} : m.service.groups[w] ?? {}; };
  /** What counts when this level says nothing. */
  const above = (k: Key): [number, string] => { const m = t.me(), r = typeof where === 'number' ? m.routes.find(r => r.id === where) : null, g = r && m.service.groups[r.group]?.[k]; return g !== undefined && g !== null ? [g as number, named(r!.group).toLowerCase()] : [m.service.set[k], 'the airline']; };

  function rating(): Raw {
    const m = t.me(), v = m.service, r = typeof where === 'number' ? m.routes.find(r => r.id === where) : null, p = v.parts as unknown as Record<string, number>, rep = r ? r.img : m.image, now = r ? r.exp : v.exp;
    return html`<div class="rate"><div><b class="big">${Math.round(rep * 100)}</b><span class="s">What passengers think of you, out of 100</span></div><div><b class="big">${now < 0 ? 'New' : Math.round(now)}</b><span class="s">What they get today</span></div></div>
      <p class="quiet">${now < 0 ? '' : now > rep * 100 + 1 ? 'Opinion is rising towards what you give them, slowly.' : now < rep * 100 - 1 ? 'Opinion is falling towards what you give them, and it falls fast.' : 'Opinion matches what you give them.'} Better opinion lets you charge more, mostly where people travel for work.</p>
      ${r ? '' : html`<details ${v.opens.service ? '' : new Raw('open')}><summary>Where the points come from</summary><table class="pts"><tbody>${PARTS.filter(([k]) => k !== 'screens' || v.screens).map(([k, n, of]) => html`<tr><td>${n}</td><td>${bar(p[k] / of, p[k] / of < 0.35)}</td><td>${p[k].toFixed(0)} of ${of}</td></tr>`)}${p.charges ? html`<tr><td>Extra charges</td><td></td><td class="down">−${(-p.charges).toFixed(0)}</td></tr>` : ''}</tbody></table></details>`}`;
  }
  function settings(): Raw {
    const m = t.me(), v = m.service; if (typeof where === 'number' && !m.routes.some(r => r.id === where)) where = 'all'; if (!v.opens.service) return html`${rating()}${lock('Choosing your service', 3)}`;
    const own = Object.keys(v.groups).filter(g => !(g in GROUP)), here = patch(), r = typeof where === 'number' ? m.routes.find(r => r.id === where)! : null, keys = where === 'all' ? SET : SET.filter(([k]) => LOCAL.includes(k)), changed = Object.keys(here).filter(k => k !== 'name').length;
    const chip = (g: string | number, n: string) => html`<button data-do="where" data-id="${g}" data-key="wh${g}" aria-pressed="${String(where === g)}">${n}</button>`, many = r ? '' : where === 'all' ? plural(m.routes.length, 'route') : plural(v.routes[where] ?? 0, 'route');
    return html`${rating()}<h3>Your settings for</h3><div class="chips">${chip('all', 'Whole airline')}${v.opens.groups ? html`${Object.keys(GROUP).map(g => chip(g, GROUP[g]))}${own.map(g => chip(g, g))}` : ''}${r ? chip(where, named(where)) : ''}</div>
      <p class="quiet">${r ? html`Only this route. It belongs to ${named(r.group).toLowerCase()}.` : where === 'all' ? `All ${many}, unless a group or a route has its own setting.` : `${many}. What you leave alone follows the whole airline.`} You see the likely effect before anything changes.${v.opens.groups ? '' : ' Groups of routes open with 10 aircraft or your first route abroad.'}</p>
      ${keys.map(([k, name, steps]) => { const [lo, hi] = v.range[k], mine = here[k], [up, from] = above(k), cur = where === 'all' ? v.set[k] : mine ?? -1, most = k === 'screens' ? v.screens : 9; if (k === 'screens' && !v.screens) return ''; return html`<label class="opt" for="o-${k}"><span>${name}${where !== 'all' && mine !== undefined ? html` <span class="tag">Different</span>` : ''}</span><select id="o-${k}" data-opt="${k}">${where === 'all' ? '' : html`<option value="-1" ${on(cur === -1)}>${steps[up].split(',')[0]}, as ${from}</option>`}${steps.map((n, i) => html`<option value="${i}" ${on(cur === i)} ${off(i < lo || i > hi || i > most)}>${n}${i < lo || i > hi ? ' (not for your type)' : i > most ? ' (not invented yet)' : ''}</option>`)}</select></label>`; })}
      ${r ? '' : html`<label class="opt" for="o-fare"><span>Fares${where !== 'all' && here.fare !== undefined ? html` <span class="tag">Different</span>` : ''}</span><select id="o-fare" data-opt="fare">${[...new Set([...FARES, where === 'all' ? m.strategy.fare : here.fare ?? 1])].sort((a, b) => a - b).map(x => html`<option value="${x}" ${on(Math.abs(x - (where === 'all' ? m.strategy.fare : here.fare ?? 1)) < 1e-6)}>${Math.round(x * 100)}% of ${where === 'all' ? 'normal' : 'your usual fare'}</option>`)}</select></label>`}
      ${where !== 'all' && !r ? html`<label class="tick"><input type="checkbox" id="o-auto" data-opt="auto" ${here.auto === false ? new Raw('checked') : ''}> Keep managers away from these routes</label>` : ''}
      ${where !== 'all' && changed ? html`<div class="row"><button data-do="resetWhere" data-key="rw">Reset ${changed > 1 ? `all ${changed} differences` : 'the difference'}</button></div>` : ''}
      ${r ? html`<div class="row"><button data-do="route" data-id="${r.id}" data-key="br">Back to the route</button></div>` : v.opens.groups ? html`<div class="row"><button data-do="newGroup" data-key="ng">Make a group of routes</button>${own.includes(String(where)) ? html`<button class="danger" data-do="dropGroup" data-key="dg">Remove this group</button>` : ''}</div>` : ''}`;
  }
  const KIND = { launch: 'Route launch', sale: 'Fare sale', sponsor: 'Sponsorship' };
  function ads(): Raw {
    const m = t.me(), v = m.service; if (!v.opens.marketing) return lock('Marketing', 5); const manual = !v.autoAds;
    return html`<h3 class="top">Who has heard of you</h3><p class="quiet">People book with names they know. Flights make you known by themselves. Money makes it faster, and the first part of a budget does the most. People forget about 8% of it each month. Last month you spent ${cash(v.adCost)}.</p>
      <label class="tick"><input type="checkbox" id="ads-auto" data-ads="auto" ${v.autoAds ? new Raw('checked') : ''}> Let managers set the budgets, at about 1% of sales</label>
      <ul class="list lands">${v.known.map(k => html`<li><span class="t"><b>${t.country.get(k.country) ?? k.country}</b><span>${pct(k.share)} know you</span></span>${bar(k.share, k.share < 0.2)}${manual ? html`<label class="opt" for="b-${k.country}"><span>A month</span><select id="b-${k.country}" data-budget="${k.country}">${[...new Set([0, 0.1, 0.25, 0.5, 1, 2, 4, 8].map(x => round(k.suggest * x)).concat(k.budget))].sort((a, b) => a - b).map(x => html`<option value="${x}" ${on(x === k.budget)}>${x ? cash(x) : 'Nothing'}</option>`)}</select></label>` : ''}<span class="s">${Math.abs(k.holds - k.share) < 0.015 ? 'Steady.' : `On the way to ${pct(k.holds)}.`}</span></li>`)}</ul>
      <h3>Campaigns</h3>${v.ads.length ? html`<ul class="notes">${v.ads.map(a => html`<li><b>${KIND[a.kind]}${a.leg ? `, ${named(a.leg)}` : a.country ? `, ${t.country.get(a.country)}` : ''}.</b> Until ${date(a.until)}.${a.cost ? ` ${cash(a.cost)} a month.` : ''}</li>`)}</ul>` : html`<p class="quiet">None running.</p>`}<div class="row"><button data-do="campaign" data-id="sale" data-key="cs">Hold a fare sale</button><button data-do="campaign" data-id="sponsor" data-key="cp">Sponsor something</button><button data-do="campaign" data-id="launch" data-key="cl">Launch a route</button></div>`;
  }
  const round = (x: number) => { const p = 10 ** Math.max(2, Math.floor(Math.log10(Math.max(1, x))) - 1); return Math.round(x / p) * p; };
  const cabin = (d: number, x: number) => `${INCHES[[1, 0.935, 0.87, 0.806].reduce((b, y, i, a) => Math.abs(y - d) < Math.abs(a[b] - d) ? i : b, 0)]} inches${x ? `, ${Math.round(x * 100)}% extra-legroom rows` : ''}`;
  function cabins(): Raw {
    const v = t.me().service; if (!v.opens.cabins) return html`<p class="quiet">All your aircraft have ${cabin(v.house, 0)}.${v.cabins.some(c => c.density !== v.house) ? ' Some still have their old seats.' : ''}</p>${v.cabins.some(c => c.density !== v.house || c.rows) ? cabinList(v) : ''}${lock('Giving aircraft different cabins', 20)}`;
    return html`<h3 class="top">Cabins in your fleet</h3><p class="quiet">A route gets the aircraft whose legroom is closest to what it asks for. New aircraft come with ${cabin(v.house, 0)}.</p>${cabinList(v)}${v.layouts.length ? html`<h3>Your layouts</h3><ul class="mini">${v.layouts.map(l => html`<li>${l.name}<span>${INCHES[l.legroom]} inches${l.rows ? `, ${Math.round(l.rows * 100)}% extra-legroom rows` : ''}</span></li>`)}</ul>` : ''}`;
  }
  const cabinList = (v: Me['service']) => html`<ul class="list">${v.cabins.map((c, i) => html`<li><b>${c.ids.length} × ${t.world.aircraft[c.type].name}</b><span class="s">${cabin(c.density, c.rows)}, ${Math.round(t.world.aircraft[c.type].seats * c.density * (1 - c.rows * 0.13))} seats${c.busy ? '. In the workshop until next month' : ''}</span>${c.busy ? '' : html`<button class="link" data-do="refit" data-id="${i}" data-key="rf${i}">Change the cabin</button>`}</li>`)}</ul>`;

  /** Shows what a change should do, and makes it only if the player agrees. */
  async function offer(p: Patch, title: string) {
    const w = where; let e: Effect; try { e = await t.ask<Effect>('effect', w, p); } catch (x) { t.toast((x as Error).message, true); t.draw(); return; }
    const cabinToo = p.legroom !== undefined, v = t.me().service, off = v.cabins.reduce((n, c) => n + c.ids.length, 0);
    t.dialog(html`<h2>${title}</h2><p class="quiet">${named(w)}${typeof w === 'number' ? '' : `, ${plural(e.routes, 'route')}`}. This is what should happen once passengers are used to it, which takes some months.</p><table class="eff"><tbody><tr><td>Service score</td><td>${Math.round(e.was)}</td><td>${Math.round(e.exp)}</td></tr><tr><td>Passengers a month</td><td></td><td>${Math.abs(e.pax) < 1 ? 'no change' : (e.pax > 0 ? '+' : '−') + count(Math.abs(e.pax))}</td></tr><tr><td>Sales a month</td><td></td><td>${signed(e.sales)}</td></tr><tr><td>Costs a month</td><td></td><td>${signed(e.cost)}</td></tr><tr class="sum"><td>Profit a month</td><td></td><td class="${word(e.profit)}">${signed(e.profit)}</td></tr></tbody></table>${p.fare === undefined && Math.abs(e.lift) > 0.004 ? html`<p>${e.lift > 0 ? `People would pay about ${pct(e.lift)} more for this. If your flights are full, raise the fare to earn from it.` : `People would pay about ${pct(-e.lift)} less, so some routes may need a lower fare.`}</p>` : ''}
      ${cabinToo && w === 'all' ? html`<label class="tick"><input type="checkbox" id="x-refit" ${e.once <= t.me().cash ? new Raw('checked') : ''}> Refit all ${off} aircraft now for ${cash(e.once)}. Without this, only new aircraft get the new seats.</label>` : cabinToo ? html`<p class="note">This asks for aircraft with that legroom. ${v.opens.cabins ? 'If you have none, change some cabins first.' : 'It works once some of your aircraft have that cabin, which opens with 20 aircraft.'}</p>` : ''}
      <div class="row"><button class="main" id="x-go">Make the change</button><button id="x-no">Leave it</button></div>`);
    t.dlg.oninput = null; const q = (id: string) => t.dlg.querySelector<HTMLInputElement>('#' + id); t.draw(); q('x-no')!.onclick = () => t.dlg.close();
    q('x-go')!.onclick = async () => { const fit = q('x-refit')?.checked, ids = v.cabins.flatMap(c => c.ids); if (!await t.act('setChoice', w, p)) return; if (fit && ids.length) await t.act('refit', ids, p.legroom, 0); t.dlg.close(); t.draw(); };
  }
  async function campaign(kind: 'launch' | 'sale' | 'sponsor', leg = 0) {
    const m = t.me(), lands = m.service.known, pick = kind === 'launch' ? m.routes.slice().sort((a, b) => Number(b.starting) - Number(a.starting) || a.load - b.load) : [];
    const about = { launch: 'Three months of advertising for one route. Almost everyone in both cities hears about it, and more of them try it.', sale: 'A month of fares 20% lower, with advertising. It fills empty seats, and costs you money on flights that were already full.', sponsor: 'Your name on a team or an event for a year. People get to know you, and like you a little more.' }[kind]; if (kind === 'launch' && !pick.length) return t.toast('Open a route first.', true);
    t.dialog(html`<h2>${KIND[kind]}</h2><p>${about}</p>${kind === 'launch' ? html`<label for="k-l">Route<select id="k-l">${pick.map(r => html`<option value="${r.id}" ${on(r.id === leg)}>${t.place(r.a)} – ${t.place(r.b)}, ${r.starting ? 'new' : pct(r.load) + ' full'}</option>`)}</select></label>` : html`<label for="k-c">Where<select id="k-c">${kind === 'sale' ? html`<option value="">Everywhere you fly</option>` : ''}${lands.map(c => html`<option value="${c.country}">${t.country.get(c.country)}</option>`)}</select></label>`}<p id="k-out" class="note"></p><div class="row"><button class="main" id="k-go">Start it</button></div>`);
    const q = (id: string) => t.dlg.querySelector<HTMLInputElement>('#' + id)!, args = () => kind === 'launch' ? [kind, Number(q('k-l').value)] : [kind, undefined, q('k-c').value || undefined];
    const look = async () => { const p = await t.ask<{ once: number; monthly: number; months: number }>('adPrice', ...args()), out = t.dlg.querySelector('#k-out'); if (out) put(out, html`It costs <b>${p.once ? cash(p.once) + ' now' : cash(p.monthly) + ' a month'}</b> and runs for ${plural(p.months, 'month')}. The news tells you how it went.`); };
    t.dlg.oninput = () => void look(); await look(); q('k-go').onclick = async () => { if (await t.act('advertise', ...args())) { t.dlg.close(); t.toast('The campaign has started.'); t.draw(); } };
  }
  async function refit(i: number) {
    const v = t.me().service, c = v.cabins[i]; if (!c) return; const [lo, hi] = v.range.legroom, seats = t.world.aircraft[c.type].seats;
    t.dialog(html`<h2>Change cabins</h2><p class="quiet">${c.ids.length} × ${t.world.aircraft[c.type].name}, now with ${cabin(c.density, c.rows)}.</p>${v.layouts.length ? html`<label for="h-p">Layout<select id="h-p"><option value="-1">Choose below</option>${v.layouts.map((l, n) => html`<option value="${n}" ${off(l.legroom < lo || l.legroom > hi)}>${l.name}</option>`)}</select></label>` : ''}
      <div class="two"><label for="h-l">Legroom<select id="h-l">${INCHES.map((x, n) => html`<option value="${n}" ${on(x === parseInt(cabin(c.density, 0)))} ${off(n < lo || n > hi)}>${x} inches</option>`)}</select></label><label for="h-x">Extra-legroom rows<select id="h-x">${[0, 0.1, 0.2, 0.3].map(x => html`<option value="${x}" ${on(x === c.rows)}>${x ? Math.round(x * 100) + '% of the cabin' : 'None'}</option>`)}</select></label></div>
      <label for="h-n">How many: <output id="h-no"></output><input type="range" id="h-n" min="1" max="${c.ids.length}" value="${c.ids.length}"></label><p id="h-out" class="note"></p><label for="h-s">Save this layout as<input id="h-s" maxlength="24" placeholder="Leave empty to skip"></label><div class="row"><button class="main" id="h-go">Send to the workshop</button></div>`);
    const q = (id: string) => t.dlg.querySelector<HTMLInputElement>('#' + id)!, ids = () => c.ids.slice(0, Number(q('h-n').value));
    const look = async () => { const n = ids().length, p = await t.ask<{ cost: number; weeks: number }>('refitPrice', ids()), x = Number(q('h-x').value), d = [1, 0.935, 0.87, 0.806][Number(q('h-l').value)], out = t.dlg.querySelector('#h-out'); if (!out) return; q('h-no').textContent = String(n); put(out, html`Each will have <b>${Math.round(seats * d * (1 - x * 0.13))} seats</b>. It costs <b>${cash(p.cost)}</b>, and each aircraft is away for ${plural(p.weeks, 'week')}, so some flights will not run.${x ? ' Extra-legroom rows are sold at a higher price, mostly to people who travel for work.' : ''}`); };
    t.dlg.oninput = e => { if ((e.target as HTMLElement).id === 'h-p') { const l = v.layouts[Number(q('h-p').value)]; if (l) { q('h-l').value = String(l.legroom); q('h-x').value = String(l.rows); } } void look(); }; await look();
    q('h-go').onclick = async () => { const l = Number(q('h-l').value), x = Number(q('h-x').value), n = q('h-s').value.trim(); if (n) await t.act('saveLayout', n, l, x); if (await t.act('refit', ids(), l, x)) { t.dlg.close(); t.toast('They will be back at the start of next month.'); } t.draw(); };
  }
  async function why(r: RouteRow) {
    const x = await t.ask<Leaving | null>('leaving', r.id); if (!x) return; const most = Math.max(1, ...x.reasons.map(q => q.pax)), told = (s: string) => s.replace(/\{(-?\d+)\}/g, (_, n) => cash(Number(n)));
    t.dialog(html`<h2>Why did passengers leave?</h2><p class="quiet">${t.place(r.a)} – ${t.place(r.b)}, as it is today.</p><p>About ${Math.round(x.want).toLocaleString('en-US')} people a day want to make this trip. <b>${Math.round(x.mine).toLocaleString('en-US')} fly with you</b>${x.home >= 1 ? `, and ${Math.round(x.home).toLocaleString('en-US')} stay at home or go another way because flying costs too much` : ''}. Some of yours may be changing planes.</p>
      ${x.reasons.length ? html`<h3>What would have won more of them</h3><ul class="list why">${x.reasons.map(q => html`<li><span class="t"><b>${q.why}</b><span>about ${Math.max(1, Math.round(q.pax)).toLocaleString('en-US')} a day</span></span>${bar(q.pax / most)}<span class="s">${told(q.note)}</span></li>`)}</ul><p class="quiet">Each line changes one thing alone, so they do not add up.</p>` : html`<p>${x.to.length ? 'On fare, times, service and name you match the others here.' : 'Nobody else flies this route, so nobody took them from you.'}</p>`}
      ${x.to.length ? html`<h3>Who they flew with</h3><ul class="mini">${x.to.map(o => html`<li>${o.name}<span>${Math.round(o.pax).toLocaleString('en-US')} a day</span></li>`)}</ul>` : ''}<div class="row"><button id="y-back">Back to the route</button>${t.me().service.opens.marketing ? html`<button id="y-ad">Launch campaign</button>` : ''}</div>`);
    t.dlg.oninput = null; t.dlg.querySelector<HTMLElement>('#y-back')!.onclick = () => back(r.id); const ad = t.dlg.querySelector<HTMLElement>('#y-ad'); if (ad) ad.onclick = () => void campaign('launch', r.id);
  }
  let back: (id: number) => void = () => {};
  function newGroup() {
    const m = t.me(); t.dialog(html`<h2>Make a group of routes</h2><label for="g-n">Name<input id="g-n" maxlength="24" placeholder="Beach routes"></label><fieldset><legend>Routes in it</legend><ul class="pickl">${m.routes.map(r => html`<li><label class="tick"><input type="checkbox" value="${r.id}"> ${t.place(r.a)} – ${t.place(r.b)}</label></li>`)}</ul></fieldset><div class="row"><button class="main" id="g-go">Make it</button></div>`); t.dlg.oninput = null;
    t.dlg.querySelector<HTMLElement>('#g-go')!.onclick = async () => { const n = t.dlg.querySelector<HTMLInputElement>('#g-n')!.value.trim(), ids = [...t.dlg.querySelectorAll<HTMLInputElement>('.pickl input:checked')].map(x => Number(x.value)); if (!n) return t.toast('Give the group a name.', true); if (!ids.length) return t.toast('Choose at least one route.', true); for (const i of ids) await t.act('setGroup', i, n); where = n; t.dlg.close(); t.draw(); };
  }
  return {
    view: () => html`<div class="chips views" role="group" aria-label="What to show">${([['set', 'Service'], ['ads', 'Marketing'], ['cabins', 'Cabins'], ['partners', 'Partners'], ['club', 'Loyalty']] as const).map(([k, n]) => html`<button data-do="serviceView" data-id="${k}" data-key="sv${k}" aria-pressed="${String(view === k)}">${n}</button>`)}</div>${view === 'partners' ? more.partners() : view === 'club' ? more.club() : view === 'ads' ? ads() : view === 'cabins' ? cabins() : settings()}`,
    why, campaign, groupName: (g: string) => GROUP[g] ?? g, set back(f: (id: number) => void) { back = f; }, GROUP,
    open(w: string | number) { where = w; view = 'set'; t.show(); },
    doing: {
      serviceView: (d: DOMStringMap) => { view = d.id as typeof view; t.draw(); }, where: (d: DOMStringMap) => { where = /^\d+$/.test(d.id!) ? Number(d.id) : d.id!; t.draw(); }, openAll: async () => { await t.act('openAll'); t.draw(); },
      resetWhere: () => { const p: Record<string, undefined> = {}; for (const k of Object.keys(patch())) if (k !== 'name') p[k] = undefined; void t.act('setChoice', where, p).then(() => t.draw()); },
      newGroup, dropGroup: async () => { await t.act('dropGroup', where); where = 'all'; t.draw(); }, campaign: (d: DOMStringMap) => campaign(d.id as 'sale'), refit: (d: DOMStringMap) => refit(Number(d.id)),
    } as Record<string, (d: DOMStringMap) => unknown>,
    changed(el: HTMLInputElement): boolean {
      const k = el.dataset.opt; if (el.dataset.budget) { void t.act('spend', el.dataset.budget, Number(el.value)).then(() => { el.blur(); t.draw(); }); return true; } if (el.dataset.ads) { void t.act('autoAds', el.checked).then(() => t.draw()); return true; } if (!k) return false;
      if (k === 'auto') { void t.act('setChoice', where, { auto: el.checked ? false : undefined }).then(() => t.draw()); return true; } const v = Number(el.value); el.blur();
      if (k === 'fare') void offer({ fare: where !== 'all' && v === 1 ? undefined : v }, `Fares at ${Math.round(v * 100)}%`); else { const s = SET.find(x => x[0] === k)!; void offer({ [k]: v < 0 ? undefined : v } as Patch, v < 0 ? `${s[1]}: same as the level above` : `${s[1]}: ${s[2][v].split(',')[0].toLowerCase()}`); } return true;
    },
  };
}
