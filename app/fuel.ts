/** The Fuel page: what it costs, where it is going, and what can be done about it. */
import { cash, chart, date, html, pct, plural, put, Raw } from './ui.ts';
import type { Fuel, Me } from './protocol.ts';
import type { Tools } from './service.ts';

export function fuelPage(t: Tools) {
  const sel = (on: boolean) => on ? new Raw('selected') : '';
  return {
    view(): Raw {
      const m: Me = t.me(), f: Fuel = m.fuel, more = f.barrel / f.was - 1, year = f.hedged.reduce((a, b) => a + b, 0), fuelYear = m.year[2], sold = m.year[0] + m.year[1] + m.year[15];
      const tick = (k: string, name: string, v: boolean, note: string) => html`<label class="tick"><input type="checkbox" id="fu-${k}" data-fuel="${k}" ${v ? new Raw('checked') : ''}><span>${name}<span class="s">${note}</span></span></label>`;
      return html`<h3 class="top">Fuel</h3><p class="lead">A barrel costs <b>${cash(f.barrel)}</b>, ${Math.abs(more) < 0.02 ? 'the same as' : html`<b class="${more > 0 ? 'down' : 'up'}">${pct(Math.abs(more))} ${more > 0 ? 'more' : 'less'}</b> than`} three months ago.</p>${chart(f.past, x => cash(x), 'Three years ago', 'Now')}
        <p class="quiet">This is oil with the cost of refining it. ${fuelYear > 0 ? `Fuel is ${pct(fuelYear / Math.max(1, sold))} of your sales.` : ''} Fares across the industry follow about 70% of a change within some months, and the rest over years.</p>
        ${f.extra > 1000 ? html`<p class="note">At today's price your fuel costs <b>${cash(f.extra)} a month</b> more than your fares were made for.${f.losers.length ? html` These routes lose the most: ${f.losers.map((x, i) => html`${i ? ', ' : ''}<button class="link" data-do="route" data-id="${x.id}">${t.place(x.a)} to ${t.place(x.b)}</button>`)}.` : ''}</p>` : ''}
        <h3>Fix your price</h3><p class="quiet">A bank sells you a steady price for part of your fuel, 2% above today's. You win if fuel rises. If it falls, or you fly less, you still pay for what you agreed.</p>
        ${f.hedges.length ? html`<ul class="notes">${f.hedges.map(h => html`<li><b>${pct(h.share)} of your fuel at ${cash(h.price)} a barrel</b> until ${date(h.until, true)}. <span class="${h.gain >= 0 ? 'up' : 'down'}">${h.gain >= 0 ? 'Saves' : 'Costs'} you ${cash(Math.abs(h.gain))} a month now.</span></li>`)}</ul>` : ''}${Math.abs(year) > 500 ? html`<p>Over the last ${plural(f.hedged.length, 'month')}, fixed prices ${year > 0 ? 'saved' : 'cost'} you <b class="${year > 0 ? 'up' : 'down'}">${cash(Math.abs(year))}</b>.</p>` : ''}
        ${f.fixed < 0.79 ? html`<div class="row"><button data-do="fixFuel" data-key="ff" ${f.burn ? '' : new Raw('disabled')}>Fix a price</button></div>` : html`<p class="quiet">You have fixed as much as banks allow.</p>`}
        <h3>Other answers</h3><label class="opt" for="fu-s"><span>Fuel surcharge</span><select id="fu-s" data-fuel="surcharge">${[[0, 'None'], [0.5, 'Half of the extra cost'], [1, 'All of the extra cost']].map(([v, n]) => html`<option value="${v}" ${sel(f.surcharge === v)}>${n}</option>`)}</select></label><p class="quiet">${f.add > 0.002 ? `All of it would add ${pct(f.add)} to fares today.` : 'Nothing to recover today, so it adds nothing to fares.'} It puts travellers off about half as much as a dearer fare, and holidaymakers leave first.</p>
        ${tick('slow', 'Fly a little slower', f.slow, 'Burns 3% less, and each flight takes 2.5% longer, so aircraft and crews do less in a day.')}${tick('tanker', 'Fill up where fuel is cheap', f.tanker, 'On routes up to 2,500 km between places with different prices. Carrying the extra fuel burns a little more.')}
        <p class="quiet">You can also hand back your thirstiest aircraft, or order newer ones that burn less for decades.</p>`;
    },
    async fix() {
      const f = t.me().fuel, left = Math.floor((0.8 - f.fixed) * 20 + 0.001) / 20; t.dialog(html`<h2>Fix a fuel price</h2><p>The bank offers <b>${cash(f.offer)} a barrel</b>. Today's price is ${cash(f.barrel)}.</p><label for="u-s">How much of your fuel: <output id="u-so"></output><input type="range" id="u-s" min="0.05" max="${left}" step="0.05" value="${Math.min(0.4, left)}"></label><label for="u-m">For how long<select id="u-m">${[6, 12, 18, 24].map(x => html`<option value="${x}" ${sel(x === 12)}>${x} months</option>`)}</select></label><div id="u-out" class="note"></div><div class="row"><button class="main" id="u-go">Agree</button></div>`);
      const q = (id: string) => t.dlg.querySelector<HTMLInputElement>('#' + id)!, look = () => { const s = Number(q('u-s').value), bill = f.bill * s; q('u-so').textContent = pct(s); put(t.dlg.querySelector('#u-out')!, html`<p>If fuel rises by 30%, you save about <b class="up">${cash(bill * 0.3)}</b> a month.</p><p>If it falls by 30%, you pay about <b class="down">${cash(bill * 0.33)}</b> a month too much.</p>`); }; t.dlg.oninput = look; look();
      q('u-go').onclick = async () => { if (await t.act('fixFuel', Number(q('u-s').value), Number(q('u-m').value))) { t.dlg.close(); t.toast('Your price is fixed.'); t.draw(); } };
    },
    changed(el: HTMLInputElement): boolean { const k = el.dataset.fuel; if (!k) return false; void t.act('fuelSet', k, el.type === 'checkbox' ? el.checked : Number(el.value)).then(() => { el.blur(); t.draw(); }); return true; },
  };
}
