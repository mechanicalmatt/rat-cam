import { Clip, mend } from './media.js';
import { makePlan, versions, dancing, viewAt, at, frame, render, headAt, shotAt, cutNear, STEP } from './camera.js';
import { curve } from './curve.js';
import * as trail from './trail.js';
import { send } from './inbox.js';
import { understand, stamp } from './words.js';
import { Drift, measure, blend, toSettings } from './style.js';

const $ = id => document.getElementById(id), video = $('video');
const st = { clip: null, marks: [], raw: [], track: [], song: null, options: [], s: null, edits: [], plan: null, past: [], screen: 'start', holdFrom: null, drag: null, live: null, aim: false };
let teach = null, ring = null, markAt = 0, markPic = null, fixing = false, url = null, ready = null;
export const app = { st, load, video, learn }; // used by the test page

function show(name) { st.screen = name; for (const s of document.querySelectorAll('section')) s.classList.toggle('on', s.id === name); }
function fail(e) { console.error(e); show('start'); video.pause(); $('problem').textContent = /^[A-Z].{25,}\.$/.test(e.message || '') ? e.message : 'Something went wrong while reading that video. Pick it again, and keep this page open until it finishes.'; trail.add(`Problem: ${e.name} ${e.message}${st.clip ? `, ${st.clip.video?.codec} ${st.clip.W} by ${st.clip.H} at ${Math.round(st.clip.fps)}${st.clip.trouble ? ', first ' + st.clip.trouble : ''}` : ''}`); $('problem').hidden = false; }
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };

// inside Rat Hub, this page is one part of the app: it shares the menu, the front code and the trail of steps
if (/\/cam\/(index\.html)?$/.test(location.pathname)) {
  let known = true; try { known = !!localStorage.getItem('rat-hub-in'); } catch {} if (!known) location.replace('../');
  for (const e of document.querySelectorAll('.inside')) e.hidden = false;
}

// ---- choose
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) load(f).catch(fail); };
async function load(file) {
  teach = null;
  $('problem').hidden = true; st.clip?.close(); st.clip = null;
  const clip = await Clip.open(file); if (clip.dur < 1) throw new Error('That video is shorter than a second. Pick a longer one.');
  Object.assign(st, { clip, marks: [], raw: [], song: null, edits: [], past: [], holdFrom: null });
  if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(file); video.src = url; video.muted = true; video.load();
  const old = store.get('clips', []).find(c => c.id === id(file));
  if (old) { st.raw = old.raw.map(([t, x, y, size, ok]) => ({ t, x, y, size, ok: !!ok })); st.marks = old.marks; st.song = await clip.song(); settle(); if (old.s) { openEditor(old.s, old.edits); say('Picked up where you left off.'); } else openPick(); return; }
  await openMark(0); clip.start(); clip.song();
}
const id = f => `${f.name}|${f.size}`;
function remember() {
  const c = { id: id(st.clip.file), marks: st.marks, s: st.s, edits: st.edits, raw: st.raw.map(p => [+p.t.toFixed(4), +p.x.toFixed(4), +p.y.toFixed(4), +p.size.toFixed(4), p.ok ? 1 : 0]) };
  const list = [c, ...store.get('clips', []).filter(q => q.id !== c.id)].slice(0, 5);
  while (list.length && !store.set('clips', list)) list.pop();
}

// ---- learn from finished videos
$('examples').onchange = e => { const l = [...e.target.files]; e.target.value = ''; if (l.length) learn(l).catch(fail); };
async function learn(files) {
  $('problem').hidden = true; video.pause(); teach = { files, at: 0, done: 0, missed: [] }; await nextExample();
}
async function nextExample() {
  const q = teach; if (!q) return;
  for (; q.at < q.files.length; q.at++) {
    try { st.clip?.close(); st.clip = await Clip.open(q.files[q.at]); if (st.clip.dur < 3) throw new Error('shorter than 3 seconds'); await openMark(0); st.clip.start(); st.clip.song(); return; } catch (e) { console.warn(e); q.missed.push(`${q.files[q.at].name} could not be used: it is too short or not a video this phone can play.`); }
  }
  teach = null; st.clip = null; show('start'); listExamples();
  $('taught').textContent = (q.done ? 'Learned. Your next video will have a version made this way.' : 'Nothing was learned.') + q.missed.map(m => ' ' + m).join('');
}
async function study(mark) {
  const q = teach, clip = st.clip, file = q.files[q.at]; let lock = null;
  try {
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    $('workTitle').textContent = q.files.length > 1 ? `Learning from video ${q.at + 1} of ${q.files.length}` : 'Learning from your video'; $('workStop').hidden = true; $('bar').value = 0; show('work');
    const pic = $('workPic'), g = pic.getContext('2d'); pic.width = clip.w; pic.height = clip.h;
    const look = (from, share) => (k, p) => { $('bar').value = from + k * share; g.drawImage(clip.view, 0, 0); if (p) circle(g, p.x * pic.width, p.y * pic.height, p.size * pic.width / 2); };
    const before = mark.t > .04 ? await clip.follow(mark, 0, look(0, .2)) : [], after = await clip.follow(mark, clip.dur + 1, look(.2, .4)), raw = [...before.filter(p => p.t < after[0].t - .001), ...after], track = mend(raw);
    const song = await clip.song(), drift = new Drift(), rows = [];
    await clip.each((t, f) => { const p = headAt(track, t); rows.push({ ...p, t, ...drift.step(f, p) }); }, look(.6, .4));
    const list = store.get('examples', []).filter(e => e.id !== id(file)); list.push({ id: id(file), name: file.name, ...measure(rows, song, clip.H / clip.W) });
    if (!store.set('examples', list.slice(-12))) throw new Error('This browser did not let the app remember your examples.'); q.done++;
  } catch (e) { console.warn(e); q.missed.push(`The rat got lost in ${file.name}. Add it again and fit the circle closely to the head.`); } finally { lock?.release?.().catch(() => {}); }
  q.at++; await nextExample().catch(fail);
}
function listExamples() {
  const own = store.get('examples', []);
  $('exampleList').replaceChildren(...own.map((e, i) => {
    const b = document.createElement('button'); b.className = 'chip'; b.textContent = `${e.name.length > 22 ? e.name.slice(0, 20) + '…' : e.name} ✕`; b.setAttribute('aria-label', 'Forget ' + e.name);
    b.onclick = () => { own.splice(i, 1); store.set('examples', own); $('taught').textContent = ''; listExamples(); }; return b;
  }));
}

// ---- mark the head
async function openMark(t, fix = false) {
  fixing = fix; ring = null; markAt = t; $('ringTime').max = Math.max(0, st.clip.dur - .05); $('ringTime').value = t; $('markGo').disabled = true; $('markTitle').textContent = 'Tap the rat’s head'; $('markGo').textContent = teach ? 'Learn this style' : 'Follow the rat'; show('mark'); await markFrame();
}
let busy = false;
async function markFrame() {
  if (busy) return; busy = true;
  try { let t; do { t = markAt; markPic = await st.clip.still(t); drawMark(); } while (t !== markAt); } finally { busy = false; }
}
function drawMark() {
  if (!markPic) return; const c = $('markPic'); if (c.width !== markPic.width || c.height !== markPic.height) { c.width = markPic.width; c.height = markPic.height; } const g = c.getContext('2d'); g.drawImage(markPic, 0, 0);
  if (ring) circle(g, ring.x * c.width, ring.y * c.height, ring.size * c.width / 2);
}
function circle(g, x, y, r) { const w = Math.max(2, g.canvas.width / 160); g.lineWidth = w * 2; g.strokeStyle = '#000a'; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); g.lineWidth = w; g.strokeStyle = '#e3b04b'; g.stroke(); }
const size = () => $('ringSize').value / 100;
$('markPic').onpointerdown = $('markPic').onpointermove = e => {
  if (e.type === 'pointermove' && !e.buttons) return; const b = e.target.getBoundingClientRect();
  ring = { x: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), y: Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)), size: size() };
  $('markTitle').textContent = 'Fit the circle to the head'; $('markGo').disabled = false; drawMark();
};
$('ringSize').oninput = () => { if (ring) { ring.size = size(); drawMark(); } };
$('ringTime').oninput = e => { markAt = +e.target.value; ring = null; $('markGo').disabled = true; $('markTitle').textContent = 'Tap the rat’s head'; markFrame().catch(fail); };
$('markBack').onclick = () => { teach = null; show(fixing ? 'edit' : 'start'); };
$('markGo').onclick = async () => {
  const mark = { ...ring, t: markAt }; let lock = null; if (teach) return study(mark);
  try {
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    $('workTitle').textContent = 'Following the rat'; $('workStop').hidden = true; $('bar').value = 0; show('work');
    const pic = $('workPic'), src = st.clip.view; pic.width = src.width; pic.height = src.height; const g = pic.getContext('2d');
    const look = (from, share) => (k, p) => { $('bar').value = from + k * share; g.drawImage(src, 0, 0); if (p) circle(g, p.x * pic.width, p.y * pic.height, p.size * pic.width / 2); };
    const next = st.marks.filter(m => m.t > mark.t + .05).sort((a, b) => a.t - b.t)[0], end = next ? next.t : Infinity, stop = Math.min(end, st.clip.dur + 1), early = !st.marks.some(m => m.t <= mark.t + .05), backShare = early ? mark.t / (early && !next ? st.clip.dur : stop) : 0;
    const before = early && mark.t > .04 ? await st.clip.follow(mark, 0, look(0, backShare)) : [], after = await st.clip.follow(mark, stop, look(backShare, 1 - backShare));
    const from = after[0]?.t ?? mark.t;
    st.raw = [...(early ? before.filter(p => p.t < from - .001) : st.raw.filter(p => p.t < from - .001)), ...after, ...st.raw.filter(p => p.t >= end)];
    st.marks = [...st.marks.filter(m => Math.abs(m.t - mark.t) > .05), mark];
    if (!st.raw.length) throw new Error('No frames could be read from that video.');
    st.song ||= await st.clip.song(); settle();
    if (fixing) { replan(); remember(); show('edit'); say('The rat is being followed again from there.'); } else { remember(); openPick(); }
  } catch (e) { fail(e); } finally { lock?.release?.().catch(() => {}); }
};
function settle() {
  st.track = mend(st.raw); const list = versions(st.song, dancing(st.track)), own = store.get('examples', []);
  if (own.length) { list.pop(); list.unshift({ name: 'Like your examples', note: own.length > 1 ? `Learned from ${own.length} of your videos` : 'Learned from your video', s: toSettings(blend(own, st.song), { track: st.track, W: st.clip.W, H: st.clip.H, song: st.song }) }); }
  const cut = trimmed(); for (const o of list) Object.assign(o.s, cut);
  st.options = list.map(o => ({ ...o, plan: plan(o.s, []) }));
}
// from the first note to the last, unless that leaves too little or changes nothing
function trimmed() { const d = st.clip.dur, n = st.song.notes; if (!n || n.to - n.from < 3) return { from: 0, to: d }; return { from: n.from < .1 ? 0 : n.from, to: d - n.to < .15 ? d : n.to }; }
const span = () => ({ from: 0, to: st.clip.dur, ...(st.screen === 'edit' ? st.plan : st.options[0]?.plan) }), inside = t => { const { from, to } = span(); return Math.max(from, Math.min(to - .04, t)); };
const plan = (s, edits) => makePlan({ track: st.track, song: st.song, W: st.clip.W, H: st.clip.H, dur: st.clip.dur, s, edits });

// ---- pick one of four
function openPick() {
  $('grid').replaceChildren(...st.options.map(o => {
    const b = document.createElement('button'), c = document.createElement('canvas'), t = document.createElement('b'), n = document.createElement('span');
    c.width = 360; c.height = 640; t.textContent = o.name; n.textContent = o.note; o.canvas = c; b.className = 'card'; b.append(c, t, n); b.onclick = () => openEditor({ ...o.s }, []); return b;
  }));
  show('pick'); video.currentTime = span().from; video.muted = true; $('pickSound').textContent = 'Sound on'; video.play().catch(() => {});
}
$('pickSound').onclick = () => { video.muted = !video.muted; $('pickSound').textContent = video.muted ? 'Sound on' : 'Sound off'; if (video.paused) video.play().catch(() => {}); };
$('pickBack').onclick = () => { video.pause(); show('start'); };

// ---- edit
function openEditor(s, edits) { Object.assign(st, { s: { ...s }, edits: [...edits], past: [], holdFrom: null }); video.muted = false; aiming(false); replan(); remember(); show('edit'); sizeLine(); if (video.currentTime < st.plan.from || video.currentTime > st.plan.to - .04) seek(st.plan.from); say((st.plan.from > 0 || st.plan.to < st.clip.dur - .001 ? 'Trimmed to the first and last note. Drag the gold ends to change that. ' : '') + 'Swipe across the zoom line to draw the zoom.'); if (!video.paused) video.play().catch(() => {}); }
function replan() {
  st.plan = plan(st.s, st.edits); for (const r of document.querySelectorAll('[data-s]')) r.value = st.s[r.dataset.s] ?? 0;
  $('undo').disabled = !st.past.length;
  $('edits').replaceChildren(...st.edits.map((e, i) => {
    const b = document.createElement('button'); b.className = 'chip mine';
    b.textContent = NAMES[e.kind](e) + ' ✕'; b.setAttribute('aria-label', 'Remove change: ' + b.textContent.slice(0, -2));
    b.onclick = () => change(() => st.edits.splice(i, 1)); return b;
  }));
  const min = st.plan.shape.w / Math.max(...st.plan.Z) * st.clip.W;
  $('sharp').textContent = min >= 1075 ? 'Full sharpness the whole way through.' : min > 800 ? 'Slightly soft at the closest moments. Filming in 4K fixes that.' : 'Soft at the closest moments. Zoom out a little, or film in 4K.';
}
const WAYS = { in: 'Slow zoom in', out: 'Slow zoom out', close: 'Closer', wide: 'Wider', steady: 'Steady' };
const NAMES = { way: e => `${stamp(e.a)} to ${stamp(e.b)} ${WAYS[e.way].toLowerCase()}`, spot: e => `${stamp(e.t)} camera placed`, hold: e => `${stamp(e.a)} to ${stamp(e.b)} held still`, zoom: e => `${stamp(e.a)} to ${stamp(e.b)} ${e.by > 1 ? 'closer' : 'wider'}`, line: () => 'Zoom drawn by hand', cut: e => `${stamp(e.t)} cut added`, closeup: e => `${stamp(e.a)} close-up`, join: e => `${stamp(e.t)} cut removed`, shift: e => `Cut moved to ${stamp(e.to)}` };
function trimTo(k, t) { // moves where the finished video starts or ends
  const { from, to } = st.plan, d = st.clip.dur, v = k === 'from' ? Math.max(0, Math.min(t, to - 1)) : Math.min(d, Math.max(t, from + 1)); change(() => { st.s = { ...st.s, from, to, [k]: v }; }); for (const o of st.options) { Object.assign(o.s, { from: st.s.from, to: st.s.to }); o.plan = plan(o.s, []); }
  trail.add(`Moved the ${k === 'from' ? 'start' : 'end'} of the video`); say(`${k === 'from' ? 'Starts' : 'Ends'} at ${stamp(v)}. The finished video is ${(st.plan.to - st.plan.from).toFixed(1)} seconds long.`);
}
function change(fn) { st.past.push(JSON.stringify([st.s, st.edits])); if (st.past.length > 80) st.past.shift(); fn(); replan(); remember(); }
const say = t => { $('reply').textContent = t; trail.result(t); };
$('undo').onclick = () => { const p = st.past.pop(); if (!p) return; [st.s, st.edits] = JSON.parse(p); replan(); remember(); say('Undone.'); };
$('editBack').onclick = () => openPick();
$('play').onclick = () => { if (!video.paused) return video.pause(); if (video.currentTime < st.plan.from - .05 || video.currentTime > st.plan.to - .1) video.currentTime = st.plan.from; video.play().catch(() => {}); };
for (const r of document.querySelectorAll('[data-s]')) {
  let was = null; r.oninput = () => { was ??= JSON.stringify([st.s, st.edits]); st.s = { ...st.s, [r.dataset.s]: +r.value }; replan(); };
  r.onchange = () => { if (was) { st.past.push(was); was = null; replan(); remember(); } };
}
$('ask').onsubmit = e => {
  e.preventDefault(); const text = $('words').value.trim(); if (!text) return;
  if (/^undo\b/i.test(text)) { $('undo').click(); $('words').value = ''; return; }
  const m = /\b(start|begin|end|finish|stop)s?\b(?: it| the video)? (?:at|on) (?:the )?(?:(\d+:)?(\d+(?:\.\d+)?)|(first|last) note)/i.exec(text), n = m && st.song.notes;
  if (m && (m[3] || n)) { const k = /^(start|begin)/i.test(m[1]) ? 'from' : 'to'; trimTo(k, m[3] ? parseFloat(m[2] || 0) * 60 + +m[3] : /first/i.test(m[4]) ? n.from : n.to); seek(k === 'from' ? st.plan.from : inside(st.plan.to - 1)); $('words').value = ''; $('words').blur(); return; }
  const r = understand(text, { s: st.s, dur: st.clip.dur, now: video.currentTime });
  if (r.did.length) { change(() => { st.s = r.s; st.edits.push(...r.edits); }); $('words').value = ''; $('words').blur(); if (r.edits[0]) video.currentTime = Math.max(0, r.edits[0].a - 1); }
  say((r.did.length ? r.did.join('. ') + '.' : '') + (r.missed.length ? ` Didn’t understand “${r.missed.join(', ')}”. Try “less zoom”, “calmer”, or “hold still from 5 to 8”.` : ''));
};
$('hold').onclick = () => {
  const t = video.currentTime, b = $('hold');
  if (st.holdFrom === null) { st.holdFrom = t; b.textContent = 'Hold until here'; b.classList.add('live'); say(`Holding from ${stamp(t)}. Move to where the camera should start moving again, then tap “Hold until here”.`); return; }
  const a = Math.min(st.holdFrom, t), z = Math.max(st.holdFrom, t); st.holdFrom = null; b.textContent = 'Hold still from here'; b.classList.remove('live');
  if (z - a < .1) { say('Nothing held. Start and end were the same moment.'); return; }
  change(() => st.edits.push({ kind: 'hold', a, b: z })); say(`Camera holds still from ${stamp(a)} to ${stamp(z)}.`);
};
$('fix').onclick = () => { video.pause(); openMark(Math.min(video.currentTime, st.clip.dur - .05), true).catch(fail); };
// one tap swaps the camera move around the current moment and plays it; tapping again tries the next, and the last tap brings back the first
$('other').onclick = () => {
  const t = video.currentTime, last = st.edits.at(-1), again = last?.kind === 'way' && t > last.a - 1.2 && t < last.b + 1.2 ? last : null, ways = Object.keys(WAYS), { from, to } = st.plan; let a, b;
  if (again) ({ a, b } = again); else { const s = shotAt(st.plan, t); a = Math.max(from, s.from * STEP); b = Math.min(to, s.to * STEP); if (b - a > 6) { a = Math.max(a, t - 2.2); b = Math.min(b, a + 4.4); if (b - a < 4.4) a = Math.max(from, s.from * STEP, b - 4.4); } }
  if (b - a < .3) { say('Too short to change. Move along a little.'); return; }
  let way; if (again) way = ways[ways.indexOf(again.way) + 1]; else { const Z = st.plan.Z, r = Z[Math.min(st.plan.n - 1, Math.round(b / STEP) - 2)] / Z[Math.round(a / STEP) + 1]; way = r > 1.02 ? 'out' : 'in'; }
  change(() => { if (again) st.edits.pop(); if (way) st.edits.push({ kind: 'way', a, b, way }); });
  trail.add(`Tried another move at ${stamp(a)}`); say(way ? `${WAYS[way]}, ${stamp(a)} to ${stamp(b)}. Tap again for a different one.` : 'Back to how it was.'); video.currentTime = Math.max(from, a - .8); video.play().catch(() => {});
};
$('guides').onclick = () => { const on = $('guide').hidden; $('guide').hidden = !on; $('guides').setAttribute('aria-pressed', on); };

// drag the picture to move the camera, pinch or scroll to zoom
const touch = new Map(), pic = $('pic'); pic.width = 720; pic.height = 1280;
function grab() {
  if (st.drag) return; video.pause(); const t = video.currentTime, p = at(st.plan, t), v = frame(st.plan, p);
  st.drag = { t, moved: false, p: { ...p, x: v.x + st.s.tx * v.w, y: v.y + st.s.ty * v.h } };
}
function nudge(dx, dy, zoom) {
  const d = st.drag, k = d.p, v = frame(st.plan, k), lim = (a, lo, hi) => Math.max(lo, Math.min(hi, a)); d.moved = true;
  k.z = lim(k.z * zoom, 1, 8); const w = st.plan.shape.w / k.z, h = st.plan.shape.h / k.z;
  k.x = lim(k.x - dx * v.w, st.s.tx * w, 1 - (1 - st.s.tx) * w); k.y = lim(k.y - dy * v.h, st.s.ty * h, 1 - (1 - st.s.ty) * h);
}
function drop() {
  const d = st.drag; st.drag = null; if (!d?.moved) return; const k = d.p, whole = shotAt(st.plan, d.t).whole;
  change(() => { st.edits = st.edits.filter(e => e.kind !== 'spot' || Math.abs(e.t - d.t) > .04); st.edits.push({ kind: 'spot', t: d.t, x: k.x, y: k.y, z: k.z }); }); say(whole ? 'This whole shot now looks there.' : `Camera placed at ${stamp(d.t)}. It eases in and out on its own.`);
}
pic.onpointerdown = e => { if (st.aim) { closeUp(e); return; } pic.setPointerCapture(e.pointerId); touch.set(e.pointerId, [e.clientX, e.clientY]); grab(); };
pic.onpointermove = e => {
  const was = touch.get(e.pointerId); if (!was || !st.drag) return; const now = [e.clientX, e.clientY], b = pic.getBoundingClientRect(), n = touch.size;
  const other = [...touch].find(([i]) => i !== e.pointerId)?.[1], zoom = other ? Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(20, Math.hypot(was[0] - other[0], was[1] - other[1])) : 1;
  if (!st.drag.moved && !other && Math.hypot(now[0] - was[0], now[1] - was[1]) < 4) return;
  nudge((now[0] - was[0]) / b.width / n, (now[1] - was[1]) / b.height / n, zoom); touch.set(e.pointerId, now);
};
pic.onpointerup = pic.onpointercancel = e => { touch.delete(e.pointerId); if (!touch.size) drop(); };
let wheel; pic.addEventListener('wheel', e => { e.preventDefault(); grab(); nudge(0, 0, Math.exp(-e.deltaY / 600)); clearTimeout(wheel); wheel = setTimeout(drop, 350); }, { passive: false });

// ---- timeline
const line = $('line'); function sizeLine() { const r = window.devicePixelRatio || 1; line.width = line.clientWidth * r; line.height = line.clientHeight * r; } addEventListener('resize', sizeLine);
let target = null; function seek(t) { target = t; if (!video.seeking) { video.currentTime = t; target = null; } } video.addEventListener('seeked', () => { if (target !== null) seek(target); });
// the gold ends are where the finished video starts and ends; each is held from its outer side, so moving through the video never grabs one
const PAD = 20; let trim = null;
line.onpointerdown = line.onpointermove = e => {
  const b = line.getBoundingClientRect(), x = e.clientX - b.left, w = b.width - PAD * 2, d = st.clip.dur, X = t => PAD + t / d * w, T = q => Math.max(0, Math.min(d, (q - PAD) / w * d)), { from, to } = st.plan;
  if (e.type === 'pointerdown') { line.setPointerCapture(e.pointerId); video.pause(); const l = x - X(from), r = x - X(to); trim = l < 2 && l > -30 ? { k: 'from', off: l } : r > -2 && r < 30 ? { k: 'to', off: r } : null; if (trim) return; } else if (!e.buttons) return;
  if (!trim) { seek(inside(T(x))); return; }
  let t = T(x - trim.off); const n = st.song.notes, near = [n?.from, n?.to, ...st.song.hits.map(h => h.t)].filter(q => q >= 0 && Math.abs(q - t) < d / w * 5).sort((p, q) => Math.abs(p - t) - Math.abs(q - t))[0]; if (near !== undefined) t = near;
  trim.t = trim.k === 'from' ? Math.min(t, to - 1) : Math.max(t, from + 1); seek(Math.min(trim.t, d - .04));
};
line.onpointerup = line.onpointercancel = e => { const m = trim; trim = null; if (m?.t === undefined || e.type !== 'pointerup') return; trimTo(m.k, m.t); seek(inside(m.t)); };
function drawLine(t) {
  const g = line.getContext('2d'), w = line.width, h = line.height, r = window.devicePixelRatio || 1, X = q => PAD * r + q / st.clip.dur * (w - PAD * 2 * r), from = X(trim?.k === 'from' && trim.t !== undefined ? trim.t : st.plan.from), to = X(trim?.k === 'to' && trim.t !== undefined ? trim.t : st.plan.to); g.clearRect(0, 0, w, h); g.fillStyle = '#15181d'; g.beginPath(); g.roundRect(0, 0, w, h, 8 * r); g.fill(); g.fillStyle = '#252a33'; g.fillRect(from, 0, to - from, h);
  g.fillStyle = '#e3b04b33'; for (const e of st.edits) if (e.b) g.fillRect(X(e.a), 0, X(e.b - e.a), h);
  if (st.holdFrom !== null) g.fillRect(Math.min(X(st.holdFrom), X(t)), 0, Math.abs(X(t) - X(st.holdFrom)), h);
  g.fillStyle = '#f2806f'; for (let i = 1; i < st.raw.length; i++) if (!st.raw[i].ok) g.fillRect(X(st.raw[i - 1].t), h - 4 * r, Math.max(1, X(st.raw[i].t - st.raw[i - 1].t) + 1), 4 * r);
  g.fillStyle = '#434b58'; g.fillRect(from, h / 2 - r, to - from, 2 * r); g.fillStyle = '#a5acb8'; g.fillRect(from, h / 2 - r, Math.max(0, X(t) - from), 2 * r);
  for (const [x, s] of [[from, -1], [to, 1]]) { g.fillStyle = '#e3b04b'; g.beginPath(); g.roundRect(s < 0 ? x - 14 * r : x, 0, 14 * r, h, s < 0 ? [6 * r, 0, 0, 6 * r] : [0, 6 * r, 6 * r, 0]); g.fill(); g.fillStyle = '#1d2128'; g.fillRect(x + s * 7 * r - r, h * .3, 2 * r, h * .4); }
  g.fillStyle = '#fff'; g.beginPath(); g.arc(X(t), h / 2, 7 * r, 0, 7); g.fill();
}

// ---- the zoom line
const undoable = () => { const e = st.edits.filter(q => q.kind === 'line'); st.edits = st.edits.filter(q => q.kind !== 'line'); return e[0]; };
const drawCurve = curve($('curve'), {
  plan: () => st.plan, dur: () => st.clip.dur, time: () => video.currentTime, beats: () => st.song?.beats || [], pause: () => video.pause(), seek: t => seek(inside(t)), show: Z => { st.live = Z; },
  drawn: (Z, hit) => { change(() => { const old = undoable(); st.edits.push({ kind: 'line', z: Array.from(Z, (z, i) => hit[i] || old?.z[i] ? +z.toFixed(3) : 0) }); }); st.live = null; trail.add('Drew on the zoom line'); say('Zoom changed. Tap Undo to go back.'); },
  moved: (from, to) => { change(() => { const e = st.edits.findLast(q => q.kind === 'shift' && Math.abs(q.to - from) < .02), last = e && st.edits.at(-1) === e; if (last) e.to = to; else st.edits.push({ kind: 'shift', from, to }); }); trail.add('Moved a cut'); say(`Cut moved to ${stamp(to)}.`); },
  tapped: (t, onCut) => { seek(Math.min(t + (onCut ? .01 : 0), st.clip.dur - .04)); if (onCut) say('Slide this knob to move the cut, or tap “Remove cut”.'); },
});
$('cut').onclick = () => {
  video.pause(); const t = video.currentTime, m = cutNear(st.plan, t); if (m) { change(() => st.edits.push({ kind: 'join', t: m.i * STEP })); say('Cut removed. The camera now glides through.'); return; }
  const n = st.plan.marks.length, was = st.edits.length; change(() => st.edits.push({ kind: 'cut', t })); if (st.plan.marks.length === n) { st.edits.length = was; st.past.pop(); replan(); remember(); say('Too close to the start, the end or another cut. Move along a little.'); return; } into(t); say('Cut added. Pull the line after it up or down to set how close it jumps.');
};
const into = t => seek(Math.min((Math.round(t / STEP) + .5) * STEP, st.clip.dur - .04)); // just inside a new shot, so the picture shows it
function aiming(on) { st.aim = on; $('close').classList.toggle('live', on); $('close').textContent = on ? 'Cancel' : 'Add a close-up'; pic.classList.toggle('aim', on); }
$('close').onclick = () => { video.pause(); aiming(!st.aim); say(st.aim ? 'Now tap the thing to show up close, like a hat or the trumpet.' : 'No close-up added.'); };
function closeUp(e) { // about a second, ending on a beat when there is one
  const b = pic.getBoundingClientRect(), a = video.currentTime, v = viewAt(st.plan, a), c = Math.cos(-v.r), s = Math.sin(-v.r), u = (e.clientX - b.left) / b.width - .5, w = ((e.clientY - b.top) / b.height - .5) * 16 / 9; aiming(false);
  if (st.clip.dur - a < .4) { say('Too close to the end for a close-up.'); return; }
  const x = v.x + (.5 + u * c - w * s) * v.w, y = v.y + (.5 + (u * s + w * c) * 9 / 16) * v.h, z = Math.min(7, Math.max(2.4, v.z * 2)), beat = (st.song.beats || []).filter(q => q - a > .7 && q - a < 1.3).sort((p, q) => Math.abs(p - a - 1) - Math.abs(q - a - 1))[0], end = Math.min(st.clip.dur, beat ?? a + 1);
  change(() => st.edits.push({ kind: 'closeup', a, b: end, x, y, z })); into(a); trail.add(`Added a close-up at ${stamp(a)}`); say('Close-up added. Slide its knobs to make it longer or shorter, or drag the picture to aim it.');
}

// ---- draw
function paint(c, v) { const g = c.getContext('2d'); render(g, v, video.videoWidth, video.videoHeight, c.width, c.height, (...a) => g.drawImage(video, ...a)); }
let shown = null; if (video.requestVideoFrameCallback) { const tick = (_, m) => { shown = m.mediaTime; video.requestVideoFrameCallback(tick); }; video.requestVideoFrameCallback(tick); }
function loop() {
  requestAnimationFrame(loop); if (!st.clip || video.readyState < 2) return;
  if (!video.paused && !video.seeking && (st.screen === 'pick' || st.screen === 'edit')) { const { from, to } = span(); if (video.currentTime >= to - .02 || video.currentTime < from - .1) video.currentTime = from; } const t = video.paused && target !== null ? target : video.paused || shown === null || Math.abs(shown - video.currentTime) > .3 ? video.currentTime : shown;
  if (st.screen === 'pick') for (const o of st.options) o.canvas && paint(o.canvas, viewAt(o.plan, t));
  if (st.screen === 'edit') { paint(pic, st.drag ? frame(st.plan, st.drag.p) : viewAt(st.live ? { ...st.plan, Z: st.live } : st.plan, t)); drawLine(t); drawCurve(st.plan, t, st.live); const near = !!cutNear(st.plan, t); if (near !== st.near) { st.near = near; $('cut').textContent = near ? 'Remove cut' : 'Cut here'; } $('clock').value = stamp(Math.floor(t)); $('play').textContent = video.paused ? 'Play' : 'Pause'; }
}
requestAnimationFrame(loop);

// ---- save
$('save').onclick = async () => {
  video.pause(); let lock = null, stopped = false; $('workTitle').textContent = 'Making your video'; $('workStop').hidden = false; $('bar').value = 0; show('work');
  const c = $('workPic'), peek = Math.min(st.plan.from + 1, st.plan.to), still = await st.clip.still(peek).catch(() => null); c.width = 360; c.height = 640; if (still) { const g = c.getContext('2d'); render(g, viewAt(st.plan, peek), still.width, still.height, 360, 640, (...a) => g.drawImage(still, ...a)); }
  $('workStop').onclick = () => { stopped = true; st.clip.stop(); };
  try {
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    const blob = await st.clip.save(st.plan, k => { $('bar').value = k; }); ready = new File([blob], `rat-cam-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.mp4`, { type: 'video/mp4' });
    app.file = ready;  const can = !!navigator.canShare?.({ files: [ready] }); $('share').hidden = !can; $('done').querySelector('p').hidden = !can;
    if ($('download').href) URL.revokeObjectURL($('download').href); $('download').href = URL.createObjectURL(ready); $('download').download = ready.name; show('edit'); $('done').showModal();
  } catch (e) { show('edit'); if (!stopped) console.error(e); say(stopped ? 'Stopped. Nothing was saved.' : `The video was not saved. ${e.message || ''}`); } finally { lock?.release?.().catch(() => {}); }
};
$('share').onclick = () => navigator.share({ files: [ready] }).catch(e => { if (e.name !== 'AbortError') { $('done').close(); say('Sharing did not open. Use “Save as a file” instead.'); } });

// ---- notes about the app, each with the last 12 steps
const SCREENS = { start: 'Edit a video', mark: 'Tap the head', work: 'the waiting screen', pick: 'Pick your favorite', edit: 'the editing screen' }, listNotes = () => $('noteList').replaceChildren(...store.get('notes', []).map(n => Object.assign(document.createElement('li'), { textContent: n.text || n }))); let before = [];
$('ideas').onclick = $('ideas2').onclick = () => { before = trail.steps(); $('steps').replaceChildren(...before.map(s => Object.assign(document.createElement('li'), { textContent: trail.line(s) }))); listNotes(); $('noteSay').textContent = 'It goes straight to the person who builds this app.'; $('notes').showModal(); };
$('sendNotes').onclick = async () => {
  const n = $('note').value.trim(), all = store.get('notes', []); if (n) { all.push({ text: n, at: new Date().toISOString(), screen: SCREENS[st.screen], steps: $('withSteps').checked ? before : [], phone: `Screen ${innerWidth} by ${innerHeight}` }); store.set('notes', all); $('note').value = ''; listNotes(); } if (!all.length) { $('noteSay').textContent = 'Write something first.'; return; }
  store.set('notes', []); listNotes(); $('noteSay').textContent = 'Sending…'; const t = await send(all); $('noteSay').textContent = t; trail.result(t);
};
trail.watch(() => SCREENS[st.screen]); trail.add('Opened the video editor');
listExamples();
