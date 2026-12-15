// Learns a camera style from finished videos: where the head sits, how close it is, how tightly the camera follows,
// and how strong the opening and beat zooms are. Only these numbers are kept, never the video.
import { DEFAULTS, shape, zoomCap, makePlan, onScreen } from './camera.js';
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const middle = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const spread = a => { const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };

// How the background slid and grew between two frames. Skips the rat and the big caption, which do not move with the street.
export class Drift {
  levels(f) {
    let w = f.width >> 1, h = f.height >> 1, g = new Float32Array(w * h); const d = f.data, W = f.width;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (const p of [(2 * y * W + 2 * x) * 4, (2 * y * W + 2 * x + 1) * 4, ((2 * y + 1) * W + 2 * x) * 4, ((2 * y + 1) * W + 2 * x + 1) * 4]) v += d[p] * .3 + d[p + 1] * .59 + d[p + 2] * .11; g[y * w + x] = v / 4; }
    const out = [{ w, h, g }];
    for (let l = 0; l < 2; l++) { const a = out[0], w2 = a.w >> 1, h2 = a.h >> 1, b = new Float32Array(w2 * h2); for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const p = 2 * y * a.w + 2 * x; b[y * w2 + x] = (a.g[p] + a.g[p + 1] + a.g[p + a.w] + a.g[p + a.w + 1]) / 4; } out.unshift({ w: w2, h: h2, g: b }); }
    return out;
  }
  // head: { x, y, size } as fractions. Returns movement as fractions of the width, and growth (1 = none).
  step(frame, head) {
    const now = this.levels(frame), was = this.last; this.last = now; if (!was) return { dx: 0, dy: 0, grow: 1 };
    let dx = 0, dy = 0, k = 0, off = 0;
    for (let l = 0; l < 3; l++) {
      const A = was[l], B = now[l], { w, h } = A, cx = w / 2, cy = h / 2, step = l === 2 ? 2 : 1, hx = head.x * w, hy = head.y * h, hs = head.size * w;
      let soft = 24;
      for (let it = 0; it < 10; it++) {
        const M = new Float64Array(6), V = new Float64Array(3), errs = []; let n = 0;
        for (let y = 2; y < h - 2; y += step) {
          if (y > h * .07 && y < h * .34) continue;
          for (let x = 2; x < w - 2; x += step) {
            if (Math.abs(x - hx) < hs * 1.1 && y > hy - hs) continue;
            const X = x + dx * w + k * (x - cx), Y = y + dy * w + k * (y - cy); if (X < 1 || Y < 1 || X >= w - 2 || Y >= h - 2) continue;
            const x0 = X | 0, y0 = Y | 0, fx = X - x0, fy = Y - y0, p = y0 * w + x0, i = y * w + x;
            const r = (B.g[p] * (1 - fx) + B.g[p + 1] * fx) * (1 - fy) + (B.g[p + w] * (1 - fx) + B.g[p + w + 1] * fx) * fy - A.g[i];
            const gx = (A.g[i + 1] - A.g[i - 1]) / 2, gy = (A.g[i + w] - A.g[i - w]) / 2, gk = gx * (x - cx) + gy * (y - cy), q = 1 / (1 + (r / soft) ** 2) ** 2;
            M[0] += q * gx * gx; M[1] += q * gx * gy; M[2] += q * gx * gk; M[3] += q * gy * gy; M[4] += q * gy * gk; M[5] += q * gk * gk;
            V[0] -= q * gx * r; V[1] -= q * gy * r; V[2] -= q * gk * r; n++; if (n % 7 === 0) errs.push(Math.abs(r));
          }
        }
        if (n < 60) break;
        off = middle(errs); soft = clamp(off * 3, 5, 24);
        const [a, b, c, d, e, f] = M, D = a * (d * f - e * e) - b * (b * f - e * c) + c * (b * e - d * c); if (Math.abs(D) < 1e-6) break;
        const u = (V[0] * (d * f - e * e) - b * (V[1] * f - e * V[2]) + c * (V[1] * e - d * V[2])) / D, v = (a * (V[1] * f - V[2] * e) - V[0] * (b * f - e * c) + c * (b * V[2] - V[1] * c)) / D, s = (a * (d * V[2] - e * V[1]) - b * (b * V[2] - V[1] * c) + V[0] * (b * e - d * c)) / D;
        dx += u / w; dy += v / w; k += s; if (Math.abs(u) + Math.abs(v) + Math.abs(s) * w < .01) break;
      }
    }
    if (off > 22 || Math.abs(k) > .12 || Math.hypot(dx, dy) > .25) return { dx: 0, dy: 0, grow: 1, cut: true }; // a cut, or too much blur to tell
    return { dx, dy, grow: 1 + k };
  }
}

function smooth(a, r) { return a.map((_, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - r); j <= Math.min(a.length - 1, i + r); j++) { const q = Math.exp(-4.5 * ((j - i) / (r || 1)) ** 2); s += a[j] * q; n += q; } return s / n; }); }

// rows: one per frame { t, x, y, size, ok, dx, dy, grow, cut }. tall = height / width.
export function measure(rows, song, tall = 16 / 9) {
  const good = rows.filter(r => r.ok); if (good.length < 30) throw new Error('The rat could not be followed in that video. Try another one.');
  const x = middle(good.map(r => r.x)), y = middle(good.map(r => r.y)), size = middle(good.map(r => r.size));
  let L = 0; const size0 = rows.map(r => L += Math.log(r.grow || 1));
  // opening: how much the picture grows in the first second or so, and how quickly
  let rise = 0, open = 0, openTime = .5;
  if (!rows.some(r => r.t < 1 && r.cut)) {
    const all = rows.map((r, i) => [r.t - rows[0].t, size0[i]]).filter(([t]) => t < 1.1), flat = all.findIndex((e, i) => e[0] > .15 && i + 3 < all.length && all[i + 3][1] - e[1] < .004), early = flat < 0 ? all : all.slice(0, flat + 4), top = Math.max(...early.map(e => e[1])); rise = top - early[0][1];
    if (rise > .025) { open = clamp((1 - Math.exp(-rise)) / .3); openTime = clamp(early.find(e => e[1] - early[0][1] >= rise * .88)[0] / .51, .25, 1); }
  }
  // beat zooms: quick swells that die away again, landing on beats
  const calm = smooth(size0, 14), pulse = size0.map((v, i) => v - calm[i]), peaks = [];
  for (let i = 3; i < pulse.length - 3; i++) if (rows[i].t > .9 && pulse[i] > .012 && pulse[i] === Math.max(...pulse.slice(i - 3, i + 4))) peaks.push([rows[i].t, size0[i] - Math.min(...size0.slice(Math.max(0, i - 5), i))]);
  const on = peaks.filter(([t]) => song.beats.some(b => Math.abs(b - t) < .1)), beat = on.length >= 3 && on.length > peaks.length * .6 ? clamp(middle(on.map(p => p[1])) / .15) : 0;
  // following: rebuild the rat's path on the street, run our own camera over it at every setting,
  // and keep the setting that moves the head around the screen the same way
  let S = 1, cx = 0, cy = 0; const scale = rows.map(r => S *= r.grow || 1); S = 1; const usual = middle(scale);
  const street = rows.map(r => { S *= r.grow || 1; cx -= r.dx / S; cy -= r.dy / S; return [((r.x - .5) / S + cx) * usual, ((r.y - .5) * tall / S + cy) * usual]; });
  const dt = (rows.at(-1).t - rows[0].t) / (rows.length - 1), near = Math.round(1.5 / dt), far = Math.round(6 / dt), from = rows.findIndex(r => r.t - rows[0].t > 1);
  const quick = list => [0, 1].map(a => { const v = list.map(q => q[a]), c = smooth(v, near); return v.map((q, i) => q - c[i]).slice(from); }); // the head's quick moves on screen
  const size2 = l => Math.hypot(spread(l[0]), spread(l[1])), apart = (a, b) => Math.hypot(...[0, 1].map(k => spread(a[k].map((v, i) => v - b[k][i]))));
  const slow = [0, 1].map(a => smooth(street.map(q => q[a]), far)), Z = 2, t0 = rows[0].t;
  const path = street.map((q, i) => ({ t: rows[i].t - t0, x: clamp(.5 + (q[0] - slow[0][i]) / Z, .05, .95), y: clamp(.47 + (q[1] - slow[1][i]) / Z / (16 / 9), .05, .95), size: .1, ok: true }));
  const seen = quick(rows.map(r => [r.x, r.y * tall])), beats = { ...song, beats: song.beats.map(t => t - t0) }, tried = [];
  for (let m = 0; m <= 1.001; m += .05) {
    const plan = makePlan({ track: path, song: beats, W: 4320, H: 7680, dur: path.at(-1).t, s: { ...DEFAULTS, move: m, zoom: (Z - 1.12) / (2.4 - 1.12) / .8, beat: 0, open: 0 } });
    const got = quick(path.map(q => { const o = onScreen(plan, path, q.t); return [o.x, o.y * 16 / 9]; })); tried.push([m, apart(got, seen) + Math.abs(size2(got) - size2(seen))]);
  }
  // the middle of every setting that matches about equally well
  const best = Math.min(...tried.map(q => q[1])), move = middle(tried.filter(q => q[1] <= best * 1.04 + .0002).map(q => q[0]));
  return { x, y, size, open, openTime, beat, move, energy: song.energy };
}

// One set of numbers from all examples; examples with a similar song count most.
export function blend(list, song) {
  const w = list.map(e => .08 + Math.exp(-(((e.energy - song.energy) / .22) ** 2))), all = w.reduce((a, b) => a + b, 0), out = {};
  for (const k of ['x', 'y', 'size', 'open', 'openTime', 'beat', 'move']) out[k] = list.reduce((s, e, i) => s + e[k] * w[i], 0) / all;
  return out;
}
// The sliders that give a new clip that look.
export function toSettings(m, { track, W, H, song }) {
  const cap = zoomCap(W, H), head = middle(track.filter(p => p.ok).map(p => p.size)) || .14, z = m.size * shape(W, H).w / head;
  return { ...DEFAULTS, move: clamp(m.move), beat: song.silent ? 0 : clamp(m.beat), open: clamp(m.open), openTime: m.openTime, zoom: clamp((z / (1 + .08 * m.move) - 1.12) / (cap - 1.12) / .8), tx: clamp(m.x, .3, .68), ty: clamp(m.y, .36, .6) };
}
