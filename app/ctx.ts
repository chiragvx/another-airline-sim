/** What every screen shares: the world, the latest state, the simulation, and moving between pages. */
import type { World } from '../src/sim/world-types.ts';
import { withFreighters } from '../src/sim/cargo.ts';
import { dateOf } from '../src/sim/util.ts';
import { Raw, cash, html, pct, put } from './ui.ts';
import { tons } from './cargo.ts';
import type { Full, Me, Tick } from './protocol.ts';
import type { Shape } from './map.ts';

declare const WORKER_CODE: string;
export const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!;
export const world: World = withFreighters(JSON.parse($('#world').textContent!)), shapes: Shape[] = JSON.parse($('#shapes').textContent!);
export const country = new Map(world.countries.map(c => [c.code, c.name])), byIata = new Map(world.airports.map((a, i) => [a.iata, i]));
export const city = (ap: number) => world.cities[world.airports[ap].city], place = (ap: number) => city(ap).airports.length > 1 ? `${city(ap).name} ${world.airports[ap].iata}` : city(ap).name;
export const plane = (t: number) => world.aircraft[t].name, size = (i: number) => { const t = world.aircraft[i]; return t.freight ? `cargo, ${tons(t.freight)}` : `${t.seats} seats`; };
export const label = (i: number) => i < 0 ? '' : `${world.airports[i].iata} ${place(i).replace(' ' + world.airports[i].iata, '')}, ${country.get(city(i).country)}`;
/** Accepts the suggested text, a three-letter code or a city name. */
export function find(text: string): number { const t = text.trim(), i = byIata.get(t.slice(0, 3).toUpperCase()); if (i !== undefined && (t.length === 3 || t[3] === ' ')) return i; const l = t.toLowerCase(); return l.length < 3 ? -1 : world.airports.findIndex(a => world.cities[a.city].name.toLowerCase() === l.split(',')[0]); }
/** The newest state the simulation sent. */
export const S: { F: Full | null; T: Tick | null; me: Me | null } = { F: null, T: null, me: null };

// ---------- talking to the simulation ----------
export const worker = new Worker(URL.createObjectURL(new Blob([WORKER_CODE], { type: 'text/javascript' })));
let calls = 0; export const waiting = new Map<number, [(v: any) => void, (e: Error) => void]>();
export const ask = <T = string | null>(op: string, ...args: unknown[]) => new Promise<T>((ok, no) => { waiting.set(++calls, [ok, no]); worker.postMessage({ id: calls, op, args }); });
export function toast(text: string, bad = false) { const t = document.createElement('div'); t.className = bad ? 'toast bad' : 'toast'; t.textContent = text; $('#toasts').append(t); while ($('#toasts').children.length > 3) $('#toasts').firstChild!.remove(); setTimeout(() => t.remove(), 5000); }
/** Amounts inside a text from the game follow the chosen currency. */
export const told = (x: string) => x.replace(/\{(-?\d+)\}/g, (_, n) => cash(Number(n)));
/** Runs an action and shows the reason if it was refused. */
export async function act(op: string, ...args: unknown[]) { try { const e = await ask(op, ...args); if (typeof e === 'string') { toast(e, true); return false; } return true; } catch (e) { toast((e as Error).message, true); return false; } }
/** The clock stands still while anyone holds it. */
const holds = new Set<string>(); export const hold = (who: string, on: boolean) => { const was = holds.size; if (on) holds.add(who); else holds.delete(who); if (!was !== !holds.size) void ask('hold', holds.size > 0); document.body.classList.toggle('held', holds.size > 0); };

// ---------- dialogs ----------
export const dlg = $<HTMLDialogElement>('#dialog');
export function dialog(r: Raw) { put(dlg, html`<form method="dialog"><button class="x" type="button" aria-label="Close">×</button></form>${r}`); dlg.oninput = null; dlg.querySelector<HTMLButtonElement>('.x')!.onclick = () => dlg.close(); if (!dlg.open) { dlg.showModal(); hold('dialog', true); } }

// ---------- pieces of pages ----------
export const sign = (x: number) => x < 0 ? 'down' : x > 0 ? 'up' : '';
export const bar = (x: number, bad = false) => html`<span class="bar ${bad ? 'low' : ''}"><i style="width:${Math.round(Math.max(0, Math.min(1, x)) * 100)}%"></i></span>`;
export const meter = (x: number, bad = false) => html`<span class="meter">${bar(x, bad)}<span>${pct(Math.max(0, x))}</span></span>`;
export const share = (x: number, y: number) => y ? x / y : 0;
export const fig = (name: string, value: Raw | string | number, note: Raw | string = '', tone = '') => html`<div><dt>${name}</dt><dd class="${tone}">${value}${note ? html`<span class="s">${note}</span>` : ''}</dd></div>`;
export const figs = (...x: (Raw | string)[]) => html`<dl class="figs">${x}</dl>`;
export const box = (title: string, body: Raw | (Raw | string)[], cls = '') => html`<section class="box ${cls}"><h3>${title}</h3>${body}</section>`;
export const off = (x: boolean) => x ? new Raw('disabled') : '', sel = (x: boolean) => x ? new Raw('selected') : '', on = (x: unknown) => x ? new Raw('checked') : '';
export const whole = (x: number) => Math.round(x).toLocaleString('en-US'), aircraft = (n: number) => `${n.toLocaleString('en-US')} aircraft`;
export const yearOf = (day: number) => dateOf(day).y;

// ---------- moving between pages ----------
export type PageKey = 'map' | 'hq' | 'history' | 'routes' | 'finder' | 'route' | 'fleet' | 'plane' | 'types' | 'type' | 'airports' | 'airport' | 'airlines' | 'airline' | 'news' | 'rival' | 'service' | 'ads' | 'cabins' | 'partners' | 'club' | 'cargo' | 'fuel' | 'money' | 'managers' | 'game' | 'found';
/** Set by the shell. */
export const nav = { go: (_k: PageKey, _id = -1) => {}, back: () => {}, draw: () => {} };
