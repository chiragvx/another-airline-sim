/** Lists of data: every one can be searched, filtered and sorted by any column. */
import { html, put, Raw } from './ui.ts';

export interface Col<T> { k: string; name: string; /** What the column sorts by. */ by: (x: T) => number | string; show: (x: T) => Raw | string | number; left?: boolean; /** Words start at A, numbers at the top. */ up?: boolean }
export interface Filter<T> { k: string; name: string; options: [string, string][]; test: (x: T, v: string) => boolean }
export interface Options<T> { sort: string; up?: boolean; find?: (x: T) => string; filters?: Filter<T>[]; open?: (x: T) => { do: string; id: number | string } | null; mine?: (x: T) => boolean; empty: string; unit: [string, string]; page?: number }
interface Kept { sort: string; up: boolean; q: string; f: Record<string, string>; shown: number }

const kept = new Map<string, Kept>(), live = new Map<string, () => Raw>();
const state = (id: string, o: { sort: string; up?: boolean; page?: number }): Kept => kept.get(id) ?? kept.set(id, { sort: o.sort, up: !!o.up, q: '', f: {}, shown: o.page ?? 60 }).get(id)!;
export const reset = () => kept.clear();

export function table<T>(id: string, cols: Col<T>[], rows: T[], o: Options<T>): Raw {
  const body = (): Raw => {
    const s = state(id, o), col = cols.find(c => c.k === s.sort) ?? cols[0], words = s.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = rows.filter(x => (!words.length || !o.find || (t => words.every(w => t.includes(w)))(o.find(x).toLowerCase())) && (o.filters ?? []).every(f => !s.f[f.k] || f.test(x, s.f[f.k])));
    const keys = new Map(list.map(x => [x, col.by(x)])); list.sort((a, b) => { const p = keys.get(a)!, q = keys.get(b)!; return (typeof p === 'string' ? p.localeCompare(q as string) : (p as number) - (q as number)) * (s.up ? 1 : -1); });
    return html`<p class="tally">${list.length === rows.length ? `${rows.length.toLocaleString('en-US')} ${o.unit[rows.length === 1 ? 0 : 1]}` : `${list.length.toLocaleString('en-US')} of ${rows.length.toLocaleString('en-US')} ${o.unit[1]}`}</p>
      ${list.length ? html`<div class="wide"><table class="grid"><thead><tr>${cols.map(c => html`<th class="${c.left ? 'l' : ''}" aria-sort="${s.sort === c.k ? s.up ? 'ascending' : 'descending' : 'none'}"><button data-sort="${c.k}" data-table="${id}" data-key="${id}-${c.k}">${c.name}<i aria-hidden="true">${s.sort === c.k ? s.up ? '▲' : '▼' : ''}</i></button></th>`)}</tr></thead>
      <tbody>${list.slice(0, s.shown).map(x => { const to = o.open?.(x); return html`<tr class="${o.mine?.(x) ? 'mine' : ''}" ${to ? html`data-do="${to.do}" data-id="${to.id}"` : ''}>${cols.map((c, i) => html`<td class="${c.left ? 'l' : ''}">${i || !to ? c.show(x) : html`<button class="cell" data-do="${to.do}" data-id="${to.id}" data-key="${id}:${to.id}">${c.show(x)}</button>`}</td>`)}</tr>`; })}</tbody></table></div>${list.length > s.shown ? html`<button data-more="${id}" data-key="${id}-more">Show ${Math.min(100, list.length - s.shown)} more</button>` : ''}` : html`<p class="blank">${rows.length ? 'Nothing matches. Clear the search or the filters.' : o.empty}</p>`}`;
  };
  live.set(id, body); const s = state(id, o);
  return html`<section class="tbl">${rows.length && (o.find || o.filters) ? html`<div class="tools">${o.find ? html`<input type="search" data-q="${id}" data-key="${id}-q" value="${s.q}" placeholder="Search" aria-label="Search this list" autocomplete="off">` : ''}${(o.filters ?? []).map(f => html`<select data-f="${f.k}" data-table="${id}" data-key="${id}-f-${f.k}" aria-label="${f.name}"><option value="">${f.name}</option>${f.options.map(([v, n]) => html`<option value="${v}" ${s.f[f.k] === v ? new Raw('selected') : ''}>${n}</option>`)}</select>`)}</div>` : ''}<div data-body="${id}">${body()}</div></section>`;
}
const redraw = (id: string) => { const el = document.querySelector(`[data-body="${CSS.escape(id)}"]`), f = live.get(id); if (el && f) put(el, f()); };
/** True when the click or change belonged to a list. */
export function listClick(t: HTMLElement): boolean {
  const more = t.closest<HTMLElement>('[data-more]'), sort = t.closest<HTMLElement>('[data-sort]'); if (more) { kept.get(more.dataset.more!)!.shown += 100; redraw(more.dataset.more!); return true; } if (!sort) return false;
  const id = sort.dataset.table!, k = sort.dataset.sort!, s = kept.get(id)!; if (s.sort === k) s.up = !s.up; else { s.sort = k; s.up = sort.closest('th')!.classList.contains('l'); } redraw(id); document.querySelector<HTMLElement>(`[data-table="${CSS.escape(id)}"][data-sort="${CSS.escape(k)}"]`)?.focus(); return true;
}
export function listInput(t: HTMLInputElement): boolean { if (t.dataset.q) { kept.get(t.dataset.q)!.q = t.value; redraw(t.dataset.q); return true; } if (t.dataset.f) { kept.get(t.dataset.table!)!.f[t.dataset.f] = t.value; redraw(t.dataset.table!); return true; } return false; }
