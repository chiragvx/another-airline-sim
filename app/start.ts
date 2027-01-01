/** Before the flying starts: the title screen, opening a world, and founding an airline in it. */
import { STYLES, STYLE_IDS, type StyleId } from '../src/sim/config.ts';
import { Raw, cash, count, date, forget, html, put, saves } from './ui.ts';
import { sketch } from './drawing.ts';
import { ABOUT } from './pages.ts';
import { $, S, act, box, city, country, find, label, nav, on, place, toast, whole, world, byIata } from './ctx.ts';

const MONEY = [2e6, 3e6, 5e6, 10e6, 20e6, 40e6, 60e6, 100e6, 200e6, 500e6], MOOD = ['Hanging by a thread. One small aircraft, and no room for a mistake.', 'Hanging by a thread. One small aircraft, and no room for a mistake.', 'Tight. A few small aircraft if you choose well.', 'A fair start. Enough to learn from a mistake or two.', 'Comfortable. You can try several routes at once.', 'Comfortable. You can try several routes at once.', 'Rich. Jets from day one, once they exist.', 'Rich. Jets from day one, once they exist.', 'Money is no object, for a while.', 'Money is no object, for a while.'];
const TOUGH: [number, string, string][] = [[0.6, 'Easy', 'Your small airline runs cheaply and people like it.'], [0.3, 'Normal', 'A little head start while you are small.'], [0, 'Hard', 'No favours. You fly by the same rules as everyone else.']];
const ERAS: [number, string][] = [[1960, 'Propellers, and the first jets'], [1970, 'Jumbo jets arrive'], [1980, 'Two-engine wide bodies'], [1990, 'Markets open up'], [2000, 'Cheap fares, and shocks'], [2010, 'Giants, and cheap fares everywhere'], [2020, 'The world stops, then restarts']];
/** The airline being planned. */
export const draft = { at: byIata.get('DEL')!, style: 'regional' as StyleId, money: 3, edge: 0.3, name: '', all: false };
const fresh = { year: 1960, rivals: true };
export interface Doors { open(key: string): Promise<void>; file(): void; world(o: { year: number; rivals: boolean }): Promise<void>; founded(): void; pickOnMap(): void; invert(): void }

/** The first thing on the screen. */
export async function title(d: Doors) {
  const el = $('#title'), old = (await saves().catch(() => [])).slice(0, 12); el.hidden = false; document.body.classList.add('titled');
  put(el, html`<div class="menu"><p class="kick">A world of real cities. An airline you build from nothing.</p><h1>Airline<br>game</h1>${sketch(world.aircraft.find(t => t.id === 'B744')!)}
    <div class="stackb">${old.length ? html`<button class="main big-b" data-load="${old[0].key}"><b>Continue</b><span>${old[0].name}, ${date(old[0].day, true)}</span></button>` : ''}<button class="${old.length ? '' : 'main'} big-b" id="t-new"><b>New world</b><span>It opens empty. Nobody flies yet.</span></button>${old.length > 1 ? html`<details><summary>Saved worlds (${old.length})</summary><ul class="mini">${old.map(o => html`<li><button class="link" data-load="${o.key}">${o.name}, ${date(o.day, true)}</button><button class="link danger" data-forget="${o.key}" aria-label="Delete ${o.name}">Delete</button></li>`)}</ul></details>` : ''}<div class="two"><button id="t-file">Open a game file</button><button id="t-inv">Swap black and white</button></div></div></div>`);
  el.querySelectorAll<HTMLElement>('[data-load]').forEach(b => b.onclick = () => void d.open(b.dataset.load!));
  el.querySelectorAll<HTMLElement>('[data-forget]').forEach(b => b.onclick = async () => { if (b.textContent === 'Delete') { b.textContent = 'Really delete?'; return; } await forget(b.dataset.forget!).catch(() => null); b.closest('li')!.remove(); });
  $('#t-file').onclick = d.file; $('#t-inv').onclick = d.invert; $('#t-new').onclick = () => newWorld(d);
}
function newWorld(d: Doors) {
  const el = $('#title'); put(el, html`<div class="menu wide-m"><p class="kick">New world</p><h1>When does it start?</h1><div class="eras" role="radiogroup" aria-label="First year">${ERAS.map(([y, s]) => html`<button role="radio" data-year="${y}" aria-checked="${String(y === fresh.year)}"><b>${y}</b><span>${s}</span></button>`)}</div>
    <h2>Who else can start an airline?</h2><div class="two">${([[true, 'Anyone', 'The world starts with none. Others are founded from the second month on, a few at a time.'], [false, 'Only you', 'No other airline ever appears. The whole world is yours to connect.']] as const).map(([v, n, s]) => html`<button class="opt-b" role="radio" data-rivals="${String(v)}" aria-checked="${String(v === fresh.rivals)}"><b>${n}</b><span class="s">${s}</span></button>`)}</div>
    <div class="row end"><button id="w-back">Back</button><button class="main big-b" id="w-go"><b>Open the world</b></button></div></div>`);
  const mark = (k: 'year' | 'rivals', v: string) => el.querySelectorAll<HTMLElement>(`[data-${k}]`).forEach(b => b.setAttribute('aria-checked', String(b.dataset[k] === v)));
  el.querySelectorAll<HTMLElement>('[data-year]').forEach(b => b.onclick = () => { fresh.year = Number(b.dataset.year); mark('year', String(fresh.year)); }); el.querySelectorAll<HTMLElement>('[data-rivals]').forEach(b => b.onclick = () => { fresh.rivals = b.dataset.rivals === 'true'; mark('rivals', String(fresh.rivals)); });
  $('#w-back').onclick = () => void title(d); $('#w-go').onclick = () => void d.world({ ...fresh });
}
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
