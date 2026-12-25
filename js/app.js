import { initDevice } from './device.js';
import * as geo from './geo.js';
import * as io from './io.js';
import * as store from './store.js';
import { initTools } from './tools.js';
import { initPlans } from './plans.js';
import { initField } from './field.js';
import { initCanal } from './canalui.js';
import { initSurface } from './surfaceui.js';
import { connectSerial, connectBle } from './rtk.js';
import { QNAME } from './instruments.js';
import { icon } from './icons.js';

const $ = (id) => document.getElementById(id);
const L = window.L;
const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nf = (v, d = 1) => v.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
const dist = (m, d = 1) => (m >= 1000 ? `${nf(m / 1000, 2)} km` : `${nf(m, d)} m`);
const acc = (a) => (a < 1 ? nf(a, 3) : nf(a, 1)); // GPS ponsel satu desimal, RTK sampai milimeter
const area = (a) => (a >= 1e4 ? `${nf(a / 1e4, 3)} ha` : `${nf(a, 1)} m²`);

let jobs = [], job, fix = null;

// ---------- Umpan balik ----------
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}
// Buka dialog; selesai dengan nilai tombol yang ditekan, atau '' bila ditutup.
function sheet(html, setup) {
  const d = $('dlg');
  d.innerHTML = `<form method="dialog">${html}</form>`;
  d.returnValue = '';
  // Enter / "Go" di keyboard menekan tombol utama, bukan tombol pertama (Batal)
  d.firstChild.onkeydown = (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault(); d.querySelector('button.primary')?.click();
  };
  setup?.(d);
  d.showModal();
  return new Promise((res) => d.addEventListener('close', () => res(d.returnValue), { once: true }));
}
const ask = async (title, text, yes) => (await sheet(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button value="">Batal</button><button class="danger" value="y">${esc(yes)}</button></div>`)) === 'y';

async function persist() {
  try { await store.saveJob(job); return true; } catch (e) {
    console.error(e); toast('Gagal menyimpan. Periksa ruang penyimpanan, lalu unduh cadangan.'); return false;
  }
}
function pickFile(accept, camera = false) {
  return new Promise((res) => {
    const f = $('file'); f.value = ''; f.accept = accept; f.toggleAttribute('capture', camera); if (camera) f.setAttribute('capture', 'environment');
    f.onchange = () => res(f.files[0]); f.oncancel = () => res(null);
    f.click();
  });
}
function download(text, name, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name.replace(/[\\/:*?"<>|]+/g, '_'); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// ---------- Tab ----------
function show(tab) {
  if (tab !== 'tools') $('gd-v')?.pause();
  document.querySelectorAll('.tab').forEach((t) => { t.hidden = t.id !== `tab-${tab}`; });
  document.querySelectorAll('nav button').forEach((b) => (b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  if (tab === 'map') map.invalidateSize();
  if (tab === 'pts') renderList();
  if (tab === 'job') renderJobs();
  if (tab === 'tools') tools.render();
}
document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => show(b.dataset.tab); });
// Tombol panduan di layar mana pun membuka babnya, lalu bisa kembali ke layar itu
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-guide]'); if (!b) return;
  const at = document.querySelector('.tab:not([hidden])').id.slice(4); tools.guide(b.dataset.guide, `tab:${at}`); show('tools');
});
// Lembar isian di HP ikut naik saat papan ketik terbuka (Safari tidak melakukannya sendiri)
window.visualViewport?.addEventListener('resize', () => document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(innerHeight - visualViewport.height - visualViewport.offsetTop))}px`));

// ---------- Pilihan sistem koordinat ----------
const opt = (v, t) => `<option value="${v}">${t}</option>`;
const utmOpts = (from, to, hs) => { let s = ''; for (let z = from; z <= to; z++) for (const h of hs) s += opt(`utm:${z}:${h}`, `UTM ${z}${h}`); return s; };
const BASE_CRS = `<optgroup label="UTM Indonesia">${utmOpts(46, 54, 'SN')}</optgroup><optgroup label="TM-3 Indonesia (DGN95)">${geo.TM3_ZONES.map((t) => opt(`tm3:${t.zone}`, `TM-3 ${t.zone}`)).join('')}</optgroup><optgroup label="UTM lainnya">${utmOpts(1, 45, 'SN')}${utmOpts(55, 60, 'SN')}</optgroup>`;
// Grid lokal hasil kalibrasi Job ikut di setiap pilihan
function crsOpts(j = job) {
  const g = new Map((j?.grids || []).filter((x) => x.code).map((x) => [x.code, x.name])); if (j && geo.localGrid(j.crs) && !g.has(j.crs)) g.set(j.crs, geo.crsName(j.crs));
  return (g.size ? `<optgroup label="Grid lokal">${[...g].map(([c, n]) => opt(esc(c), esc(n))).join('')}</optgroup>` : '') + BASE_CRS;
}
function crsChanged() {
  document.querySelectorAll('select.crs').forEach((s) => { const v = s.value; s.innerHTML = (s.dataset.extra ? opt('latlon', 'Lintang/Bujur (derajat)') + opt('mgrs', 'MGRS') : '') + crsOpts(); s.value = v; if (!s.value) s.value = 'utm:48:S'; });
}
crsChanged();
const ORDER_OPTS = Object.entries(io.ORDERS).map(([k, v]) => opt(k, v)).join('');
document.querySelectorAll('select.order').forEach((s) => { s.innerHTML = ORDER_OPTS; });

// ---------- Peta ----------
const map = L.map('map', { zoomControl: false, preferCanvas: true, maxZoom: 22 }).setView([-2.5, 118], 5);
map.attributionControl.setPrefix('');
const bases = [
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 22, crossOrigin: 'anonymous', attribution: '© OpenStreetMap' }),
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 18, maxZoom: 22, attribution: '© Esri, Maxar, Earthstar Geographics' }),
];
let base = 0; bases[0].addTo(map);
L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
const setBase = (i) => { bases[base]?.remove(); base = i; bases[i]?.addTo(map); };
$('b-layer').onclick = () => sheet(`<h2>Lapisan peta</h2>${[['Peta jalan', 'tersimpan bila pernah dilihat'], ['Citra satelit', 'perlu sinyal'], ['Tanpa peta dasar', '']].map(([n, s], i) => `<label class="tick"><input type="radio" name="base" value="${i}" ${i === base ? 'checked' : ''}><span>${n} <small>${s}</small></span></label>`).join('')}
  ${plans.files.length ? `<h2 class="gap">Berkas Job</h2>${plans.files.map((f, i) => `<label class="tick"><input type="checkbox" data-f="${i}" ${f.on ? 'checked' : ''}><span>${esc(f.name)}</span></label>`).join('')}` : '<p>Tambah DXF atau peta offline dari tab Alat.</p>'}${job.surfaces.length ? `<h2 class="gap">Kontur</h2>${job.surfaces.map((s, i) => `<label class="tick"><input type="checkbox" data-k="${i}" ${s.on ? 'checked' : ''}><span>${esc(s.name)}</span></label>`).join('')}` : ''}<h2 class="gap">Data Job</h2><label class="tick"><input type="checkbox" id="l-data" ${showData ? 'checked' : ''}>Titik, garis, dan foto</label><div class="row"><button class="primary" value="">Selesai</button></div>`, (d) => {
  $('l-data').onchange = (e) => { showData = e.target.checked; drawData(); };
  d.querySelectorAll('[name=base]').forEach((r) => { r.onchange = () => setBase(+r.value); });
  d.querySelectorAll('[data-k]').forEach((c) => { c.onchange = async () => { try { await surf.toggle(job.surfaces[c.dataset.k], c.checked); } catch (e) { c.checked = false; d.close(); toast(e.message); } }; });
  d.querySelectorAll('[data-f]').forEach((c) => { c.onchange = async () => { c.disabled = true; try { await plans.setOn(plans.files[c.dataset.f], c.checked); } catch (e) { c.checked = false; d.close(); toast(e.message); } c.disabled = false; }; });
});
const data = L.layerGroup().addTo(map);
const live = L.layerGroup().addTo(map);
let labelled = null;
const latlng = (p) => [p.lat, p.lon];

let showData = true;
function drawData() {
  data.clearLayers(); if (!showData) { labelled = false; surf.sync(); return; }
  for (const s of job.shapes) {
    if (track?.shape === s) continue;
    const o = { color: s.type === 'track' ? '#0a5fd6' : '#7a24c9', weight: 4 };
    const l = s.type === 'polygon' ? L.polygon(s.pts.map(latlng), { ...o, fillOpacity: 0.12 }) : L.polyline(s.pts.map(latlng), o);
    l.on('click', (e) => { if (!draw) { L.DomEvent.stop(e); shapeSheet(s); } }).addTo(data);
  }
  // Label yang akan menumpuk label lain tidak ditampilkan; muncul lagi saat diperbesar
  const names = labelsOn(), taken = [];
  const free = (p) => { const q = map.project(latlng(p)), w = 14 + p.name.length * 8; if (taken.some((t) => q.x < t.x + t.w && t.x < q.x + w && Math.abs(q.y - t.y) < 17)) return false; taken.push({ x: q.x, y: q.y, w }); return true; };
  for (const p of job.points) {
    const m = L.circleMarker(latlng(p), { radius: 7, color: '#14201a', weight: 2, fillColor: '#ffd21f', fillOpacity: 1 });
    if (names && free(p)) m.bindTooltip(esc(p.name), { permanent: true, direction: 'right', offset: [8, 0], className: 'lbl' });
    m.on('click', (e) => { if (!draw) { L.DomEvent.stop(e); pointSheet(p); } }).addTo(data);
  }
  for (const p of tools.photos) {
    L.circleMarker(latlng(p), { radius: 8, color: '#0b5d3b', weight: 4, fillColor: '#fff', fillOpacity: 1 })
      .on('click', (e) => { if (!draw) { L.DomEvent.stop(e); tools.photoSheet(p); } }).addTo(data);
  }
  labelled = names; surf.sync();
}
// Label hanya saat cukup dekat agar peta tetap ringan dan terbaca
const labelsOn = () => map.getZoom() >= 16 && job.points.length <= 500;
map.on('zoomend', () => { if (job && showData && (labelled || labelsOn())) drawData(); });

function fitJob() {
  const all = [...job.points, ...tools.photos, ...job.shapes.flatMap((s) => s.pts)].map(latlng);
  if (all.length) map.fitBounds(L.latLngBounds(all), { padding: [60, 90], maxZoom: 18 });
  return all.length > 0;
}
$('b-fit').onclick = () => { follow(false); if (!fitJob()) toast('Job ini belum punya data'); };

// ---------- GPS ----------
let watch = null, following = false, me = null, ring = null, staleTimer;
const waiters = new Set(); // fungsi yang menerima setiap posisi baru
function startGps() {
  if (rtk || watch !== null) return;
  if (!navigator.geolocation || !window.isSecureContext) { gpsState('GPS perlu HTTPS', 'bad'); toast('GPS hanya berjalan lewat alamat HTTPS.'); return; }
  gpsState('Mencari satelit…');
  watch = navigator.geolocation.watchPosition(onFix, (e) => {
    if (e.code === 1) {
      navigator.geolocation.clearWatch(watch); watch = null; follow(false); gpsState('Izin GPS ditolak', 'bad');
      toast('Izinkan akses lokasi di pengaturan situs, lalu coba lagi.');
    } else { fix = null; gpsState('Sinyal GPS hilang', 'bad'); }
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
function gpsState(t, cls = '') { $('r-gps').textContent = t; $('r-gps').className = `gps ${cls}`; }
// Receiver RTK menggantikan GPS ponsel selama tersambung
let rtk = null;
async function connectRtk(kind, baud) {
  const got = (g) => {
    if (!rtk) return;
    if (!g) { rtk.last = null; fix = null; gpsState('RTK belum dapat posisi', 'bad'); readout(); stakeUpdate(); rtk.watch?.(null); return; }
    const s = job.rtk, h = g.alt === null ? null : (s.geoid !== null && g.sep !== null ? g.alt + g.sep - s.geoid : g.alt) - s.pole + s.dz;
    rtk.last = { ...g, h, t: Date.now() };
    accept({ lat: g.lat, lon: g.lon, h, acc: g.acc, vacc: g.vacc, q: g.q, nominal: g.nominal, t: Date.now() }, 5000);
    rtk?.watch?.(rtk.last);
  };
  const end = (wanted) => { if (!rtk) return; const w = rtk.watch; rtk = null; fix = null; gpsState(wanted ? 'GPS mati' : 'RTK terputus', wanted ? '' : 'bad'); readout(); stakeUpdate(); if (!wanted) toast('Sambungan RTK terputus'); w?.(null); };
  const link = await (kind === 'serial' ? connectSerial(baud, got, end) : connectBle(got, end));
  if (watch !== null) { navigator.geolocation.clearWatch(watch); watch = null; }
  rtk = { ...link, last: null, watch: null }; fix = null; gpsState('RTK tersambung, menunggu posisi'); readout();
}
function onFix(pos) {
  if (rtk) return;
  const c = pos.coords;
  accept({ lat: c.latitude, lon: c.longitude, h: Number.isFinite(c.altitude) ? c.altitude : null, acc: c.accuracy, t: pos.timestamp }, 30000);
}
function accept(f, stale) {
  fix = f;
  clearTimeout(staleTimer);
  staleTimer = setTimeout(() => { fix = null; gpsState('Posisi tidak diperbarui', 'bad'); readout(); stakeUpdate(); }, stale);
  if (fix.q) gpsState(`${QNAME[fix.q] ?? 'Status ' + fix.q} ± ${acc(fix.acc)} m`, fix.q === 4 ? 'ok' : fix.q === 5 ? '' : 'bad');
  else gpsState(`± ${fix.acc < 10 ? acc(fix.acc) : nf(fix.acc, 0)} m`, fix.acc <= 10 ? 'ok' : fix.acc > 30 ? 'bad' : '');
  readout();
  if (!me) {
    ring = L.circle(latlng(fix), { radius: fix.acc, color: '#0a5fd6', weight: 1, fillOpacity: 0.1, interactive: false }).addTo(live);
    me = L.circleMarker(latlng(fix), { radius: 8, color: '#fff', weight: 3, fillColor: '#0a5fd6', fillOpacity: 1, interactive: false }).addTo(live);
    if (following) map.setView(latlng(fix), Math.max(map.getZoom(), 18));
  } else { me.setLatLng(latlng(fix)); ring.setLatLng(latlng(fix)).setRadius(fix.acc); if (following) map.panTo(latlng(fix)); }
  trackFix(); stakeUpdate();
  waiters.forEach((w) => w(fix));
}
function readout() {
  $('r-job').textContent = job.name;
  if (!fix) { $('r-xy').textContent = watch === null && !rtk ? 'Aktifkan GPS untuk melihat posisi' : 'Menunggu posisi…'; return; }
  const crs = io.jobCrs(job) || geo.utmCodeFor(fix.lat, fix.lon);
  const q = geo.project(fix.lat, fix.lon, crs);
  const dg = fix.acc < 1 ? 3 : 1;
  $('r-xy').textContent = `E ${nf(q.e, dg)}  N ${nf(q.n, dg)}  ${fix.q && fix.h !== null ? `Z ${nf(fix.h, 3)}` : `(${geo.crsName(crs)})`}`;
}
function follow(on) { following = on; $('b-gps').classList.toggle('on', on); }
$('b-gps').onclick = () => { follow(true); startGps(); if (fix) map.setView(latlng(fix), Math.max(map.getZoom(), 18)); };
map.on('dragstart', () => follow(false));

// Layar harus menyala saat merekam atau stakeout karena browser menghentikan GPS di latar.
let lock = null;
async function wake() {
  const need = Boolean(track || stake);
  try {
    if (need && !lock && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock?.request('screen');
      lock?.addEventListener('release', () => { lock = null; });
    } else if (!need && lock) await lock.release();
  } catch { /* tidak didukung atau baterai lemah */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); else if (track) persist(); });

function dock(which) { for (const d of ['main', 'track', 'draw', 'stake']) $(`d-${d}`).hidden = d !== which; $('cross').hidden = which !== 'draw'; }

// ---------- Titik ----------
function nextName() {
  const last = job.points.at(-1)?.name || 'P0';
  const m = /^(.*?)(\d+)$/.exec(last);
  const used = new Set(job.points.map((p) => p.name));
  let k = m ? Number(m[2]) + 1 : 1;
  const make = () => (m ? m[1] : `${last}-`) + String(k).padStart(m ? m[2].length : 1, '0');
  while (used.has(make())) k++;
  return make();
}
const pointFields = (p) => `<div class="two"><label class="field">Nama<input name="name" required maxlength="60" value="${esc(p.name)}"></label>
  <label class="field">Kode<input name="code" maxlength="40" value="${esc(p.code)}" placeholder="mis. PATOK"></label></div>
  <label class="field">Catatan<textarea name="note" rows="2">${esc(p.note)}</textarea></label>`;
const readFields = (d) => { const f = new FormData(d.querySelector('form')); return { name: f.get('name').trim() || nextName(), code: f.get('code').trim(), note: f.get('note').trim() }; };
async function addPoint(pos, fields) {
  const p = { id: store.uid(), ...fields, lat: pos.lat, lon: pos.lon, h: pos.h ?? null, acc: pos.acc ?? null, t: Date.now() };
  if (pos.q) p.q = pos.q; if (pos.hs) p.hs = pos.hs;
  if (job.crs === 'auto') job.crs = io.jobCrs(job) || geo.utmCodeFor(p.lat, p.lon); // kunci zona Job
  job.points.push(p); drawData(); readout();
  if (await persist()) toast(`${p.name} tersimpan`);
  return p;
}

$('b-point').onclick = async () => {
  startGps();
  // Rata-rata berbobot 1/akurasi² dari posisi yang masuk selama dialog terbuka
  let n = 0, w = 0, sLat = 0, sLon = 0, hw = 0, sH = 0, best = Infinity, fields, avg;
  let src = null;
  const take = (f) => {
    if (f.q && job.rtk.fixOnly && f.q !== 4) { if (!n) $('p-live').textContent = `Status ${QNAME[f.q] ?? f.q}. Menunggu Fix…`; return; }
    if (n && src !== Boolean(f.q)) { n = w = sLat = sLon = hw = sH = 0; best = Infinity; } // sumber posisi berganti di tengah jalan
    src = Boolean(f.q);
    const k = 1 / Math.max(f.acc, f.q ? 0.005 : 0.5) ** 2;
    n++; w += k; sLat += f.lat * k; sLon += f.lon * k; best = Math.min(best, f.acc);
    if (f.h !== null) { hw += k; sH += f.h * k; }
    avg = { lat: sLat / w, lon: sLon / w, h: hw ? sH / hw : null, acc: best, ...(f.q ? { q: f.q, hs: 'rtk' } : {}) };
    const q = geo.project(avg.lat, avg.lon, io.jobCrs(job) || geo.utmCodeFor(avg.lat, avg.lon));
    $('p-live').innerHTML = `Rata-rata <b>${n} bacaan</b>, ${f.q ? `status ${QNAME[f.q] ?? f.q}, ` : ''}akurasi terbaik ± ${acc(best)} m<br>E ${nf(q.e, f.q ? 3 : 2)} &nbsp; N ${nf(q.n, f.q ? 3 : 2)}${f.q && avg.h !== null ? ` &nbsp; Z ${nf(avg.h, 3)}` : ''}`;
    $('p-ok').disabled = false;
  };
  const r = await sheet(`<h2>Rekam titik</h2><p id="p-live">Menunggu posisi GPS…</p><p>Diam di tempat; makin lama makin stabil.</p>
    ${pointFields({ name: nextName(), code: job.points.at(-1)?.code || '' })}
    <div class="row"><button value="" formnovalidate>Batal</button><button id="p-ok" class="primary" value="ok" disabled>Simpan</button></div>`,
  (d) => { if (fix) take(fix); waiters.add(take); $('p-ok').onclick = () => { fields = readFields(d); }; });
  waiters.delete(take);
  if (r === 'ok' && avg) { fields ??= readFields($('dlg')); await addPoint(avg, fields); }
};

async function pointSheet(p) {
  const crs = io.jobCrs(job), q = geo.project(p.lat, p.lon, crs);
  const r = await sheet(`<h2>${esc(p.name)}</h2><p>E ${nf(q.e, 3)} &nbsp; N ${nf(q.n, 3)}<br>${geo.crsName(crs)}${p.h === null ? '' : ` · Z ${nf(p.h, p.hs ? 3 : 2)} m${{ rtk: ' (RTK)', wp: ' (waterpass)', ts: ' (total station)' }[p.hs] ?? ''}`}${p.acc === null ? '' : ` · ± ${acc(p.acc)} m`}${p.q ? ` · ${QNAME[p.q] ?? p.q}` : ''}</p>
    ${pointFields(p)}<div class="row"><button class="primary" value="save">Simpan</button><button value="stake" formnovalidate>Stakeout</button><button value="map" formnovalidate>Lihat di peta</button><button value="del" formnovalidate>Hapus</button><button value="" formnovalidate>Tutup</button></div>`);
  if (r === 'save') { Object.assign(p, readFields($('dlg'))); if (await persist()) toast('Perubahan tersimpan'); }
  if (r === 'stake') return startStake(p);
  if (r === 'map') { show('map'); follow(false); map.setView(latlng(p), 18); }
  if (r === 'del' && await ask(`Hapus ${p.name}?`, 'Titik ini tidak bisa dikembalikan.', 'Hapus titik')) {
    if (stake === p) stopStake();
    job.points = job.points.filter((x) => x !== p); await persist();
  }
  drawData(); renderList();
}

// ---------- Jalur ----------
let track = null;
$('b-track').onclick = () => {
  const d = new Date();
  const shape = { id: store.uid(), type: 'track', name: `Jalur ${d.toLocaleDateString('id-ID')} ${d.toTimeString().slice(0, 5)}`, pts: [] };
  track = { shape, line: L.polyline([], { color: '#0a5fd6', weight: 5 }).addTo(live), len: 0, t0: Date.now(), job };
  job.shapes.push(shape); dock('track'); follow(true); startGps(); wake(); trackFix(); trackInfo();
  track.timer = setInterval(trackInfo, 1000);
};
function trackInfo() {
  const s = Math.floor((Date.now() - track.t0) / 1000);
  $('t-info').textContent = `${dist(track.len)} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · ${track.shape.pts.length} titik. Biarkan layar menyala.`;
}
function trackFix() {
  if (!track || !fix || fix.acc > 25) return; // buang posisi yang terlalu kasar
  const last = track.shape.pts.at(-1);
  const d = last ? geo.inverse(last.lat, last.lon, fix.lat, fix.lon).dist : 0;
  if (last && d < Math.max(2, fix.acc / 3)) return; // abaikan goyangan saat diam
  track.len += d;
  track.shape.pts.push({ lat: fix.lat, lon: fix.lon, h: fix.h, t: fix.t });
  track.line.addLatLng(latlng(fix));
  if (track.shape.pts.length % 5 === 2) persist();
}
$('b-trackstop').onclick = stopTrack;
async function stopTrack() {
  if (!track) return;
  const { shape, line, timer } = track;
  clearInterval(timer); line.remove(); track = null; dock('main'); wake();
  const good = shape.pts.length > 1;
  if (!good) job.shapes = job.shapes.filter((s) => s !== shape);
  const saved = await persist(); drawData();
  if (saved) toast(good ? `Jalur tersimpan: ${dist(geo.pathLength(shape.pts))}` : 'Belum ada pergerakan, jalur tidak disimpan');
}

// ---------- Gambar garis dan batas ----------
let draw = null;
$('b-draw').onclick = () => { draw = { pts: [], line: L.polyline([], { color: '#c4005f', weight: 4, dashArray: '8 6' }).addTo(live) }; follow(false); dock('draw'); drawInfo(); };
function drawInfo() {
  const c = map.getCenter(), pts = [...draw.pts, { lat: c.lat, lon: c.lng }];
  draw.line.setLatLngs(pts.map(latlng));
  const k = draw.pts.length;
  $('w-info').textContent = k ? `${k} sudut · ${dist(geo.pathLength(draw.pts))}${k > 2 ? ` · ${area(geo.polygonArea(draw.pts))}` : ''} · ke silang ${dist(geo.pathLength(pts.slice(-2)))}` : 'Gambar garis atau batas';
  $('w-undo').disabled = !k; $('w-line').disabled = k < 2; $('w-poly').disabled = k < 3;
}
map.on('move', () => { if (draw) drawInfo(); });
$('w-add').onclick = () => { const c = map.getCenter(); draw.pts.push({ lat: c.lat, lon: geo.normLon(c.lng), h: null, t: null }); drawInfo(); };
$('w-undo').onclick = () => { draw.pts.pop(); drawInfo(); };
const endDraw = () => { draw?.line.remove(); draw = null; dock('main'); };
$('w-cancel').onclick = async () => { if (draw.pts.length < 3 || await ask('Buang gambar ini?', 'Sudut yang sudah ditambahkan akan hilang.', 'Buang')) endDraw(); };
async function saveDraw(type) {
  const word = type === 'polygon' ? 'Batas' : 'Garis';
  const s = { id: store.uid(), type, name: `${word} ${job.shapes.filter((x) => x.type === type).length + 1}`, pts: draw.pts };
  if (job.crs === 'auto') job.crs = io.jobCrs(job) || geo.utmCodeFor(s.pts[0].lat, s.pts[0].lon);
  job.shapes.push(s); endDraw(); const saved = await persist(); drawData(); if (saved) toast(`${s.name} tersimpan`);
}
$('w-line').onclick = () => saveDraw('line');
$('w-poly').onclick = () => saveDraw('polygon');

const shapeInfo = (s) => (s.type === 'polygon' ? `Luas ${area(geo.polygonArea(s.pts))} · keliling ${dist(geo.pathLength([...s.pts, s.pts[0]]))}` : `Panjang ${dist(geo.pathLength(s.pts))} · ${s.pts.length} titik`);
async function shapeSheet(s) {
  const r = await sheet(`<h2>${esc(s.name)}</h2><p>${shapeInfo(s)}</p><label class="field">Nama<input name="name" required value="${esc(s.name)}"></label>
    <div class="row"><button class="primary" value="save">Simpan</button><button value="map" formnovalidate>Lihat di peta</button><button value="del" formnovalidate>Hapus</button><button value="" formnovalidate>Tutup</button></div>`);
  if (r === 'save') { s.name = $('dlg').querySelector('[name=name]').value.trim() || s.name; await persist(); }
  if (r === 'map') { show('map'); follow(false); map.fitBounds(L.latLngBounds(s.pts.map(latlng)), { padding: [60, 90], maxZoom: 19 }); }
  if (r === 'del' && await ask(`Hapus ${s.name}?`, 'Data ini tidak bisa dikembalikan.', 'Hapus')) { job.shapes = job.shapes.filter((x) => x !== s); await persist(); }
  drawData(); renderList();
}

// ---------- Stakeout ----------
let stake = null, stakeLine = null, stakeMark = null, heading = null, hit = false;
$('b-stake').onclick = async () => {
  if (!job.points.length) { toast('Belum ada titik. Impor atau rekam titik dulu.'); return; }
  const pts = job.points.map((p, i) => ({ p, i, d: fix ? geo.inverse(fix.lat, fix.lon, p.lat, p.lon).dist : null }));
  if (fix) pts.sort((a, b) => a.d - b.d);
  const items = (q) => pts.filter(({ p }) => `${p.name} ${p.code}`.toLowerCase().includes(q)).slice(0, 100)
    .map(({ p, i, d }) => `<button class="item" value="${i}"><span><b>${esc(p.name)}</b><small>${esc(p.code)}</small></span><em>${d === null ? '' : dist(d)}</em></button>`).join('') || '<p>Tidak ada titik yang cocok.</p>';
  const r = await sheet(`<h2>Pilih titik tujuan</h2><label class="field">Cari<input id="k-q" type="search"></label><div id="k-l">${items('')}</div><div class="row"><button value="">Batal</button></div>`,
    (d) => { d.querySelector('#k-q').oninput = (e) => { d.querySelector('#k-l').innerHTML = items(e.target.value.toLowerCase()); }; });
  if (r !== '') startStake(job.points[Number(r)]);
};
function startStake(p) {
  if (track || draw) { toast('Selesaikan jalur atau gambar dulu.'); return; }
  stopStake(); stake = p; hit = false; show('map'); dock('stake'); follow(false); startGps(); wake();
  stakeLine = L.polyline([], { color: '#c4005f', weight: 3, dashArray: '6 6', interactive: false }).addTo(live);
  stakeMark = L.circleMarker(latlng(p), { radius: 13, color: '#c4005f', weight: 4, fill: false, interactive: false }).addTo(live);
  $('s-name').textContent = p.name + (p.code ? ` (${p.code})` : '');
  if (fix) map.fitBounds([latlng(fix), latlng(p)], { paddingTopLeft: [50, 90], paddingBottomRight: [70, 340], maxZoom: 19 }); else map.setView(latlng(p), 18);
  $('s-compass').hidden = heading !== null || !window.DeviceOrientationEvent;
  stakeUpdate();
}
function stakeUpdate() {
  if (!stake) return;
  const box = document.querySelector('.stake');
  if (!fix) { $('s-dist').textContent = '–'; $('s-dir').textContent = 'Menunggu GPS…'; $('s-note').textContent = ''; return; }
  const v = geo.inverse(fix.lat, fix.lon, stake.lat, stake.lon);
  const crs = io.jobCrs(job), a = geo.project(fix.lat, fix.lon, crs), b = geo.project(stake.lat, stake.lon, crs);
  const de = b.e - a.e, dn = b.n - a.n;
  const dg = fix.q ? 3 : 1, lift = fix.q && fix.h !== null && stake.h !== null ? stake.h - fix.h : null;
  $('s-dist').textContent = dist(v.dist, dg);
  $('s-dir').textContent = `${dn >= 0 ? 'Utara' : 'Selatan'} ${dist(Math.abs(dn), dg)} · ${de >= 0 ? 'Timur' : 'Barat'} ${dist(Math.abs(de), dg)}${lift === null ? '' : ` · ${lift > 0 ? 'Timbun' : 'Gali'} ${nf(Math.abs(lift), 3)} m`}`;
  $('s-arrow').style.transform = `rotate(${v.az - (heading ?? 0)}deg)`;
  $('s-note').textContent = `Azimut ${nf(v.az, 0)}° · ${fix.q ? QNAME[fix.q] ?? 'RTK' : 'GPS'} ± ${acc(fix.acc)} m · ${heading === null ? 'panah: atas = utara' : 'panah mengikuti arah ponsel'}`;
  stakeLine.setLatLngs([latlng(fix), latlng(stake)]);
  const inside = fix.q ? fix.q === 4 && v.dist <= Math.max(0.03, fix.acc) : v.dist <= Math.min(5, Math.max(2, fix.acc));
  if (inside && !hit) navigator.vibrate?.([200, 100, 200]);
  hit = inside; box.classList.toggle('hit', inside);
}
function stopStake() { stakeLine?.remove(); stakeMark?.remove(); stakeLine = stakeMark = stake = null; dock('main'); wake(); }
$('s-stop').onclick = stopStake;
$('s-next').onclick = () => startStake(job.points[(job.points.indexOf(stake) + 1) % job.points.length]);
// Sensor arah dan kemiringan, dipakai stakeout dan tab Alat
let lastTurn = 0, tilt = null, sensing = false;
function onTurn(e) {
  let h = null, alpha = null;
  if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) h = e.webkitCompassHeading; // iOS
  else if (e.absolute && e.alpha !== null) h = 360 - e.alpha;
  else if (heading !== null && e.type === 'deviceorientation') return; // sudah ada sumber absolut
  if (h !== null) { alpha = (360 - h) % 360; heading = (h + (screen.orientation?.angle || 0)) % 360; $('s-compass').hidden = true; }
  if (e.beta !== null && e.gamma !== null) tilt = { alpha, beta: e.beta, gamma: e.gamma };
  if (Date.now() - lastTurn > 100) { lastTurn = Date.now(); if (stake) stakeUpdate(); tools.onTilt(); }
}
async function startSensors() {
  try {
    if (!window.DeviceOrientationEvent) throw new Error('tidak ada sensor');
    if (DeviceOrientationEvent.requestPermission && await DeviceOrientationEvent.requestPermission() !== 'granted') { toast('Izin sensor ditolak'); return false; }
    if (!sensing) { sensing = true; for (const t of ['deviceorientationabsolute', 'deviceorientation']) window.addEventListener(t, onTurn); }
    return true;
  } catch { toast('Sensor tidak tersedia di perangkat ini'); return false; }
}
$('s-compass').onclick = async () => {
  if (await startSensors()) setTimeout(() => { if (heading === null) toast('Kompas tidak tersedia di perangkat ini'); }, 1500);
};

// ---------- Daftar titik ----------
function renderList() {
  const q = $('q').value.toLowerCase(), crs = io.jobCrs(job);
  const pts = job.points.map((p, i) => [p, i]).filter(([p]) => `${p.name} ${p.code}`.toLowerCase().includes(q));
  const sh = job.shapes.map((s, i) => [s, i]).filter(([s]) => s.name.toLowerCase().includes(q) && s !== track?.shape);
  document.querySelector('.bjob').textContent = job.name;
  let h = `<p>${job.points.length} titik, ${job.shapes.length} garis · ${io.crsLabel(crs)}</p>`;
  h += sh.map(([s, i]) => `<button class="item" data-s="${i}"><span><b>${esc(s.name)}</b><small>${shapeInfo(s)}</small></span></button>`).join('');
  h += pts.slice(0, 300).map(([p, i]) => { const c = geo.project(p.lat, p.lon, crs); return `<button class="item" data-p="${i}"><span><b>${esc(p.name)}</b><small>E ${nf(c.e, 2)} &nbsp; N ${nf(c.n, 2)}</small></span><em>${esc(p.code)}</em></button>`; }).join('');
  if (pts.length > 300) h += `<p>Menampilkan 300 dari ${pts.length} titik. Pakai pencarian untuk mempersempit.</p>`;
  if (!pts.length && !sh.length) h += q ? '<p>Tidak ada yang cocok.</p>' : '<p>Belum ada data. Rekam titik di Peta, atau impor CSV dan GPX.</p>';
  $('list').innerHTML = h;
}
$('q').oninput = renderList;
$('list').onclick = (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.p) pointSheet(job.points[b.dataset.p]); else shapeSheet(job.shapes[b.dataset.s]);
};

$('b-import').onclick = async () => {
  const crs = io.jobCrs(job) || (fix ? geo.utmCodeFor(fix.lat, fix.lon) : 'utm:48:S');
  const r = await sheet(`<h2>Impor titik</h2><p>Untuk CSV atau TXT, pilih susunan kolomnya. GPX langsung terbaca, dan STR cukup sistem koordinatnya.</p>
    <label class="field">Susunan kolom<select name="o">${ORDER_OPTS}</select></label><label class="field">Sistem koordinat berkas<select name="c">${crsOpts()}</select></label>
    <div class="row"><button value="">Batal</button><button type="button" class="primary" id="m-go">Pilih berkas</button></div>`, (d) => {
    const c = d.querySelector('[name=c]'), o = d.querySelector('[name=o]'); c.value = crs;
    o.onchange = () => { c.closest('label').hidden = o.value === 'pll'; };
    d.querySelector('#m-go').onclick = async () => { const f = await pickFile('.csv,.txt,.gpx,.str,text/csv,text/plain'); if (f) { d.file = f; d.close('go'); } };
  });
  if (r !== 'go') return;
  const d = $('dlg'), order = d.querySelector('[name=o]').value, from = d.querySelector('[name=c]').value;
  try {
    const text = await d.file.text(), str = /\.str$/i.test(d.file.name); let mode = null;
    if (str) { mode = await sheet(`<h2>Isi berkas STR</h2><p>String berisi satu titik, atau yang tiap titiknya bernama, dibaca sebagai titik. Sisanya sebagai garis.</p><div class="row"><button value="points">Semua titik</button><button value="lines">Semua garis</button><button class="primary" value="auto">Otomatis</button></div>`); if (!mode) return; }
    await importText(text, /\.gpx$/i.test(d.file.name), order, from, mode);
  } catch (e) { toast(e.message); }
};
async function importText(text, isGpx, order, from, str = null) {
  let points, shapes = [], errors = [];
  if (isGpx) ({ points, shapes } = io.fromGpx(text)); else if (str) ({ points, shapes, errors } = io.fromStr(text, from, str)); else ({ points, errors } = io.rowsToPoints(io.parseCsv(text), order, from));
  if (!points.length && !shapes.length) { await sheet(`<h2>Tidak ada titik terbaca</h2><p>${errors.length ? esc(errors.slice(0, 3).join('. ')) : 'Berkas kosong.'}</p><p>Periksa susunan kolom dan sistem koordinatnya.</p><div class="row"><button class="primary" value="">Tutup</button></div>`); return; }
  if (job.crs === 'auto' && !job.points.length && !job.shapes.length && !isGpx && (str || order !== 'pll')) job.crs = from;
  job.points.push(...points); job.shapes.push(...shapes);
  if (job.crs === 'auto') job.crs = io.jobCrs(job);
  await persist(); drawData(); renderList(); readout();
  if (errors.length) await sheet(`<h2>${points.length} titik diimpor, ${errors.length} baris dilewati</h2><p>${esc(errors.slice(0, 8).join('. '))}</p><div class="row"><button class="primary" value="">Tutup</button></div>`);
  else toast(`${points.length} titik${shapes.length ? ` dan ${shapes.length} garis` : ''} diimpor`);
}
$('b-export').onclick = async () => {
  if (!job.points.length && !job.shapes.some((s) => s.pts.length > 1)) { toast('Belum ada data untuk diekspor'); return; }
  const r = await sheet(`<h2>Ekspor ${esc(job.name)}</h2><p>${io.crsLabel(io.jobCrs(job))}</p>${Object.entries(io.EXPORTS).map(([k, x]) => `<button class="item" value="${k}" ${x.points && !job.points.length ? 'disabled' : ''}><b>${x.label}</b><em>${x.hint}</em></button>`).join('')}<div class="row"><button value="">Batal</button></div>`);
  const x = io.EXPORTS[r]; if (!x) return;
  download(x.fn(job), `${job.name}${r === 'pnezd' ? '-PNEZD' : x.suffix || ''}.${x.ext}`, x.mime); toast(`${x.label} diunduh`);
};

// ---------- Konversi ----------
let mode = 'll', conv = null;
$('c-mode').onclick = (e) => {
  const m = e.target.dataset.m; if (!m) return;
  mode = m; for (const b of $('c-mode').children) b.setAttribute('aria-pressed', String(b.dataset.m === m));
  for (const k of ['ll', 'en', 'mgrs']) $(`c-${k}`).hidden = k !== m;
  if (conv) fillConv(conv); convert();
};
function fillConv(p) {
  if (mode === 'll') { $('c-lat').value = p.lat.toFixed(8); $('c-lon').value = p.lon.toFixed(8); }
  if (mode === 'en') { $('c-crs').value = geo.utmCodeFor(p.lat, p.lon); const q = geo.project(p.lat, p.lon, $('c-crs').value); $('c-e').value = q.e.toFixed(3); $('c-n').value = q.n.toFixed(3); }
  if (mode === 'mgrs') $('c-mg').value = geo.toMgrs(p.lat, p.lon) || '';
}
function convert() {
  const v = (id) => $(id).value.trim();
  conv = null; let err = '';
  try {
    if (mode === 'll' && v('c-lat') && v('c-lon')) conv = { lat: geo.parseAngle(v('c-lat'), 'lat'), lon: geo.parseAngle(v('c-lon'), 'lon') };
    if (mode === 'en' && v('c-e') && v('c-n')) {
      const e = geo.parseNum(v('c-e')), n = geo.parseNum(v('c-n'));
      if (Number.isNaN(e) || Number.isNaN(n)) throw new Error('E dan N harus berupa angka');
      const why = io.checkEN(e, n, v('c-crs')); if (why) throw new Error(`Periksa lagi: ${why}`);
      conv = geo.unproject(e, n, v('c-crs'));
    }
    if (mode === 'mgrs' && v('c-mg')) conv = geo.fromMgrs(v('c-mg'));
  } catch (e) { err = e.message; }
  $('c-err').textContent = err; $('c-act').hidden = !conv;
  if (!conv) { $('c-out').innerHTML = ''; return; }
  const { lat, lon } = conv, rows = [['Lintang, Bujur', `${lat.toFixed(8)}, ${lon.toFixed(8)}`], ['Derajat menit detik', `${geo.toDms(lat, 'lat')} ${geo.toDms(lon, 'lon')}`]];
  const en = (c) => { const q = geo.project(lat, lon, c); return [io.crsLabel(c), `E ${q.e.toFixed(3)} N ${q.n.toFixed(3)}`]; };
  if (Math.abs(lat) <= 84) rows.push(en(geo.utmCodeFor(lat, lon)));
  const t3 = geo.tm3CodeFor(lat, lon); if (t3) rows.push(en(t3));
  const mg = geo.toMgrs(lat, lon); if (mg) rows.push(['MGRS', mg]);
  $('c-out').innerHTML = rows.map(([k, x]) => `<div class="res"><div><dt>${k}</dt><dd>${esc(x)}</dd></div><button data-c="${esc(x)}" aria-label="Salin ${esc(k)}">Salin</button></div>`).join('');
}
for (const id of ['c-lat', 'c-lon', 'c-crs', 'c-e', 'c-n', 'c-mg']) $(id).oninput = convert;
$('c-out').onclick = async (e) => { const c = e.target.dataset.c; if (!c) return; try { await navigator.clipboard.writeText(c); toast('Disalin'); } catch { toast('Tidak bisa menyalin di browser ini'); } };
$('c-usegps').onclick = () => {
  const use = (f) => { waiters.delete(use); conv = { lat: f.lat, lon: f.lon }; fillConv(conv); convert(); };
  if (fix) use(fix); else { startGps(); if (watch !== null) { waiters.add(use); toast('Menunggu posisi GPS…'); } }
};
$('c-save').onclick = async () => {
  const pos = conv;
  if (await sheet(`<h2>Simpan ke ${esc(job.name)}</h2>${pointFields({ name: nextName() })}<div class="row"><button value="" formnovalidate>Batal</button><button class="primary" value="ok">Simpan</button></div>`) === 'ok') addPoint(pos, readFields($('dlg')));
};
let pin = null;
$('c-show').onclick = () => { show('map'); follow(false); map.setView(latlng(conv), 17); pin?.remove(); pin = L.circleMarker(latlng(conv), { radius: 10, color: '#c4005f', weight: 4, fillOpacity: 0.2, interactive: false }).addTo(live); setTimeout(() => pin?.remove(), 15000); };
$('x-order').onchange = () => { $('x-fromw').hidden = $('x-order').value === 'pll'; };
$('x-go').onclick = async () => {
  const f = await pickFile('.csv,.txt,text/csv,text/plain'); if (!f) return;
  try {
    const r = io.batchConvert(io.parseCsv(await f.text()), $('x-order').value, $('x-from').value, $('x-to').value);
    if (r.count) download(r.csv, `${f.name.replace(/\.\w+$/, '')}-konversi.csv`, 'text/csv');
    $('x-msg').textContent = `${r.count} titik dikonversi${r.errors.length ? `, ${r.errors.length} baris dilewati. ${r.errors.slice(0, 5).join('. ')}` : '.'}`;
  } catch (e) { $('x-msg').textContent = `Gagal: ${e.message}`; }
};

// ---------- Job ----------
async function useJob(j) {
  await stopTrack(); if (draw) endDraw(); if (stake) stopStake();
  job = j; localStorage.setItem('patok-job', j.id); $('q').value = ''; field.reset(); canal.reset(); surf.reset(); crsChanged(); await tools.load(); await plans.load(); drawData(); readout();
}
async function renderJobs() {
  device.render();
  const files = job.levels.length + job.stations.length + job.traverses.length, blank = !job.points.length && !job.shapes.length && !files && !job.canals.length;
  $('j-now').innerHTML = `<section class="active-job"><b>${esc(job.name)}</b><small>${geo.crsName(job.crs)} · Job yang sedang dibuka</small><div class="nums"><span><strong>${job.points.length}</strong>titik</span><span><strong>${files}</strong>buku ukur</span><span><strong>${job.canals.length}</strong>saluran</span></div></section>
    ${blank ? `<button class="wideitem hot" data-guide="mulai"><span class="chip">${icon('guide')}</span><span><b>Baru pertama kali?</b><small>Baca mulai cepat, lima langkah pertama</small></span>${icon('next')}</button>` : ''}`;
  $('jobs').innerHTML = [...jobs].sort((a, b) => b.updatedAt - a.updatedAt).map((j) => `<button class="item ${j === job ? 'on' : ''}" data-id="${j.id}"><span><b>${esc(j.name)}</b><small>${j.points.length} titik, ${j.shapes.length} garis · ${geo.crsName(j.crs)}</small></span><em>${j === job ? 'Aktif' : ''}</em></button>`).join('');
  const kept = await navigator.storage?.persisted?.();
  $('storage').textContent = kept ? 'Penyimpanan permanen aktif.' : 'Browser bisa menghapus data saat memori penuh. Pasang aplikasi ke layar utama agar lebih aman.';
}
const jobForm = (j) => `<label class="field">Nama Job<input name="name" required maxlength="80" value="${esc(j.name)}"></label><label class="field">Sistem koordinat<select name="crs"><option value="auto">UTM otomatis (dari titik pertama)</option>${crsOpts(j.id ? j : null)}</select></label>`;
$('j-new').onclick = async () => {
  if (await sheet(`<h2>Job baru</h2>${jobForm({ name: '' })}<div class="row"><button value="" formnovalidate>Batal</button><button class="primary" value="ok">Buat Job</button></div>`) !== 'ok') return;
  const f = new FormData($('dlg').querySelector('form'));
  const j = store.newJob(f.get('name').trim() || 'Tanpa nama', f.get('crs'));
  jobs.push(j); await useJob(j); await persist(); renderJobs(); navigator.storage?.persist?.();
};
$('jobs').onclick = async (e) => {
  const j = jobs.find((x) => x.id === e.target.closest('button')?.dataset.id); if (!j) return;
  const r = await sheet(`<h2>${esc(j.name)}</h2>${jobForm(j)}<p>Mengganti sistem hanya mengubah tampilan dan ekspor. Posisi titik tetap.</p><div class="row">${j === job ? '' : '<button class="primary" value="use" formnovalidate>Buka Job</button>'}<button value="save">Simpan</button><button value="backup" formnovalidate>Unduh cadangan</button><button value="del" formnovalidate>Hapus</button><button value="" formnovalidate>Tutup</button></div>`,
    (d) => { d.querySelector('[name=crs]').value = j.crs; });
  if (r === 'use') { await useJob(j); show('map'); fitJob(); return; }
  if (r === 'save') { const f = new FormData($('dlg').querySelector('form')); j.name = f.get('name').trim() || j.name; j.crs = f.get('crs'); await store.saveJob(j); readout(); if (j === job) surf.sync(); toast('Job tersimpan'); }
  if (r === 'backup') {
    try { toast('Menyiapkan cadangan…'); const b = await tools.backup(j); download(b.data, `${j.name}.patok.${b.ext}`, b.mime); toast('Cadangan diunduh'); } catch (e) { console.error(e); toast('Cadangan gagal dibuat'); }
  }
  if (r === 'del' && await ask(`Hapus Job ${j.name}?`, `${j.points.length} titik, ${j.shapes.length} garis, serta semua buku ukur, saluran, foto, catatan, checklist, gambar, dan peta offline-nya akan hilang permanen. Unduh cadangan dulu bila masih perlu.`, 'Hapus Job')) {
    if (j === job) await stopTrack();
    jobs = jobs.filter((x) => x !== j); await store.deleteJob(j.id);
    if (j === job) { if (!jobs.length) { jobs.push(store.newJob('Job 1')); await store.saveJob(jobs[0]); } await useJob(jobs[0]); }
  }
  renderJobs();
};
$('j-import').onclick = async () => {
  const f = await pickFile('.json,.zip,application/json,application/zip'); if (!f) return;
  try { const { job: j, list, lost } = await tools.restore(f); await store.importJob(j, list); jobs.push(j); await useJob(j); renderJobs(); toast(lost ? `${j.name} dibuka, tetapi ${lost} foto rusak dilewati` : `${j.name} dibuka`); } catch (e) { toast(e.message); }
};

// ---------- Mulai ----------
const device = initDevice({ $, esc, nf, sheet, toast });
const plans = initPlans({
  $, L, map, esc, nf, sheet, ask, toast, pickFile, waiters, get crsOptions() { return crsOpts(); },
  goBounds: (b) => { show('map'); follow(false); map.fitBounds(b, { padding: [30, 30] }); },
  savePoint: async (pos) => { if (await sheet(`<h2>Simpan ke ${esc(job.name)}</h2>${pointFields({ name: nextName() })}<div class="row"><button value="" formnovalidate>Batal</button><button class="primary" value="ok">Simpan</button></div>`) === 'ok') await addPoint(pos, readFields($('dlg'))); },
  get job() { return job; }, get fix() { return fix; },
});
// Simpan titik hasil alat ukur; titik bernama sama hanya diperbarui bila pemakai setuju
async function savePoints(list, hs) {
  const by = new Map(job.points.map((p) => [p.name.trim().toLowerCase(), p])), old = list.filter((p) => by.has(p.name.trim().toLowerCase())); let upd = false;
  if (old.length) {
    const r = await sheet(`<h2>${old.length} nama sudah ada di Job</h2><p>${esc(old.slice(0, 8).map((p) => p.name).join(', '))}${old.length > 8 ? '…' : ''}</p><p>${list.length - old.length} titik lainnya baru.</p><div class="row"><button value="">Batal</button><button value="new">Lewati yang sama</button><button class="primary" value="upd">Perbarui</button></div>`);
    if (!r) return null; upd = r === 'upd';
  }
  let add = 0, chg = 0;
  for (const p of list) {
    const k = p.name.trim().toLowerCase(), was = by.get(k), v = { lat: p.lat, lon: p.lon, h: p.h ?? null, acc: p.acc ?? null, t: Date.now(), hs };
    if (was) { if (!upd) continue; Object.assign(was, v); if (v.h === null) delete was.hs; if (p.q) was.q = p.q; else delete was.q; if (p.code) was.code = p.code; chg++; } else {
      const x = { id: store.uid(), name: p.name, code: p.code || '', note: '', ...v }; if (p.q) x.q = p.q; if (v.h === null) delete x.hs;
      job.points.push(x); by.set(k, x); add++;
    }
  }
  if (job.crs === 'auto') job.crs = io.jobCrs(job) || 'auto';
  await persist(); drawData(); readout(); toast(`${add} titik ditambah${chg ? `, ${chg} diperbarui` : ''}`); return add + chg;
}
const fieldCtx = {
  current: () => tools.view,
  $, esc, nf, sheet, ask, toast, persist, download, pickFile, savePoints, connectRtk, plans, L, map, crsChanged, baseCrs: BASE_CRS, get crsOptions() { return crsOpts(); }, get surf() { return surf; }, goBounds: (b) => { show('map'); follow(false); map.fitBounds(b, { padding: [40, 90], maxZoom: 20 }); },
  redraw: () => { drawData(); readout(); }, get job() { return job; }, get fix() { return fix; }, get rtk() { return rtk; },
};
const field = initField(fieldCtx), canal = initCanal(fieldCtx), surf = initSurface(fieldCtx);
const tools = initTools({
  plans, field, canal, surf,
  $, esc, nf, sheet, ask, toast, persist, download, pickFile, startGps, startSensors, waiters,
  show, redraw: () => drawData(), goTo: (p) => { show('map'); follow(false); map.setView(latlng(p), 18); },
  get job() { return job; }, get fix() { return fix; }, get rtk() { return rtk; }, get heading() { return heading; }, get tilt() { return tilt; },
});
try { jobs = await store.allJobs(); } catch (e) { console.error(e); toast('Penyimpanan tidak tersedia. Data tidak akan tersimpan.'); }
if (!jobs.length) { jobs = [store.newJob('Job 1')]; store.saveJob(jobs[0]).catch(() => {}); }
job = jobs.find((j) => j.id === localStorage.getItem('patok-job')) || jobs[0]; crsChanged();
for (const id of ['c-crs', 'x-from', 'x-to']) $(id).value = 'utm:48:S';
$('x-to').value = 'latlon';
await tools.load(); await plans.load(); drawData(); readout(); fitJob();
navigator.permissions?.query({ name: 'geolocation' }).then((p) => { if (p.state === 'granted') { if (!job.points.length) follow(true); startGps(); } }).catch(() => {});
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(console.error);
