import type { Sim } from './sim.ts';
import type { Airline } from './state.ts';
export type Board = 'value' | 'largest' | 'profitable' | 'rising' | 'trusted';
const last = (h: number[], n = 12) => h.slice(-n).reduce((a, b) => a + b, 0);
/** Leaderboards of active airlines. */
export function board(s: Sim, which: Board, n = 10): { airline: Airline; score: number }[] {
  const f: Record<Board, (a: Airline) => number> = {
    value: a => a.value, largest: a => last(a.rpk),
    profitable: a => last(a.revenue) > 5e7 && a.op.length >= 12 ? last(a.op) / last(a.revenue) : -9,
    rising: a => a.valueHist.length > 36 ? a.value - a.valueHist[0] : -Infinity,
    trusted: a => a.years.length ? a.safety * 0.5 + a.punctual * 0.3 + a.image * 0.2 : 0,
  };
  return s.state.airlines.map(airline => ({ airline, score: f[which](airline) })).sort((a, b) => b.score - a.score).slice(0, n);
}
/** Every airline that ever flew, by its highest valuation. */
export function allTime(s: Sim, n = 10) { return [...s.state.airlines.map(a => ({ name: a.name, peak: a.peak, active: true, style: a.style, country: a.country })), ...s.state.closed.map(c => ({ name: c.name, peak: c.peak, active: false, style: c.style, country: c.country }))].sort((a, b) => b.peak - a.peak).slice(0, n); }
