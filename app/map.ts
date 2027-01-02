/** The world map: land, airports, routes and moving aircraft, drawn on one canvas. */
import type { World } from '../src/sim/world-types.ts';

export type Shape = { c: string; r: number[][] };
const W = 1024, rad = Math.PI / 180;
const X = (lon: number) => (lon + 180) / 360 * W;
const Y = (lat: number) => { const s = Math.sin(Math.max(-84, Math.min(84, lat)) * rad); return W / 2 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) * W; };

interface Line { x: Float32Array; y: Float32Array }
interface Flight { line: Line; first: number; every: number; time: number; mine: boolean; leg: number }

export class WorldMap {
  readonly el: HTMLCanvasElement; private g: CanvasRenderingContext2D; private still = document.createElement('canvas');
  private world: World; private land = new Path2D(); private home = new Map<string, Path2D>();
  private px: Float32Array; private py: Float32Array;
  /** Centre of the view, and screen pixels for each map unit. */
  private cx = X(78); private cy = Y(20); private k = 1; private w = 0; private h = 0; private dpr = 1;
  private lines = new Map<number, Line>(); private flights: Flight[] = []; private others = new Path2D(); private foes = new Path2D(); /** The rival, whose routes are dotted. */ foe = -1; private otherKeys: number[] = []; private mineKeys = new Map<number, number>(); private picked = new Map<number, number>();
  private pax: ArrayLike<number> = []; private mineAp = new Set<number>(); private dirty = true; private colors: Record<string, string> = {};
  /** Clock for the moving aircraft, in days. */
  private t = 0.3; pace = 0; showOthers = true; /** Stops drawing while a page covers the map. */ off = false; base = -1; chosen = -1; from = -1; country = '';
  /** When set, airports are coloured in five steps, 1 to 5. 0 leaves one grey. */
  tint: ((i: number) => number) | null = null;
  onAirport: (i: number) => void = () => {}; onRoute: (key: number) => void = () => {}; onNothing: () => void = () => {}; onPlane: (leg: number, n: number) => void = () => {}; private shown: [number, number, number, number][] = [];
  /** A route being planned: its ends, or -1 while one is still to be picked. */
  private ends: [number, number] | null = null; private mouse: [number, number] | null = null; private over = -1; private stir = false; private most = 1e6; private back: CanvasPattern | null = null; private grid = new Path2D();

  constructor(el: HTMLCanvasElement, world: World, shapes: Shape[]) {
    this.el = el; this.g = el.getContext('2d')!; this.world = world;
    for (const s of shapes) {
      const p = new Path2D();
      for (const r of s.r) { let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; if (i) p.lineTo(X(x / 100), Y(y / 100)); else p.moveTo(X(x / 100), Y(y / 100)); } p.closePath(); }
      this.land.addPath(p); this.home.set(s.c, p);
    }
    for (let lon = -180; lon < 180; lon += 15) { this.grid.moveTo(X(lon), 0); this.grid.lineTo(X(lon), W); } for (let lat = -75; lat <= 75; lat += 15) { this.grid.moveTo(0, Y(lat)); this.grid.lineTo(W, Y(lat)); }
    this.px = Float32Array.from(world.airports, a => X(a.lon)); this.py = Float32Array.from(world.airports, a => Y(a.lat));
    this.gestures(); new ResizeObserver(() => this.resize()).observe(el); this.resize(); this.paint();
    let last = performance.now(); const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const frame = (now: number) => { const dt = Math.min(100, now - last); last = now; if (this.pace && !calm.matches) this.t += dt * this.pace; if (!document.hidden && !this.off && (this.dirty || this.stir || this.pace)) this.draw(); requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  }
  paint() { const probe = document.createElement('i'); document.body.append(probe); this.back = null; const read = (n: string) => { probe.style.color = `var(--${n})`; return getComputedStyle(probe).color; }; for (const n of ['sea', 'land', 'edge', 'coast', 'homeland', 'faint', 'mine', 'loss', 'dot', 'ink', 'halo', 'pick', 's1', 's2', 's3', 's4', 's5']) this.colors[n] = read(n); probe.remove(); this.dirty = true; }
  private resize() { const r = this.el.getBoundingClientRect(); this.dpr = Math.min(2, devicePixelRatio || 1); this.w = r.width; this.h = r.height; for (const c of [this.el, this.still]) { c.width = Math.max(1, r.width * this.dpr); c.height = Math.max(1, r.height * this.dpr); } if (this.k === 1) this.k = Math.max(r.width / W, r.height / W) * 1.6; this.bound(); }
  private bound() { const least = Math.max(this.h / W, this.w / W * 0.9); this.k = Math.max(least, Math.min(90, this.k)); this.cx = ((this.cx % W) + W) % W; const half = this.h / 2 / this.k; this.cy = Math.max(Math.min(half, W / 2), Math.min(Math.max(W - half, W / 2), this.cy)); this.dirty = true; }
  look(airport: number, zoom = 5, exact = false) { this.cx = this.px[airport]; this.cy = this.py[airport]; this.k = exact ? zoom : Math.max(this.k, zoom); this.bound(); }
  zoom(f: number, x = this.w / 2, y = this.h / 2) { const mx = this.cx + (x - this.w / 2) / this.k, my = this.cy + (y - this.h / 2) / this.k; this.k *= f; this.bound(); this.cx = mx - (x - this.w / 2) / this.k; this.cy = my - (y - this.h / 2) / this.k; this.bound(); }
  redraw() { this.dirty = true; }
  /** The whole world. */
  wide() { this.cx = X(40); this.cy = Y(25); this.k = 0.01; this.bound(); this.k = Math.max(this.k, this.w / W * 0.98); this.bound(); }
  /** Shows two airports together, or one of them up close. */
  frame(a: number, b = -1) { if (b < 0) return this.look(a, 5); let x0 = this.px[a], x1 = this.px[b]; if (Math.abs(x0 - x1) > W / 2) { if (x0 < x1) x0 += W; else x1 += W; } this.cx = (x0 + x1) / 2; this.cy = (this.py[a] + this.py[b]) / 2; this.k = Math.min(30, 0.55 * this.w / Math.max(4, Math.abs(x0 - x1)), 0.55 * this.h / Math.max(4, Math.abs(this.py[a] - this.py[b]))); this.bound(); }
  /** Draws the route being planned. */
  plan(a: number, b: number, open = true) { this.ends = open ? [a, b] : null; this.from = a; this.chosen = b; this.dirty = true; }

  /** The shortest path over the globe between two airports, as map points that may run past the date line. */
  private line(a: number, b: number): Line {
    const n = this.world.airports.length, key = a * n + b; let l = this.lines.get(key); if (l) return l;
    const A = this.world.airports[a], B = this.world.airports[b], v = (p: { lat: number; lon: number }) => [Math.cos(p.lat * rad) * Math.cos(p.lon * rad), Math.cos(p.lat * rad) * Math.sin(p.lon * rad), Math.sin(p.lat * rad)], p = v(A), q = v(B);
    const d = Math.acos(Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))) || 1e-6, m = Math.max(2, Math.ceil(d / 0.06)); l = { x: new Float32Array(m + 1), y: new Float32Array(m + 1) }; let was = A.lon;
    for (let i = 0; i <= m; i++) { const f = i / m, s = Math.sin((1 - f) * d) / Math.sin(d), t = Math.sin(f * d) / Math.sin(d), x = s * p[0] + t * q[0], y = s * p[1] + t * q[1], z = s * p[2] + t * q[2]; let lon = Math.atan2(y, x) / rad; while (lon - was > 180) lon -= 360; while (lon - was < -180) lon += 360; was = lon; l.x[i] = X(lon); l.y[i] = Y(Math.atan2(z, Math.hypot(x, y)) / rad); }
    this.lines.set(key, l); return l;
  }
  private trace(p: Path2D | CanvasRenderingContext2D, l: Line) { p.moveTo(l.x[0], l.y[0]); for (let i = 1; i < l.x.length; i++) p.lineTo(l.x[i], l.y[i]); }

  /** Takes the timetable: seven numbers a leg. `mine` maps my airport pairs to a profit. */
  timetable(legs: Int32Array, me: number, mine: Map<number, number>, pax: ArrayLike<number>) {
    const n = this.world.airports.length; this.flights = []; this.others = new Path2D(); this.foes = new Path2D(); this.mineKeys = mine; this.pax = pax; this.most = 1e5; for (let i = 0; i < pax.length; i++) this.most = Math.max(this.most, pax[i]); this.mineAp.clear(); if (this.base >= 0) this.mineAp.add(this.base); const seen = new Set<number>();
    for (const k of mine.keys()) { this.mineAp.add(Math.floor(k / n)); this.mineAp.add(k % n); }
    for (let i = 0; i < legs.length; i += 7) {
      const al = legs[i + 1], a = Math.min(legs[i + 2], legs[i + 3]), b = Math.max(legs[i + 2], legs[i + 3]), own = al === me, key = a * n + b, l = this.line(a, b), every = 7 / Math.max(1, legs[i + 5]);
      if (!own && !seen.has(key)) { seen.add(key); this.trace(this.others, l); }
      if (al === this.foe) this.trace(this.foes, l);
      const first = (legs[i] * 0.618) % every, time = legs[i + 6] / 1440; this.flights.push({ line: l, first, every, time, mine: own, leg: legs[i] }, { line: this.line(b, a), first: (first + time * 1.3) % every, every, time, mine: own, leg: legs[i] });
    }
    this.otherKeys = [...seen]; this.dirty = true;
  }
  /** Shows another airline's or airport's routes. Empty clears it. */
  highlight(legs: Int32Array | null, test: (al: number, a: number, b: number) => boolean) {
    this.picked.clear(); const n = this.world.airports.length; if (legs) for (let i = 0; i < legs.length; i += 7) if (test(legs[i + 1], legs[i + 2], legs[i + 3])) this.picked.set(Math.min(legs[i + 2], legs[i + 3]) * n + Math.max(legs[i + 2], legs[i + 3]), 1); this.dirty = true;
  }

  private size(i: number) { return 1.5 + Math.sqrt((this.pax[i] ?? 0) / this.most) * 6; }
  private showing(i: number) { const a = this.world.airports[i]; void a; const big = this.pax[i] ?? 0; return !!this.tint && big * this.k > 3e5 || this.mineAp.has(i) || i === this.chosen || i === this.from || big * this.k > this.most * 0.06 || this.k > 7; }
  private view(g: CanvasRenderingContext2D, copy: number) { const s = this.k * this.dpr; g.setTransform(s, 0, 0, s, this.w / 2 * this.dpr - (this.cx - copy * W) * s, this.h / 2 * this.dpr - this.cy * s); }
  private copies() { const half = this.w / 2 / this.k, out: number[] = []; for (let c = -1; c <= 1; c++) if (c * W < this.cx + half + 60 && (c + 1) * W > this.cx - half - 60) out.push(c); return out; }
  /** Fine slanted lines that mark the player's own country. */
  private hatch(g: CanvasRenderingContext2D) { const n = Math.round(7 * this.dpr), p = document.createElement('canvas'); p.width = p.height = n; const q = p.getContext('2d')!; q.strokeStyle = this.colors.edge; q.lineWidth = this.dpr * 0.8; q.beginPath(); for (const d of [-n, 0, n]) { q.moveTo(d - 1, n + 1); q.lineTo(d + n + 1, -1); } q.stroke(); return g.createPattern(p, 'repeat')!; }
  /** Everything that does not move. */
  private ground() {
    const g = this.still.getContext('2d')!, c = this.colors, n = this.world.airports.length; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = c.sea; g.fillRect(0, 0, this.still.width, this.still.height); g.lineJoin = 'round'; g.lineCap = 'round';
    for (const copy of this.copies()) {
      this.view(g, copy); g.strokeStyle = c.edge; g.lineWidth = 0.5 / this.k; g.stroke(this.grid); g.fillStyle = c.land; g.fill(this.land, 'evenodd'); const h = this.home.get(this.country); if (h) { g.save(); g.clip(h, 'evenodd'); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = this.back ??= this.hatch(g); g.fillRect(0, 0, this.still.width, this.still.height); g.restore(); }
      g.strokeStyle = c.coast; g.lineWidth = 0.8 / this.k; g.stroke(this.land);
      if (this.showOthers) { g.strokeStyle = c.faint; g.lineWidth = 0.6 / this.k; g.globalAlpha = Math.max(0.1, Math.min(0.5, 260 / Math.max(300, this.otherKeys.length) * Math.sqrt(this.k))); g.stroke(this.others); g.globalAlpha = 1; }
      if (this.foe >= 0) { g.strokeStyle = c.mine; g.lineWidth = 1.5 / this.k; g.setLineDash([1.5 / this.k, 4 / this.k]); g.stroke(this.foes); g.setLineDash([]); }
      if (this.picked.size) { g.strokeStyle = c.pick; g.lineWidth = 1.6 / this.k; g.beginPath(); for (const k of this.picked.keys()) this.trace(g, this.line(Math.floor(k / n), k % n)); g.stroke(); }
      for (const good of [true, false]) { g.strokeStyle = good ? c.mine : c.loss; g.lineWidth = 2.4 / this.k; g.setLineDash(good ? [] : [6 / this.k, 5 / this.k]); g.beginPath(); for (const [k, p] of this.mineKeys) if (p >= 0 === good) this.trace(g, this.line(Math.floor(k / n), k % n)); g.stroke(); } g.setLineDash([]);
    }
    // Airports and their names are drawn in screen pixels, biggest first, and names never overlap.
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); const taken: [number, number, number, number][] = [], rank = (i: number) => (i === this.chosen || i === this.from ? 1e12 : this.mineAp.has(i) ? 1e10 : 0) + (this.pax[i] ?? 0);
    const order = this.world.airports.map((_, i) => i).filter(i => this.showing(i)).sort((a, b) => rank(b) - rank(a)); let names = 0; g.textBaseline = 'middle';
    for (const i of order) for (const copy of this.copies()) {
      const x = (this.px[i] + copy * W - this.cx) * this.k + this.w / 2, y = (this.py[i] - this.cy) * this.k + this.h / 2; if (x < -20 || y < -20 || x > this.w + 20 || y > this.h + 20) continue;
      const own = this.mineAp.has(i), hot = i === this.chosen || i === this.from, r = Math.max(own || hot ? 3.4 : 1.5, Math.min(9, this.size(i) * Math.min(1.5, Math.max(0.9, Math.sqrt(this.k) * 0.6))));
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = this.tint ? this.colors['s' + this.tint(i)] ?? c.land : hot || own ? c.mine : c.land; g.fill(); g.lineWidth = own || hot ? 1.6 : 1.1; g.strokeStyle = c.dot; g.stroke(); if (i === this.base) { g.strokeStyle = c.ink; g.lineWidth = 1.5; g.strokeRect(x - r - 4, y - r - 4, r * 2 + 8, r * 2 + 8); } if (hot) { g.beginPath(); g.arc(x, y, r + 5, 0, 7); g.strokeStyle = c.pick; g.lineWidth = 2; g.stroke(); }
      if (names > 70 || !(hot || own || (this.pax[i] ?? 0) * this.k > this.most * 0.75 || this.k > 14)) continue;
      const city = this.world.cities[this.world.airports[i].city], text = city.airports.length > 1 ? `${city.name} ${this.world.airports[i].iata}` : city.name; g.font = `${own || hot ? 600 : 500} ${own || hot ? 13 : 12}px ${getComputedStyle(document.body).fontFamily}`;
      const tw = g.measureText(text).width, box: [number, number, number, number] = [x + r + 4, y - 8, x + r + 6 + tw, y + 8]; if (!hot && taken.some(q => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1])) continue; taken.push(box); names++;
      g.lineWidth = 3; g.strokeStyle = c.halo; g.strokeText(text, box[0], y); g.fillStyle = c.ink; g.fillText(text, box[0], y);
    }
  }
  private draw() {
    if (this.dirty) { this.ground(); this.dirty = false; } this.stir = false; const g = this.g, c = this.colors; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.still, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); const cs = this.copies(), t = this.t; this.shown = [];
    for (const own of [false, true]) {
      if (!own && !this.showOthers) continue; g.fillStyle = own ? c.mine : c.faint; g.globalAlpha = own ? 1 : 0.75;
      for (const f of this.flights) {
        if (f.mine !== own) continue; const l = f.line, m = l.x.length - 1;
        for (let since = (((t - f.first) % f.every) + f.every) % f.every; since < f.time; since += f.every) {
          const at = since / f.time * m, i = Math.min(m - 1, Math.floor(at)), q = at - i, ux = l.x[i] + (l.x[i + 1] - l.x[i]) * q, uy = l.y[i] + (l.y[i + 1] - l.y[i]) * q;
          for (const copy of cs) {
            const x = (ux + copy * W - this.cx) * this.k + this.w / 2, y = (uy - this.cy) * this.k + this.h / 2; if (x < -8 || y < -8 || x > this.w + 8 || y > this.h + 8) continue;
            if (!own) { g.fillRect(x - 1, y - 1, 2, 2); continue; } this.shown.push([x, y, f.leg, Math.round((t - since - f.first) / f.every)]); this.plane(g, x, y, Math.atan2(l.y[i + 1] - l.y[i], l.x[i + 1] - l.x[i]));
          }
        }
      }
    } g.globalAlpha = 1; if (this.ends) this.drawPlan(g, this.ends);
  }
  /** The line being planned, from its first city to the second one or to the pointer. */
  private drawPlan(g: CanvasRenderingContext2D, [a, b]: [number, number]) {
    const c = this.colors, to = b >= 0 ? b : this.over !== a ? this.over : -1, at = (ux: number, uy: number, copy: number): [number, number] => [(ux + copy * W - this.cx) * this.k + this.w / 2, (uy - this.cy) * this.k + this.h / 2]; if (a < 0) return;
    g.lineWidth = 2.6; g.strokeStyle = c.ink; g.setLineDash(b >= 0 ? [] : [7, 6]); let tip: [number, number] | null = null;
    for (const copy of this.copies()) { g.beginPath(); if (to >= 0) { const l = this.line(a, to); for (let i = 0; i < l.x.length; i++) { const [x, y] = at(l.x[i], l.y[i], copy); if (i) g.lineTo(x, y); else g.moveTo(x, y); } const m = Math.floor(l.x.length / 2), p = at(l.x[m], l.y[m], copy); if (!tip || p[0] > 0 && p[0] < this.w) tip = p; } else if (this.mouse) { const [x, y] = at(this.px[a], this.py[a], copy); if (x > -50 && x < this.w + 50) { g.moveTo(x, y); g.lineTo(...this.mouse); } } g.stroke(); } g.setLineDash([]);
    if (to < 0 || !tip) return; const A = this.world.airports[a], B = this.world.airports[to], h = Math.sin((B.lat - A.lat) * rad / 2) ** 2 + Math.cos(A.lat * rad) * Math.cos(B.lat * rad) * Math.sin((B.lon - A.lon) * rad / 2) ** 2, text = `${B.iata}  ${Math.round(12742 * Math.asin(Math.sqrt(h))).toLocaleString('en-US')} km`; g.font = `700 13px ${getComputedStyle(document.body).fontFamily}`; g.textBaseline = 'middle'; const w = g.measureText(text).width; g.fillStyle = c.ink; g.fillRect(tip[0] - w / 2 - 8, tip[1] - 12, w + 16, 24); g.fillStyle = c.halo; g.fillText(text, tip[0] - w / 2, tip[1] + 1);
  }
  private static icon = new Path2D('M8 0 C8 .8 7 1.1 5.6 1.1 L2.4 1.1 L-1.6 7 L-3.2 7 L-1.3 1.1 L-4.6 .9 L-6 2.8 L-7.2 2.8 L-6.4 0 L-7.2 -2.8 L-6 -2.8 L-4.6 -.9 L-1.3 -1.1 L-3.2 -7 L-1.6 -7 L2.4 -1.1 L5.6 -1.1 C7 -1.1 8 -.8 8 0Z');
  private plane(g: CanvasRenderingContext2D, x: number, y: number, turn: number) { const s = Math.min(1.25, 0.62 + this.k * 0.05); g.save(); g.translate(x, y); g.rotate(turn); g.scale(s, s); g.strokeStyle = this.colors.halo; g.lineWidth = 2; g.stroke(WorldMap.icon); g.fill(WorldMap.icon); g.restore(); }

  // ---------- touching the map ----------
  private near(x: number, y: number) { let best = -1, d = 16; for (let i = 0; i < this.px.length; i++) { if (!this.showing(i)) continue; for (const c of this.copies()) { const e = Math.hypot((this.px[i] + c * W - this.cx) * this.k + this.w / 2 - x, (this.py[i] - this.cy) * this.k + this.h / 2 - y) - this.size(i) * 0.5; if (e < d) { d = e; best = i; } } } return best; }
  private hit(x: number, y: number) {
    if (this.ends) { const i = this.near(x, y); if (i >= 0) this.onAirport(i); return; }
    const p = this.shown.map(q => [Math.hypot(q[0] - x, q[1] - y), q] as const).sort((a, b) => a[0] - b[0])[0]; if (p && p[0] < 11) return this.onPlane(p[1][2], Math.abs(p[1][3]));
    const best = this.near(x, y); if (best >= 0) return this.onAirport(best);
    const n = this.world.airports.length; let key = -1, near = 8; for (const k of this.mineKeys.keys()) { const l = this.line(Math.floor(k / n), k % n); for (const c of this.copies()) for (let i = 1; i < l.x.length; i++) { const ax = (l.x[i - 1] + c * W - this.cx) * this.k + this.w / 2, ay = (l.y[i - 1] - this.cy) * this.k + this.h / 2, bx = (l.x[i] + c * W - this.cx) * this.k + this.w / 2, by = (l.y[i] - this.cy) * this.k + this.h / 2, q = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1))), e = Math.hypot(ax + (bx - ax) * q - x, ay + (by - ay) * q - y); if (e < near) { near = e; key = k; } } }
    if (key >= 0) this.onRoute(key); else this.onNothing();
  }
  private gestures() {
    const at = new Map<number, [number, number]>(); let moved = 0, slack = 4; const el = this.el, pos = (e: MouseEvent): [number, number] => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); at.set(e.pointerId, pos(e)); if (at.size === 1) { moved = 0; slack = e.pointerType === 'mouse' ? 4 : 12; } });
    el.addEventListener('pointermove', e => {
      if (!at.size) { this.mouse = pos(e); const i = this.near(...this.mouse); if (i !== this.over) { this.over = i; el.style.cursor = i >= 0 ? 'pointer' : ''; } if (this.ends) this.stir = true; }
      const was = at.get(e.pointerId); if (!was) return; const now = pos(e), other = [...at].find(([id]) => id !== e.pointerId)?.[1];
      if (other) { this.zoom(Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1])), other[0], other[1]); moved = 99; }
      else { const dx = now[0] - was[0], dy = now[1] - was[1]; moved += Math.abs(dx) + Math.abs(dy); if (moved > slack) { this.cx -= dx / this.k; this.cy -= dy / this.k; this.bound(); } } at.set(e.pointerId, now);
    });
    const up = (e: PointerEvent) => { if (at.delete(e.pointerId) && !at.size && moved <= slack && e.type === 'pointerup') this.hit(...pos(e)); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), ...pos(e)); }, { passive: false });
    el.addEventListener('keydown', e => { const s = 60 / this.k, m: Record<string, () => void> = { ArrowLeft: () => this.cx -= s, ArrowRight: () => this.cx += s, ArrowUp: () => this.cy -= s, ArrowDown: () => this.cy += s, '+': () => this.zoom(1.3), '=': () => this.zoom(1.3), '-': () => this.zoom(1 / 1.3) }; if (m[e.key]) { e.preventDefault(); m[e.key](); this.bound(); } });
  }
}
