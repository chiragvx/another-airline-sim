/** Before the flying starts: the title screen, opening a world, and founding an airline in it. */
import { STYLES, STYLE_IDS, type StyleId } from '../src/sim/config.ts';
import type { Oil, Shocks } from '../src/sim/rules.ts';
import type { Strategy } from '../src/sim/state.ts';
import type { Setup } from './protocol.ts';
import { Raw, cash, count, date, forget, html, put, saves } from './ui.ts';
import { sketch } from './drawing.ts';
import { ABOUT } from './pages.ts';
import { $, S, act, box, city, country, find, label, nav, on, place, sel, toast, whole, world, byIata } from './ctx.ts';

const MONEY = [2e6, 3e6, 5e6, 10e6, 20e6, 40e6, 60e6, 100e6, 200e6, 500e6], MOOD = ['Hanging by a thread. One small aircraft, and no room for a mistake.', 'Hanging by a thread. One small aircraft, and no room for a mistake.', 'Tight. A few small aircraft if you choose well.', 'A fair start. Enough to learn from a mistake or two.', 'Comfortable. You can try several routes at once.', 'Comfortable. You can try several routes at once.', 'Rich. Jets from day one, once they exist.', 'Rich. Jets from day one, once they exist.', 'Money is no object, for a while.', 'Money is no object, for a while.'];
const TOUGH: [number, string, string][] = [[0.6, 'Easy', 'Your small airline runs cheaply and people like it.'], [0.3, 'Normal', 'A little head start while you are small.'], [0, 'Hard', 'No favours. You fly by the same rules as everyone else.']];
const ERAS: [number, string][] = [[1960, 'Propellers, and the first jets'], [1970, 'Jumbo jets arrive'], [1980, 'Two-engine wide bodies'], [1990, 'Markets open up'], [2000, 'Cheap fares, and shocks'], [2010, 'Giants, and cheap fares everywhere'], [2020, 'The world stops, then restarts']];
/** The airline being planned. */
export const draft = { at: byIata.get('DEL')!, style: 'regional' as StyleId, money: 3, edge: 0.3, name: '', all: false };
export interface Doors { open(key: string): Promise<void>; file(): void; world(o: Setup): Promise<void>; founded(): void; pickOnMap(): void; invert(): void }

/** The first thing on the screen. */
export async function title(d: Doors) {
  const el = $('#title'), old = (await saves().catch(() => [])).slice(0, 12); el.hidden = false; document.body.classList.add('titled');
  put(el, html`<div class="menu"><p class="kick">Real cities, real aircraft, and as many years as you like.</p><h1>Airline<br>game</h1>${sketch(world.aircraft.find(t => t.id === 'B744')!)}
    <div class="stackb">${old.length ? html`<button class="main big-b" data-load="${old[0].key}"><b>Continue</b><span>${old[0].name}, ${date(old[0].day, true)}</span></button>` : ''}<button class="${old.length ? '' : 'main'} big-b" id="t-new"><b>New run</b><span>Set up a world and an airline, and see how they turn out.</span></button>${old.length > 1 ? html`<details><summary>Saved worlds (${old.length})</summary><ul class="mini">${old.map(o => html`<li><button class="link" data-load="${o.key}">${o.name}, ${date(o.day, true)}</button><button class="link danger" data-forget="${o.key}" aria-label="Delete ${o.name}">Delete</button></li>`)}</ul></details>` : ''}<div class="two"><button id="t-file">Open a game file</button><button id="t-inv">Swap black and white</button></div></div></div>`);
  el.querySelectorAll<HTMLElement>('[data-load]').forEach(b => b.onclick = () => void d.open(b.dataset.load!));
  el.querySelectorAll<HTMLElement>('[data-forget]').forEach(b => b.onclick = async () => { if (b.textContent === 'Delete') { b.textContent = 'Really delete?'; return; } await forget(b.dataset.forget!).catch(() => null); b.closest('li')!.remove(); });
  $('#t-file').onclick = d.file; $('#t-inv').onclick = d.invert; $('#t-new').onclick = () => newWorld(d);
}
const OTHERS: [number, string, string][] = [[1, 'Full', 'As many as the world has room for'], [0.5, 'Half', 'Runs faster'], [0.2, 'A few', 'Runs much faster'], [0, 'None', 'A world to yourself']];
const PACES: [number, string, string][] = [[0.5, 'Slow', 'Half the real growth'], [1, 'As expected', 'What happened, then forecasts'], [1.4, 'Fast', 'Flying takes over the world']];
const OILS: [Oil, string, string][] = [['real', 'Real prices', 'What happened, then guesses'], ['cheap', 'Cheap', '40% below the real price'], ['dear', 'Expensive', '70% above the real price'], ['steady', 'Steady', '$60 for ever'], ['wild', 'Wild', 'Made up, with big jumps']];
const SHOCKS: [Shocks, string, string][] = [['real', 'Real history', 'Made up after today'], ['made', 'Made up', 'You cannot know what comes'], ['none', 'None', 'Quiet years only']];
const WAYS: [string, string, string, Partial<Strategy>][] = [['safe', 'Careful', 'Grows slowly and keeps a lot of cash', { growth: 0.2, risk: 0.15 }], ['even', 'Steady', 'Grows when it pays', { growth: 0.5, risk: 0.5 }], ['bold', 'Bold', 'Grows fast and borrows a lot', { growth: 0.95, risk: 0.9 }]];
const REACH: [number, string][] = [[0, 'As far as it pays'], [1500, 'Short, up to 1,500 km'], [4000, 'Medium, up to 4,000 km'], [20000, 'No limit, long ones too']];
const LENGTH = [10, 25, 50, 100, 0], KEEP = [0, 10e6, 50e6, 200e6, 1e9];
/** What the setup page is filled in with. Kept while the page is open, so a run can be changed and repeated. */
const plan = { year: 1960, airlines: 1, growth: 1, oil: 'real' as Oil, shocks: 'real' as Shocks, deals: true, who: 'auto' as 'auto' | 'hand' | 'none', way: 'even', reach: 0, lease: 0.6, fare: 1, keep: 0, buys: true, years: 50, luck: '' };
/** Fills the setup page with the settings of an earlier run. */
export function recall(o: Setup) {
  const a = o.air, s = a?.strategy ?? {}; Object.assign(plan, { year: o.year, ...o.rules, years: o.years, luck: String(o.luck), who: !a ? 'none' : a.auto ? 'auto' : 'hand' }); if (!a) return;
  Object.assign(draft, { at: byIata.get(a.airport) ?? draft.at, style: a.style, name: a.name, money: Math.max(0, MONEY.indexOf(a.capital)), edge: a.edge }); if (a.auto) Object.assign(plan, { way: WAYS.find(w => w[3].growth === s.growth)?.[0] ?? 'even', reach: REACH.find(r => r[0] && r[0] === s.maxKm)?.[0] ?? 0, lease: s.lease ?? 0.6, fare: s.fare ?? 1, keep: s.minCash ?? 0, buys: !!s.buys });
}
const wish = (): Setup => ({ year: plan.year, luck: Number(plan.luck) || Math.floor(Math.random() * 1e6) + 1, years: plan.years, rules: { airlines: plan.airlines, growth: plan.growth, oil: plan.oil, shocks: plan.shocks, deals: plan.deals },
  air: plan.who === 'none' ? null : { airport: world.airports[draft.at].iata, style: draft.style, name: draft.name.trim(), capital: MONEY[draft.money], edge: draft.edge, auto: plan.who === 'auto', strategy: plan.who === 'auto' ? { ...WAYS.find(w => w[0] === plan.way)![3], lease: plan.lease, fare: plan.fare, minCash: plan.keep, buys: plan.buys && plan.deals, ...(plan.reach ? { maxKm: plan.reach } : {}) } : {} } });
/** The one page a run is set up on: the world, the airline, and how long to watch. */
export function newWorld(d: Doors) {
  const el = $('#title'); el.hidden = false; document.body.classList.add('titled');
  const pick = <T extends string | number>(k: string, list: readonly (readonly [T, string, string?, ...unknown[]])[], now: T, cls = '') => html`<div class="picks ${cls}" role="radiogroup" aria-label="${k}">${list.map(([v, n, s]) => html`<button class="opt-b" role="radio" data-k="${k}" data-v="${v}" aria-checked="${String(v === now)}"><b>${n}</b>${s ? html`<span class="s">${s}</span>` : ''}</button>`)}</div>`, tick = (k: 'deals' | 'buys', text: string) => html`<label class="tick"><input type="checkbox" data-t="${k}" ${on(plan[k])}> ${text}</label>`;
  const draw = () => {
    const menu = el.querySelector('.menu'), top = menu?.scrollTop ?? 0, held = (document.activeElement as HTMLElement | null)?.dataset, auto = plan.who === 'auto', any = plan.who !== 'none', shut = world.airports[draft.at].open > plan.year;
    put(el, html`<div class="menu wide-m setup"><p class="kick">New run</p><h1>Set it up, then watch</h1>
      <section><h2>The world</h2>
        <h3>First year</h3>${pick('year', ERAS.map(([y, s]) => [y, String(y), s] as const), plan.year, 'many')}
        <h3>Other airlines</h3>${pick('airlines', OTHERS, plan.airlines)}
        <h3>How fast travel grows</h3>${pick('growth', PACES, plan.growth)}
        <h3>Oil</h3>${pick('oil', OILS, plan.oil)}
        <h3>Wars, crises and pandemics</h3>${pick('shocks', SHOCKS, plan.shocks)}
        ${plan.airlines ? tick('deals', 'Airlines may buy each other') : ''}</section>
      <section><h2>Your airline</h2>
        ${pick('who', [['auto', 'Runs itself', 'You choose how it behaves, its managers do the rest'], ['hand', 'I run it', 'You open every route and get every aircraft'], ['none', 'No airline', 'Just watch the world']] as const, plan.who)}
        ${!any ? '' : html`<div class="two"><label for="n-ap">Home city<input id="n-ap" list="airports" autocomplete="off" value="${label(draft.at)}"></label><label for="n-name">Name<input id="n-name" maxlength="30" value="${draft.name}" placeholder="Leave empty for a surprise"></label></div>${shut ? html`<p class="bad-t">${world.airports[draft.at].name} opens in ${world.airports[draft.at].open}. Pick another city or a later year.</p>` : ''}
        <h3>Type</h3>${pick('style', STYLE_IDS.map(x => [x, STYLES[x].name, ABOUT[x]] as const), draft.style)}
        <label for="n-money"><span class="t"><b>Starting money</b><output id="n-mo">${cash(MONEY[draft.money])}</output></span><input type="range" id="n-money" min="0" max="${MONEY.length - 1}" value="${draft.money}"></label>`}
        ${!auto ? any ? html`<h3>How tough?</h3>${pick('edge', TOUGH, draft.edge)}` : '' : html`<h3>How it behaves</h3>${pick('way', WAYS, plan.way)}
        <div class="two">${drop('reach', 'Routes', REACH, plan.reach)}${drop('lease', 'New aircraft', [[1, 'Lease them all'], [0.6, 'Lease most'], [0.3, 'Buy most'], [0, 'Buy them all']], plan.lease)}${drop('fare', 'Fares', [[0.88, 'Cheap'], [0.94, 'A little below others'], [1, 'Usual for its type'], [1.08, 'A little above others'], [1.16, 'Expensive']], plan.fare)}${drop('keep', 'Cash it never spends', KEEP.map(x => [x, x ? cash(x) : 'Nothing set aside'] as [number, string]), plan.keep)}</div>${plan.deals && plan.airlines ? tick('buys', 'It may buy other airlines') : ''}`}</section>
      <section><h2>How long?</h2>${pick('years', LENGTH.map(x => [x, x ? `${x} years` : 'No end', x ? `Until ${plan.year + x}` : 'Until you stop it'] as const), plan.years, 'many')}
        <p class="quiet">You can pause, go on for longer or change your airline’s behaviour at any time. Nothing will stop to ask you anything.</p>
        <label for="n-luck">Luck number<input id="n-luck" inputmode="numeric" maxlength="9" value="${plan.luck}" placeholder="Random"></label><p class="quiet">The same settings with the same number always give the same run.</p></section>
      <div class="row end stick"><button id="w-back">Back</button><button class="main big-b" id="w-go" ${any && shut ? new Raw('disabled') : ''}><b>${plan.who === 'hand' ? 'Open the world' : 'Run it'}</b></button></div></div>`);
    const m2 = el.querySelector('.menu')!; m2.scrollTop = top; if (held?.k) el.querySelector<HTMLElement>(`[data-k="${held.k}"][data-v="${held.v}"]`)?.focus({ preventScroll: true });
    el.querySelectorAll<HTMLElement>('button[data-k]').forEach(b => b.onclick = () => { const k = b.dataset.k!, v = b.dataset.v!; keep(); if (k === 'style') draft.style = v as StyleId; else if (k === 'edge') draft.edge = Number(v); else (plan as Record<string, unknown>)[k] = ['year', 'airlines', 'growth', 'years'].includes(k) ? Number(v) : v; draw(); });
    el.querySelectorAll<HTMLSelectElement>('select[data-k]').forEach(b => b.onchange = () => { (plan as Record<string, unknown>)[b.dataset.k!] = Number(b.value); }); el.querySelectorAll<HTMLInputElement>('[data-t]').forEach(b => b.onchange = () => { plan[b.dataset.t as 'deals' | 'buys'] = b.checked; keep(); draw(); });
    const ap = el.querySelector<HTMLInputElement>('#n-ap'), coin = el.querySelector<HTMLInputElement>('#n-money'); if (ap) ap.onchange = () => { const i = find(ap.value); if (i >= 0) draft.at = i; else toast('Pick an airport from the list.', true); keep(); draw(); }; if (coin) coin.oninput = () => { draft.money = Number(coin.value); $('#n-mo').textContent = cash(MONEY[draft.money]); };
    $('#w-back').onclick = () => { keep(); void title(d); }; $('#w-go').onclick = () => { keep(); void d.world(wish()); };
  };
  const keep = () => { const n = el.querySelector<HTMLInputElement>('#n-name'), l = el.querySelector<HTMLInputElement>('#n-luck'); if (n) draft.name = n.value; if (l) plan.luck = l.value.replace(/\D/g, ''); };
  draw(); el.querySelector('.menu')!.scrollTop = 0;
}
const drop = (k: string, name: string, list: readonly (readonly [number, string])[], now: number) => html`<label for="n-${k}">${name}<select id="n-${k}" data-k="${k}">${list.map(([v, n]) => html`<option value="${v}" ${sel(v === now)}>${n}</option>`)}</select></label>`;
/** The setup of a run in words. */
export const inWords = (o: Setup): [string, string][] => { const r = o.rules, a = o.air, s = a?.strategy ?? {}, of = <T,>(l: readonly (readonly [T, string, ...unknown[]])[], v: T) => l.find(x => x[0] === v)?.[1] ?? String(v); return [['First year', String(o.year)], ['Other airlines', of(OTHERS, r.airlines)], ['Travel growth', of(PACES, r.growth)], ['Oil', of(OILS, r.oil)], ['Shocks', of(SHOCKS, r.shocks)], ['Takeovers', r.deals ? 'Allowed' : 'Not allowed'], ...(a ? [['Airline', `${STYLES[a.style].name} from ${a.airport}, ${cash(a.capital)}`], ['Run by', a.auto ? `Itself, ${(WAYS.find(w => w[3].growth === s.growth)?.[1] ?? 'its own way').toLowerCase()}` : 'You']] as [string, string][] : []), ['Luck number', String(o.luck)]]; };
export const closeTitle = () => { $('#title').hidden = true; document.body.classList.remove('titled'); };

/** The page that founds an airline in the open world. */
export function foundPage(): Raw {
  const F = S.F!, i = draft.at, near = ['DEL', 'BOM', 'BLR', 'MAA', 'CCU', 'LHR', 'JFK', 'DXB', 'SIN', 'NRT'].map(c => byIata.get(c)!).filter(x => world.airports[x].open <= F.year), closed = world.airports[i].open > F.year;
  return html`<div class="cols"><div>
    ${box('1. Home city', html`<label for="f-ap">Airport<input id="f-ap" list="airports" autocomplete="off" value="${label(i)}"></label><div class="chips">${near.map(x => html`<button data-ap="${x}" aria-pressed="${String(x === i)}">${city(x).name}</button>`)}</div><button id="f-map">Pick on the map</button>
      <table class="facts"><tbody><tr><td>Country</td><td>${country.get(city(i).country)}</td></tr><tr><td>People who would fly</td><td>${closed ? `Opens in ${world.airports[i].open}` : `${count(F.airportWant[i])} a year`}</td></tr><tr><td>Runway</td><td>${whole(world.airports[i].runway)} m</td></tr><tr><td>Airlines based in the country</td><td>${F.ranks.filter(r => r.country === city(i).country).length || 'None'}</td></tr></tbody></table>`)}
    ${box('2. Name', html`<label for="f-name">Airline name<input id="f-name" maxlength="30" value="${draft.name}" placeholder="Leave empty for a surprise"></label>`)}
    ${box('3. Starting money', html`<p class="result"><b id="f-mo"></b></p><input type="range" id="f-money" aria-label="Starting money" min="0" max="${MONEY.length - 1}" value="${draft.money}"><p class="quiet" id="f-mood"></p>`)}
  </div><div>
    ${box('4. What kind of airline?', html`<div class="stackb">${STYLE_IDS.map(x => html`<button class="opt-b" role="radio" data-style="${x}" aria-checked="${String(x === draft.style)}"><b>${STYLES[x].name}</b><span class="s">${ABOUT[x]}</span></button>`)}</div>`)}
    ${box('5. How tough?', html`<div class="three">${TOUGH.map(([v, n, s]) => html`<button class="opt-b" role="radio" data-edge="${v}" aria-checked="${String(v === draft.edge)}"><b>${n}</b><span class="s">${s}</span></button>`)}</div><label class="tick"><input type="checkbox" id="f-all" ${on(draft.all)}> Open every option from the start, instead of as I grow</label>`)}
  </div></div><div class="row end stick"><span>You get the money and a desk at ${place(i)}. No planes, no routes.</span><button class="main big-b" id="f-go"><b>Found the airline</b></button></div>`;
}
export function mountFound(el: HTMLElement, d: Doors) {
  const q = (s: string) => el.querySelector<HTMLInputElement>(s)!, keep = () => { draft.name = q('#f-name').value; draft.all = q('#f-all').checked; }, coins = () => { draft.money = Number(q('#f-money').value); q('#f-mo').textContent = cash(MONEY[draft.money]); q('#f-mood').textContent = MOOD[draft.money]; }; coins(); q('#f-money').oninput = coins;
  const again = () => { keep(); nav.draw(); }; q('#f-ap').onchange = () => { const i = find(q('#f-ap').value); if (i >= 0) { draft.at = i; again(); } else toast('Pick an airport from the list.', true); };
  el.querySelectorAll<HTMLElement>('[data-ap]').forEach(b => b.onclick = () => { draft.at = Number(b.dataset.ap); again(); }); el.querySelectorAll<HTMLElement>('[data-style]').forEach(b => b.onclick = () => { draft.style = b.dataset.style as StyleId; again(); }); el.querySelectorAll<HTMLElement>('[data-edge]').forEach(b => b.onclick = () => { draft.edge = Number(b.dataset.edge); again(); });
  q('#f-map').onclick = () => { keep(); d.pickOnMap(); };
  q('#f-go').onclick = async () => { keep(); const a = world.airports[draft.at], y = S.F!.year; if (a.open > y || a.close && a.close <= y) return toast(a.open > y ? `${a.name} opens in ${a.open}. Pick another airport.` : `${a.name} has closed. Pick another airport.`, true); if (await act('found', { airport: a.iata, style: draft.style, name: draft.name.trim(), capital: MONEY[draft.money], edge: draft.edge, all: draft.all })) d.founded(); };
}
