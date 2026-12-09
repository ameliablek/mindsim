// Create Your Own: a live editor for perception profiles. Every change shows immediately on the stage;
// saving keeps profiles in this browser only. Profiles export/import as small JSON files.
import { NOTE_NAMES } from '../core/audio.js';
import { CHARS } from '../exp/glyphs.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KIND = { shared: 'shared tendency', reported: 'reported', imagined: 'imagined', yours: 'yours' };

export class Editor {
  constructor(app, viewer) { this.app = app; this.v = viewer; this.el = null; this.values = null; this.key = null; this.dirty = false; }
  show(on, exp) {
    if (!on) { if (this.el) this.el.hidden = true; return; }
    if (!this.el) {
      this.el = document.createElement('aside'); this.el.className = 'editor'; this.el.setAttribute('aria-label', 'Perception editor');
      document.getElementById('v-viewer').appendChild(this.el);
      this.el.addEventListener('input', e => this.onInput(e));
      this.el.addEventListener('change', e => this.onChange(e));
      this.el.addEventListener('click', e => this.onClick(e));
    }
    this.el.hidden = false; this.key = null; this.sync();
    const origRefresh = this.v.refresh.bind(this.v);
    if (!this.v._wrapped) { this.v._wrapped = true; this.v.refresh = () => { origRefresh(); if (this.v.mode === 'create') this.sync(); }; }
  }
  get panel() { return this.v.panels[0]; }
  get profile() { return this.app.profile(this.panel.exp, this.panel.pid); }
  sync() {
    if (!this.el || this.el.hidden) return;
    const p = this.panel; if (!p || p.exp === 'original') return;
    const key = p.exp + '/' + p.pid;
    if (key !== this.key) { this.key = key; this.values = structuredClone(this.profile.values); this.dirty = false; this.exportText = null; }
    this.render();
  }
  apply() { const i = this.v.S.panels.length > 1 ? this.v.S.panels.length - 1 : 0; this.v.S.setProfile(i, this.values); }
  render() {
    const app = this.app, p = this.panel, meta = app.reg[p.exp], prof = this.profile, V = this.values;
    const ctl = d => {
      if (d.show && !d.show(V)) return '';
      const v = V[d.key];
      if (d.type === 'range') return `<div class="ed-sec"><label for="ed-${d.key}">${esc(d.label)}</label><input id="ed-${d.key}" data-k="${d.key}" type="range" min="0" max="1" step="0.01" value="${v}" style="width:100%"></div>`;
      if (d.type === 'select') return `<div class="ed-sec"><label for="ed-${d.key}">${esc(d.label)}</label><select id="ed-${d.key}" data-k="${d.key}">${d.options.map(([o, n]) => `<option value="${esc(String(o))}"${String(o) === String(v) ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>`;
      if (d.type === 'colour') return `<div class="ed-sec"><div class="sw12" style="grid-template-columns:auto 1fr;align-items:center;gap:12px"><div class="swc" style="width:64px"><input type="color" data-k="${d.key}" value="${v}" aria-label="${esc(d.label)}"></div><span class="ed-lab" style="margin:0">${esc(d.label)}</span></div></div>`;
      if (d.type === 'colours12') return `<div class="ed-sec"><span class="ed-lab">${esc(d.label)}: the colour each of the twelve notes evokes</span><div class="sw12">${v.map((c, i) => `<label class="swc"><input type="color" data-k="${d.key}" data-i="${i}" value="${c}" aria-label="${NOTE_NAMES[i]}">${NOTE_NAMES[i]}</label>`).join('')}</div></div>`;
      if (d.type === 'graphemes') return `<div class="ed-sec"><span class="ed-lab">${esc(d.label)}</span><div class="sw36">${[...CHARS.slice(0, 36)].map(ch => `<label class="swc"><input type="color" data-k="${d.key}" data-ch="${ch}" value="${v[ch] || '#cccccc'}" aria-label="${ch}">${ch}</label>`).join('')}</div></div>`;
      return '';
    };
    const yours = !prof.builtin;
    this.el.innerHTML = `<div class="ed-body">
      <h3>Create your own perception</h3>
      <p class="fine" style="margin:8px 0 16px">Decide how ${meta.inputs.includes('text') ? 'letters and numbers' : meta.inputs.includes('motion') ? 'motion' : 'sound'} becomes image. Every change shows at once. This is artistic experimentation, not a test for synesthesia.</p>
      <div class="ed-sec"><label for="ed-exp">Work</label><select id="ed-exp">${app.list.map(e => `<option value="${e.id}"${e.id === p.exp ? ' selected' : ''}>${esc(e.title)} · ${esc(e.kind)}</option>`).join('')}</select></div>
      <div class="ed-sec"><label for="ed-prof">Profile</label><select id="ed-prof">${app.store.list(p.exp).map(x => `<option value="${esc(x.id)}"${x.id === p.pid ? ' selected' : ''}>${esc(x.name)} (${KIND[x.kind] || x.kind}${x.edited ? ', edited' : ''})</option>`).join('')}</select>
        ${yours ? `<input type="text" id="ed-name" value="${esc(prof.name)}" maxlength="60" aria-label="Profile name" style="margin-top:8px">` : `<p class="fine">${esc(prof.note || '')}</p>`}</div>
      ${meta.params.map(ctl).join('')}
      <div class="ed-sec"><div class="ed-acts">
        <button class="btn sm primary" data-ed="save">${yours ? 'Save' : 'Save my edits'}${this.dirty ? ' •' : ''}</button>
        <button class="btn sm" data-ed="saveas">Save as a new profile</button>
        ${!yours && prof.edited ? '<button class="btn sm" data-ed="reset">Reset to original</button>' : ''}
        ${!yours && this.dirty ? '<button class="btn sm" data-ed="revert">Undo changes</button>' : ''}
        ${yours ? '<button class="btn sm" data-ed="delete">Delete</button>' : ''}
      </div><p class="fine">Saved in this browser only. Your profiles appear in Compare and in every work’s profile list.</p></div>
      <div class="ed-sec"><span class="ed-lab">Share a profile as a file</span><div class="ed-acts">
        <button class="btn sm" data-ed="export">Export</button><button class="btn sm" data-ed="import">Import a file</button><button class="btn sm" data-ed="paste">Paste text</button></div>
        ${this.exportText != null ? `<textarea id="ed-json" aria-label="Profile file contents" style="margin-top:10px">${esc(this.exportText)}</textarea><div class="ed-acts" style="margin-top:8px">${this.exportMode === 'paste' ? '<button class="btn sm primary" data-ed="doimport">Import this text</button>' : `<button class="btn sm" data-ed="copy">Copy</button><a class="btn sm" download="${esc(prof.name.replace(/[^\w\- ]+/g, '') || 'profile')}.json" href="data:application/json;charset=utf-8,${encodeURIComponent(this.exportText)}">Download</a>`}</div>` : ''}
      </div>
      <div class="ed-sec"><a class="btn sm" href="#compare">Compare it with others</a></div>
    </div>`;
  }
  onInput(e) {
    const t = e.target, k = t.dataset.k; if (!k) return;
    if (t.dataset.i != null) { this.values[k] = [...this.values[k]]; this.values[k][+t.dataset.i] = t.value; }
    else if (t.dataset.ch) { this.values[k] = { ...this.values[k], [t.dataset.ch]: t.value }; }
    else if (t.type === 'range') this.values[k] = +t.value;
    else return;
    this.dirty = true; this.apply();
    const sb = this.el.querySelector('[data-ed=save]'); if (sb && !sb.textContent.endsWith('•')) sb.textContent += ' •';
  }
  onChange(e) {
    const t = e.target, app = this.app;
    if (t.id === 'ed-exp') { this.v.setExp(0, t.value); location.replace('#create-' + t.value); return; }
    if (t.id === 'ed-prof') { this.v.setProfile(0, t.value); return; }
    if (t.id === 'ed-name') { app.store.rename(this.profile, t.value.trim() || 'Untitled'); this.v.refresh(); return; }
    if (t.tagName === 'SELECT' && t.dataset.k) {
      const d = app.reg[this.panel.exp].params.find(p => p.key === t.dataset.k);
      const o = d.options.find(([v]) => String(v) === t.value); this.values[t.dataset.k] = o ? o[0] : t.value;
      this.dirty = true; this.apply(); this.render();
    }
  }
  async onClick(e) {
    const b = e.target.closest('[data-ed]'); if (!b) return;
    const app = this.app, store = app.store, prof = this.profile, a = b.dataset.ed;
    if (a === 'save') { store.saveValues(prof, this.values); this.dirty = false; app.toast('Saved in this browser.'); this.key = null; this.v.refresh(); }
    if (a === 'saveas') {
      const name = (prof.builtin ? 'My ' + prof.name : prof.name + ' (copy)').slice(0, 60);
      const id = store.create(this.panel.exp, name, this.values, 'Made with Create your own.');
      this.v.setProfile(0, id); app.toast('Saved as a new profile. You can rename it above.');
    }
    if (a === 'reset') { store.reset(prof); this.key = null; this.v.setProfile(0, prof.id); this.v.push(); app.toast('Restored to the original settings.'); }
    if (a === 'revert') { this.key = null; this.v.push(); this.sync(); }
    if (a === 'delete') { store.remove(prof); this.v.setProfile(0, app.reg[this.panel.exp].profiles[0].id); app.toast('Profile deleted.'); }
    if (a === 'export') { this.exportMode = 'export'; this.exportText = store.exportJSON({ ...prof, values: this.values }); this.render(); }
    if (a === 'paste') { this.exportMode = 'paste'; this.exportText = ''; this.render(); this.el.querySelector('#ed-json')?.focus(); }
    if (a === 'copy') { try { await navigator.clipboard.writeText(this.exportText); app.toast('Copied.'); } catch (er) { this.el.querySelector('#ed-json')?.select(); app.toast('Select the text and copy it.'); } }
    if (a === 'doimport') this.importText(this.el.querySelector('#ed-json').value);
    if (a === 'import') {
      const inp = document.getElementById('fileProfile');
      inp.onchange = async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) this.importText(await f.text()); };
      inp.click();
    }
  }
  importText(txt) {
    try {
      const { exp, id } = this.app.store.importJSON(txt);
      this.exportText = null;
      if (exp !== this.panel.exp) location.replace('#create-' + exp);
      setTimeout(() => this.v.setProfile(0, id), exp !== this.panel.exp ? 60 : 0);
      this.app.toast('Imported.');
    } catch (er) { this.app.toast(esc(er.message || 'That file could not be read.')); }
  }
}
