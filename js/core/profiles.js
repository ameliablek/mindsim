// Perception profiles: built-in ones live with each experience; edits and user-made profiles are kept
// in this browser only (localStorage). Also holds the shared sound→colour mapping used by profiles.
import { hex2rgb, clamp, mixRGB } from './gl.js';

const KEY = 'synsim.profiles.v1';

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || { custom: [], overrides: {} }; } catch (e) { return { custom: [], overrides: {} }; } }
function persist(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch (e) { return false; } }

export class ProfileStore {
  constructor(registry) { this.reg = registry; this.d = load(); }
  defaults(expId) { const e = this.reg[expId]; const o = {}; for (const p of e.params) o[p.key] = structuredClone(p.def); return o; }
  // Every profile is { id, exp, name, kind, note, values }
  list(expId) {
    const e = this.reg[expId]; if (!e) return [];
    const base = e.profiles.map(p => {
      const ov = this.d.overrides[expId + '/' + p.id];
      return { ...p, exp: expId, builtin: true, edited: !!ov, values: { ...this.defaults(expId), ...p.values, ...(ov || {}) } };
    });
    const mine = this.d.custom.filter(c => c.exp === expId).map(c => ({ ...c, builtin: false, values: { ...this.defaults(expId), ...c.values } }));
    return [...base, ...mine];
  }
  get(expId, id) { const l = this.list(expId); return l.find(p => p.id === id) || l[0]; }
  saveValues(profile, values) {
    if (profile.builtin) this.d.overrides[profile.exp + '/' + profile.id] = values;
    else { const c = this.d.custom.find(c => c.id === profile.id); if (c) { c.values = values; c.name = profile.name; c.note = profile.note; } }
    return persist(this.d);
  }
  reset(profile) {
    if (profile.builtin) { delete this.d.overrides[profile.exp + '/' + profile.id]; persist(this.d); }
  }
  create(expId, name, values, note = '') {
    const id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    this.d.custom.push({ id, exp: expId, name, kind: 'yours', note, values });
    persist(this.d); return id;
  }
  rename(profile, name) { const c = this.d.custom.find(c => c.id === profile.id); if (c) { c.name = name; persist(this.d); } }
  remove(profile) { this.d.custom = this.d.custom.filter(c => c.id !== profile.id); persist(this.d); }
  exportJSON(profile) {
    return JSON.stringify({ format: 'synesthesia-simulator-profile', version: 1, experience: profile.exp, name: profile.name, note: profile.note || '', values: profile.values }, null, 2);
  }
  importJSON(text) {
    const o = JSON.parse(text);
    if (o.format !== 'synesthesia-simulator-profile' || !this.reg[o.experience]) throw new Error('This file is not a profile from this site.');
    const allowed = new Set(this.reg[o.experience].params.map(p => p.key));
    const values = {}; for (const k in o.values) if (allowed.has(k)) values[k] = o.values[k];
    const id = this.create(o.experience, String(o.name || 'Imported profile').slice(0, 60), values, String(o.note || '').slice(0, 300));
    return { exp: o.experience, id };
  }
}

// ---------- shared sound → colour mapping ----------
// colourMode: 'notes'   12 colours, one per pitch class (interpolated by cents)
//             'pitch'   a two-colour gradient from low to high pitch (pitch–lightness tendency)
//             'vowel'   colour from the first two formants (vowel–colour, Moos et al. 2014)
//             'timbre'  colour from spectral brightness (dark ↔ bright timbre)
// When pitch is unreliable (noise, chords) the notes mode blends the colours of active pitch classes
// from the chroma vector rather than inventing one precise note.
export function soundColour(P, F) {
  const notes = (P.noteColours || []).map(hex2rgb);
  const lo = hex2rgb(P.lowColour || '#2a1a6a'), hi = hex2rgb(P.highColour || '#f4f0c8');
  switch (P.colourMode) {
    case 'pitch': {
      const t = F.voiced ? F.pitchNorm : clamp(F.bright);
      return mixRGB(lo, hi, t);
    }
    case 'vowel': {
      const n1 = clamp((F.f1 - 250) / 600), n2 = clamp((F.f2 - 700) / 1800);
      // /i/ high F2 → yellow-green, /a/ high F1 → red, /o u/ low F2 → dark blue (reported tendencies)
      const red = [0.86, 0.18, 0.16], yg = [0.78, 0.86, 0.22], blue = [0.12, 0.2, 0.62];
      const base = mixRGB(blue, yg, n2);
      return mixRGB(base, red, clamp(n1 * 1.2 - n2 * 0.4));
    }
    case 'timbre': return mixRGB(lo, hi, clamp(F.bright * 1.2 - 0.1));
    default: {
      if (notes.length < 12) return hi;
      if (F.voiced && F.complexity < 0.6) {
        const m = F.midi, a = Math.floor(m), f = m - a;
        return mixRGB(notes[((a % 12) + 12) % 12], notes[(((a + 1) % 12) + 12) % 12], f);
      }
      let w = 0; const c = [0, 0, 0];
      for (let i = 0; i < 12; i++) { const k = F.chromaS[i] ** 2; w += k; c[0] += notes[i][0] * k; c[1] += notes[i][1] * k; c[2] += notes[i][2] * k; }
      return w > 0.01 ? c.map(v => v / w) : mixRGB(lo, hi, F.bright);
    }
  }
}
// Up to three colours with weights for layered / polyphonic rendering.
export function chromaColours(P, F) {
  if (P.colourMode !== 'notes' || !P.noteColours) { const c = soundColour(P, F); return [[c, 1]]; }
  const notes = P.noteColours.map(hex2rgb);
  const idx = [...F.chromaS.keys()].sort((a, b) => F.chromaS[b] - F.chromaS[a]).slice(0, 3);
  const out = idx.filter(i => F.chromaS[i] > 0.25).map(i => [notes[i], F.chromaS[i]]);
  return out.length ? out : [[soundColour(P, F), 1]];
}

export const PALETTES = {
  // An imagined set loosely after Scriabin's colour organ notes (historical, not evidence of synesthesia)
  scriabin: ['#e0303a', '#9a4fd0', '#f2d22f', '#7a7fb8', '#9ad4f0', '#8a1e30', '#2f6ff0', '#f08a2a', '#b06ad8', '#3fb36a', '#a4a8c8', '#5fa0f0'],
  ember: ['#ff6a3d', '#ff8f3d', '#ffb347', '#ffd166', '#f6e27f', '#ffc2a8', '#f48ca0', '#e86a8c', '#d64b6e', '#ff7b54', '#ff9e6d', '#ffb88c'],
  glacier: ['#5a7bff', '#6a8dff', '#7ab0ff', '#8fd3ff', '#a6f0ff', '#b4b8ff', '#9a8cff', '#7c6cff', '#6d5cf0', '#4f7ff0', '#62a0ff', '#88c0ff'],
  verdant: ['#2fae8a', '#3fbf6a', '#8cd45a', '#c7e35a', '#e8e07a', '#7ad0b0', '#4ab8c8', '#3a9ad8', '#5a8ae0', '#2f9a7a', '#56c090', '#9ae0a0'],
};
