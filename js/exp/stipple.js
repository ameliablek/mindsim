// STIPPLE FORMS — sound → shape and location
// Each phrase of sound becomes a sculptural form made of thousands of dots, shaped by the sound's
// spectrum at the moment it was heard. Pitch places it higher and smaller; timbre makes it angular or soft.
// In the camera, the room is re-drawn in stippled dots and the forms hang where the scene is most alive.
import { program, drawQuad, target, GLSL_COMMON, hex2rgb, clamp } from '../core/gl.js';
import { PALETTES } from '../core/profiles.js';
import { GLSL_AUDIO, GLSL_CAM, setAudio, setCam, ColourTracker, srcToPanel, PARAM_COLOUR } from './common.js';

const PT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aUV;
uniform float t, aspect, ptScale, angular, lobes, twist, bend, dissolve, seed, scale, live, grow;
uniform vec3 pos; uniform float coef[8]; uniform mat3 rotM; uniform sampler2D spec;
out float vLit; out float vA;
float hh(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
vec3 surf(vec2 q){
  float u = q.x*6.28318, v = q.y;
  float x = v*6.999; int i0 = int(floor(x)); float f = fract(x); f = f*f*(3.-2.*f);
  float r = mix(coef[i0], coef[min(i0+1,7)], f);
  if(live>.5) r = mix(r, texture(spec, vec2(.06+v*.62,.5)).r*1.1, .55);
  r = .16 + .62*r;
  r *= sin(3.14159*mix(.04,.96,v))*.88+.12;
  float k = max(3., lobes), seg = 6.28318/k;
  r *= 1. + .16*sin(u*k + v*twist + t*.35 + seed)*(.3+.7*sin(v*3.14159));
  float a = mod(u + v*twist*.25 + seed, seg) - seg*.5;
  r *= mix(1., cos(seg*.5)/cos(a), angular);
  vec3 p = vec3(cos(u)*r, (v-.5)*1.9*grow, sin(u)*r);
  p.x += sin(v*3.3+seed)*bend*.42; p.z += cos(v*2.6+seed*1.3)*bend*.3;
  return p;
}
void main(){
  vec3 p = surf(aUV), pu = surf(aUV+vec2(.003,0.)), pv = surf(aUV+vec2(0.,.003));
  vec3 n = normalize(cross(pu-p, pv-p));
  vec3 j = vec3(hh(aUV*13.1+seed), hh(aUV*7.3+1.), hh(aUV*3.7+2.))-.5;
  p += j*dissolve*dissolve*1.8 + j*.006;
  p = rotM*p*scale + pos; n = rotM*n;
  float z = 3.2 - p.z;
  gl_Position = vec4(p.x/z*2./aspect, p.y/z*2., 0., 1.);
  float lit = abs(dot(n, normalize(vec3(-.45,.55,.7))));
  lit = lit*.8 + .2*pow(1.-abs(n.z),2.);
  vLit = lit;
  float d = hh(aUV*91.7+seed);
  vA = (1.-dissolve) * step(d, lit*1.15+.05);
  gl_PointSize = ptScale*(.45+1.1*lit)/z*3.2;
}`;
const PT_FS = `#version 300 es
precision highp float; in float vLit; in float vA; out vec4 o; uniform vec3 dotCol; uniform float bright;
void main(){ float d = length(gl_PointCoord-.5); float a = smoothstep(.5,.28,d)*vA; if(a<.01) discard; o = vec4(dotCol*(.5+.7*vLit)*bright*a, a); }`;

const FADE_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D prev; uniform float keep;
void main(){ o = texture(prev, uv)*keep; }`;

const COMP_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D acc; uniform float cellN, worldAmt, monoDots, pushK; uniform vec3 dotCol; uniform vec4 forms[4];
${GLSL_COMMON}${GLSL_AUDIO}${GLSL_CAM}
void main(){
  vec3 a = texture(acc, uv).rgb;
  vec3 col;
  if(hasCam>.5){
    vec2 ar = vec2(aspect,1.);
    vec2 push = vec2(0.);
    for(int i=0;i<4;i++){ vec2 d = (uv-forms[i].xy)*ar; float r = length(d); push += d/(r+1e-3)*forms[i].w*exp(-r*3.)*(.5+.5*sin(r*28.-t*4.)); }
    vec2 g = (uv*ar + push*pushK*.03)*cellN; vec2 id = floor(g), f = fract(g)-.5;
    vec2 cuv = (id+.5)/cellN/ar;
    vec3 sc = cam(cuv); float L = luma(sc);
    float r = sqrt(L)*.56;
    float dotA = smoothstep(r, r-.12, length(f));
    vec3 dotc = mix(sc*1.25, dotCol*L*1.3, monoDots);
    vec3 hal = mix(vec3(.012,.011,.01), dotc, dotA);
    vec3 base = cam(uv);
    col = mix(base, hal, worldAmt);
    col = 1.-(1.-col)*(1.-clamp(a*1.1,0.,1.));
  } else {
    vec3 bg = mix(vec3(.012,.011,.01), vec3(.03,.028,.026), uv.y);
    float vg = 1. - .55*pow(length(uv-.5)*1.3,2.2);
    col = (bg + a*1.05)*vg;
    col = 1.-exp(-col*1.5);
  }
  o = vec4(col + (h21(gl_FragCoord.xy+t)-.5)*.012, 1.);
}`;

function rotY(a, tilt) {
  const c = Math.cos(a), s = Math.sin(a), ct = Math.cos(tilt), st = Math.sin(tilt);
  // R = Rx(tilt) * Ry(a), column-major for GLSL
  return new Float32Array([c, st * s, -ct * s, 0, ct, st, s, -st * c, ct * c]);
}

class Stipple {
  constructor(gl) {
    this.gl = gl;
    this.pPt = program(gl, PT_FS, PT_VS); this.pFade = program(gl, FADE_FS); this.pComp = program(gl, COMP_FS);
    this.cols = new ColourTracker(); this.forms = []; this.lastSpawn = -9; this.slot = 0;
    this.vao = gl.createVertexArray(); this.buf = gl.createBuffer();
  }
  resize(w, h, detail) {
    const gl = this.gl;
    this.acc?.dispose(); this.acc2?.dispose();
    this.acc = target(gl, w, h, { float: true }); this.acc2 = target(gl, w, h, { float: true });
    const NU = Math.round(130 + 110 * detail), NV = Math.round(100 + 100 * detail);
    const a = new Float32Array(NU * NV * 2); let k = 0;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { a[k++] = (i + (j % 2) * .5) / NU; a[k++] = (j + .5) / NV; }
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(gl.quadVAO);
    this.count = NU * NV; this.detail = detail; this.h = h;
    this.maxForms = detail > .7 ? 4 : 3;
  }
  spawn(R, cols) {
    const F = R.F, P = R.P, V = R.V;
    const live = this.forms.find(f => f.live); if (live) { live.live = false; live.coef = this.bands(F); live.born2 = R.t; }
    let x, y;
    if (V.active) { const [u, v] = srcToPanel(V, V.stats.hot.x, V.stats.hot.y); x = (u * 2 - 1) * R.aspect * 1.5 * .85; y = (v * 2 - 1) * 1.5 * .8; x += (Math.random() - .5) * .5; }
    else { const s = [-0.62, 0.1, 0.66, -0.15][this.slot++ % 4]; x = s * R.aspect * 1.4; y = F.voiced ? (F.pitchNorm - .5) * 1.5 : (F.bright - .5) * 1.0; }
    const angular = clamp(P.angular * .7 + F.bright * .55 + F.flatness * .3 - .3);
    this.forms.push({
      live: true, born: R.t, x, y, z: (Math.random() - .5) * .6, coef: this.bands(F),
      scale: (.45 + .55 * Math.max(F.level, .3)) * (1.25 - .5 * F.pitchNorm) * (.55 + P.size * .8),
      angular, lobes: 3 + Math.round(P.lobes * 4 + F.complexity * 3), twist: (Math.random() - .5) * 6 * P.twist,
      bend: .4 + Math.random() * .8, seed: Math.random() * 50, rot: Math.random() * 6, rs: (Math.random() < .5 ? -1 : 1) * (.1 + .15 * Math.random()),
      tilt: (Math.random() - .5) * .7, col: cols[0].slice(),
    });
    while (this.forms.length > this.maxForms) this.forms.shift();
    this.lastSpawn = R.t;
  }
  bands(F) { const c = new Float32Array(8); for (let b = 0; b < 8; b++) { let s = 0; for (let i = 0; i < 20; i++) s += F.spec[16 + b * 20 + i]; c[b] = s / 20 / 255; } let m = 0; for (const v of c) m = Math.max(m, v); for (let b = 0; b < 8; b++) c[b] = m ? .2 + .8 * c[b] / m : .5; return c; }
  render(R) {
    const gl = this.gl, F = R.F, P = R.P;
    const cols = this.cols.update(P, F);
    if (F.presence > .3 && ((F.onset && F.onsetStrength > .4 && R.t - this.lastSpawn > 1.1) || (!this.forms.some(f => f.live) && F.level > .1))) this.spawn(R, cols);
    // live form follows sound; ends after silence
    const live = this.forms.find(f => f.live);
    if (live) {
      live.scale += ((.45 + .55 * Math.max(F.level, .25)) * (1.25 - .5 * F.pitchNorm) * (.55 + P.size * .8) - live.scale) * .03;
      for (let i = 0; i < 3; i++) live.col[i] += (cols[0][i] - live.col[i]) * .05;
      if (F.silence > 1.2) { live.live = false; live.coef = this.bands(F); live.born2 = R.t; }
    }
    const life = 6 + P.persistence * 14;
    this.forms = this.forms.filter(f => R.t - (f.born2 || 1e9) < life + 3);
    // trails: fade previous accumulation
    const A = this.acc, B = this.acc2; B.bind();
    this.pFade.use().t('prev', A.tex).f('keep', R.reduced ? .5 : .35 + P.persistence * .6); drawQuad(gl);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.vao);
    const pr = this.pPt.use(); pr.t('spec', R.spec).f('t', R.t).f('aspect', R.aspect).f('ptScale', (1.1 + P.dotSize * 2.4) * this.h / 700 * (R.V.active ? .85 : 1));
    const dotBase = hex2rgb(P.dotColour || '#f1ead8');
    const forms4 = new Float32Array(16);
    this.forms.forEach((f, i) => {
      const age = R.t - f.born, dead = f.born2 ? Math.max(0, (R.t - f.born2 - life) / 3) : 0;
      const grow = Math.min(1, age * 1.4);
      const dissolve = Math.max(dead, 1 - grow) * (R.reduced ? .6 : 1);
      const drift = f.live ? 0 : (R.t - (f.born2 || R.t)) * .02;
      const tint = P.tint;
      const c = [0, 1, 2].map(k => dotBase[k] * (1 - tint) + f.col[k] * tint * 1.25);
      pr.f('angular', f.angular).f('lobes', f.lobes).f('twist', f.twist).f('bend', f.bend).f('seed', f.seed).f('scale', f.scale * (.6 + .4 * grow))
        .f('dissolve', clamp(dissolve)).f('live', f.live ? 1 : 0).f('grow', .7 + .3 * grow)
        .v3('pos', [f.x * (1 + drift), f.y + drift * .3, f.z]).m3('rotM', rotY(f.rot + R.t * f.rs * (R.reduced ? .4 : 1), f.tilt));
      gl.uniform1fv(pr.u('coef'), f.coef);
      gl.uniform3fv(pr.u('dotCol'), c);
      gl.uniform1f(pr.u('bright'), (f.live ? .7 + .5 * F.level : .75) * (.6 + .4 * R.intensity));
      gl.drawArrays(gl.POINTS, 0, this.count);
      const sx = .5 + f.x / (3.2 - f.z) * 2 / R.aspect * .5, sy = .5 + f.y / (3.2 - f.z) * 2 * .5;
      if (i < 4) forms4.set([sx, sy, f.scale, f.live ? F.level : .1], i * 4);
    });
    gl.bindVertexArray(gl.quadVAO);
    gl.disable(gl.BLEND);
    this.acc = B; this.acc2 = A;
    R.toScreen();
    const world = R.V.active ? R.intensity * P.stippleWorld * (.35 + .65 * Math.min(1, F.presence + .2)) : 0;
    setAudio(this.pComp.use(), R, cols).t('acc', B.tex);
    setCam(this.pComp, R).f('cellN', 40 + 110 * (1 - P.dotSize) * (.6 + .4 * this.detail)).f('worldAmt', world)
      .f('monoDots', P.monoWorld ? 1 : 0).f('pushK', 1).v3('dotCol', dotBase).v4('forms', forms4);
    drawQuad(gl);
  }
  dispose() { this.acc?.dispose(); this.acc2?.dispose(); this.gl.deleteBuffer(this.buf); this.gl.deleteVertexArray(this.vao); }
}

export default {
  id: 'stipple',
  title: 'Stipple Forms',
  kind: 'Sound → shape and location',
  term: 'sound–shape',
  inputs: ['sound'], camera: true,
  blurb: 'Each phrase of sound becomes a sculpture of dots, shaped by that sound’s spectrum and hung in space.',
  how: [
    ['Spectrum', 'the balance of low and high frequencies sets the form’s profile from base to top'],
    ['Pitch', 'high sounds hang higher and smaller; low sounds sit lower and larger'],
    ['Timbre', 'bright or noisy sounds make angular, faceted forms; pure tones make round ones'],
    ['Onsets', 'a new phrase starts a new form; older forms drift off and scatter'],
    ['Loudness', 'swells the living form'],
    ['Camera', 'the room is redrawn in dots that ripple outwards from each form'],
  ],
  research: [
    ['reported', 'Some synesthetes see sounds as shapes located in space around them', 'Chiou, Stelter & Rich 2013 — verify'],
    ['shared', 'High pitch tends to look higher and smaller; loud sounds look bigger', 'Bragança, Fonseca & Caramelli 2015'],
    ['imagined', 'The stippled sculpture style is an artistic choice', ''],
  ],
  params: [
    ...PARAM_COLOUR,
    { key: 'dotColour', label: 'Dot colour', type: 'colour', def: '#f1ead8' },
    { key: 'tint', label: 'How much sound colour tints the dots', type: 'range', def: 0.2 },
    { key: 'angular', label: 'Round ↔ angular', type: 'range', def: 0.4 },
    { key: 'lobes', label: 'Folds and lobes', type: 'range', def: 0.4 },
    { key: 'twist', label: 'Twist', type: 'range', def: 0.5 },
    { key: 'size', label: 'Size of forms', type: 'range', def: 0.5 },
    { key: 'dotSize', label: 'Dot size', type: 'range', def: 0.4 },
    { key: 'persistence', label: 'How long forms remain', type: 'range', def: 0.4 },
    { key: 'stippleWorld', label: 'Camera: redraw the room in dots', type: 'range', def: 0.7 },
    { key: 'monoWorld', label: 'Camera: dots in one colour', type: 'select', def: false, options: [[false, 'Use the room’s colours'], [true, 'Use the dot colour']] },
  ],
  profiles: [
    { id: 'bone', name: 'Bone white', kind: 'imagined', note: 'Pale, softly lit sculptures; the room becomes a monochrome engraving.',
      values: { colourMode: 'notes', noteColours: PALETTES.scriabin, dotColour: '#f1ead8', tint: .08, angular: .3, lobes: .35, twist: .5, size: .55, dotSize: .35, persistence: .35, stippleWorld: .8, monoWorld: true } },
    { id: 'chorus', name: 'Coloured chorus', kind: 'imagined', note: 'Dots take each note’s colour; lobed, rounded forms that linger.',
      values: { colourMode: 'notes', noteColours: PALETTES.verdant, dotColour: '#fff4e0', tint: .85, angular: .05, lobes: .8, twist: .3, size: .5, dotSize: .5, persistence: .75, stippleWorld: .55, monoWorld: false } },
    { id: 'crystal', name: 'Crystalline', kind: 'shared', note: 'Faceted forms whose lightness follows pitch, with long trails; brighter timbres cut sharper facets.',
      values: { colourMode: 'pitch', lowColour: '#3a4bd8', highColour: '#e8fbff', dotColour: '#d8ecff', tint: .7, angular: .95, lobes: .1, twist: .9, size: .4, dotSize: .2, persistence: .9, stippleWorld: .65, monoWorld: false } },
  ],
  create: gl => new Stipple(gl),
};
