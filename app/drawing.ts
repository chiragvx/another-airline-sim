/** Line drawings of aircraft, made from their size and engines. They are sketches, not blueprints. */
import type { AircraftData } from '../src/sim/world-types.ts';
import { Raw } from './ui.ts';

const FOUR = ['DC6B', 'DC7C', 'L1049', 'VISC', 'L188', 'IL18', 'COMET', 'B707', 'DC8', 'B720', 'VC10', 'IL62', 'B741', 'B146', 'B744', 'A343', 'A388'], THREE = ['TRID', 'B727', 'B722', 'TU154', 'DC10', 'L1011', 'MD11'];
/** Types with their engines at the back of the body. */
const REAR = ['CARAV', 'TRID', 'B727', 'B722', 'VC10', 'BAC11', 'DC93', 'F28', 'TU134', 'TU154', 'IL62', 'MD80', 'F100', 'CRJ2', 'CRJ9'];
export const engines = (t: AircraftData) => { const id = t.from ?? t.id; return FOUR.includes(id) ? 4 : THREE.includes(id) ? 3 : 2; };
/** Seen from above, nose to the left. */
export function sketch(t: AircraftData): Raw {
  const id = t.from ?? t.id, prop = t.cls === 'P' || t.cls === 'T', n = engines(t), rear = REAR.includes(id), seats = t.seats, L = 150 + Math.min(1, seats / 450) * 190, r = 6 + Math.min(1, seats / 450) * 9, W = prop ? L * 0.56 : L * 0.5, sweep = prop ? 5 : L * 0.2, x0 = 200 - L / 2, x1 = 200 + L / 2, cy = 110, root = x0 + L * 0.38, chord = L * (prop ? 0.14 : 0.2), tip = chord * 0.34, f = (v: number) => v.toFixed(1);
  const both = (d: (s: number) => string) => d(1) + d(-1), out: string[] = [];
  out.push(`<path d="M${f(x0)} ${cy}C${f(x0 + 2)} ${f(cy - r * 0.7)} ${f(x0 + r * 1.6)} ${f(cy - r)} ${f(x0 + r * 2.6)} ${f(cy - r)}L${f(x1 - L * 0.2)} ${f(cy - r)}L${f(x1)} ${f(cy - 1.5)}L${f(x1)} ${f(cy + 1.5)}L${f(x1 - L * 0.2)} ${f(cy + r)}L${f(x0 + r * 2.6)} ${f(cy + r)}C${f(x0 + r * 1.6)} ${f(cy + r)} ${f(x0 + 2)} ${f(cy + r * 0.7)} ${f(x0)} ${cy}Z"/>`);
  out.push(both(s => `<path d="M${f(root)} ${f(cy + s * r)}L${f(root + sweep)} ${f(cy + s * W / 2)}L${f(root + sweep + tip)} ${f(cy + s * W / 2)}L${f(root + chord + (prop ? 0 : chord * 0.15))} ${f(cy + s * r)}"/>`));
  const tr = x1 - L * 0.13, tw = W * 0.2; out.push(both(s => `<path d="M${f(tr)} ${f(cy + s * r * 0.55)}L${f(tr + sweep * 0.5)} ${f(cy + s * tw)}L${f(tr + sweep * 0.5 + tip * 0.8)} ${f(cy + s * tw)}L${f(tr + chord * 0.6)} ${f(cy + s * r * 0.35)}"/>`), `<path d="M${f(x1 - L * 0.12)} ${cy}L${f(x1 + 3)} ${cy}"/>`);
  const pod = (x: number, y: number, l: number, h: number) => `<rect x="${f(x)}" y="${f(y - h / 2)}" width="${f(l)}" height="${f(h)}" rx="2"/>`, el = L * 0.075, eh = r * 0.75;
  if (rear) out.push(both(s => Array.from({ length: n === 4 ? 2 : 1 }, (_, i) => pod(x1 - L * 0.27, cy + s * (r + eh * (0.7 + i * 1.05)), el, eh)).join('')));
  else { const at = n === 4 ? [0.36, 0.64] : [n === 3 ? 0.36 : prop ? 0.34 : 0.38]; out.push(both(s => at.map(q => { const y = cy + s * (W / 2 * q), x = root + sweep * ((W / 2 * q - r) / (W / 2 - r)); return pod(x - el * 0.75, y, el, eh) + (prop ? `<path d="M${f(x - el * 0.75 - 1.5)} ${f(y - r * 1.15)}V${f(y + r * 1.15)}"/>` : ''); }).join(''))); }
  if (n === 3) out.push(pod(x1 - L * 0.1, cy, el, eh));
  // Windows, or a cargo door.
  out.push(t.freight ? `<rect x="${f(x0 + r * 3.4)}" y="${f(cy - r + 2)}" width="${f(L * 0.09)}" height="${f(r * 2 - 4)}"/>` : `<path class="dash" d="M${f(x0 + r * 2.8)} ${f(cy - r + 3)}H${f(x1 - L * 0.24)}M${f(x0 + r * 2.8)} ${f(cy + r - 3)}H${f(x1 - L * 0.24)}"/>`, `<path d="M${f(x0 + r * 1.1)} ${f(cy - r * 0.55)}V${f(cy + r * 0.55)}"/>`);
  return new Raw(`<svg class="sketch" viewBox="0 0 400 220" role="img" aria-label="Sketch of the aircraft from above"><path class="guide" d="M10 ${cy}H390M200 6V214"/>${out.join('')}</svg>`);
}
