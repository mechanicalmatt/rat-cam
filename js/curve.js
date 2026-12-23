// The zoom line: one line for the whole video, high when the camera is close. Swipe across to draw it,
// pull it up or down to bend it, and slide the knobs to move a cut.
import { STEP, CLOSEST, shotAt } from './camera.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), TOP = Math.log(CLOSEST), LONG = 18, PART = 12, PAD = 20; // PAD lines it up with the timeline above

export function curve(c, o) { // o: plan(), dur(), time(), beats(), seek(t), show(Z), drawn(Z, touched), moved(from, to), tapped(t, onCut)
  let g = null; const dpr = () => window.devicePixelRatio || 1;
  // long videos show a 12 second part around the current moment
  const part = () => { if (g) return g.part; const d = o.dur(); if (d <= LONG) return [0, d]; const a = clamp(o.time() - PART / 2, 0, d - PART); return [a, a + PART]; };
  const box = () => { const b = c.getBoundingClientRect(); return { w: b.width, h: b.height, x: b.left, y: b.top }; }, KNOB = 22, FOOT = 8;
  const toT = (x, w) => { const [a, b] = part(); return clamp(a + (x - PAD) / (w - PAD * 2) * (b - a), 0, o.dur()); }, toX = (t, w) => { const [a, b] = part(); return PAD + (t - a) / (b - a) * (w - PAD * 2); };
  const toY = (z, h) => KNOB + (1 - Math.log(z) / TOP) * (h - KNOB - FOOT), toZ = (y, h) => Math.exp(clamp(1 - (y - KNOB) / (h - KNOB - FOOT), 0, 1) * TOP);
  const where = e => { const b = box(); return { x: clamp(e.clientX - b.x, 0, b.w), y: e.clientY - b.y, ...{ w: b.w, h: b.h } }; };

  c.onpointerdown = e => {
    if (g) return; e.preventDefault(); c.setPointerCapture(e.pointerId); const p = where(e), plan = o.plan();
    const cut = p.y < KNOB + 14 ? plan.marks.filter(m => m.i).map(m => ({ m, d: Math.abs(toX(m.i * STEP, p.w) - p.x) })).filter(q => q.d < 20).sort((a, b) => a.d - b.d)[0] : null;
    g = { id: e.pointerId, part: part(), from: p, last: p, mode: null, cut: cut?.m, Z: Float64Array.from(plan.Z), base: plan.Z, hit: new Uint8Array(plan.n) }; o.pause();
  };
  c.onpointermove = e => {
    if (!g || e.pointerId !== g.id) return; const p = where(e), dx = p.x - g.from.x, dy = p.y - g.from.y, plan = o.plan(), n = plan.n;
    if (!g.mode) { if (Math.hypot(dx, dy) < 7) return; g.mode = g.cut ? 'cut' : Math.abs(dy) > Math.abs(dx) ? 'bend' : 'draw'; }
    if (g.mode === 'cut') { let t = toT(p.x, p.w); for (const b of o.beats()) if (Math.abs(b - t) < .08) { t = b; break; } g.to = t; o.seek(t); return; }
    const t = toT(g.mode === 'bend' ? g.from.x : p.x, p.w);
    if (g.mode === 'bend') { // a soft pull inside this shot; a short shot moves as one piece
      const s = shotAt(plan, t), len = (s.to - s.from) * STEP, reach = clamp(len * .22, .25, .9) / STEP, mid = t / STEP, pull = -dy / (p.h - KNOB - FOOT) * TOP; g.Z.set(g.base);
      for (let i = s.from; i < s.to; i++) { const w = len < 1.6 ? 1 : Math.exp(-(((i - mid) / reach) ** 2) / 2); if (w > .02) { g.Z[i] = clamp(g.base[i] * Math.exp(pull * w), 1, CLOSEST); g.hit[i] = 1; } }
    } else { // follow the finger between the last two places
      const a = toT(g.last.x, p.w) / STEP, b = t / STEP, za = Math.log(toZ(g.last.y, p.h)), zb = Math.log(toZ(p.y, p.h));
      for (let i = Math.ceil(Math.min(a, b)); i <= Math.min(n - 1, Math.max(a, b)); i++) { const k = Math.abs(b - a) < .01 ? 1 : (i - a) / (b - a); g.Z[i] = Math.exp(za + (zb - za) * k); g.hit[i] = 1; }
      g.last = p;
    }
    o.show(g.Z); o.seek(t);
  };
  const end = e => {
    if (!g || e.pointerId !== g.id) return; const d = g, p = d.last, plan = o.plan(); g = null; if (e.type === 'pointercancel') { o.show(null); return; }
    if (!d.mode) { const [a, b] = d.part; if (d.cut) o.tapped(d.cut.i * STEP, true); else o.tapped(clamp(a + (d.from.x - PAD) / (p.w - PAD * 2) * (b - a), 0, o.dur()), false); return; }
    if (d.mode === 'cut') { o.moved(d.cut.i * STEP, d.to); return; }
    if (d.mode === 'draw') smoothOut(d, plan);
    o.drawn(d.Z, d.hit);
  };
  c.onpointerup = c.onpointercancel = end;

  return function draw(plan, t, Zlive) {
    const r = dpr(), W = c.clientWidth, H = c.clientHeight; if (c.width !== Math.round(W * r)) c.width = Math.round(W * r); if (c.height !== Math.round(H * r)) c.height = Math.round(H * r);
    const x = c.getContext('2d'), Z = Zlive || plan.Z, [a, b] = part(), marks = plan.marks.filter(m => m.i); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, W, H);
    x.fillStyle = '#1d2128'; x.beginPath(); x.roundRect(0, 0, W, H, 10); x.fill(); x.save(); x.clip();
    x.fillStyle = '#ffffff0d'; for (const z of [1, 2, 4]) x.fillRect(0, toY(z, H), W, 1);
    x.fillStyle = '#4b5361'; for (const q of o.beats()) if (q >= a && q <= b) x.fillRect(toX(q, W), H - 5, 1, 5);
    const i0 = Math.max(0, Math.floor(a / STEP)), i1 = Math.min(plan.n - 1, Math.ceil(b / STEP)), starts = new Set(marks.map(m => m.i)), path = new Path2D(), fill = new Path2D(); let from = i0;
    const close = (s, e) => { fill.lineTo(toX(e * STEP, W), H); fill.lineTo(toX(s * STEP, W), H); fill.closePath(); };
    for (let i = i0; i <= i1; i++) { const X = toX(i * STEP, W), Y = toY(Z[i], H); if (i === i0 || starts.has(i)) { if (i !== i0) close(from, i - 1); path.moveTo(X, Y); fill.moveTo(X, Y); from = i; } else { path.lineTo(X, Y); fill.lineTo(X, Y); } } close(from, i1);
    x.fillStyle = '#e3b04b1f'; x.fill(fill); x.strokeStyle = '#e3b04b'; x.lineWidth = 3; x.lineJoin = 'round'; x.lineCap = 'round'; x.stroke(path);
    for (const m of marks) { const live = g?.cut === m && g.to !== undefined, X = toX(live ? g.to : m.i * STEP, W); x.strokeStyle = live ? '#fff' : '#a5acb8'; x.lineWidth = 1; x.setLineDash([3, 4]); x.beginPath(); x.moveTo(X, 14); x.lineTo(X, H); x.stroke(); x.setLineDash([]); x.fillStyle = live ? '#fff' : '#a5acb8'; x.beginPath(); x.roundRect(X - 6, 4, 12, 12, 4); x.fill(); }
    x.font = '12px system-ui, sans-serif'; x.textBaseline = 'middle'; const label = (s, y) => { x.lineWidth = 4; x.strokeStyle = '#1d2128'; x.strokeText(s, 8, y); x.fillStyle = '#a5acb8'; x.fillText(s, 8, y); }; label('Closer', KNOB + 8); label('Wider', H - 14);
    x.fillStyle = '#0f1115b0'; if (plan.from > a) x.fillRect(0, 0, toX(plan.from, W), H); if (plan.to < b) x.fillRect(toX(plan.to, W), 0, W, H); // cut off, so not in the finished video
    const P = toX(t, W); x.fillStyle = '#fff'; x.fillRect(P - 1, 0, 2, H); x.restore();
  };
}

// takes the wobble out of a finger stroke and eases it into the line on both sides, without blurring any cut
function smoothOut(d, plan) {
  const { Z, base, hit } = d, n = plan.n, shots = plan.marks.map(m => m.i).sort((a, b) => a - b).map((s, k, l) => [s, l[k + 1] ?? n]);
  for (const [s, e] of shots) {
    let a = s; while (a < e && !hit[a]) a++; let b = e - 1; while (b >= s && !hit[b]) b--; if (a > b) continue;
    const L = Array.from({ length: e - s }, (_, i) => Math.log(Z[s + i])), R = 9, near = i => { let v = 0, w = 0; for (let j = Math.max(0, i - R); j <= Math.min(L.length - 1, i + R); j++) { const q = Math.exp(-(((j - i) / 4) ** 2) / 2); v += L[j] * q; w += q; } return Math.exp(v / w); };
    for (let i = Math.max(s, a - R); i < Math.min(e, b + R + 1); i++) { Z[i] = near(i - s); hit[i] = 1; }
  }
}
