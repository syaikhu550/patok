// Video tutorial di Panduan: diputar dari internet, atau disimpan di HP atas permintaan pemakai.
// Ganti nama berkas setiap kali videonya berubah supaya salinan lama tidak terpakai.
const FILE = 'video/tutorial-2.mp4', MB = 20, STORE = 'video-patok'; // nama cache sengaja tidak berawalan patok-
export const MARKS = [[0, 'Pembuka', ''], [14.7, 'Memasang di HP', 'mulai'], [54.9, 'Membuat Job', 'job'], [86.6, 'Menu Alat dan panduan', 'alur'], [131.4, 'GPS dan rekam titik', 'peta'], [162.1, 'Impor titik dari CSV', 'titik'], [191.7, 'Waterpass', 'wp'], [270.2, 'Total station', 'ts'], [319.1, 'RTK', 'rtk'], [355.7, 'Saluran irigasi', 'canal'], [433.2, 'Stakeout dengan RTK', 'stake'], [472.3, 'Foto dengan timestamp', 'photo'], [519.7, 'Permukaan, kontur, dan 3D', 'surf'], [564.2, 'Gambar DXF dan peta offline', 'dxf'], [598.7, 'Grid lokal', 'grid'], [628.4, 'Ekspor dan cadangan', ''], [657.8, 'Penutup', '']];
export const markFor = (id) => MARKS.find((m) => m[2] && m[2] === id)?.[0];
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
let url = null, job = null; // alamat blob yang sedang dipakai, unduhan yang sedang berjalan

const stored = async () => { try { return await (await caches.open(STORE)).match(FILE); } catch { return null; } };
async function save(progress) {
  const r = await fetch(FILE); if (!r.ok) throw new Error('Video tidak bisa diunduh'); const all = +r.headers.get('content-length') || MB * 1e6, rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { value, done } = await rd.read(); if (done) break; parts.push(value); n += value.length; progress(Math.min(1, n / all)); }
  const c = await caches.open(STORE); for (const k of await c.keys()) await c.delete(k); await c.put(FILE, new Response(new Blob(parts, { type: 'video/mp4' }), { headers: { 'content-type': 'video/mp4' } }));
}

// start: detik mulai, atau null untuk menunggu pemakai menekan putar
export async function renderVideo(box, start) {
  box.innerHTML = `<video id="gd-v" class="vid" controls playsinline preload="none" poster="video/poster.jpg" aria-label="Video tutorial Patok"></video><p id="vd-s" role="status"></p><div class="row" id="vd-a"></div><h2 class="group">Lompat ke bab</h2><div class="chaps">${MARKS.map(([t, n]) => `<button data-t="${t}"><span>${clock(t)}</span>${n}</button>`).join('')}</div>`;
  const v = box.querySelector('#gd-v'), say = box.querySelector('#vd-s'), act = box.querySelector('#vd-a'), btn = (t, fn, cls = '') => { const b = document.createElement('button'); b.textContent = t; b.className = cls; b.onclick = fn; act.append(b); return b; };
  const go = (t) => { const set = () => { v.currentTime = t; v.play().catch(() => {}); }; if (v.readyState) set(); else { v.addEventListener('loadedmetadata', set, { once: true }); v.preload = 'auto'; v.load(); } v.scrollIntoView({ block: 'nearest' }); };
  async function source(keep = false) {
    const hit = await stored(); if (!v.isConnected) return; const at = v.currentTime; if (url) { URL.revokeObjectURL(url); url = null; }
    if (hit) { url = URL.createObjectURL(await hit.blob()); v.src = url; } else v.src = FILE;
    if (keep && at) v.addEventListener('loadedmetadata', () => { v.currentTime = at; }, { once: true });
    act.replaceChildren();
    if (hit) { say.textContent = 'Tersimpan di HP ini. Bisa ditonton tanpa sinyal.'; btn('Hapus dari HP', async () => { await caches.delete(STORE); source(true); }); } else if (job) follow();
    else { say.textContent = `11 menit, sekitar ${MB} MB. Diputar dari internet, jadi pakai Wi-Fi bila kuota terbatas.`; btn('Simpan untuk ditonton tanpa sinyal', () => { job = { p: 0 }; job.run = save((p) => { job.p = p; }).finally(() => { job = null; }); follow(); }); }
  }
  async function follow() {
    const cur = job, tick = setInterval(() => { say.textContent = `Menyimpan video… ${Math.round(cur.p * 100)}%. Anda boleh membaca bab lain.`; }, 200); act.replaceChildren();
    try { await cur.run; clearInterval(tick); if (v.isConnected) source(true); } catch (e) { clearInterval(tick); console.warn(e); if (!v.isConnected) return; await source(true); say.textContent = e.name === 'QuotaExceededError' ? 'Ruang penyimpanan HP tidak cukup.' : 'Video gagal disimpan. Cek internet, lalu coba lagi.'; }
  }
  v.onerror = () => { if (v.isConnected) say.textContent = navigator.onLine ? 'Video tidak bisa diputar. Coba lagi sebentar lagi.' : 'Video ini perlu internet. Panduan tertulis tetap bisa dibaca tanpa sinyal.'; };
  v.ontimeupdate = () => { let k = 0; MARKS.forEach(([t], i) => { if (v.currentTime >= t - 0.3) k = i; }); box.querySelectorAll('.chaps button').forEach((b, i) => b.classList.toggle('on', i === k && v.currentTime > 0)); };
  box.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => go(+b.dataset.t); });
  await source(); if (start !== null && v.isConnected) go(start);
}
