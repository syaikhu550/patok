// Berkas proyek: penampil DXF, MBTiles, dan GeoTIFF, serta lapisannya di peta.
import * as geo from './geo.js';
import * as io from './io.js';
import * as store from './store.js';
import { decodeDxf, parseDxf, render, snap, UNITS } from './dxf.js';
import { openMbtiles } from './mbtiles.js';
import { openGeotiff } from './raster.js';
import { openGeopdf } from './geopdf.js';

const TYPE = { dxf: 'DXF', mbtiles: 'MBTiles', geotiff: 'GeoTIFF', geopdf: 'GeoPDF' };
const SNAP = { ujung: 'Ujung', pusat: 'Pusat', titik: 'Titik', tengah: 'Tengah', garis: 'Pada garis' };

export function initPlans(ctx) {
  const { $, L, map, esc, nf, sheet, ask, toast, pickFile } = ctx;
  let files = [], view = null, token = 0;
  const opened = new Map(), layers = new Map(); // id -> hasil baca, id -> lapisan Leaflet
  const size = (n) => (n >= 1e9 ? `${nf(n / 1e9, 2)} GB` : n >= 1e6 ? `${nf(n / 1e6, 1)} MB` : `${nf(n / 1e3, 0)} KB`);
  const dist = (m) => (m >= 1000 ? `${nf(m / 1000, 3)} km` : `${nf(m, 3)} m`);
  const crsOf = (f) => f.crs || io.jobCrs(ctx.job);
  const paint = () => new Promise((r) => setTimeout(r, 30)); // beri waktu pesan tampil

  async function dxfOf(f) {
    if (!opened.has(f.id)) opened.set(f.id, parseDxf(decodeDxf(new Uint8Array(await f.blob.arrayBuffer())), f.unit));
    return opened.get(f.id);
  }

  // ---------- Posisi DXF di bumi ----------
  // Tolak gambar berkoordinat lokal supaya tidak muncul di tempat yang salah
  function placeable(d, crs) {
    if (!crs) return 'Pilih sistem koordinat gambar dulu.';
    const p = geo.unproject((d.box[0] + d.box[2]) / 2, (d.box[1] + d.box[3]) / 2, crs), par = geo.crsParams(crs), dl = Math.abs(geo.normLon(p.lon - par.lon0));
    if (par.local) return io.checkEN((d.box[0] + d.box[2]) / 2, (d.box[1] + d.box[3]) / 2, crs) ? `Gambar jauh dari titik kalibrasi ${par.local.name}. Periksa satuan dan sistem koordinatnya.` : null;
    const lim = crs.startsWith('tm3') ? 4 : 6, wide = Math.max(d.box[2] - d.box[0], d.box[3] - d.box[1]);
    if (!(Math.abs(p.lat) < 84) || dl > lim || d.box[2] < 1000 || wide > 1e6) return `Koordinat gambar tidak cocok dengan ${geo.crsName(crs)}. Mungkin gambarnya memakai koordinat lokal, atau zona dan satuannya berbeda.`;
    return null;
  }
  function toMercator(d, crs) {
    if (d.mapCrs === crs) return;
    for (const p of d.prims) {
      const m = new Float64Array(p.pts.length), b = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < m.length; i += 3) {
        const q = geo.unproject(p.pts[i], p.pts[i + 1], crs), x = (q.lon + 180) / 360, y = 0.5 - Math.asinh(Math.tan((q.lat * Math.PI) / 180)) / (2 * Math.PI);
        m[i] = x; m[i + 1] = y; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
      }
      p.map = m; p.mbox = b;
    }
    d.mapCrs = crs;
  }
  map.createPane('dxf').style.cssText = 'z-index:350;pointer-events:none';
  const DxfLayer = L.Layer.extend({
    initialize(d, hidden) { this.d = d; this.hidden = hidden; },
    onAdd() { this.c = L.DomUtil.create('canvas', '', map.getPane('dxf')); this.c.style.position = 'absolute'; map.on('moveend resize', this.draw, this); map.on('zoomstart', this.hide, this); this.draw(); },
    onRemove() { this.c.remove(); map.off('moveend resize', this.draw, this); map.off('zoomstart', this.hide, this); },
    hide() { this.c.style.visibility = 'hidden'; },
    draw() {
      const s = map.getSize(), pad = 80, W = s.x + 2 * pad, H = s.y + 2 * pad, r = Math.min(2, window.devicePixelRatio || 1), tl = map.containerPointToLayerPoint([-pad, -pad]), o = map.getPixelOrigin(), S = 256 * 2 ** map.getZoom();
      this.c.width = W * r; this.c.height = H * r; this.c.style.width = `${W}px`; this.c.style.height = `${H}px`; this.c.style.visibility = ''; L.DomUtil.setPosition(this.c, tl);
      const g = this.c.getContext('2d'); g.scale(r, r); render(g, this.d, this.hidden, { sx: S, sy: S, ox: -o.x - tl.x, oy: -o.y - tl.y }, W, H, 'map');
    },
  });

  // ---------- Tile dari berkas ----------
  const FileTiles = L.GridLayer.extend({
    createTile(c, done) {
      const el = document.createElement('canvas'); el.width = el.height = 256;
      this.options.read(c).then((put) => { put?.(el.getContext('2d')); done(null, el); }, (e) => { console.error(e); done(e, el); });
      return el;
    },
  });
  // Batasi pembacaan bersamaan supaya memori ponsel tidak penuh
  function limiter(n) { let busy = 0; const q = []; const next = () => { if (busy >= n || !q.length) return; busy++; const [fn, res, rej] = q.pop(); fn().then(res, rej).finally(() => { busy--; next(); }); }; return (fn) => new Promise((res, rej) => { q.push([fn, res, rej]); next(); }); }
  const box = (b) => L.latLngBounds([b[1], b[0]], [b[3], b[2]]);
  async function rasterOf(f, progress) {
    if (opened.has(f.id)) return opened.get(f.id);
    const r = f.kind === 'mbtiles' ? await openMbtiles(f.blob) : f.kind === 'geopdf' ? await openGeopdf(f.blob, { overview: f.overview }) : await openGeotiff(f.blob, { crs: f.crs, overview: f.overview }, progress);
    if (!r.needCrs) { opened.set(f.id, r); if (r.made) { f.overview = r.made; r.made = null; } }
    return r;
  }
  async function addLayer(f) {
    if (layers.has(f.id)) return;
    let l;
    if (f.kind === 'dxf') { const d = await dxfOf(f), crs = crsOf(f), why = placeable(d, crs); if (why) throw new Error(why); toMercator(d, crs); l = new DxfLayer(d, new Set(f.hidden)); }
    else {
      const r = await rasterOf(f), run = limiter(3); if (r.needCrs) throw new Error('Sistem koordinat TIFF belum dipilih');
      const base = { maxZoom: 22, bounds: box(r.bounds), zIndex: f.kind === 'mbtiles' ? 5 : 6, attribution: '' };
      l = f.kind === 'mbtiles'
        ? new FileTiles({ ...base, minNativeZoom: r.min, maxNativeZoom: r.max, minZoom: Math.max(0, r.min - 2), read: (c) => run(async () => { const b = await r.tile(c.z, c.x, 2 ** c.z - 1 - c.y); if (!b) return null; const im = await createImageBitmap(new Blob([b])); return (g) => { g.drawImage(im, 0, 0, 256, 256); im.close(); }; }) })
        : new FileTiles({ ...base, maxNativeZoom: r.max, read: (c) => run(async () => { const d = await r.tile(c.z, c.x, c.y); return d && ((g) => g.putImageData(new ImageData(d, 256, 256), 0, 0)); }) });
    }
    if (files.includes(f) && f.on && !layers.has(f.id)) { layers.set(f.id, l); l.addTo(map); }
  }
  const dropLayer = (f) => { layers.get(f.id)?.remove(); layers.delete(f.id); };
  async function setOn(f, on) {
    f.on = on; if (!on) dropLayer(f); else try { await addLayer(f); } catch (e) { f.on = false; throw e; }
    await store.saveFile(f);
  }
  const bounds = async (f) => { if (f.kind !== 'dxf') return box((await rasterOf(f)).bounds); const d = await dxfOf(f), c = crsOf(f), p = [[0, 1], [2, 1], [2, 3], [0, 3]].map(([i, j]) => geo.unproject(d.box[i], d.box[j], c)); return L.latLngBounds(p.map((q) => [q.lat, q.lon])); };
  async function showOnMap(f) {
    try { toast('Menyiapkan peta…'); await paint(); await setOn(f, true); const b = await bounds(f); ctx.goBounds(b); toast(`${f.name} tampil di peta`); } catch (e) { console.error(e); toast(e.message); }
  }

  // ---------- Impor ----------
  async function add(kind) {
    const f = await pickFile(kind === 'dxf' ? '.dxf' : '.mbtiles,.tif,.tiff,.pdf,image/tiff,application/pdf'); if (!f) return;
    const k = kind === 'dxf' ? 'dxf' : /\.mbtiles$/i.test(f.name) ? 'mbtiles' : /\.tiff?$/i.test(f.name) ? 'geotiff' : /\.pdf$/i.test(f.name) ? 'geopdf' : null;
    if (!k) { toast('Pilih berkas .mbtiles, .tif, atau GeoPDF'); return; }
    const job = ctx.job, rec = { id: store.uid(), jobId: job.id, kind: k, name: f.name, size: f.size, blob: f, t: Date.now(), crs: null, on: false, hidden: [], unit: null };
    try {
      toast('Membaca berkas…'); await paint();
      if (k === 'dxf') { const d = await dxfOf(rec); rec.unit = d.unit; rec.hidden = d.layers.filter((l) => l.off).map((l) => l.name); }
      else {
        const prog = (p) => toast(`Menyiapkan citra… ${Math.round(p * 100)}%`); let r = await rasterOf(rec, prog);
        if (r.needCrs) {
          if (await sheet(`<h2>Sistem koordinat TIFF</h2><p>${r.epsg ? `EPSG:${r.epsg} tidak dikenal aplikasi ini.` : 'Berkas tidak mencantumkan sistem koordinat.'} Pilih yang sesuai.</p><label class="field">Sistem koordinat<select id="g-crs">${ctx.crsOptions}</select></label><div class="row"><button value="">Batal</button><button class="primary" value="ok">Pakai</button></div>`, () => { $('g-crs').value = io.jobCrs(job) || 'utm:48:S'; }) !== 'ok') return;
          rec.crs = $('g-crs').value; r = await rasterOf(rec, prog);
        }
        if (r.datum && await sheet(`<h2>Datum ${esc(r.datum)}</h2><p>Peta ini tidak memakai WGS84 atau DGN95. Di aplikasi ini posisinya bisa bergeser puluhan sampai ratusan meter.</p><div class="row"><button value="">Batal</button><button class="primary" value="ok">Tetap pakai</button></div>`) !== 'ok') { opened.delete(rec.id); return; }
      }
      const q = await navigator.storage?.estimate?.(); if (q?.quota && q.quota - q.usage < f.size * 1.05) throw new Error(`Ruang penyimpanan tidak cukup untuk ${size(f.size)}`);
      toast('Menyimpan berkas…'); await store.saveFile(rec);
    } catch (e) { console.error(e); opened.delete(rec.id); toast(e.name === 'QuotaExceededError' ? 'Ruang penyimpanan tidak cukup' : e.message); return; }
    if (ctx.job !== job) return;
    files.unshift(rec); toast(`${rec.name} tersimpan`); navigator.storage?.persist?.();
    if (k === 'dxf') viewer(rec); else { list(view); await showOnMap(rec); }
  }

  function list(kind) {
    view = kind; const mine = files.filter((f) => (kind === 'dxf') === (f.kind === 'dxf'));
    $('u-body').innerHTML = `<button id="g-add" class="primary">${kind === 'dxf' ? 'Buka DXF' : 'Tambah peta offline'}</button>${mine.map((f, i) => `<button class="item" data-i="${i}"><span><b>${esc(f.name)}</b><small>${TYPE[f.kind]} · ${size(f.size)}</small></span><em>${f.on ? 'Di peta' : ''}</em></button>`).join('') || `<p>${kind === 'dxf' ? 'Belum ada gambar di Job ini. Berkas DWG perlu disimpan sebagai DXF dulu.' : 'Belum ada peta offline di Job ini. Bisa memakai MBTiles, GeoTIFF, atau GeoPDF.'}</p>`}<p class="fine">Berkas ini tidak ikut di cadangan Job, jadi simpan berkas aslinya.</p>`;
    $('g-add').onclick = () => add(kind);
    $('u-body').querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { const f = mine[b.dataset.i]; if (f.kind === 'dxf') viewer(f); else rasterSheet(f); }; });
  }
  async function remove(f) { if (!await ask(`Hapus ${f.name}?`, 'Berkas dihapus dari aplikasi. Berkas asli di perangkat Anda tidak berubah.', 'Hapus')) return false; dropLayer(f); opened.delete(f.id); await store.deleteFile(f.id); files = files.filter((x) => x !== f); return true; }
  async function rasterSheet(f) {
    let info = ''; try { const r = await rasterOf(f); info = f.kind === 'mbtiles' ? `Zoom ${r.min}–${r.max}` : `${r.w} × ${r.h} piksel · ${r.crs === 'geo' ? 'Lintang/Bujur' : r.crs === 'merc' ? 'Web Mercator' : geo.crsName(r.crs)}${f.kind === 'geopdf' ? ` · halaman ${r.page + 1} dari ${r.pages} · ${nf(r.mpp, 2)} m/piksel${r.datum ? ` · datum ${r.datum}` : ''}` : r.sample ? ' · data elevasi' : ''}`; } catch (e) { info = e.message; }
    const r = await sheet(`<h2>${esc(f.name)}</h2><p>${TYPE[f.kind]} · ${size(f.size)}<br>${esc(info)}</p><div class="row"><button class="primary" value="map">Lihat di peta</button>${f.on ? '<button value="off">Sembunyikan dari peta</button>' : ''}<button value="del">Hapus</button><button value="">Tutup</button></div>`);
    if (r === 'map') return showOnMap(f); if (r === 'off') await setOn(f, false); if (r === 'del') await remove(f);
    if (view) list('raster');
  }

  // ---------- Penampil DXF ----------
  let V = null;
  async function viewer(f) {
    let d; try { toast('Membaca gambar…'); await paint(); d = await dxfOf(f); } catch (e) { console.error(e); toast(e.message); return; }
    if (!$('u-body')) return;
    $('u-view').insertAdjacentHTML('beforeend', `<div class="viewer" id="dv"><div class="vtop"><button id="dv-x">‹ Tutup</button><b>${esc(f.name)}</b><button id="dv-set">Atur</button></div><div class="vbox"><canvas id="dv-c" aria-label="Gambar DXF"></canvas><button id="dv-fit" aria-label="Tampilkan seluruh gambar"><svg><use href="#i-fit"/></svg></button></div>
      <div class="vinfo"><p id="dv-i"></p><div class="row" id="dv-a"></div></div><div class="row vbar"><button id="dv-l">Layer</button><button id="dv-q">Cari teks</button><button id="dv-m" aria-pressed="false">Ukur</button><button id="dv-p">Di peta</button></div></div>`);
    const c = $('dv-c'), v = { f, d, hidden: new Set(f.hidden), k: 1, cx: 0, cy: 0, pick: null, meas: null, raf: 0 }; V = v;
    const W = () => c.clientWidth, H = () => c.clientHeight, tf = () => ({ sx: v.k, sy: -v.k, ox: W() / 2 - v.cx * v.k, oy: H() / 2 + v.cy * v.k });
    const draw = () => { if (!v.raf) v.raf = requestAnimationFrame(() => { v.raf = 0; if (V === v) now(); }); };
    function now() {
      const r = Math.min(2, devicePixelRatio || 1), w = W(), h = H(); if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
      const g = c.getContext('2d'), t = tf(), X = (p) => [p.x * t.sx + t.ox, p.y * t.sy + t.oy]; g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); render(g, d, v.hidden, t, w, h);
      if (v.meas?.length) { g.strokeStyle = g.fillStyle = '#c4005f'; g.lineWidth = 3; g.beginPath(); v.meas.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...X(p))); g.stroke(); v.meas.forEach((p) => { g.beginPath(); g.arc(...X(p), 5, 0, 7); g.fill(); }); }
      if (v.pick) { g.strokeStyle = '#c4005f'; g.lineWidth = 2.5; const [x, y] = X(v.pick); g.strokeRect(x - 8, y - 8, 16, 16); g.beginPath(); g.moveTo(x - 14, y); g.lineTo(x + 14, y); g.moveTo(x, y - 14); g.lineTo(x, y + 14); g.stroke(); }
      const crs = crsOf(f); if (ctx.fix && crs && !placeable(d, crs)) { const q = geo.project(ctx.fix.lat, ctx.fix.lon, crs), [x, y] = X({ x: q.e, y: q.n }); g.fillStyle = '#0a5fd6'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); g.stroke(); }
    }
    const fit = () => { const b = d.box; v.cx = (b[0] + b[2]) / 2; v.cy = (b[1] + b[3]) / 2; v.k = Math.min(W() / Math.max(b[2] - b[0], 0.01), H() / Math.max(b[3] - b[1], 0.01)) * 0.92; draw(); };
    v.draw = draw; v.zoomTo = (x, y, k) => { v.cx = x; v.cy = y; v.k = k; draw(); };
    const zoom = (x, y, s) => { const t = tf(), wx = (x - t.ox) / t.sx, wy = (y - t.oy) / t.sy; v.k = Math.min(1e5, Math.max(1e-6, v.k * s)); v.cx = wx - (x - W() / 2) / v.k; v.cy = wy + (y - H() / 2) / v.k; draw(); };
    const coord = (p) => `E ${nf(p.x, 3)} &nbsp; N ${nf(p.y, 3)}${p.z ? ` &nbsp; Z ${nf(p.z, 3)}` : ''}`;
    function info() {
      const acts = [];
      if (v.meas) {
        const m = v.meas; let len = 0; for (let i = 1; i < m.length; i++) len += Math.hypot(m[i].x - m[i - 1].x, m[i].y - m[i - 1].y);
        let s = m.length ? `${m.length} titik · total ${dist(len)}` : 'Ketuk gambar untuk mulai mengukur.';
        if (m.length > 1) { const a = m.at(-2), b = m.at(-1); s += `<br>Ruas akhir ${dist(Math.hypot(b.x - a.x, b.y - a.y))} · azimut ${nf(((Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI + 360) % 360, 3)}°`; }
        if (m.length > 2) { const o = m[0]; let A = 0; m.forEach((p, i) => { const q = m[(i + 1) % m.length]; A += (p.x - o.x) * (q.y - o.y) - (q.x - o.x) * (p.y - o.y); }); s += `<br>Luas bila ditutup ${nf(Math.abs(A) / 2, 2)} m²`; }
        $('dv-i').innerHTML = s; if (m.length) acts.push(['Urungkan', () => { m.pop(); info(); draw(); }], ['Ulangi', () => { v.meas = []; info(); draw(); }]);
      } else if (v.pick) {
        $('dv-i').innerHTML = `${v.pick.type ? `${SNAP[v.pick.type]} · ${esc(v.pick.layer)}` : 'Bebas (tanpa snap)'}<br>${coord(v.pick)}`; acts.push(['Simpan ke Job', savePick]);
      } else { const sk = Object.entries(d.skipped); $('dv-i').innerHTML = `Ketuk gambar untuk membaca koordinat.${d.full ? '<br>Gambar terlalu besar; hanya sebagian yang tampil.' : ''}${d.cut ? '<br>Berkas terpotong; isinya mungkin tidak lengkap.' : ''}${sk.length ? `<br>Tidak ditampilkan: ${sk.map(([n, k]) => `${k} ${esc(n)}`).join(', ')}` : ''}`; }
      $('dv-a').replaceChildren(...acts.map(([n, fn]) => { const b = document.createElement('button'); b.textContent = n; b.onclick = fn; return b; }));
    }
    async function savePick() {
      const p = v.pick, crs = crsOf(f), why = placeable(d, crs); if (why) { toast(why); return; }
      const q = geo.unproject(p.x, p.y, crs); await ctx.savePoint({ lat: q.lat, lon: q.lon, h: p.z || null });
    }
    // Geser, cubit, roda tetikus, dan ketuk
    const ptr = new Map(), xy = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }; let moved = 0;
    c.onpointerdown = (e) => { try { c.setPointerCapture(e.pointerId); } catch { /* pointer sudah lepas */ } ptr.set(e.pointerId, xy(e)); moved = ptr.size > 1 ? 99 : 0; };
    c.onpointermove = (e) => {
      const o = ptr.get(e.pointerId); if (!o) return; const n = xy(e);
      if (ptr.size === 1) { moved += Math.hypot(n[0] - o[0], n[1] - o[1]); if (moved > 8) { v.cx -= (n[0] - o[0]) / v.k; v.cy += (n[1] - o[1]) / v.k; draw(); } } else {
        const q = [...ptr.entries()].find(([k]) => k !== e.pointerId)[1], a = Math.hypot(o[0] - q[0], o[1] - q[1]), b = Math.hypot(n[0] - q[0], n[1] - q[1]);
        v.cx -= (n[0] - o[0]) / 2 / v.k; v.cy += (n[1] - o[1]) / 2 / v.k; if (a > 5 && b > 5) zoom((n[0] + q[0]) / 2, (n[1] + q[1]) / 2, b / a);
      }
      ptr.set(e.pointerId, n);
    };
    c.onpointercancel = (e) => ptr.delete(e.pointerId);
    c.onpointerup = (e) => {
      if (!ptr.delete(e.pointerId) || moved > 8 || ptr.size) return;
      const t = tf(), [px, py] = xy(e), x = (px - t.ox) / t.sx, y = (py - t.oy) / t.sy, p = snap(d, v.hidden, x, y, 22 / v.k) || { x, y, z: 0 };
      if (v.meas) v.meas.push(p); v.pick = p; info(); draw();
    };
    c.onwheel = (e) => { e.preventDefault(); zoom(...xy(e), Math.exp(-e.deltaY * 0.0015)); };
    const ro = new ResizeObserver(draw); ro.observe(c); ctx.waiters.add(draw);
    v.close = () => { V = null; ro.disconnect(); ctx.waiters.delete(draw); $('dv')?.remove(); };
    $('dv-x').onclick = () => { v.close(); list('dxf'); }; $('dv-fit').onclick = fit;
    $('dv-m').onclick = () => { v.meas = v.meas ? null : []; v.pick = null; $('dv-m').setAttribute('aria-pressed', String(!!v.meas)); $('dv-m').classList.toggle('primary', !!v.meas); info(); draw(); };
    $('dv-p').onclick = async () => { const crs = crsOf(f), why = placeable(d, crs); if (why) { await settings(); return; } v.close(); list('dxf'); await showOnMap(f); };
    const refresh = async () => { f.hidden = [...v.hidden]; await store.saveFile(f); if (layers.has(f.id)) { dropLayer(f); await addLayer(f).catch((e) => toast(e.message)); } draw(); };
    $('dv-l').onclick = async () => {
      await sheet(`<h2>Layer</h2><div class="row"><button type="button" id="ly-a">Tampilkan semua</button><button type="button" id="ly-n">Sembunyikan semua</button></div>${d.layers.map((l, i) => `<label class="tick"><input type="checkbox" data-i="${i}" ${v.hidden.has(l.name) ? '' : 'checked'}><i style="background:${l.css}"></i><span>${esc(l.name)} <small>${l.count}</small></span></label>`).join('')}<div class="row"><button class="primary" value="">Selesai</button></div>`, (dl) => {
        const set = (i, on) => { v.hidden[on ? 'delete' : 'add'](d.layers[i].name); draw(); }, bx = [...dl.querySelectorAll('[data-i]')];
        bx.forEach((b) => { b.onchange = () => set(b.dataset.i, b.checked); }); $('ly-a').onclick = () => bx.forEach((b) => { b.checked = true; set(b.dataset.i, true); }); $('ly-n').onclick = () => bx.forEach((b) => { b.checked = false; set(b.dataset.i, false); });
      }); v.pick = null; info(); await refresh();
    };
    $('dv-q').onclick = async () => {
      const all = d.prims.filter((p) => p.kind === 'text' && !v.hidden.has(p.layer)); if (!all.length) { toast('Tidak ada teks di layer yang tampil'); return; }
      const items = (q) => { const m = all.map((p, i) => [p, i]).filter(([p]) => p.text.toLowerCase().includes(q)); return m.slice(0, 100).map(([p, i]) => `<button class="item" value="${i}"><span><b>${esc(p.text)}</b><small>${esc(p.layer)}</small></span></button>`).join('') + (m.length > 100 ? `<p>100 dari ${m.length} hasil. Persempit pencarian.</p>` : m.length ? '' : '<p>Tidak ditemukan.</p>'); };
      const r = await sheet(`<h2>Cari teks</h2><label class="field">Teks<input id="tx-q" type="search"></label><div id="tx-l">${items('')}</div><div class="row"><button value="">Batal</button></div>`, () => { $('tx-q').oninput = (e) => { $('tx-l').innerHTML = items(e.target.value.toLowerCase()); }; });
      if (r !== '') { const p = all[+r], h = Math.hypot(p.pts[3] - p.pts[0], p.pts[4] - p.pts[1]); v.pick = { x: p.pts[0], y: p.pts[1], z: p.pts[2], type: 'titik', layer: p.layer }; v.zoomTo(p.pts[0], p.pts[1], 22 / h); info(); }
    };
    async function settings() {
      const cur = crsOf(f), why = placeable(d, cur);
      const r = await sheet(`<h2>Atur gambar</h2>${why ? `<p class="err">${esc(why)}</p>` : ''}<label class="field">Satuan gambar<select id="st-u">${Object.entries(UNITS).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label class="field">Sistem koordinat<select id="st-c"><option value="">Sama dengan Job${io.jobCrs(ctx.job) ? ` (${geo.crsName(io.jobCrs(ctx.job))})` : ''}</option>${ctx.crsOptions}</select></label><p>Lebar ${dist(d.box[2] - d.box[0])}, tinggi ${dist(d.box[3] - d.box[1])}. Bila tidak wajar, ganti satuannya.</p><div class="row"><button value="">Batal</button><button value="del">Hapus berkas</button><button class="primary" value="ok">Terapkan</button></div>`, () => { $('st-u').value = d.unit; $('st-c').value = f.crs || ''; });
      if (r === 'del') { if (await remove(f)) { v.close(); list('dxf'); } return; }
      if (r !== 'ok') return;
      const was = f.on; f.unit = +$('st-u').value; f.crs = $('st-c').value || null; dropLayer(f); opened.delete(f.id);
      if (was) await setOn(f, true).catch((e) => toast(e.message)); await store.saveFile(f); v.close(); await viewer(f);
    }
    $('dv-set').onclick = settings; info(); fit(); $('toast').classList.remove('show');
  }

  return {
    async load() {
      V?.close(); layers.forEach((l) => l.remove()); layers.clear(); opened.clear(); view = null; const my = ++token;
      files = await store.jobFiles(ctx.job.id).catch((e) => { console.error(e); return []; });
      (async () => { for (const f of files.filter((x) => x.on)) { if (my !== token) return; try { await addLayer(f); } catch (e) { console.error(e); toast(`${f.name}: ${e.message}`); } } })();
    },
    dxfView: () => list('dxf'), rasterView: () => list('raster'), leave() { V?.close(); view = null; },
    count: (dxf) => files.filter((f) => (f.kind === 'dxf') === dxf).length,
    get files() { return files; }, setOn, rasterOf,
    // Kalibrasi ulang grid lokal: berkas yang memakai kode lama ikut pindah
    async swapCrs(was, now) { for (const f of files) if (f.crs === was) { f.crs = now; dropLayer(f); opened.delete(f.id); await store.saveFile(f); if (f.on) await addLayer(f).catch((e) => toast(e.message)); } },
  };
}
