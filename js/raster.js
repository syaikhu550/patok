// GeoTIFF: baca jendela seperlunya, lalu proyeksikan ke tile peta.
import { project, unproject, TM3_ZONES } from './geo.js';
let lib;
export const loadLib = () => { lib ??= new Promise((res, rej) => { if (globalThis.GeoTIFF) return res(globalThis.GeoTIFF); const s = document.createElement('script'); s.src = new URL('../vendor/geotiff/geotiff.js', import.meta.url); s.onload = () => res(globalThis.GeoTIFF); s.onerror = () => { lib = null; rej(new Error('Pustaka GeoTIFF gagal dimuat')); }; document.head.append(s); }); return lib; };
const OVERVIEW = 3072;

export function crsFromEpsg(c) {
  if (c >= 32601 && c <= 32660) return `utm:${c - 32600}:N`;
  if (c >= 32701 && c <= 32760) return `utm:${c - 32700}:S`;
  if (c >= 23866 && c <= 23872) return `utm:${c - 23820}:N`; // DGN95 / UTM 46N–52N
  if (c >= 23877 && c <= 23884) return `utm:${c - 23830}:S`; // DGN95 / UTM 47S–54S
  const t = TM3_ZONES.find((z) => z.epsg === c); if (t) return `tm3:${t.zone}`;
  if (c === 3857) return 'merc'; if ([4326, 4755, 9470].includes(c)) return 'geo';
  return null;
}
const M = 20037508.342789244;
const fwd = (lat, lon, crs) => { if (crs === 'geo') return [lon, lat]; if (crs === 'merc') return [(lon / 180) * M, (Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * M]; const q = project(lat, lon, crs); return [q.e, q.n]; };
const inv = (x, y, crs) => { if (crs === 'geo') return { lat: y, lon: x }; if (crs === 'merc') return { lat: (Math.atan(Math.sinh((y / M) * Math.PI)) * 180) / Math.PI, lon: (x / M) * 180 }; return unproject(x, y, crs); };

// Sumber baca dengan penyangga: TIFF sering tersusun dari ribuan potongan kecil
function buffered(blob, SIZE = 1 << 20, KEEP = 24) {
  const cache = new Map(), read = (a, b) => blob.slice(a, b).arrayBuffer();
  const chunk = (i) => { let p = cache.get(i); if (p) cache.delete(i); else p = read(i * SIZE, (i + 1) * SIZE); cache.set(i, p); if (cache.size > KEEP) cache.delete(cache.keys().next().value); return p; };
  const fetchSlice = async ({ offset, length }) => {
    const end = Math.min(blob.size, offset + length), i = Math.floor(offset / SIZE), j = Math.floor((end - 1) / SIZE);
    if (end <= offset || j - i > 4) return read(offset, end);
    if (i === j) return (await chunk(i)).slice(offset - i * SIZE, end - i * SIZE);
    const out = new Uint8Array(end - offset), parts = await Promise.all(Array.from({ length: j - i + 1 }, (_, k) => chunk(i + k)));
    parts.forEach((b, k) => { const at = (i + k) * SIZE, from = Math.max(offset, at); out.set(new Uint8Array(b, from - at, Math.min(end, at + b.byteLength) - from), from - offset); });
    return out.buffer;
  };
  return { fetchSlice, fetch: (list) => Promise.all(list.map(fetchSlice)), get fileSize() { return blob.size; }, async close() {} };
}

// opt: {crs, overview: {blob, range}}; progress(0..1) saat membuat pratinjau pertama kali
export async function openGeotiff(blob, opt = {}, progress) {
  const G = await loadLib(); let tif; try { tif = await G.GeoTIFF.fromSource(buffered(blob)); } catch { throw new Error('Berkas GeoTIFF tidak terbaca'); }
  const im = await tif.getImage(0), W = im.getWidth(), H = im.getHeight(), tag = async (i, n) => (i.fileDirectory.hasTag(n) ? i.fileDirectory.loadValue(n) : undefined), get = (n) => tag(im, n);
  const keys = im.getGeoKeys() || {}, epsg = keys.ProjectedCSTypeGeoKey || keys.GeographicTypeGeoKey || null, crs = opt.crs || crsFromEpsg(epsg);
  const mt = await get('ModelTransformation'), tp = await get('ModelTiepoint'), ps = await get('ModelPixelScale'); let g;
  if (mt) g = [mt[0], mt[1], mt[3], mt[4], mt[5], mt[7]]; else if (tp && ps) g = [ps[0], 0, tp[3] - tp[0] * ps[0], 0, -ps[1], tp[4] + tp[1] * ps[1]]; else throw new Error('TIFF ini tidak punya posisi (georeferensi)');
  if (keys.GTRasterTypeGeoKey === 2) { g[2] -= (g[0] + g[1]) / 2; g[5] -= (g[3] + g[4]) / 2; } // acuan di tengah piksel
  if (!crs) return { needCrs: true, epsg };
  const photo = await get('PhotometricInterpretation'), bps = await get('BitsPerSample'), bits = bps?.[0] ?? 1, spp = im.getSamplesPerPixel(), extra = await get('ExtraSamples');
  const cmap = photo === 3 ? await get('ColorMap') : null, noData = im.getGDALNoData?.() ?? null;
  const alpha = spp === 4 && photo !== 5 && (extra?.[0] === 1 || extra?.[0] === 2) ? 3 : spp === 2 && extra?.[0] ? 1 : -1, color = (photo === 2 || photo === 6) && spp >= 3;
  if (photo === 5) throw new Error('TIFF CMYK belum didukung. Simpan sebagai RGB.');

  // Tingkat resolusi: gambar penuh + overview di dalam berkas
  const levels = [{ im, w: W, h: H }], count = await tif.getImageCount();
  for (let i = 1; i < count; i++) { const o = await tif.getImage(i), w = o.getWidth(), h = o.getHeight(), t = (await tag(o, 'NewSubfileType')) ?? 0; if (w < W && !(t & 4) && Math.abs(w / h / (W / H) - 1) < 0.05) levels.push({ im: o, w, h }); }
  levels.sort((a, b) => b.w - a.w);

  let range = opt.overview?.range || null;
  async function raw(l, x0, y0, x1, y1, w = x1 - x0, h = y1 - y0) {
    if (photo === 6) return { d: await l.im.readRGB({ window: [x0, y0, x1, y1], width: w, height: h, interleave: true }), n: 3 };
    return { d: await l.im.readRasters({ window: [x0, y0, x1, y1], width: w, height: h, interleave: true }), n: spp };
  }
  const isNo = (v) => Number.isNaN(v) || (noData !== null && (v === noData || Math.abs(v - noData) <= Math.abs(noData) * 1e-7));
  function rgba({ d, n }, out) {
    const px = out.length / 4, scale = range && range[1] > range[0] ? 255 / (range[1] - range[0]) : 1, lo = range ? range[0] : 0, conv = bits === 8 ? (v) => v : (v) => (v - lo) * scale;
    for (let i = 0; i < px; i++) {
      const s = i * n, o = i * 4; let a = alpha > 0 ? (bits === 8 ? d[s + alpha] : d[s + alpha] ? 255 : 0) : 255;
      if (cmap) { const c = d[s], k = cmap.length / 3; out[o] = cmap[c] >> 8; out[o + 1] = cmap[c + k] >> 8; out[o + 2] = cmap[c + 2 * k] >> 8; if (isNo(c)) a = 0; }
      else if (color) { out[o] = conv(d[s]); out[o + 1] = conv(d[s + 1]); out[o + 2] = conv(d[s + 2]); if (noData !== null && isNo(d[s]) && isNo(d[s + 1]) && isNo(d[s + 2])) a = 0; }
      else { const v = d[s]; if (isNo(v)) a = 0; else { let q = bits === 1 ? v * 255 : conv(v); if (photo === 0) q = 255 - q; out[o] = out[o + 1] = out[o + 2] = q; } }
      out[o + 3] = a;
    }
    return out;
  }

  // Berkas tanpa overview: baca sekali per lajur, simpan pratinjau kecil untuk zoom jauh
  let ov = null, made = null; const small = levels.at(-1), wantRange = bits !== 8 && bits !== 1 && !range;
  if (opt.overview) { const b = await createImageBitmap(opt.overview.blob); ov = { w: b.width, h: b.height, data: pixels(b) }; b.close(); }
  else if (Math.max(small.w, small.h) > OVERVIEW || wantRange) {
    const k = Math.min(1, OVERVIEW / Math.max(small.w, small.h)), w = Math.max(1, Math.round(small.w * k)), h = Math.max(1, Math.round(small.h * k)), rows = [], step = Math.max(1, Math.round(h / Math.ceil((small.h * small.w) / 8e6)));
    for (let y = 0; y < h; y += step) { const n = Math.min(step, h - y); rows.push([y, n, await raw(small, 0, Math.floor((y / h) * small.h), small.w, Math.max(Math.floor((y / h) * small.h) + 1, Math.floor(((y + n) / h) * small.h)), w, n)]); progress?.((y + n) / h); }
    if (wantRange) { // regangkan 1–99 persen
      const s = []; for (const [, , r] of rows) { const jump = Math.max(r.n, Math.floor(r.d.length / r.n / 20000) * r.n); for (let i = 0; i < r.d.length; i += jump) if (!isNo(r.d[i]) && Number.isFinite(r.d[i])) s.push(r.d[i]); }
      s.sort((a, b) => a - b); range = s.length ? [s[Math.floor(s.length * 0.01)], s[Math.floor((s.length - 1) * 0.99)]] : [0, 1];
    }
    const data = new Uint8ClampedArray(w * h * 4); for (const [y, n, r] of rows) rgba(r, data.subarray(y * w * 4, (y + n) * w * 4));
    ov = { w, h, data }; const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
    made = { blob: await new Promise((r) => c.toBlob(r, 'image/png')), range };
  }
  const det = g[0] * g[4] - g[1] * g[3], toPx = (x, y) => { const a = x - g[2], b = y - g[5]; return [(a * g[4] - b * g[1]) / det, (b * g[0] - a * g[3]) / det]; };
  const cs = []; for (const [c, r] of [[0, 0], [W, 0], [W, H], [0, H], [W / 2, 0], [W / 2, H], [0, H / 2], [W, H / 2]]) cs.push(inv(g[0] * c + g[1] * r + g[2], g[3] * c + g[4] * r + g[5], crs));
  if (cs.some((p) => !(Math.abs(p.lat) <= 86 && Math.abs(p.lon) <= 180))) throw new Error('Posisi TIFF di luar peta. Periksa sistem koordinatnya.');
  const bounds = [Math.min(...cs.map((p) => p.lon)), Math.min(...cs.map((p) => p.lat)), Math.max(...cs.map((p) => p.lon)), Math.max(...cs.map((p) => p.lat))];

  // Tile RGBA S×S; null bila kosong. Koordinat dihitung di kisi 9×9 lalu diinterpolasi.
  async function tile(z, x, y, S = 256) {
    const n = 2 ** z, K = 8, gx = new Float64Array((K + 1) ** 2), gy = new Float64Array((K + 1) ** 2); let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (let j = 0; j <= K; j++) for (let i = 0; i <= K; i++) {
      const lon = ((x + i / K) / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + j / K)) / n))) * 180) / Math.PI, p = toPx(...fwd(lat, lon, crs)), q = j * (K + 1) + i;
      gx[q] = p[0]; gy[q] = p[1]; a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]);
    }
    if (!(c > 0 && d > 0 && a < W && b < H)) return null;
    const res = (c - a) / S; let l = levels[0]; for (const q of levels) if (W / q.w <= res * 1.01) l = q;
    const useOv = ov && (W / ov.w <= res * 1.01 || W / l.w < res / 6); if (useOv) l = ov;
    const fx = l.w / W, fy = l.h / H, x0 = Math.max(0, Math.floor(a * fx)), y0 = Math.max(0, Math.floor(b * fy)), x1 = Math.min(l.w, Math.ceil(c * fx) + 1), y1 = Math.min(l.h, Math.ceil(d * fy) + 1); if (x1 <= x0 || y1 <= y0) return null;
    let src, sw, ox = x0, oy = y0;
    if (useOv) { src = ov.data; sw = ov.w; ox = oy = 0; } else { sw = x1 - x0; src = rgba(await raw(l, x0, y0, x1, y1), new Uint8ClampedArray(sw * (y1 - y0) * 4)); }
    const s32 = new Uint32Array(src.buffer, src.byteOffset, src.length / 4), out = new Uint8ClampedArray(S * S * 4), o32 = new Uint32Array(out.buffer);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const u = ((i + 0.5) / S) * K, v = ((j + 0.5) / S) * K, iu = Math.floor(u), iv = Math.floor(v), p = u - iu, q = v - iv, k = iv * (K + 1) + iu;
      const L = (G2) => (G2[k] * (1 - p) + G2[k + 1] * p) * (1 - q) + (G2[k + K + 1] * (1 - p) + G2[k + K + 2] * p) * q;
      const px = Math.floor(L(gx) * fx), py = Math.floor(L(gy) * fy); if (px >= x0 && py >= y0 && px < x1 && py < y1) o32[j * S + i] = s32[(py - oy) * sw + px - ox];
    }
    return out;
  }
  // Nilai elevasi di titik-titik [{lat, lon}], interpolasi bilinear; null di luar data
  const dem = !color && !cmap && bits > 8 && photo !== 6;
  async function sample(pts) {
    const px = pts.map((p) => { const [x, y] = toPx(...fwd(p.lat, p.lon, crs)); return [x - 0.5, y - 0.5]; }), out = new Array(pts.length).fill(null);
    async function part(idx) {
      const use = idx.filter((i) => px[i][0] > -0.5 && px[i][1] > -0.5 && px[i][0] < W - 0.5 && px[i][1] < H - 0.5); if (!use.length) return;
      const lim = (v, m) => Math.max(0, Math.min(m, v)), x0 = lim(Math.floor(Math.min(...use.map((i) => px[i][0]))), W - 1), y0 = lim(Math.floor(Math.min(...use.map((i) => px[i][1]))), H - 1), x1 = lim(Math.floor(Math.max(...use.map((i) => px[i][0]))) + 1, W - 1), y1 = lim(Math.floor(Math.max(...use.map((i) => px[i][1]))) + 1, H - 1);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4e6 && use.length > 1) { const m = use.length >> 1; await part(use.slice(0, m)); await part(use.slice(m)); return; }
      const w = x1 - x0 + 1, { d } = await raw(levels[0], x0, y0, x1 + 1, y1 + 1), at = (x, y) => { const v = d[((lim(y, H - 1) - y0) * w + lim(x, W - 1) - x0) * spp]; return isNo(v) || !Number.isFinite(v) ? null : v; };
      for (const i of use) { const [x, y] = px[i], a = Math.floor(x), b = Math.floor(y), f = x - a, q = y - b, v = [at(a, b), at(a + 1, b), at(a, b + 1), at(a + 1, b + 1)]; if (v.every((k) => k !== null)) out[i] = (v[0] * (1 - f) + v[1] * f) * (1 - q) + (v[2] * (1 - f) + v[3] * f) * q; }
    }
    await part(pts.map((_, i) => i)); return out;
  }
  const mpp = Math.hypot(g[0], g[3]) * (crs === 'geo' ? 111320 : 1), max = Math.min(22, Math.max(1, Math.ceil(Math.log2(156543 * Math.cos((bounds[1] * Math.PI) / 180) / mpp))));
  return { crs, epsg, w: W, h: H, bounds, max, tile, made, mpp, sample: dem ? sample : null };
}
function pixels(b) { const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); return g.getImageData(0, 0, b.width, b.height).data; }
