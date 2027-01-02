/** The shell of the game: the top bar, the side list, the map with what floats over it, and the page that is open. */
import { type StyleId, STYLES } from '../src/sim/config.ts';
import type { Pref } from '../src/sim/state.ts';
import { WorldMap } from './map.ts';
import { dateOf } from '../src/sim/util.ts';
import { Raw, cash, chart, count, date, html, money, pct, plural, put, store } from './ui.ts';
import { listClick, listInput, reset } from './table.ts';
import { routeForm, type Ends } from './planner.ts';
import { MORE, setPrefs } from './office.ts';
import { ABOUT, alertList, fightBar, freshPage, alerts, cargo, fuel, kept, lets, pages, partners, service, type Page } from './pages.ts';
import { closeTitle, draft, foundPage, mountFound, newWorld, recall, title, type Doors } from './start.ts';
import { $, S, act, ask, box, fig, figs, sign, city, country, dialog, dlg, hold, label, nav, on, place, plane, bar, sel, shapes, share, toast, told, waiting, worker, world, type PageKey } from './ctx.ts';
import type { AirlineInfo, AirportInfo, Full, Speed, Tick } from './protocol.ts';

worker.onmessage = m => { const d = m.data; if (d.ev === 'full') return onFull(d.full); if (d.ev === 'tick') return onTick(d.tick); const w = waiting.get(d.id); waiting.delete(d.id); if (d.err) w?.[1](new Error(d.err)); else w?.[0](d.ok); };
worker.onerror = e => toast('Something went wrong: ' + e.message, true);
void ask('world', world);

// ---------- what the screen remembers ----------
const prefs = { inr: false, slow: true, others: true, ink: '' as '' | 'paper' | 'night', ...(() => { try { return JSON.parse(localStorage.getItem('airline-prefs') ?? '{}') as object; } catch { return {}; } })() };
money.inr = prefs.inr; const keepPrefs = () => { try { localStorage.setItem('airline-prefs', JSON.stringify(prefs)); } catch { /* private window */ } };
const map = new WorldMap($<HTMLCanvasElement>('#map'), world, shapes); map.showOthers = prefs.others;
const dark = () => prefs.ink ? prefs.ink === 'night' : document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
function ink() { document.body.classList.toggle('night', dark()); map.paint(); }
const invert = () => { prefs.ink = dark() ? 'paper' : 'night'; keepPrefs(); ink(); };
ink(); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', ink); new MutationObserver(ink).observe(document.documentElement, { attributeFilter: ['data-theme'] });
let savedAt = 0, running = false, savedYear = 0, seenNews = 0, endedShown = false, busy = false, gameKey = 'latest';

// ---------- pages ----------
interface Spot { k: PageKey; id: number; top: number }
let at: Spot = { k: 'map', id: -1, top: 0 }, trail: Spot[] = [], turn = 0, pressed = false, late = false, rolling = 0;
const body = $('#body');
const special: Record<'game' | 'found', Page> = {
  game: { title: () => 'Game', under: () => 'The game saves by itself every year and when you leave', calm: true, view: () => html`<div class="cols"><div>${box('This world', html`<div class="stackb"><button class="main" data-do="save">Save now</button><button data-do="download">Download the game as a file</button><button data-do="openFile">Open a game file</button><button data-do="quit">Save and go to the title screen</button></div><p class="quiet">Each world is kept separately in this browser. Download a file to keep a copy elsewhere.</p>`)}
    ${box('Display', html`<label class="tick"><input type="checkbox" data-pref="night" ${on(dark())}> White on black</label><label class="tick"><input type="checkbox" data-pref="inr" ${on(prefs.inr)}> Show money in rupees</label><label class="tick"><input type="checkbox" data-pref="others" ${on(prefs.others)}> Show other airlines on the map</label><label class="tick"><input type="checkbox" data-pref="slow" ${on(prefs.slow)}> Slow down for world events and cash trouble</label>`)}</div>
    <div>${box('Keys', html`<table class="facts"><tbody>${[['Space', 'Pause or go on'], ['1 2 3 4', 'Watch, cruise, fast, full speed'], ['/', 'Search everything'], ['Esc', 'Back'], ['Arrows + −', 'Move and zoom the map'], ...RAIL.flatMap(g => g.items).map(x => [x.key.toUpperCase(), x.name])].map(([k, n]) => html`<tr><td><kbd>${k}</kbd></td><td>${n}</td></tr>`)}</tbody></table>`)}</div></div>` },
  found: { title: () => 'Found an airline', under: () => S.F!.active ? `${plural(S.F!.active, 'airline')} in this world so far` : 'The first one in this world', calm: true, view: foundPage, mount: el => mountFound(el, doors) },
};
const RAIL: { name: string; items: { k: PageKey; name: string; key: string }[] }[] = [
  { name: 'World', items: [{ k: 'map', name: 'Map', key: 'm' }, { k: 'airports', name: 'Airports', key: 'a' }, { k: 'types', name: 'Aircraft market', key: 'p' }, { k: 'airlines', name: 'Airlines', key: 'l' }, { k: 'news', name: 'News', key: 'n' }, { k: 'history', name: 'The whole run', key: 'g' }] },
  { name: 'Your airline', items: [{ k: 'hq', name: 'Headquarters', key: 'h' }, { k: 'routes', name: 'Routes', key: 'r' }, { k: 'fleet', name: 'Fleet', key: 'f' }, { k: 'rival', name: 'Rival', key: 'v' }] },
  { name: 'Passengers', items: [{ k: 'service', name: 'Service', key: 's' }, { k: 'cabins', name: 'Cabins', key: 'b' }, { k: 'ads', name: 'Marketing', key: 'k' }, { k: 'partners', name: 'Partners', key: 't' }, { k: 'club', name: 'Loyalty', key: 'y' }] },
  { name: 'Business', items: [{ k: 'cargo', name: 'Cargo', key: 'c' }, { k: 'fuel', name: 'Fuel', key: 'u' }, { k: 'money', name: 'Money', key: 'o' }, { k: 'managers', name: 'Managers', key: 'j' }] },
];
const MINE = new Set<PageKey>(RAIL.slice(1).flatMap(g => g.items.map(x => x.k))), pageOf = (k: PageKey): Page | null => k === 'map' ? null : k === 'game' || k === 'found' ? special[k] : pages[k];
function drawRail() {
  const m = S.me, now = pageOf(at.k)?.rail ?? at.k, n: Partial<Record<PageKey, number>> = { routes: m?.routes.length, fleet: m?.planes.length, airlines: S.F?.active, hq: S.F?.run?.auto ? undefined : alerts().length }, goods = m?.style === 'cargo';
  put($('#rail'), html`${RAIL.map((g, i) => i && !m ? '' : html`<div class="grp"><h2>${g.name}</h2>${g.items.filter(x => !(goods && ['service', 'cabins', 'ads', 'club'].includes(x.k))).map(x => html`<button data-go="${x.k}" data-key="rl${x.k}" ${now === x.k ? new Raw('aria-current="page"') : ''}><span>${x.name}</span>${n[x.k] !== undefined ? html`<b>${n[x.k]}</b>` : ''}<kbd>${x.key}</kbd></button>`)}</div>`)}${m ? '' : html`<div class="grp"><h2>Your airline</h2><button class="main" data-go="found">Found an airline</button></div>`}<div class="grp last"><button data-go="game" ${now === 'game' ? new Raw('aria-current="page"') : ''}><span>Game and settings</span></button></div>`);
}
/** Opens a page. Every step can be taken back. */
function go(k: PageKey, id = -1, back = false) {
  if (!S.F) return; if (MINE.has(k) && !S.me) k = 'found'; if (k === 'found' && S.me) k = 'hq';
  if (!back && (k !== at.k || id !== at.id)) { trail.push({ ...at, top: body.scrollTop }); if (trail.length > 60) trail.shift(); try { history.pushState({ n: trail.length }, ''); } catch { /* not allowed here */ } }
  at = { k, id, top: back ? at.top : 0 }; if (k !== 'map') { closePlan(); closePick(); } document.body.classList.toggle('paged', k !== 'map'); map.off = k !== 'map'; map.redraw(); drawRail(); hud(); hold('page', k === 'found');
  if (k === 'map') { put(body, html``); return; } body.scrollTop = 0; void draw(true);
}
function back() { const p = trail.pop(); if (!p) return at.k === 'map' ? undefined : go('map', -1, true); at = { ...at, top: p.top }; go(p.k, p.id, true); }
addEventListener('popstate', () => { if (dlg.open) dlg.close(); if (S.F) back(); });
/** Shows the open page again with the latest numbers. */
async function draw(first = false) {
  const p = pageOf(at.k), mine = ++turn, spot = at; if (!p || !S.F) return; if (p.mine && !S.me) return go('found');
  // A click that has started must land on the button it started on.
  if (pressed && !first) { late = true; return; }
  let d: unknown = null; try { if (p.load) d = await p.load(spot.id); } catch (e) { toast((e as Error).message, true); return; } if (mine !== turn || spot !== at) return; if (pressed && !first) { late = true; return; }
  const a = document.activeElement as HTMLInputElement | null, held = a && body.contains(a) ? a.dataset.key || a.id : '', caret = a?.matches('input[type=search]') ? a.selectionStart : null, top = first ? spot.top : body.scrollTop, across = first ? [] : [...body.querySelectorAll('.wide')].map(x => x.scrollLeft);
  put(body, html`<header class="head"><button class="back" data-do="back" aria-label="Back">←</button><div><h1>${p.title(d, spot.id)}</h1><p>${p.under?.(d, spot.id) ?? ''}</p></div><button class="x" data-go="map" aria-label="Close and go to the map">×</button></header><div class="page ${p.flow ? 'flow' : ''}">${p.view(d, spot.id)}</div>`);
  const el = body.querySelector<HTMLElement>('.page')!; if (p.flow) flow(el); p.mount?.(el, d, spot.id); body.scrollTop = top; if (across.some(x => x)) body.querySelectorAll('.wide').forEach((x, i) => { x.scrollLeft = across[i] ?? 0; });
  if (held) { const x = body.querySelector<HTMLInputElement>(`[data-key="${CSS.escape(held)}"],[id="${CSS.escape(held)}"]`); x?.focus({ preventScroll: true }); if (caret !== null) x?.setSelectionRange?.(caret, caret); } else if (first) body.querySelector<HTMLElement>('h1')?.scrollIntoView({ block: 'nearest' });
}
/** Turns a run of headings and text into boxes, in as many columns as fit. */
function flow(el: HTMLElement) {
  const parts: HTMLElement[] = []; let now: HTMLElement | null = null; for (const x of [...el.childNodes]) { const el = x as HTMLElement; if (x.nodeType !== 1 && !x.textContent?.trim()) { x.remove(); continue; } if (!now || el.tagName === 'H3') { now = document.createElement('section'); now.className = 'box'; parts.push(now); } now.append(x); }
  const n = el.clientWidth > 1500 ? 3 : el.clientWidth > 860 ? 2 : 1, cols = Array.from({ length: n }, () => { const c = document.createElement('div'); el.append(c); return c; }); el.classList.add('n' + n); for (const p of parts) cols.reduce((a, b) => b.offsetHeight < a.offsetHeight - 40 ? b : a).append(p);
}
nav.go = go; nav.back = back; nav.draw = () => { void draw(); drawRail(); hud(); };
/** A new month: lists and figures follow it, but never under someone's hands. */
function refresh() { if (rolling) { late = true; return; } const p = pageOf(at.k), a = document.activeElement; if (!p || p.calm || a && body.contains(a) && a.matches('input:not([type=search]),select')) return; void draw(); }

// ---------- news from the simulation ----------
function onTick(t: Tick) {
  S.T = t; map.pace = { pause: 0, watch: 1 / 20000, cruise: 1 / 9000, fast: 1 / 5000, max: 1 / 5000 }[t.speed]; map.redraw(); $('#date').textContent = date(t.day); if (S.me) $('#cash b').textContent = cash(t.cash);
  const at2 = document.querySelector('#run-y'), line = document.querySelector<HTMLElement>('#run-bar i'), r = S.F?.run; if (at2) at2.textContent = String(dateOf(t.day).y); if (line && r?.until) line.style.width = `${Math.min(100, Math.round((t.day - r.from) / (r.until - r.from) * 100))}%`;
  document.querySelectorAll<HTMLElement>('[data-speed]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.speed === t.speed)));
}
function onFull(f: Full) {
  const first = !S.F; S.F = f; const m = S.me = f.me; if (first) showTint(); document.body.classList.add('playing'); document.body.classList.toggle('owner', !!m);
  const n = world.airports.length, mine = new Map<number, number>(); for (const r of m?.routes ?? []) { const k = Math.min(r.a, r.b) * n + Math.max(r.a, r.b); mine.set(k, (mine.get(k) ?? 0) + (r.pax ? r.profit : 0)); }
  map.country = m?.country ?? ''; map.base = m?.base ?? -1; map.foe = f.game?.feud?.id ?? -1; map.timetable(f.legs, m?.id ?? -1, mine, f.airportWant); light();
  const quick = S.T?.speed === 'max' && !!f.run, big = (x: Full['news'][0]) => quick ? x.al === null && !/ is bought by /.test(x.text) || x.al === m?.id && / buys |closes|rescued/.test(x.text) : x.al === null || x.al === m?.id || f.active <= 12 && /starts flying|is founded/.test(x.text); for (const x of f.news) if (x.day > seenNews && !first && big(x)) toast(told(x.text), /closes|rescued|You broke|breaks down/.test(x.text)); seenNews = f.news.reduce((d, x) => Math.max(d, x.day), seenNews);
  $('#name').textContent = m?.name ?? 'No airline yet'; $('#cash').classList.toggle('bad', !!m?.stage); $('#cash b').textContent = m ? cash(m.cash) : '–'; $('#value b').textContent = m ? cash(m.value) : '–'; $('#rank b').textContent = m ? `${m.rank} of ${f.active}` : '–'; $('#count b').textContent = String(f.active);
  const wire = f.news.slice(-40).reverse().filter(x => x.al === null || x.al === m?.id || /starts flying|closes|is founded/.test(x.text)).slice(0, 4); put($('#wire'), wire.length ? html`${wire.map(x => html`<span><time>${date(x.day, true)}</time> ${told(x.text)}</span>`)}` : html`<span>No news yet. Nobody flies.</span>`);
  drawRail(); hud(); refresh(); const y = f.year; if (y > savedYear && (S.T?.speed !== 'max' || Date.now() - savedAt > 45000)) { if (savedYear) void save(); savedYear = y; savedAt = Date.now(); } if (f.run?.auto && !f.run.until && running) { running = false; void save(); if (at.k === 'map') hud(); } else if (f.run?.until) running = true;
  if (f.ended && !endedShown) { endedShown = true; if (f.run?.auto) { if (MINE.has(pageOf(at.k)?.rail ?? at.k)) go('history'); toast(`${f.ended.name} has closed. The world carries on.`, true); return; } if (MINE.has(pageOf(at.k)?.rail ?? at.k)) go('map'); endGame(); }
}

// ---------- the map and what floats over it ----------
type Card = { kind: 'airport'; info: AirportInfo } | { kind: 'airline'; info: AirlineInfo };
let card: Card | null = null, plan: Awaited<ReturnType<typeof routeForm>> = undefined, picking = false, tint = '';
function light() { const al = card?.kind === 'airline' ? card.info.id : -9, i = card?.kind === 'airport' ? card.info.i : -9; map.highlight(card ? S.F?.legs ?? null : null, (x, a, b) => x === al || a === i || b === i); map.chosen = i >= 0 ? i : -1; map.redraw(); }
/** How far a run is that needs nobody. */
function runBox(): Raw {
  const f = S.F!, m = S.me, r = f.run!, to = r.until, going = S.T?.speed !== 'pause', gone = f.ended;
  return html`<h3>${m ? `${m.name} runs itself` : gone ? `${gone.name} closed in ${dateOf(gone.closed).y}` : 'Watching the world'}</h3>${to ? html`<div id="run-bar">${bar(share(f.day - r.from, to - r.from))}</div><p class="quiet"><span id="run-y">${dateOf(f.day).y}</span>, on the way to ${dateOf(to).y}.</p>` : html`<p class="quiet">It is <span id="run-y">${dateOf(f.day).y}</span>${going ? '. No end is set.' : '.'}</p>`}
    ${m ? figs(fig('Aircraft', m.fleet.reduce((n, x) => n + x.n, 0)), fig('Routes', m.routes.length), fig('Profit, 12 months', cash(m.op.slice(-12).reduce((a, b) => a + b, 0)), '', sign(m.op.slice(-12).reduce((a, b) => a + b, 0))), fig('Place', `${m.rank} of ${f.active}`)) : gone ? html`<p>It ${gone.reason}. The world carries on without it.</p>` : figs(fig('Airlines', f.active), fig('Closed so far', f.ever - f.active))}
    ${m ? html`${freshPage()}` : ''}
    <div class="row">${going ? html`<button class="main" data-speed="pause">Pause</button>` : to ? html`<button class="main" data-speed="max">${f.day > r.from + 31 ? 'Go on' : 'Run it'}</button>` : html`<button class="main" data-do="goOn" data-id="10">10 more years</button>`}<button data-go="history">See the whole run</button></div>${!going && !to ? html`<div class="row"><button data-do="goOn" data-id="50">50 more</button><button data-do="goOn" data-id="0">No end</button><button data-do="rerun">Run again</button></div>` : ''}`;
}
/** The box that says what to do next. */
function hud() {
  const el = $('#hud'), m = S.me, f = S.F; if (!f || at.k !== 'map') return; const a = alerts(), step = (n: number, done: boolean, t: string) => html`<li class="${done ? 'done' : ''}"><span class="tickbox">${done ? '×' : n}</span>${t}</li>`;
  put(el, f.run?.auto && !picking ? runBox() : picking ? html`<h3>Pick a home city</h3><p>Click any city on the map.</p><button data-do="stopPick">Back to the form</button>` : !m ? html`<h3>${f.active ? `${plural(f.active, 'airline')} in this world` : 'An empty world'}</h3><p>${f.active ? 'None of them is yours yet.' : `It is ${f.year}. ${plural(world.airports.filter(a => a.open <= f.year && !(a.close && a.close <= f.year)).length, 'airport')}, and no airline has ever flown.`} ${f.alone ? 'Nobody will start one but you.' : f.active ? '' : 'Be the first, or start the clock and watch who shows up.'}</p><button class="main wide-b" data-go="found">Found an airline</button><p class="quiet">Or click a city to look around.</p>`
    : !m.routes.length || !m.months && !m.pax && S.T?.speed === 'pause' ? html`<h3>First flight</h3><ol class="steps">${step(1, true, `${m.name} exists, with ${cash(m.cash)}`)}${step(2, !!m.routes.length, 'Open a route. The plane is leased with it')}${step(3, false, 'Start the clock and see who turns up')}</ol>${m.routes.length ? html`<button class="main wide-b" data-speed="cruise">Start the clock</button>` : html`<div class="row"><button class="main" data-go="finder">See what pays</button><button data-do="draw">Draw a route</button></div>`}`
    : html`${fightBar()}<h3 class="${f.game?.feud?.fight ? 'mid' : ''}">Needs you${a.length ? html` <b class="n">${a.length}</b>` : ''}</h3>${alertList(2)}${a.length > 2 ? html`<button class="link" data-go="hq">See all ${a.length}</button>` : ''}${freshPage()}<div class="row"><button class="main" data-do="draw">Draw a route</button><button data-go="finder">Find one</button></div>`);
}
function showCard() {
  const el = $('#card'); el.hidden = !card; light(); if (!card) return; const m = S.me;
  if (card.kind === 'airport') { const a = card.info, p = world.airports[a.i], c = city(a.i);
    put(el, html`<button class="x" data-do="closeCard" aria-label="Close">×</button><h2>${place(a.i)}</h2><p class="quiet">${p.name} (${p.iata}), ${country.get(c.country)}</p><dl class="figs"><div><dt>Would fly a year</dt><dd>${count(a.expected)}</dd></div><div><dt>Slots used</dt><dd>${pct(Math.min(1, a.slot))}</dd></div></dl>
      <h3>Where people want to go</h3><ul class="mini">${a.best.slice(0, 5).map(b => html`<li><button class="link" data-do="${m ? `plan:${a.i}:${b.to}` : 'airportCard'}" data-id="${b.to}">${place(b.to)}</button><span>${Math.round(b.people).toLocaleString('en-US')} a day, ${b.rivals ? plural(b.rivals, 'rival') : 'nobody flies it'}</span></li>`)}</ul>
      <div class="row">${m ? html`<button class="main" data-do="routeFrom" data-id="${a.i}">Route from here</button>` : a.mayBase ? html`<button class="main" data-do="foundAt" data-id="${a.i}">Found an airline here</button>` : ''}<button data-do="airport" data-id="${a.i}">Full page</button></div>`);
  } else { const a = card.info; put(el, html`<button class="x" data-do="closeCard" aria-label="Close">×</button><h2>${a.name}</h2><p class="quiet">${STYLES[a.style].name} from ${place(a.base)}</p><dl class="figs"><div><dt>Worth</dt><dd>${cash(a.value)}</dd></div><div><dt>Aircraft</dt><dd>${a.fleet}</dd></div></dl><p class="quiet">The thick lines on the map are its routes.</p><button data-do="airline" data-id="${a.id}">Full page</button>`); }
}
async function openCard(i: number) { card = { kind: 'airport', info: await ask<AirportInfo>('airport', i) }; showCard(); }
/** Opens the planner beside the map. Cities can then be clicked. */
async function startPlan(e: Ends) {
  if (!S.me) return go('found'); if (at.k !== 'map') go('map'); card = null; showCard(); const el = $('#plan'); el.hidden = false; document.body.classList.add('planning'); hold('plan', true);
  put(el, html`<button class="x" data-do="closePlan" aria-label="Close">×</button><h2>New route</h2><p class="quiet">Click two cities. The clock waits for you.</p><div id="plan-f"></div><div class="row"><button class="link" data-do="flip">Swap the ends</button><button class="link" data-go="finder">Look for others</button></div>`);
  plan = await routeForm($('#plan-f'), null, e, { ends: (a, b) => map.plan(a, b), done: () => { closePlan(); hud(); }, groupName: service.groupName, groups: service.GROUP }); if (e.a >= 0 || S.me) map.frame(e.a >= 0 ? e.a : S.me!.base, e.b);
}
function closePlan() { if ($('#plan').hidden) return; $('#plan').hidden = true; put($('#plan'), html``); plan = undefined; document.body.classList.remove('planning'); map.plan(-1, -1, false); hold('plan', false); }
function closePick() { picking = false; document.body.classList.remove('picking'); }
map.onAirport = i => { if (!S.F) return; if (picking) { draft.at = i; closePick(); return go('found'); } if (plan) return plan.pick(i); void openCard(i); };
map.onNothing = () => { if (card) { card = null; showCard(); } };
map.onPlane = async (leg, n) => { if (!S.me || plan || picking) return; const id = await ask<number>('planeOn', leg, n); if (id >= 0) go('plane', id); };
map.onRoute = k => { const n = world.airports.length, r = S.me?.routes.find(r => Math.min(r.a, r.b) * n + Math.max(r.a, r.b) === k); if (r && !plan && !picking) go('route', r.id); };
/** What the map's airport shades mean. */
const TINTS: Record<string, { name: string; low: string; high: string; of: (i: number) => number }> = {
  delay: { name: 'Queues', low: 'under 2 min', high: 'over 30 min', of: i => { const d = S.F!.delay[i]; return S.F!.slotUse[i] <= 0 ? 0 : d < 2 ? 1 : d < 5 ? 2 : d < 12 ? 3 : d < 30 ? 4 : 5; } }, slots: { name: 'Slots used', low: 'under 40%', high: 'over 95%', of: i => { const u = S.F!.slotUse[i]; return u <= 0 ? 0 : u < 0.4 ? 1 : u < 0.6 ? 2 : u < 0.8 ? 3 : u < 0.95 ? 4 : 5; } },
  growth: { name: 'Growth', low: 'under 1% a year', high: 'over 8%', of: i => { const g = S.F!.growth[i]; return S.F!.slotUse[i] <= 0 ? 0 : g < 0.01 ? 1 : g < 0.03 ? 2 : g < 0.05 ? 3 : g < 0.08 ? 4 : 5; } },
};
function showTint() { const t = TINTS[tint]; map.tint = t && S.F ? t.of : null; put($('#key'), html`<label for="tint">Cities show<select id="tint"><option value="">Who would fly</option>${Object.entries(TINTS).map(([v, x]) => html`<option value="${v}" ${sel(v === tint)}>${x.name}</option>`)}</select></label>${t ? html`<span class="ramp" aria-hidden="true">${[1, 2, 3, 4, 5].map(n => html`<i style="background:var(--s${n})"></i>`)}</span><span class="s ends"><span>${t.low}</span><span>${t.high}</span></span>` : ''}`); map.redraw(); }

// ---------- search ----------
type Hit = { name: string; what: string; k: PageKey; id: number };
function search() {
  dialog(html`<h2>Search</h2><input type="search" id="find" placeholder="A city, an airline, an aircraft or a page" autocomplete="off" aria-label="Search everything"><div id="hits"></div>`); dlg.classList.add('finding'); const q = dlg.querySelector<HTMLInputElement>('#find')!, out = dlg.querySelector('#hits')!; let hits: Hit[] = [], on = 0; q.focus();
  const all: Hit[] = [...RAIL.flatMap((g, i) => i && !S.me ? [] : g.items.map(x => ({ name: x.name, what: 'Page', k: x.k, id: -1 }))), ...world.airports.map((a, i) => ({ name: `${place(i).replace(' ' + a.iata, '')} ${a.iata}`, what: `Airport, ${country.get(city(i).country)}`, k: 'airport' as PageKey, id: i })), ...S.F!.ranks.map(r => ({ name: r.name, what: 'Airline', k: 'airline' as PageKey, id: r.id })), ...world.aircraft.map((t, i) => ({ name: t.name, what: 'Aircraft type', k: 'type' as PageKey, id: i })).filter(x => world.aircraft[x.id].first <= S.F!.year + 3), ...(S.me?.planes ?? []).map(p => ({ name: p.name ? `${p.name} ${p.reg}` : p.reg, what: `Your ${plane(p.type)}`, k: 'plane' as PageKey, id: p.id })), ...(S.me?.routes ?? []).map(r => ({ name: `${place(r.a)} – ${place(r.b)}`, what: 'Your route', k: 'route' as PageKey, id: r.id }))];
  const show = () => { const w = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean); hits = all.map(h => { const n = h.name.toLowerCase(), t = n + ' ' + h.what.toLowerCase(); return { h, s: !w.length ? h.what === 'Page' ? 1 : 0 : w.every(x => t.includes(x)) ? n.startsWith(w[0]) ? 3 : n.includes(w[0]) ? 2 : 1 : 0 }; }).filter(x => x.s).sort((a, b) => b.s - a.s).slice(0, 9).map(x => x.h); on = Math.min(on, Math.max(0, hits.length - 1)); put(out, hits.length ? html`<ul class="hits">${hits.map((h, i) => html`<li><button data-hit="${i}" class="${i === on ? 'on' : ''}"><b>${h.name}</b><span>${h.what}</span></button></li>`)}</ul>` : html`<p class="blank">Nothing found.</p>`); };
  const take = (i: number) => { const h = hits[i]; if (h) { dlg.close(); go(h.k, h.id); } }; q.oninput = () => { on = 0; show(); }; q.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); on = (on + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % Math.max(1, hits.length); show(); } else if (e.key === 'Enter') { e.preventDefault(); take(on); } }; out.addEventListener('click', e => { const b = (e.target as Element).closest<HTMLElement>('[data-hit]'); if (b) take(Number(b.dataset.hit)); }); show();
}

// ---------- dialogs ----------
/** Shows what comes with another airline before the player buys it. */
async function buying(id: number) {
  const a = await ask<AirlineInfo | null>('airline', id); if (!a) return toast('They have closed in the meantime.', true);
  dialog(html`<h2>Buy ${a.name}?</h2><p>You pay <b>${cash(a.buy)}</b> and get everything it has. Its aircraft, routes and orders become yours today, and so do its loans of ${cash(a.debt)}.</p>${figs(fig('Aircraft', a.fleet), fig('Routes', a.routes), fig('Kept of sales', pct(a.margin), '', sign(a.margin)))}<p class="quiet">You keep the routes your country may fly. It takes a year to fit an airline in, so you can buy one a year.</p><div class="row"><button class="main" data-yes>Buy it</button></div>`);
  dlg.querySelector<HTMLButtonElement>('[data-yes]')!.onclick = async e => { (e.target as HTMLButtonElement).disabled = true; const ok = await act('buyOut', id); dlg.close(); if (ok) { kept.front = -1; go('news'); } };
}
function amount(borrow: boolean) {
  const m = S.me!, max = borrow ? m.creditLeft : Math.max(0, Math.min(m.loans, m.cash)); dialog(html`<h2>${borrow ? 'Borrow' : 'Repay'}</h2><label for="l-x"><span class="t"><span>Amount</span><output id="l-o"></output></span><input type="range" id="l-x" min="1" max="100" value="50"></label><p class="quiet">${borrow ? 'Loans are paid back over ten years. Interest rises with your debt.' : 'Paying early saves interest.'}</p><div class="row"><button class="main" id="l-go">${borrow ? 'Borrow' : 'Repay'}</button></div>`);
  const f = (id: string) => dlg.querySelector<HTMLInputElement>('#' + id)!, x = () => max * Number(f('l-x').value) / 100 * (borrow ? 0.999 : 1), show = () => { f('l-o').textContent = cash(x()); }; dlg.oninput = show; show(); f('l-go').onclick = async () => { if (await act(borrow ? 'borrow' : 'repay', x())) { dlg.close(); nav.draw(); } };
}
async function changeStyle(to: StyleId) {
  const c = await ask<{ refit: number; brand: number; total: number; months: number }>('changeCost', to); dialog(html`<h2>Change to ${STYLES[to].name.toLowerCase()}?</h2><p>${ABOUT[to]}</p><p>It costs about <b>${cash(c.total)}</b>: ${cash(c.refit)} to refit your cabins${c.months ? ` over ${c.months} months` : ''} and ${cash(c.brand)} to tell your customers. You can change again after five years.</p><div class="row"><button class="main" id="c-go">Change type</button></div>`); dlg.querySelector<HTMLElement>('#c-go')!.onclick = async () => { if (await act('changeStyle', to)) { dlg.close(); nav.draw(); } };
}
function endGame() { const e = S.F!.ended!; dialog(html`<p class="kick">The end</p><h2>${e.name} has closed</h2><p>It ${e.reason}, after ${e.closed - e.founded < 365 ? 'less than a year' : plural(Math.round((e.closed - e.founded) / 365), 'year')}. At its best it was worth ${cash(e.peak)}. The world carries on without it.</p>${e.years.length > 1 ? chart(e.years.map(y => y.value), x => cash(x), String(e.years[0].y), String(e.years[e.years.length - 1].y)) : ''}<div class="row"><button class="main" id="e-again">Found another here</button><button id="e-look">Look around</button></div>`); dlg.querySelector<HTMLElement>('#e-again')!.onclick = () => { dlg.close(); go('found'); }; dlg.querySelector<HTMLElement>('#e-look')!.onclick = () => dlg.close(); }

// ---------- saving ----------
const worldName = () => S.me?.name ?? S.F?.ended?.name ?? 'A world without your airline';
async function save(tell = false) { if (busy || !S.F) return; busy = true; try { const text = await ask<string>('save'); await store(gameKey, { text, at: Date.now(), name: worldName(), day: S.F.day }); if (tell) toast('Game saved in this browser.'); } catch (e) { toast('Could not save: ' + (e as Error).message, true); } finally { busy = false; } }
// On a claude.ai page a plain download link is blocked, so the page's own save service is used there.
type Saver = { save(x: { filename: string; data: string }): Promise<unknown> };
const host = (window as unknown as { claude?: { use?(name: string): Promise<unknown> } }).claude, saver = host?.use ? host.use('downloads').catch(() => null) as Promise<Saver | null> : null;
async function download() {
  const text = await ask<string>('save'), name = `${worldName().replace(/[^\w-]+/g, '-')}-${date(S.F!.day, true).replace(' ', '-')}.json`; if (saver) { try { const s = await saver; if (!s) return toast('Downloads are not available on this page. Your game is still saved in this browser.', true); await s.save({ filename: name, data: text }); } catch { toast('The file was not downloaded.', true); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function clear() { S.F = null; S.me = null; S.T = null; endedShown = false; seenNews = 0; savedYear = 0; card = null; showCard(); closePlan(); closePick(); reset(); trail = []; kept.findFrom = -1; kept.findWith = -1; kept.front = -1; at = { k: 'map', id: -1, top: 0 }; document.body.classList.remove('paged', 'playing', 'owner'); map.off = false; put(body, html``); hold('page', false); }
function loading(text: string) { $('#loading').hidden = !text; $('#loading p').textContent = text; }
async function restore(text: string, key = 'game-' + Date.now()) { loading('Opening your world'); try { clear(); gameKey = key; await ask('load', text); closeTitle(); go('map', -1, true); const m = S.me as Full['me']; if (m) map.look(m.base, 4); } catch (e) { toast((e as Error).message, true); void title(doors); } finally { loading(''); } }
function pickFile() { const f = $<HTMLInputElement>('#file'); f.value = ''; f.onchange = async () => { const x = f.files?.[0]; if (x) await restore(await x.text()); }; f.click(); }
addEventListener('visibilitychange', () => { if (document.hidden) void save(); });
const doors: Doors = {
  async open(key) { const x = await store(key).catch(() => null) as { text: string } | null; if (x) await restore(x.text, key); else toast('That game could not be opened.', true); }, file: pickFile, invert,
  async world(o) { loading(o.air?.auto || !o.air ? 'Making a world and an airline that runs itself' : 'Making a world with nobody in it'); try { clear(); gameKey = 'game-' + Date.now(); await ask('start', o); closeTitle(); go('map', -1, true); const m = S.me as Full['me']; if (m) map.look(m.base, 3); else map.wide(); if (!o.air || o.air.auto) { await ask('speed', 'max'); hud(); } } catch (e) { toast((e as Error).message, true); } finally { loading(''); } },
  founded() { trail = []; hold('page', false); void save(); go('map', -1, true); map.look(draft.at, 5); hud(); }, pickOnMap() { go('map'); picking = true; document.body.classList.add('picking'); card = null; showCard(); hud(); },
};

// ---------- clicks and keys ----------
const pageLinks = (k: PageKey) => (d: DOMStringMap) => go(k, Number(d.id));
const doing: Record<string, (d: DOMStringMap) => unknown> = {
  ...service.doing, ...partners.doing, fixFuel: () => fuel.fix(), parcel: () => cargo.parcel(), let: d => lets.open(Number(d.id)), letNew: () => lets.open(), back, closeCard: () => { card = null; showCard(); }, closePlan, flip: () => plan?.flip(), stopPick: () => go('found'),
  route: pageLinks('route'), plane: pageLinks('plane'), type: pageLinks('type'), airport: pageLinks('airport'), airline: pageLinks('airline'), airportCard: d => openCard(Number(d.id)), draw: () => startPlan({ a: S.me?.base ?? -1, b: -1 }),
  routeFrom: d => { const i = Number(d.id), m = S.me; void startPlan(m && m.country !== city(i).country ? { a: m.base, b: i } : { a: i, b: -1 }); }, foundAt: d => { draft.at = Number(d.id); go('found'); },
  challenge: async d => { if (await act('challenge', Number(d.id))) toast('The fight is on. Six months.'); nav.draw(); }, bet: async () => { if (await act('bet')) toast('You shake hands. Neither of you smiles.'); nav.draw(); }, peace: async () => { try { toast(await ask<string>('peace')); } catch (e) { toast((e as Error).message, true); } nav.draw(); }, buyOut: d => buying(Number(d.id)), frontPage: d => { kept.front = Number(d.id); if (at.k === 'news') nav.draw(); else go('news'); },
  routeTo: d => openOrPlan(Number(d.a), Number(d.b)), seeRoute: d => { const r = S.me?.routes.find(r => r.id === Number(d.id)); go('map'); if (r) map.frame(r.a, r.b); }, seeAirport: d => { go('map'); map.look(Number(d.id), 6); void openCard(Number(d.id)); }, seeAirline: async d => { const info = await ask<AirlineInfo | null>('airline', Number(d.id)); if (!info) return; go('map'); card = { kind: 'airline', info }; showCard(); map.look(info.base, 2.2, true); },
  whyLeave: d => { const r = S.me?.routes.find(r => r.id === Number(d.id)); if (r) void service.why(r); }, serveRoute: d => service.open(Number(d.id)), airlineView: d => { kept.airlines = d.id!; nav.draw(); },
  less: () => { kept.buy = Math.max(1, kept.buy - 1); nav.draw(); }, more: () => { kept.buy = Math.min(50, kept.buy + 1); nav.draw(); }, goOn: async d => { await act('more', Number(d.id)); if (at.k !== 'map') go('map'); hud(); }, rerun: async () => { const o = S.F?.run?.setup; await ask('speed', 'pause'); await save(); if (o) recall(o); newWorld(doors); }, byItself: async () => { if (await act('auto', true)) toast('Your managers run everything now.'); nav.draw(); }, byHand: async () => { if (await act('auto', false)) toast('You run the airline now.'); nav.draw(); }, getLease: d => get(Number(d.id), 'lease'), getOrder: d => get(Number(d.id), 'order'), buyPlace: async d => { if (await act('buyPlace', Number(d.id), Number(d.day))) { toast('You moved up the queue.'); nav.draw(); } },
  moneyView: d => go(d.id === 'managers' ? 'managers' : d.id === 'fuel' ? 'fuel' : 'money'), team: d => { MORE.team = d.id!; MORE.shown = 40; nav.draw(); }, moreDeeds: () => { MORE.shown += 60; nav.draw(); },
  addPref: () => { const how = $<HTMLSelectElement>('#w-how').value as Pref['how'], what = $<HTMLSelectElement>('#w-what').value; MORE.how = how; MORE.what = what; return setPrefs([...(S.me!.strategy.prefs ?? []).filter(p => p.what !== what), { what, how }]); }, dropPref: d => setPrefs((S.me!.strategy.prefs ?? []).filter((_, i) => i !== Number(d.id))),
  borrow: () => amount(true), repay: () => amount(false), changeStyle: d => changeStyle(d.id as StyleId), cancelChange: async () => { await act('cancelChange'); nav.draw(); }, save: () => save(true), download, openFile: pickFile, quit: async () => { await ask('speed', 'pause'); await save(); clear(); void title(doors); },
  search, zoomIn: () => map.zoom(1.5), zoomOut: () => map.zoom(1 / 1.5), home: () => S.me ? map.look(S.me.base, 5) : map.wide(),
};
function openOrPlan(a: number, b: number, type?: number, freq?: number) { const r = S.me?.routes.find(r => [r.a, r.b].includes(a) && [r.a, r.b].includes(b)); if (r) go('route', r.id); else void startPlan({ a, b, type, freq }); }
async function get(type: number, how: 'lease' | 'order') { const n = kept.buy; if (await act('getAircraft', type, n, how)) { toast(how === 'lease' ? `${n} × ${plane(type)} joined your fleet.` : `${n} × ${plane(type)} ordered.`); kept.buy = 1; nav.draw(); } }
const run = (d: DOMStringMap) => { const [k, ...x] = d.do!.split(':'); if (k === 'page') return go(x[0] as PageKey); if (k === 'plan') { const n = x.map(Number); return openOrPlan(n[0], n[1], n[2], n[3]); } return doing[k]?.(d); };
document.addEventListener('click', e => {
  const el = e.target as HTMLElement; if (listClick(el)) return; const t = el.closest<HTMLElement>('[data-do],[data-go],[data-speed]'); if (!t || (t as HTMLButtonElement).disabled) return; if (t.dataset.speed) return void ask('speed', t.dataset.speed as Speed).then(() => hud()); if (t.dataset.go) return go(t.dataset.go as PageKey); void run(t.dataset);
});
// New numbers wait until a swipe has stopped, or they would stop it.
body.addEventListener('scroll', () => { clearTimeout(rolling); rolling = window.setTimeout(() => { rolling = 0; if (late && !pressed) { late = false; refresh(); } }, 200); }, { passive: true, capture: true });
document.addEventListener('pointerdown', () => { pressed = true; }, true); for (const k of ['pointerup', 'pointercancel']) document.addEventListener(k, () => { setTimeout(() => { pressed = false; if (late) { late = false; refresh(); } }, 60); }, true);
document.addEventListener('input', e => { listInput(e.target as HTMLInputElement); });
document.addEventListener('change', async e => {
  const t = e.target as HTMLInputElement; if (t.dataset.f || t.dataset.q) return; if (t.id === 'tint') { tint = t.value; return showTint(); } if (t.dataset.news) { kept.newsAll = t.checked; return nav.draw(); } if (t.dataset.find) { kept[t.dataset.find as 'findFrom' | 'findWith'] = Number(t.value); return nav.draw(); }
  if (service.changed(t) || fuel.changed(t) || cargo.changed(t)) return;
  if (t.dataset.set) { const k = t.dataset.set, v = t.type === 'checkbox' ? t.checked : Number(t.value) * (k === 'minCash' ? 1e6 : 1); await act('strategy', { [k]: v }); nav.draw(); }
  if (t.dataset.pref) { if (t.dataset.pref === 'night') return invert(); (prefs as unknown as Record<string, boolean>)[t.dataset.pref] = t.checked; keepPrefs(); money.inr = prefs.inr; map.showOthers = prefs.others; void ask('slow', prefs.slow); if (S.F) onFull(S.F); }
});
document.addEventListener('keydown', e => {
  if (!S.F || dlg.open || !$('#title').hidden || e.ctrlKey || e.metaKey || e.altKey) return; const t = e.target as HTMLElement; if (e.key === 'Escape') { if (t.matches('input,select')) t.blur(); else if (!$('#plan').hidden) closePlan(); else if (at.k === 'map' && card) { card = null; showCard(); } else if (at.k !== 'map') back(); return; }
  if (t.matches('input,select,textarea')) return; if (e.key === '/') { e.preventDefault(); return search(); }
  const speed: Record<string, Speed> = { ' ': S.T?.speed === 'pause' ? S.F.run?.auto ? 'max' : 'cruise' : 'pause', '1': 'watch', '2': 'cruise', '3': 'fast', '4': 'max' }; if (speed[e.key] && !(e.key === ' ' && t.matches('button,summary'))) { e.preventDefault(); void ask('speed', speed[e.key]).then(() => hud()); return; }
  const x = RAIL.flatMap(g => g.items).find(x => x.key === e.key.toLowerCase()); if (x && (S.me || !MINE.has(x.k))) { e.preventDefault(); go(x.k); }
});
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
// The clock runs again when the last window closes.
dlg.addEventListener('close', () => { hold('dialog', false); dlg.classList.remove('finding'); });
put($('#lists'), html`<datalist id="airports">${world.airports.map((_, i) => html`<option value="${label(i)}"></option>`)}</datalist>`);
map.timetable(new Int32Array(0), -1, new Map(), Float64Array.from(world.airports, a => a.target[0] * 8)); void ask('slow', prefs.slow); void title(doors);
