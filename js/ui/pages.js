// Landing, Explore, Research and Beyond Synesthesia.
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const INPUT = { sound: 'responds to sound', text: 'responds to letters and numbers', motion: 'responds to motion, makes sound' };

function swatches(e) {
  const v = e.profiles[0].values;
  const cols = v.noteColours ? v.noteColours.slice(0, 8) : v.graphemeColours ? Object.values(v.graphemeColours).slice(0, 8) : [v.lowColour, v.highColour, v.dotColour, v.inkColour].filter(Boolean);
  return `<span class="sw">${cols.map(c => `<i style="background:${c}"></i>`).join('')}</span>`;
}
function workItems(app, big) {
  return app.list.map(e => `<li><a href="#work-${e.id}" data-prev="${e.id}">
    <div><p class="k">${esc(e.kind)}</p><h3>${esc(e.title)}</h3>${swatches(e)}</div>
    <p>${esc(e.blurb)}</p>
    <span class="ins">${INPUT[e.inputs[0]]}${e.camera ? ' · camera ready' : ''}${big ? '' : ''}</span>
    ${big ? '<span class="go">Enter →</span>' : ''}</a></li>`).join('');
}

// ---------- landing ----------
let homeBound = false;
export function renderHome(app) {
  $('#homeWorks').innerHTML = workItems(app, false);
  if (!app.stage.failed) app.setSinglePanel('veils', 'ribbons');
  app.stage.vision?.source !== 'none' && app.stage.vision.clear();
  const st = () => {
    const A = app.audio;
    $('#heroState').innerHTML = A.demoId ? `Listening to a demonstration. <a href="#explore">Enter the works</a> or <button class="linkbtn" id="heroStop">stop the sound</button>.` : 'No permissions needed for the demonstration. It plays sound.';
    $('#beginDemo').textContent = A.demoId ? 'Change the sound' : 'Begin with a demonstration';
  };
  if (!homeBound) {
    homeBound = true;
    const order = ['voice', 'violin', 'piano', 'ensemble', 'drums', 'sweep', 'street'];
    $('#beginDemo').addEventListener('click', async () => {
      const A = app.audio; await A.unlock();
      const i = A.demoId ? (order.indexOf(A.demoId) + 1) % order.length : 0;
      A.startDemo(order[i]); st();
    });
    $('#heroState').addEventListener('click', e => { if (e.target.id === 'heroStop') { app.audio.stopDemo(); st(); } });
  }
  st();
}

// ---------- explore ----------
let exBound = false;
export function renderExplore(app) {
  $('#exWorks').innerHTML = workItems(app, true);
  let sel = app.viewer?.panels?.[0]?.exp;
  if (!app.reg[sel]) sel = 'veils';
  const preview = id => {
    if (app.stage.failed) return;
    app.setSinglePanel(id);
    document.querySelectorAll('#exWorks a').forEach(a => a.classList.toggle('sel', a.dataset.prev === id));
    hint();
  };
  const hint = () => {
    const h = $('#exHint');
    h.innerHTML = app.anySound() ? 'Preview with sound · choose a work to step inside' : '<button class="linkbtn" id="exSound">Play a demonstration sound</button>';
  };
  preview(sel);
  if (!exBound) {
    exBound = true;
    const list = $('#exWorks');
    list.addEventListener('pointerenter', e => { const a = e.target.closest?.('[data-prev]'); if (a) preview(a.dataset.prev); }, true);
    list.addEventListener('focusin', e => { const a = e.target.closest('[data-prev]'); if (a) preview(a.dataset.prev); });
    $('#exHint').addEventListener('click', async e => { if (e.target.id === 'exSound') { await app.startDemoSound('ensemble'); hint(); } });
  }
}

// ---------- research ----------
const REFS = [
  ['checked', 'Bragança, Fonseca & Caramelli (2015)', 'shared cross-modal correspondences (pitch–lightness, pitch–size, loudness–size, sharp sounds–spiky shapes); prevalence estimate citing Simner et al. 2006.'],
  ['checked', 'Brang & Ramachandran (2011)', 'one-way mappings; textures reported for graphemes.'],
  ['checked', 'Mylopoulos & Ro (2013)', 'the projector / associator distinction and the debate around it.'],
  ['checked', 'Eagleman podcast (Weiler, 2024)', 'the imagery spectrum from aphantasia to hyperphantasia; letter colours learned from childhood magnets.'],
  ['memory', 'Simner et al. (2006)', 'prevalence of synesthesia, cited here through Bragança et al. 2015.'],
  ['memory', 'Simner et al. (2005)', 'common letter–colour tendencies across synesthetes.'],
  ['memory', 'Witthoft & Winawer (2013)', 'letter colours matching a childhood magnet set.'],
  ['memory', 'Ward et al. (2006)', 'sound–colour synesthesia and shared tendencies.'],
  ['memory', 'Marks (1974)', 'cross-modal matching of pitch and brightness.'],
  ['memory', 'Moos et al. (2014)', 'vowel–colour associations.'],
  ['memory', 'Chiou, Stelter & Rich (2013)', 'shapes and locations seen for sounds.'],
  ['memory', 'Saenz & Koch (2008)', 'hearing-motion synesthesia.'],
  ['memory', 'Zeman et al. (2015)', 'the term aphantasia.'],
];
let researchDone = false;
export function renderResearch(app) {
  if (researchDone) return; researchDone = true;
  const rows = app.list.map(e => `<tr><td><a href="#work-${e.id}">${esc(e.title)}</a></td><td>${esc(e.kind)}</td><td>${e.research.map(([k, t, c]) => `<div style="margin-bottom:6px"><span class="lab ${k}">${k}</span> ${esc(t)}${c ? ` <span class="cite">(${esc(c)})</span>` : ''}</div>`).join('')}</td></tr>`).join('');
  $('#v-research').innerHTML = `
  <h1>Research</h1>
  <p class="lede">What the works draw on, where the evidence stops, and where art takes over.</p>
  <nav class="toc" aria-label="On this page"><a href="#research" data-to="r-what">What synesthesia is</a><a href="#research" data-to="r-works">The works and their sources</a><a href="#research" data-to="r-var">Individual differences</a><a href="#research" data-to="r-cross">Synesthesia or shared tendency?</a><a href="#research" data-to="r-limits">What this can’t show</a><a href="#research" data-to="r-tech">How it works</a><a href="#research" data-to="r-refs">References</a></nav>

  <h2 id="r-what">What synesthesia is</h2>
  <p>In synesthesia, one kind of experience reliably brings along another: a sound arrives with a colour, a letter has a hue, a moving dot makes a sound. The extra experience happens without effort, and for each person the pairings stay remarkably stable over years. They are also personal: two synesthetes rarely agree on what colour “A” is.</p>
  <p>Estimates suggest about 1 in 23 people have some form of it, with no large difference between men and women (Simner et al. 2006, cited in Bragança, Fonseca &amp; Caramelli 2015). The pairings usually run one way: a sound may trigger a colour without the colour triggering the sound (Brang &amp; Ramachandran 2011). The works here only ever map in one direction.</p>
  <div class="callout"><p><span class="lab shared">shared</span> a tendency most people have, synesthetes or not &nbsp; <span class="lab reported">reported</span> described by synesthetes in studies &nbsp; <span class="lab imagined">imagined</span> an artistic choice &nbsp; <span class="lab yours">yours</span> a profile made by a visitor</p></div>

  <h2 id="r-works">The works and their sources</h2>
  <p>This site works with sound and sight only, because a screen can’t create touch, taste, smell or pain. Each work keeps a few research-informed rules and labels everything else as imagined.</p>
  <table class="tbl stack"><thead><tr><th>Work</th><th>Translation</th><th>Where each idea comes from</th></tr></thead><tbody>${rows}</tbody></table>
  <p class="fine">Earlier prototypes also explored number forms, calendar shapes, ticker-tape and emotion colours. They are not rebuilt yet; see <a href="#beyond">Beyond</a>.</p>

  <h2 id="r-var">Individual differences</h2>
  <p>Synesthetes differ in what they experience, not only in which colours. Some describe colours as if out in the world, on the letter or around the sound (often called <i>projectors</i>); others describe them as vivid, certain associations in the mind’s eye (<i>associators</i>). The distinction is useful but debated (Mylopoulos &amp; Ro 2013). Some people report textures, such as metallic or grainy letters (Brang &amp; Ramachandran 2011). Some learned colours from their surroundings: one documented group’s letter colours match a fridge-magnet set from childhood (Witthoft &amp; Winawer 2013).</p>
  <p>That is why every work offers several profiles that stay consistent within themselves but disagree with each other, and why <a href="#compare">Compare</a> plays them side by side from exactly the same input.</p>

  <h2 id="r-cross">Synesthesia or shared tendency?</h2>
  <p>Most people, synesthetes or not, link higher pitch with lighter, smaller and higher things, louder sounds with bigger things, and sharp sounds with spiky shapes (Bragança, Fonseca &amp; Caramelli 2015). These shared cross-modal correspondences are not synesthesia: they are mild, general and agreed on by most people. Synesthesia is automatic, specific and personal. Profiles built on shared tendencies are labelled <span class="lab shared">shared</span>, and they are never presented as what synesthetes see.</p>

  <h2 id="r-limits">What this can’t show</h2>
  <ul>
    <li><b>Automaticity and conviction.</b> For a synesthete, Monday may simply <i>be</i> blue. A screen can show blue; it can’t make you feel that it has to be.</li>
    <li><b>Inner versus outer.</b> Pixels are always outside you. Many synesthetic experiences are internal. The live camera lens is an artistic translation, not a claim that synesthetes see effects laid over the world.</li>
    <li><b>The original view isn’t neutral.</b> A camera image is also an interpretation of the world, not the complete or “correct” one.</li>
    <li><b>Listening is approximate.</b> Pitch detection is reliable for a single voice or instrument. For chords, speech and noisy rooms the works fall back on the spread of energy across pitch classes and frequencies instead of inventing exact notes.</li>
    <li><b>Not a diagnosis.</b> Nothing here can tell you whether you have synesthesia.</li>
  </ul>

  <h2 id="r-tech">How it works</h2>
  <p>Everything runs in your browser. Sound is analysed with the Web Audio API: loudness with an adaptive noise gate, pitch with the YIN method, spectral centroid for timbral brightness, spectral flatness for noisiness, band energies, a 12-tone chroma for chords, and spectral flux for onsets. The picture is analysed on the graphics chip at low resolution: edges with a Sobel filter, motion and its direction with Lucas–Kanade optical flow, plus colour and brightness statistics. Every comparison panel reads the same analysis, computed once per frame.</p>
  <p>Camera, microphone and files are processed on your device. Nothing is uploaded, recorded or stored unless you press capture, and saved profiles stay in this browser. No speech recognition is used, so no audio is sent to any service.</p>

  <h2 id="r-refs">References</h2>
  <p class="fine">Sources marked “checked” were read against the artist’s own research materials. Sources marked “verify” were cited from memory during development and should be checked before exhibition or publication.</p>
  <ul class="refs">${REFS.map(([s, r, n]) => `<li><b>${esc(r)}</b> — ${esc(n)} <span class="lab ${s === 'checked' ? 'shared' : 'imagined'}">${s === 'checked' ? 'checked' : 'verify'}</span></li>`).join('')}</ul>`;
  $('#v-research').addEventListener('click', e => { const a = e.target.closest('[data-to]'); if (a) { e.preventDefault(); document.getElementById(a.dataset.to)?.scrollIntoView({ behavior: 'smooth' }); } });
}

// ---------- beyond: mental imagery reflection ----------
const PROMPTS = [
  ['see', 'Picture the front door of a home you know well. Its colour, its handle, the light on it.'],
  ['see', 'Picture a friend’s face, smiling, turning towards you.'],
  ['see', 'Picture a sunrise over water: the colour of the sky changing.'],
  ['hear', 'Hear a song you love, playing in your head. The voice, the instruments.'],
  ['hear', 'Hear someone you know saying your name.'],
  ['move', 'Feel yourself walking up a flight of stairs, step by step.'],
  ['other', 'Imagine the smell of fresh bread, or rain on warm pavement.'],
  ['other', 'Imagine biting into a lemon.'],
];
const SCALE = ['Nothing at all', 'Faint and vague', 'Moderately clear', 'Clear and vivid', 'As vivid as the real thing'];
const IKEY = 'synsim.imagery.v1';
let beyondBound = false;
export function renderBeyond(app) {
  let st; try { st = JSON.parse(localStorage.getItem(IKEY)) || null; } catch (e) { st = null; }
  if (!st) st = { r: Array(8).fill(null), i: 0, other: null };
  const save = () => { try { localStorage.setItem(IKEY, JSON.stringify(st)); } catch (e) {} };
  const code = r => r.map(v => v == null ? 'x' : v).join('');
  const parse = s => { s = String(s).trim().toLowerCase(); if (!/^[0-4x]{8}$/.test(s)) return null; return [...s].map(c => c === 'x' ? null : +c); };
  const host = $('#v-beyond');
  const draw = () => {
    const i = st.i, done = st.r.every(v => v != null);
    const pts = (r, R) => r.map((v, k) => { const a = -Math.PI / 2 + k / 8 * Math.PI * 2, d = v == null ? 0 : (v + .5) / 5 * R; return [50 + Math.cos(a) * d, 50 + Math.sin(a) * d, v]; });
    const shape = (r, col, dash) => { const p = pts(r, 40); return `<polygon points="${p.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')}" fill="${col}" fill-opacity=".12" stroke="${col}" stroke-width=".5" ${dash ? 'stroke-dasharray="1.5 1"' : ''}/>` + p.map(q => q[2] == null ? '' : `<circle cx="${q[0]}" cy="${q[1]}" r="${1 + q[2] * .5}" fill="${col}"/>`).join(''); };
    const axes = PROMPTS.map(([k], j) => { const a = -Math.PI / 2 + j / 8 * Math.PI * 2; return `<line x1="50" y1="50" x2="${50 + Math.cos(a) * 42}" y2="${50 + Math.sin(a) * 42}" stroke="rgba(255,255,255,.1)" stroke-width=".3"/><text x="${50 + Math.cos(a) * 46.5}" y="${50 + Math.sin(a) * 46.5 + 1}" font-size="2.6" fill="#8c8696" text-anchor="middle">${j + 1}</text>`; }).join('');
    const rings = [1, 2, 3, 4, 5].map(k => `<circle cx="50" cy="50" r="${k / 5 * 40}" fill="none" stroke="rgba(255,255,255,.06)" stroke-width=".3"/>`).join('');
    host.querySelector('#imgx').innerHTML = `
      <div class="prompt">
        <span class="step">${done && i >= 8 ? 'All eight answered' : `Prompt ${Math.min(i, 7) + 1} of 8 · ${{ see: 'seeing', hear: 'hearing', move: 'moving', other: 'smell and taste' }[PROMPTS[Math.min(i, 7)][0]]}`}</span>
        <p class="q">${i >= 8 ? 'Your constellation is drawn from your own answers. Someone else’s will look different, and neither is the right one.' : esc(PROMPTS[i][1])}</p>
        ${i < 8 ? `<p class="fine" style="margin:0 0 10px">Close your eyes if it helps. How vivid was it?</p><div class="scale">${SCALE.map((s, k) => `<button data-v="${k}" class="${st.r[i] === k ? 'on' : ''}">${s}</button>`).join('')}</div>` : ''}
        <div class="ed-acts" style="margin-top:14px">${i > 0 ? '<button class="btn sm" data-nav="-1">Back</button>' : ''}${i < 8 && st.r[i] != null ? '<button class="btn sm" data-nav="1">Next</button>' : ''}<button class="btn sm" data-nav="reset">Start again</button></div>
      </div>
      <div>
        <div class="constel"><svg viewBox="0 0 100 100" role="img" aria-label="Your imagery constellation">${rings}${axes}${st.other ? shape(st.other, '#9fe0c8', true) : ''}${shape(st.r, '#f0dcb4')}</svg></div>
        <p class="fine">Distance from the centre shows how vivid each prompt felt to you${st.other ? '; the dashed shape is the code you entered' : ''}.</p>
        ${done ? `<div class="ed-sec"><span class="ed-lab">Your code: <b style="color:var(--ink);letter-spacing:.1em">${code(st.r)}</b>. Give it to someone and enter theirs to see both constellations together.</span>
        <div class="row"><input id="otherCode" type="text" maxlength="8" placeholder="Their 8-digit code" aria-label="Another person's code" style="flex:1;min-height:44px;border-radius:12px;border:1px solid var(--line);background:#16141c;padding:8px 12px;font-size:16px"><button class="btn sm" data-nav="compare">Compare</button></div></div>` : ''}
      </div>`;
  };
  host.innerHTML = `
  <h1>Beyond synesthesia</h1>
  <p class="lede">Synesthesia is one part of a wider question: how much do inner worlds differ between people who share the same outer one?</p>
  <h2>The imagery spectrum</h2>
  <p>Asked to picture an apple, some people see a vivid, coloured apple in the mind’s eye; others see a faint sketch; others see nothing at all, while knowing perfectly well what an apple looks like. People with <i>aphantasia</i> have little or no voluntary visual imagery; people with <i>hyperphantasia</i> describe imagery almost as vivid as sight. Most people sit somewhere between, and the same variety exists for imagined sounds, movement, smell and taste (Eagleman podcast, Weiler 2024; the term aphantasia is usually credited to Zeman et al. 2015).</p>
  <div class="callout"><p>A picture on a screen can’t show what someone else’s mind’s eye contains, or doesn’t. So this part asks you to look inward instead. It is a reflection, not a test or a diagnosis; research questionnaires exist for that.</p></div>
  <div class="imagine" id="imgx"></div>
  <p class="fine">Answers stay in this browser. The code contains only your eight ratings.</p>
  <h2>What comes next</h2>
  <p>Each form of perception plugs into the same engine: shared inputs, a description of its sources, and profiles that can be compared and customised.</p>
  <ul class="roadmap">
    <li><span class="st">Live now</span><b>Five synesthesia works</b>Sound → colour, texture and shape; letters → colour; motion → sound.</li>
    <li><span class="st">Live now</span><b>Imagery reflection</b>Self-reported vividness across senses, with comparison by code.</li>
    <li><span class="st">Prototype, to rebuild</span><b>Number forms and calendars</b>Numbers and months placed along paths in space.</li>
    <li><span class="st">Prototype, to rebuild</span><b>Ticker-tape</b>Heard words seen as moving written text.</li>
    <li><span class="st">Planned</span><b>Auditory imagery</b>Prompts and comparisons for imagined sound.</li>
    <li><span class="st">Planned</span><b>Firsthand accounts</b>Only with consent and clear sourcing; none are invented here.</li>
  </ul>`;
  draw();
  if (!beyondBound) {
    beyondBound = true;
    host.addEventListener('click', e => {
      const v = e.target.closest('[data-v]'), n = e.target.closest('[data-nav]');
      if (v) { st.r[st.i] = +v.dataset.v; st.i = Math.min(8, st.i + 1); save(); draw(); }
      if (n) {
        const a = n.dataset.nav;
        if (a === 'reset') st = { r: Array(8).fill(null), i: 0, other: null };
        else if (a === 'compare') { const o = parse(host.querySelector('#otherCode').value); if (o) st.other = o; else app.toast('A code is 8 characters, each 0–4 (or x).'); }
        else st.i = Math.max(0, Math.min(8, st.i + +a));
        save(); draw();
      }
    });
  }
}
