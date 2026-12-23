// Follows one marked spot (the rat's head) from frame to frame.
// A correlation filter learns shape, edges and colour from the marked spot and keeps learning as it moves.
const N = 64, NN = N * N, CH = 4, PAD = 2.6;
const cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2), rev = new Uint8Array(N);
for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / N); sinT[i] = -Math.sin(2 * Math.PI * i / N); }
for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 6; b++) if (i >> b & 1) r |= 1 << (5 - b); rev[i] = r; }

function fft1(re, im, off, step, sign) {
  for (let i = 0; i < N; i++) {
    const j = rev[i]; if (j <= i) continue;
    const a = off + i * step, b = off + j * step;
    let t = re[a]; re[a] = re[b]; re[b] = t; t = im[a]; im[a] = im[b]; im[b] = t;
  }
  for (let len = 2; len <= N; len <<= 1) {
    const h = len >> 1, ts = N / len;
    for (let i = 0; i < N; i += len) for (let k = 0; k < h; k++) {
      const a = off + (i + k) * step, b = a + h * step, c = cosT[k * ts], s = sign * sinT[k * ts];
      const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}
function fft2(re, im, sign = 1) {
  for (let y = 0; y < N; y++) fft1(re, im, y * N, 1, sign);
  for (let x = 0; x < N; x++) fft1(re, im, x, N, sign);
}
// two real pictures for the price of one: transform a + ib, then pull the two apart
const mirror = new Uint16Array(NN); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) mirror[y * N + x] = ((N - y) % N) * N + (N - x) % N;
function twin(A, B) {
  const re = A.re, im = B.re; fft2(re, im);
  for (let k = 0; k < NN; k++) { const m = mirror[k]; if (m < k) continue; const a = re[k], b = im[k], c = re[m], d = im[m]; re[k] = re[m] = (a + c) / 2; A.im[k] = (b - d) / 2; A.im[m] = -A.im[k]; im[k] = im[m] = (b + d) / 2; B.im[k] = (c - a) / 2; B.im[m] = -B.im[k]; }
}
const pair = () => ({ re: new Float32Array(NN), im: new Float32Array(NN) });
const hann = new Float32Array(NN), goal = pair(), inside = new Uint8Array(NN);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const i = y * N + x, dx = x - N / 2, dy = y - N / 2;
  hann[i] = .25 * (1 - Math.cos(2 * Math.PI * x / (N - 1))) * (1 - Math.cos(2 * Math.PI * y / (N - 1)));
  goal.re[i] = Math.exp(-(dx * dx + dy * dy) / (2 * 2.2 * 2.2));
  const far = Math.hypot(dx, dy) / (N / PAD); inside[i] = far < 0.36 ? 1 : far < .55 ? 2 : 0; // 2 is the rim, which may be either
}
const near = new Float32Array(NN); // a head does not leap across the picture between two frames, so far matches count for less
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) near[y * N + x] = Math.exp(-((x - N / 2) ** 2 + (y - N / 2) ** 2) / (2 * (N / PAD * 0.3) ** 2));
fft2(goal.re, goal.im);

export class Tracker {
  // frame: { data, width, height } in RGBA. x, y and size are in frame pixels.
  constructor(frame, x, y, size) {
    this.x = x; this.y = y; this.size = this.size0 = size; this.lost = 0; this.ref = 0;
    this.grey = new Float32Array(NN); this.bins = new Uint16Array(NN); this.like = new Float32Array(4096).fill(.5);
    this.F = Array.from({ length: CH }, pair); this.A = null; this.B = new Float32Array(NN);
    this.learn(frame, 1);
    this.slow = this.like.slice(); this.marked = this.like.slice(); this.tint = this.colour(frame, x, y, size); this.ref = this.score(frame, x, y, size).v * .85; this.tint0 = this.colour(frame, x, y, size, this.marked);
    this.first = { A: this.A.map(a => ({ re: a.re.slice(), im: a.im.slice() })), B: this.B.slice() };
  }
  sample(f, cx, cy, size) {
    const s = size * PAD / N, { data, width: W, height: H } = f, g = this.grey;
    let sum = 0, sq = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const px = Math.min(W - 1.001, Math.max(0, cx + (i - N / 2) * s)), py = Math.min(H - 1.001, Math.max(0, cy + (j - N / 2) * s));
      const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, p = (y0 * W + x0) * 4, q = p + W * 4, k = j * N + i;
      const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
      const r = data[p] * a + data[p + 4] * b + data[q] * c + data[q + 4] * d;
      const gr = data[p + 1] * a + data[p + 5] * b + data[q + 1] * c + data[q + 5] * d;
      const bl = data[p + 2] * a + data[p + 6] * b + data[q + 2] * c + data[q + 6] * d;
      this.bins[k] = (r >> 4) << 8 | (gr >> 4) << 4 | bl >> 4;
      const v = r * .3 + gr * .59 + bl * .11; g[k] = v; sum += v; sq += v * v;
    }
    const m = sum / NN, sd = Math.sqrt(Math.max(1, sq / NN - m * m)), [f0, f1, f2, f3] = this.F;
    
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, w = hann[k];
      f0.re[k] = w * (g[k] - m) / sd;
      f1.re[k] = w * 2 * (g[i < N - 1 ? k + 1 : k] - g[i > 0 ? k - 1 : k]) / sd;
      f2.re[k] = w * 2 * (g[j < N - 1 ? k + N : k] - g[j > 0 ? k - N : k]) / sd;
      f3.re[k] = w * 3 * (this.like[this.bins[k]] - .4);
    }
    twin(f0, f1); twin(f2, f3);
  }
  learn(frame, rate) {
    this.sample(frame, this.x, this.y, this.size);
    const fg = new Float32Array(4096), bg = new Float32Array(4096); let nf = 0, nb = 0;
    for (let k = 0; k < NN; k++) if (inside[k] === 1) { fg[this.bins[k]]++; nf++; } else if (!inside[k]) { bg[this.bins[k]]++; nb++; }
    for (let b = 0; b < 4096; b++) if (fg[b] || bg[b]) { const p = fg[b] / nf, q = bg[b] / nb; this.like[b] += (p / (p + q) - this.like[b]) * Math.min(1, rate * 2); }
    if (rate === 1) this.sample(frame, this.x, this.y, this.size);
    if (!this.A) this.A = Array.from({ length: CH }, pair);
    const B = new Float32Array(NN);
    this.F.forEach((f, c) => {
      const a = this.A[c];
      for (let k = 0; k < NN; k++) { // filter = goal x conjugate(features)
        const re = goal.re[k] * f.re[k] + goal.im[k] * f.im[k], im = goal.im[k] * f.re[k] - goal.re[k] * f.im[k];
        a.re[k] += (re - a.re[k]) * rate; a.im[k] += (im - a.im[k]) * rate; B[k] += f.re[k] ** 2 + f.im[k] ** 2;
      }
    });
    let mean = 0; for (let k = 0; k < NN; k++) { this.B[k] += (B[k] - this.B[k]) * rate; mean += this.B[k]; }
    this.lambda = .02 * mean / NN;
  }
  score(frame, cx, cy, size, model = this) {
    this.sample(frame, cx, cy, size);
    const R = pair();
    this.F.forEach((f, c) => { const a = model.A[c]; for (let k = 0; k < NN; k++) { R.re[k] += a.re[k] * f.re[k] - a.im[k] * f.im[k]; R.im[k] += a.re[k] * f.im[k] + a.im[k] * f.re[k]; } });
    for (let k = 0; k < NN; k++) { const d = model.B[k] + this.lambda; R.re[k] /= d; R.im[k] /= d; }
    fft2(R.re, R.im, -1);
    let best = -1e9, at = 0, top = -1e9; for (let k = 0; k < NN; k++) { const v = R.re[k] * near[k]; if (v > top) { top = v; best = R.re[k]; at = k; } }
    const ix = at % N, iy = at / N | 0, g = (x, y) => R.re[((y + N) % N) * N + (x + N) % N];
    const sub = (l, c, r) => { const d = l - 2 * c + r; return Math.abs(d) < 1e-9 ? 0 : Math.max(-.5, Math.min(.5, .5 * (l - r) / d)); };
    const step = size * PAD / N;
    return { v: best / NN, size, x: cx + (ix - N / 2 + sub(g(ix - 1, iy), best, g(ix + 1, iy))) * step, y: cy + (iy - N / 2 + sub(g(ix, iy - 1), best, g(ix, iy + 1))) * step };
  }
  // how much of the circle has the rat's colours (0 to 1)
  colour(f, cx, cy, size, by = this.slow) {
    let sum = 0, n = 0;
    for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) {
      if (i * i + j * j > 36) continue; const x = Math.round(cx + i * size / 14), y = Math.round(cy + j * size / 14); n++;
      if (x < 0 || y < 0 || x >= f.width || y >= f.height) continue;
      const p = (y * f.width + x) * 4; sum += by[(f.data[p] >> 4) << 8 | (f.data[p + 1] >> 4) << 4 | f.data[p + 2] >> 4];
    }
    return sum / n;
  }
  // 1 means "just like the rat"; shape and colour both have to agree
  trust(frame, r) { return Math.min(1.2, r.v / this.ref) * Math.min(1.2, this.colour(frame, r.x, r.y, r.size) / this.tint); }
  // the places within reach that have most of the rat's colours
  places(f, reach) {
    const q = Math.max(2, this.size / 4), list = [];
    for (let y = Math.max(0, this.y - reach); y < Math.min(f.height, this.y + reach); y += q) for (let x = Math.max(0, this.x - reach); x < Math.min(f.width, this.x + reach); x += q) list.push({ x, y, c: this.colour(f, x, y, this.size) });
    list.sort((a, b) => b.c - a.c); const top = [];
    for (const p of list) { if (p.c < this.tint * .5 || top.length === 8) break; if (top.every(o => Math.hypot(o.x - p.x, o.y - p.y) > this.size * .5)) top.push(p); }
    return top;
  }
  step(frame) {
    let top = null;
    this.turn = !this.turn; // on a strong match, look for bigger and smaller on alternate frames; otherwise both
    for (const k of this.sure > .85 ? [1, this.turn ? 1.035 : 1 / 1.035] : [1, 1.035, 1 / 1.035]) { const r = this.score(frame, this.x, this.y, this.size * k); r.w = r.v * (k === 1 ? 1 : .985); if (!top || r.w > top.w) top = r; }
    let sure = this.trust(frame, top), bar = this.lost ? 0.34 : 0.3;
    if (sure < bar) { // lost: scan for the rat, wider the longer it has been gone
      bar = 0.34; sure = 0;
      for (const p of this.places(frame, this.size * (1.5 + this.lost * .25))) for (const model of [this, this.first]) {
        let r = this.score(frame, p.x, p.y, this.size, model); r = this.score(frame, r.x, r.y, this.size, model);
        const t = this.trust(frame, r) * Math.exp(-.5 * (Math.hypot(r.x - this.x, r.y - this.y) / (this.size * Math.min(1.8, .8 + this.lost * .06))) ** 2); if (t > sure) { sure = t; top = r; }
      }
    }
    const ok = sure >= bar && top.x > 0 && top.y > 0 && top.x < frame.width && top.y < frame.height;
    this.sure = ok ? sure : 0;
    if (ok) {
      this.x = top.x; this.y = top.y; this.lost = 0;
      this.size = Math.max(this.size0 * .35, Math.min(this.size0 * 3, this.size + (top.size - this.size) * (sure > .6 ? .2 : .05)));
      const tone = this.colour(frame, this.x, this.y, this.size) / this.tint; const like0 = this.colour(frame, this.x, this.y, this.size, this.marked) / this.tint0; if (like0 > .7 && (sure > .6 || tone > 0.8)) { // learn while it still has the rat's colours, so a turning head is not forgotten
        this.ref += (top.v - this.ref) * .02; if (sure > .6) this.tint += (tone * this.tint - this.tint) * .02; this.learn(frame, .03);
        for (let b = 0; b < 4096; b++) this.slow[b] += (this.like[b] - this.slow[b]) * .01; // follows slow changes in light
      }
    } else this.lost++;
    return { x: this.x, y: this.y, size: this.size, ok };
  }
}
