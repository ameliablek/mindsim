// WebGL 2 helpers shared by every experience.
// One GL context drives the whole site, so camera frames and audio textures are uploaded once
// and every comparison panel reads the same data.

export const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;

// Shared GLSL: hashing, gradient noise, fbm, colour helpers.
export const GLSL_COMMON = `
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
vec3 h33(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx)*2.-1.; }
float gnoise(vec3 x){
  vec3 i=floor(x), f=fract(x); vec3 u=f*f*f*(f*(f*6.-15.)+10.);
  float n000=dot(h33(i),f), n100=dot(h33(i+vec3(1,0,0)),f-vec3(1,0,0));
  float n010=dot(h33(i+vec3(0,1,0)),f-vec3(0,1,0)), n110=dot(h33(i+vec3(1,1,0)),f-vec3(1,1,0));
  float n001=dot(h33(i+vec3(0,0,1)),f-vec3(0,0,1)), n101=dot(h33(i+vec3(1,0,1)),f-vec3(1,0,1));
  float n011=dot(h33(i+vec3(0,1,1)),f-vec3(0,1,1)), n111=dot(h33(i+vec3(1,1,1)),f-vec3(1,1,1));
  return mix(mix(mix(n000,n100,u.x),mix(n010,n110,u.x),u.y),mix(mix(n001,n101,u.x),mix(n011,n111,u.x),u.y),u.z);
}
float fbm3(vec3 p){ float a=.5,s=0.; for(int i=0;i<3;i++){ s+=a*gnoise(p); p=p*2.02+vec3(1.7,9.2,3.1); a*=.5;} return s; }
float fbm4(vec3 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*gnoise(p); p=p*2.03+vec3(1.7,9.2,3.1); a*=.5;} return s; }
vec3 hsv2rgb(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(0.,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y); }
float luma(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
// thin-film style iridescence: a cosine palette indexed by optical thickness
vec3 thinfilm(float d){ return .5+.5*cos(6.28318*(d*vec3(1.,1.08,1.17)+vec3(0.,.33,.67))); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
`;

export function createGL(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance',
  });
  if (!gl) return null;
  gl.floatOK = new URLSearchParams(location.search).has('nofloat') ? false : (!!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float'));
  gl.getExtension('OES_texture_float_linear');
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.quadVAO = vao;
  return gl;
}

export function program(gl, fs, vs = VS) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      const log = gl.getShaderInfoLog(s);
      console.error(log, '\n', src.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n'));
      throw new Error('Shader compile failed: ' + log);
    }
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
  const cache = {};
  let unit = 0;
  const P = {
    p,
    u: n => (n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(p, n))),
    use() { gl.useProgram(p); unit = 0; return P; },
    f(n, ...v) { const l = P.u(n); if (l) gl['uniform' + v.length + 'f'](l, ...v); return P; },
    i(n, v) { const l = P.u(n); if (l) gl.uniform1i(l, v); return P; },
    v3(n, a) { const l = P.u(n); if (l) gl.uniform3fv(l, a); return P; },
    v4(n, a) { const l = P.u(n); if (l) gl.uniform4fv(l, a); return P; },
    fv(n, a) { const l = P.u(n); if (l) gl.uniform1fv(l, a); return P; },
    m3(n, a) { const l = P.u(n); if (l) gl.uniformMatrix3fv(l, false, a); return P; },
    t(n, tex) { const l = P.u(n); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); if (l) gl.uniform1i(l, unit); unit++; return P; },
  };
  return P;
}

export function drawQuad(gl) { gl.bindVertexArray(gl.quadVAO); gl.drawArrays(gl.TRIANGLES, 0, 3); }

export function texture(gl, w, h, { float = false, filter = 'linear', wrap = 'clamp', data = null } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  const useF = float && gl.floatOK;
  gl.texImage2D(gl.TEXTURE_2D, 0, useF ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, useF ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, data);
  const f = filter === 'nearest' ? gl.NEAREST : gl.LINEAR;
  const wr = wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
  t.w = w; t.h = h;
  return t;
}

export function target(gl, w, h, opts = {}) {
  const tex = texture(gl, w, h, opts);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fb, w, h, bind() { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); }, dispose() { gl.deleteTexture(tex); gl.deleteFramebuffer(fb); } };
}

export function pingpong(gl, w, h, opts = {}) {
  const a = target(gl, w, h, opts), b = target(gl, w, h, opts);
  return {
    w, h, read: a, write: b,
    swap() { const t = this.read; this.read = this.write; this.write = t; },
    dispose() { a.dispose(); b.dispose(); },
  };
}

// Small math helpers used across modules
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const hex2rgb = h => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
export const rgb2hex = c => '#' + c.map(v => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('');
export function mixRGB(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
