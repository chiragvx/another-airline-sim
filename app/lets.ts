/** Renting aircraft out to other airlines: the list under Fleet, and the terms. */
import { cash, html, pct, plural, put, Raw } from './ui.ts';
import type { LetQuote, LetRow } from './protocol.ts';
import type { Tools } from './service.ts';
import { LT, type Terms } from '../src/sim/lets.ts';

export function letsPage(t: Tools) {
  const plane = (i: number) => t.world.aircraft[i].name, sel = (v: boolean) => v ? new Raw('selected') : '', on = (v: boolean) => v ? new Raw('checked') : '', level = (x: number) => Math.abs(x - 1) < 0.005 ? 'the market price' : `${pct(Math.abs(x - 1))} ${x > 1 ? 'over' : 'under'} the market price`, last: Terms = { ask: 1, years: 3, raise: 0.02, dep: 3, safe: false, again: true };
  const aircraft = (n: number) => n === 1 ? '1 aircraft' : `${n} aircraft`, row = (x: LetRow) => html`<li><button data-do="let" data-id="${x.id}" data-key="lt${x.id}"><span class="w"><b>${x.name || x.reg}</b><span class="s">${plane(x.type)}, ${x.to ? `with ${x.to}, ${plural(x.left, 'month')} left` : `on offer at ${level(x.ask)}`}</span></span><span class="v"><b>${x.to ? cash(x.rent) : 'No taker yet'}</b><span class="s">${x.to ? `a month, ${cash(x.rent - x.cost, true)} after your cost` : `${cash(x.market * x.ask)} a month`}</span></span></button></li>`;
  async function terms(ids: number[], old: LetRow | null, type: number, most: number) {
    const from: Terms = old ?? last; t.dialog(html`<h2>${old ? 'Change the terms' : 'Rent out aircraft'}</h2><p class="quiet">${plane(type)}${old ? `, ${old.reg}` : ''}. Another airline flies it and pays you rent. You keep paying for it, and you get it back at the end.</p>
      ${!old && most > 1 ? html`<label for="l-n">How many: <output id="l-no"></output><input type="range" id="l-n" min="1" max="${most}" step="1" value="1"></label>` : ''}
      <label for="l-a">Rent you ask: <output id="l-ao"></output><input type="range" id="l-a" min="${LT.ask[0]}" max="${LT.ask[1]}" step="0.01" value="${from.ask}"></label>
      <label for="l-r">Rent rises every year by: <output id="l-ro"></output><input type="range" id="l-r" min="0" max="${LT.raise}" step="0.005" value="${from.raise}"></label>
      <div class="three"><label for="l-y">For how long<select id="l-y">${LT.years.map(y => html`<option value="${y}" ${sel(y === from.years)}>${plural(y, 'year')}</option>`)}</select></label><label for="l-d">Deposit, in rent<select id="l-d">${LT.deps.map(d => html`<option value="${d}" ${sel(d === from.dep)}>${d ? plural(d, 'month') : 'None'}</option>`)}</select></label></div>
      <label class="tick"><input type="checkbox" id="l-s" ${on(from.safe)}><span>Only to airlines in good health<span class="s">Airlines short of cash pay up to 8% more. If one closes you keep the deposit and get the aircraft back, but fetching it costs two months of rent.</span></span></label>
      <label class="tick"><input type="checkbox" id="l-g" ${on(from.again)}><span>Offer it again when the rental ends<span class="s">The renter may also stay, at the price you ask then.</span></span></label>
      <div id="l-out" class="note"></div><div class="row"><button class="main" id="l-go">${old ? 'Save the terms' : 'Put on offer'}</button>${old ? html`<button id="l-off">Take off the market</button>` : ''}</div>`);
    const q = (id: string) => t.dlg.querySelector<HTMLInputElement>('#' + id)!, read = (): Terms => ({ ask: Number(q('l-a').value), years: Number(q('l-y').value), raise: Number(q('l-r').value), dep: Number(q('l-d').value), safe: q('l-s').checked, again: q('l-g').checked }), count = () => q('l-n') ? Number(q('l-n').value) : 1; let turn = 0, base = 0;
    const words = () => { const x = read(); if (q('l-n')) q('l-no').textContent = String(count()); q('l-ao').textContent = base ? `${cash(base * x.ask)} a month, ${level(x.ask)}` : level(x.ask); q('l-ro').textContent = pct(x.raise); };
    const look = async () => {
      words(); const me = ++turn, x = read(), a = await t.ask<LetQuote | null>('letQuote', ids[0], x), out = t.dlg.querySelector('#l-out'); if (!out || !a || me !== turn) return; base = a.market; words(); const yes = a.takers.filter(k => k.yes), best = a.takers[0], left = a.market * x.ask - a.cost, near = a.takers.filter(k => k.most > 0.5).slice(0, 5);
      put(out, html`<p>The market price for its age is <b>${cash(a.market)}</b> a month. It costs you ${cash(a.cost)} a month in ${a.owned ? 'wear' : 'rent to its leasing company'}, so you would be <b class="${left < 0 ? 'down' : 'up'}">${cash(left, true)}</b> a month on each.</p>
        <p>${yes.length ? html`<b>${plural(yes.length, 'airline')}</b> would take ${yes.length === 1 ? 'one' : 'them'} at this price today.` : best && best.most >= LT.ask[0] ? html`<b>Nobody</b> would pay this today. The most anyone would pay is ${cash(a.market * best.most)}.` : t.me().months ? html`<b>Nobody</b> wants one today. That can change every month.` : 'Other airlines have not made their plans yet. Look again after your first month.'}</p>${near.length ? html`<ul class="mini">${near.map(k => html`<li><span>${k.name}, ${t.country.get(k.country)}${k.risky ? ', short of cash' : ''}</span><span class="${k.yes ? 'up' : 'down'}">up to ${cash(a.market * k.most)}</span></li>`)}</ul>` : ''}<p class="quiet">Airlines decide on the first of each month.</p>`);
    };
    t.dlg.oninput = () => void look(); await look();
    q('l-go').onclick = async () => { const x = read(); if (await t.act('offerPlanes', old ? [old.id] : ids.slice(0, count()), x)) { Object.assign(last, x); t.dlg.close(); t.toast(old ? 'Terms saved.' : 'On offer. Airlines look on the first of the month.'); t.draw(); } };
    if (old) q('l-off').onclick = async () => { if (await t.act('withdraw', old.id)) { t.dlg.close(); t.toast('It is off the market and free to fly for you.'); t.draw(); } };
  }
  async function away(x: LetRow) {
    t.dialog(html`<h2>${x.name || x.reg}</h2><p class="quiet">${plane(x.type)}, ${x.owned ? 'owned by you' : 'leased by you'}, built ${Math.floor(x.built)}</p><p><b>${x.to}</b> flies it until the rental ends in ${plural(x.left, 'month')}.</p>
      <dl class="figs"><div><dt>Rent you get</dt><dd>${cash(x.rent)}<span class="s">a month${x.raise ? `, up ${pct(x.raise)} a year` : ''}</span></dd></div><div><dt>It costs you</dt><dd>${cash(x.cost)}<span class="s">a month</span></dd></div><div><dt>Rent so far</dt><dd>${cash(x.paid)}</dd></div><div><dt>Deposit you hold</dt><dd>${cash(x.held)}</dd></div></dl>
      <p class="quiet">The market price today is ${cash(x.market)} a month. ${x.again ? `When the rental ends you ask ${level(x.ask)}, and the renter may stay.` : 'It comes home when the rental ends.'}</p><div class="row">${x.again ? html`<button id="l-next">Bring it home at the end</button>` : html`<button id="l-next">Offer it again at the end</button>`}<button class="danger" id="l-back">Take it back now for ${cash(x.fee)}</button></div><p class="quiet">Taking it back also returns the deposit.</p>`); t.dlg.oninput = null; const b = (id: string) => t.dlg.querySelector<HTMLButtonElement>('#' + id)!;
    b('l-next').onclick = async () => { if (await t.act('offerPlanes', [x.id], { ...x, again: !x.again })) { t.dlg.close(); t.draw(); } }; b('l-back').onclick = async () => { if (await t.act('recall', x.id)) { t.dlg.close(); t.toast('It is home and ready to fly.'); t.draw(); } };
  }
  return {
    view(): Raw | string {
      const m = t.me(), L = m.lets, out = L.filter(x => x.to), free = m.planes.some(p => p.idle && !L.some(x => x.id === p.id)); if (!L.length && !free) return '';
      return html`<section class="type"><h3>Renting out</h3><p class="quiet">${out.length ? html`${aircraft(out.length)} rented out for ${cash(out.reduce((n, x) => n + x.rent, 0))} a month. That is ${cash(out.reduce((n, x) => n + x.rent - x.cost, 0), true)} a month after what they cost you.` : L.length ? 'Nobody has taken one yet. Airlines look on the first of each month.' : 'Other airlines will pay rent for aircraft you do not need, also for ones you lease yourself.'}</p>${L.length ? html`<ul class="ranks planes">${L.slice().sort((a, b) => Number(!!b.to) - Number(!!a.to) || b.rent - a.rent).map(row)}</ul>` : ''}${free ? html`<div class="row"><button data-do="letNew" data-key="ln">Rent out an idle aircraft</button></div>` : ''}</section>`;
    },
    /** Terms for one aircraft, for all idle ones of a type, or a choice of type first. */
    async open(id = -1, type = -1) {
      const m = t.me(), x = m.lets.find(x => x.id === id); if (x) return x.to ? away(x) : terms([x.id], x, x.type, 1); if (id >= 0) { const p = m.planes.find(p => p.id === id); return p && terms([id], null, p.type, 1); }
      const idle = new Map<number, number[]>(); for (const p of m.planes) if (p.idle && !m.lets.some(x => x.id === p.id)) (idle.get(p.type) ?? idle.set(p.type, []).get(p.type)!).push(p.id); const one = type >= 0 ? type : idle.size === 1 ? [...idle.keys()][0] : -1; if (one >= 0) return terms(idle.get(one) ?? [], null, one, idle.get(one)?.length ?? 0);
      t.dialog(html`<h2>Which aircraft?</h2><div class="stackb">${[...idle].map(([k, v]) => html`<button data-t="${k}"><b>${plane(k)}</b><span class="s">${v.length} idle</span></button>`)}</div>`); t.dlg.oninput = null; t.dlg.querySelectorAll<HTMLButtonElement>('[data-t]').forEach(b => b.onclick = () => void this.open(-1, Number(b.dataset.t)));
    },
  };
}
