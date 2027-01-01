/** Makes data/map.json from Natural Earth country shapes (public domain), with India's borders as India draws them.
 *  node scripts/build-map.ts <countries.geojson> */
import { readFileSync, writeFileSync } from 'node:fs';

type P = [number, number];
const src = JSON.parse(readFileSync(process.argv[2], 'utf8')), TOL = 0.045, MIN = 0.12;

/** Drops points that lie within TOL degrees of a straight line. */
function thin(p: P[]): P[] {
  const keep = new Uint8Array(p.length), stack: P[] = [[0, p.length - 1]]; keep[0] = keep[p.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop()!; let far = 0, at = -1; const dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1], len = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) { const d = len ? Math.abs((p[i][0] - p[a][0]) * dy - (p[i][1] - p[a][1]) * dx) / len : Math.hypot(p[i][0] - p[a][0], p[i][1] - p[a][1]); if (d > far) { far = d; at = i; } }
    if (far > TOL) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i]);
}
const out: { c: string; r: number[][] }[] = [];
for (const f of src.features) {
  const code = f.properties.ISO_A2_EH ?? f.properties.ISO_A2, polys: P[][][] = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates, rings: number[][] = [];
  if (code === 'AQ') continue;
  for (const poly of polys) for (const ring of poly) {
    let x0 = 999, x1 = -999, y0 = 999, y1 = -999; for (const [x, y] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 - x0 < MIN && y1 - y0 < MIN) continue;
    // Whole hundredths of a degree, each point as a step from the one before.
    const t = thin(ring), flat: number[] = []; let px = 0, py = 0;
    for (const [x, y] of t) { const a = Math.round(x * 100), b = Math.round(y * 100); if (flat.length && a === px && b === py) continue; flat.push(a - px, b - py); px = a; py = b; }
    if (flat.length >= 8) rings.push(flat);
  }
  if (rings.length) out.push({ c: code, r: rings });
}
const text = JSON.stringify(out); writeFileSync(new URL('../data/map.json', import.meta.url), text);
console.log(`${out.length} countries, ${(text.length / 1024).toFixed(0)} KB`);
