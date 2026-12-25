// GeoPDF: baca posisi dari kamus PDF (ISO 32000 atau OGC/TerraGo), render dengan pdf.js, lalu proyeksikan ke tile.
import { project, unproject, tm3CodeFor, utmCodeFor, normLon } from './geo.js';

const MAXPX = 12e6, MAXDIM = 4096;
class Ref { constructor(n) { this.n = n; } }
class Name { constructor(s) { this.s = s; } }
const WS = /[\s\0]/, DELIM = /[\s\0()<>[\]{}/%]/;

// Pengurai nilai PDF secukupnya
export function parseValue(s, i = 0) {
  const skip = () => { for (;;) { while (i < s.length && WS.test(s[i])) i++; if (s[i] === '%') { while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++; } else return; } };
  function val() {
    skip(); const c = s[i];
    if (c === '/') { let j = ++i; while (j < s.length && !DELIM.test(s[j])) j++; const n = s.slice(i, j).replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))); i = j; return new Name(n); }
    if (c === '[') { i++; const a = []; for (;;) { skip(); if (i >= s.length) return a; if (s[i] === ']') { i++; return a; } const p = i; a.push(val()); if (i === p) i++; } }
    if (c === '<' && s[i + 1] === '<') { i += 2; const d = {}; for (;;) { skip(); if (i >= s.length) return d; if (s[i] === '>') { i += 2; return d; } const k = val(); if (!(k instanceof Name)) { i++; continue; } d[k.s] = val(); } }
    if (c === '<') { const j = s.indexOf('>', i), h = s.slice(i + 1, j < 0 ? s.length : j).replace(/\s/g, ''); i = j < 0 ? s.length : j + 1; return (h.length % 2 ? `${h}0` : h).replace(/../g, (x) => String.fromCharCode(parseInt(x, 16))); }
    if (c === '(') { let d = 1, o = ''; i++; while (i < s.length) { const x = s[i++]; if (x === '\\') { const y = s[i++]; if (/[0-7]/.test(y)) { let q = y; while (q.length < 3 && /[0-7]/.test(s[i])) q += s[i++]; o += String.fromCharCode(parseInt(q, 8)); } else if (y !== '\n' && y !== '\r') o += { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[y] ?? y; continue; } if (x === '(') d++; if (x === ')' && !--d) break; o += x; } return o; }
    const m = /^[^\s\0()<>[\]{}/%]+/.exec(s.slice(i, i + 64)); if (!m) return null; const w = m[0];
    if (/^\d+$/.test(w)) { const r = /^(\d+)\s+(\d+)\s+R(?![A-Za-z0-9])/.exec(s.slice(i, i + 40)); if (r) { i += r[0].length; return new Ref(+r[1]); } }
    i += w.length; if (w === 'true') return true; if (w === 'false') return false; if (w === 'null') return null; const v = Number(w); return Number.isNaN(v) ? w : v;
  }
  const v = val(); return { v, end: i };
}
async function inflate(b) { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); }
const latin = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return s; };

async function document_(bytes) {
  if (latin(bytes.subarray(0, 1024)).indexOf('%PDF-') < 0) throw new Error('Ini bukan berkas PDF');
  const s = latin(bytes), obj = new Map(), streams = [], re = /(?:^|[\s>])(\d+)[ \t\r\n]+(\d+)[ \t\r\n]+obj(?![a-z])/g; let m, root = null, enc = false;
  while ((m = re.exec(s))) {
    const at = m.index + m[0].length; let r; try { r = parseValue(s, at); } catch { continue; } obj.set(+m[1], r.v); re.lastIndex = Math.max(at, r.end - 1);
    const st = /^\s*stream(\r\n|\n|\r)/.exec(s.slice(r.end, r.end + 40));
    if (st && r.v && typeof r.v === 'object') {
      const a = r.end + st[0].length, L = r.v.Length; let z = typeof L === 'number' && /^\s*endstream/.test(s.slice(a + L, a + L + 30)) ? a + L : s.indexOf('endstream', a); if (z < 0) z = s.length;
      if (r.v.Type?.s === 'ObjStm') streams.push([r.v, a, z]); if (r.v.Type?.s === 'XRef') { root = r.v.Root || root; enc ||= Boolean(r.v.Encrypt); } re.lastIndex = z;
    }
  }
  for (const t of s.matchAll(/trailer\s*(?=<<)/g)) { const d = parseValue(s, t.index + t[0].length).v; root = d?.Root || root; enc ||= Boolean(d?.Encrypt); }
  if (enc) throw new Error('PDF ini terkunci. Simpan ulang tanpa kata sandi atau pembatasan.');
  for (const [d, a, z] of streams) {
    try { const t = latin(d.Filter ? await inflate(bytes.subarray(a, z)) : bytes.subarray(a, z)), h = t.slice(0, d.First).trim().split(/\s+/).map(Number); for (let i = 0; i + 1 < h.length; i += 2) obj.set(h[i], parseValue(t, d.First + h[i + 1]).v); } catch (e) { console.warn('ObjStm', e); }
  }
  const get = (v) => { for (let k = 0; v instanceof Ref && k < 20; k++) v = obj.get(v.n); return v; };
  const cat = get(root) || [...obj.values()].findLast((o) => o?.Type?.s === 'Catalog'), pages = [], seen = new Set();
  (function walk(n, inh) { n = get(n); if (!n || seen.has(n)) return; seen.add(n); const box = get(n.CropBox) || inh; if (n.Kids) for (const k of get(n.Kids) || []) walk(k, box); else pages.push(n); })(cat?.Pages, null);
  return { get, pages };
}
const nums = (get, a) => (get(a) || []).map((v) => Number(get(v)));

// Kontrol: [{x, y, lat, lon}] dalam satuan halaman PDF; box = bagian peta di halaman
function isoControl(get, page) {
  let best = null;
  for (const r of get(page.VP) || []) {
    const v = get(r), ms = get(v?.Measure); if (!ms || get(ms.Subtype)?.s !== 'GEO') continue;
    const b = nums(get, v.BBox), G = nums(get, ms.GPTS), P = ms.LPTS ? nums(get, ms.LPTS) : [0, 0, 0, 1, 1, 1, 1, 0]; if (b.length !== 4 || G.length < 6 || P.length < G.length) continue;
    const size = Math.abs((b[2] - b[0]) * (b[3] - b[1])); if (best && best.size >= size) continue;
    const pts = []; for (let i = 0; i + 1 < G.length; i += 2) pts.push({ x: b[0] + P[i] * (b[2] - b[0]), y: b[1] + P[i + 1] * (b[3] - b[1]), lat: G[i], lon: G[i + 1] });
    const cs = get(ms.GCS) || {}, wkt = String(get(cs.WKT) || ''); best = { size, pts, box: [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])], datum: /DATUM\s*\[\s*"([^"]+)"/i.exec(wkt)?.[1] || '' };
  }
  return best;
}
function ogcControl(get, page) {
  let l = get(page.LGIDict); if (!l) return null; if (!Array.isArray(l)) l = [l];
  for (const r of l) {
    const d = get(r), pr = get(d?.Projection) || {}, type = String(get(pr.ProjectionType)?.s ?? get(pr.ProjectionType) ?? ''), n = (v) => Number(String(get(v)?.s ?? get(v)));
    const da = get(pr.Datum), datum = typeof da === 'object' && da ? String(get(da.Description) || get(da.Name) || 'khusus') : String(da ?? ''); let toLL;
    if (type === 'UT') { const h = String(get(pr.Hemisphere) ?? 'N').toUpperCase(), crs = `utm:${n(pr.Zone)}:${h[0]}`; toLL = (e, nn) => unproject(e, nn, crs); } else if (type === 'GEOGRAPHIC' || type === 'LL') toLL = (x, y) => ({ lat: y, lon: x }); else if (type === 'TC' || type === 'MC') { return { unsupported: type }; } else continue;
    const nl = get(d.Neatline), q = nl ? nums(get, nl) : null; let pts = [];
    if (d.CTM) { const c = (get(d.CTM) || []).map(n); if (c.length !== 6 || c.some(Number.isNaN)) continue; const mb = nums(get, page.MediaBox || [0, 0, 612, 792]), box = q?.length >= 6 ? q : [mb[0], mb[1], mb[2], mb[1], mb[2], mb[3], mb[0], mb[3]]; for (let i = 0; i + 1 < box.length; i += 2) { const [x, y] = [box[i], box[i + 1]]; pts.push({ x, y, ...toLL(c[0] * x + c[2] * y + c[4], c[1] * x + c[3] * y + c[5]) }); } } else if (d.Registration) pts = (get(d.Registration) || []).map((v) => { const [x, y, a, b] = get(v).map(n); return { x, y, ...toLL(a, b) }; });
    if (pts.length < 3) continue; const src = q?.length >= 6 ? Array.from({ length: q.length >> 1 }, (_, i) => ({ x: q[2 * i], y: q[2 * i + 1] })) : pts, xs = src.map((p) => p.x), ys = src.map((p) => p.y);
    return { pts, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], datum: /^(WE|WGE|WGS.?84)$/i.test(datum) ? 'WGS84' : datum };
  }
  return null;
}
const M = 20037508.342789244;
export const forward = (lat, lon, crs) => (crs === 'merc' ? [(lon / 180) * M, (Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * M] : crs === 'geo' ? [lon, lat] : ((q) => [q.e, q.n])(project(lat, lon, crs)));
const back = (x, y, crs) => (crs === 'merc' ? { lat: (Math.atan(Math.sinh((y / M) * Math.PI)) * 180) / Math.PI, lon: (x / M) * 180 } : crs === 'geo' ? { lat: y, lon: x } : unproject(x, y, crs));
// Transformasi afin terbaik (kuadrat terkecil) dari sumber ke target
function affine(P, Q) {
  const n = P.length, mx = P.reduce((s, p) => s + p[0], 0) / n, my = P.reduce((s, p) => s + p[1], 0) / n, ux = Q.reduce((s, p) => s + p[0], 0) / n, uy = Q.reduce((s, p) => s + p[1], 0) / n; let a = 0, b = 0, c = 0; const r = [0, 0, 0, 0];
  P.forEach((p, i) => { const x = p[0] - mx, y = p[1] - my, X = Q[i][0] - ux, Y = Q[i][1] - uy; a += x * x; b += x * y; c += y * y; r[0] += x * X; r[1] += y * X; r[2] += x * Y; r[3] += y * Y; });
  const d = a * c - b * b; if (Math.abs(d) < 1e-9 * a * c || !d) throw new Error('Titik acuan GeoPDF tidak sah');
  const k = [(c * r[0] - b * r[1]) / d, (a * r[1] - b * r[0]) / d, 0, (c * r[2] - b * r[3]) / d, (a * r[3] - b * r[2]) / d, 0]; k[2] = ux - k[0] * mx - k[1] * my; k[5] = uy - k[3] * mx - k[4] * my; return k;
}
export async function readGeo(bytes) {
  const doc = await document_(bytes); let odd = null;
  for (let i = 0; i < doc.pages.length; i++) {
    const c = isoControl(doc.get, doc.pages[i]) || ogcControl(doc.get, doc.pages[i]); if (!c) continue; if (c.unsupported) { odd = c.unsupported; continue; }
    if (c.pts.some((p) => !(Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 360))) continue; for (const p of c.pts) p.lon = normLon(p.lon);
    // Pilih proyeksi yang membuat titik acuan paling lurus
    const lat = c.pts.reduce((s, p) => s + p.lat, 0) / c.pts.length, lon = c.pts.reduce((s, p) => s + p.lon, 0) / c.pts.length, S = c.pts.map((p) => [p.x, p.y]); let best = null;
    for (const crs of [utmCodeFor(lat, lon), tm3CodeFor(lat, lon), 'merc', 'geo'].filter(Boolean)) {
      const k = affine(S, c.pts.map((p) => forward(p.lat, p.lon, crs))), det = k[0] * k[4] - k[1] * k[3];
      const err = Math.max(...c.pts.map((p) => { const [x, y] = forward(p.lat, p.lon, crs), a = x - k[2], b = y - k[5]; return Math.hypot((a * k[4] - b * k[1]) / det - p.x, (b * k[0] - a * k[3]) / det - p.y); })); if (!best || err < best.err * 0.9 - 1e-6) best = { crs, k, err };
    }
    const known = !c.datum || /WGS.?_?(19)?84|DGN.?_?(19)?95|ITRF|SRGI|IGS|European_Terrestrial|North_American_Datum_1983/i.test(c.datum);
    return { page: i, pages: doc.pages.length, box: c.box, ...best, datum: known ? '' : c.datum };
  }
  throw new Error(odd ? 'Proyeksi GeoPDF ini belum didukung' : 'PDF ini tidak punya posisi (georeferensi)');
}

let lib; const pdfjs = () => { lib ??= import('../vendor/pdfjs/pdf.js').then((p) => { p.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.js', import.meta.url).href; return p; }).catch((e) => { lib = null; throw e; }); return lib; };
async function renderPage(bytes, meta) {
  const P = await pdfjs(), task = P.getDocument({ data: bytes, wasmUrl: new URL('../vendor/pdfjs/wasm/', import.meta.url).href, isEvalSupported: false }), doc = await task.promise;
  try {
    const page = await doc.getPage(meta.page + 1), v1 = page.getViewport({ scale: 1 }), cs = [[0, 1], [2, 1], [2, 3], [0, 3]].map(([i, j]) => v1.convertToViewportPoint(meta.box[i], meta.box[j]));
    const x0 = Math.max(0, Math.min(...cs.map((c) => c[0]))), y0 = Math.max(0, Math.min(...cs.map((c) => c[1]))), x1 = Math.min(v1.width, Math.max(...cs.map((c) => c[0]))), y1 = Math.min(v1.height, Math.max(...cs.map((c) => c[1]))), w = x1 - x0, h = y1 - y0; if (!(w > 1 && h > 1)) throw new Error('Bagian peta GeoPDF berada di luar halaman');
    const s = Math.min(MAXDIM / Math.max(w, h), Math.sqrt(MAXPX / (w * h)), 6), v = page.getViewport({ scale: s, offsetX: -x0 * s, offsetY: -y0 * s }), c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
    await page.render({ canvas: c, canvasContext: c.getContext('2d', { willReadFrequently: true }), viewport: v, background: '#fff' }).promise;
    const o = v.convertToViewportPoint(0, 0), a = v.convertToViewportPoint(1000, 0), b = v.convertToViewportPoint(0, 1000); // halaman → piksel
    return { c, m: [(a[0] - o[0]) / 1000, (b[0] - o[0]) / 1000, o[0], (a[1] - o[1]) / 1000, (b[1] - o[1]) / 1000, o[1]] };
  } finally { await task.destroy(); }
}
const pixels = (c) => ({ w: c.width, h: c.height, d: c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data });

export async function openGeopdf(blob, opt = {}) {
  let c, meta = opt.overview?.meta, made = null;
  if (meta) { const b = await createImageBitmap(opt.overview.blob); c = document.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d', { willReadFrequently: true }).drawImage(b, 0, 0); b.close(); } else {
    if (blob.size > 3e8) throw new Error('GeoPDF lebih dari 300 MB belum didukung');
    const bytes = new Uint8Array(await blob.arrayBuffer()), g = await readGeo(bytes), r = await renderPage(bytes, g); c = r.c; const [k, m] = [g.k, r.m];
    // proyeksi → halaman → piksel
    const det = k[0] * k[4] - k[1] * k[3], i = [k[4] / det, -k[1] / det, 0, -k[3] / det, k[0] / det, 0]; i[2] = -(i[0] * k[2] + i[1] * k[5]); i[5] = -(i[3] * k[2] + i[4] * k[5]);
    const t = [m[0] * i[0] + m[1] * i[3], m[0] * i[1] + m[1] * i[4], m[0] * i[2] + m[1] * i[5] + m[2], m[3] * i[0] + m[4] * i[3], m[3] * i[1] + m[4] * i[4], m[3] * i[2] + m[4] * i[5] + m[5]];
    meta = { crs: g.crs, t, datum: g.datum, page: g.page, pages: g.pages, err: g.err }; made = { blob: await new Promise((f) => c.toBlob(f, 'image/png')), meta };
  }
  const levels = [pixels(c)], W = c.width, H = c.height, t = meta.t, crs = meta.crs; // versi mengecil supaya zoom jauh tetap halus
  for (let s = c; Math.max(s.width, s.height) > 512;) { const n = document.createElement('canvas'); n.width = Math.max(1, s.width >> 1); n.height = Math.max(1, s.height >> 1); n.getContext('2d', { willReadFrequently: true }).drawImage(s, 0, 0, n.width, n.height); levels.push(pixels(n)); s = n; }
  const det = t[0] * t[4] - t[1] * t[3], toMap = (x, y) => { const a = x - t[2], b = y - t[5]; return back((a * t[4] - b * t[1]) / det, (b * t[0] - a * t[3]) / det, crs); };
  const cs = [[0, 0], [W, 0], [W, H], [0, H], [W / 2, 0], [W / 2, H], [0, H / 2], [W, H / 2]].map(([x, y]) => toMap(x, y)), bounds = [Math.min(...cs.map((p) => p.lon)), Math.min(...cs.map((p) => p.lat)), Math.max(...cs.map((p) => p.lon)), Math.max(...cs.map((p) => p.lat))];
  async function tile(z, x, y, S = 256) {
    const n = 2 ** z, K = 8, gx = new Float64Array((K + 1) ** 2), gy = new Float64Array((K + 1) ** 2); let a = Infinity, b = Infinity, p = -Infinity, q = -Infinity;
    for (let j = 0; j <= K; j++) for (let i = 0; i <= K; i++) { const lon = ((x + i / K) / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + j / K)) / n))) * 180) / Math.PI, [u, v] = forward(lat, lon, crs), k = j * (K + 1) + i; gx[k] = t[0] * u + t[1] * v + t[2]; gy[k] = t[3] * u + t[4] * v + t[5]; a = Math.min(a, gx[k]); b = Math.min(b, gy[k]); p = Math.max(p, gx[k]); q = Math.max(q, gy[k]); }
    if (!(p > 0 && q > 0 && a < W && b < H)) return null;
    const l = levels[Math.max(0, Math.min(levels.length - 1, Math.round(Math.log2((p - a) / S))))], fx = l.w / W, fy = l.h / H, src = new Uint32Array(l.d.buffer), out = new Uint8ClampedArray(S * S * 4), o = new Uint32Array(out.buffer);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const u = ((i + 0.5) / S) * K, v = ((j + 0.5) / S) * K, iu = Math.floor(u), iv = Math.floor(v), f = u - iu, g = v - iv, k = iv * (K + 1) + iu, L = (A) => (A[k] * (1 - f) + A[k + 1] * f) * (1 - g) + (A[k + K + 1] * (1 - f) + A[k + K + 2] * f) * g, px = Math.floor(L(gx) * fx), py = Math.floor(L(gy) * fy); if (px >= 0 && py >= 0 && px < l.w && py < l.h) o[j * S + i] = src[py * l.w + px]; }
    return out;
  }
  const mid = toMap(W / 2, H / 2), side = toMap(W / 2 + 1, H / 2), mpp = Math.hypot((side.lat - mid.lat) * 111320, (side.lon - mid.lon) * 111320 * Math.cos((mid.lat * Math.PI) / 180));
  return { crs, w: W, h: H, bounds, max: Math.min(22, Math.max(1, Math.ceil(Math.log2((156543 * Math.cos((mid.lat * Math.PI) / 180)) / mpp)))), tile, made, datum: meta.datum, page: meta.page, pages: meta.pages, mpp };
}
