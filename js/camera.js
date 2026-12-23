// Turns the rat's path into camera moves: a short list of eased keyframes, the way a person would set them.
// Places are fractions of the source picture. A keyframe's x, y is the spot that lands on the rat's place on screen.
export const SAFE = { left: .08, right: .80, top: .31, bottom: .70 }; // clear of the big caption, the icons and the username
export const DEFAULTS = { move: .5, zoom: .5, beat: .3, open: .5, cuts: 0, rock: 0, tx: .54, ty: .43 };
export const STEP = 1 / 30, CLOSEST = 8, SHORT = 2.5, TILT = 12 * Math.PI / 180; // a shot under SHORT seconds is placed as a whole
export const OPEN_TIME = .25; // the quick zoom on the first note, in seconds, unless the examples say otherwise
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = k => 1 - (1 - clamp(k)) ** 3;

// how far around each moment the camera averages the rat's path: long is loose, short is tight
export const followTime = move => lerp(.75, .08, Math.sqrt(move));

// the biggest 9:16 crop of the source, as fractions
export function shape(W, H) { const a = 9 / 16; return W / H > a ? { w: H * a / W, h: 1 } : { w: 1, h: W / a / H }; }
export const zoomCap = (W, H) => clamp(shape(W, H).w * W / 1080 * 1.3, 1.45, 2.4);

function find(list, t) { let a = 0, b = list.length - 1; while (b - a > 1) { const m = a + b >> 1; if (list[m].t <= t) a = m; else b = m; } return a; }
export function headAt(track, t) {
  if (t <= track[0].t) return track[0];
  if (t >= track.at(-1).t) return track.at(-1);
  const a = find(track, t), p = track[a], q = track[a + 1], k = (t - p.t) / (q.t - p.t || 1);
  return { t, x: lerp(p.x, q.x, k), y: lerp(p.y, q.y, k), size: lerp(p.size, q.size, k), ok: p.ok && q.ok };
}
function smooth(a, sigma) {
  const r = Math.ceil(sigma * 3); if (r < 1) return Float64Array.from(a);
  const w = []; for (let i = -r; i <= r; i++) w.push(Math.exp(-i * i / (2 * sigma * sigma)));
  return Float64Array.from(a, (_, i) => { let s = 0, n = 0; for (let j = Math.max(-r, -i); j <= r && i + j < a.length; j++) { s += a[i + j] * w[j + r]; n += w[j + r]; } return s / n; });
}
// a curve through the keyframes that never overshoots; equal neighbours stay perfectly still
function curve(keys, t, f) {
  const n = keys.length; if (t <= keys[0].t) return keys[0][f]; if (t >= keys[n - 1].t) return keys[n - 1][f];
  const a = find(keys, t), b = a + 1, h = i => keys[i + 1].t - keys[i].t, d = i => (keys[i + 1][f] - keys[i][f]) / h(i);
  const slope = i => {
    if (i === 0 || i === n - 1) return 0;
    const p = d(i - 1), q = d(i); if (p * q <= 0) return 0;
    const u = 2 * h(i) + h(i - 1), v = h(i) + 2 * h(i - 1); return (u + v) / (u / p + v / q);
  };
  const H = h(a), k = (t - keys[a].t) / H, k2 = k * k, k3 = k2 * k;
  return (2 * k3 - 3 * k2 + 1) * keys[a][f] + (k3 - 2 * k2 + k) * H * slope(a) + (3 * k2 - 2 * k3) * keys[b][f] + (k3 - k2) * H * slope(b);
}
export const pose = (keys, t) => ({ t, x: curve(keys, t, 'x'), y: curve(keys, t, 'y'), z: curve(keys, t, 'z') });

// the keyframes' own camera, before cuts and edits
function keyed(plan, t) {
  const p = pose(plan.keys, t), { s } = plan; let z = p.z;
  const o = s.openTime || OPEN_TIME; if (t < o && !s.cuts) z *= 1 - .3 * s.open * (1 - ease(t / o));
  if (plan.push) { const { t: T, by } = plan.push; z *= 1 + by * (t < T ? glide((t - o) / (T - o)) : 1 - glide((t - T) / 3)); }
  for (const h of plan.hits) { const d = t - h.t; if (d > -.07 && d < .45) z *= 1 + h.v * (d < 0 ? ease(1 + d / .07) : (1 - d / .45) ** 2); }
  return { x: p.x, y: p.y, z: clamp(z, 1, plan.cap * 1.2), r: 0 };
}
// Where the camera is at time t: the spot it aims at, its zoom, and its tilt. Never blends across a cut.
export function at(plan, t) {
  const u = clamp(t / STEP + 1e-6, 0, plan.n - 1), i = Math.min(plan.n - 1, Math.floor(u)), j = Math.min(plan.n - 1, i + 1), k = plan.marks.some(m => m.i === j) ? 0 : u - i, f = A => lerp(A[i], A[j], k);
  return { x: f(plan.X), y: f(plan.Y), z: f(plan.Z), r: f(plan.R) };
}
// The part of the source picture that a camera shows. r is the tilt, held back when the picture has no room for it.
export function frame(plan, p) {
  const { s, shape: f } = plan, z = clamp(p.z, 1, CLOSEST), w = f.w / z, h = f.h / z, room = Math.max(0, Math.min((1 / w - 1) * 9 / 16, (1 / h - 1) * 16 / 9, .5)), most = Math.asin(room), r = clamp(p.r || 0, -most, most);
  const c = Math.cos(r), q = Math.abs(Math.sin(r)), bw = Math.min(1, w * (c + q * 16 / 9)), bh = Math.min(1, h * (c + q * 9 / 16));
  const cx = clamp(p.x - s.tx * w + w / 2, bw / 2, 1 - bw / 2), cy = clamp(p.y - s.ty * h + h / 2, bh / 2, 1 - bh / 2);
  return { x: cx - w / 2, y: cy - h / 2, w, h, z, r, bw, bh };
}
export const viewAt = (plan, t) => frame(plan, at(plan, t));
// Draws a view into a cw by ch picture. draw takes the nine numbers of drawImage after the image.
export function render(g, v, W, H, cw, ch, draw) {
  if (Math.abs(v.r) < 1e-4) { draw(v.x * W, v.y * H, v.w * W, v.h * H, 0, 0, cw, ch); return; }
  const dw = v.bw / v.w * cw, dh = v.bh / v.h * ch; g.save(); g.translate(cw / 2, ch / 2); g.rotate(v.r);
  draw(Math.max(0, v.x + v.w / 2 - v.bw / 2) * W, Math.max(0, v.y + v.h / 2 - v.bh / 2) * H, v.bw * W, v.bh * H, -dw / 2, -dh / 2, dw, dh); g.restore();
}
function seen(v, p) { const u = (p.x - v.x) / v.w - .5, q = ((p.y - v.y) / v.h - .5) * 16 / 9, c = Math.cos(v.r), n = Math.sin(v.r); return { x: .5 + u * c - q * n, y: .5 + (u * n + q * c) * 9 / 16 }; }
export function onScreen(plan, track, t) { const v = viewAt(plan, t), p = headAt(track, t); return { ...seen(v, p), size: p.size / v.w, ok: p.ok }; }

// how much the rat dances, 0 (still) to 1 (all over the place): head widths travelled a second
export function dancing(track) {
  const l = track.filter(p => p.ok); if (l.length < 60) return .5; const n = Math.floor((l.at(-1).t - l[0].t) / STEP), at = Array.from({ length: n }, (_, i) => headAt(l, l[0].t + i * STEP)), x = smooth(at.map(p => p.x), 3), y = smooth(at.map(p => p.y), 3), size = l.map(p => p.size).sort((a, b) => a - b)[l.length >> 1]; let far = 0;
  for (let i = 1; i < n; i++) far += Math.hypot(x[i] - x[i - 1], (y[i] - y[i - 1]) * 16 / 9); return clamp((far / size / (n * STEP) - .1) / 1.4);
}
// s.from and s.to are where the finished video starts and ends in the clip. The camera is planned for that part alone, so
// the opening zoom lands on the first note, then put back on the clip's own clock. Outside it the camera waits.
export function makePlan({ track, song, W, H, dur, s, edits = [] }) {
  const n = Math.max(3, Math.ceil(dur / STEP) + 1), a = clamp(Math.round((s.from || 0) / STEP), 0, n - 3), to = Math.min(dur, s.to ?? dur), b = to - a * STEP < .5 ? dur : to, from = a * STEP; let plan;
  if (!a && b >= dur - .001) plan = draft({ track, song, W, H, dur, s });
  else {
    const move = l => l.map(q => ({ ...q, t: q.t - from })), len = b - from;
    plan = draft({ track: move(track), song: { ...song, beats: song.beats.map(t => t - from).filter(t => t >= 0 && t <= len), hits: move(song.hits).filter(h => h.t >= 0 && h.t <= len) }, W, H, dur: len, s });
    const m = plan.n; for (const k of ['X', 'Y', 'Z', 'R', 'pathX', 'pathY']) { const A = plan[k]; plan[k] = Float64Array.from({ length: n }, (_, i) => A[clamp(i - a, 0, m - 1)]); }
    for (const q of plan.marks) if (q.i) q.i += a; plan.marks = plan.marks.filter(q => q.i < n - 1); plan.n = n; plan.dur = dur;
  }
  plan.from = from; plan.to = b; for (const e of edits) apply(plan, e); return plan;
}
function draft({ track, song, W, H, dur, s }) {
  const f = shape(W, H), cap = zoomCap(W, H), dt = STEP, n = Math.max(3, Math.ceil(dur / dt) + 1), m = s.move, m2 = Math.sqrt(m);
  const raw = Array.from({ length: n }, (_, i) => headAt(track, i * dt)), X = raw.map(p => p.x), Y = raw.map(p => p.y);
  const sig = followTime(m) / dt, sx = smooth(X, sig), sy = smooth(Y, sig), slowX = smooth(X, 1.4 / dt), slowY = smooth(Y, 1.4 / dt), nx = smooth(X, .07 / dt), ny = smooth(Y, .07 / dt);
  // how much the rat is moving now, next to its own biggest moves
  const speed = smooth(Float64Array.from(raw, (_, i) => i ? Math.hypot((nx[i] - nx[i - 1]) / f.w, (ny[i] - ny[i - 1]) / f.h) / dt : 0), .25 / dt);
  const big = Math.max(.12, [...speed].sort((a, b) => a - b)[Math.floor(n * .95)]);
  // the zoom that gives the crop enough room to put the head in its place
  const need = raw.map((_, i) => Math.max(s.tx * f.w / Math.max(.02, sx[i]), (1 - s.tx) * f.w / Math.max(.02, 1 - sx[i]), s.ty * f.h / Math.max(.02, sy[i]), (1 - s.ty) * f.h / Math.max(.02, 1 - sy[i])));
  const floor = clamp([...need].sort((a, b) => a - b)[Math.floor(n * .85)], 1.12, cap);
  const base = clamp(Math.max(floor, lerp(1.12, cap, s.zoom * .8)), 1, cap), gain = .35 * m * m;
  const want = raw.map((_, i) => ({ t: i * dt, x: sx[i] + (sx[i] - slowX[i]) * gain, y: sy[i] + (sy[i] - slowY[i]) * gain, z: Math.min(cap, base * (1 + .16 * m * clamp(speed[i] / big))) }));

  // add a keyframe where the curve is furthest from the rat, until it is close enough; prefer landing on a beat
  const tol = lerp(.05, .014, m2), gap = Math.round(lerp(.8, .2, m2) / dt), used = new Set([0, n - 1]);
  const snap = i => { let b = -9; for (const q of song.beats) if (Math.abs(q - i * dt) < Math.abs(b - i * dt)) b = q; return Math.abs(b - i * dt) < .12 ? clamp(Math.round(b / dt), 1, n - 2) : i; };
  const order = () => [...used].sort((a, b) => a - b), free = i => order().every(u => Math.abs(u - i) >= gap);
  let keys = order().map(i => want[i]);
  for (let pass = 0; pass < 60; pass++) {
    const k = order(); let added = 0;
    for (let a = 0; a < k.length - 1; a++) {
      let worst = tol, at = -1;
      for (let i = k[a] + gap; i <= k[a + 1] - gap; i++) { const p = pose(keys, i * dt), q = want[i], e = Math.max(Math.abs(p.x - q.x) / f.w, Math.abs(p.y - q.y) / f.h, Math.abs(p.z - q.z) * .3) * q.z; if (e > worst) { worst = e; at = i; } }
      if (at < 0) continue; const j = snap(at); const pick = free(j) ? j : at; if (free(pick)) { used.add(pick); added++; }
    }
    if (!added) break; keys = order().map(i => want[i]);
  }

  const hits = [];
  if (s.beat > .02) {
    const every = lerp(2.4, .85, s.beat), pool = song.beats.filter(t => t > .7).map(t => ({ t, v: song.hits.reduce((b, h) => Math.abs(h.t - t) < .08 ? Math.max(b, h.v) : b, 0) })).filter(b => b.v).sort((a, b) => b.v - a.v);
    for (const b of pool) if (hits.every(h => Math.abs(h.t - b.t) > every)) hits.push({ t: b.t, v: .15 * s.beat });
  }
  // after the quick opening zoom, a slower one that draws the viewer in and arrives on a strong note
  let push = null; if (!s.cuts && !s.openTime && dur > 5 && s.open > .02) { const l = song.hits.filter(h => h.t > 2.2 && h.t < Math.min(5, dur * .5)).sort((a, b) => b.v - a.v)[0]; push = { t: l?.t ?? 3, by: .22 * s.open }; }
  const plan = { keys, hits, push, s, shape: f, cap, n, dur };

  // wherever the rat still drifts under a caption or the icons, pull the camera over
  for (let pass = 0; pass < 12; pass++) {
    let fixed = 0;
    for (let i = 2; i < n - 2; i++) {
      if (!raw[i].ok) continue;
      const t = i * dt, v = frame(plan, keyed(plan, t)), px = (nx[i] - v.x) / v.w, py = (ny[i] - v.y) / v.h;
      if (Math.max(SAFE.left - px, px - SAFE.right, SAFE.top - py, py - SAFE.bottom) <= 0) continue;
      const near = plan.keys.findIndex(k => Math.abs(k.t - t) < .14);
      if (near >= 0 && (plan.keys[near].fix || near === 0 || near === plan.keys.length - 1)) continue;
      const z = clamp(Math.max(pose(plan.keys, t).z, need[i]), 1, cap);
      if (near > 0) plan.keys.splice(near, 1);
      plan.keys.push({ t, x: nx[i], y: ny[i], z, fix: 1 }); plan.keys.sort((a, b) => a.t - b.t); fixed++; i += 6;
    }
    if (!fixed) break;
  }
  // from here on the camera is a list of samples, so cuts and hand-drawn zoom are simple to apply
  for (const k of ['X', 'Y', 'Z', 'R']) plan[k] = new Float64Array(n);
  for (let i = 0; i < n; i++) { const p = keyed(plan, i * dt); plan.X[i] = s.cuts ? sx[i] : p.x; plan.Y[i] = s.cuts ? sy[i] : p.y; plan.Z[i] = p.z; }
  plan.marks = [{ i: 0, still: false }]; // where each shot starts
  plan.pathX = Float64Array.from(plan.X); plan.pathY = Float64Array.from(plan.Y);
  const sizes = raw.filter(p => p.ok).map(p => p.size).sort((a, b) => a - b), size = sizes[sizes.length >> 1] || .14;
  const sway = s.cuts && dur >= 5 ? direct(plan, song, size) : [[1, dur]]; rock(plan, song, sway);
  return plan;
}

// A first draft with cuts, shaped like the performer's own edit (see EDIT-STUDY.md): push in, cut to the face, cut back
// and pull out, sway, pull out again, and end on a quick closer shot. Cuts land on beats. Returns the stretches that sway.
function direct(plan, song, size) {
  const { s, n, dur, Z, shape: f } = plan, k = lerp(.78, 1.22, s.zoom), M = clamp(.24 * f.w / size * k, 1.12, 2.4), F = clamp(.5 * f.w / size * k, 1.7 * M, 4.5), end = dur - .7, life = s.life ?? song.energy, calm = life < .33, count = Math.max(1, Math.round(end / lerp(18, 12, life))), len = end / count, sway = [];
  const beat = t => { let b = t, best = -9; for (const q of song.beats) { const d = Math.abs(q - t); if (d > .4) continue; const v = song.hits.reduce((m, h) => Math.abs(h.t - q) < .08 ? Math.max(m, h.v) : m, 0) * .15 - d * 3; if (v > best) { best = v; b = q; } } return b; };
  const mark = (t, still) => { const i = clamp(Math.round(t / STEP), 1, n - 1); plan.marks.push({ i, still }); return i; };
  const run = (from, to, pts) => { const keys = pts.map(([t, z]) => ({ t, z: Math.log(z) })); for (let i = from; i < to; i++) Z[i] = Math.exp(curve(keys, i * STEP, 'z')); };
  let at0 = 0;
  for (let c = 0; c < count; c++) {
    const T = at0 * STEP, L = (c + 1) * len - T, short = L < 8, t1 = beat(T + L * (short ? .35 : .17)), t2 = beat(T + L * (short ? .62 : .31)), stop = c === count - 1 ? beat(end) : beat(T + L);
    if (calm) { // still and sad: one long push toward the face, one cut back out, and a slow drift away
      const u = beat(T + L * .55), b = mark(u, false), g = c < count - 1 ? mark(stop, false) : n;
      run(at0, b, [[T, c ? M : lerp(M, 1, clamp(s.open * .8))], [T + (c ? .01 : .6), 1.02 * M], [u, Math.min(1.6 * M, F)]]); run(b, g, [[u, 1.3 * M], [stop, .95 * M]]); if (c === count - 1) return []; at0 = g; continue;
    }
    const b = mark(t1, false), d = mark(t2, false), g = mark(stop, c === count - 1);
    if (c) run(at0, b, [[T, M], [t1, 1.16 * M]]); else run(0, b, [[0, lerp(M, 1, clamp(s.open * 1.4))], [OPEN_TIME, M], [t1, 1.16 * M]]);
    run(b, d, [[t1, F], [t2, 1.15 * F]]);
    if (short) run(d, g, [[t2, 1.6 * M], [stop, .9 * M]]);
    else { const u = T + L * .47, w = T + L * .77; run(d, g, [[t2, 1.7 * M], [u, M], [(u + w) / 2, .97 * M], [w, 1.12 * M], [stop, .85 * M]]); sway.push([u, w]); }
    at0 = g;
  }
  for (let i = at0; i < n; i++) Z[i] = 1.35 * M;
  let x = 0, y = 0; for (let i = at0; i < n; i++) { x += plan.X[i] / (n - at0); y += plan.Y[i] / (n - at0); } plan.X.fill(x, at0); plan.Y.fill(y, at0);
  for (let i = 0; i < n; i++) Z[i] = clamp(Z[i], 1, CLOSEST);
  return sway;
}
// Rocks the picture from side to side, one full sway every two or four beats.
function rock(plan, song, spans) {
  if (!(plan.s.rock > .02)) return; const gap = song.silent || !song.bpm ? .47 : 60 / song.bpm, per = [2, 4].map(k => k * gap).sort((a, b) => Math.abs(a - 1.6) - Math.abs(b - 1.6))[0];
  for (const [a, b] of spans) for (let i = Math.ceil(a / STEP); i < Math.min(plan.n, b / STEP); i++) { const t = i * STEP; plan.R[i] = plan.s.rock * TILT * ease(Math.min(1, (t - a) / .5)) * ease(Math.min(1, (b - t) / .5)) * Math.sin(2 * Math.PI * (t - a) / per); }
}

// ---- changes made by hand or by typing, applied in order
const glide = k => { k = clamp(k); return k * k * (3 - 2 * k); };
const index = (plan, t) => clamp(Math.round(t / STEP), 0, plan.n - 1);
export function shotAt(plan, t) { const i = Math.min(plan.n - 1, Math.floor(t / STEP + 1e-6)), m = [...plan.marks].sort((a, b) => a.i - b.i), k = m.findLastIndex(q => q.i <= i), to = m[k + 1]?.i ?? plan.n; return { from: m[k].i, to, still: m[k].still, whole: m.length > 1 && (to - m[k].i) * STEP < SHORT }; }
export const cutNear = (plan, t, within = .15) => plan.marks.filter(m => m.i && Math.abs(m.i * STEP - t) <= within).sort((a, b) => Math.abs(a.i * STEP - t) - Math.abs(b.i * STEP - t))[0];
const ALL = ['X', 'Y', 'Z', 'R'];
function addMark(plan, i, still) { const old = plan.marks.find(m => m.i === i); if (old) { if (i) old.still = still; } else plan.marks.push({ i, still }); plan.marks.sort((a, b) => a.i - b.i); }
function apply(plan, e) {
  const { X, Y, Z, R, n } = plan;
  if (e.kind === 'spot') {
    const i = index(plan, e.t), shot = shotAt(plan, i * STEP), dx = e.x - X[i], dy = e.y - Y[i], dz = Math.log(e.z / Z[i]);
    if (shot.whole) { for (let j = shot.from; j < shot.to; j++) { X[j] = e.x; Y[j] = e.y; Z[j] = clamp(Z[j] * Math.exp(dz), 1, CLOSEST); } plan.marks.find(m => m.i === shot.from).still = true; return; }
    const own = plan.own ||= [], reach = d => own.reduce((r, q) => Math.sign(q - i) === d ? Math.min(r, Math.abs(q - i)) : r, 15), L = reach(-1), G = reach(1); own.push(i); // blends back over half a second
    for (let j = Math.max(shot.from, i - L); j < Math.min(shot.to, i + G + 1); j++) { const w = j === i ? 1 : glide(1 - Math.abs(j - i) / (j < i ? L : G)); X[j] += dx * w; Y[j] += dy * w; Z[j] = clamp(Z[j] * Math.exp(dz * w), 1, CLOSEST); }
  } else if (e.kind === 'hold') {
    const a = index(plan, e.a), b = index(plan, e.b); if (b - a < 3) return; plan.marks = plan.marks.filter(m => m.i <= a || m.i > b);
    const next = plan.marks.find(m => m.i > b)?.i ?? n; for (const k of ALL) { const A = plan[k], v = A[a]; for (let i = a; i <= b; i++) A[i] = v; for (let i = b + 1; i < Math.min(next, b + 16); i++) A[i] = lerp(v, A[i], glide((i - b) / 15)); }
  } else if (e.kind === 'zoom') {
    const a = e.a / STEP, b = e.b / STEP, r = .35 / STEP; for (let i = 0; i < n; i++) { const w = glide(1 - Math.max(a - i, i - b, 0) / r); if (w) Z[i] = clamp(Z[i] * e.by ** w, 1, CLOSEST); }
  } else if (e.kind === 'way') { // another camera move for one stretch; its edges ease into what is around them unless they are cuts
    const a = index(plan, e.a), b = Math.min(n, Math.round(e.b / STEP)), cut = i => i <= 0 || i >= n || plan.marks.some(m => m.i === i), r = Math.min(26, (b - a) / 3); if (b - a < 6) return; let mid = 0; for (let i = a; i < b; i++) mid += Math.log(Z[i]) / (b - a);
    const [p, q] = { in: [-.16, .2], out: [.2, -.16], steady: [0, 0], close: [.42, .55], wide: [-.4, -.34] }[e.way] || [0, 0], openA = cut(a), openB = cut(b);
    for (let i = a; i < b; i++) { const k = (i - a) / (b - a - 1), w = (openA ? 1 : glide((i - a) / r)) * (openB ? 1 : glide((b - 1 - i) / r)); Z[i] = clamp(Math.exp(lerp(Math.log(Z[i]), mid + lerp(p, q, k * .7 + glide(k) * .3), w)), 1, CLOSEST); }
  } else if (e.kind === 'line') { // zoom drawn by hand; 0 means untouched
    for (let i = 0; i < Math.min(n, e.z.length); i++) if (e.z[i]) Z[i] = e.z[i];
  } else if (e.kind === 'cut') {
    const i = index(plan, e.t), shot = shotAt(plan, i * STEP); if (i < 3 || i > n - 4 || i - shot.from < 3 || shot.to - i < 3) return;
    addMark(plan, i, shot.still); const by = Z[i] > 2.6 ? 1 / 1.4 : 1.4; for (let j = i; j < shot.to; j++) Z[j] = clamp(Z[j] * by, 1, CLOSEST);
  } else if (e.kind === 'closeup') {
    const a = index(plan, e.a), b = Math.min(n, Math.round(e.b / STEP)), after = shotAt(plan, Math.min(n - 1, b) * STEP).still; plan.marks = plan.marks.filter(m => m.i <= a || m.i >= b);
    if (b < n) addMark(plan, b, after); if (a) addMark(plan, a, true); else plan.marks[0].still = true; for (let i = a; i < b; i++) { X[i] = e.x; Y[i] = e.y; Z[i] = clamp(e.z, 1, CLOSEST); R[i] = 0; }
  } else if (e.kind === 'join') {
    const m = cutNear(plan, e.t, .05); if (!m) return; const lo = shotAt(plan, (m.i - 1) * STEP).from, hi = shotAt(plan, m.i * STEP).to, a = Math.max(lo, m.i - 6), b = Math.min(hi - 1, m.i + 6);
    plan.marks = plan.marks.filter(q => q !== m); for (const k of ALL) { const A = plan[k], p = A[a], q = A[b]; for (let i = a; i <= b; i++) A[i] = lerp(p, q, glide((i - a) / (b - a))); }
  } else if (e.kind === 'shift') { // a cut moved earlier or later
    const m = cutNear(plan, e.from, .05); if (!m) return; const was = m.i, lo = shotAt(plan, (was - 1) * STEP), hi = shotAt(plan, was * STEP), to = clamp(Math.round(e.to / STEP), lo.from + 3, hi.to - 3); if (to === was) return;
    const back = to < was, still = back ? hi.still : lo.still, edge = back ? was : was - 1, v = ALL.map(k => plan[k][edge]);
    for (let i = Math.min(to, was); i < Math.max(to, was); i++) { X[i] = still ? v[0] : plan.pathX[i]; Y[i] = still ? v[1] : plan.pathY[i]; Z[i] = v[2]; R[i] = still ? v[3] : 0; }
    m.i = to;
  }
}

// the four versions offered for every clip
export function versions(song, dance = song.energy) {
  const e = song.silent ? dance : .65 * song.energy + .35 * dance; // calm takes both a sad song and a still rat
  const mood = e < .38 ? 'A calm clip, so the camera stays calm' : e > .66 ? 'A lively clip, so the camera moves big' : 'A steady clip, so the camera stays balanced';
  return [
    { name: 'Cuts and close-ups', note: e < .33 ? 'Slow zooms and one cut, for a calm clip' : 'Jumps to the face, pulls back, sways', s: { ...DEFAULTS, move: .5, zoom: .5, beat: 0, open: .8, cuts: 1, rock: e < .33 ? 0 : .8, life: e } },
    { name: 'Matches the mood', note: mood, s: { ...DEFAULTS, move: lerp(.12, .85, e), zoom: lerp(.3, .55, e), beat: song.silent ? 0 : lerp(0, .6, e), open: lerp(.4, .6, e) } },
    { name: 'Slow and gentle', note: 'Drifts after the rat', s: { ...DEFAULTS, move: .06, zoom: .25, beat: 0, open: .35 } },
    { name: 'Big and dramatic', note: 'Moves with every step, closer in', s: { ...DEFAULTS, move: 1, zoom: .75, beat: .25, open: .65 } },
  ];
}
