# Synesthesia Simulator

An interactive, research-informed artwork about subjective perception. Five live works translate sound, letters and motion into generative visuals (and, for one work, generated sound), in an abstract mode and through a live camera lens. Visitors can compare perception profiles side by side, make their own, and reflect on mental imagery.

**No build step, no dependencies, no server code.** It is plain HTML, CSS and JavaScript modules with WebGL 2 shaders and the Web Audio API. Everything runs on the visitor's device.

## Run it on your computer

Camera and microphone only work on `https://` addresses or on `localhost`.

```bash
cd synesthesia
python3 -m http.server 8000
# open http://localhost:8000
```

Any static server works (`npx serve`, VS Code Live Server, etc.). Opening `index.html` directly from the file system will not work, because browsers block JavaScript modules on `file://`.

## Put it online so phones can open it (HTTPS)

Pick one. Each takes a few minutes and gives you a URL you can open on any phone.

**Netlify Drop (fastest, no account needed to try)**
1. Go to https://app.netlify.com/drop
2. Drag the whole `synesthesia` folder onto the page.
3. Netlify gives you an `https://…netlify.app` address. Sign in if you want to keep it permanently.

**GitHub Pages**
1. Create a repository and upload the contents of this folder (so `index.html` is at the top level).
2. In the repository: Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`.
3. Your site appears at `https://<username>.github.io/<repository>/` within a minute or two.

**Cloudflare Pages** works the same way (Create project → Direct upload → drop the folder).

The site uses only relative paths, so it works from a sub-folder (like GitHub Pages) as well as a root domain.

### Notes for phones
- **iPhone:** the ring/silent switch mutes web audio. Flip it to ring to hear demonstration sounds. Sound and microphone start only after a tap (browser rule).
- The rear camera is the default in Live; the flip button switches to the front camera, which is mirrored.
- If a browser asked once and you declined, allow the camera and microphone again in the browser's site settings.
- Use headphones if you turn on generated sound while the microphone is on, to avoid feedback. Echo cancellation is switched on automatically in that case.
- Quality is set to Automatic: it lowers resolution if the phone struggles. Tune → Quality lets you force Performance mode.

## What is in it

| Room | What it does |
|---|---|
| **Landing** (`#home`) | A live work behind the question; a demonstration that needs no permissions |
| **Explore** (`#explore`) | The five works, each previewed live |
| **A work** (`#work-veils`, `#work-ferro`, `#work-stipple`, `#work-glyphs`, `#work-wire`) | Full-screen work with profiles, sources, original/altered views, capture |
| **Live** (`#live`) | Camera-first lens for phones: camera + microphone together |
| **Compare** (`#compare`) | 2–3 panels fed by exactly the same analysis, including an Original view |
| **Create** (`#create`, `#create-<work>`) | Live perception editor; save, reset, export/import profiles as JSON |
| **Research** (`#research`) | Sources, labels, limits, how it works |
| **Beyond** (`#beyond`) | Mental imagery reflection with comparison codes; roadmap |
| **Exhibition** (`#exhibit`) | No interface; keyboard: 1–5 works, P/→ next profile, C comparison, O original, M mic, V camera, H controls, F full screen, Esc leave |

### The five works
- **Chromatic Veils** — sound → colour. Dye advected by curl noise (and real optical flow in the camera) colours translucent, iridescent membranes with fine thread textures. Pitch → colour/height/size, loudness → amount, timbre → thread fineness, chords → layered colours from the chroma vector, onsets → ripples that refract the room.
- **Liquid Metal** — sound → texture and shape. A ferrofluid-like heightfield: loudness raises hexagonal spikes, timbre sets needle vs dome, pitch sets spacing, onsets drop waves (wave equation). In the camera the room becomes the liquid's relief and reflection; spikes grow along real outlines.
- **Stipple Forms** — sound → shape and location. GPU point-cloud sculptures whose profile is the spectrum at the moment of hearing. In the camera the room is redrawn as halftone stipple that ripples away from the forms, which hang where the scene is most active.
- **Glyph Field** — letters and numbers → colour. The view is rebuilt from glyphs coloured by a grapheme–colour profile; typing sends colour ripples. Projector-like and associator-like profiles.
- **Wire Fabric** — seen motion → heard sound. A line mesh folded by optical flow (or touch and invisible movers); motion drives synthesised whoosh / hum / chime sound.

## Architecture

```
index.html, css/            page shell and styles
js/main.js                  boot, routing, permissions, preferences, live indicator
js/registry.js              list of experiences (add new forms of perception here)
js/core/gl.js               WebGL 2 helpers, shared GLSL (noise, colour)
js/core/audio.js            sources (mic, files, demo synthesis, keyboard), feature extraction
js/core/vision.js           camera/image/video/demo scenes; GPU edges, optical flow, motion; CPU stats
js/core/stage.js            one canvas, one GL context, multi-panel layout, adaptive quality, capture/recording
js/core/profiles.js         profile store (localStorage), import/export, shared sound→colour mapping
js/core/sonify.js           generated sound from what is seen (Mode C)
js/core/text.js             shared typed-text source
js/exp/*.js                 the five experiences (each: params schema, profiles, research notes, renderer)
js/ui/viewer.js             immersive viewer: work / live / compare / create / exhibit
js/ui/editor.js             Create Your Own
js/ui/pages.js              landing, explore, research, beyond
```

**Shared analysis.** Audio features (loudness with adaptive gate, YIN pitch with confidence, note/octave, spectral centroid, flatness, bands, 12-bin chroma, polyphony/complexity, spectral-flux onsets, sustain, formants, a 256-bin log spectrum texture) and visual features (Sobel edges, Lucas–Kanade flow, motion, colour statistics, a salient "hotspot") are computed **once per frame** and passed to every panel. Comparison panels never open their own streams.

**Adding a new experience.** Create `js/exp/<id>.js` exporting `{ id, title, kind, term, inputs, camera, blurb, how, research, params, profiles, create(gl, stage) }` where `create` returns `{ resize(w, h, detail), render(R), dispose() }`, then add it to `js/registry.js`. The editor, Compare, Explore and the research table pick it up automatically.

## Testing status (be precise about this)

Tested in headless Google Chrome on Linux (software WebGL via SwiftShader) with Chrome's fake camera and microphone, at desktop (1280×800) and phone (390×844, touch) sizes:
- every work in abstract mode and with camera, demo scenes, uploaded image and uploaded video;
- camera and microphone running together; uploaded audio driving camera effects (a 330 Hz test tone was detected as E4 ≈ 329 Hz);
- Compare presets, the before/after divider, Create (edit, save, save as, export), exhibition shortcuts;
- still capture and video recording; the 8-bit fallback for GPUs without float render targets;
- leaving the works stops the camera, microphone and sound.

**Not yet tested on real phones or on Safari.** Please try the deployed site on an iPhone (Safari) and an Android phone (Chrome) before an exhibition. Frame rates above come from software rendering and say nothing about real devices.

## Research integrity

Every association is labelled: **shared** (a tendency most people have), **reported** (described by synesthetes in studies), **imagined** (artistic choice), **yours** (visitor-made). References marked "verify" on the Research page were cited from memory during development and should be checked against the papers before exhibition. No participants, quotations or firsthand accounts are invented.

## Privacy

Camera, microphone and files are processed locally and never uploaded. Nothing is recorded unless the visitor presses capture or record; the microphone is excluded from recordings unless they opt in. Profiles and imagery answers are stored in the browser only. No speech recognition, analytics or external APIs are used. The only network requests are the page's own files and Google Fonts.
