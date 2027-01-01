/** Small helpers for the screen: safe HTML, money, dates and charts. */
import { dateOf } from '../src/sim/util.ts';

export class Raw { s: string; constructor(s: string) { this.s = s; } }
const esc = (v: unknown): string => v === null || v === undefined || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(esc).join('') : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** Every value put into the page is escaped, unless it was made here too. */
export const html = (t: TemplateStringsArray, ...v: unknown[]) => new Raw(t.reduce((s, p, i) => s + p + (i < v.length ? esc(v[i]) : ''), ''));
export const put = (el: Element, r: Raw) => { el.innerHTML = r.s; };

const RATE = 86;
export const money = { inr: false };
/** Amounts are in today's money. Rupees use a fixed rate. */
export function cash(x: number, sign = false): string {
  const neg = x < 0 ? '−' : sign && x > 0 ? '+' : '', v = Math.abs(x), d = (n: number) => n >= 100 ? Math.round(n).toLocaleString(money.inr ? 'en-IN' : 'en-US') : n >= 10 ? n.toFixed(1).replace(/\.0$/, '') : n.toFixed(2).replace(/0$/, '').replace(/\.0$/, '');
  if (money.inr) { const r = v * RATE; return neg + '₹' + (r >= 1e12 ? d(r / 1e12) + ' lakh crore' : r >= 1e7 ? d(r / 1e7) + ' crore' : r >= 1e5 ? d(r / 1e5) + ' lakh' : Math.round(r).toLocaleString('en-IN')); }
  return neg + '$' + (v >= 1e9 ? d(v / 1e9) + 'bn' : v >= 1e6 ? d(v / 1e6) + 'm' : v >= 1e4 ? Math.round(v / 1e3) + 'k' : Math.round(v).toLocaleString('en-US'));
}
export const fare = (x: number) => money.inr ? '₹' + Math.round(x * RATE / 10 * 1).toLocaleString('en-IN') + '0' : '$' + Math.round(x);
export const count = (x: number) => x >= 1e9 ? (x / 1e9).toFixed(2) + ' billion' : x >= 1e6 ? (x / 1e6).toFixed(x < 1e7 ? 1 : 0) + ' million' : x >= 1e4 ? Math.round(x / 1000) + ',000' : Math.round(x).toLocaleString('en-US');
export const pct = (x: number) => (x < 0 ? '−' : '') + Math.abs(x * 100).toFixed(Math.abs(x) < 0.1 ? 1 : 0) + '%';
export const plural = (n: number, w: string) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const date = (day: number, short = false) => { const d = dateOf(day), m = MONTHS[d.m]; return short ? `${m.slice(0, 3)} ${d.y}` : `${d.d} ${m} ${d.y}`; };

/** A line with a soft fill and its first and last values, sized by its box. */
export function chart(v: number[], label: (x: number) => string, from: string, to: string): Raw {
  if (v.length < 2) return html`<p class="quiet">The chart starts after two months.</p>`;
  const lo = Math.min(0, ...v), hi = Math.max(...v, lo + 1), x = (i: number) => i / (v.length - 1) * 100, y = (q: number) => 38 - (q - lo) / (hi - lo) * 36, line = v.map((q, i) => `${x(i).toFixed(2)},${y(q).toFixed(2)}`).join(' ');
  return html`<figure class="chart"><div class="hi">${label(hi)}</div><svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="${`From ${label(v[0])} to ${label(v[v.length - 1])}`}"><polygon points="${`0,${y(lo).toFixed(2)} ${line} 100,${y(lo).toFixed(2)}`}"/>${lo < 0 ? html`<line class="zero" x1="0" x2="100" y1="${y(0)}" y2="${y(0)}"/>` : ''}<polyline points="${line}"/></svg><figcaption><span>${from}</span><span>${to}</span></figcaption></figure>`;
}

/** Saved games live in the browser. */
const open = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('airline-game', 1); r.onupgradeneeded = () => r.result.createObjectStore('saves'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
/** Every saved game, newest first, without loading the games themselves into the page for long. */
export async function saves(): Promise<{ key: string; name: string; day: number; at: number }[]> {
  const db = await open(); return new Promise((ok, no) => { const out: { key: string; name: string; day: number; at: number }[] = [], t = db.transaction('saves', 'readonly'), r = t.objectStore('saves').openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return; out.push({ key: String(c.key), name: c.value.name, day: c.value.day, at: c.value.at ?? 0 }); c.continue(); }; t.oncomplete = () => { ok(out.sort((a, b) => b.at - a.at)); db.close(); }; t.onerror = t.onabort = () => { no(t.error); db.close(); }; });
}
export async function forget(key: string): Promise<void> { const db = await open(); return new Promise((ok, no) => { const t = db.transaction('saves', 'readwrite'); t.objectStore('saves').delete(key); t.oncomplete = () => { ok(); db.close(); }; t.onerror = t.onabort = () => { no(t.error); db.close(); }; }); }
export async function store(key: string, value?: unknown): Promise<any> {
  const db = await open(); return new Promise((ok, no) => { const t = db.transaction('saves', value === undefined ? 'readonly' : 'readwrite'), s = t.objectStore('saves'), r = value === undefined ? s.get(key) : s.put(value, key); t.oncomplete = () => { ok(r.result); db.close(); }; t.onerror = t.onabort = () => { no(t.error); db.close(); }; });
}
