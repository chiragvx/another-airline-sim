/** The Cargo page: what space is worth, what the airline does with it, and cargo aircraft. */
import { cash, chart, date, html, pct, plural, put, Raw } from './ui.ts';
import type { Cargo } from './protocol.ts';
import type { Tools } from './service.ts';

/** "20% above normal" and so on. */
export const against = (x: number) => Math.abs(x - 1) < 0.03 ? 'normal' : x > 1.95 ? `${x.toFixed(1)} times normal` : `${pct(Math.abs(x - 1))} ${x > 1 ? 'above' : 'below'} normal`;
export const tons = (x: number) => `${x >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(1).replace(/\.0$/, '')} ${Math.abs(x - 1) < 0.05 ? 'tonne' : 'tonnes'}`;

export function cargoPage(t: Tools) {
  const on = (v: unknown) => v ? new Raw('checked') : '', word = (x: number) => html`<span class="${x > 1.03 ? 'up' : x < 0.97 ? 'down' : ''}">${against(x)}</span>`;
  return {
    view(): Raw {
      const m = t.me(), c: Cargo = m.cargo, only = m.style === 'cargo', now = c.past[c.past.length - 1] ?? 1, sold = m.year[0] + m.year[1] + m.year[15], plane = (i: number) => t.world.aircraft[i].name;
      const tick = (k: string, name: string, v: boolean | undefined, note: string) => html`<label class="tick"><input type="checkbox" id="ca-${k}" data-haul="${k}" ${on(v)}><span>${name}<span class="s">${note}</span></span></label>`;
      return html`<h3 class="top">Cargo</h3><p class="lead">${c.income > 0 ? html`Cargo brought in <b>${cash(c.income)}</b>${only ? '' : `, ${pct(c.income / Math.max(1, sold))} of your sales,`} in ${m.months < 12 ? plural(m.months, 'month') : 'twelve months'}.` : 'You carry no cargo yet.'} World prices are ${word(now)}.</p>${c.past.length > 2 ? chart(c.past.map(x => x * 100), x => `${Math.round(x)}%`, c.past.length > 36 ? 'Three years ago' : 'Start', 'Now') : ''}
        <p class="quiet">100% is normal. Prices rise when space is short. That happens before the holidays, and when passenger flights stop.</p>
        <h3>Prices from your home region</h3><div class="wide"><table><thead><tr><th>To and from</th><th>Going out</th><th>Coming home</th></tr></thead><tbody>${c.lanes.map(l => html`<tr><td>${l.region}</td><td>${word(l.out)}</td><td>${word(l.back)}</td></tr>`)}</tbody></table></div>
        ${c.best.length ? html`<h3>Your best routes for cargo</h3><ul class="mini">${c.best.map(r => html`<li><button class="link" data-do="route" data-id="${r.id}">${t.place(r.a)} to ${t.place(r.b)}</button><span class="${r.left < 0 ? 'down' : 'up'}">${cash(r.left, true)} a month</span></li>`)}</ul><p class="quiet">This is what cargo brings after handling and the fuel to carry it.</p>` : ''}
        <h3>How you sell space</h3>${only ? '' : tick('carry', 'Carry cargo under the passengers', !c.haul.off, 'Wide-body aircraft carry most of it. Small ones have almost no room.')}${tick('express', 'Take urgent parcels', c.haul.express, 'They pay double, but only on punctual routes with a flight every day or so. They take the place of some ordinary cargo.')}${only ? '' : tick('wait', 'Wait longer to load more', c.haul.wait, '15% more cargo on passenger flights. Every stop takes 15 minutes longer, so aircraft fly less in a day.')}
        <h3>Cargo aircraft</h3><p>${c.freighters ? `You fly ${c.freighters} cargo aircraft.` : 'You have none.'} Lease or order them in the aircraft market, then open a route with one. They can fly where you already carry passengers.</p>
        ${c.shop.length ? html`<ul class="notes">${c.shop.map(x => html`<li><b>${x.reg}</b> is being turned into a ${plane(x.to)}. Ready around ${date(x.until, true)}.</li>`)}</ul>` : ''}
        ${c.could.length ? html`<p>These idle aircraft of yours could become cargo aircraft:</p><ul class="mini">${c.could.map(x => html`<li><button class="link" data-do="plane" data-id="${x.id}">${x.reg}, ${plane(x.type)}</button><span>${cash(x.cost)}</span></li>`)}</ul>` : only ? '' : html`<p class="quiet">Older passenger aircraft that you own can be turned into cargo aircraft once they are idle. There is no way back.</p>`}
        ${c.freighters || c.parcel ? html`<h3>Parcel company</h3>${c.parcel ? html`<p>You keep ${pct(c.parcel.share)} of the space on your cargo aircraft for a parcel company, at ${pct(c.parcel.level)} of the normal price, until ${date(c.parcel.until, true)}.${c.parcel.fined > 0 ? html` Late flights have cost you <b class="down">${cash(c.parcel.fined)}</b> in fines.` : ''}</p>` : html`<p class="quiet">A parcel company pays for space whether cargo prices are high or low. It expects at least 78% of your flights on time, or it fines you.</p>${c.why ? html`<p>${c.why}.</p>` : html`<div class="row"><button data-do="parcel" data-key="pc">Offer them space</button></div>`}`}` : ''}`;
    },
    async parcel() {
      t.dialog(html`<h2>A parcel contract</h2><label for="k-s">Share of your cargo space<select id="k-s"><option value="0.25">A quarter</option><option value="0.5">Half</option></select></label><label for="k-y">For how long<select id="k-y">${[1, 2, 3, 4, 5].map(y => html`<option value="${y}">${plural(y, 'year')}</option>`)}</select></label><div id="k-out" class="note"></div><div class="row"><button class="main" id="k-go">Sign</button></div>`);
      const q = (id: string) => t.dlg.querySelector<HTMLSelectElement>('#' + id)!, now = t.me().cargo.past.slice(-1)[0] ?? 1, look = async () => { const o = await t.ask<{ level: number }>('parcelOffer', Number(q('k-s').value), Number(q('k-y').value)), out = t.dlg.querySelector('#k-out'); if (out) put(out, html`<p>They pay <b>${pct(o.level)}</b> of the normal price and fill about 72% of their space. The open market pays ${pct(now)} today and fills about half.</p><p class="quiet">The price stays the same until the contract ends.</p>`); };
      t.dlg.oninput = () => void look(); await look(); q('k-go').onclick = async () => { if (await t.act('signParcel', Number(q('k-s').value), Number(q('k-y').value))) { t.dlg.close(); t.toast('Signed. Keep your flights on time.'); t.draw(); } };
    },
    changed(el: HTMLInputElement): boolean { const k = el.dataset.haul; if (!k) return false; void t.act('setHaul', k === 'carry' ? 'off' : k, k === 'carry' ? !el.checked : el.checked).then(() => { el.blur(); t.draw(); }); return true; },
  };
}
