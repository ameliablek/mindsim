// The immersive viewer: one stage with floating controls. Modes:
//   work     a single work, abstract by default
//   live     camera-first lens (phones)
//   compare  2–3 synchronised panels fed by the same stimulus
//   create   the perception editor beside a live preview
//   exhibit  installation mode: no chrome, keyboard shortcuts, optional profile cycling
import { DEMOS, NOTE_NAMES, TIMBRES } from '../core/audio.js';
import { rgb2hex } from '../core/gl.js';
import { soundColour } from '../core/profiles.js';
import { Editor } from './editor.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KIND = { shared: 'Shared tendency', reported: 'Reported by synesthetes', imagined: 'Imagined', yours: 'Yours' };

const PRESETS = [
  { id: 'listeners', name: 'Three listeners', panels: [['veils', 'ribbons'], ['veils', 'lightness'], ['veils', 'vowel']] },
  { id: 'materials', name: 'Three materials', panels: [['veils', 'ribbons'], ['ferro', 'mercury'], ['stipple', 'bone']] },
  { id: 'origalt', name: 'Original and altered', layout: 'split', panels: [['original'], ['veils', 'ribbons']] },
  { id: 'shapes', name: 'Three sculptors', panels: [['stipple', 'bone'], ['stipple', 'chorus'], ['stipple', 'crystal']] },
  { id: 'letters', name: 'Three alphabets', panels: [['glyphs', 'tendency'], ['glyphs', 'magnets'], ['glyphs', 'mind']] },
  { id: 'motion', name: 'Three ways to hear motion', panels: [['wire', 'graphite'], ['wire', 'orb'], ['wire', 'loom']] },
];

export class Viewer {
  constructor(app) {
    this.app = app; this.A = app.audio; this.S = app.stage;
    this.el = $('#v-viewer'); this.mode = null; this.panels = []; this.layout = 'single'; this.view = 'altered';
    this.keyInst = 'piano'; this.sheetName = null; this.compareN = matchMedia('(max-width: 700px)').matches ? 2 : 3;
    this.preset = 'listeners'; this.cycle = false;
    this.editor = new Editor(app, this);
    this.bind();
    if (!this.S.failed) {
      this.S.on((t, d) => { if (t === 'layout') this.placeLabels(d); if (t === 'frame') this.tick(d); });
      this.S.vision.on(() => this.refreshControls());
    }
    this.A.on(() => this.refreshControls());
    addEventListener('resize', () => this.layoutOverlays());
  }
  title() { return this.mode === 'compare' ? 'Compare' : this.mode === 'live' ? 'Live perception' : this.mode === 'create' ? 'Create your own' : this.mode === 'exhibit' ? 'Exhibition' : (this.app.reg[this.panels[0]?.exp]?.title || ''); }

  // ---------- open / close ----------
  open(mode, exp) {
    const app = this.app, reg = app.reg;
    this.mode = mode; this.el.dataset.mode = mode;
    this.closeSheet(); this.el.classList.toggle('hideui', mode === 'exhibit');
    $('#showUi').hidden = mode !== 'exhibit';
    if (mode === 'compare') this.applyPreset(this.preset, true);
    else {
      const e = exp || (this.panels[0] && this.panels[0].exp !== 'original' ? this.panels[0].exp : 'veils');
      this.panels = [{ exp: e, pid: app.lastPid[e] || reg[e].profiles[0].id }];
      this.layout = 'single'; this.view = 'altered';
    }
    this.push();
    $('#backBtn').href = mode === 'work' ? '#explore' : '#home';
    $('#backBtn').setAttribute('aria-label', mode === 'work' ? 'Back to Explore' : 'Back to start');
    this.editor.show(mode === 'create', exp);
    // live lens: offer the camera straight away
    const sc = $('#startCard');
    sc.hidden = !(mode === 'live' && this.S.vision.source !== 'camera');
    $('#scWarn').hidden = !app.mediaBlocked; $('#scWarn').textContent = app.mediaMessage();
    if (mode === 'exhibit') { app.keepAwake(true); if (!app.anySound()) app.toast('Exhibition mode · tap or press any key to start sound · H shows controls · Esc leaves', 6000); }
    this.refresh();
  }
  close() { this.closeSheet(); this.editor.show(false); this.setKeys(false); clearInterval(this.cycleT); this.cycle = false; document.body.classList.remove('immersive'); }

  // ---------- panels ----------
  push() {
    const app = this.app, S = this.S;
    if (S.failed) return;
    const list = this.panels.map(p => {
      if (p.exp === 'original') return { exp: 'original' };
      const prof = app.profile(p.exp, p.pid); p.pid = prof.id; app.lastPid[p.exp] = prof.id;
      return { exp: p.exp, pid: prof.id, profile: prof.values };
    });
    // view modes for single works: altered / before–after / side by side
    if (this.panels.length === 1 && this.view !== 'altered') {
      list.unshift({ exp: 'original' });
      S.divider = S.divider || .5;
      S.setPanels(list, this.view === 'split' ? 'split' : 'row');
    } else S.setPanels(list, this.layout);
    S.panels.forEach(p => { p.showOriginal = this.holdOrig && p.exp !== 'original'; });
    $('#divider').hidden = S.layout !== 'split';
    this.placeDivider();
  }
  setProfile(i, pid) {
    const p = this.panels[i]; if (!p) return;
    p.pid = pid; const prof = this.app.profile(p.exp, pid); this.app.lastPid[p.exp] = prof.id;
    const si = this.S.panels.length > this.panels.length ? i + 1 : i;
    this.S.setProfile(si, prof.values);
    this.refresh();
  }
  setExp(i, exp) {
    const p = this.panels[i]; if (!p) return;
    p.exp = exp; p.pid = exp === 'original' ? null : this.app.lastPid[exp] || this.app.reg[exp].profiles[0].id;
    this.push(); this.refresh();
  }
  applyPreset(id, keep) {
    const pr = PRESETS.find(p => p.id === id) || PRESETS[0];
    this.preset = pr.id;
    let panels = pr.panels.map(([exp, pid]) => ({ exp, pid }));
    if (!pr.layout && panels.length > this.compareN) panels = panels.slice(0, this.compareN);
    this.panels = panels; this.layout = pr.layout || 'row'; this.view = 'altered';
    if (pr.layout === 'split' && !this.S.vision.active) this.app.toast('“Original and altered” compares camera views. Choose <b>See</b> to turn on the camera, a demo scene or an image.');
    if (!keep) { this.push(); this.refresh(); }
  }

  // ---------- UI refresh ----------
  refresh() {
    const app = this.app, mode = this.mode, p0 = this.panels.find(p => p.exp !== 'original') || this.panels[0];
    const meta = app.reg[p0.exp];
    $('#vTitle').textContent = mode === 'compare' ? 'Compare' : mode === 'live' ? (meta ? meta.title : 'Live') : mode === 'create' ? 'Create your own' : (meta ? meta.title : '');
    $('#vKind').textContent = mode === 'compare' ? 'One stimulus, several perceptions' : meta ? `${meta.kind}${mode === 'live' ? ' · live lens' : ''}` : '';
    // works row: experiences in live/exhibit, presets in compare
    const ec = $('#expChips');
    if (mode === 'compare') ec.innerHTML = PRESETS.map(p => `<button class="chip${p.id === this.preset ? ' on' : ''}" data-preset="${p.id}">${esc(p.name)}</button>`).join('');
    else if (mode === 'live' || mode === 'exhibit') ec.innerHTML = app.list.map(e => `<button class="chip${e.id === p0.exp ? ' on' : ''}" data-exp="${e.id}">${esc(e.title)}</button>`).join('');
    else ec.innerHTML = '';
    // profile chips (single-panel modes)
    const pc = $('#profChips');
    if (mode !== 'compare' && meta) {
      pc.innerHTML = app.store.list(p0.exp).map(p => `<button class="chip${p.id === p0.pid ? ' on' : ''}" data-pid="${esc(p.id)}" title="${esc(KIND[p.kind] || '')}"><span class="k ${p.kind}"></span>${esc(p.name)}${p.edited ? ' *' : ''}</button>`).join('') +
        (mode !== 'create' ? `<a class="chip" href="#create-${p0.exp}">+ Make your own</a>` : '');
    } else pc.innerHTML = '';
    this.refreshControls();
    this.placeLabels(this.S.rects?.() || []);
    this.updateTextUI();
    if (this.sheetName) this.openSheet(this.sheetName, true);
    this.layoutOverlays();
  }
  layoutOverlays() {
    requestAnimationFrame(() => {
      const d = $('#dock'); if (!d) return;
      const h = this.mode === 'create' && matchMedia('(max-width: 760px)').matches ? $('.editor')?.offsetHeight || 0 : d.offsetHeight;
      const hud = $('#hud'); hud.style.bottom = (h + 6) + 'px';
      const hh = hud.offsetHeight || 30;
      $('#typebar').style.bottom = (h + hh + 16) + 'px';
      $('#keys').style.bottom = (h + hh + 16) + 'px';
      $('#startCard').style.bottom = (h + 10) + 'px';
      $('#sheet').style.bottom = matchMedia('(max-width: 700px)').matches ? '' : (this.mode === 'create' ? 16 : h + 8) + 'px';
    });
  }
  refreshControls() {
    const V = this.S.vision, A = this.A;
    if (!V) return;
    $('#micBtn').classList.toggle('live', A.micOn); $('#micBtn').classList.toggle('on', A.micOn);
    $('#seeBtn').classList.toggle('live', V.source === 'camera'); $('#seeBtn').classList.toggle('on', V.active);
    $('#soundBtn').classList.toggle('on', !!(A.demoId || A.filePlaying || this.keysOn || this.app.son.on));
    $('#flipBtn').hidden = V.source !== 'camera';
    $('#origBtn').classList.toggle('on', this.view !== 'altered' || !!this.holdOrig);
    if (V.source === 'camera') $('#startCard').hidden = true;
    if (this.sheetName === 'hear' || this.sheetName === 'see') this.openSheet(this.sheetName, true);
  }
  updateTextUI() {
    const usesText = this.panels.some(p => p.exp === 'glyphs');
    $('#typebar').hidden = !usesText || this.mode === 'exhibit' || this.mode === 'create';
    if (usesText) this.setKeys(false);
  }

  // Panel labels (compare: chooser per panel; split: original/altered tags)
  placeLabels(rects) {
    const box = $('#plabels'); if (!box) return;
    const S = this.S;
    if (this.mode !== 'compare' || S.layout === 'split') {
      box.innerHTML = this.panels.length === 1 && this.view === 'row' ? rects.map((r, i) => `<div class="plabel" style="left:${r.x}px;top:${r.y + (r.y < 10 ? 120 : 6)}px"><span class="pname">${i === 0 ? 'Original' : 'Altered'}</span></div>`).join('') : '';
      if (this.mode === 'compare' && S.layout === 'split') box.innerHTML = this.compareLabel(1, rects[1], true);
      return;
    }
    box.innerHTML = rects.map((r, i) => this.compareLabel(i, r)).join('') +
      rects.slice(1).map(r => r.w < (S.cssW || 1) - 1 ? `<div class="pborder" style="left:${r.x - 1}px;top:${r.y}px;height:${r.h}px;border-left-width:2px"></div>` : `<div class="pborder" style="left:0;right:0;top:${r.y - 1}px;border-top-width:2px"></div>`).join('');
  }
  compareLabel(i, r, splitRight) {
    const p = this.panels[i]; if (!p || !r) return '';
    const app = this.app;
    const top = r.y + (r.y < 10 ? (document.body.classList.contains('immersive') ? 66 : 126) : 8);
    const expOpts = [['original', 'Original view'], ...app.list.map(e => [e.id, e.title])].map(([v, n]) => `<option value="${v}"${v === p.exp ? ' selected' : ''}>${esc(n)}</option>`).join('');
    const profOpts = p.exp === 'original' ? '' : app.store.list(p.exp).map(pr => `<option value="${esc(pr.id)}"${pr.id === p.pid ? ' selected' : ''}>${esc(pr.name)} (${(KIND[pr.kind] || '').toLowerCase()})</option>`).join('');
    const left = splitRight ? `right:8px` : `left:${r.x}px`;
    return `<div class="plabel ui" style="${left};top:${top}px;max-width:${r.w}px">
      <select aria-label="Work in panel ${i + 1}" data-pexp="${i}">${expOpts}</select>
      ${profOpts ? `<select aria-label="Profile in panel ${i + 1}" data-pprof="${i}">${profOpts}</select>` : ''}
      ${p.exp !== 'original' ? `<a class="icon expand" href="#work-${p.exp}" data-expand="${i}" aria-label="Open this one full screen"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></a>` : ''}
    </div>`;
  }
  placeDivider() {
    const d = $('#divider'); if (d.hidden) return;
    d.style.left = (this.S.divider * 100) + '%';
  }

  // ---------- per-frame HUD + sonification ----------
  tick(F) {
    const now = performance.now();
    const app = this.app, S = this.S;
    if (app.son.on) {
      const usesWire = this.panels.some(p => p.exp === 'wire');
      let m = usesWire && S.motionOut;
      if (!m) {
        const st = S.vision.stats, e = st.motion * 3;
        this.mOn = e - (this.mPrev || 0) > .25 && e > .35; this.mPrev = (this.mPrev || 0) * .8 + e * .2;
        m = { energy: e, x: st.mx, y: st.my, dx: st.fx, dy: st.fy, onset: this.mOn };
      }
      app.son.update(S.t, m, S.vision.stats);
    }
    if (now - (this.hudT || 0) < 120 || this.mode === null) return;
    this.hudT = now;
    const A = this.A, V = S.vision, p0 = this.panels.find(p => p.exp !== 'original');
    const bits = [];
    const src = [];
    if (A.micOn) src.push('<b class="rec">●</b> mic');
    if (V.source === 'camera') src.push('<b class="rec">●</b> camera');
    if (A.demoId) src.push(esc(DEMOS.find(d => d.id === A.demoId)?.name || 'demo'));
    if (A.filePlaying) src.push(esc(A.fileName || 'your audio'));
    if (V.source === 'demo') src.push(V.demoScene ? 'night street scene' : 'still-life scene');
    if (V.source === 'image') src.push('your image'); if (V.source === 'video') src.push('your video');
    if (app.son.on) src.push('generating sound');
    if (src.length) bits.push(`<span>${src.join(' · ')}</span>`);
    const exp = p0 && p0.exp;
    if (exp === 'glyphs') {
      const T = S.text, last = T.events[T.events.length - 1];
      bits.push(`<span>${T.autoTyping ? 'sample phrase' : 'typing'}${last ? ' · ' + esc(last.ch) : ''}</span>`);
    } else if (exp === 'wire') {
      const m = S.motionOut;
      bits.push(`<span>motion <i class="meter"><i style="width:${Math.min(100, (m?.energy || 0) * 70)}%"></i></i>${app.son.on ? '' : ' · sound off'}</span>`);
    } else if (exp) {
      if (!app.anySound() && !A.running) bits.push('<span>silent · choose <b>Hear</b> for a sound source</span>');
      else if (F.presence < .25) bits.push('<span>listening… silence</span>');
      else {
        const prof = app.profile(exp, p0.pid).values;
        const c = rgb2hex(soundColour(prof, F));
        const note = F.voiced && F.complexity < .6 ? `${NOTE_NAMES[F.note]}${F.octave} · ${Math.round(F.pitch)} Hz` : (F.complexity > .45 ? 'several pitches' : 'no clear pitch');
        bits.push(`<span><i class="dot" style="background:${c}"></i>${note}</span><span>${esc(F.label)}</span><span>loud <i class="meter"><i style="width:${Math.round(F.level * 100)}%"></i></i></span>`);
      }
    }
    if (this.showFps) bits.push(`<span>${S.fps.toFixed(0)} fps · ${Math.round(S.canvas.width)}×${Math.round(S.canvas.height)}</span>`);
    $('#hud').innerHTML = bits.join('');
    if (this.mode === 'glyphs' || exp === 'glyphs') $('#typeState').textContent = S.text.autoTyping ? 'Showing a sample phrase. Type to take over.' : '';
  }

  // ---------- sheets ----------
  openSheet(name, rerender) {
    if (!rerender && this.sheetName === name) return this.closeSheet();
    this.sheetName = name;
    const body = $('#sheetBody'), app = this.app, A = this.A, V = this.S.vision, S = this.S;
    const p0 = this.panels.find(p => p.exp !== 'original') || this.panels[0];
    const meta = app.reg[p0.exp];
    const opt = (id, on, title, sub, st) => `<button class="opt${on ? ' on' : ''}" data-act="${id}"><span class="grow">${title}${sub ? `<small>${sub}</small>` : ''}</span>${st ? `<span class="st">${st}</span>` : ''}</button>`;
    let h = '';
    if (name === 'hear') {
      const sonMode = this.panels.some(p => p.exp === 'wire') ? 'motion' : 'colour';
      h = `<h3>What it hears</h3><p>Sources can run together: the analysis hears all of them at once.</p>
      <h4>Live</h4><div class="opts">${opt('mic', A.micOn, 'Microphone', 'Your voice, an instrument, the room. Only analysed, never played back.', A.micOn ? 'on' : 'off')}</div>
      <h4>Demonstration sounds</h4><div class="opts">${DEMOS.map(d => opt('demo:' + d.id, A.demoId === d.id, esc(d.name), esc(d.hint), A.demoId === d.id ? 'playing' : '')).join('')}</div>
      <h4>Your sound</h4><div class="opts">${opt('file', A.filePlaying, A.fileName ? esc(A.fileName) : 'Upload an audio file', A.fileName ? 'Tap to play or pause' : 'Music, field recordings, speech', A.filePlaying ? 'playing' : '')}
        ${opt('newfile', false, 'Choose another file', '')}
        ${opt('keys', this.keysOn, 'Play notes', 'An on-screen keyboard; your computer keys A–K also play', this.keysOn ? 'shown' : '')}</div>
      ${this.keysOn ? `<div class="seg" style="margin-top:8px">${TIMBRES.map(t => `<button data-timbre="${t}" class="${t === this.keyInst ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
      <div class="opts" style="margin-top:6px">${opt('silence', false, 'Stop all sound', 'Microphone, demos and files')}</div>
      <h4>Sound from what it sees</h4>
      <div class="opts">${opt('son', app.son.on, sonMode === 'motion' ? 'Hear the motion' : 'Colour harmony (speculative)', sonMode === 'motion' ? 'Movement becomes sound, as in hearing-motion synesthesia. The kind of sound comes from the profile.' : 'An artistic experiment, not a documented synesthesia: dominant colour picks the harmony, brightness the loudness, detail the number of voices, motion plays notes.', app.son.on ? 'on' : 'off')}</div>
      ${A.micOn && app.son.on ? '<p class="note" style="margin-top:10px">Headphones recommended: the microphone can hear the generated sound. Echo cancellation has been switched on to reduce feedback.</p>' : ''}
      <h4>Output</h4>
      <div class="row"><label for="vol">Volume</label><input id="vol" type="range" min="0" max="1" step=".01" value="${A.volume}"><button class="btn sm" data-act="mute">${A.muted ? 'Unmute' : 'Mute'}</button></div>
      <div class="row"><label for="sens">Input sensitivity</label><input id="sens" type="range" min=".5" max="2" step=".01" value="${A.F.sens}"></div>`;
    } else if (name === 'see') {
      h = `<h3>What it sees</h3><p>The picture decides <i>where</i> things happen; sound decides <i>what</i> happens.</p>
      <div class="opts">
      ${opt('vis:none', !V.active, 'Nothing: an abstract artwork', 'The work fills the whole space')}
      ${opt('vis:cam', V.source === 'camera', 'Camera', app.mediaBlocked ? 'Not available in this frame' : 'Your surroundings, live', V.source === 'camera' ? (V.facing === 'user' ? 'front' : 'rear') : '')}
      ${V.source === 'camera' ? opt('flip', false, 'Switch to the ' + (V.facing === 'user' ? 'rear' : 'front') + ' camera', '') : ''}
      ${opt('vis:demo0', V.source === 'demo' && V.demoScene === 0, 'Demo scene: still life', 'A lit table with objects and a swinging pendulum')}
      ${opt('vis:demo1', V.source === 'demo' && V.demoScene === 1, 'Demo scene: night street', 'Moving lights, walkers and rain')}
      ${opt('vis:image', V.source === 'image', 'Your image', 'A still photo')}
      ${opt('vis:video', V.source === 'video', 'Your video', 'Its picture and its sound')}
      </div>
      ${meta && !meta.camera ? '' : ''}
      <h4>View</h4><div class="seg">${[['altered', 'Altered'], ['split', 'Before / after'], ['row', 'Side by side']].map(([v, n]) => `<button data-view="${v}" class="${this.view === v ? 'on' : ''}"${this.panels.length > 1 ? ' disabled' : ''}>${n}</button>`).join('')}</div>
      <p class="note" style="margin-top:10px">The original view is not the “true” one. It is what a camera records, which is also an interpretation.</p>`;
    } else if (name === 'tune') {
      h = `<h3>Tune</h3>
      <h4>Intensity</h4><div class="row"><label for="int2">How strongly the work alters the view</label><input id="int2" type="range" min="0" max="1" step=".01" value="${S.intensity}"></div>
      <h4>Quality</h4><div class="seg">${[['auto', 'Automatic'], ['performance', 'Performance'], ['balanced', 'Balanced'], ['high', 'High']].map(([v, n]) => `<button data-q="${v}" class="${S.quality === v ? 'on' : ''}">${n}</button>`).join('')}</div>
      <p class="fine">Automatic lowers the resolution when the device struggles and raises it again when it can. Now ${S.fps.toFixed(0)} fps.</p>
      ${this.mode === 'compare' ? `<h4>Panels</h4><div class="seg">${[2, 3].map(n => `<button data-pn="${n}" class="${this.compareN === n ? 'on' : ''}">${n} panels</button>`).join('')}</div>` : ''}
      <h4>Comfort</h4><div class="opts">${opt('reduced', S.reduced, 'Reduce motion', 'Slower drift, no shockwaves, gentler trails', S.reduced ? 'on' : 'off')}
      ${opt('fps', this.showFps, 'Show frame rate', '', this.showFps ? 'on' : 'off')}</div>
      <p class="note" style="margin-top:10px">The works avoid flashing and strobing. Sudden sounds make ripples, never full-screen flashes.</p>
      <h4>Exhibition</h4><div class="opts">${this.mode === 'exhibit' ? opt('cycle', this.cycle, 'Cycle profiles every minute', 'For unattended installations', this.cycle ? 'on' : 'off') + opt('ex-compare', this.panels.length > 1, 'Show a comparison', 'Three profiles side by side', this.panels.length > 1 ? 'on' : 'off') : '<a class="opt" href="#exhibit"><span class="grow">Open exhibition mode<small>Full-bleed, no interface, keyboard shortcuts</small></span></a>'}
      ${opt('fs', !!document.fullscreenElement, 'Full screen', '', document.fullscreenElement ? 'on' : '')}</div>`;
    } else if (name === 'info') {
      const prof = app.profile(p0.exp, p0.pid);
      h = meta ? `<h3>${esc(meta.title)}</h3><p class="cite">${esc(meta.kind)} · ${esc(meta.term)}</p><p>${esc(meta.blurb)}</p>
      <h4>How it listens and looks</h4><ul class="maps">${meta.how.map(([a, b]) => `<li><b>${esc(a)}</b> ${esc(b)}</li>`).join('')}</ul>
      <h4>This profile: ${esc(prof.name)}</h4><p><span class="lab ${prof.kind}">${(KIND[prof.kind] || '').toLowerCase()}</span> ${esc(prof.note || '')}</p>
      <h4>Where the ideas come from</h4><ul class="maps">${meta.research.map(([k, t, c]) => `<li><span class="lab ${k}">${k}</span> ${esc(t)}${c ? `<br><span class="cite">${esc(c)}</span>` : ''}</li>`).join('')}</ul>
      <p class="note" style="margin-top:14px">An artistic interpretation informed by research. It cannot recreate anyone’s inner experience, and it is not a test for synesthesia. <a href="#research">More on the research</a></p>` : '';
    } else if (name === 'capture') {
      h = `<h3>Capture</h3>${this.capURL ? `<img class="capimg" src="${this.capURL}" alt="Captured still of the artwork">
      <div class="ed-acts" style="margin-top:10px"><a class="btn sm" href="${this.capURL}" download="synesthesia-${Date.now()}.png">Download image</a>${navigator.canShare ? '<button class="btn sm" data-act="share">Share</button>' : ''}</div>
      <p class="fine">Only the artwork is captured, never the controls. If downloading is blocked here, press and hold (or right-click) the image to save it.</p>` : '<p>Capturing…</p>'}
      <h4>Record video</h4><p>Up to 30 seconds of the composited artwork.</p>
      <div class="opts">${opt('rec-a', this.recAudio !== false, 'Include the sound you hear', 'Demos, files and generated sound', this.recAudio !== false ? 'on' : 'off')}
      ${opt('rec-m', !!this.recMic, 'Include the microphone', 'Off by default for privacy', this.recMic ? 'on' : 'off')}</div>
      <div class="ed-acts" style="margin-top:10px"><button class="btn sm primary" data-act="rec">Start recording</button></div>
      ${this.vidURL ? `<h4>Last recording</h4><video class="capimg" src="${this.vidURL}" controls playsinline></video><div class="ed-acts" style="margin-top:8px"><a class="btn sm" href="${this.vidURL}" download="synesthesia-${Date.now()}.${this.vidExt}">Download video</a></div>` : ''}`;
    }
    body.innerHTML = h;
    $('#sheet').hidden = false;
    if (!rerender) $('#sheetX').focus({ preventScroll: true });
  }
  closeSheet() { $('#sheet').hidden = true; this.sheetName = null; }

  // ---------- actions ----------
  async act(a) {
    const app = this.app, A = this.A, V = this.S.vision;
    try {
      if (a === 'mic') { if (A.micOn) A.stopMic(); else await A.startMic(app.son.on); }
      else if (a.startsWith('demo:')) { const id = a.slice(5); await A.unlock(); if (A.demoId === id) A.stopDemo(); else A.startDemo(id); }
      else if (a === 'file') { if (A.fileName) A.toggleFile(!A.filePlaying); else $('#fileAudio').click(); }
      else if (a === 'newfile') $('#fileAudio').click();
      else if (a === 'keys') { await A.unlock(); this.setKeys(!this.keysOn); }
      else if (a === 'silence') { A.stopMic(); A.stopDemo(); A.toggleFile(false); this.setKeys(false); }
      else if (a === 'son') {
        if (app.son.on) app.son.stop();
        else {
          const w = this.panels.find(p => p.exp === 'wire');
          await app.son.start(w ? app.profile('wire', w.pid).values.soundMode : 'colour');
          if (A.micOn && !A.micEcho) { await A.startMic(true); app.toast('Headphones recommended: the microphone can hear the generated sound. Echo cancellation is now on.'); }
          if (!V.active && !w) app.toast('Colour harmony listens to the picture. Choose <b>See</b> for a camera, scene or image.');
        }
      }
      else if (a === 'mute') { A.setMuted(!A.muted); }
      else if (a === 'vis:none') V.clear();
      else if (a === 'vis:cam') { await this.startCamera(); }
      else if (a === 'flip') await V.flip();
      else if (a === 'vis:demo0') V.useDemo(0);
      else if (a === 'vis:demo1') V.useDemo(1);
      else if (a === 'vis:image') $('#fileImage').click();
      else if (a === 'vis:video') $('#fileVideo').click();
      else if (a === 'reduced') { this.S.reduced = !this.S.reduced; app.prefs.reduced = this.S.reduced; app.savePrefs(); }
      else if (a === 'fps') this.showFps = !this.showFps;
      else if (a === 'fs') await this.fullscreen();
      else if (a === 'cycle') { this.cycle = !this.cycle; clearInterval(this.cycleT); if (this.cycle) this.cycleT = setInterval(() => this.nextProfile(), 60000); }
      else if (a === 'ex-compare') { if (this.panels.length > 1) { this.panels = [this.panels[0]]; this.layout = 'single'; } else { const e = this.panels[0].exp; this.panels = this.app.reg[e].profiles.map(p => ({ exp: e, pid: p.id })); this.layout = 'row'; } this.push(); this.refresh(); }
      else if (a === 'share') { const b = await (await fetch(this.capURL)).blob(); await navigator.share({ files: [new File([b], 'synesthesia.png', { type: 'image/png' })], title: 'Synesthesia Simulator' }); }
      else if (a === 'rec-a') this.recAudio = this.recAudio === false;
      else if (a === 'rec-m') this.recMic = !this.recMic;
      else if (a === 'rec') this.record();
    } catch (e) {
      const what = a === 'mic' ? 'Microphone' : a.startsWith('vis:cam') || a === 'flip' ? 'Camera' : '';
      app.toast(what ? app.mediaError(e, what) : esc(e.message || String(e)), 7000);
    }
    this.refreshControls();
    if (this.sheetName) this.openSheet(this.sheetName, true);
  }
  async startCamera() {
    const app = this.app;
    if (app.mediaBlocked) { app.toast(app.mediaMessage(), 8000); return false; }
    await this.S.vision.startCamera('environment');
    app.keepAwake(true);
    return true;
  }
  async startLive(useCam) {
    const app = this.app, A = this.A;
    $('#startCard').hidden = true;
    await A.unlock();
    if (useCam) {
      let camOK = false, micOK = false;
      try { camOK = await this.startCamera(); } catch (e) { app.toast(app.mediaError(e, 'Camera'), 8000); }
      if (!app.mediaBlocked) { try { await A.startMic(app.son.on); micOK = true; } catch (e) { app.toast(app.mediaError(e, 'Microphone'), 8000); } }
      if (!camOK) this.S.vision.useDemo(0);
      if (!micOK && !A.demoId) A.startDemo('voice');
    } else { this.S.vision.useDemo(0); A.startDemo('ensemble'); }
    this.refreshControls();
  }
  nextProfile(dir = 1) {
    const p = this.panels.find(q => q.exp !== 'original'); if (!p) return;
    const l = this.app.store.list(p.exp), i = l.findIndex(x => x.id === p.pid);
    this.setProfile(this.panels.indexOf(p), l[(i + dir + l.length) % l.length].id);
  }
  async fullscreen() {
    const d = document.documentElement;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (d.requestFullscreen) await d.requestFullscreen({ navigationUI: 'hide' });
      else if (d.webkitRequestFullscreen) d.webkitRequestFullscreen();
      else throw new Error('no fullscreen');
    } catch (e) { this.hideUI(true); this.app.toast('Full screen isn’t available in this browser, so the controls are hidden instead. Tap the eye to bring them back.'); }
  }
  hideUI(on) { this.el.classList.toggle('hideui', on); $('#showUi').hidden = !on; document.body.classList.toggle('immersive', on || this.mode === 'exhibit'); if (on) this.closeSheet(); setTimeout(() => this.placeLabels(this.S.rects()), 50); }
  async capture() {
    this.capURL && URL.revokeObjectURL(this.capURL); this.capURL = null;
    this.openSheet('capture', true);
    const b = await this.S.capture();
    this.capURL = URL.createObjectURL(b);
    this.openSheet('capture', true);
  }
  async record() {
    const app = this.app;
    let p;
    try { p = this.S.startRecording({ audio: this.recAudio !== false, mic: !!this.recMic }); }
    catch (e) { app.toast(esc(e.message), 6000); return; }
    this.closeSheet();
    $('#recBadge').hidden = false; const t0 = performance.now();
    this.recT = setInterval(() => { const s = Math.floor((performance.now() - t0) / 1000); $('#recT').textContent = `0:${String(s).padStart(2, '0')}`; if (s >= 30) this.S.stopRecording(); }, 250);
    const blob = await p;
    clearInterval(this.recT); $('#recBadge').hidden = true;
    this.vidURL && URL.revokeObjectURL(this.vidURL);
    this.vidURL = URL.createObjectURL(blob); this.vidExt = blob.type.includes('mp4') ? 'mp4' : 'webm';
    this.openSheet('capture', true);
  }

  // ---------- on-screen keyboard ----------
  setKeys(on) {
    this.keysOn = on; const k = $('#keys'); k.hidden = !on; this.layoutOverlays();
    if (on && !k.firstChild) {
      const whites = [], blacks = [];
      const W = [0, 2, 4, 5, 7, 9, 11];
      for (let o = 0; o < 2; o++) W.forEach((s, i) => whites.push(60 + o * 12 + s));
      whites.push(84);
      whites.forEach((m, i) => { const b = m + 1; if ([1, 3, 6, 8, 10].includes(b % 12) && b < 84) blacks.push([b, i]); });
      k.innerHTML = `<div class="kb" role="group" aria-label="Keyboard">${whites.map(m => `<div class="w" data-m="${m}">${m % 12 === 0 ? `<span>C${m / 12 - 1}</span>` : ''}</div>`).join('')}${blacks.map(([m, i]) => `<div class="b" data-m="${m}" style="left:calc(${(i + 1) / 15 * 100}% - ${100 / 15 * .31}%)"></div>`).join('')}</div>`;
      const held = new Map();
      const kb = k.querySelector('.kb');
      const press = (id, el) => {
        const prev = held.get(id); if (prev && prev.el === el) return;
        if (prev) { prev.rel(); prev.el.classList.remove('down'); }
        if (!el || !el.dataset.m) { held.delete(id); return; }
        el.classList.add('down');
        held.set(id, { el, rel: this.A.keyDown(+el.dataset.m, this.keyInst, 'aeiou'[+el.dataset.m % 5]) });
      };
      kb.addEventListener('pointerdown', e => { kb.setPointerCapture?.(e.pointerId); press(e.pointerId, e.target.closest('[data-m]')); });
      kb.addEventListener('pointermove', e => { if (held.has(e.pointerId)) press(e.pointerId, document.elementFromPoint(e.clientX, e.clientY)?.closest('.kb [data-m]')); });
      const up = e => press(e.pointerId, null);
      kb.addEventListener('pointerup', up); kb.addEventListener('pointercancel', up);
    }
    this.refreshControls();
  }

  // ---------- events ----------
  bind() {
    const app = this.app, A = this.A;
    document.addEventListener('click', e => {
      if (!this.el.classList.contains('on')) return;
      const t = e.target.closest('[data-act],[data-pid],[data-exp],[data-preset],[data-view],[data-q],[data-pn],[data-timbre]');
      if (!t || !this.el.contains(t)) return;
      if (t.dataset.act) this.act(t.dataset.act);
      else if (t.dataset.pid) this.setProfile(this.panels.findIndex(p => p.exp !== 'original'), t.dataset.pid);
      else if (t.dataset.exp) { this.setExp(this.panels.findIndex(p => p.exp !== 'original'), t.dataset.exp); }
      else if (t.dataset.preset) this.applyPreset(t.dataset.preset);
      else if (t.dataset.view) { this.view = t.dataset.view; this.push(); this.refresh(); }
      else if (t.dataset.q) { this.S.setQuality(t.dataset.q); app.prefs.quality = t.dataset.q; app.savePrefs(); this.openSheet('tune', true); }
      else if (t.dataset.pn) { this.compareN = +t.dataset.pn; this.applyPreset(this.preset); this.openSheet('tune', true); }
      else if (t.dataset.timbre) { this.keyInst = t.dataset.timbre; this.openSheet('hear', true); }
    });
    document.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.pexp != null) this.setExp(+t.dataset.pexp, t.value);
      if (t.dataset.pprof != null) { this.setProfile(+t.dataset.pprof, t.value); }
    });
    document.addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'vol') { A.setVolume(+t.value); app.prefs.volume = +t.value; app.savePrefs(); }
      if (t.id === 'sens') { A.F.sens = +t.value; app.prefs.sens = +t.value; app.savePrefs(); }
      if (t.id === 'intensity' || t.id === 'int2') { this.S.intensity = +t.value; $('#intensity').value = t.value; app.prefs.intensity = +t.value; app.savePrefs(); }
    });
    $('#intensity').value = app.prefs.intensity;
    $('#soundBtn').onclick = () => this.openSheet('hear');
    $('#seeBtn').onclick = () => this.openSheet('see');
    $('#moreBtn').onclick = () => this.openSheet('tune');
    $('#infoBtn').onclick = () => this.openSheet('info');
    $('#sheetX').onclick = () => this.closeSheet();
    $('#micBtn').onclick = () => this.act('mic');
    $('#flipBtn').onclick = () => this.act('flip');
    $('#capBtn').onclick = () => this.capture();
    $('#hideBtn').onclick = () => this.hideUI(true);
    $('#showUi').onclick = () => this.hideUI(false);
    $('#fsBtn').onclick = () => this.fullscreen();
    $('#recStop').onclick = () => this.S.stopRecording();
    $('#scBoth').onclick = () => this.startLive(true);
    $('#scDemo').onclick = () => this.startLive(false);
    // Original: tap toggles the before/after divider; press and hold peeks at the original
    const ob = $('#origBtn'); let holdT = null, held = false;
    ob.addEventListener('pointerdown', () => { held = false; holdT = setTimeout(() => { held = true; this.holdOrig = true; this.push(); this.refreshControls(); }, 260); });
    const rel = () => { clearTimeout(holdT); if (held) { this.holdOrig = false; this.push(); this.refreshControls(); } };
    ob.addEventListener('pointerup', rel); ob.addEventListener('pointerleave', rel); ob.addEventListener('pointercancel', rel);
    ob.addEventListener('click', () => {
      if (held) return;
      if (this.panels.length > 1) { this.app.toast('In Compare, choose “Original view” as one of the panels.'); return; }
      if (!this.S.vision.active) this.app.toast('The original view needs a picture. Choose <b>See</b> for the camera, a demo scene or an image.');
      this.view = this.view === 'altered' ? 'split' : 'altered'; this.push(); this.refresh();
    });
    // files
    $('#fileAudio').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { await A.playFile(f); } catch (er) { app.toast('That audio file could not be played: ' + esc(er.message)); } this.refreshControls(); if (this.sheetName) this.openSheet(this.sheetName, true); };
    $('#fileImage').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { await this.S.vision.useImage(f); } catch (er) { app.toast('That image could not be opened.'); } };
    $('#fileVideo').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { await A.unlock(); await this.S.vision.useVideo(f, A); } catch (er) { app.toast('That video could not be played in this browser.'); } };
    // divider drag
    const dv = $('#divider');
    dv.addEventListener('pointerdown', e => { dv.setPointerCapture(e.pointerId); this.dragDiv = true; });
    dv.addEventListener('pointermove', e => { if (!this.dragDiv) return; const r = this.el.querySelector('.vstage').getBoundingClientRect(); this.S.divider = Math.min(.98, Math.max(.02, (e.clientX - r.left) / r.width)); this.placeDivider(); });
    dv.addEventListener('pointerup', () => { this.dragDiv = false; });
    dv.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { this.S.divider = Math.min(.98, Math.max(.02, this.S.divider + (e.key === 'ArrowLeft' ? -.04 : .04))); this.placeDivider(); } });
    dv.tabIndex = 0; dv.setAttribute('role', 'slider'); dv.setAttribute('aria-label', 'Before and after divider');
    // touch / pointer on the artwork (used by Wire Fabric; tapping Glyph Field types a letter)
    const vs = this.el.querySelector('.vstage');
    const ptr = (e, down) => {
      const r = vs.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
      const rects = this.S.rects(); let pi = rects.findIndex(q => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h); if (pi < 0) pi = 0;
      const q = rects[pi] || { x: 0, y: 0, w: r.width, h: r.height };
      const u = (x - q.x) / q.w, v = 1 - (y - q.y) / q.h;
      const P = this.S.pointer || {};
      this.S.pointer = { x: u, y: v, dx: P.down ? u - P.x : 0, dy: P.down ? v - P.y : 0, down, panel: pi };
    };
    vs.addEventListener('pointerdown', e => { if (e.target.closest('.plabel,.divider')) return; ptr(e, true); if (this.panels.some(p => p.exp === 'glyphs') && e.pointerType !== 'mouse') this.S.text.type('ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 26)]); });
    vs.addEventListener('pointermove', e => { if (this.S.pointer?.down) ptr(e, true); });
    addEventListener('pointerup', () => { if (this.S.pointer) this.S.pointer.down = false; });
    // typing (Glyph Field) and keyboard shortcuts
    $('#typeIn').addEventListener('input', e => { const v = e.target.value; for (const ch of v) this.S.text.type(ch); e.target.value = ''; });
    $('#typeIn').addEventListener('keydown', e => { if (e.key === 'Backspace' || e.key === 'Enter') this.S.text.type(e.key.toUpperCase()); });
    const KEYMAP = 'awsedftgyhujkolp;';
    const downKeys = new Map();
    addEventListener('keydown', e => {
      if (!this.el.classList.contains('on') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target.matches('input,select,textarea')) return;
      const usesText = this.panels.some(p => p.exp === 'glyphs');
      if (this.mode === 'exhibit' && !this.A.running) { this.A.unlock().then(() => { if (!app.anySound()) this.A.startDemo('ensemble'); }); }
      if (e.key === 'Escape') { if (this.sheetName) this.closeSheet(); else if (this.el.classList.contains('hideui') && this.mode !== 'exhibit') this.hideUI(false); else if (this.mode === 'exhibit') location.hash = '#home'; return; }
      if (usesText && e.key.length === 1 && /[a-z0-9.:\-+*#%&@?!/=<>]/i.test(e.key)) { this.S.text.type(e.key); return; }
      if (this.keysOn && KEYMAP.includes(e.key.toLowerCase()) && !e.repeat) { const m = 60 + KEYMAP.indexOf(e.key.toLowerCase()); downKeys.set(e.key.toLowerCase(), this.A.keyDown(m, this.keyInst, 'aeiou'[m % 5])); return; }
      if (this.mode === 'exhibit' || this.el.classList.contains('hideui')) {
        const k = e.key.toLowerCase();
        if (k >= '1' && k <= '5') { const ex = app.list[+k - 1]; if (ex) { if (this.panels.length > 1) { this.panels = ex.profiles.map(p => ({ exp: ex.id, pid: p.id })); this.push(); } else this.setExp(0, ex.id); this.refresh(); } }
        else if (k === 'p' || k === 'arrowright') this.nextProfile(1);
        else if (k === 'arrowleft') this.nextProfile(-1);
        else if (k === 'h') this.hideUI(!this.el.classList.contains('hideui'));
        else if (k === 'f') this.fullscreen();
        else if (k === 'm') this.act('mic');
        else if (k === 'v') this.act(this.S.vision.source === 'camera' ? 'vis:none' : 'vis:cam');
        else if (k === 'o') document.getElementById('origBtn').click();
        else if (k === 'c') this.act('ex-compare');
      }
    });
    addEventListener('keyup', e => { const r = downKeys.get(e.key.toLowerCase()); if (r) { r(); downKeys.delete(e.key.toLowerCase()); } });
    // exhibition: first tap starts sound
    this.el.addEventListener('pointerdown', () => { if (this.mode === 'exhibit' && !this.A.running) this.A.unlock().then(() => { if (!app.anySound()) this.A.startDemo('ensemble'); }); });
  }
}
