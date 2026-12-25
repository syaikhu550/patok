// Pemasangan ke layar utama, pembaruan versi, dan pemeriksaan kemampuan perangkat.
let prompt = null, ready = () => {};
// Harus didengar sejak awal; browser hanya mengirimnya sekali
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; ready(); });
window.addEventListener('appinstalled', () => { prompt = null; ready(); });
export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function initDevice({ $, esc, nf, sheet, toast }) {
  function render() {
    const box = $('app-box'); if (!box) return;
    const how = installed() ? '<p>Aplikasi sudah terpasang di perangkat ini.</p>'
      : prompt ? '<button id="ap-go" class="primary">Pasang di perangkat ini</button>'
        : ios() ? '<p>Untuk memasang di iPhone: buka alamat ini di Safari, ketuk tombol Bagikan, lalu pilih Tambah ke Layar Utama.</p>'
          : '<p>Untuk memasang di Android: buka alamat ini di Chrome, ketuk menu titik tiga, lalu pilih Instal aplikasi atau Tambahkan ke layar utama.</p>';
    box.innerHTML = `<h2>Aplikasi</h2>${how}<div class="row gap"><button id="ap-chk">Periksa perangkat</button></div>`;
    if ($('ap-go')) $('ap-go').onclick = async () => { const p = prompt; prompt = null; await p.prompt(); await p.userChoice; render(); };
    $('ap-chk').onclick = check;
  }
  ready = render;

  const wait = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));
  async function offline() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return [false, 'tidak didukung di alamat ini'];
    const reg = await navigator.serviceWorker.getRegistration(), name = (await caches.keys()).find((k) => /^patok-v\d+$/.test(k)), n = name ? (await (await caches.open(name)).keys()).length : 0;
    return reg?.active && navigator.serviceWorker.controller && n > 30 ? [true, `siap (${name.slice(6)})`] : [false, 'belum siap. Tunggu sebentar, lalu tutup dan buka lagi'];
  }
  const gps = () => new Promise((res) => {
    if (!navigator.geolocation || !window.isSecureContext) { res([false, 'perlu alamat HTTPS']); return; }
    const end = (v) => { navigator.geolocation.clearWatch(id); res(v); }, id = navigator.geolocation.watchPosition((p) => end([p.coords.accuracy <= 20, `± ${nf(p.coords.accuracy, 1)} m${p.coords.altitude === null ? ', tanpa tinggi' : ''}`]), (e) => end([false, e.code === 1 ? 'izin lokasi ditolak' : 'belum dapat posisi. Coba di tempat terbuka']), { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
  });
  async function sensor() {
    if (!window.DeviceOrientationEvent) return [false, 'tidak ada'];
    try { if (DeviceOrientationEvent.requestPermission && await DeviceOrientationEvent.requestPermission() !== 'granted') return [false, 'izin ditolak']; } catch { return [false, 'izin ditolak']; }
    return new Promise((res) => {
      let tilt = false; const types = ['deviceorientationabsolute', 'deviceorientation'], end = (v) => { types.forEach((t) => removeEventListener(t, on)); res(v); };
      const on = (e) => { if (e.beta === null) return; tilt = true; if (e.webkitCompassHeading >= 0 || (e.absolute && e.alpha !== null)) end([true, 'kompas dan kemiringan']); };
      types.forEach((t) => addEventListener(t, on)); setTimeout(() => end(tilt ? [true, 'kemiringan saja, tanpa kompas'] : [false, 'tidak ada bacaan']), 2500);
    });
  }
  async function space() { const e = await navigator.storage?.estimate?.(), p = await navigator.storage?.persisted?.(); return e?.quota ? [e.quota - e.usage > 2e8, `${nf((e.quota - e.usage) / 1e9, 1)} GB kosong${p ? ', permanen' : ', bisa dihapus browser bila penuh'}`] : [null, 'tidak diketahui']; }
  async function direct() { const b = navigator.bluetooth && (await (navigator.bluetooth.getAvailability?.() ?? true)), s = 'serial' in navigator; return b || s ? [true, [b && 'Bluetooth LE', s && 'serial'].filter(Boolean).join(' dan ')] : [false, 'tidak didukung. Pakai CSV atau lokasi tiruan']; }
  function webgl() { const c = document.createElement('canvas').getContext('webgl'); c?.getExtension('WEBGL_lose_context')?.loseContext(); return [Boolean(c), c ? 'didukung' : 'tidak didukung']; }
  async function check() {
    const list = [['Alamat aman (HTTPS)', () => [window.isSecureContext, window.isSecureContext ? 'ya' : 'tidak. GPS dan pemasangan tidak akan jalan']], ['Terpasang', () => [installed() || null, installed() ? 'ya' : 'masih dibuka di browser']], ['Siap tanpa sinyal', offline], ['Sensor arah', sensor], ['Penyimpanan', space], ['Tampilan 3D', webgl], ['Sambungan RTK langsung', direct], ['Layar tetap menyala', () => ['wakeLock' in navigator, 'wakeLock' in navigator ? 'didukung' : 'tidak. Atur layar agar tidak mati sendiri']], ['GPS', gps]];
    const out = list.map(([n]) => [n, null, 'memeriksa…']), draw = () => { if (!$('ck-l')) return; $('ck-l').innerHTML = out.map(([n, ok, t]) => `<div class="res"><dt>${n}</dt><dd class="${ok === false ? 'err' : ''}">${ok ? '✓ ' : ok === false ? '✕ ' : ''}${esc(t)}</dd></div>`).join(''); };
    const done = sheet('<h2>Periksa perangkat</h2><p>Izinkan lokasi bila diminta. GPS bisa perlu 20 detik.</p><dl id="ck-l"></dl><div class="row"><button type="button" id="ck-c">Salin hasil</button><button class="primary" value="">Tutup</button></div>', (d) => {
      draw(); $('ck-c').onclick = async () => { try { await navigator.clipboard.writeText([navigator.userAgent, `${screen.width}×${screen.height}`, ...out.map(([n, ok, t]) => `${n}: ${ok === false ? 'TIDAK, ' : ''}${t}`)].join('\n')); toast('Hasil disalin'); $('ck-c').textContent = 'Tersalin'; } catch { $('ck-c').textContent = 'Tidak bisa menyalin'; } };
    });
    await Promise.all(list.map(async ([, fn], i) => { try { const [ok, t] = await Promise.race([Promise.resolve(fn()), wait(25000, [false, 'tidak menjawab'])]); out[i][1] = ok; out[i][2] = t; } catch (e) { out[i][1] = false; out[i][2] = e.message; } draw(); }));
    await done;
  }
  // Versi baru terpasang di latar; dipakai setelah aplikasi dibuka ulang
  let had = Boolean(navigator.serviceWorker?.controller);
  navigator.serviceWorker?.addEventListener('controllerchange', () => { toast(had ? 'Versi baru sudah terpasang. Tutup lalu buka lagi aplikasinya.' : 'Aplikasi sudah tersimpan dan siap dipakai tanpa sinyal.'); had = true; });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {}); });
  render(); return { render };
}
