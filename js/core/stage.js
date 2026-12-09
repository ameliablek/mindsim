// The stage: one canvas, one WebGL context, one render loop.
// Audio features and camera analysis are computed once per frame and handed to every panel,
// so comparison panels are always fed exactly the same stimulus.
import { createGL, program, drawQuad, texture, clamp } from './gl.js';
import { Vision } from './vision.js';
import { TextSource } from './text.js';

const QUALITY = { performance: { scale: 0.5, detail: 0.3 }, balanced: { scale: 0.75, detail: 0.6 }, high: { scale: 1, detail: 1 } };

const ORIGINAL_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D scene; uniform vec4 cov; uniform float has;
void main(){ vec2 s = uv*cov.xy+cov.zw; vec3 c = texture(scene,s).rgb; o = vec4(has>.5 ? c : vec3(.03,.03,.04)+.02*step(.5,fract((uv.x+uv.y)*40.)), 1.); }`;

export class Stage {
  constructor(canvas, audio, registry) {
    this.canvas = canvas; this.audio = audio; this.reg = registry;
    this.panels = []; this.layout = 'single'; this.divider = 0.5;
    this.quality = 'auto'; this.autoScale = 0.75; this.detail = 0.6;
    this.intensity = 0.85; this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.ft = 16; this.slow = 0; this.fast = 0; this.fps = 60;
    this.running = false; this.listeners = new Set();
    this.text = new TextSource(); this.pointer = null; this.motionOut = null;
    this.gl = createGL(canvas);
    if (!this.gl) { this.failed = true; return; }
    this.vision = new Vision(this.gl);
    this.initShared();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; this.emit('lost'); });
    canvas.addEventListener('webglcontextrestored', () => this.restore());
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); else this.start(); });
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(t, d) { for (const f of this.listeners) f(t, d); }

  initShared() {
    const gl = this.gl;
    this.specTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.specTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 1, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.blank = texture(gl, 1, 1, { data: new Uint8Array([128, 128, 128, 0]) });
    this.pOrig = program(gl, ORIGINAL_FS);
  }
  restore() {
    const gl = this.gl;
    gl.quadVAO = null; this.gl = createGL(this.canvas) || gl;
    this.vision.restore(this.gl); this.initShared();
    for (const p of this.panels) { p.inst = null; }
    this.lost = false; this.resize(); this.emit('restored');
  }

  // panels: [{ exp: 'veils' | 'original', profile: {values...}, label }]
  setPanels(list, layout = this.layout) {
    const old = this.panels;
    this.panels = list.map((p, i) => {
      const prev = old[i];
      const keep = prev && prev.exp === p.exp && prev.inst;
      if (prev && !keep && prev.inst) prev.inst.dispose?.();
      return { ...p, inst: keep ? prev.inst : null };
    });
    for (let i = list.length; i < old.length; i++) old[i].inst?.dispose?.();
    this.layout = list.length === 1 ? 'single' : layout;
    this.resize();
  }
  setProfile(i, values) { if (this.panels[i]) this.panels[i].profile = values; }

  resize() {
    if (!this.gl) return;
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const q = this.quality === 'auto' ? this.autoScale : QUALITY[this.quality].scale;
    const s = dpr * q * (this.panels.length > 2 ? 0.85 : 1);
    const w = Math.max(2, Math.round(r.width * s)), h = Math.max(2, Math.round(r.height * s));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.cssW = r.width; this.cssH = r.height;
    this.emit('layout', this.rects());
  }
  setQuality(q) { this.quality = q; if (q !== 'auto') this.detail = QUALITY[q].detail; this.resize(); }

  // Panel rectangles in CSS pixels (top-left origin) and device pixels (GL bottom-left origin)
  rects() {
    const W = this.cssW || 1, H = this.cssH || 1, n = this.panels.length;
    const out = [];
    if (this.layout === 'split' && n === 2) {
      out.push({ x: 0, y: 0, w: W, h: H, clip: [0, this.divider] });
      out.push({ x: 0, y: 0, w: W, h: H, clip: [this.divider, 1] });
    } else {
      const vertical = W / H < 0.95;
      for (let i = 0; i < n; i++) {
        if (vertical) out.push({ x: 0, y: H * i / n, w: W, h: H / n });
        else out.push({ x: W * i / n, y: 0, w: W / n, h: H });
      }
    }
    return out;
  }

  start() {
    if (this.running || this.failed) return;
    this.running = true; this.last = performance.now();
    const loop = now => { if (!this.running) return; this.raf = requestAnimationFrame(loop); this.frame(now); };
    this.raf = requestAnimationFrame(loop);
  }
  pause() { this.running = false; cancelAnimationFrame(this.raf); }

  frame(now) {
    const gl = this.gl; if (this.lost || !gl) return;
    let dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    this.t = (this.t || 0) + dt * (this.reduced ? 0.6 : 1);
    this.adapt(dt);
    const F = this.audio.analyse(dt);
    gl.bindTexture(gl.TEXTURE_2D, this.specTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RED, gl.UNSIGNED_BYTE, F.spec);
    const V = this.vision;
    V.update(this.t);
    this.text.update(this.t);
    const W = this.canvas.width, H = this.canvas.height, sx = W / (this.cssW || 1), sy = H / (this.cssH || 1);
    const rects = this.rects();
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    this.panels.forEach((p, i) => {
      const r = rects[i]; if (!r) return;
      const x = Math.round(r.x * sx), w = Math.round(r.w * sx), h = Math.round(r.h * sy), y = H - Math.round(r.y * sy) - h;
      const sc = r.clip ? [Math.round(W * r.clip[0]), 0, Math.round(W * (r.clip[1] - r.clip[0])), H] : [x, y, w, h];
      const vis = V.active && V.hasFrame;
      const R = {
        gl, t: this.t, dt, F, spec: this.specTex, P: p.profile || {}, intensity: this.intensity, detail: this.detail, reduced: this.reduced,
        x, y, w, h, aspect: w / h, panel: i,
        V: { active: vis, kind: V.source, scene: vis ? V.sceneTex : this.blank, feat: vis ? V.featTex : this.blank, lum: vis ? V.lumTex : this.blank, cover: V.cover(w / h), stats: V.stats, mirror: V.mirror },
        toScreen: () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(x, y, w, h); gl.enable(gl.SCISSOR_TEST); gl.scissor(...sc); },
      };
      try {
        if (p.exp === 'original' || p.showOriginal) { R.toScreen(); this.pOrig.use().t('scene', R.V.scene).v4('cov', R.V.cover).f('has', vis ? 1 : 0); drawQuad(gl); }
        else {
          if (!p.inst) { p.inst = this.reg[p.exp].create(gl, this); p.size = null; }
          const key = w + 'x' + h; if (p.size !== key) { p.inst.resize(w, h, this.detail); p.size = key; p.detailAt = this.detail; }
          if (p.detailAt !== this.detail) { p.inst.resize(w, h, this.detail); p.detailAt = this.detail; }
          p.inst.render(R);
        }
      } catch (e) { console.error(e); this.emit('error', e); p.exp = 'original'; }
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    });
    if (this.captureCb) { const cb = this.captureCb; this.captureCb = null; this.canvas.toBlob(b => cb(b), 'image/png'); }
    this.emit('frame', F);
  }

  adapt(dt) {
    this.ft = this.ft * 0.95 + dt * 1000 * 0.05; this.fps = 1000 / this.ft;
    if (this.quality !== 'auto') return;
    if (this.ft > 25) { this.slow += dt; this.fast = 0; } else if (this.ft < 15) { this.fast += dt; this.slow = 0; } else { this.slow = 0; this.fast = 0; }
    if (this.slow > 1.5 && this.autoScale > 0.42) { this.autoScale *= 0.85; this.detail = clamp(this.detail - 0.15, 0.25, 1); this.slow = 0; this.resize(); this.emit('quality', this.autoScale); }
    if (this.fast > 5 && this.autoScale < 0.95) { this.autoScale = Math.min(1, this.autoScale * 1.12); this.detail = clamp(this.detail + 0.1, 0.25, 1); this.fast = 0; this.resize(); this.emit('quality', this.autoScale); }
  }

  capture() { return new Promise(res => { this.captureCb = res; if (!this.running) this.start(); }); }

  // Records the composited artwork (never the interface), optionally with the sound output.
  startRecording({ audio = true, mic = false } = {}) {
    if (!this.canvas.captureStream || !window.MediaRecorder) throw new Error('Recording is not supported in this browser. Still capture still works.');
    const vs = this.canvas.captureStream(30);
    const tracks = [...vs.getVideoTracks()];
    const A = this.audio;
    if ((audio || mic) && A.recDest) {
      if (mic && A.mic) { A.mic.connect(A.recDest); this.recMic = A.mic; }
      if (!audio) { try { A.out.disconnect(A.recDest); this.recUnhooked = true; } catch (e) {} }
      tracks.push(...A.recDest.stream.getAudioTracks());
    }
    const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const mimeType = types.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    const rec = new MediaRecorder(new MediaStream(tracks), mimeType ? { mimeType, videoBitsPerSecond: 8e6 } : undefined);
    const chunks = [];
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    this.recorder = rec;
    return new Promise(res => {
      rec.onstop = () => {
        if (this.recMic) { try { this.recMic.disconnect(A.recDest); } catch (e) {} this.recMic = null; }
        if (this.recUnhooked) { A.out.connect(A.recDest); this.recUnhooked = false; }
        vs.getTracks().forEach(t => t.stop());
        res(new Blob(chunks, { type: rec.mimeType || 'video/webm' }));
        this.recorder = null;
      };
      rec.start(500);
    });
  }
  stopRecording() { this.recorder?.stop(); }
}
