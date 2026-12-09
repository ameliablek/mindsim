// Visual input + real-time scene analysis.
// Sources: live camera (front/rear), uploaded image, uploaded video, procedural demo scenes.
// GPU passes compute edges, optical flow (Lucas–Kanade) and motion at low resolution, once per frame,
// and a tiny read-back gives CPU statistics (colour, contrast, motion centroid) for sonification and anchoring.
import { program, drawQuad, target, pingpong, texture, GLSL_COMMON, clamp } from './gl.js';

const FW = 192; // feature-map long side

const LUM_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D src; uniform vec2 px;
void main(){ vec3 c = (texture(src,uv+px*vec2(-.5,-.5)).rgb+texture(src,uv+px*vec2(.5,-.5)).rgb+texture(src,uv+px*vec2(-.5,.5)).rgb+texture(src,uv+px*vec2(.5,.5)).rgb)*.25;
  o = vec4(c, dot(c, vec3(.2126,.7152,.0722))); }`;

const FEAT_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D cur, prv, pfeat; uniform vec2 px; uniform float still;
float L(sampler2D s, vec2 q){ return texture(s,q).a; }
void main(){
  // Sobel edges on luminance
  float tl=L(cur,uv+px*vec2(-1,1)), t=L(cur,uv+px*vec2(0,1)), tr=L(cur,uv+px*vec2(1,1));
  float l=L(cur,uv+px*vec2(-1,0)), r=L(cur,uv+px*vec2(1,0));
  float bl=L(cur,uv+px*vec2(-1,-1)), b=L(cur,uv+px*vec2(0,-1)), br=L(cur,uv+px*vec2(1,-1));
  float gx = (tr+2.*r+br)-(tl+2.*l+bl), gy = (tl+2.*t+tr)-(bl+2.*b+br);
  float edge = smoothstep(.06,.55,length(vec2(gx,gy)));
  // Lucas–Kanade optical flow over a 5x5 window
  float a11=0.,a12=0.,a22=0.,b1=0.,b2=0.,mot=0.;
  for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){
    vec2 q = uv + px*vec2(float(i),float(j))*1.5;
    float ix = (L(cur,q+vec2(px.x,0.))-L(cur,q-vec2(px.x,0.))+L(prv,q+vec2(px.x,0.))-L(prv,q-vec2(px.x,0.)))*.25;
    float iy = (L(cur,q+vec2(0.,px.y))-L(cur,q-vec2(0.,px.y))+L(prv,q+vec2(0.,px.y))-L(prv,q-vec2(0.,px.y)))*.25;
    float it = L(cur,q)-L(prv,q);
    a11+=ix*ix; a12+=ix*iy; a22+=iy*iy; b1+=ix*it; b2+=iy*it; mot+=abs(it);
  }
  float det = a11*a22-a12*a12;
  vec2 flow = det>1e-6 ? -vec2(a22*b1-a12*b2, a11*b2-a12*b1)/det : vec2(0.);
  flow = clamp(flow,-3.5,3.5) * smoothstep(1e-6,1e-4,det) * (1.-still);
  mot = smoothstep(.02,.5,mot/25.*8.) * (1.-still);
  vec4 p = texture(pfeat, uv);
  vec2 pf = (p.gb-.5)*8.;
  o = vec4(mix(p.r,edge,.6), mix(pf,flow,.45)/8.+.5, max(mot, p.a*.86));
}`;

const TINY_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D lum, feat;
void main(){ vec2 q = vec2(fract(uv.x*2.), uv.y); vec4 a=vec4(0.);
  for(int j=0;j<3;j++) for(int i=0;i<3;i++){ vec2 d=(vec2(i,j)-1.)/vec2(96.,72.); a += uv.x<.5 ? texture(lum,q+d) : texture(feat,q+d); }
  o = a/9.; }`;

// Procedural demonstration scenes (rendered live, no permissions needed)
const DEMO_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform float t, aspect; uniform int scene;
${GLSL_COMMON}
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
float sdBox(vec3 p, vec3 b){ vec3 q=abs(p)-b; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.); }
float sdTor(vec3 p, vec2 r){ return length(vec2(length(p.xz)-r.x,p.y))-r.y; }
vec2 mn(vec2 a, vec2 b){ return a.x<b.x?a:b; }
vec3 pend(){ float a = .55*sin(t*1.1); return vec3(-.15,2.6,.35)+vec3(sin(a),-cos(a),0.)*1.75; }
vec2 map(vec3 p){
  vec2 r = vec2(p.y, 1.);
  r = mn(r, vec2(p.z+2.4, 2.));
  r = mn(r, vec2(length(p-vec3(-1.05,.5,-.4))-.5, 3.));
  vec3 q = p-vec3(.55,0.,-.95); float rr = .28+.16*sin(q.y*3.2+.6)*smoothstep(1.6,.2,q.y);
  r = mn(r, vec2(max(length(q.xz)-rr, abs(q.y-.7)-.7)*.8, 4.));
  r = mn(r, vec2(sdTor(p-vec3(.15,.11,.75), vec2(.38,.11)), 5.));
  vec3 bq = p-vec3(1.55,.32,.15); bq.xz *= rot(.5);
  r = mn(r, vec2(sdBox(bq, vec3(.32))-.02, 6.));
  r = mn(r, vec2(length(p-pend())-.22, 7.));
  return r;
}
vec3 nrm(vec3 p){ vec2 e=vec2(.002,0.); return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x, map(p+e.yxy).x-map(p-e.yxy).x, map(p+e.yyx).x-map(p-e.yyx).x)); }
float shadow(vec3 ro, vec3 rd){ float res=1., d=.03; for(int i=0;i<22;i++){ float h=map(ro+rd*d).x; res=min(res,10.*h/d); d+=clamp(h,.03,.4); if(res<.01||d>6.) break; } return clamp(res,0.,1.); }
vec3 mat(float m, vec3 p){
  if(m<1.5){ float g = gnoise(vec3(p.x*1.5,p.z*12.,0.))*.5+.5; return mix(vec3(.30,.18,.10),vec3(.45,.28,.15),g); }
  if(m<2.5){ return vec3(.62,.6,.55)*(.9+.1*gnoise(p*3.)); }
  if(m<3.5) return vec3(.10,.25,.55);
  if(m<4.5) return vec3(.62,.28,.16);
  if(m<5.5) return vec3(.75,.58,.22);
  if(m<6.5) return vec3(.86,.86,.84);
  return vec3(.75,.08,.10);
}
vec3 stillLife(vec2 p){
  vec3 ro = vec3(sin(t*.13)*.7, 1.45+sin(t*.21)*.08, 3.4), ta = vec3(.1,.45,-.3);
  vec3 f = normalize(ta-ro), r = normalize(cross(f,vec3(0,1,0))), u = cross(r,f);
  vec3 rd = normalize(p.x*r+p.y*u+1.5*f);
  float d = 0.; vec2 h; for(int i=0;i<72;i++){ h = map(ro+rd*d); if(h.x<.001||d>14.) break; d += h.x; }
  vec3 L = normalize(vec3(-.7,.8,.45));
  if(d>14.) return vec3(.05);
  vec3 pos = ro+rd*d, n = nrm(pos), c = mat(h.y,pos);
  float dif = max(dot(n,L),0.)*shadow(pos+n*.01,L);
  float win = smoothstep(.3,.9,gnoise(vec3(pos.xy*.9,1.))*.5+.6);
  float spec = pow(max(dot(reflect(rd,n),L),0.), h.y>6.5||h.y>2.5&&h.y<3.5 ? 60. : 14.);
  vec3 col = c*(vec3(1.,.86,.66)*dif*1.6*(h.y<2.5&&h.y>1.5?win:1.) + vec3(.16,.2,.3)*(.6+.4*n.y));
  col += spec*vec3(1.,.9,.8)*(h.y>4.5&&h.y<5.5 ? .9 : .4);
  col = mix(col, vec3(.05,.05,.06), smoothstep(5.,13.,d));
  return col;
}
vec3 street(vec2 p){
  vec2 q = p; float x = q.x*.5;
  vec3 col = mix(vec3(.02,.03,.07), vec3(.10,.07,.12), smoothstep(-.1,.7,q.y));
  // buildings
  float bx = floor((x+t*.004)*9.); float bh = .05+.55*h21(vec2(bx,3.));
  if(q.y < bh-.05 && q.y > -.2){
    col = vec3(.03,.03,.045);
    vec2 w = vec2(fract((x+t*.004)*9.*6.), fract(q.y*18.));
    float lit = step(.55, h21(floor(vec2((x+t*.004)*54., q.y*18.))+floor(t*.05)));
    col += lit*step(.25,w.x)*step(w.x,.75)*step(.3,w.y)*step(w.y,.8)*vec3(1.,.75,.4)*.55;
  }
  // road
  if(q.y < -.2){ col = vec3(.04,.04,.05) + vec3(.6,.4,.25)*.08*smoothstep(-.6,-.2,q.y); }
  // lamps
  for(int i=0;i<4;i++){ vec2 lp = vec2(-1.2+float(i)*.8, .18); col += vec3(1.,.7,.35)*.02/ (length(q-lp)+.02); }
  // car lights
  for(int i=0;i<4;i++){ float fi=float(i); float sp = .25+.2*h21(vec2(fi,1.)); float dir = mod(fi,2.)<1. ? 1. : -1.;
    float cx = mod(t*sp*dir + fi*.9, 3.6)-1.8; float cy = dir>0. ? -.33 : -.45;
    vec3 lc = dir>0. ? vec3(1.,.95,.85) : vec3(1.,.15,.1);
    col += lc*.004/(length(q-vec2(cx,cy))+.004) + lc*.004/(length(q-vec2(cx+.09,cy))+.004);
    col += lc*.12*exp(-abs(q.y-cy)*40.)*exp(-abs(q.x-cx-dir*.25)*4.)*step(0.,(q.x-cx)*dir); }
  // walkers
  for(int i=0;i<3;i++){ float fi=float(i); float wx = mod(t*.08*(1.+fi*.3)+fi*1.3, 3.4)-1.7;
    vec2 d = q-vec2(wx,-.12); float body = length(vec2(d.x*3.,max(abs(d.y)-.06,0.)))-.05; float head = length(d-vec2(0.,.11))-.025;
    if(min(body,head)<0.) col = vec3(.01); }
  // rain
  float rn = step(.985, h21(floor(vec2(q.x*80., q.y*8.+t*6.+h21(vec2(floor(q.x*80.),0.))*20.))));
  col += rn*.08;
  return col;
}
void main(){
  vec2 p = (uv-.5)*vec2(aspect,1.);
  vec3 c = scene==0 ? stillLife(p) : street(p);
  o = vec4(pow(aces(c*1.2), vec3(1./1.6)), 1.);
}`;

export class Vision {
  constructor(gl) {
    this.gl = gl; this.source = 'none'; this.mirror = false; this.facing = 'environment';
    this.srcW = 16; this.srcH = 9; this.hasFrame = false; this.frame = 0;
    this.video = document.createElement('video');
    Object.assign(this.video, { playsInline: true, muted: true, autoplay: true });
    this.video.setAttribute('playsinline', ''); this.video.setAttribute('muted', '');
    this.fileVideo = document.createElement('video');
    this.fileVideo.setAttribute('playsinline', ''); this.fileVideo.playsInline = true; this.fileVideo.loop = true;
    this.stats = { bright: 0, sat: 0, hue: 0, contrast: 0, edge: 0, motion: 0, mx: .5, my: .5, fx: 0, fy: 0, hot: { x: .5, y: .5 }, colors: [], balance: 0, ready: false };
    this.tinyBuf = new Uint8Array(64 * 24 * 4);
    this.demoScene = 0;
    this.listeners = new Set();
    this.initGL();
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(t, d) { for (const f of this.listeners) f(t, d); }

  initGL() {
    const gl = this.gl;
    this.pLum = program(gl, LUM_FS); this.pFeat = program(gl, FEAT_FS); this.pTiny = program(gl, TINY_FS); this.pDemo = program(gl, DEMO_FS);
    this.srcTex = texture(gl, 2, 2);
    this.demoT = target(gl, 416, 312);
    this.allocFeat(4 / 3);
    this.tiny = target(gl, 64, 24);
    this.blank = texture(gl, 1, 1, { data: new Uint8Array([128, 128, 128, 0]) });
  }
  allocFeat(aspect) {
    const gl = this.gl;
    const w = aspect >= 1 ? FW : Math.round(FW * aspect), h = aspect >= 1 ? Math.round(FW / aspect) : FW;
    if (this.lumCur && this.lumCur.w === w && this.lumCur.h === h) return;
    this.lumCur?.dispose(); this.lumPrev?.dispose(); this.feat?.dispose();
    this.lumCur = target(gl, w, h); this.lumPrev = target(gl, w, h); this.feat = pingpong(gl, w, h);
    for (const t of [this.feat.read, this.feat.write]) { t.bind(); gl.clearColor(0, .5, .5, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    this.featAspect = aspect;
  }
  restore(gl) { this.gl = gl; this.lumCur = null; this.feat = null; this.initGL(); }

  get active() { return this.source !== 'none'; }
  get kind() { return this.source; }

  async startCamera(facing = this.facing) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open a camera here (it needs HTTPS).');
    this.stopCamera();
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
    this.stream = stream; this.facing = facing;
    const track = stream.getVideoTracks()[0];
    const st = track.getSettings ? track.getSettings() : {};
    // Mirror front cameras (and laptop webcams, which report 'user' or nothing)
    this.mirror = st.facingMode ? st.facingMode === 'user' : true; // unknown = laptop webcam, mirror like a mirror
    track.addEventListener('ended', () => { if (this.source === 'camera') { this.source = 'none'; this.emit('camera', false); } });
    this.video.srcObject = stream;
    await this.video.play().catch(() => {});
    this.source = 'camera'; this.hasFrame = false;
    try { const devs = await navigator.mediaDevices.enumerateDevices(); this.cameraCount = devs.filter(d => d.kind === 'videoinput').length; } catch (e) { this.cameraCount = 1; }
    this.emit('camera', true);
  }
  stopCamera() {
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null;
    this.video.srcObject = null;
    if (this.source === 'camera') { this.source = 'none'; this.emit('camera', false); }
  }
  async flip() { return this.startCamera(this.facing === 'user' ? 'environment' : 'user'); }

  async useImage(file) {
    this.stopCamera(); this.stopFileVideo();
    const img = await createImageBitmap(file, { imageOrientation: 'flipY' }).catch(() => null);
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    if (img) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); this.srcW = img.width; this.srcH = img.height; }
    else {
      const el = new Image(); el.src = URL.createObjectURL(file); await el.decode();
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      this.srcW = el.naturalWidth; this.srcH = el.naturalHeight;
    }
    this.mirror = false; this.source = 'image'; this.hasFrame = true; this.stillFrames = 0;
    this.emit('source', 'image');
  }
  async useVideo(file, audio) {
    this.stopCamera();
    if (this.fileVideoURL) URL.revokeObjectURL(this.fileVideoURL);
    this.fileVideoURL = URL.createObjectURL(file);
    this.fileVideo.src = this.fileVideoURL;
    if (audio && audio.ctx) { audio.attachElement(this.fileVideo); this.fileVideo.muted = false; } else this.fileVideo.muted = true;
    await this.fileVideo.play().catch(() => {});
    this.mirror = false; this.source = 'video'; this.hasFrame = false;
    this.emit('source', 'video');
  }
  stopFileVideo() { this.fileVideo.pause(); if (this.source === 'video') this.source = 'none'; }
  useDemo(scene = 0) { this.stopCamera(); this.stopFileVideo(); this.demoScene = scene; this.source = 'demo'; this.mirror = false; this.hasFrame = true; this.emit('source', 'demo'); }
  clear() { this.stopCamera(); this.stopFileVideo(); this.source = 'none'; this.emit('source', 'none'); }

  // srcUV = uv*scale + offset (object-fit: cover, plus mirroring)
  cover(panelAspect) {
    const S = this.srcW / this.srcH;
    let sx = 1, sy = 1;
    if (panelAspect > S) sy = S / panelAspect; else sx = panelAspect / S;
    let ox = (1 - sx) / 2, oy = (1 - sy) / 2;
    if (this.mirror) { ox = 1 - ox; sx = -sx; }
    return [sx, sy, ox, oy];
  }

  // Called once per frame by the stage.
  update(t) {
    const gl = this.gl;
    if (this.source === 'none') return;
    let still = 0;
    if (this.source === 'camera' || this.source === 'video') {
      const v = this.source === 'camera' ? this.video : this.fileVideo;
      if (v.readyState >= 2 && v.videoWidth) {
        gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v); } catch (e) { /* frame not ready */ }
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        this.srcW = v.videoWidth; this.srcH = v.videoHeight; this.hasFrame = true;
      }
      this.sceneTex = this.srcTex;
    } else if (this.source === 'demo') {
      this.demoT.bind();
      this.pDemo.use().f('t', t).f('aspect', 416 / 312).i('scene', this.demoScene);
      drawQuad(gl);
      this.srcW = 416; this.srcH = 312; this.sceneTex = this.demoT.tex;
    } else if (this.source === 'image') {
      this.sceneTex = this.srcTex; still = (this.stillFrames = (this.stillFrames || 0) + 1) > 3 ? 1 : 0;
    }
    if (!this.hasFrame) return;
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    this.allocFeat(this.srcW / this.srcH);
    // luminance at feature resolution; keep the previous frame for optical flow
    const tmp = this.lumPrev; this.lumPrev = this.lumCur; this.lumCur = tmp;
    const W = this.lumCur.w, H = this.lumCur.h;
    this.lumCur.bind();
    this.pLum.use().t('src', this.sceneTex).f('px', 1 / W, 1 / H); drawQuad(gl);
    this.feat.write.bind();
    this.pFeat.use().t('cur', this.lumCur.tex).t('prv', this.lumPrev.tex).t('pfeat', this.feat.read.tex)
      .f('px', 1 / W, 1 / H).f('still', still);
    drawQuad(gl);
    this.feat.swap();
    this.lumTex = this.lumCur.tex;
    this.featTex = this.feat.read.tex;
    this.frame++;
    if (this.frame % 3 === 0) this.readStats();
  }

  readStats() {
    const gl = this.gl;
    this.tiny.bind();
    this.pTiny.use().t('lum', this.lumTex).t('feat', this.featTex); drawQuad(gl);
    gl.readPixels(0, 0, 64, 24, gl.RGBA, gl.UNSIGNED_BYTE, this.tinyBuf);
    const b = this.tinyBuf, S = this.stats;
    let lsum = 0, l2 = 0, ssum = 0, esum = 0, msum = 0, mx = 0, my = 0, fx = 0, fy = 0, left = 0, right = 0;
    const hist = new Float32Array(12), hc = Array.from({ length: 12 }, () => [0, 0, 0]);
    let hot = -1, hx = .5, hy = .5;
    for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) {
      const i = (y * 64 + x) * 4, j = (y * 64 + x + 32) * 4;
      const r = b[i] / 255, g = b[i + 1] / 255, bl = b[i + 2] / 255, l = b[i + 3] / 255;
      const e = b[j] / 255, fxx = (b[j + 1] / 255 - .5) * 8, fyy = (b[j + 2] / 255 - .5) * 8, m = b[j + 3] / 255;
      const mxv = Math.max(r, g, bl), mnv = Math.min(r, g, bl), sat = mxv ? (mxv - mnv) / mxv : 0;
      lsum += l; l2 += l * l; ssum += sat; esum += e; msum += m; mx += m * x; my += m * y; fx += fxx * m; fy += fyy * m;
      if (x < 16) left += l; else right += l;
      if (sat > .12 && mxv > .12) {
        let h = 0; const d = mxv - mnv;
        if (mxv === r) h = ((g - bl) / d + 6) % 6; else if (mxv === g) h = (bl - r) / d + 2; else h = (r - g) / d + 4;
        const k = Math.floor(h * 2) % 12, w = sat * mxv; hist[k] += w; hc[k][0] += r * w; hc[k][1] += g * w; hc[k][2] += bl * w;
      }
      const sal = e * .6 + m * 2.2 + Math.abs(l - .5) * .2 + (1 - Math.hypot(x / 31 - .5, y / 23 - .5)) * .25;
      if (sal > hot) { hot = sal; hx = x / 31; hy = y / 23; }
    }
    const N = 768, mean = lsum / N;
    S.bright = mean; S.contrast = Math.sqrt(Math.max(0, l2 / N - mean * mean)) * 2.5; S.sat = ssum / N; S.edge = esum / N * 2.5;
    S.motion = S.motion * .6 + clamp(msum / N * 6) * .4;
    if (msum > 1) { S.mx = S.mx * .7 + (mx / msum / 31) * .3; S.my = S.my * .7 + (my / msum / 23) * .3; S.fx = fx / msum; S.fy = fy / msum; } else { S.fx *= .8; S.fy *= .8; }
    S.balance = (right - left) / (right + left + 1e-6);
    S.hot.x += (hx - S.hot.x) * .15; S.hot.y += (hy - S.hot.y) * .15;
    const order = [...hist.keys()].sort((a, b2) => hist[b2] - hist[a]).filter(k => hist[k] > 0.5);
    S.colors = order.slice(0, 3).map(k => ({ hue: k / 12, weight: hist[k] / N, rgb: hc[k].map(v => v / hist[k]) }));
    let hs = 0; for (const v of hist) hs += v; let H = 0; for (const v of hist) if (v > 0) { const p = v / hs; H -= p * Math.log(p); }
    S.hueEntropy = hs ? H / Math.log(12) : 0;
    S.complexity = clamp(S.edge * .6 + S.hueEntropy * .5);
    S.ready = true;
  }
}
