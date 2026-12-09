// Helpers shared by the experiences: uniform plumbing for audio + camera, and GLSL camera access.
import { soundColour, chromaColours } from '../core/profiles.js';
import { clamp } from '../core/gl.js';

export const GLSL_AUDIO = `
uniform float t, aspect, uLevel, uPresence, uPitch, uBright, uFlat, uBass, uMid, uTreble, uSustain, uComplex, uPulse, uTonal, uIntensity;
uniform vec3 uCol, uCol2, uCol3; uniform sampler2D spec;
float specAt(float x){ return texture(spec, vec2(clamp(x,0.,1.), .5)).r; }
`;
export const GLSL_CAM = `
uniform sampler2D scene, feat, lumT; uniform vec4 cov; uniform float hasCam; uniform vec2 featPx;
vec2 S(vec2 q){ return q*cov.xy+cov.zw; }
vec3 cam(vec2 q){ return texture(scene, S(q)).rgb; }
vec4 camFeat(vec2 q){ vec4 f = texture(feat, S(q)); return vec4(f.r, (f.gb-.5)*8.*featPx/cov.xy, f.a); } // edge, flow (panel uv / frame), motion
float camLum(vec2 q){ return texture(lumT, S(q)).a; }
vec3 camBlur(vec2 q){ return texture(lumT, S(q)).rgb; }
`;

export function setAudio(P, R, cols) {
  const F = R.F, k = R.reduced ? 0.6 : 1;
  P.f('t', R.t).f('aspect', R.aspect)
    .f('uLevel', F.level).f('uPresence', F.presence).f('uPitch', F.pitchNorm).f('uBright', F.bright).f('uFlat', F.flatness)
    .f('uBass', F.bass).f('uMid', F.mid).f('uTreble', F.treble).f('uSustain', F.sustain).f('uComplex', F.complexity)
    .f('uPulse', F.pulse * k).f('uTonal', F.tonal).f('uIntensity', R.intensity)
    .t('spec', R.spec);
  if (cols) P.v3('uCol', cols[0]).v3('uCol2', cols[1] || cols[0]).v3('uCol3', cols[2] || cols[0]);
  return P;
}
export function setCam(P, R) {
  const V = R.V;
  const fw = V.feat && V.feat.w ? V.feat.w : 192, fh = V.feat && V.feat.h ? V.feat.h : 144;
  return P.t('scene', V.scene).t('feat', V.feat).t('lumT', V.lum).v4('cov', V.cover).f('hasCam', V.active ? 1 : 0).f('featPx', 1 / fw, 1 / fh);
}

// Smoothly-tracked colours for a profile (avoids flicker as pitch estimates wobble)
export class ColourTracker {
  constructor() { this.c = [[.5, .5, .6], [.5, .5, .6], [.5, .5, .6]]; }
  update(P, F, rate = 0.12) {
    const main = soundColour(P, F), layers = chromaColours(P, F);
    const targets = [main, layers[1]?.[0] || layers[0][0], layers[2]?.[0] || main];
    const r = F.presence > 0.2 ? rate : rate * 0.2;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) this.c[i][j] += (targets[i][j] - this.c[i][j]) * r;
    return this.c;
  }
}

// Convert a source-space point (vision stats) into panel uv using the cover transform.
export function srcToPanel(V, x, y) { const [sx, sy, ox, oy] = V.cover; return [(x - ox) / sx, (y - oy) / sy]; }

export const placementIndex = p => ({ edges: 0, surfaces: 1, floating: 2, diffuse: 3 }[p] ?? 0);
export { clamp };

// Common parameter definitions reused by several experiences
export const PARAM_COLOUR = [
  { key: 'colourMode', label: 'Colour comes from', type: 'select', def: 'notes', options: [['notes', 'Musical note (12 colours)'], ['pitch', 'Pitch height (low → high)'], ['vowel', 'Vowel sound'], ['timbre', 'Timbre brightness']] },
  { key: 'noteColours', label: 'Note colours', type: 'colours12', def: ['#e0303a', '#9a4fd0', '#f2d22f', '#7a7fb8', '#9ad4f0', '#8a1e30', '#2f6ff0', '#f08a2a', '#b06ad8', '#3fb36a', '#a4a8c8', '#5fa0f0'], show: v => v.colourMode === 'notes' },
  { key: 'lowColour', label: 'Low / dark colour', type: 'colour', def: '#20165a', show: v => v.colourMode === 'pitch' || v.colourMode === 'timbre' },
  { key: 'highColour', label: 'High / bright colour', type: 'colour', def: '#fff1c4', show: v => v.colourMode === 'pitch' || v.colourMode === 'timbre' },
];
export const PARAM_PLACEMENT = { key: 'placement', label: 'In the camera, colour appears', type: 'select', def: 'edges', options: [['edges', 'Along edges and outlines'], ['surfaces', 'Across surfaces'], ['floating', 'As forms floating in space'], ['diffuse', 'Diffused through the whole view']] };
