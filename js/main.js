// App core: shared engines, routing between rooms, preferences, media permissions and errors.
import { REG, EXPERIENCES } from './registry.js';
import { AudioEngine } from './core/audio.js';
import { Stage } from './core/stage.js';
import { ProfileStore } from './core/profiles.js';
import { Sonifier } from './core/sonify.js';
import { Viewer } from './ui/viewer.js';
import { renderHome, renderExplore, renderResearch, renderBeyond } from './ui/pages.js';

const $ = s => document.querySelector(s);
const PREF_KEY = 'synsim.prefs.v1';

export const app = {
  reg: REG, list: EXPERIENCES, lastPid: {},
  prefs: { quality: 'auto', reduced: null, intensity: 0.85, volume: 0.8, sens: 1 },
};
try { Object.assign(app.prefs, JSON.parse(localStorage.getItem(PREF_KEY)) || {}); } catch (e) { /* private mode */ }
app.savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(app.prefs)); } catch (e) {} };

app.inFrame = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
app.mediaBlocked = (() => {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return true;
  const pp = document.permissionsPolicy || document.featurePolicy;
  try { if (pp && pp.allowsFeature && (!pp.allowsFeature('camera') || !pp.allowsFeature('microphone'))) return true; } catch (e) {}
  return false;
})();
app.mediaMessage = () => app.inFrame
  ? 'This preview frame does not allow the camera or microphone. Open the standalone site (see the README) to use them. Demo sounds, demo scenes and your own image, video and audio files all work here.'
  : 'Camera and microphone need a secure (https) address. Demo sounds, demo scenes and your own files still work.';

let toastT;
app.toast = (html, ms = 4500) => {
  const el = $('#toast'); el.innerHTML = html; el.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, ms);
};
app.mediaError = (e, what) => {
  console.warn(e);
  if (app.mediaBlocked) return app.mediaMessage();
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return `${what} access was declined. You can allow it in your browser’s site settings, or carry on with a demo or your own file.`;
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return `No ${what.toLowerCase()} was found on this device.`;
  if (n === 'NotReadableError' || n === 'AbortError') return `The ${what.toLowerCase()} is busy in another app or tab.`;
  return (e && e.message) || `The ${what.toLowerCase()} could not be opened.`;
};

// ---------- engines ----------
app.audio = new AudioEngine();
app.audio.F.sens = app.prefs.sens;
app.audio.volume = app.prefs.volume;
app.store = new ProfileStore(REG);
app.stage = new Stage($('#stage'), app.audio, REG);
app.son = new Sonifier(app.audio);
if (app.stage.failed) {
  $('#stageWrap').insertAdjacentHTML('beforeend', '<div class="nogl"><p>This artwork needs WebGL 2, which this browser or device does not provide.<br>Try a recent Chrome, Safari, Edge or Firefox. The research pages still work.</p></div>');
} else {
  app.stage.setQuality(app.prefs.quality);
  app.stage.intensity = app.prefs.intensity;
  if (app.prefs.reduced != null) app.stage.reduced = app.prefs.reduced;
  app.stage.on((t, d) => { if (t === 'lost') app.toast('The graphics context was lost. Restoring…'); if (t === 'restored') app.toast('Graphics restored.'); });
}

app.profile = (exp, pid) => app.store.get(exp, pid ?? app.lastPid[exp]);
app.setSinglePanel = (exp, pid) => {
  const p = app.profile(exp, pid); app.lastPid[exp] = p.id;
  app.stage.setPanels([{ exp, pid: p.id, profile: p.values }], 'single');
};
app.anySound = () => app.audio.micOn || app.audio.demoId || app.audio.filePlaying;
app.startDemoSound = async (id = 'voice') => { await app.audio.unlock(); app.audio.startDemo(id); };
app.stopAllMedia = () => {
  app.stage.vision?.clear(); app.audio.stopMic(); app.audio.stopDemo(); app.audio.toggleFile(false); app.son.stop();
};

// Keep the screen awake while a live camera or exhibition is running
let wake = null;
app.keepAwake = async on => {
  try { if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } else if (!on && wake) { await wake.release(); wake = null; } } catch (e) { wake = null; }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  // streams can be interrupted while the page is in the background (phones, calls)
  const V = app.stage.vision;
  if (V && V.source === 'camera' && (!V.stream || V.stream.getVideoTracks().every(t => t.readyState === 'ended'))) V.startCamera(V.facing).catch(() => app.toast('The camera stopped while the page was hidden. Tap the camera button to restart it.'));
  if (app.audio.micStream && app.audio.micStream.getAudioTracks().every(t => t.readyState === 'ended')) app.audio.startMic(app.audio.micEcho).catch(() => {});
  if (wake === null && (location.hash === '#exhibit' || V?.source === 'camera')) app.keepAwake(true);
});

// Always-visible indicator while the camera or microphone is on
function liveInd() {
  const V = app.stage.vision, on = [];
  if (app.audio.micOn) on.push('microphone'); if (V && V.source === 'camera') on.push('camera');
  $('#liveInd').hidden = !on.length; $('#liveTxt').textContent = on.join(' and ') + ' on';
}
app.audio.on(liveInd); app.stage.vision?.on(liveInd);
$('#liveStop').addEventListener('click', () => { app.audio.stopMic(); app.stage.vision?.stopCamera(); app.keepAwake(false); liveInd(); });

// ---------- routing ----------
const viewer = new Viewer(app);
app.viewer = viewer;
const STAGE_VIEWS = new Set(['home', 'explore', 'viewer']);
let current = null;

function mountStage(slotName) {
  const slot = document.querySelector(`[data-slot="${slotName}"]`);
  const w = $('#stageWrap');
  if (slot && w.parentElement !== slot) slot.appendChild(w);
  app.stage.resize?.();
}

function route() {
  const h = (location.hash || '#home').slice(1);
  let view = 'home', mode = null, exp = null;
  if (h === 'explore') view = 'explore';
  else if (h === 'research') view = 'research';
  else if (h === 'beyond') view = 'beyond';
  else if (h === 'live' || h === 'compare' || h === 'create' || h === 'exhibit') { view = 'viewer'; mode = h; }
  else if (h.startsWith('work-') && REG[h.slice(5)]) { view = 'viewer'; mode = 'work'; exp = h.slice(5); }
  else if (h.startsWith('create-') && REG[h.slice(7)]) { view = 'viewer'; mode = 'create'; exp = h.slice(7); }
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + view));
  document.querySelectorAll('.nav nav a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + (mode && mode !== 'work' ? mode : view) ? 'page' : 'false'));
  $('#nav').classList.remove('open');
  if (current === 'viewer' && view !== 'viewer') viewer.close();
  if (!STAGE_VIEWS.has(view)) {
    // leaving the artworks: release camera and microphone, stop sound
    app.stopAllMedia(); app.stage.pause?.(); app.keepAwake(false);
  }
  document.body.classList.toggle('immersive', mode === 'exhibit');
  if (view === 'home') { mountStage('home'); renderHome(app); }
  if (view === 'explore') { mountStage('explore'); renderExplore(app); }
  if (view === 'viewer') { mountStage('viewer'); viewer.open(mode, exp); }
  if (view === 'research') renderResearch(app);
  if (view === 'beyond') renderBeyond(app);
  if (STAGE_VIEWS.has(view) && !app.stage.failed) app.stage.start();
  if (view !== current || !mode) window.scrollTo(0, 0);
  current = view;
  document.title = { home: 'Synesthesia Simulator', explore: 'Explore · Synesthesia Simulator', research: 'Research · Synesthesia Simulator', beyond: 'Beyond synesthesia · Synesthesia Simulator' }[view] || (viewer.title() + ' · Synesthesia Simulator');
}
window.addEventListener('hashchange', route);
$('#menuBtn').addEventListener('click', () => $('#nav').classList.toggle('open'));
route();

// Exposed for debugging and tests
window.__app = app;
