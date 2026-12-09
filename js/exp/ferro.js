// LIQUID METAL — sound → texture and shape
// A ferrofluid-like surface: loudness raises a hexagonal field of spikes, timbre sets how sharp they are,
// pitch sets their spacing, sudden sounds send ripples across it. In the camera, the room itself becomes
// the liquid's relief and reflection: spikes rise along real outlines and the scene ripples with onsets.
import { program, drawQuad, pingpong, GLSL_COMMON } from '../core/gl.js';
import { PALETTES } from '../core/profiles.js';
import { GLSL_AUDIO, GLSL_CAM, setAudio, setCam, ColourTracker, srcToPanel, placementIndex, PARAM_COLOUR, PARAM_PLACEMENT } from './common.js';

const ENC = `uniform float enc; vec4 dec(vec4 c, vec4 lo, vec4 hi){ return enc>.5 ? mix(lo,hi,c) : c; } vec4 encd(vec4 c, vec4 lo, vec4 hi){ return enc>.5 ? clamp((c-lo)/(hi-lo),0.,1.) : c; }
`; const LO = 'vec4(0.,-2.,-2.,0.)', HI = 'vec4(1.6,2.,2.,1.)';
const HEX = `
vec4 hexCell(vec2 p){ vec2 s = vec2(1.,1.7320508); vec2 a = mod(p,s)-s*.5, b = mod(p-s*.5,s)-s*.5; vec2 g = dot(a,a)<dot(b,b)?a:b; return vec4(g, p-g); }
float spikeShape(vec2 p, float sharp){ vec4 h = hexCell(p); float q = clamp(length(h.xy)/.52,0.,1.);
  float dome = sqrt(max(0.,1.-q*q)), needle = pow(1.-q, 2.8); return mix(dome, needle, sharp)*(.65+.35*h21(floor(h.zw*vec2(2.,1.1547)+.5))); }
`;

const SIM_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D prev; uniform float relax, place, inject, pitchT; uniform vec4 mag[3]; uniform vec4 imp[4]; uniform int nimp;
${GLSL_COMMON}${GLSL_AUDIO}${GLSL_CAM}${ENC}
vec4 R(vec2 q){ return dec(texture(prev,q), ${LO}, ${HI}); }
void main(){
  vec2 px = 1./vec2(textureSize(prev,0)); vec2 ar = vec2(aspect,1.);
  vec4 c = R(uv);
  vec4 n = R(uv+vec2(px.x,0.))+R(uv-vec2(px.x,0.))+R(uv+vec2(0.,px.y))+R(uv-vec2(0.,px.y));
  float e = mix(c.r, n.r*.25, .12)*relax;
  if(hasCam>.5){
    vec4 f = camFeat(uv); float m = 0.;
    if(place<.5) m = smoothstep(.1,.6,f.x);
    else if(place<1.5) m = exp(-pow((camLum(uv)-pitchT)/.2,2.))*.6;
    else if(place>2.5) m = .35;
    e += m*inject*.6*(1.+f.w);
  }
  for(int i=0;i<3;i++){ vec2 d = (uv-mag[i].xy)*ar; e += exp(-dot(d,d)/(mag[i].z*mag[i].z))*mag[i].w; }
  float lap = n.g - 4.*c.g;
  float w = (2.*c.g - c.b + .42*lap)*.982;
  for(int i=0;i<4;i++){ if(i>=nimp) break; vec2 d = (uv-imp[i].xy)*ar; w += exp(-dot(d,d)/(imp[i].z*imp[i].z))*imp[i].w; }
  o = encd(vec4(clamp(e,0.,1.6), clamp(w,-2.,2.), c.g, 1.), ${LO}, ${HI});
}`;

const OIL = `vec3 oil(float x){ vec3 c = .5+.5*cos(6.28318*(x+vec3(0.,.12,.27))); c.g *= .7; return c*1.25; }`;
const WORLD_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D sim; uniform float sharp, cells, irid, refl, steps;
${GLSL_COMMON}${GLSL_AUDIO}${HEX}${OIL}${ENC}
vec2 toTex(vec2 xz){ return vec2(xz.x/9.+.5, (-xz.y-.6)/11.); }
float H(vec2 xz){
  vec4 s = dec(texture(sim, toTex(xz)), ${LO}, ${HI});
  float sw = fbm3(vec3(xz*.32, t*.05))*(.22+.4*uBass) + gnoise(vec3(xz*1.3, t*.12))*.04;
  float sp = spikeShape(xz*cells, sharp)*s.r*(.5+1.1*uLevel)*2.4/cells;
  return sw + s.g*.22 + sp;
}
vec3 env(vec3 r){
  vec3 c = vec3(.003,.003,.005);
  c += vec3(.55,.58,.72)*.55*exp(-abs(r.y-.05)*22.)*(.35+.65*smoothstep(-1.,1.,r.x));
  c += vec3(1.,.98,.95)*2.2*smoothstep(.55,.8,r.y)*smoothstep(.55,.12,abs(r.x+.25));
  c += vec3(.9,.92,1.)*1.2*smoothstep(.02,0.,abs(r.y-.32-.05*r.x))*smoothstep(.9,.2,abs(r.x-.4));
  c += uCol*2.4*exp(-length(r.xz-normalize(vec2(-.85,-.45)))*3.5)*smoothstep(-.1,.45,r.y);
  c += uCol2*1.4*exp(-length(r.xz-normalize(vec2(.9,-.35)))*4.5)*smoothstep(-.1,.35,r.y);
  return c;
}
void main(){
  vec2 p = (uv-.5)*vec2(aspect,1.);
  vec3 ro = vec3(sin(t*.05)*.4, 1.25+.1*sin(t*.07), 1.6), ta = vec3(0.,.05,-3.5);
  vec3 f = normalize(ta-ro), rr = normalize(cross(f,vec3(0,1,0))), up = cross(rr,f);
  vec3 rd = normalize(p.x*rr + p.y*up + 1.45*f);
  float d = .2, dy = 1., st = 0.; vec3 q;
  for(int i=0;i<110;i++){ if(float(i)>=steps) break; q = ro+rd*d; dy = q.y - H(q.xz); if(dy < .0015*d || d > 15.) break; st = max(dy*.38, .004+.002*d); d += st; }
  float lo = d - st, hi = d;
  for(int i=0;i<5;i++){ float m = (lo+hi)*.5; vec3 mq = ro+rd*m; if(mq.y - H(mq.xz) < 0.) hi = m; else lo = m; }
  d = hi; q = ro+rd*d;
  vec3 col;
  if(d > 15. || rd.y > .2){ col = env(rd)*.35; }
  else {
    float e = .012+.003*d; float h0 = H(q.xz);
    vec3 n = normalize(vec3(h0-H(q.xz+vec2(e,0.)), e, h0-H(q.xz+vec2(0.,e))));
    vec3 r = reflect(rd,n);
    float fr = .25 + .75*pow(1.-max(dot(n,-rd),0.),4.);
    vec3 film = mix(vec3(1.), oil(dot(n,-rd)*1.2 + h0*2. + t*.02), irid*.7);
    col = env(r)*film*fr*refl*1.1 + vec3(.004);
    float s = dec(texture(sim, toTex(q.xz)), ${LO}, ${HI}).r;
    col += uCol*.05*s*uLevel;
    col *= exp(-d*.1);
  }
  col = aces(col*1.1);
  col *= 1. - .45*pow(length(uv-.5)*1.3,2.4);
  o = vec4(pow(col, vec3(.95)) + (h21(gl_FragCoord.xy+t)-.5)*.01, 1.);
}`;

const CAM_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D sim; uniform float sharp, cells, irid, refl, relief;
${GLSL_COMMON}${GLSL_AUDIO}${GLSL_CAM}${HEX}${OIL}${ENC}
float H(vec2 q){ vec4 s = dec(texture(sim, q), ${LO}, ${HI}); return relief*camLum(q)*.6 + spikeShape(q*vec2(aspect,1.)*cells, sharp)*s.r*(.35+.9*uLevel) + s.g*.5; }
void main(){
  vec2 px = 1.5/vec2(textureSize(sim,0))*.5;
  float h0 = H(uv), hx = H(uv+vec2(px.x,0.)), hy = H(uv+vec2(0.,px.y));
  vec3 n = normalize(vec3((h0-hx)*2.2, (h0-hy)*2.2, px.x*6.));
  vec4 s = dec(texture(sim, uv), ${LO}, ${HI});
  float k = uIntensity;
  vec3 base = cam(uv + n.xy*.012*k*(abs(s.g)+.2*s.r));
  vec3 rf = camBlur(uv - n.xy*.22) ;
  float fr = .3+.7*pow(1.-n.z,2.);
  vec3 film = mix(vec3(1.), oil(n.x*1.2+n.y*.7+h0*1.6+t*.03), irid*.7);
  vec3 L = normalize(vec3(-.5,.6,.65));
  float sp = pow(max(dot(reflect(vec3(0.,0.,-1.),n),L),0.), 36.);
  float sp2 = pow(max(dot(reflect(vec3(0.,0.,-1.),n),normalize(vec3(.6,-.2,.7))),0.), 24.);
  vec3 metal = rf*rf*1.4*film*fr*refl + sp*vec3(1.)*.9 + sp2*uCol*1.2 + .02;
  float m = smoothstep(.05,.7,s.r*1.3 + abs(s.g)*.4)*k;
  vec3 col = mix(base, metal, m);
  col = mix(col, col*mix(vec3(1.),uCol,.25), m*.4);
  o = vec4(col + (h21(gl_FragCoord.xy+t)-.5)*.01, 1.);
}`;

class Ferro {
  constructor(gl) {
    this.gl = gl;
    this.pSim = program(gl, SIM_FS); this.pWorld = program(gl, WORLD_FS); this.pCam = program(gl, CAM_FS);
    this.cols = new ColourTracker(); this.imps = []; this.mx = .5; this.my = .25; this.jump = 0;
  }
  resize(w, h, detail) {
    this.sim?.dispose();
    const s = (150 + 90 * detail) / Math.max(w, h);
    this.sim = pingpong(this.gl, Math.max(8, Math.round(w * s)), Math.max(8, Math.round(h * s)), { float: true });
    this.detail = detail;
  }
  render(R) {
    const gl = this.gl, F = R.F, P = R.P, V = R.V, cam = V.active;
    const cols = this.cols.update(P, F);
    const place = placementIndex(P.placement);
    // where the "magnet" sits
    let tx, ty;
    if (cam) { [tx, ty] = srcToPanel(V, V.stats.hot.x, V.stats.hot.y); }
    else { tx = F.voiced ? .5 + (F.pitchNorm - .5) * .8 : .5 + .3 * Math.sin(R.t * .19); ty = .12 + .25 * (.5 + .5 * Math.sin(R.t * .13)); }
    this.mx += (tx - this.mx) * .05; this.my += (ty - this.my) * .05;
    const sounding = F.presence > .25;
    const strength = sounding ? (.015 + .05 * F.level + .03 * F.sustain) * R.intensity : 0;
    const mag = new Float32Array(12);
    if (!cam || place === 2) {
      const r = (.09 + .14 * F.level) * (1.2 - .4 * F.pitchNorm);
      mag.set([this.mx, this.my, r, strength * 1.4, this.mx + .18 * Math.sin(R.t * .4), this.my + .05, r * .6, strength * F.bass * 1.5, this.mx - .2, this.my + .1 * Math.cos(R.t * .3), r * .5, strength * F.treble * 2]);
    }
    if (F.onset && !R.reduced) {
      let x = this.mx + (Math.random() - .5) * .3, y = this.my + (Math.random() - .3) * .2;
      if (cam && place !== 2) { x = Math.random(); y = Math.random(); }
      this.imps.push({ x, y, r: .02 + .04 * F.onsetStrength, s: (.25 + .6 * F.onsetStrength) * P.ripple * (cam ? .7 : 1) * (F.bass > .4 ? 1.4 : 1) });
    }
    const imp = new Float32Array(16);
    const nimp = Math.min(4, this.imps.length);
    this.imps.slice(0, 4).forEach((m, i) => imp.set([m.x, m.y, m.r, m.s], i * 4)); this.imps.length = 0;
    const S = this.sim; S.write.bind();
    const relax = 1 - (1 - P.viscosity) * .06 - .006;
    setAudio(this.pSim.use(), R, cols).t('prev', S.read.tex);
    setCam(this.pSim, R).f('enc', gl.floatOK ? 0 : 1).f('aspect', S.w / S.h).f('relax', relax).f('place', place).f('inject', strength * 1.5)
      .f('pitchT', .12 + .76 * F.pitchNorm).v4('mag', mag).v4('imp', imp).i('nimp', nimp);
    drawQuad(gl); S.swap();
    R.toScreen();
    const cells = (cam ? 11 : 2.2) * (.6 + P.density * .9) * (.75 + .6 * (F.voiced ? F.pitchNorm : .5));
    this.cellsS = this.cellsS ? this.cellsS + (cells - this.cellsS) * .03 : cells;
    const sharp = Math.min(1, Math.max(0, P.sharpness * .7 + F.bright * .5 - .15 + F.flatness * .2));
    this.sharpS = this.sharpS == null ? sharp : this.sharpS + (sharp - this.sharpS) * .08;
    const pr = cam ? this.pCam : this.pWorld;
    setAudio(pr.use(), R, cols).f('enc', gl.floatOK ? 0 : 1).t('sim', S.read.tex).f('sharp', this.sharpS).f('cells', this.cellsS).f('irid', P.iridescence).f('refl', .5 + P.reflect * .8);
    if (cam) setCam(pr, R).f('relief', P.relief); else pr.f('steps', 50 + 60 * this.detail);
    drawQuad(gl);
  }
  dispose() { this.sim?.dispose(); }
}

export default {
  id: 'ferro',
  title: 'Liquid Metal',
  kind: 'Sound → texture and shape',
  term: 'sound–shape and sound–texture',
  inputs: ['sound'], camera: true,
  blurb: 'A dark, mirror-like liquid that grows spikes when sound reaches it. The sharper the timbre, the sharper the spikes.',
  how: [
    ['Loudness', 'raises the field of spikes; silence lets it settle flat'],
    ['Timbre', 'bright or noisy sounds grow needles, mellow sounds grow rounded domes'],
    ['Pitch', 'high notes pack the spikes closer together and smaller'],
    ['Bass', 'swells the whole surface'],
    ['Sudden sounds', 'drop ripples into the liquid; in the camera they ripple the room'],
    ['Colour', 'the coloured light in the reflections follows the profile’s colours'],
  ],
  research: [
    ['shared', 'Sharp, bright sounds tend to be matched with spiky shapes, mellow sounds with round ones', 'Bragança, Fonseca & Caramelli 2015'],
    ['reported', 'Some synesthetes report shapes and textures for sounds', 'Chiou, Stelter & Rich 2013 — verify'],
    ['imagined', 'The liquid metal material is an artistic choice inspired by ferrofluid', ''],
  ],
  params: [
    ...PARAM_COLOUR.map(p => p.key === 'colourMode' ? { ...p, def: 'timbre' } : p),
    PARAM_PLACEMENT,
    { key: 'sharpness', label: 'Rounded domes ↔ sharp needles', type: 'range', def: 0.7 },
    { key: 'density', label: 'Spike density', type: 'range', def: 0.5 },
    { key: 'viscosity', label: 'How slowly it settles', type: 'range', def: 0.5 },
    { key: 'ripple', label: 'Ripples from sudden sounds', type: 'range', def: 0.6 },
    { key: 'reflect', label: 'Mirror shine', type: 'range', def: 0.7 },
    { key: 'iridescence', label: 'Oil-slick iridescence', type: 'range', def: 0.6 },
    { key: 'relief', label: 'Camera: the room as relief', type: 'range', def: 0.5 },
  ],
  profiles: [
    { id: 'mercury', name: 'Black mercury', kind: 'imagined', note: 'Needles rise along the outlines of things; dark timbres glow violet, bright ones gold.',
      values: { colourMode: 'timbre', lowColour: '#5a2bd8', highColour: '#ffb347', placement: 'edges', sharpness: .85, density: .55, viscosity: .45, ripple: .6, reflect: .85, iridescence: .75, relief: .5 } },
    { id: 'soft', name: 'Soft magnet', kind: 'imagined', note: 'Slow, rounded domes that swell across surfaces and take a long time to settle.',
      values: { colourMode: 'notes', noteColours: PALETTES.ember, placement: 'surfaces', sharpness: .1, density: .3, viscosity: .88, ripple: .35, reflect: .6, iridescence: .35, relief: .75 } },
    { id: 'frost', name: 'Crystal frost', kind: 'shared', note: 'Sharp sounds look spiky and high sounds small and light — a tendency most people share — pushed to an extreme.',
      values: { colourMode: 'pitch', lowColour: '#1b2f7a', highColour: '#d8f4ff', placement: 'floating', sharpness: 1, density: .9, viscosity: .2, ripple: .9, reflect: .95, iridescence: .3, relief: .25 } },
  ],
  create: gl => new Ferro(gl),
};
