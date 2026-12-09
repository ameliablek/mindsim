// Shared audio engine: sources, routing, synthesis instruments and real-time feature extraction.
// Every experience reads the same feature object (A.F), computed once per frame.
import { clamp } from './gl.js';

export const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const VOWELS = { a: [750, 1250, 2600], e: [420, 1950, 2600], i: [280, 2250, 2900], o: [460, 850, 2500], u: [320, 780, 2300] };
const mtof = m => 440 * 2 ** ((m - 69) / 12);

export const DEMOS = [
  { id: 'voice', name: 'Sung phrase', hint: 'one voice, changing vowels' },
  { id: 'violin', name: 'Violin line', hint: 'long bowed notes' },
  { id: 'piano', name: 'Piano chords', hint: 'polyphonic, struck' },
  { id: 'drums', name: 'Drum pattern', hint: 'rhythm, transients' },
  { id: 'ensemble', name: 'Ensemble', hint: 'complex music' },
  { id: 'sweep', name: 'Rising tone', hint: 'a pure tone gliding up' },
  { id: 'street', name: 'Rain and street', hint: 'environmental noise' },
];
export const TIMBRES = ['voice', 'violin', 'piano', 'flute', 'drum'];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.mic = null; this.micOn = false;
    this.demoId = null; this.filePlaying = false;
    this.listeners = new Set();
    this.F = blankFeatures();
    this.volume = 0.8; this.muted = false;
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, data) { for (const fn of this.listeners) fn(type, data); }

  // Must be called from a user gesture (iOS / autoplay rules).
  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
      this.inputBus = ctx.createGain();          // everything that is analysed
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048; this.analyser.smoothingTimeConstant = 0;
      this.inputBus.connect(this.analyser);
      this.playBus = ctx.createGain();           // audible playback of files / demos / keys
      this.synthBus = ctx.createGain();          // generated sound from images (Mode C)
      this.master = ctx.createGain();
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -8; this.limiter.knee.value = 4; this.limiter.ratio.value = 16;
      this.limiter.attack.value = 0.003; this.limiter.release.value = 0.2;
      this.out = ctx.createGain();
      this.playBus.connect(this.master); this.synthBus.connect(this.master);
      this.master.connect(this.limiter); this.limiter.connect(this.out); this.out.connect(ctx.destination);
      this.recDest = ctx.createMediaStreamDestination();
      this.out.connect(this.recDest);
      this.setVolume(this.volume);
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.td = new Float32Array(2048); this.fd = new Float32Array(1024);
      this.prevC = new Float32Array(1024); this.ds = new Float32Array(1024); this.yb = new Float32Array(520);
      this.sm = new Float32Array(1024);
      this.fluxHist = new Float32Array(40); this.fluxI = 0; this.pitchHist = [];
      this.mediaSources = new WeakMap();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.resume(); });
      ctx.onstatechange = () => this.emit('state', ctx.state);
    }
    await this.resume();
    return this.ctx;
  }
  async resume() { try { if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume(); } catch (e) { /* needs gesture */ } }
  get running() { return this.ctx && this.ctx.state === 'running'; }
  setVolume(v) { this.volume = v; if (this.out) this.out.gain.setTargetAtTime(this.muted ? 0 : v, this.ctx.currentTime, 0.05); }
  setMuted(m) { this.muted = m; this.setVolume(this.volume); }

  // ---------- microphone ----------
  async startMic(echoCancel = false) {
    await this.unlock();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open a microphone here (it needs HTTPS).');
    this.stopMic();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: echoCancel, noiseSuppression: false, autoGainControl: false } });
    this.micStream = stream; this.micEcho = echoCancel;
    this.mic = this.ctx.createMediaStreamSource(stream);
    this.mic.connect(this.inputBus);       // analysed only: never sent to the speakers
    this.micOn = true;
    stream.getAudioTracks()[0].addEventListener('ended', () => { this.micOn = false; this.emit('mic', false); });
    this.emit('mic', true);
  }
  stopMic() {
    if (this.mic) { try { this.mic.disconnect(); } catch (e) {} }
    this.micStream?.getTracks().forEach(t => t.stop());
    this.mic = null; this.micStream = null;
    if (this.micOn) { this.micOn = false; this.emit('mic', false); }
  }

  // ---------- media elements (uploaded audio, uploaded video's own soundtrack) ----------
  attachElement(el) {
    if (!this.ctx) return;
    if (this.mediaSources.has(el)) return;
    const src = this.ctx.createMediaElementSource(el);
    src.connect(this.inputBus); src.connect(this.playBus);
    this.mediaSources.set(el, src);
  }
  async playFile(file) {
    await this.unlock();
    if (!this.fileEl) {
      this.fileEl = new Audio(); this.fileEl.loop = true; this.fileEl.playsInline = true;
      this.fileEl.addEventListener('ended', () => { this.filePlaying = false; this.emit('file', false); });
    }
    if (this.fileURL) URL.revokeObjectURL(this.fileURL);
    this.fileURL = URL.createObjectURL(file);
    this.fileEl.src = this.fileURL; this.fileName = file.name;
    this.attachElement(this.fileEl);
    await this.fileEl.play();
    this.filePlaying = true; this.emit('file', true);
  }
  toggleFile(play) {
    if (!this.fileEl) return;
    if (play) { this.fileEl.play(); this.filePlaying = true; } else { this.fileEl.pause(); this.filePlaying = false; }
    this.emit('file', this.filePlaying);
  }

  // ---------- instruments ----------
  env(g, t, a, peak, d, sus, r, dur) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setTargetAtTime(peak * sus, t + a, d);
    g.gain.setTargetAtTime(0.0001, t + dur, r);
  }
  noiseSrc(t, dur) { const n = this.ctx.createBufferSource(); n.buffer = this.noise; n.loop = true; n.start(t, Math.random() * 1.5); n.stop(t + dur + 1); return n; }
  // Play a note on the named instrument. dest defaults to analysis + speakers.
  note(inst, midi, t, dur, vel = 0.7, opts = {}) {
    const c = this.ctx; if (!c) return;
    t = Math.max(t, c.currentTime);
    const f = mtof(midi), out = c.createGain(); out.gain.value = 1;
    out.connect(this.inputBus); out.connect(this.playBus);
    const g = c.createGain(); g.connect(out);
    const stopAt = t + dur + 2.5;
    const osc = (type, fr, det = 0) => { const o = c.createOscillator(); o.type = type; o.frequency.value = fr; o.detune.value = det; o.start(t); o.stop(stopAt); return o; };
    const vib = (o, depth, rate, delay) => { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = rate; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(depth, t + delay); l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(stopAt); };
    if (inst === 'voice') {
      const v = VOWELS[opts.vowel || 'a'];
      const o = osc('sawtooth', f), o2 = osc('sawtooth', f, 6); vib(o, f * 0.006, 5.4, 0.25); vib(o2, f * 0.006, 5.4, 0.25);
      const pre = c.createGain(); pre.gain.value = 0.5; o.connect(pre); o2.connect(pre);
      v.forEach((fr, i) => { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = fr; bp.Q.value = [9, 12, 14][i]; const bg = c.createGain(); bg.gain.value = [1.0, 0.55, 0.25][i] * 2.2; pre.connect(bp); bp.connect(bg); bg.connect(g); });
      this.env(g, t, 0.07, vel * 0.9, 0.3, 0.85, 0.12, dur);
    } else if (inst === 'violin') {
      const o = osc('sawtooth', f), o2 = osc('sawtooth', f, -5); vib(o, f * 0.007, 6, 0.35); vib(o2, f * 0.007, 6, 0.35);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4200; lp.Q.value = 0.8;
      const pk = c.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 2800; pk.gain.value = 7; pk.Q.value = 1.2;
      o.connect(lp); o2.connect(lp); lp.connect(pk); pk.connect(g);
      const n = this.noiseSrc(t, dur), nb = c.createBiquadFilter(); nb.type = 'bandpass'; nb.frequency.value = f * 3; nb.Q.value = 2; const ng = c.createGain(); ng.gain.value = 0.05; n.connect(nb); nb.connect(ng); ng.connect(g);
      this.env(g, t, 0.18, vel * 0.32, 0.5, 0.9, 0.25, dur);
    } else if (inst === 'piano') {
      [[1, 0.55, 'triangle'], [2.003, 0.22, 'sine'], [3.01, 0.12, 'sine'], [4.02, 0.06, 'sine']].forEach(([r, a, ty], i) => {
        const o = osc(ty, f * r), pg = c.createGain(); o.connect(pg); pg.connect(g);
        pg.gain.setValueAtTime(a, t); pg.gain.setTargetAtTime(0.0001, t, 0.5 / (1 + i * 0.6) * (440 / Math.max(f, 110)) ** 0.3 * 1.6);
      });
      const n = this.noiseSrc(t, 0.05), hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500; const hg = c.createGain(); hg.gain.setValueAtTime(0.12 * vel, t); hg.gain.setTargetAtTime(0, t, 0.012); n.connect(hp); hp.connect(hg); hg.connect(out);
      this.env(g, t, 0.004, vel * 0.7, 1.2, 0.6, 0.25, dur);
    } else if (inst === 'flute') {
      const o = osc('sine', f), o2 = osc('sine', f * 2), g2 = c.createGain(); g2.gain.value = 0.12; o2.connect(g2); g2.connect(g); o.connect(g); vib(o, f * 0.004, 5, 0.3);
      const n = this.noiseSrc(t, dur), nb = c.createBiquadFilter(); nb.type = 'bandpass'; nb.frequency.value = f * 2; nb.Q.value = 1.5; const ng = c.createGain(); ng.gain.value = 0.12; n.connect(nb); nb.connect(ng); ng.connect(g);
      this.env(g, t, 0.09, vel * 0.55, 0.4, 0.9, 0.15, dur);
    } else if (inst === 'kick') {
      const o = osc('sine', 140); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); o.connect(g);
      g.gain.setValueAtTime(vel * 1.1, t); g.gain.setTargetAtTime(0.0001, t + 0.01, 0.11);
    } else if (inst === 'snare') {
      const n = this.noiseSrc(t, 0.3), hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400; n.connect(hp); hp.connect(g);
      const o = osc('triangle', 190), og = c.createGain(); og.gain.setValueAtTime(0.4, t); og.gain.setTargetAtTime(0.0001, t, 0.04); o.connect(og); og.connect(g);
      g.gain.setValueAtTime(vel * 0.55, t); g.gain.setTargetAtTime(0.0001, t + 0.005, 0.06);
    } else if (inst === 'hat') {
      const n = this.noiseSrc(t, 0.1), hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7500; n.connect(hp); hp.connect(g);
      g.gain.setValueAtTime(vel * 0.22, t); g.gain.setTargetAtTime(0.0001, t + 0.002, 0.018);
    } else if (inst === 'drum') { // keyboard "drum": pitched tom
      const o = osc('sine', f * 0.5); o.frequency.setValueAtTime(f * 0.9, t); o.frequency.exponentialRampToValueAtTime(f * 0.45, t + 0.25); o.connect(g);
      const n = this.noiseSrc(t, 0.2), bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 4; const ng = c.createGain(); ng.gain.value = 0.3; n.connect(bp); bp.connect(ng); ng.connect(g);
      g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0.0001, t + 0.01, 0.16);
    } else if (inst === 'sine') {
      const o = osc('sine', opts.from ? mtof(opts.from) : f); if (opts.from) o.frequency.exponentialRampToValueAtTime(f, t + dur); o.connect(g);
      this.env(g, t, 0.3, vel * 0.5, 1, 1, 0.4, dur);
    }
    setTimeout(() => { try { out.disconnect(); } catch (e) {} }, (stopAt - c.currentTime + 0.5) * 1000);
    return g;
  }
  // Interactive keyboard: returns a release function
  keyDown(midi, inst = 'piano', vowel) {
    if (!this.running) return () => {};
    const dur = inst === 'piano' || inst === 'drum' ? 2.5 : 30;
    const g = this.note(inst, midi, this.ctx.currentTime, dur, 0.8, { vowel });
    return () => { if (g && dur > 3) { const t = this.ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.12); } };
  }

  // ---------- demonstration sounds (synthesised live; analysed like any other input) ----------
  startDemo(id) {
    if (!this.ctx) return;
    this.stopDemo();
    this.demoId = id; this.demoStep = 0; this.demoNext = this.ctx.currentTime + 0.08;
    if (id === 'street') this.startStreet();
    this.demoTimer = setInterval(() => this.scheduleDemo(), 40);
    this.scheduleDemo();
    this.emit('demo', id);
  }
  stopDemo() {
    clearInterval(this.demoTimer); this.demoTimer = null;
    if (this.street) { const t = this.ctx.currentTime; this.street.g.gain.setTargetAtTime(0, t, 0.2); const s = this.street; setTimeout(() => s.stop(), 1500); this.street = null; }
    if (this.demoId) { this.demoId = null; this.emit('demo', null); }
  }
  startStreet() {
    const c = this.ctx, n = c.createBufferSource(); n.buffer = this.noise; n.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.6;
    const g = c.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(0.35, c.currentTime, 0.5);
    const rg = c.createGain(); rg.gain.value = 0.25;
    n.connect(lp); lp.connect(g); n.connect(bp); bp.connect(rg); rg.connect(g);
    g.connect(this.inputBus); g.connect(this.playBus); n.start();
    this.street = { g, lp, stop() { try { n.stop(); g.disconnect(); } catch (e) {} } };
  }
  scheduleDemo() {
    const c = this.ctx; if (!c || !this.demoId) return;
    while (this.demoNext < c.currentTime + 0.25) {
      const t = this.demoNext, s = this.demoStep++;
      this.demoNext += this.demoEvent(this.demoId, s, t);
    }
  }
  // Each demo returns the time until its next event.
  demoEvent(id, s, t) {
    const R = Math.random;
    if (id === 'voice') {
      const mel = [57, 60, 64, 62, 60, 57, 55, 57, 0, 64, 67, 69, 67, 64, 62, 60, 0];
      const vw = 'aeiouaoieuaieoua';
      const m = mel[s % mel.length];
      const d = [0.5, 0.5, 0.9, 0.4, 0.4, 1.1, 0.5, 1.4, 0.8, 0.5, 0.5, 1.0, 0.4, 0.4, 0.6, 1.4, 1.0][s % mel.length];
      if (m) this.note('voice', m, t, d * 0.95, 0.75, { vowel: vw[s % vw.length] });
      return d;
    }
    if (id === 'violin') {
      const mel = [64, 69, 71, 72, 71, 76, 0, 74, 72, 71, 69, 0, 81, 79, 77, 76, 0];
      const m = mel[s % mel.length], d = m ? 1.1 + (s % 3) * 0.6 : 1.2;
      if (m) this.note('violin', m, t, d * 0.97, 0.8);
      return d;
    }
    if (id === 'piano') {
      const ch = [[57, 60, 64, 69], [53, 57, 60, 65], [48, 55, 60, 64], [55, 59, 62, 67]][Math.floor(s / 4) % 4];
      if (s % 4 === 0) ch.forEach(m => this.note('piano', m, t, 1.6, 0.5));
      else this.note('piano', ch[(s % 4)] + 12, t, 0.6, 0.55);
      return s % 4 === 0 ? 0.9 : 0.45;
    }
    if (id === 'drums') {
      const st = s % 16, b = 60 / 104 / 4;
      if (st % 8 === 0 || st === 11) this.note('kick', 36, t, 0.4, 0.9);
      if (st % 8 === 4) this.note('snare', 38, t, 0.3, 0.8);
      if (st % 2 === 0 || R() < 0.3) this.note('hat', 42, t, 0.05, st % 4 === 2 ? 0.7 : 0.4);
      return b;
    }
    if (id === 'ensemble') {
      const st = s % 32, b = 60 / 96 / 4;
      const ch = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]][Math.floor(s / 32) % 4];
      if (st % 8 === 0) this.note('kick', 36, t, 0.4, 0.85);
      if (st % 8 === 4) this.note('snare', 38, t, 0.3, 0.6);
      if (st % 2 === 0) this.note('hat', 42, t, 0.05, 0.3);
      if (st === 0 || st === 16) ch.forEach(m => this.note('piano', m, t, 2.2, 0.35));
      if (st === 0) this.note('violin', ch[2] + 12 + [0, 2, -1, 4][Math.floor(s / 32) % 4], t, b * 14, 0.6);
      if (st === 16) this.note('violin', ch[1] + 24, t, b * 14, 0.55);
      if (st % 6 === 3) this.note('flute', ch[st % 3] + 24, t, b * 2, 0.35);
      return b;
    }
    if (id === 'sweep') {
      const lo = 45, hi = 81, up = s % 2 === 0;
      this.note('sine', up ? hi : lo, t, 7.5, 0.7, { from: up ? lo : hi });
      return 8.2;
    }
    if (id === 'street') {
      if (this.street) this.street.lp.frequency.setTargetAtTime(500 + R() * 1400, t, 1.5);
      if (R() < 0.3) this.note('hat', 42, t, 0.05, 0.15 + R() * 0.3);
      if (R() < 0.06) this.note('voice', 50 + Math.floor(R() * 12), t, 0.4, 0.2, { vowel: 'aeo'[Math.floor(R() * 3)] });
      if (R() < 0.04) this.note('drum', 40 + Math.floor(R() * 10), t, 0.3, 0.4);
      return 0.15 + R() * 0.3;
    }
    return 1;
  }

  // ---------- feature extraction ----------
  analyse(dt) {
    const F = this.F;
    F.onset = false; F.events.length = 0;
    if (!this.running) { decay(F, dt); return F; }
    const sr = this.ctx.sampleRate, td = this.td, fd = this.fd;
    this.analyser.getFloatTimeDomainData(td);
    this.analyser.getFloatFrequencyData(fd);
    // loudness with adaptive gate and normalisation
    let s = 0; for (let i = 0; i < 2048; i++) s += td[i] * td[i];
    const rms = Math.sqrt(s / 2048), db = 20 * Math.log10(rms + 1e-9);
    F.rms = rms; F.db = db;
    F.floor = db < F.floor ? F.floor + (db - F.floor) * 0.2 : Math.min(F.floor + 0.6 * dt, -38);
    F.floor = Math.max(F.floor, -95);
    const gate = Math.max(F.floor + 9 / F.sens, -72 - 10 * (F.sens - 1));
    F.peak = Math.max(db, F.peak - 2.5 * dt, gate + 28);
    const on = db > gate;
    const lvl = on ? clamp((db - gate) / (F.peak - gate)) : 0;
    F.level += (lvl - F.level) * (lvl > F.level ? 0.55 : 0.1);
    F.presence += ((on ? 1 : 0) - F.presence) * (on ? 0.3 : 0.04);
    F.silence = on ? 0 : F.silence + dt;

    // spectrum: magnitudes, centroid, flatness, bands, chroma, flux
    const bh = sr / 2048;
    let num = 0, den = 0, lsum = 0, psum = 0, n = 0, eb = 0, em = 0, et = 0, flux = 0;
    const chroma = F.chroma; chroma.fill(0);
    for (let k = 1; k < 1024; k++) {
      const fr = k * bh, m = 10 ** (fd[k] / 20), p = m * m;
      if (fr < 10000) { num += m * fr; den += m; }
      if (fr > 80 && fr < 8000) { lsum += Math.log(p + 1e-20); psum += p; n++; }
      if (fr < 250) eb += p; else if (fr < 2000) em += p; else if (fr < 10000) et += p;
      const cv = Math.log1p(m * 400);
      if (fr < 6000) flux += Math.max(0, cv - this.prevC[k]);
      this.prevC[k] = cv;
      if (fr > 60 && fr < 4200) { const mid = 12 * Math.log2(fr / 440) + 69, pc = ((Math.round(mid) % 12) + 12) % 12, w = 1 - Math.abs(mid - Math.round(mid)) * 1.6; if (w > 0) chroma[pc] += p * w; }
    }
    const tot = eb + em + et + 1e-20;
    const centroid = den ? num / den : 0;
    const flat = n ? clamp(Math.exp(lsum / n) / (psum / n + 1e-20)) : 0;
    const sm = (k, v, r = 0.2) => { F[k] += (v - F[k]) * r; };
    if (on) {
      sm('centroid', centroid, 0.25);
      sm('bright', clamp(Math.log2(Math.max(centroid, 100) / 200) / 5), 0.2);
      sm('flatness', clamp(Math.pow(flat, 0.5) * 1.6), 0.2);
      sm('bass', eb / tot, 0.25); sm('mid', em / tot, 0.25); sm('treble', et / tot, 0.25);
    }
    let cmax = 0; for (let i = 0; i < 12; i++) cmax = Math.max(cmax, chroma[i]);
    let H = 0, act = 0;
    for (let i = 0; i < 12; i++) { const v = cmax ? chroma[i] / cmax : 0; F.chromaS[i] += ((on ? v : 0) - F.chromaS[i]) * 0.2; if (v > 0.35) act++; }
    let cs = 0; for (let i = 0; i < 12; i++) cs += F.chromaS[i];
    for (let i = 0; i < 12; i++) { const p = cs ? F.chromaS[i] / cs : 0; if (p > 0) H -= p * Math.log(p); }
    sm('complexity', on ? clamp((H / Math.log(12) - 0.35) / 0.55) : 0, 0.08);
    F.polyphony = act;

    // onsets: spectral flux with an adaptive threshold
    const fh = this.fluxHist; fh[this.fluxI++ % fh.length] = flux;
    let mu = 0; for (const v of fh) mu += v; mu /= fh.length;
    let va = 0; for (const v of fh) va += (v - mu) ** 2; const sd = Math.sqrt(va / fh.length);
    const thr = mu + 1.6 * sd + 8;
    F.time += dt;
    if (on && flux > thr && flux > F.prevFlux && F.time - F.lastOnset > 0.09) {
      F.onset = true; F.lastOnset = F.time;
      F.onsetStrength = clamp((flux - thr) / (thr + 1) * 1.5 + 0.25);
      F.attack = clamp((lvl - F.preLevel) * 2.5 + F.onsetStrength * 0.5);
      F.onsetRate += 0.5;
    }
    F.prevFlux = flux; F.preLevel = F.level;
    F.onsetRate *= Math.exp(-dt / 2);
    F.pulse = Math.max(0, F.pulse - dt * 3); if (F.onset) F.pulse = Math.max(F.pulse, F.onsetStrength);

    // pitch: YIN on a 2x-decimated buffer (24 kHz at 48 kHz input)
    let pitch = 0, conf = 0;
    if (on) {
      const ds = this.ds; for (let i = 0; i < 1024; i++) ds[i] = (td[2 * i] + td[2 * i + 1]) * 0.5;
      const sr2 = sr / 2, W = 512, minT = Math.floor(sr2 / 1400), maxT = Math.min(Math.floor(sr2 / 60), 511), yb = this.yb;
      let run = 0; yb[0] = 1;
      for (let tau = 1; tau <= maxT; tau++) { let d = 0; for (let i = 0; i < W; i++) { const x = ds[i] - ds[i + tau]; d += x * x; } run += d; yb[tau] = run ? d * tau / run : 1; }
      let best = -1;
      for (let tau = minT; tau < maxT; tau++) if (yb[tau] < 0.14) { while (tau + 1 < maxT && yb[tau + 1] < yb[tau]) tau++; best = tau; break; }
      if (best > 0) {
        const a = yb[best - 1], b = yb[best], c = yb[best + 1], sh = (a - c) / (2 * (a - 2 * b + c)) || 0;
        pitch = sr2 / (best + clamp(sh, -1, 1)); conf = clamp(1 - b * 3);
      }
    }
    F.confS += (conf - F.confS) * 0.25;
    F.voiced = conf > 0.55 && pitch > 55;
    if (F.voiced) {
      const ph = this.pitchHist; ph.push(pitch); if (ph.length > 5) ph.shift();
      const med = [...ph].sort((x, y) => x - y)[ph.length >> 1];
      const target = Math.log2(med), cur = Math.log2(F.pitch || med);
      F.pitch = 2 ** (Math.abs(target - cur) > 1 / 12 ? cur + (target - cur) * 0.6 : cur + (target - cur) * 0.3);
      const midi = 12 * Math.log2(F.pitch / 440) + 69;
      F.midi = midi; F.note = ((Math.round(midi) % 12) + 12) % 12; F.octave = Math.floor(Math.round(midi) / 12) - 1; F.cents = Math.round((midi - Math.round(midi)) * 100);
      F.pitchNorm = clamp((Math.log2(F.pitch) - Math.log2(80)) / Math.log2(1000 / 80));
      const stable = Math.abs(midi - F.heldMidi) < 0.6;
      F.sustain = clamp(F.sustain + (stable ? dt / 1.2 : -dt * 3));
      if (!stable) F.heldMidi = midi;
      // vowel formants: smoothed spectral envelope peaks (meaningful mostly for voice)
      const wd = Math.max(3, Math.round(Math.max(120, F.pitch * 0.9) / bh));
      for (let k = 0; k < 400; k++) { let a2 = 0, c2 = 0; for (let j = Math.max(0, k - wd); j <= Math.min(1023, k + wd); j += 2) { a2 += fd[j]; c2++; } this.sm[k] = a2 / c2; }
      const pk = (lo, hi) => { let b = -1e9, bi = lo; for (let k = Math.round(lo / bh); k <= Math.min(399, Math.round(hi / bh)); k++) if (this.sm[k] > b) { b = this.sm[k]; bi = k * bh; } return bi; };
      const f1 = pk(250, 900), f2 = pk(Math.max(f1 + 250, 850), 2600);
      F.f1 += (f1 - F.f1) * 0.25; F.f2 += (f2 - F.f2) * 0.25;
    } else {
      F.sustain = clamp(F.sustain - dt * (on ? 1.5 : 3));
    }
    F.tonal += ((on ? F.confS : 0) - F.tonal) * 0.1;
    if (F.onset) F.events.push({ pitch: F.pitch, pitchNorm: F.pitchNorm, bright: F.bright, strength: F.onsetStrength, voiced: F.voiced, note: F.note });

    // 256-bin log spectrum for shaders (40 Hz–12 kHz)
    const spec = F.spec;
    for (let i = 0; i < 256; i++) {
      const fr = 40 * (12000 / 40) ** (i / 255), k = Math.min(1023, Math.max(1, Math.round(fr / bh)));
      const v = clamp((fd[k] + 100) / 70);
      spec[i] = Math.round(spec[i] * 0.6 + v * 255 * 0.4);
    }
    F.label = timbreLabel(F);
    return F;
  }
}

function timbreLabel(F) {
  if (F.presence < 0.3) return 'silence';
  if (F.flatness > 0.55 && F.tonal < 0.4) return 'noise';
  if (F.onsetRate > 2.2 && F.sustain < 0.3) return F.tonal > 0.5 ? 'struck' : 'percussive';
  if (F.complexity > 0.55 && F.tonal < 0.55) return 'dense / polyphonic';
  if (F.tonal > 0.55) return F.bright > 0.55 ? 'bright tone' : 'mellow tone';
  return 'mixed';
}

function decay(F, dt) {
  F.level *= 0.9; F.presence *= 0.95; F.silence += dt; F.time += dt; F.sustain *= 0.9;
  F.pulse = Math.max(0, F.pulse - dt * 3); F.onsetRate *= Math.exp(-dt / 2); F.complexity *= 0.95;
  for (let i = 0; i < 12; i++) F.chromaS[i] *= 0.9;
  for (let i = 0; i < 256; i++) F.spec[i] = Math.round(F.spec[i] * 0.9);
  F.label = 'silence';
}

function blankFeatures() {
  return {
    time: 0, rms: 0, db: -100, floor: -70, peak: -40, sens: 1, level: 0, presence: 0, silence: 99,
    pitch: 220, midi: 57, note: 9, octave: 3, cents: 0, pitchNorm: 0.4, confS: 0, voiced: false, heldMidi: 0, tonal: 0,
    centroid: 800, bright: 0.4, flatness: 0.2, bass: 0.3, mid: 0.5, treble: 0.2,
    chroma: new Float32Array(12), chromaS: new Float32Array(12), complexity: 0, polyphony: 0,
    onset: false, onsetStrength: 0, onsetRate: 0, lastOnset: -9, prevFlux: 0, preLevel: 0, attack: 0, pulse: 0,
    sustain: 0, f1: 600, f2: 1400, spec: new Uint8Array(256), events: [], label: 'silence',
  };
}
