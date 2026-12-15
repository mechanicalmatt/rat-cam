// Turns the rat's path into camera moves: a short list of eased keyframes, the way a person would set them.
// Places are fractions of the source picture. A keyframe's x, y is the spot that lands on the rat's place on screen.
export const SAFE = { left: .08, right: .80, top: .31, bottom: .70 }; // clear of the big caption, the icons and the username
export const DEFAULTS = { move: .5, zoom: .5, beat: .3, open: .5, tx: .54, ty: .43 };
export const OPEN_TIME = .5; // seconds, unless the examples say otherwise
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

// the part of the source picture to show at time t
export function viewAt(plan, t) {
  const p = pose(plan.keys, t), { s, shape: f } = plan; let z = p.z;
  const o = s.openTime || OPEN_TIME; if (t < o) z *= 1 - .3 * s.open * (1 - ease(t / o));
  for (const h of plan.hits) { const d = t - h.t; if (d > -.07 && d < .45) z *= 1 + h.v * (d < 0 ? ease(1 + d / .07) : (1 - d / .45) ** 2); }
  z = clamp(z, 1, plan.cap * 1.2);
  const w = f.w / z, h = f.h / z;
  return { x: clamp(p.x - s.tx * w, 0, 1 - w), y: clamp(p.y - s.ty * h, 0, 1 - h), w, h, z };
}
export function onScreen(plan, track, t) { const v = viewAt(plan, t), p = headAt(track, t); return { x: (p.x - v.x) / v.w, y: (p.y - v.y) / v.h, size: p.size / v.w, ok: p.ok }; }

export function makePlan({ track, song, W, H, dur, s, edits = [] }) {
  const f = shape(W, H), cap = zoomCap(W, H), dt = 1 / 30, n = Math.max(3, Math.ceil(dur / dt) + 1), m = s.move, m2 = Math.sqrt(m);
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
  const plan = { keys, hits, s, shape: f, cap };

  // wherever the rat still drifts under a caption or the icons, pull the camera over
  for (let pass = 0; pass < 12; pass++) {
    let fixed = 0;
    for (let i = 2; i < n - 2; i++) {
      if (!raw[i].ok) continue;
      const t = i * dt, v = viewAt(plan, t), px = (nx[i] - v.x) / v.w, py = (ny[i] - v.y) / v.h;
      if (Math.max(SAFE.left - px, px - SAFE.right, SAFE.top - py, py - SAFE.bottom) <= 0) continue;
      const near = plan.keys.findIndex(k => Math.abs(k.t - t) < .14);
      if (near >= 0 && (plan.keys[near].fix || near === 0 || near === plan.keys.length - 1)) continue;
      const z = clamp(Math.max(pose(plan.keys, t).z, need[i]), 1, cap);
      if (near > 0) plan.keys.splice(near, 1);
      plan.keys.push({ t, x: nx[i], y: ny[i], z, fix: 1 }); plan.keys.sort((a, b) => a.t - b.t); fixed++; i += 6;
    }
    if (!fixed) break;
  }
  for (const e of edits) applyEdit(plan, e, dur);
  return plan;
}

function put(plan, list) { plan.keys = plan.keys.filter(k => !list.some(q => Math.abs(q.t - k.t) < .02)).concat(list).sort((a, b) => a.t - b.t); }
function applyEdit(plan, e, dur) {
  if (e.kind === 'spot') { // the camera was placed by hand at one moment; blend back over the next half second
    const r = .5, sides = [0, e.t - r, e.t + r, dur].filter(t => t >= 0 && t <= dur && Math.abs(t - e.t) > .1).map(t => pose(plan.keys, t));
    plan.keys = plan.keys.filter(k => Math.abs(k.t - e.t) > r || (k.own && Math.abs(k.t - e.t) > .04));
    put(plan, sides.filter(q => !plan.keys.some(k => Math.abs(k.t - q.t) < .02)));
    put(plan, [{ t: e.t, x: e.x, y: e.y, z: e.z, own: 1 }]);
    plan.hits = plan.hits.filter(h => Math.abs(h.t - e.t) > .45);
  } else if (e.kind === 'hold') {
    const a = clamp(e.a, 0, dur), b = clamp(e.b, 0, dur); if (b - a < .1) return;
    const p = pose(plan.keys, a), later = b + .5 < dur ? [pose(plan.keys, b + .5)] : [];
    plan.keys = plan.keys.filter(k => k.t < a - .02 || k.t > b + .5);
    put(plan, [{ ...p, own: 1 }, { ...p, t: b, own: 1 }, ...later]);
    plan.hits = plan.hits.filter(h => h.t < a - .45 || h.t > b + .07);
  } else if (e.kind === 'zoom') {
    const a = clamp(e.a, 0, dur), b = clamp(e.b, 0, dur), r = .35;
    put(plan, [...new Set([a - r, a, b, b + r].map(t => clamp(t, 0, dur)))].map(t => pose(plan.keys, t)));
    for (const k of plan.keys) if (k.t >= a && k.t <= b) k.z = clamp(k.z * e.by, 1, plan.cap * 1.2);
  }
}

// the four versions offered for every clip
export function versions(song) {
  const e = song.energy;
  const mood = song.silent ? 'No music found, so a middle setting' : e < .38 ? 'Slow song, so the camera stays calm' : e > .66 ? 'Lively song, so the camera moves big' : 'Steady song, so the camera stays balanced';
  return [
    { name: 'Matches the song', note: mood, s: { ...DEFAULTS, move: lerp(.12, .85, e), zoom: lerp(.3, .55, e), beat: song.silent ? 0 : lerp(0, .6, e), open: lerp(.4, .6, e) } },
    { name: 'Slow and gentle', note: 'Drifts after the rat', s: { ...DEFAULTS, move: .06, zoom: .25, beat: 0, open: .35 } },
    { name: 'Big and dramatic', note: 'Moves with every step, closer in', s: { ...DEFAULTS, move: 1, zoom: .75, beat: .25, open: .65 } },
    { name: 'Hits the beat', note: song.silent ? 'Needs music to show a difference' : 'Quick zooms on the strongest beats', s: { ...DEFAULTS, move: .4, zoom: .4, beat: 1, open: .55 } },
  ];
}
