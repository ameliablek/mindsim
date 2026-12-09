// GLYPH FIELD — grapheme → colour
// The view is rebuilt from letters and numbers. Light becomes the density of glyphs; each glyph carries its
// own colour, as in grapheme–colour synesthesia. Typing changes the alphabet the world is written in.
// Projector-like profiles colour the glyphs themselves; associator-like profiles keep the glyphs plain and
// let the colour float separately, "in the mind's eye".
import { program, drawQuad, texture, GLSL_COMMON, hex2rgb } from '../core/gl.js';
import { GLSL_AUDIO, GLSL_CAM, setAudio, setCam } from './common.js';

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.:-+*#%&@?!/=<>';
const IDX = c => CHARS.indexOf(c);

const FIELD_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D atlas, mask; uniform float cellN, alen, projector, texMode, contrast, monoBg;
uniform float alpha[40]; uniform vec3 gcol[36]; uniform vec4 rip[8]; uniform float ripG[8]; uniform vec3 assocC;
${GLSL_COMMON}${GLSL_AUDIO}${GLSL_CAM}
void main(){
  vec2 ar = vec2(aspect,1.);
  vec2 g = uv*ar*cellN; g.x *= 1.55; vec2 id = floor(g), f = fract(g);
  vec2 cuv = (id+.5)/vec2(1.55,1.)/cellN/ar;
  float B; vec3 sc = vec3(0.);
  if(hasCam>.5){ sc = cam(cuv); B = clamp((luma(sc)-.5)*contrast+.5, 0., 1.); }
  else {
    float m = texture(mask, cuv).r;
    vec2 p = cuv*ar;
    float flow = fbm3(vec3(p*1.6+vec2(t*.03,0.), t*.05));
    float tide = smoothstep(.0,.35, flow+.08) * .32 * (.6+.4*sin(p.y*7.+flow*9.-t*.6));
    B = clamp(m*1.1 + tide*.7, 0., 1.);
  }
  float rp = 0., rg = -1.;
  for(int i=0;i<8;i++){ float d = length((cuv-rip[i].xy)*ar); float age = rip[i].z;
    float ring = exp(-pow((d-age*.38)*14.,2.))*exp(-age*.9)*rip[i].w;
    float core = smoothstep(.07+age*.05, 0., d)*exp(-age*1.6)*rip[i].w;
    float v = ring + core*.6; if(v>rp){ rp = v; rg = ripG[i]; } }
  float hs = h21(id);
  float k = mod(floor(hs*alen + t*(.15+.25*hs) ), alen);
  float idx = alpha[int(k)];
  if(rp > .35 && rg >= 0.) idx = rg;
  float col_ = mod(idx, 8.), row = floor(idx/8.);
  vec2 auv = (vec2(col_, 7.-row) + vec2(f.x*.8+.1, f.y*.84+.08))/8.;
  float gm = texture(atlas, auv).r;
  vec3 gc = idx < 35.5 ? gcol[int(idx)] : vec3(.82,.84,.9);
  float vis = hasCam>.5 ? .35+.65*smoothstep(.0,.3,B+rp*.6) : smoothstep(.03, .22, B + rp*.6);
  float lum = hasCam>.5 ? .18 + 1.25*B + rp*1.1 : .1 + 1.25*B*B + .25*B + rp*1.1;
  vec3 glyphC = projector > .5 ? gc*lum : vec3(.86,.87,.92)*lum*.9;
  if(texMode > .5 && texMode < 1.5){ float sh = pow(1.-abs(f.y-.55-.25*sin(t*.8+hs*6.)),6.); glyphC *= .55+.7*(1.-f.y)*1.1; glyphC += sh*.5*mix(vec3(1.),gc,.4); }
  if(texMode > 1.5){ glyphC *= .6+.8*h21(floor(gl_FragCoord.xy*.7)+id); }
  vec3 bg = vec3(.008,.009,.014);
  if(hasCam>.5) bg = mix(bg, sc*.5, monoBg);
  vec3 c = bg + glyphC*gm*vis*uIntensity + sc*(1.-uIntensity)*.8*hasCam;
  if(projector < .5){
    vec2 p = uv*ar;
    float cl = smoothstep(.1,.8, fbm3(vec3(p*.9, t*.04))*.5+.5);
    c += assocC*cl*.28*uIntensity;
  }
  c *= 1. - .35*pow(length(uv-.5)*1.3,2.4);
  o = vec4(c, 1.);
}`;

function makeAtlas(gl) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const x = cv.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 512, 512);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '600 52px ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';
  [...CHARS].forEach((c, i) => x.fillText(c, (i % 8) * 64 + 32, Math.floor(i / 8) * 64 + 34));
  const t = texture(gl, 512, 512);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  return t;
}

class Glyphs {
  constructor(gl, stage) {
    this.gl = gl; this.stage = stage; this.text = stage.text;
    this.p = program(gl, FIELD_FS);
    this.atlas = makeAtlas(gl);
    this.mc = document.createElement('canvas'); this.mx = this.mc.getContext('2d');
    this.maskT = texture(gl, 2, 2); this.ver = -1; this.assoc = [.5, .5, .6];
  }
  resize(w, h, detail) { this.mc.width = 320; this.mc.height = Math.max(32, Math.round(320 * h / w)); this.ver = -1; this.detail = detail; }
  drawMask() {
    const x = this.mx, W = this.mc.width, H = this.mc.height, word = this.text.word || this.text.recent.slice(-6);
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    if (!word) return;
    let fs = Math.min(H * .7, W * 1.5 / Math.max(2, word.length));
    x.font = `400 ${fs}px "Instrument Serif", Georgia, serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.shadowColor = '#fff'; x.shadowBlur = fs * .25; x.fillStyle = '#bbb';
    x.fillText(word, W / 2, H / 2); x.shadowBlur = 0; x.fillStyle = '#fff'; x.fillText(word, W / 2, H / 2);
  }
  render(R) {
    const gl = this.gl, P = R.P, T = this.text;
    if (T.version !== this.ver) {
      this.ver = T.version; this.drawMask();
      gl.bindTexture(gl.TEXTURE_2D, this.maskT); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.mc); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    }
    const map = P.graphemeColours || {};
    const gcol = new Float32Array(108);
    for (let i = 0; i < 36; i++) gcol.set(hex2rgb(map[CHARS[i]] || '#cccccc'), i * 3);
    const chars = [...new Set([...T.recent].filter(c => IDX(c) >= 0))].slice(-40);
    const alpha = new Float32Array(40); chars.forEach((c, i) => alpha[i] = IDX(c));
    const rip = new Float32Array(32), ripG = new Float32Array(8).fill(-1);
    const ev = T.events.slice(-8);
    ev.forEach((e, i) => {
      if (e.x == null) { e.x = .15 + Math.random() * .7; e.y = .2 + Math.random() * .6; }
      rip.set([e.x, e.y, R.t - e.t, 1], i * 4); ripG[i] = IDX(e.ch);
    });
    const last = ev[ev.length - 1];
    if (last && IDX(last.ch) < 36) { const c = hex2rgb(map[last.ch] || '#888888'); for (let i = 0; i < 3; i++) this.assoc[i] += (c[i] - this.assoc[i]) * .05; }
    R.toScreen();
    setAudio(this.p.use(), R).t('atlas', this.atlas).t('mask', this.maskT);
    setCam(this.p, R).f('cellN', (24 + 46 * P.density)).f('alen', Math.max(1, chars.length))
      .f('projector', P.localisation === 'associated' ? 0 : 1).f('texMode', { smooth: 0, metallic: 1, grainy: 2 }[P.texture] || 0)
      .f('contrast', 1 + P.contrast * 2).f('monoBg', P.showRoom).v3('assocC', this.assoc);
    gl.uniform1fv(this.p.u('alpha'), alpha); gl.uniform3fv(this.p.u('gcol'), gcol);
    gl.uniform4fv(this.p.u('rip'), rip); gl.uniform1fv(this.p.u('ripG'), ripG);
    drawQuad(gl);
  }
  dispose() { this.gl.deleteTexture(this.atlas); this.gl.deleteTexture(this.maskT); }
}

// Colour sets
const hsl = (h, s, l) => { s /= 100; l /= 100; const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return '#' + [f(0), f(8), f(4)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join(''); };
const rnd = s => () => ((s = Math.imul(s ^ s >>> 15, 1 | s) + 0x6D2B79F5 | 0, ((s ^ s >>> 14) >>> 0) / 4294967296));
function imagined(seed, sat = [35, 80], lit = [38, 68]) { const o = {}; const r = rnd(seed); for (const c of CHARS.slice(0, 36)) o[c] = hsl(r() * 360, sat[0] + r() * (sat[1] - sat[0]), lit[0] + r() * (lit[1] - lit[0])); return o; }
const TENDENCY = { A: hsl(0, 72, 50), B: hsl(220, 65, 48), C: hsl(50, 85, 55), D: hsl(28, 45, 38), G: hsl(130, 50, 42), I: hsl(45, 15, 90), O: hsl(40, 10, 92), R: hsl(355, 70, 48), Y: hsl(54, 90, 55), P: hsl(325, 60, 65), V: hsl(275, 45, 52), X: hsl(260, 8, 40) };
const MAGNET = ['#e8322c', '#f28a1c', '#f5d22b', '#3aa64a', '#2f6fd8', '#8a4fc8'];
const magnets = () => { const o = imagined(77); [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].forEach((c, i) => o[c] = MAGNET[i % 6]); return o; };

export default {
  id: 'glyphs',
  title: 'Glyph Field',
  kind: 'Letters and numbers → colour',
  term: 'grapheme–colour',
  inputs: ['text'], camera: true,
  blurb: 'The view is rebuilt from letters and numbers, each with its own colour. What you type becomes the alphabet the world is written in.',
  how: [
    ['Typing', 'each key sends its colour rippling outwards and adds that letter to the field'],
    ['Light', 'in the camera, brighter parts of the room are written in brighter, denser glyphs'],
    ['Projector / associator', 'colour on the letters themselves, or plain letters with colour felt separately'],
    ['Texture', 'some people describe letters as metallic or grainy as well as coloured'],
    ['No sound needed', 'this one responds to letters and numbers, not to the microphone'],
  ],
  research: [
    ['reported', 'Some letter colours are more common across synesthetes (A often red, B blue, C yellow), though every person differs', 'Simner et al. 2005 — verify'],
    ['reported', 'One documented group learned their colours from a childhood fridge-magnet set', 'Witthoft & Winawer 2013 — verify; Eagleman podcast (Weiler 2024)'],
    ['reported', 'Projector and associator experiences are described differently, but the distinction is debated', 'Mylopoulos & Ro 2013'],
    ['reported', 'Some synesthetes report textures for graphemes', 'Brang & Ramachandran 2011'],
    ['imagined', 'Colours for letters not covered by those studies, and the glyph-field style', ''],
  ],
  params: [
    { key: 'graphemeColours', label: 'Letter and number colours', type: 'graphemes', def: { ...imagined(11), ...TENDENCY } },
    { key: 'localisation', label: 'Where the colour is felt', type: 'select', def: 'projected', options: [['projected', 'On the letters (projector-like)'], ['associated', 'In the mind’s eye (associator-like)']] },
    { key: 'texture', label: 'Letter texture', type: 'select', def: 'smooth', options: [['smooth', 'Smooth'], ['metallic', 'Metallic'], ['grainy', 'Grainy']] },
    { key: 'density', label: 'Glyph density', type: 'range', def: 0.5 },
    { key: 'contrast', label: 'Camera: contrast', type: 'range', def: 0.5 },
    { key: 'showRoom', label: 'Camera: show the room behind', type: 'range', def: 0.4 },
  ],
  profiles: [
    { id: 'tendency', name: 'Common tendencies', kind: 'reported', note: 'A red, B blue, C yellow and a few others follow tendencies found across synesthetes; the rest are imagined.',
      values: { graphemeColours: { ...imagined(11), ...TENDENCY }, localisation: 'projected', texture: 'smooth', density: .5, contrast: .5, showRoom: .4 } },
    { id: 'magnets', name: 'Fridge magnets', kind: 'reported', note: 'Letters cycle red, orange, yellow, green, blue, purple, like a childhood magnet set some synesthetes learned from.',
      values: { graphemeColours: magnets(), localisation: 'projected', texture: 'grainy', density: .6, contrast: .6, showRoom: .25 } },
    { id: 'mind', name: 'Silver, in the mind', kind: 'imagined', note: 'Letters look plain and metallic; their colour is sensed as a separate glow, not on the page.',
      values: { graphemeColours: imagined(303, [40, 70], [45, 65]), localisation: 'associated', texture: 'metallic', density: .45, contrast: .7, showRoom: .55 } },
  ],
  create: (gl, stage) => new Glyphs(gl, stage),
};
export { CHARS };
