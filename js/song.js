// Reads the song: where the beats fall, how fast it is, and how punchy it is.
const HOP = .01;
const clamp = v => Math.max(0, Math.min(1, v));

export function readSong(x, rate) {
  const hop = Math.round(rate * HOP), n = Math.floor(x.length / hop);
  const quiet = { beats: [], hits: [], bpm: 0, energy: .4, silent: true };
  if (n < 150) return quiet;
  // loudness in a low and a high band, then how sharply each one rises
  const low = new Float32Array(n), high = new Float32Array(n), k = 1 - Math.exp(-2 * Math.PI * 220 / rate);
  let lp = 0, total = 0;
  for (let i = 0; i < n; i++) {
    let a = 0, b = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) { lp += k * (x[j] - lp); a += lp * lp; const h = x[j] - lp; b += h * h; }
    total += a + b; low[i] = Math.log1p(1e4 * a / hop); high[i] = Math.log1p(1e4 * b / hop);
  }
  if (Math.sqrt(total / x.length) < 1e-3) return quiet;
  const on = new Float32Array(n);
  for (let i = 3; i < n; i++) on[i] = Math.max(0, low[i] - low[i - 3]) + Math.max(0, high[i] - high[i - 3]);
  const avg = blur(on, 40), o = on.map((v, i) => Math.max(0, v - avg[i])), sd = Math.sqrt(o.reduce((s, v) => s + v * v, 0) / n) || 1;
  const env = blur(o.map(v => v / sd), 2);

  // tempo: the gap at which the rises line up best, leaning toward 110 beats a minute
  let lagBest = 55, best = -1;
  for (let lag = 33; lag <= 110; lag++) {
    let s = 0; for (let i = lag; i < n; i++) s += env[i] * env[i - lag];
    s = s / (n - lag) * Math.exp(-.5 * (Math.log2(6000 / lag / 110) / .8) ** 2);
    if (s > best) { best = s; lagBest = lag; }
  }
  // beats: the best chain of rises spaced about one gap apart
  const score = new Float32Array(n), from = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let b = 0;
    for (let p = Math.max(0, i - 2 * lagBest); p <= i - (lagBest >> 1); p++) { const c = score[p] - 60 * Math.log((i - p) / lagBest) ** 2; if (c > b) { b = c; from[i] = p; } }
    score[i] = env[i] + b;
  }
  let at = n - 1; for (let i = Math.max(0, n - lagBest); i < n; i++) if (score[i] > score[at]) at = i;
  const beats = []; for (; at >= 0; at = from[at]) beats.unshift(at * HOP);

  const hits = [];
  for (let i = 4; i < n - 4; i++) {
    let peak = env[i] > 1.1; for (let j = i - 4; j <= i + 4 && peak; j++) if (env[j] > env[i]) peak = false;
    if (peak && (!hits.length || i * HOP - hits.at(-1).t > .12)) hits.push({ t: i * HOP, v: env[i] });
  }
  const bpm = 6000 / lagBest, perSecond = hits.length / (n * HOP);
  return { beats, hits, bpm, energy: clamp(.55 * clamp((bpm - 65) / 85) + .45 * clamp((perSecond - .6) / 3)), silent: false };
}

function blur(a, r) {
  const n = a.length, s = new Float64Array(n + 1), o = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i + 1] = s[i] + a[i];
  for (let i = 0; i < n; i++) { const x = Math.max(0, i - r), y = Math.min(n, i + r + 1); o[i] = (s[y] - s[x]) / (y - x); }
  return o;
}

// Where the music starts and ends: the first and last note, ignoring street noise, footsteps and talking around it.
// A note is loud next to the quiet parts and has a steady pitch. Returns null when the clip is already cut to the music.
export function notes(x, rate) {
  const by = Math.max(1, Math.round(rate / 11025)), r = rate / by, m = Math.floor(x.length / by), y = new Float32Array(m); for (let i = 0; i < m; i++) { let s = 0; for (let j = 0; j < by; j++) s += x[i * by + j]; y[i] = s / by; }
  const hop = Math.round(r * .02), win = Math.round(r * .03), lo = Math.floor(r / 1100), hi = Math.ceil(r / 110), n = Math.floor((m - win - hi) / hop); if (n < 100) return null;
  const loud = new Float32Array(n), pitch = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = i * hop; let e = 0; for (let j = 0; j < win; j++) e += y[a + j] ** 2; loud[i] = 10 * Math.log10(e / win + 1e-9); let e2 = 0, best = 0; for (let j = 0; j < win; j++) e2 += y[a + lo + j] ** 2;
    for (let l = lo; l <= hi; l++) { let c = 0; for (let j = 0; j < win; j += 2) c += y[a + j] * y[a + l + j]; const q = 2 * c / Math.sqrt(e * e2 + 1e-12); if (q > best) best = q; e2 += y[a + l + win] ** 2 - y[a + l] ** 2; } pitch[i] = best;
  }
  const near = blur(loud, 2), tone = blur(pitch, 3), order = [...near].sort((p, q) => p - q), floor = order[Math.floor(n * .03)], top = order[Math.floor(n * .85)]; if (top < -55) return null;
  const bar = Math.max(top - 16, floor + Math.min(9, (top - floor) * .4)), on = near.map((v, i) => v > bar && tone[i] > .5 ? 1 : 0), most = (a, b) => { let s = 0, c = 0; for (let i = Math.max(0, a); i < Math.min(n, b); i++) { s += on[i]; c++; } return c ? s / c : 0; };
  let a = 0; while (a < n && !(on[a] && most(a, a + 6) > .6 && most(a, a + 100) > .25)) a++; let b = n - 1; while (b > a && !(on[b] && most(b - 5, b + 1) > .6 && most(b - 99, b + 1) > .25)) b--; if (b - a < 100) return null;
  const quiet = bar - 5; for (let k = 0; a > 0 && near[a - 1] > quiet && near[a - 1] < near[a] + 1 && k < 10; k++) a--; for (let k = 0; b < n - 1 && near[b + 1] > quiet && k < 40; k++) b++;
  return { from: Math.max(0, a * .02 + .02), to: Math.min(x.length / rate, b * .02 + .06) };
}
