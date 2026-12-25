// Permukaan TIN: triangulasi Delaunay dengan garis patah, kontur, volume, potongan. Tanpa DOM (kecuali memuat pustaka).
let lib;
export const loadDelaunator = () => { lib ??= new Promise((res, rej) => { if (globalThis.Delaunator) return res(globalThis.Delaunator); const s = document.createElement('script'); s.src = new URL('../vendor/delaunator/delaunator.js', import.meta.url); s.onload = () => res(globalThis.Delaunator); s.onerror = () => { lib = null; rej(new Error('Pustaka segitiga gagal dimuat')); }; document.head.append(s); }); return lib; };
const next = (e) => (e % 3 === 2 ? e - 2 : e + 1), prev = (e) => (e % 3 === 0 ? e + 2 : e - 1);

// pts: [{e, n, z}], breaks: [[{e, n, z}, …]] garis patah, boundary: [{e, n}] atau null
export async function buildTin(pts, { breaks = [], boundary = null, maxEdge = null } = {}) {
  const D = await loadDelaunator(), all = [...pts, ...breaks.flat()];
  if (all.length < 3) throw new Error('Perlu paling sedikit 3 titik berelevasi');
  const ox = all.reduce((m, p) => Math.min(m, p.e), Infinity), oy = all.reduce((m, p) => Math.min(m, p.n), Infinity);
  // Titik yang berimpit (< 1 cm) digabung dan elevasinya dirata-rata
  const cell = new Map(), X = [], Y = [], Z = [], cnt = [], lo = [], hi = []; let merged = 0, clash = 0;
  const put = (p) => {
    const x = p.e - ox, y = p.n - oy, cx = Math.round(x * 100), cy = Math.round(y * 100);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const k of cell.get(`${i},${j}`) || []) if (Math.hypot(X[k] - x, Y[k] - y) < 0.01) {
      const same = lo[k] <= p.z + 1e-9 && hi[k] >= p.z - 1e-9 && lo[k] === hi[k]; if (!same) { Z[k] = (Z[k] * cnt[k] + p.z) / (cnt[k] + 1); cnt[k]++; lo[k] = Math.min(lo[k], p.z); hi[k] = Math.max(hi[k], p.z); }
      merged++; return k;
    }
    const k = X.length; X.push(x); Y.push(y); Z.push(p.z); cnt.push(1); lo.push(p.z); hi.push(p.z); const key = `${cx},${cy}`; if (cell.has(key)) cell.get(key).push(k); else cell.set(key, [k]); return k;
  };
  pts.forEach(put); const lines = breaks.map((b) => b.map(put)); for (let k = 0; k < X.length; k++) if (hi[k] - lo[k] > 0.05) clash++;
  const n = X.length, xy = new Float64Array(n * 2); for (let i = 0; i < n; i++) { xy[2 * i] = X[i]; xy[2 * i + 1] = Y[i]; }
  const d = new D(xy), T = d.triangles.slice(), H = d.halfedges.slice(); if (!T.length) throw new Error('Semua titik terletak pada satu garis');
  const cross = (a, b, c) => (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]);
  const key = (a, b) => (a < b ? a * n + b : b * n + a), locked = new Set(); let broken = 0;
  const flip = (a) => { const b = H[a], ar = prev(a), bl = prev(b), p0 = T[ar], p1 = T[bl], hbl = H[bl], har = H[ar], link = (p, q) => { H[p] = q; if (q !== -1) H[q] = p; }; T[a] = p1; T[b] = p0; link(a, hbl); link(b, har); link(ar, bl); };
  const convex = (a) => { const b = H[a], p = T[prev(a)], q = T[prev(b)], u = T[a], v = T[next(a)], s1 = cross(p, q, u), s2 = cross(p, q, v); return s1 * s2 < 0 && Math.min(Math.abs(s1), Math.abs(s2)) > 1e-9; };
  const between = (p, q, r) => { const L = Math.hypot(X[q] - X[p], Y[q] - Y[p]), t = ((X[r] - X[p]) * (X[q] - X[p]) + (Y[r] - Y[p]) * (Y[q] - Y[p])) / L; return Math.abs(cross(p, q, r)) / L < 1e-4 && t > 1e-6 && t < L - 1e-6; };
  // Paksa sisi p–q masuk jaring dengan membalik diagonal yang memotongnya
  function force(p, q, depth = 0) {
    if (p === q) return; if (depth > 5000) { broken++; return; }
    for (let guard = 0; guard < 4000; guard++) {
      let start = -1, done = false, mid = -1;
      for (let e = 0; e < T.length; e++) {
        if (T[e] !== p) continue; const h = next(e), u = T[h], v = T[prev(e)];
        if (u === q || v === q) { done = true; break; }
        if (between(p, q, u)) { mid = u; break; } if (between(p, q, v)) { mid = v; break; }
        const su = cross(p, q, u), sv = cross(p, q, v); if (su * sv < 0 && cross(u, v, p) * cross(u, v, q) < 0) start = h;
      }
      if (done) { locked.add(key(p, q)); return; }
      if (mid >= 0) { force(p, mid, depth + 1); force(mid, q, depth + 1); return; }
      if (start < 0) { broken++; return; }
      const list = []; let h = start;
      for (;;) {
        if (locked.has(key(T[h], T[next(h)]))) { broken++; return; }
        list.push(h); const t = H[h]; if (t < 0) { broken++; return; }
        const w = T[prev(t)]; if (w === q) break; if (between(p, q, w)) { force(p, w, depth + 1); force(w, q, depth + 1); return; }
        const sw = cross(p, q, w), a = next(t); h = cross(p, q, T[a]) * sw < 0 ? a : next(a);
      }
      const ok = list.filter(convex); if (!ok.length) { broken++; return; }
      const good = ok.find((a) => { const u = T[prev(a)], v = T[prev(H[a])]; return u === p || v === p || u === q || v === q || cross(p, q, u) * cross(p, q, v) > 0; });
      flip(good ?? ok[Math.floor(Math.random() * ok.length)]);
    }
    broken++;
  }
  for (const l of lines) for (let i = 1; i < l.length; i++) force(l[i - 1], l[i]);
  if (locked.size) { // pulihkan syarat Delaunay di luar garis patah
    const bad = (a) => { const b = H[a]; if (b < 0 || locked.has(key(T[a], T[next(a)]))) return false; const p = [T[a], T[next(a)], T[prev(a)]], q = T[prev(b)], m = p.map((i) => [X[i] - X[q], Y[i] - Y[q]]), s = m.map(([x, y]) => x * x + y * y), det = m[0][0] * (m[1][1] * s[2] - m[2][1] * s[1]) - m[0][1] * (m[1][0] * s[2] - m[2][0] * s[1]) + s[0] * (m[1][0] * m[2][1] - m[2][0] * m[1][1]); return det * Math.sign(cross(...p)) > 1e-7 * (s[0] + s[1] + s[2]) && convex(a); };
    for (let pass = 0; pass < 30; pass++) { let c = 0; for (let a = 0; a < T.length; a++) if (bad(a)) { flip(a); c++; } if (!c) break; }
  }
  const poly = boundary?.map((p) => [p.e - ox, p.n - oy]), inside = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if (poly[i][1] > y !== poly[j][1] > y && x < ((poly[j][0] - poly[i][0]) * (y - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c; return c; };
  const tri = []; for (let i = 0; i < T.length; i += 3) {
    const [a, b, c] = [T[i], T[i + 1], T[i + 2]], A = Math.abs(cross(a, b, c)), L = Math.max(Math.hypot(X[a] - X[b], Y[a] - Y[b]), Math.hypot(X[b] - X[c], Y[b] - Y[c]), Math.hypot(X[c] - X[a], Y[c] - Y[a]));
    if (A < 1e-7 || A / L < 1e-4 || (maxEdge && L > maxEdge) || (poly && !inside((X[a] + X[b] + X[c]) / 3, (Y[a] + Y[b] + Y[c]) / 3))) continue; tri.push(a, b, c);
  }
  if (!tri.length) throw new Error('Tidak ada segitiga tersisa. Longgarkan batas atau panjang sisinya.');
  let area = 0, area3 = 0, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < tri.length; i += 3) { const [a, b, c] = tri.slice(i, i + 3), ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a], vx = X[c] - X[a], vy = Y[c] - Y[a], vz = Z[c] - Z[a], nz = ux * vy - uy * vx; area += Math.abs(nz) / 2; area3 += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz) / 2; for (const k of [a, b, c]) { z0 = Math.min(z0, Z[k]); z1 = Math.max(z1, Z[k]); } }
  return { ox, oy, X, Y, Z, tri, area, area3, z0, z1, n, merged, clash, breaks: locked.size, broken };
}

// ---------- Kontur ----------
export function levels(t, step) { const out = []; for (let k = Math.ceil(t.z0 / step - 1e-9); k * step <= t.z1 + 1e-9; k++) out.push(+(k * step).toFixed(6)); return out; }
// Hasil: [{ z, closed, pts: [[e, n]] }]
export function contours(t, list) {
  const out = [], { X, Y, Z, tri, n } = t;
  for (const z of list) {
    const at = new Map(), pos = new Map();
    const edge = (a, b) => { const k = a < b ? a * n + b : b * n + a; if (!pos.has(k)) { const f = (z - Z[a]) / (Z[b] - Z[a]); pos.set(k, [t.ox + X[a] + f * (X[b] - X[a]), t.oy + Y[a] + f * (Y[b] - Y[a])]); } return k; };
    for (let i = 0; i < tri.length; i += 3) {
      const v = [tri[i], tri[i + 1], tri[i + 2]], up = v.map((k) => Z[k] >= z); if (up[0] === up[1] && up[1] === up[2]) continue;
      const e = []; for (let k = 0; k < 3; k++) if (up[k] !== up[(k + 1) % 3]) e.push(edge(v[k], v[(k + 1) % 3]));
      for (const [p, q] of [[e[0], e[1]], [e[1], e[0]]]) { if (!at.has(p)) at.set(p, []); at.get(p).push(q); }
    }
    const used = new Set(), sid = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    const walk = (s) => { const l = [s]; let c = s; for (;;) { const q = at.get(c).find((x) => !used.has(sid(c, x))); if (q === undefined) return l; used.add(sid(c, q)); l.push(q); c = q; } };
    const add = (l) => { if (l.length < 2) return; const closed = l.length > 3 && l[0] === l.at(-1), pts = l.map((k) => pos.get(k)).filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-6); if (closed) pts.pop(); if (pts.length > (closed ? 2 : 1)) out.push({ z, closed, pts }); };
    for (const [k, q] of at) if (q.length === 1 && !used.has(sid(k, q[0]))) add(walk(k));
    for (const [k, q] of at) if (q.some((x) => !used.has(sid(k, x)))) add(walk(k));
  }
  return out;
}

// ---------- Volume terhadap elevasi datar ----------
export function volumeAt(t, level) {
  let above = 0, below = 0, wet = 0; const { X, Y, Z, tri } = t;
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]], A = Math.abs((X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a])) / 2, d = [Z[a] - level, Z[b] - level, Z[c] - level], tot = (A * (d[0] + d[1] + d[2])) / 3, p = d.filter((x) => x > 0).length;
    if (p === 3) above += tot; else if (p === 0) { below -= tot; wet += A; } else {
      const s = p === 1 ? 1 : -1, k = d.findIndex((x) => (p === 1 ? x > 0 : x <= 0)), q = d[k], r = (q - d[(k + 1) % 3]) * (q - d[(k + 2) % 3]), v = r ? (A * q * q * q) / (3 * r) : 0, ar = r ? (A * q * q) / r : 0; // sudut yang sendirian
      if (s === 1) { above += v; below -= tot - v; wet += A - ar; } else { below -= v; above += tot - v; wet += ar; }
    }
  }
  return { above, below, wet };
}

// ---------- Potongan sepanjang garis ----------
// line: [[e, n], …]. Hasil: ruas [[jarak, z], …]; terputus di tempat permukaan tidak ada
export function slice(t, line) {
  const runs = [], { X, Y, Z, tri } = t; let base = 0;
  for (let s = 1; s < line.length; s++) {
    const ax = line[s - 1][0] - t.ox, ay = line[s - 1][1] - t.oy, dx = line[s][0] - t.ox - ax, dy = line[s][1] - t.oy - ay, L = Math.hypot(dx, dy); if (L < 1e-9) continue;
    const x0 = Math.min(ax, ax + dx), x1 = Math.max(ax, ax + dx), y0 = Math.min(ay, ay + dy), y1 = Math.max(ay, ay + dy), seg = [];
    for (let i = 0; i < tri.length; i += 3) {
      const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]], xa = X[a], xb = X[b], xc = X[c], ya = Y[a], yb = Y[b], yc = Y[c];
      if ((xa < x0 && xb < x0 && xc < x0) || (xa > x1 && xb > x1 && xc > x1) || (ya < y0 && yb < y0 && yc < y0) || (ya > y1 && yb > y1 && yc > y1)) continue;
      const det = (xb - xa) * (yc - ya) - (xc - xa) * (yb - ya); let lo = 0, hi = 1;
      const bary = (x, y) => { const v = ((x - xa) * (yc - ya) - (xc - xa) * (y - ya)) / det, w = ((xb - xa) * (y - ya) - (x - xa) * (yb - ya)) / det; return [1 - v - w, v, w]; }, p = bary(ax, ay), q = bary(ax + dx, ay + dy);
      for (let k = 0; k < 3 && lo <= hi; k++) { const u = p[k], v = q[k], eps = -1e-7; // sedikit longgar supaya garis tepat di tepi tetap terbaca
        if (u < eps && v < eps) { lo = 1; hi = 0; } else if (u < eps) lo = Math.max(lo, u / (u - v)); else if (v < eps) hi = Math.min(hi, u / (u - v)); }
      if (hi - lo < 1e-9) continue; const zt = (m) => { const w = [0, 1, 2].map((k) => p[k] + m * (q[k] - p[k])); return w[0] * Z[a] + w[1] * Z[b] + w[2] * Z[c]; }; seg.push([lo, hi, zt(lo), zt(hi)]);
    }
    seg.sort((a, b) => a[0] - b[0] || a[1] - b[1]); let end = -1;
    for (const [lo, hi, za, zb] of seg) {
      if (hi <= end + 1e-9) continue; // sisi yang sama dari segitiga sebelah
      const r = runs.at(-1), d0 = base + lo * L, near = r && Math.abs(r.at(-1)[0] - d0) < 1e-5; if (near) r.push([base + hi * L, zb]); else runs.push([[d0, za], [base + hi * L, zb]]); end = hi;
    }
    base += L;
  }
  return runs;
}
export function heightOn(runs, d) { for (const r of runs) for (let i = 1; i < r.length; i++) if (d >= r[i - 1][0] - 1e-6 && d <= r[i][0] + 1e-6) { const [a, b] = [r[i - 1], r[i]]; return b[0] - a[0] < 1e-9 ? b[1] : a[1] + ((b[1] - a[1]) * (d - a[0])) / (b[0] - a[0]); } return null; }
// Buang titik antara yang lurus dengan tetangganya (toleransi meter)
export function thin(run, tol = 0.002) {
  if (run.length < 3) return run; const keep = new Set([0, run.length - 1]), st = [[0, run.length - 1]];
  while (st.length) { const [a, b] = st.pop(), p = run[a], q = run[b]; let m = tol, k = -1; for (let i = a + 1; i < b; i++) { const z = p[1] + ((q[1] - p[1]) * (run[i][0] - p[0])) / (q[0] - p[0] || 1), e = Math.abs(z - run[i][1]); if (e > m) { m = e; k = i; } } if (k > 0) { keep.add(k); st.push([a, k], [k, b]); } }
  return run.filter((_, i) => keep.has(i));
}
export function runStats(runs) {
  let len = 0, up = 0, down = 0, lo = Infinity, hi = -Infinity;
  for (const r of runs) r.forEach((p, i) => { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); if (i) { const d = p[1] - r[i - 1][1]; len += p[0] - r[i - 1][0]; if (d > 0) up += d; else down -= d; } });
  return { len, up, down, lo, hi, a: runs[0][0][1], b: runs.at(-1).at(-1)[1] };
}

// ---------- Ekspor ----------
const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
export function toLandXml(name, t) {
  const used = [...new Set(t.tri)], id = new Map(used.map((k, i) => [k, i + 1])), d = new Date().toISOString();
  const f = []; for (let i = 0; i < t.tri.length; i += 3) f.push(`<F>${id.get(t.tri[i])} ${id.get(t.tri[i + 1])} ${id.get(t.tri[i + 2])}</F>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="${d.slice(0, 10)}" time="${d.slice(11, 19)}"><Units><Metric areaUnit="squareMeter" linearUnit="meter" volumeUnit="cubicMeter" temperatureUnit="celsius" pressureUnit="milliBars" angularUnit="decimal degrees" directionUnit="decimal degrees"/></Units><Application name="Patok" version="1.0"/><Surfaces><Surface name="${xml(name)}"><Definition surfType="TIN">\n<Pnts>${used.map((k) => `<P id="${id.get(k)}">${(t.oy + t.Y[k]).toFixed(4)} ${(t.ox + t.X[k]).toFixed(4)} ${t.Z[k].toFixed(4)}</P>`).join('\n')}</Pnts>\n<Faces>${f.join('\n')}</Faces></Definition></Surface></Surfaces></LandXML>\n`;
}
// DXF R12: kontur sebagai polyline berelevasi, permukaan sebagai 3DFACE
export function toSurfaceDxf(t, lines, step) {
  const o = [], g = (...a) => { for (let i = 0; i < a.length; i += 2) o.push(String(a[i]), String(a[i + 1])); }, L = { 0: 7, KONTUR: 30, KONTUR_INDEKS: 1, KONTUR_TEKS: 7, TIN: 8 }, n = (v) => v.toFixed(4);
  g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, 1, 0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, '0.0', 0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, Object.keys(L).length);
  for (const [l, c] of Object.entries(L)) g(0, 'LAYER', 2, l, 70, 0, 62, c, 6, 'CONTINUOUS');
  g(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  for (const c of lines) {
    const index = isIndex(c.z, step), l = index ? 'KONTUR_INDEKS' : 'KONTUR';
    g(0, 'POLYLINE', 8, l, 66, 1, 10, '0.0', 20, '0.0', 30, n(c.z), 70, c.closed ? 1 : 0); for (const [x, y] of c.pts) g(0, 'VERTEX', 8, l, 10, n(x), 20, n(y), 30, n(c.z)); g(0, 'SEQEND', 8, l);
    if (index && c.pts.length > 1) { const m = Math.floor(c.pts.length / 2), [a, b] = [c.pts[m - 1], c.pts[m]]; let r = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI; if (r > 90) r -= 180; if (r < -90) r += 180; g(0, 'TEXT', 8, 'KONTUR_TEKS', 10, n(b[0]), 20, n(b[1]), 30, n(c.z), 40, '1.0', 1, String(+c.z.toFixed(3)), 50, n(r)); }
  }
  for (let i = 0; i < t.tri.length; i += 3) { const v = [t.tri[i], t.tri[i + 1], t.tri[i + 2], t.tri[i + 2]]; g(0, '3DFACE', 8, 'TIN', ...v.flatMap((k, j) => [10 + j, n(t.ox + t.X[k]), 20 + j, n(t.oy + t.Y[k]), 30 + j, n(t.Z[k])])); }
  g(0, 'ENDSEC', 0, 'EOF'); return `${o.join('\r\n')}\r\n`;
}
export const isIndex = (z, step) => { const k = z / (step * 5); return Math.abs(k - Math.round(k)) < 1e-6; };
