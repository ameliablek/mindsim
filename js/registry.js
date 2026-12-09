// Every experience registers here. New forms of perception plug in with the same interface:
// { id, title, kind, inputs, camera, params, profiles, create(gl, stage) → { resize, render, dispose } }
import veils from './exp/veils.js';
import ferro from './exp/ferro.js';
import stipple from './exp/stipple.js';
import glyphs from './exp/glyphs.js';
import wire from './exp/wire.js';
export const EXPERIENCES = [veils, ferro, stipple, glyphs, wire];
export const REG = Object.fromEntries(EXPERIENCES.map(e => [e.id, e]));
