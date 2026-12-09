// Generated sound from what is seen (Mode C). Always opt-in; fades in and out; passes through the
// engine's limiter. Modes: 'whoosh' | 'hum' | 'chime' (hearing-motion) and 'colour' (a speculative
// colour-to-harmony experiment, labelled as such in the interface).
import { clamp } from './gl.js';

const SCALE = [0, 2, 4, 7, 9];
const mtof = m => 440 * 2 ** ((m - 69) / 12);
const degree = (k, base = 45) => base + SCALE[((k % 5) + 5) % 5] + 12 * Math.floor(k / 5);

export class Sonifier {
  constructor(audio) { this.A = audio; this.on = false; this.mode = 'whoosh'; this.nodes = null; this.lastPluck = 0; }
  async start(mode) {
    await this.A.unlock();
    if (this.on && mode === this.mode) return;
    this.stop(true);
    this.mode = mode; this.on = true;
    const c = this.A.ctx, out = c.createGain(); out.gain.value = 0; out.gain.setTargetAtTime(1, c.currentTime, 0.4);
    const pan = c.createStereoPanner ? c.createStereoPanner() : c.createGain();
    const verb = c.createConvolver(); verb.buffer = this.impulse(c);
    const wet = c.createGain(); wet.gain.value = 0.45; const dry = c.createGain(); dry.gain.value = 0.75;
    pan.connect(dry); pan.connect(verb); verb.connect(wet); dry.connect(out); wet.connect(out); out.connect(this.A.synthBus);
    const N = { out, pan, verb, stop: [] };
    if (mode === 'whoosh') {
      const n = c.createBufferSource(); n.buffer = this.A.noise; n.loop = true;
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4; bp.frequency.value = 400;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
      const g = c.createGain(); g.gain.value = 0; const g2 = c.createGain(); g2.gain.value = 0;
      n.connect(bp); bp.connect(g); g.connect(pan); n.connect(lp); lp.connect(g2); g2.connect(pan); n.start();
      Object.assign(N, { bp, g, g2 }); N.stop.push(n);
    } else if (mode === 'hum' || mode === 'colour') {
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600; lp.Q.value = 0.7;
      const g = c.createGain(); g.gain.value = 0; lp.connect(g); g.connect(pan);
      N.voices = [0, 1, 2, 3, 4].map(i => {
        const o = c.createOscillator(); o.type = i % 2 ? 'sine' : 'triangle'; o.frequency.value = mtof(45 + i * 7); o.detune.value = (i - 2) * 4;
        const vg = c.createGain(); vg.gain.value = 0; o.connect(vg); vg.connect(lp); o.start(); N.stop.push(o); return { o, vg };
      });
      const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.08; lg.gain.value = 180; lfo.connect(lg); lg.connect(lp.frequency); lfo.start(); N.stop.push(lfo);
      Object.assign(N, { lp, g });
    }
    if (mode === 'chime' || mode === 'colour') {
      const dl = c.createDelay(1); dl.delayTime.value = 0.36; const fb = c.createGain(); fb.gain.value = 0.32;
      const dlp = c.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2600;
      dl.connect(dlp); dlp.connect(fb); fb.connect(dl); dlp.connect(pan);
      N.pluckIn = c.createGain(); N.pluckIn.connect(pan); N.pluckIn.connect(dl);
    }
    this.nodes = N;
  }
  impulse(c) {
    if (this._imp) return this._imp;
    const len = c.sampleRate * 2.6, b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6; }
    return (this._imp = b);
  }
  stop(now = false) {
    const N = this.nodes; this.on = false; if (!N) return;
    const c = this.A.ctx;
    N.out.gain.setTargetAtTime(0, c.currentTime, now ? 0.05 : 0.3);
    setTimeout(() => { N.stop.forEach(s => { try { s.stop(); } catch (e) {} }); try { N.out.disconnect(); } catch (e) {} }, now ? 300 : 1500);
    this.nodes = null;
  }
  pluck(midi, vel, panX) {
    const c = this.A.ctx, N = this.nodes, t = c.currentTime;
    const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o2.type = 'triangle'; o.frequency.value = mtof(midi); o2.frequency.value = mtof(midi) * 2.003;
    const g2 = c.createGain(); g2.gain.value = 0.25; o2.connect(g2); g2.connect(g); o.connect(g);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel * 0.32, t + 0.006); g.gain.setTargetAtTime(0.0001, t + 0.01, 0.55);
    let p = g; if (c.createStereoPanner) { p = c.createStereoPanner(); p.pan.value = clamp(panX * 2 - 1, -1, 1); g.connect(p); }
    p.connect(N.pluckIn); o.start(t); o2.start(t); o.stop(t + 3); o2.stop(t + 3);
  }
  // m: { energy 0..2, x, y (0..1, y up), dx, dy, onset }  s: vision stats
  update(t, m, s) {
    if (!this.on || !this.nodes) return;
    const c = this.A.ctx, N = this.nodes, now = c.currentTime, k = 0.08;
    const e = clamp(m.energy / 1.5);
    if (N.pan.pan) N.pan.pan.setTargetAtTime(clamp((m.x - 0.5) * 1.6, -1, 1), now, 0.1);
    if (this.mode === 'whoosh') {
      N.bp.frequency.setTargetAtTime(250 + e * e * 3800 + m.y * 600, now, k);
      N.g.gain.setTargetAtTime(Math.min(0.5, e * 0.7), now, k);
      N.g2.gain.setTargetAtTime(Math.min(0.35, e * 0.35), now, 0.2);
    } else if (this.mode === 'hum') {
      const ang = Math.atan2(m.dy, m.dx), up = clamp(0.5 + m.dy * 8, 0, 1);
      const root = degree(Math.round(up * 6) + 2, 38);
      N.voices.forEach((v, i) => { v.o.frequency.setTargetAtTime(mtof(root + [0, 7, 12, 16, 19][i]), now, 0.25); v.vg.gain.setTargetAtTime(i < 2 + Math.round(e * 3) ? 0.18 / (1 + i * 0.4) : 0, now, 0.2); });
      N.g.gain.setTargetAtTime(Math.min(0.55, 0.05 + e * 0.6), now, 0.15);
      N.lp.frequency.setTargetAtTime(220 + e * 2200 + Math.abs(Math.sin(ang)) * 300, now, 0.15);
    } else if (this.mode === 'colour') {
      const col = s.colors?.[0]; const hue = col ? col.hue : 0.6;
      const root = degree(Math.round(hue * 10), 40);
      const voices = 2 + Math.round(clamp(s.complexity || 0) * 3);
      N.voices.forEach((v, i) => { v.o.frequency.setTargetAtTime(mtof(root + [0, 7, 12, 16, 19][i]), now, 0.6); v.vg.gain.setTargetAtTime(i < voices ? 0.16 / (1 + i * 0.3) : 0, now, 0.5); });
      N.g.gain.setTargetAtTime(0.12 + clamp(s.bright) * 0.4, now, 0.4);
      N.lp.frequency.setTargetAtTime(300 + clamp(s.sat * 2) * 2600, now, 0.4);
    }
    if ((this.mode === 'chime' || this.mode === 'colour') && m.onset && t - this.lastPluck > (this.mode === 'colour' ? 0.35 : 0.12)) {
      this.lastPluck = t;
      this.pluck(degree(Math.round(m.y * 9) + 5, 57), 0.4 + e * 0.6, m.x);
    }
  }
}
