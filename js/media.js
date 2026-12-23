// Reads the chosen video and writes the finished one. Everything happens on the phone.
import { Input, Output, Conversion, ALL_FORMATS, BlobSource, BufferTarget, Mp4OutputFormat, CanvasSink, AudioBufferSink } from '../vendor/mediabunny.min.js';
import { Tracker } from './tracker.js';
import { readSong } from './song.js';
import { viewAt, render } from './camera.js';

// lets the screen update without the long waits timers get in a background page
const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
const SMALL = 480; // long side of the frames used for following
export class Clip {
  static async open(file) {
    if (!('VideoDecoder' in window)) throw new Error('This browser cannot edit video. Update the iPhone to the newest iOS and open this page in Safari.');
    const c = new Clip(); c.file = file;
    c.input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    c.video = await c.input.getPrimaryVideoTrack().catch(() => null);
    if (!c.video) throw new Error('That file has no video this phone can read. Try another one.');
    if (!await c.video.canDecode()) throw new Error('This device cannot play that kind of video. Try another one.');
    c.audio = await c.input.getPrimaryAudioTrack();
    c.W = c.video.displayWidth; c.H = c.video.displayHeight; c.dur = await c.video.computeDuration();
    c.fps = (await c.video.computePacketStats(90)).averagePacketRate;
    const k = SMALL / Math.max(c.W, c.H); c.w = Math.round(c.W * k); c.h = Math.round(c.H * k);
    c.pad = document.createElement('canvas'); c.pad.width = c.w; c.pad.height = c.h; c.ctx = c.pad.getContext('2d', { willReadFrequently: true });
    return c;
  }
  small() { return new CanvasSink(this.video, { width: this.w, height: this.h, fit: 'fill', poolSize: 3 }); }
  async still(t) { const s = new CanvasSink(this.video, { width: Math.min(1080, this.W) }); return (await s.getCanvas(Math.max(t, await this.video.getFirstTimestamp())))?.canvas; }
  grab(canvas) { this.ctx.drawImage(canvas, 0, 0); return this.ctx.getImageData(0, 0, this.w, this.h); }

  // Follow the marked spot from mark.t to `to` (later or earlier). Returns samples in time order.
  async follow(mark, to, progress) {
    const back = to < mark.t, first = await this.video.getFirstTimestamp(), out = [], w = this.w, h = this.h;
    const note = (t, r) => out.push({ t, x: r.x / w, y: r.y / h, size: r.size / w, ok: r.ok });
    let tr = null, seen = -1, paint = performance.now();
    const feed = async (t, frame) => {
      if (tr) note(t, tr.step(frame)); else { tr = new Tracker(frame, mark.x * w, mark.y * h, mark.size * w); note(t, { x: mark.x * w, y: mark.y * h, size: mark.size * w, ok: true }); }
      if (performance.now() - paint > 60) { progress?.(Math.abs(t - mark.t) / Math.max(.1, Math.abs(to - mark.t)), out.at(-1)); await breathe(); paint = performance.now(); }
    };
    if (!back) {
      for await (const { canvas, timestamp: t } of this.small().canvases(Math.max(first, mark.t), to)) { if (seen >= 0 && t - seen < 1 / 34) continue; seen = t; await feed(t, this.grab(canvas)); }
      return out;
    }
    // backward: decode short stretches, then walk each one from its end
    for (let b = mark.t + .001; b > to; b -= 1.5) {
      const part = []; let s = -1;
      for await (const { canvas, timestamp: t } of this.small().canvases(Math.max(first, to, b - 1.5), b)) { if (s >= 0 && t - s < 1 / 34) continue; s = t; part.push([t, this.grab(canvas)]); }
      for (const [t, f] of part.reverse()) if (!out.length || t < out.at(-1).t - .001) await feed(t, f); // stretches share their edge frame
    }
    return out.reverse();
  }

  // hand every frame (30 a second at most) to fn
  async each(fn, progress) {
    let seen = -1, paint = performance.now();
    for await (const { canvas, timestamp: t } of this.small().canvases(await this.video.getFirstTimestamp())) {
      if (seen >= 0 && t - seen < 1 / 34) continue; seen = t; fn(t, this.grab(canvas));
      if (performance.now() - paint > 60) { progress?.(t / this.dur); await breathe(); paint = performance.now(); }
    }
  }

  async song() {
    const none = () => readSong(new Float32Array(0), 22050);
    if (!this.audio || !await this.audio.canDecode()) return none();
    const rate = this.audio.sampleRate, step = Math.max(1, Math.round(rate / 22050)), r = rate / step, x = new Float32Array(Math.ceil(this.dur * r) + 1);
    for await (const { buffer, timestamp } of new AudioBufferSink(this.audio).buffers()) {
      const n = buffer.numberOfChannels, at = Math.round(timestamp * r), chans = Array.from({ length: n }, (_, c) => buffer.getChannelData(c));
      for (let i = 0; i + step <= buffer.length; i += step) { const p = at + i / step; if (p < 0 || p >= x.length) continue; let v = 0; for (const d of chans) for (let j = 0; j < step; j++) v += d[i + j]; x[p] = v / n / step; }
    }
    return readSong(x, r);
  }

  // Crop and move only. The sound is copied across untouched when the format allows it.
  async save(plan, progress) {
    const target = new BufferTarget(), output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = 1920;
    const g = canvas.getContext('2d', { alpha: false }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    const { W, H } = this;
    const job = this.job = await Conversion.init({ input: this.input, output, tracks: 'primary', showWarnings: false, video: {
      codec: 'avc', bitrate: this.fps > 40 ? 36e6 : 24e6, forceTranscode: true, allowTransformationMetadata: false, processedWidth: 1080, processedHeight: 1920,
      process: s => { const v = viewAt(plan, s.timestamp); render(g, v, W, H, 1080, 1920, (...a) => s.draw(g, ...a)); return canvas; },
    } });
    if (!job.isValid || !job.utilizedTracks.includes(this.video)) throw new Error('This device could not write the finished video.');
    if (this.audio && !job.utilizedTracks.includes(this.audio)) throw new Error('The sound in this clip could not be kept, so nothing was saved.');
    job.onProgress = progress; await job.execute(); this.job = null;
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
