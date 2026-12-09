// CHROMATIC VEILS — sound → colour (chromesthesia)
// Sound pours coloured light into a slowly advected dye field; translucent membranes with fine thread
// textures carry that colour. In the camera, the dye is born along edges / surfaces / anchored forms,
// carried by real optical flow, and the membranes refract the room behind them.
import { program, drawQuad, pingpong, GLSL_COMMON, clamp } from '../core/gl.js';
import { PALETTES } from '../core/profiles.js';
import { GLSL_AUDIO, GLSL_CAM, setAudio, setCam, ColourTracker, srcToPanel, placementIndex, PARAM_COLOUR, PARAM_PLACEMENT } from './common.js';

const DYE_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D prev; uniform float decay, flowAmt, place, inject, pitchT;
uniform vec4 em[8]; uniform vec3 emc[8]; uniform int ne;
${GLSL_COMMON}${GLSL_AUDIO}${GLSL_CAM}
vec2 curl(vec2 p, float z){ float e=.03;
  float a=fbm3(vec3(p+vec2(0,e),z)), b=fbm3(vec3(p-vec2(0,e),z)), c=fbm3(vec3(p+vec2(e,0),z)), d=fbm3(vec3(p-vec2(e,0),z));
  return vec2(a-b, d-c)/(2.*e); }
void main(){
  vec2 p = uv*vec2(aspect,1.);
  vec2 v = curl(p*1.5, t*.04)*(.0009+.0035*uLevel+.0015*uPulse)*flowAmt + vec2(0.,.00018*flowAmt);
  v.x /= aspect;
  vec4 cf = vec4(0.);
  if(hasCam>.5){ cf = camFeat(uv); v += cf.yz*.85; }
  vec2 src = uv - v;
  vec2 px = 1./vec2(textureSize(prev,0));
  vec3 c = texture(prev, src).rgb;
  vec3 nb = (texture(prev,src+vec2(px.x,0.)).rgb+texture(prev,src-vec2(px.x,0.)).rgb+texture(prev,src+vec2(0.,px.y)).rgb+texture(prev,src-vec2(0.,px.y)).rgb)*.25;
  c = max(mix(c, nb, .04) * decay - .002, 0.);
  if(hasCam>.5){
    float m = 0.;
    if(place<.5) m = smoothstep(.12,.65,cf.x);
    else if(place<1.5) m = exp(-pow((camLum(uv)-pitchT)/.17,2.))*(1.-.6*cf.x)*.45;
    else if(place>2.5) m = .18*(.55+.45*fbm3(vec3(uv*2.2,t*.08)));
    m *= 1. + cf.w*1.5;
    c += uCol * m * inject;
  }
  for(int i=0;i<8;i++){ if(i>=ne) break; vec2 d = (uv-em[i].xy)*vec2(aspect,1.); c += emc[i]*exp(-dot(d,d)/(em[i].z*em[i].z))*em[i].w; }
  o = vec4(min(c, vec3(3.)), 1.);
}`;

const SHOW_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D dye; uniform float layers, membrane, lineAmt, irid, scaleK, assoc, refr; uniform vec4 shock[4];
${GLSL_COMMON}${GLSL_AUDIO}${GLSL_CAM}
void main(){
  vec2 p0 = uv*vec2(aspect,1.);
  vec2 disp = vec2(0.);
  for(int i=0;i<4;i++){ vec2 d = p0 - shock[i].xy*vec2(aspect,1.); float r = length(d), age = shock[i].z;
    float w = exp(-pow((r-age*.75)*10.,2.))*shock[i].w*exp(-age*1.6); disp += d/(r+1e-4)*w*.028; }
  float thick = mix(mix(.2,.016,membrane), .45, assoc);
  float la = lineAmt*(1.-assoc);
  float lf = mix(80., 300., clamp(uBright*1.2,0.,1.));
  vec3 acc = vec3(0.); float cover = 0.; vec2 rof = vec2(0.);
  for(int i=0;i<4;i++){
    if(float(i)>=layers) break;
    float fi = float(i);
    vec2 p = (p0+disp)*(1.05+fi*.42)*scaleK + vec2(fi*3.7,-fi*1.3);
    float tt = t*(.045+.018*fi);
    vec2 w = vec2(gnoise(vec3(p*.55, tt+fi)), gnoise(vec3(p*.55+7.3, tt-fi)));
    vec2 q = p + w*(1.1+.9*uComplex);
    float f = fbm3(vec3(q, tt*1.3+fi*2.));
    float d = abs(f - .04*sin(t*.17+fi*2.));
    float sheet = exp(-d/thick), rim = exp(-d/(thick*.22));
    float lines = .5+.5*sin(f*lf*(1.+fi*.15) + fi*1.7 + t*.25);
    lines = mix(lines, smoothstep(.3,.7,lines), membrane);
    vec2 duv = uv + w*(.06+.05*fi)*(1.+uComplex) + disp;
    vec3 dc = texture(dye, duv).rgb;
    float dl = max(dc.r, max(dc.g, dc.b));
    float a = sheet*(1.-la*.75+la*.75*lines)*.85 + rim*1.1*(1.-assoc);
    vec3 tint = mix(vec3(1.), thinfilm(f*2.4+fi*.21+w.x*.5+uPitch*.3), irid*.75);
    vec3 cc = dc*tint*a*1.5 + vec3(.55,.6,.78)*a*(hasCam>.5 ? .016 : .03)*(1.-assoc);
    acc += cc*(1.-cover*.4);
    float k = a*min(1.,dl);
    cover = min(1., cover + k*.45);
    rof += w*k;
  }
  vec3 dye0 = texture(dye, uv+disp).rgb;
  vec3 glow = vec3(0.);
  for(int i=0;i<8;i++){ float an = float(i)*2.39996, r = .012+.02*sqrt(float(i)); glow += texture(dye, uv+disp+vec2(cos(an)/aspect, sin(an))*r*(1.+assoc*3.)).rgb; }
  glow /= 8.;
  vec3 col;
  float n = h21(gl_FragCoord.xy+fract(t)*91.)-.5;
  if(hasCam>.5){
    vec2 cuv = uv + (rof*.018*refr + disp*.6)*(1.-assoc);
    vec3 base = cam(cuv);
    float k = uIntensity;
    base = mix(base, vec3(luma(base)), .22*k) * (1. - .3*k*cover);
    vec3 light = (acc*1.15 + glow*(.35+.6*assoc) + dye0*.18) * k;
    if(assoc>.5){ // associated: colour felt as a soft field, not attached to objects
      light *= .55*smoothstep(.0,.6, 1.-length((uv-.5)*vec2(1.,1.3))*.9);
    }
    col = 1. - (1.-base)*(1.-clamp(1.-exp(-light*1.4),0.,1.));
  } else {
    vec3 bg = mix(vec3(.006,.005,.012), vec3(.016,.013,.03), uv.y);
    bg += glow*.08;
    col = bg + acc*1.1 + glow*(.16+assoc*.9) + dye0*.04;
    col = 1. - exp(-col*1.25);
    col *= 1. - .5*pow(length(uv-.5)*1.25, 2.4);
  }
  o = vec4(col + n*.012, 1.);
}`;

class Veils {
  constructor(gl) {
    this.gl = gl;
    this.pDye = program(gl, DYE_FS); this.pShow = program(gl, SHOW_FS);
    this.cols = new ColourTracker(); this.em = []; this.shocks = []; this.acc = 0; this.seed = Math.random() * 10;
  }
  resize(w, h, detail) {
    this.dye?.dispose();
    const s = Math.min(1, 520 / Math.max(w, h)) * (0.7 + 0.3 * detail);
    this.dye = pingpong(this.gl, Math.max(8, Math.round(w * s)), Math.max(8, Math.round(h * s)), { float: true });
    this.detail = detail;
  }
  render(R) {
    const gl = this.gl, F = R.F, P = R.P, V = R.V, dt = R.dt;
    const assoc = P.localisation === 'associated';
    const place = assoc ? 3 : placementIndex(P.placement);
    const cols = this.cols.update(P, F);
    // emitters: continuous while sounding, an extra burst per onset
    this.acc += dt;
    const sounding = F.presence > 0.25 && F.level > 0.04;
    const camOn = V.active;
    const spawn = (col, k) => {
      let x, y;
      if (camOn && place === 2) { [x, y] = srcToPanel(V, V.stats.hot.x, V.stats.hot.y); x += (Math.random() - .5) * .12; y += (Math.random() - .5) * .12; }
      else if (camOn) return;
      else {
        x = .5 + .38 * Math.sin(R.t * .31 + this.seed) + .14 * Math.sin(R.t * 1.13) + (k - 1) * .16;
        y = F.voiced ? .14 + .72 * F.pitchNorm : .5 + (F.bright - .5) * .55;
      }
      const r = .085 * (.35 + .65 * F.level) * (1.25 - .5 * F.pitchNorm) * (.45 + P.scale * 1.1) * (assoc ? 2.2 : 1);
      this.em.push({ x, y, r, c: col.slice(), s: (.09 + .16 * F.level + .3 * (F.onset ? F.onsetStrength : 0)) * (assoc ? .5 : 1), b: R.t, life: .25 + .25 * F.sustain });
    };
    if (sounding && (F.onset || this.acc > .06)) {
      this.acc = 0;
      const layers = F.complexity > .45 && P.colourMode === 'notes' ? 3 : 1;
      for (let k = 0; k < layers; k++) spawn(cols[k], layers === 1 ? 1 : k);
    }
    if (F.onset && F.onsetStrength > .35 && !R.reduced) {
      let x = .5, y = .5;
      if (camOn) [x, y] = srcToPanel(V, V.stats.hot.x, V.stats.hot.y);
      else if (this.em.length) { const e = this.em[this.em.length - 1]; x = e.x; y = e.y; }
      this.shocks.push({ x, y, b: R.t, s: Math.min(1, F.onsetStrength) * (.5 + F.bass) });
      if (this.shocks.length > 4) this.shocks.shift();
    }
    this.em = this.em.filter(e => R.t - e.b < e.life); if (this.em.length > 8) this.em.splice(0, this.em.length - 8);
    const em = new Float32Array(32), emc = new Float32Array(24);
    this.em.forEach((e, i) => { const a = 1 - (R.t - e.b) / e.life; em.set([e.x, e.y, e.r, e.s * a], i * 4); emc.set(e.c, i * 3); });
    const sh = new Float32Array(16);
    this.shocks.forEach((s, i) => sh.set([s.x, s.y, R.t - s.b, s.s], i * 4));
    // advect + inject
    const D = this.dye; D.write.bind();
    const decay = 1 - (1 - P.persistence) * .05 - .004;
    const inject = (sounding ? (.03 + .11 * F.level + .1 * F.pulse) : 0) * R.intensity * (assoc ? .5 : 1);
    setAudio(this.pDye.use(), R, cols).t('prev', D.read.tex);
    setCam(this.pDye, R).f('aspect', D.w / D.h).f('decay', decay).f('flowAmt', .4 + P.flow * 1.6)
      .f('place', place).f('inject', inject).f('pitchT', .12 + .76 * (F.voiced ? F.pitchNorm : F.bright))
      .v4('em', em).v3('emc', emc).i('ne', this.em.length);
    drawQuad(gl); D.swap();
    // display
    R.toScreen();
    const layers = Math.round(2 + this.detail * 1.2 + (F.complexity > .4 ? 1 : 0));
    setAudio(this.pShow.use(), R, cols).t('dye', D.read.tex);
    setCam(this.pShow, R).f('layers', Math.min(4, layers)).f('membrane', P.membrane).f('lineAmt', P.lines).f('irid', P.iridescence)
      .f('scaleK', 1.6 - P.scale * .9).f('assoc', assoc ? 1 : 0).f('refr', P.refraction).v4('shock', sh);
    drawQuad(gl);
  }
  dispose() { this.dye?.dispose(); }
}

export default {
  id: 'veils',
  title: 'Chromatic Veils',
  kind: 'Sound → colour',
  term: 'chromesthesia',
  inputs: ['sound'], camera: true,
  blurb: 'Sound pours coloured light into translucent membranes. Pitch, timbre and loudness each shape a different part of the colour.',
  how: [
    ['Pitch', 'chooses the colour and how high it sits; higher notes are smaller'],
    ['Loudness', 'sets how much colour pours in and how far it spreads'],
    ['Timbre', 'bright, buzzy sounds weave fine threads; mellow sounds make soft membranes'],
    ['Chords', 'when several notes sound, their colours layer instead of one invented note'],
    ['Sudden sounds', 'send a ripple through the membranes (and the room)'],
    ['Silence', 'lets the colour thin out and drift away'],
  ],
  research: [
    ['shared', 'Higher pitch tends to look lighter, smaller and higher; louder looks bigger', 'Bragança, Fonseca & Caramelli 2015'],
    ['reported', 'Coloured hearing (chromesthesia) is a documented form of synesthesia; each person’s colours differ', 'Ward et al. 2006 — verify'],
    ['reported', 'Vowel sounds trigger consistent colours in some people', 'Moos et al. 2014 — verify'],
    ['imagined', 'The membranes, threads and iridescence are an artistic material choice', ''],
  ],
  params: [
    ...PARAM_COLOUR,
    PARAM_PLACEMENT,
    { key: 'localisation', label: 'Where the colour is felt', type: 'select', def: 'projected', options: [['projected', 'Out in the world (projector-like)'], ['associated', 'In the mind’s eye (associator-like)']] },
    { key: 'membrane', label: 'Soft cloud ↔ crisp membrane', type: 'range', def: 0.75 },
    { key: 'lines', label: 'Fine thread texture', type: 'range', def: 0.7 },
    { key: 'iridescence', label: 'Iridescence', type: 'range', def: 0.6 },
    { key: 'persistence', label: 'How long colour lingers', type: 'range', def: 0.6 },
    { key: 'flow', label: 'Drift and flow', type: 'range', def: 0.5 },
    { key: 'scale', label: 'Scale of forms', type: 'range', def: 0.5 },
    { key: 'refraction', label: 'Camera: refraction of the room', type: 'range', def: 0.6 },
  ],
  profiles: [
    { id: 'ribbons', name: 'Glass ribbons', kind: 'imagined', note: 'Each of the twelve notes has its own colour; colour gathers along the outlines of things.',
      values: { colourMode: 'notes', noteColours: PALETTES.scriabin, placement: 'edges', localisation: 'projected', membrane: .85, lines: .8, iridescence: .7, persistence: .55, flow: .5, scale: .45, refraction: .7 } },
    { id: 'lightness', name: 'Pitch lightness', kind: 'shared', note: 'Low sounds are deep and dark, high sounds pale and light. Most people share this tendency, synesthetes or not.',
      values: { colourMode: 'pitch', lowColour: '#241064', highColour: '#fff0c0', placement: 'surfaces', localisation: 'projected', membrane: .45, lines: .35, iridescence: .25, persistence: .7, flow: .35, scale: .65, refraction: .4 } },
    { id: 'vowel', name: 'Vowel weather', kind: 'reported', note: 'Vowels set the colour (“ee” yellow-green, “ah” red, “oo” deep blue), felt as soft weather in the mind’s eye rather than on objects.',
      values: { colourMode: 'vowel', placement: 'diffuse', localisation: 'associated', membrane: .15, lines: .1, iridescence: .2, persistence: .85, flow: .7, scale: .8, refraction: .2 } },
  ],
  create: gl => new Veils(gl),
};
