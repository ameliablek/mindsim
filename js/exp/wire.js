// WIRE FABRIC — seen motion → heard sound (hearing-motion)
// A fine mesh of lines is pushed, folded and torn by motion: real optical flow from the camera or a video,
// or invisible movers and your finger in the abstract view. Where lines bunch, graphite-dark masses form.
// The motion also drives synthesised sound (switch "sound" on), because some people hear what they see move.
import { program, drawQuad, pingpong, target, GLSL_COMMON, hex2rgb } from '../core/gl.js';
import { GLSL_AUDIO, GLSL_CAM, setAudio, setCam } from './common.js';
const ENC = `uniform float enc; vec4 dec(vec4 c, vec4 lo, vec4 hi){ return enc>.5 ? mix(lo,hi,c) : c; } vec4 encd(vec4 c, vec4 lo, vec4 hi){ return enc>.5 ? clamp((c-lo)/(hi-lo),0.,1.) : c; }
`; const LO = 'vec4(-.6,-.6,0.,0.)', HI = 'vec4(.6,.6,3.,1.)';

const SIM_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D prev; uniform float relax, gain, elastic; uniform vec4 mv[5]; uniform vec2 mvv[5];
${GLSL_COMMON}${GLSL_AUDIO}${GLSL_CAM}${ENC}
vec4 R(vec2 q){ return dec(texture(prev,q), ${LO}, ${HI}); }
void main(){
  vec2 px = 1./vec2(textureSize(prev,0)); vec2 ar = vec2(aspect,1.);
  vec4 c = R(uv);
  vec4 n = (R(uv+vec2(px.x,0.))+R(uv-vec2(px.x,0.))+R(uv+vec2(0.,px.y))+R(uv-vec2(0.,px.y)))*.25;
  vec2 d = mix(c.rg, n.rg, elastic)*relax;
  float s = max(c.b*.985, 0.);
  if(hasCam>.5){ vec4 f = camFeat(uv); d += f.yz*gain*2.2; s = max(s, length(f.yz)*60.*gain + f.w*.4*gain); }
  for(int i=0;i<5;i++){ vec2 q = (uv-mv[i].xy)*ar; float w = exp(-dot(q,q)/(mv[i].z*mv[i].z))*mv[i].w; d += mvv[i]*w*gain; s = max(s, length(mvv[i])*w*40.*gain); }
  o = encd(vec4(clamp(d,-.6,.6), min(s,3.), 1.), ${LO}, ${HI});
}`;

const LINE_VS = `#version 300 es
precision highp float; layout(location=0) in vec3 a;
uniform sampler2D def; uniform float aspect, polar, crumple, t, lineA;
out float vA;
${GLSL_COMMON}${ENC}
void main(){
  vec2 r = a.xy; vec2 pos;
  if(polar > .5){ float ang = r.x*6.28318, rad = mix(.22,1.,r.y); pos = vec2(.5) + vec2(cos(ang)/aspect, sin(ang))*rad*.46; }
  else pos = r*1.08-.04;
  vec4 d = dec(texture(def, clamp(pos,0.,1.)), ${LO}, ${HI});
  vec2 q = pos + d.rg;
  float s = d.b;
  q += vec2(gnoise(vec3(pos*7., t*.15+a.z*.3)), gnoise(vec3(pos*7.+5., t*.15-a.z*.3)))*.045*crumple*min(s,2.);
  gl_Position = vec4(q*2.-1., 0., 1.);
  vA = lineA*(1.+s*2.4);
}`;
const LINE_FS = `#version 300 es
precision highp float; in float vA; out vec4 o; void main(){ o = vec4(vA); }`;

const COMP_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D ink, def; uniform float dark, room; uniform vec3 paper, inkC;
${GLSL_COMMON}${GLSL_AUDIO}${GLSL_CAM}${ENC}
void main(){
  float k = texture(ink, uv).r;
  float cov = 1.-exp(-k*1.6);
  vec3 base = paper;
  if(hasCam>.5){ vec3 c = cam(uv + dec(texture(def,uv), ${LO}, ${HI}).rg*.25); base = dark>.5 ? mix(paper, c*.45, room) : mix(paper, mix(vec3(luma(c)), c, .4)*.55+paper*.5, room); }
  vec3 col = dark>.5 ? base + inkC*cov*1.1 : base*(1.-cov) + inkC*cov;
  float g = h21(gl_FragCoord.xy*.5);
  col += (g-.5)*(dark>.5 ? .012 : .03);
  if(dark<.5) col *= .97+.03*gnoise(vec3(uv*vec2(aspect,1.)*60.,1.));
  else col *= 1.-.35*pow(length(uv-.5)*1.3,2.4);
  o = vec4(col,1.);
}`;

class Wire {
  constructor(gl, stage) {
    this.gl = gl; this.stage = stage;
    this.pSim = program(gl, SIM_FS); this.pLine = program(gl, LINE_FS, LINE_VS); this.pComp = program(gl, COMP_FS);
    this.vao = gl.createVertexArray(); this.vb = gl.createBuffer(); this.ib = gl.createBuffer();
    this.movers = [0, 1, 2].map(i => ({ ph: i * 2.1, fx: .37 + i * .19, fy: .29 + i * .23, px: null, py: null }));
    this.motion = { energy: 0, x: .5, y: .5, dx: 0, dy: 0, onset: false }; this.prevE = 0;
  }
  resize(w, h, detail) {
    const gl = this.gl;
    this.def?.dispose(); this.ink?.dispose();
    const s = 130 / Math.max(w, h);
    this.def = pingpong(gl, Math.max(8, Math.round(w * s)), Math.max(8, Math.round(h * s)), { float: true });
    this.ink = target(gl, w, h, { float: true });
    this.w = w; this.h = h; this.detail = detail; this.geomKey = null;
  }
  buildGeom(polar, aspect) {
    const key = polar + ':' + this.detail.toFixed(2) + ':' + aspect.toFixed(2);
    if (this.geomKey === key) return; this.geomKey = key;
    const gl = this.gl, L = Math.round(70 + 90 * this.detail), M = Math.round(180 + 160 * this.detail);
    const nx = polar ? L : Math.round(L * Math.min(1.6, Math.max(.6, aspect))), ny = L;
    const verts = [], idx = []; let v = 0;
    const strip = (fn, n) => { for (let i = 0; i < n; i++) { const [x, y, z] = fn(i / (n - 1)); verts.push(x, y, z); idx.push(v++); } idx.push(0xFFFFFFFF); };
    for (let j = 0; j < ny; j++) strip(s => [s, j / (ny - 1), j * .37], M);
    for (let i = 0; i < nx; i++) strip(s => [i / (nx - 1), s, i * .53 + 9], polar ? Math.round(M * .5) : M);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(gl.quadVAO);
    this.nIdx = idx.length; this.lineCount = nx + ny;
  }
  render(R) {
    const gl = this.gl, P = R.P, V = R.V, pt = this.stage.pointer;
    const polar = P.grid === 'polar';
    this.buildGeom(polar, R.aspect);
    // movers (abstract) + finger
    const mv = new Float32Array(20), mvv = new Float32Array(10);
    let energy = 0, ex = 0, ey = 0, edx = 0, edy = 0;
    if (!V.active) {
      this.movers.forEach((m, i) => {
        const s = .55 + .45 * Math.sin(R.t * .17 + m.ph);
        const x = .5 + Math.sin(R.t * m.fx * s + m.ph) * .36, y = .5 + Math.sin(R.t * m.fy * s * 1.2 + m.ph * 1.7) * .32;
        const vx = m.px == null ? 0 : (x - m.px), vy = m.py == null ? 0 : (y - m.py); m.px = x; m.py = y;
        mv.set([x, y, .06 + .06 * s, P.wander], i * 4); mvv.set([vx * 4.5, vy * 4.5], i * 2);
        const sp = Math.hypot(vx * R.aspect, vy) * 60 * P.wander; energy += sp; ex += x * sp; ey += y * sp; edx += vx; edy += vy;
      });
    } else {
      const S = V.stats; energy = S.motion * 3.2; ex = S.mx * energy; ey = S.my * energy; edx = S.fx; edy = S.fy;
    }
    if (pt && pt.down && pt.panel === R.panel) {
      mv.set([pt.x, pt.y, .06, 1], 12); mvv.set([pt.dx * 1.2, pt.dy * 1.2], 6);
      const sp = Math.hypot(pt.dx * R.aspect, pt.dy) * 60; energy += sp; ex += pt.x * sp; ey += pt.y * sp; edx += pt.dx; edy += pt.dy;
    }
    const M = this.motion;
    const e = Math.min(2, energy);
    M.onset = e - this.prevE > .25 && e > .4; this.prevE = this.prevE * .8 + e * .2;
    M.energy += (e - M.energy) * .2;
    if (energy > .01) { M.x += (ex / energy - M.x) * .2; M.y += (ey / energy - M.y) * .2; }
    M.dx = edx; M.dy = edy;
    if (R.panel === 0) this.stage.motionOut = M;
    // deformation sim
    const D = this.def; D.write.bind();
    setAudio(this.pSim.use(), R).t('prev', D.read.tex);
    setCam(this.pSim, R).f('enc', gl.floatOK ? 0 : 1).f('aspect', D.w / D.h).f('relax', .94 + P.memory * .055).f('gain', .6 + P.sensitivity * 1.4).f('elastic', .08 + (1 - P.memory) * .3)
      .v4('mv', mv); gl.uniform2fv(this.pSim.u('mvv'), mvv);
    drawQuad(gl); D.swap();
    // lines → ink coverage
    this.ink.bind(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const la = (P.weight * .22 + .05) * Math.min(1.6, Math.max(.6, this.h / 900)) * 120 / Math.sqrt(this.lineCount * 40);
    this.pLine.use().f('enc', gl.floatOK ? 0 : 1).t('def', D.read.tex).f('aspect', R.aspect).f('polar', polar ? 1 : 0).f('crumple', P.crumple * (R.reduced ? .4 : 1)).f('t', R.t).f('lineA', la);
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.LINE_STRIP, this.nIdx, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(gl.quadVAO); gl.disable(gl.BLEND);
    R.toScreen();
    const dark = P.ground === 'night';
    setAudio(this.pComp.use(), R).t('ink', this.ink.tex).t('def', D.read.tex);
    setCam(this.pComp, R).f('enc', gl.floatOK ? 0 : 1).f('dark', dark ? 1 : 0).f('room', P.room * R.intensity + (1 - R.intensity) * .9)
      .v3('paper', dark ? [.012, .013, .02] : hex2rgb('#f3f1ec')).v3('inkC', hex2rgb(P.inkColour || (dark ? '#dfe8ff' : '#111114')));
    drawQuad(gl);
  }
  dispose() { this.def?.dispose(); this.ink?.dispose(); const gl = this.gl; gl.deleteBuffer(this.vb); gl.deleteBuffer(this.ib); gl.deleteVertexArray(this.vao); }
}

export default {
  id: 'wire',
  title: 'Wire Fabric',
  kind: 'Seen motion → heard sound',
  term: 'hearing-motion',
  inputs: ['motion'], camera: true, makesSound: true,
  blurb: 'A fine mesh is pushed and folded by anything that moves. Switch sound on to hear the motion, as some people do.',
  how: [
    ['Motion', 'real movement in the camera or video pushes the mesh in the same direction'],
    ['Touch', 'drag across the work to push it yourself'],
    ['Folds', 'where lines bunch together, graphite-dark masses build up'],
    ['Sound', 'faster motion is louder and brighter; left and right become stereo position'],
    ['Stillness', 'the mesh slowly relaxes back, and the sound fades'],
  ],
  research: [
    ['reported', 'Some people hear sounds when they see things move or flash', 'Saenz & Koch 2008 — verify'],
    ['reported', 'Synesthetic mappings usually run one way; this is shown as motion → sound only', 'Brang & Ramachandran 2011'],
    ['imagined', 'The kinds of sound (whoosh, hum, chime) and the mesh are artistic choices', ''],
  ],
  params: [
    { key: 'soundMode', label: 'What motion sounds like', type: 'select', def: 'whoosh', options: [['whoosh', 'A filtered whoosh'], ['hum', 'A hum that bends with direction'], ['chime', 'Soft chimes on each new movement']] },
    { key: 'grid', label: 'Mesh', type: 'select', def: 'square', options: [['square', 'Woven grid'], ['polar', 'Orb (rings and spokes)']] },
    { key: 'ground', label: 'Ground', type: 'select', def: 'paper', options: [['paper', 'Paper and graphite'], ['night', 'Night']] },
    { key: 'inkColour', label: 'Line colour', type: 'colour', def: '#111114' },
    { key: 'weight', label: 'Line weight', type: 'range', def: 0.5 },
    { key: 'sensitivity', label: 'Sensitivity to motion', type: 'range', def: 0.5 },
    { key: 'memory', label: 'How long folds remain', type: 'range', def: 0.5 },
    { key: 'crumple', label: 'Crumpling', type: 'range', def: 0.5 },
    { key: 'wander', label: 'Abstract: invisible movers', type: 'range', def: 0.6 },
    { key: 'room', label: 'Camera: show the room', type: 'range', def: 0.5 },
  ],
  profiles: [
    { id: 'graphite', name: 'Paper and graphite', kind: 'imagined', note: 'Fine graphite lines on paper; motion sounds like air moving past.',
      values: { soundMode: 'whoosh', grid: 'square', ground: 'paper', inkColour: '#111114', weight: .5, sensitivity: .55, memory: .6, crumple: .55, wander: .6, room: .5 } },
    { id: 'orb', name: 'Orb', kind: 'imagined', note: 'A spherical web around an empty centre; motion becomes a hum whose pitch follows direction.',
      values: { soundMode: 'hum', grid: 'polar', ground: 'paper', inkColour: '#1a1622', weight: .65, sensitivity: .5, memory: .75, crumple: .4, wander: .7, room: .35 } },
    { id: 'loom', name: 'Night loom', kind: 'imagined', note: 'Pale threads on darkness; each new movement rings a soft chime.',
      values: { soundMode: 'chime', grid: 'square', ground: 'night', inkColour: '#cfe0ff', weight: .45, sensitivity: .7, memory: .35, crumple: .7, wander: .5, room: .6 } },
  ],
  create: (gl, stage) => new Wire(gl, stage),
};
