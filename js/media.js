// Reads the chosen video and writes the finished one. Everything happens on the phone.
import { Input, Output, ALL_FORMATS, BlobSource, BufferTarget, Mp4OutputFormat, CanvasSink, AudioBufferSink, CanvasSource, VideoSampleSink, EncodedPacketSink, EncodedAudioPacketSource } from '../vendor/mediabunny.min.js';
import { Tracker } from './tracker.js';
import { notes, readSong } from './song.js';
import { viewAt, render } from './camera.js';

// lets the screen update without the long waits timers get in a background page
const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
const SMALL = 480; // long side of the frames used for following
const ROOM = 96e6; // bytes of small frames kept in memory
const awake = () => document.hidden ? new Promise(r => { const f = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', f); setTimeout(r, 300); } }; document.addEventListener('visibilitychange', f); }) : null;
const within = (p, ms, why) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(why)), ms); })]).finally(() => clearTimeout(t)); };
const STUCK = 'This phone could not read that video. Close other apps and try again, or trim the clip in Photos and pick the trimmed one.';

// There are two ways to read a video. The quick one hands the file to the phone's decoder directly. Safari sometimes
// refuses that ("Decoder failure") for videos it can still play, or drops it when the person switches apps. So a failure
// is retried from the last good frame, and after that the phone's own player shows the frames instead.
export class Clip {
  els = {}; // one player for reading along and one for single pictures, so neither disturbs the other
  static async open(file) {
    const c = new Clip(); c.file = file; c.native = !('VideoDecoder' in window);
    c.input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    c.video = await c.input.getPrimaryVideoTrack().catch(() => null);
    if (!c.video) throw new Error('That file has no video this phone can read. Try another one.');
    if (!c.native && !await c.video.canDecode().catch(() => false)) c.native = true;
    c.audio = await c.input.getPrimaryAudioTrack();
    c.W = c.video.displayWidth; c.H = c.video.displayHeight; c.dur = await c.video.computeDuration(); c.first = await c.video.getFirstTimestamp();
    c.fps = (await c.video.computePacketStats(90)).averagePacketRate;
    const k = SMALL / Math.max(c.W, c.H); c.w = Math.round(c.W * k); c.h = Math.round(c.H * k);
    c.pad = document.createElement('canvas'); c.pad.width = c.w; c.pad.height = c.h; c.ctx = c.pad.getContext('2d', { willReadFrequently: true });
    c.view = document.createElement('canvas'); c.view.width = c.w; c.view.height = c.h; c.show = c.view.getContext('2d'); // the frame last looked at
    if (c.native) await c.player(); return c;
  }
  close() { this.shut = true; this.bank = null; for (const el of Object.values(this.els)) { el.pause(); el.removeAttribute('src'); el.load(); el.remove(); } this.els = {}; if (this.url) URL.revokeObjectURL(this.url); }

  // ---- the phone's own player
  async player(use = 'read') {
    if (this.els[use]) return this.els[use]; const el = document.createElement('video'); Object.assign(el, { muted: true, playsInline: true, preload: 'auto' }); el.setAttribute('playsinline', ''); el.className = 'reader'; el.setAttribute('aria-hidden', 'true');
    document.body.append(el); this.url ||= URL.createObjectURL(this.file); const up = new Promise((ok, no) => { el.onloadeddata = ok; el.onerror = () => no(new Error(STUCK)); }); el.src = this.url; el.load();
    el.onloadedmetadata = () => { el.currentTime = .001; el.play().then(() => el.pause()).catch(() => {}); }; // an iPhone loads no picture until it is asked to play
    try { await within(up, 15000, STUCK); } catch (e) { el.remove(); throw e; } return this.els[use] = el;
  }
  async seek(t, use) {
    const el = await this.player(use); el.pause(); const to = Math.min(Math.max(0, t + .002), el.duration - .001); if (Math.abs(el.currentTime - to) < 1e-4 && !el.seeking) return el;
    const painted = el.requestVideoFrameCallback ? new Promise(r => el.requestVideoFrameCallback(r)) : null, done = new Promise(r => el.addEventListener('seeked', r, { once: true })); el.currentTime = to;
    await awake(); await within(done, 10000, STUCK); if (painted) await Promise.race([painted, new Promise(r => setTimeout(r, 120))]); return el;
  }
  async *played(from, to) {
    const el = await this.seek(from), ready = []; let wake = null, over = false, last = -1; const ring = () => { wake?.(); wake = null; };
    const take = t => { if (t <= last + 1 / 34 || t > to) { if (t > to) over = true; return; } if (last >= 0 && t - last > .05) el.playbackRate = 1; last = t; // skipping frames, so slow down
      this.ctx.drawImage(el, 0, 0, this.w, this.h); ready.push([t, this.ctx.getImageData(0, 0, this.w, this.h)]); };
    take(from <= this.first ? this.first : from); el.playbackRate = this.fps < 33 ? 2 : 1; el.onended = () => { over = true; ring(); };
    let stop = false; const tick = (_, m) => { if (stop) return; take(m.mediaTime); ring(); if (!over) el.requestVideoFrameCallback(tick); };
    try {
      if (!el.requestVideoFrameCallback) throw 0; el.requestVideoFrameCallback(tick); await el.play();
      for (;;) { while (ready.length) { if (ready.length > 30 && !el.paused) el.pause(); yield ready.shift(); } if (over) return; if (el.paused && !el.ended) await el.play(); await within(new Promise(r => { wake = r; if (ready.length || over) ring(); }), 4000, STUCK).catch(async e => { if (!document.hidden) throw e; await awake(); await el.play(); }); }
    } catch (e) { // it would not play along, so step through instead
      stop = true; el.pause(); while (ready.length) yield ready.shift(); for (let t = Math.max(from, last + 1 / 30); t <= Math.min(to, this.dur - .01); t += 1 / 30) { await this.seek(t); take(t); while (ready.length) yield ready.shift(); }
    } finally { stop = true; el.pause(); el.onended = null; el.playbackRate = 1; }
  }

  // Small frames in time order, 30 a second at most, as [time, picture].
  async *frames(from = this.first, to = Infinity) {
    let last = -1, tries = 0; from = Math.max(from, this.first);
    while (!this.native) {
      const start = last < 0 ? from : last + 1e-4; let got = 0;
      try {
        for await (const { canvas, timestamp: t } of new CanvasSink(this.video, { width: this.w, height: this.h, fit: 'fill', poolSize: 3 }).canvases(start, to)) {
          if (this.shut) return; if (last >= 0 && t - last < 1 / 34) continue; last = t; got++; this.ctx.drawImage(canvas, 0, 0); yield [t, this.ctx.getImageData(0, 0, this.w, this.h)];
        }
        if (last >= 0) return; throw new Error('no frames');
      } catch (e) { if (this.shut) return; this.trouble = e.message; console.warn('reading', e); if (document.hidden) await awake(); else if (got > 20) tries = 0; if (++tries >= 2) this.native = true; }
    }
    yield* this.played(last < 0 ? from : last + 1 / 60, to);
  }

  // Starts reading as soon as a video is chosen, so most of the work is done by the time the head is marked.
  start() {
    if (this.bank) return this.bank; const b = this.bank = { list: [], over: false, whole: false, error: null, waiting: [] }, most = Math.floor(ROOM / (this.w * this.h * 2)), ring = () => { for (const f of b.waiting.splice(0)) f(); };
    (async () => {
      try {
        for await (const [t, f] of this.frames()) {
          const d = new Uint32Array(f.data.buffer), p = new Uint16Array(d.length); for (let i = 0; i < d.length; i++) { const v = d[i]; p[i] = (v >> 3 & 31) << 11 | (v >> 10 & 63) << 5 | v >> 19 & 31; }
          b.list.push({ t, p }); ring(); if (b.list.length >= most || this.shut) return; await breathe();
        }
        b.whole = true;
      } catch (e) { b.error = e; } finally { b.over = true; ring(); }
    })();
    return b;
  }
  async kept(i) { const b = this.start(); while (i >= b.list.length && !b.over) await new Promise(r => b.waiting.push(r)); if (i >= b.list.length && b.error) throw b.error; return b.list[i]; }
  unpack({ p }) { const f = this.spare ||= new ImageData(this.w, this.h), d = new Uint32Array(f.data.buffer); for (let i = 0; i < p.length; i++) { const v = p[i], r = v >> 11, g = v >> 5 & 63, b = v & 31; d[i] = 0xff000000 | (b << 3 | b >> 2) << 16 | (g << 2 | g >> 4) << 8 | (r << 3 | r >> 2); } return f; }
  async *walk(from = -1, to = Infinity) {
    let i = 0, last = -1; for (;; i++) { const k = await this.kept(i); if (!k) break; last = k.t; if (k.t > to) return; if (k.t >= from - .001) yield [k.t, this.unpack(k)]; }
    if (!this.bank.whole) for await (const f of this.frames(Math.max(from, last + 1 / 60), to)) yield f;
  }
  async still(t) {
    if (!this.native) try { const s = new CanvasSink(this.video, { width: Math.min(1080, this.W) }), r = await s.getCanvas(Math.max(t, this.first)); if (r) return r.canvas; } catch (e) { console.warn('still', e); this.trouble = e.message; }
    const el = await this.seek(t, 'look'), c = document.createElement('canvas'); c.width = Math.min(1080, this.W); c.height = Math.round(c.width * this.H / this.W); c.getContext('2d').drawImage(el, 0, 0, c.width, c.height); return c;
  }

  // Follow the marked spot from mark.t to `to` (later or earlier). Returns samples in time order.
  async follow(mark, to, progress) {
    const back = to < mark.t, out = [], w = this.w, h = this.h, note = (t, r) => out.push({ t, x: r.x / w, y: r.y / h, size: r.size / w, ok: r.ok }); let tr = null, paint = performance.now();
    const feed = async (t, frame) => {
      if (tr) note(t, tr.step(frame)); else { tr = new Tracker(frame, mark.x * w, mark.y * h, mark.size * w); note(t, { x: mark.x * w, y: mark.y * h, size: mark.size * w, ok: true }); }
      if (performance.now() - paint > 60) { this.show.putImageData(frame, 0, 0); progress?.(Math.abs(t - mark.t) / Math.max(.1, Math.abs(Math.min(to, this.dur) - mark.t)), out.at(-1)); await breathe(); paint = performance.now(); }
    };
    if (!back) { for await (const [t, f] of this.walk(mark.t, to)) await feed(t, f); return out; }
    // backward: straight from memory when the frames are there
    let i = 0, k; while ((k = await this.kept(i)) && k.t <= mark.t + .001) i++;
    if (k || this.bank.whole) { for (i--; i >= 0 && this.bank.list[i].t >= to; i--) await feed(this.bank.list[i].t, this.unpack(this.bank.list[i])); return out.reverse(); }
    for (let b = mark.t + .001; b > to; b -= 1.5) { // otherwise read short stretches and walk each one from its end
      const part = []; for await (const f of this.frames(Math.max(to, b - 1.5), b)) part.push(f);
      for (const [t, f] of part.reverse()) if (!out.length || t < out.at(-1).t - .001) await feed(t, f); // stretches share their edge frame
    }
    return out.reverse();
  }

  // hand every frame (30 a second at most) to fn
  async each(fn, progress) {
    let paint = performance.now(); for await (const [t, f] of this.walk()) { fn(t, f); if (performance.now() - paint > 60) { this.show.putImageData(f, 0, 0); progress?.(t / this.dur); await breathe(); paint = performance.now(); } }
  }

  song() { return this.heard ||= this.listen().catch(e => { console.warn('sound', e); return readSong(new Float32Array(0), 22050); }); } // no sound is no reason to stop
  async listen() {
    const none = () => readSong(new Float32Array(0), 22050);
    if (!this.audio || !await this.audio.canDecode()) return none();
    const rate = this.audio.sampleRate, step = Math.max(1, Math.round(rate / 22050)), r = rate / step, x = new Float32Array(Math.ceil(this.dur * r) + 1);
    for await (const { buffer, timestamp } of new AudioBufferSink(this.audio).buffers()) {
      const n = buffer.numberOfChannels, at = Math.round(timestamp * r), chans = Array.from({ length: n }, (_, c) => buffer.getChannelData(c));
      for (let i = 0; i + step <= buffer.length; i += step) { const p = at + i / step; if (p < 0 || p >= x.length) continue; let v = 0; for (const d of chans) for (let j = 0; j < step; j++) v += d[i + j]; x[p] = v / n / step; }
    }
    return { ...readSong(x, r), notes: notes(x, r) };
  }

  // Trim, crop and move only. The sound is copied across untouched when the format allows it.
  async save(plan, progress) {
    this.stopped = false; let tries = 0;
    while (!this.native) try { return await this.make(plan, progress); } catch (e) { if (this.stopped) throw e; console.warn('saving', e); this.trouble = e.message; if (document.hidden) await awake(); if (++tries >= 2 || !/decod/i.test(e.name + e.message)) this.native = true; }
    return this.make(plan, progress);
  }
  stop() { this.stopped = true; }
  canvas() { const c = document.createElement('canvas'); c.width = 1080; c.height = 1920; const g = c.getContext('2d', { alpha: false }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; return [c, g]; }
  get bitrate() { return this.fps > 40 ? 36e6 : 24e6; }
  // every frame between two times as [time, how long it shows, a function that draws it]
  async *full(from, to) {
    if (!this.native) { for await (const s of new VideoSampleSink(this.video).samples(from, to)) try { yield [s.timestamp, s.duration, (g, ...a) => s.draw(g, ...a)]; } finally { s.close(); } return; }
    const times = []; for await (const p of new EncodedPacketSink(this.video).packets(undefined, undefined, { metadataOnly: true })) if (p.timestamp >= 0 && p.timestamp < to) times.push(p.timestamp); times.sort((a, b) => a - b);
    const first = Math.max(0, times.findLastIndex(t => t <= from)); for (let i = first; i < times.length; i++) { const el = await this.seek(times[i]); yield [times[i], (times[i + 1] ?? times[i] + 1 / this.fps) - times[i], (g, ...a) => g.drawImage(el, ...a)]; }
  }
  async make(plan, progress) {
    if (!('VideoEncoder' in window)) throw new Error('This browser cannot save video. Update the iPhone to the newest iOS and open this page in Safari.');
    const { from = 0 } = plan, to = Math.min(plan.to ?? Infinity, this.dur), format = new Mp4OutputFormat({ fastStart: 'in-memory' }), target = new BufferTarget(), out = new Output({ format, target }), [canvas, g] = this.canvas(), { W, H } = this;
    const pic = new CanvasSource(canvas, { codec: 'avc', bitrate: this.bitrate }); out.addVideoTrack(pic); let sound = null;
    if (this.audio) { if (!format.getSupportedAudioCodecs().includes(this.audio.codec)) throw new Error('The sound in this clip could not be kept, so nothing was saved.'); sound = new EncodedAudioPacketSource(this.audio.codec); out.addAudioTrack(sound); }
    const halt = () => { if (this.stopped) throw new Error('Stopped'); }; await out.start();
    const show = async () => {
      let n = 0; for await (const [t, d, draw] of this.full(from, to)) { halt(); const at = Math.max(0, t - from), end = Math.min(t + d, to) - from; if (end - at < .001) continue; render(g, viewAt(plan, Math.max(t, from)), W, H, 1080, 1920, (...a) => draw(g, ...a)); await pic.add(at, end - at); progress?.(at / (to - from)); if (!(++n % 10)) await breathe(); }
      if (!n) throw new Error('decoder gave no frames'); pic.close();
    };
    const play = async () => { const config = await this.audio.getDecoderConfig(); for await (const p of new EncodedPacketSink(this.audio).packets()) { halt(); if (p.timestamp >= to) break; const at = p.timestamp - from; if (at > -p.duration / 2 && p.timestamp >= -p.duration / 2) await sound.add(p.clone({ timestamp: Math.max(0, at) }), { decoderConfig: config }); } sound.close(); };
    try { await Promise.all(sound ? [show(), play()] : [show()]); await out.finalize(); } catch (e) { await out.cancel().catch(() => {}); throw e; }
    return new Blob([target.buffer], { type: 'video/mp4' });
  }
}

// fill stretches where the rat was lost with a straight line between the good parts
export function mend(raw) {
  const out = raw.map(p => ({ ...p }));
  for (let i = 0; i < out.length; i++) {
    if (raw[i].ok) continue;
    let b = i; while (b < out.length && !raw[b].ok) b++;
    const p = raw[i - 1], q = raw[b];
    for (let j = i; j < b; j++) { const k = p && q ? (raw[j].t - p.t) / (q.t - p.t) : p ? 0 : 1, a = p || q, c = q || p; if (!a) break; for (const f of ['x', 'y', 'size']) out[j][f] = a[f] + (c[f] - a[f]) * k; }
    i = b;
  }
  return out;
}
