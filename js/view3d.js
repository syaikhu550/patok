// Penampil permukaan 3D dengan WebGL: satu jari memutar, dua jari menggeser dan memperbesar.
export const RAMP = ['#b6d5f8', '#6aabf1', '#2370cd', '#0e3d7e']; // satu warna, terang = rendah, gelap = tinggi
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const VS = 'attribute vec3 p;attribute vec3 q;uniform mat4 m;uniform float ex;varying float h;varying vec3 nn;void main(){h=p.z;nn=normalize(vec3(q.xy*ex,q.z));gl_Position=m*vec4(p.xy,p.z*ex,1.);}';
const FS = 'precision mediump float;varying float h;varying vec3 nn;uniform vec3 c[4];uniform vec2 r;uniform float line;void main(){if(line>0.){gl_FragColor=vec4(.08,.13,.1,1.);return;}float t=clamp((h-r.x)/r.y,0.,1.)*3.;vec3 k=t<1.?mix(c[0],c[1],t):t<2.?mix(c[1],c[2],t-1.):mix(c[2],c[3],t-2.);float l=.72+.38*max(0.,dot(normalize(nn),normalize(vec3(-.5,.6,.62))));gl_FragColor=vec4(k*l,1.);}';
export function view3d(canvas, t, lines, onChange) {
  const gl = canvas.getContext('webgl', { antialias: true }); if (!gl) throw new Error('Perangkat ini tidak mendukung tampilan 3D');
  const sh = (k, s) => { const o = gl.createShader(k); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  const used = new Set(t.tri); let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const k of used) { a = Math.min(a, t.X[k]); b = Math.min(b, t.Y[k]); c = Math.max(c, t.X[k]); d = Math.max(d, t.Y[k]); }
  const cx = (a + c) / 2, cy = (b + d) / 2, cz = (t.z0 + t.z1) / 2, R = Math.max(1, Math.hypot(c - a, d - b) / 2), P = new Float32Array(t.tri.length * 3), N = new Float32Array(t.tri.length * 3);
  for (let i = 0; i < t.tri.length; i += 3) {
    const v = [0, 1, 2].map((j) => { const k = t.tri[i + j]; return [(t.X[k] - cx) / R, (t.Y[k] - cy) / R, (t.Z[k] - cz) / R]; }), u = [0, 1, 2].map((j) => v[1][j] - v[0][j]), w = [0, 1, 2].map((j) => v[2][j] - v[0][j]); let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; if (n[2] < 0) n = n.map((x) => -x); const s = Math.hypot(...n) || 1;
    for (let j = 0; j < 3; j++) { P.set(v[j], (i + j) * 3); N.set(n.map((x) => x / s), (i + j) * 3); }
  }
  const seg = []; for (const l of lines) { const p = l.closed ? [...l.pts, l.pts[0]] : l.pts; for (let i = 1; i < p.length; i++) for (const q of [p[i - 1], p[i]]) seg.push((q[0] - t.ox - cx) / R, (q[1] - t.oy - cy) / R, (l.z - cz) / R); }
  const buf = (x) => { const o = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, o); gl.bufferData(gl.ARRAY_BUFFER, x, gl.STATIC_DRAW); return o; }, bp = buf(P), bn = buf(N), bl = buf(new Float32Array(seg));
  const ap = gl.getAttribLocation(pr, 'p'), aq = gl.getAttribLocation(pr, 'q'), U = (n) => gl.getUniformLocation(pr, n), S = { az: -0.5, el: 0.7, dist: 2.7, tx: 0, ty: 0, ex: 1, lines: true }; let raf = 0;
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1); gl.uniform3fv(U('c'), RAMP.flatMap(rgb)); gl.uniform2f(U('r'), (t.z0 - cz) / R, Math.max(1e-6, (t.z1 - t.z0) / R));
  const mul = (x, y) => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += x[k * 4 + i] * y[j * 4 + k]; return o; };
  function now() {
    raf = 0; const r = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const f = 1 / Math.tan(0.4), asp = w / h, k = Math.min(1, asp), zn = 0.01, zf = 50, ca = Math.cos(S.az), sa = Math.sin(S.az), ce = Math.cos(S.el), se = Math.sin(S.el);
    const proj = new Float32Array([(f * k) / asp, 0, 0, 0, 0, f * k, 0, 0, 0, 0, (zf + zn) / (zn - zf), -1, 0, 0, (2 * zf * zn) / (zn - zf), 0]), rot = new Float32Array([ca, sa * se, -sa * ce, 0, -sa, ca * se, -ca * ce, 0, 0, ce, se, 0, S.tx, S.ty, -S.dist, 1]);
    gl.uniformMatrix4fv(U('m'), false, mul(proj, rot)); gl.uniform1f(U('ex'), S.ex);
    gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, bn); gl.enableVertexAttribArray(aq); gl.vertexAttribPointer(aq, 3, gl.FLOAT, false, 0, 0); gl.uniform1f(U('line'), 0); gl.drawArrays(gl.TRIANGLES, 0, P.length / 3);
    if (S.lines && seg.length) { gl.disableVertexAttribArray(aq); gl.vertexAttrib3f(aq, 0, 0, 1); gl.bindBuffer(gl.ARRAY_BUFFER, bl); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 0, 0); gl.uniform1f(U('line'), 1); gl.drawArrays(gl.LINES, 0, seg.length / 3); }
    onChange?.(S);
  }
  const draw = () => { if (!raf) raf = requestAnimationFrame(now); }, ptr = new Map();
  const zoom = (s) => { S.dist = Math.min(12, Math.max(0.15, S.dist / s)); draw(); };
  canvas.onpointerdown = (e) => { try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer sudah lepas */ } ptr.set(e.pointerId, [e.clientX, e.clientY]); };
  canvas.onpointermove = (e) => {
    const o = ptr.get(e.pointerId); if (!o) return; const n = [e.clientX, e.clientY], dx = n[0] - o[0], dy = n[1] - o[1], h = canvas.clientHeight;
    if (ptr.size === 1 && !e.shiftKey) { S.az += dx * 0.008; S.el = Math.min(Math.PI / 2, Math.max(0.05, S.el + dy * 0.008)); } else { const k = (S.dist * 0.85) / h / (ptr.size > 1 ? 2 : 1); S.tx += dx * k; S.ty -= dy * k; if (ptr.size > 1) { const q = [...ptr].find(([i]) => i !== e.pointerId)[1], a1 = Math.hypot(o[0] - q[0], o[1] - q[1]), b1 = Math.hypot(n[0] - q[0], n[1] - q[1]); if (a1 > 5 && b1 > 5) zoom(b1 / a1); } }
    ptr.set(e.pointerId, n); draw();
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => ptr.delete(e.pointerId); canvas.onwheel = (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015)); };
  canvas.onkeydown = (e) => { const k = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key]; if (k) { e.preventDefault(); S.az += k[0]; S.el = Math.min(Math.PI / 2, Math.max(0.05, S.el + k[1])); draw(); } else if (e.key === '+' || e.key === '-') zoom(e.key === '+' ? 1.2 : 1 / 1.2); };
  const ro = new ResizeObserver(draw); ro.observe(canvas); draw();
  return { S, draw, reset: () => { Object.assign(S, { az: -0.5, el: 0.7, dist: 2.7, tx: 0, ty: 0 }); draw(); }, top: () => { Object.assign(S, { az: 0, el: Math.PI / 2, dist: 2.7, tx: 0, ty: 0 }); draw(); }, close: () => { ro.disconnect(); if (raf) cancelAnimationFrame(raf); gl.getExtension('WEBGL_lose_context')?.loseContext(); } };
}
