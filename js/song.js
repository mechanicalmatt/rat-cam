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
