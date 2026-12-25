// Panduan tertulis di dalam aplikasi. Isinya statis, jadi terbaca tanpa sinyal.
import { icon } from './icons.js';
import { renderVideo, markFor } from './video.js';

const p = (s) => `<p>${s}</p>`, h = (s) => `<h3>${s}</h3>`, li = (a) => a.map((s) => `<li>${s}</li>`).join('');
const ol = (...a) => `<ol>${li(a)}</ol>`, ul = (...a) => `<ul>${li(a)}</ul>`, faq = (q, a) => `<details><summary>${q}</summary><p>${a}</p></details>`;
const tip = (s) => `<div class="box">${icon('tick')}<p>${s}</p></div>`, warn = (s) => `<div class="box warn">${icon('warn')}<p>${s}</p></div>`;
const terms = (...a) => `<dl>${a.map(([t, d]) => `<div class="res"><dt>${t}</dt><dd>${d}</dd></div>`).join('')}</dl>`;
const fig = (svg, cap) => `<figure class="pic"><svg viewBox="0 0 340 ${svg[0]}" role="img" aria-label="${cap}">${svg[1]}</svg><figcaption>${cap}</figcaption></figure>`;
const G = '#0b5d3b', K = '#c4005f', B = '#257de0', O = '#d9591a';
const staff = (x, y, h2) => `<rect x="${x - 4}" y="${y}" width="8" height="${h2}" fill="#fff" stroke="#12211a" stroke-width="1.500"/>${Array.from({ length: Math.floor(h2 / 12) }, (_, i) => `<path d="M${x - 4} ${y + 6 + i * 12}h${i % 2 ? 8 : 4}" stroke="${i % 2 ? '#b3201a' : '#12211a'}" stroke-width="2"/>`).join('')}`;
const FIG = {
  wp: [172, `<path d="M0 150c40-4 60 4 90 0s50-12 90-8 70-14 160-20v50H0z" fill="#e0ede5"/>${staff(48, 38, 112)}${staff(296, 26, 100)}<path d="M52 66H292" stroke="${K}" stroke-width="2" stroke-dasharray="6 5"/><path d="M166 80 148 142M170 80v62M174 80l18 60" stroke="#12211a" stroke-width="2.500"/><rect x="154" y="58" width="32" height="20" rx="4" fill="${G}"/><circle cx="48" cy="66" r="4.500" fill="${K}"/><circle cx="296" cy="66" r="4.500" fill="${K}"/><text x="24" y="26">Belakang</text><text x="280" y="16">Muka</text><text x="196" y="58" class="s">garis bidik</text><text x="34" y="168" class="s">BM</text><text x="252" y="150" class="s">titik bantu</text>`],
  sec: [176, `<path d="M0 72C40 66 70 70 104 70L138 116H200L232 70C270 68 300 62 340 64V176H0z" fill="#fbe3d6"/><path d="M0 72C40 66 70 70 104 70L138 116H200L232 70C270 68 300 62 340 64" fill="none" stroke="${O}" stroke-width="2.500"/><path d="M62 74 74 54H104L150 128H190L236 54H266L278 68" fill="none" stroke="${B}" stroke-width="2.500" stroke-linejoin="round"/><path d="M170 24V146" stroke="${K}" stroke-width="1.500" stroke-dasharray="5 4"/><text x="170" y="18" text-anchor="middle">as · offset 0</text><text x="20" y="40">kiri −</text><text x="284" y="40">kanan +</text><text x="170" y="166" text-anchor="middle" class="s">dasar rencana</text><text x="6" y="92" class="s">tanah asli</text><text x="70" y="46" class="s">tanggul</text>`],
  ts: [176, `<path d="M70 150 150 40" stroke="${K}" stroke-width="2.500" stroke-dasharray="6 5"/><path d="M70 150 290 100" stroke="${B}" stroke-width="2.500"/><path d="M103 104A56 56 0 0 1 125 137.500" fill="none" stroke="#12211a" stroke-width="2"/><path d="m121 128 4.500 10 6-9" fill="none" stroke="#12211a" stroke-width="2"/><circle cx="70" cy="150" r="9" fill="${G}"/><circle cx="150" cy="40" r="7" fill="${K}"/><circle cx="290" cy="100" r="7" fill="${B}"/><text x="26" y="172">Alat berdiri</text><text x="162" y="36">Titik belakang</text><text x="246" y="86">Titik baru</text><text x="130" y="112">sudut Hz</text><text x="170" y="144" class="s">jarak miring</text>`],
  rtk: [172, `<path d="M0 142c60-8 110 4 170-2s110-8 170-4v36H0z" fill="#e0ede5"/><path d="M110 48V140" stroke="#12211a" stroke-width="4"/><path d="M92 48a18 14 0 0 1 36 0z" fill="${G}"/><path d="M146 48V140M140 48h12M140 140h12" stroke="${K}" stroke-width="2"/><text x="158" y="92">tinggi tiang</text><text x="158" y="110" class="s">diisi sekali per pekerjaan</text><path d="M82 28a34 34 0 0 1 56 0M72 18a48 48 0 0 1 76 0" fill="none" stroke="${B}" stroke-width="2"/><circle cx="110" cy="141" r="5" fill="${K}"/><text x="62" y="164" class="s">Z yang direkam = ujung tiang</text>`],
  stake: [150, `<circle cx="72" cy="72" r="50" fill="#fff" stroke="#d3dcd6" stroke-width="3"/><path d="M72 32 92 98 72 86 52 98z" fill="${K}" transform="rotate(38 72 72)"/><circle cx="252" cy="72" r="50" fill="${G}"/><path d="M252 32 272 98 252 86 232 98z" fill="#fff"/><path d="M138 72h44m-10-8 10 8-10 8" fill="none" stroke="#4c5d54" stroke-width="2.500"/><text x="72" y="142" text-anchor="middle">jalan ke arah panah</text><text x="252" y="142" text-anchor="middle">hijau: tepat</text>`],
  tin: [150, `<g fill="none" stroke-width="2"><g stroke="#9db5a8"><path d="M20 30 80 60 140 28zM20 30 60 118 80 60M140 28 80 60 150 100zM60 118 150 100 80 60"/></g><g stroke="#9db5a8"><path d="M200 30H320M200 118H320M200 60H320M200 88H320M200 30 240 60 260 30 290 60 320 30M200 60 230 88 260 60 290 88 320 60M200 88 240 118 260 88 290 118 320 88"/></g><path d="M200 60H320M200 88H320" stroke="${K}" stroke-width="3.500"/></g><text x="82" y="142" text-anchor="middle">tanpa garis patah</text><text x="260" y="142" text-anchor="middle">dengan garis patah</text>`],
};

// id: [ikon, judul, keterangan, tujuan, isi]. tujuan: menu Alat, atau tab:<nama>
export const CHAPTERS = [
  ['Mulai dari sini', [
    ['mulai', 'phone', 'Mulai cepat', 'Lima langkah pertama', 'tab:job', () => ol(
      'Buka tab <b>Job</b>, ketuk <b>Job baru</b>. Beri nama pekerjaan dan pilih sistem koordinat, misalnya UTM 48S.',
      'Buka tab <b>Titik</b>, ketuk <b>Impor titik</b> untuk memasukkan BM dan titik yang sudah ada dari CSV. Kalau belum punya, lewati.',
      'Buka tab <b>Peta</b> dan ketuk tombol bidik di kanan atas. Posisi Anda tampil sebagai titik biru.',
      'Buka tab <b>Alat</b> dan pilih alat ukur yang Anda pakai: Waterpass, Total station, atau RTK.',
      'Setiap selesai bekerja, buka tab <b>Job</b>, ketuk nama Job, lalu <b>Unduh cadangan</b>.')
      + tip('Tombol <b>?</b> di pojok kanan atas tiap layar membuka panduan untuk layar itu.')
      + h('Sebelum berangkat ke lapangan') + ul('Tab Job → <b>Periksa perangkat</b>. Pastikan "Siap tanpa sinyal" tercentang.', 'Buka daerah kerja di Peta selagi ada internet supaya petanya tersimpan.', 'Isi baterai penuh. GPS dan layar yang terus menyala cepat menghabiskan daya.')
      + warn('Data hanya tersimpan di HP ini. Menghapus data browser atau aplikasi ikut menghapus semua Job.')],
    ['video', 'play', 'Video tutorial', '15 bab, 11 menit', null, () => ''],
    ['alur', 'canal', 'Alur saluran irigasi', 'Dari BM sampai patok', 'tab:tools', () => p('Urutan yang umum dipakai. Langkah yang sudah ada datanya tercentang di puncak tab Alat.') + ol(
      '<b>Titik dan BM.</b> Impor atau rekam BM dan titik as saluran. Beri kode yang sama untuk titik sejenis, misalnya <b>AS</b> untuk as, <b>TKI</b> dan <b>TKA</b> untuk tepi tanggul kiri dan kanan.',
      '<b>Waterpass.</b> Ukur elevasi dari BM. Isi STA dan offset pada bacaan tengah supaya langsung menjadi penampang.',
      '<b>Rencana.</b> Di <b>Saluran irigasi</b>, tentukan as saluran, lalu isi dimensi dan elevasi dasar rencana.',
      '<b>Penampang.</b> Ambil tanah asli dari waterpass, titik Job, atau permukaan. Potongan dan volumenya langsung jadi.',
      '<b>Stakeout.</b> Buat titik stakeout, lalu patok di lapangan dengan RTK.')
      + fig(FIG.sec, 'Penampang dilihat ke arah hilir. Offset kiri negatif, kanan positif.')],
  ]],
  ['Layar utama', [
    ['peta', 'raster', 'Peta', 'Rekam titik, jalur, gambar', 'tab:map', () => h('Rekam titik') + ol('Ketuk <b>Rekam titik</b> dan berdiri diam. Bacaan dirata-rata selama jendela terbuka.', 'Isi nama dan kode, lalu ketuk <b>Simpan</b>.')
      + warn('GPS HP meleset beberapa meter, dan tingginya lebih kasar lagi. Pakai untuk orientasi, bukan untuk elevasi atau mematok.')
      + h('Jalur dan gambar') + ul('<b>Jalur</b> merekam lintasan saat Anda berjalan. Biarkan layar menyala; browser menghentikan GPS bila layar mati.', '<b>Gambar</b> membuat garis atau batas. Geser peta sampai silang di tengah tepat, ketuk <b>Tambah sudut</b>, ulangi, lalu simpan.')
      + h('Tombol di kanan') + ul('Bidik: ke posisi Anda.', 'Lapisan: ganti peta dasar, tampilkan gambar dan kontur, atau sembunyikan titik.', 'Bingkai: tampilkan semua data Job.')],
    ['titik', 'pts', 'Titik dan garis', 'Impor, ekspor, ubah data', 'tab:pts', () => h('Impor') + ol('Ketuk <b>Impor titik</b>.', 'Cocokkan susunan kolom dengan berkas Anda, dan pilih sistem koordinatnya.', 'Pilih berkas CSV, TXT, GPX, atau STR Surpac.')
      + tip('Bila semua baris ditolak, biasanya kolom E dan N tertukar atau zonanya salah.')
      + h('Ekspor') + ul('<b>CSV lengkap</b> untuk Excel.', '<b>Titik PNEZD</b> untuk Civil 3D.', '<b>Leica GSI-16</b> dan <b>Sokkia SDR33</b> untuk total station. Coba dulu dengan 2–3 titik dan cek urutan E dan N di alat.', '<b>DXF</b> untuk AutoCAD, <b>KML</b> untuk Google Earth.')
      + p('Ketuk satu titik untuk mengubah nama, melihatnya di peta, atau memulai stakeout ke titik itu.')],
    ['konversi', 'grid', 'Konversi koordinat', 'UTM, TM-3, MGRS, derajat', 'tab:conv', () => ol('Pilih jenis masukan di atas: Lintang/Bujur, UTM / TM-3, atau MGRS.', 'Ketik koordinatnya. Hasil di semua sistem langsung tampil.', 'Ketuk <b>Salin</b>, <b>Simpan ke Job</b>, atau <b>Lihat di peta</b>.') + p('Untuk banyak titik, pakai <b>Konversi berkas CSV</b> di bagian bawah.') + warn('DGN95 dianggap sama dengan WGS84. Koordinat dari datum lama seperti ID74 perlu dihitung ulang dulu dengan aplikasi lain.')],
    ['job', 'job', 'Job dan cadangan', 'Simpan dan pindahkan data', 'tab:job', () => p('Satu Job menampung semua data satu pekerjaan: titik, buku ukur, saluran, foto, dan catatan.')
      + h('Membuat cadangan') + ol('Ketuk nama Job.', 'Ketuk <b>Unduh cadangan</b>. Berkasnya masuk ke folder unduhan.', 'Kirim ke email atau komputer Anda.')
      + h('Memindahkan ke HP lain') + p('Kirim berkas cadangannya ke HP tujuan, lalu ketuk <b>Buka cadangan</b> di sana.')
      + warn('Gambar DXF dan peta offline tidak ikut di cadangan karena ukurannya besar. Simpan berkas aslinya.')],
  ]],
  ['Alat ukur', [
    ['wp', 'wp', 'Waterpass', 'Buku ukur dan elevasi', 'wp', () => fig(FIG.wp, 'Alat di tengah. Baca belakang ke titik yang sudah diketahui, lalu muka ke titik berikutnya.')
      + ol('Ketuk <b>Buku ukur baru</b>. Isi nama dan elevasi BM awal. Isi BM akhir hanya bila tidak kembali ke BM awal.',
        '<b>Belakang:</b> baca rambu di BM. Isi benang atas, tengah, dan bawah.',
        '<b>Tengah:</b> baca titik-titik detail. Untuk penampang saluran, isi juga STA dan offset.',
        '<b>Muka:</b> baca titik bantu sebelum memindahkan alat.',
        'Pindahkan alat, lalu baca <b>belakang</b> ke titik bantu yang sama. Ulangi sampai tiba di BM penutup.')
      + h('Mengetik bacaan') + ul('<b>1234</b> dibaca 1,234 m. Boleh juga mengetik <b>1,234</b>.', 'Bila benang tengah dikosongkan, dipakai rata-rata benang atas dan bawah.', 'Jarak optis dihitung dari selisih benang atas dan bawah × 100.')
      + h('Membaca hasil') + ul('<b>Salah penutup</b> yang memenuhi toleransi dibagikan otomatis menurut jarak.', 'Bila tidak memenuhi, elevasi tidak dikoreksi. Cari salah bacanya atau ukur ulang.', '<b>Pakai elevasi</b> memindahkan hasil ke titik Job yang namanya sama.')
      + tip('Usahakan jumlah jarak belakang dan muka hampir sama. Ini menghilangkan galat garis bidik alat.')
      + p('Toleransi awalnya 10 mm × √jarak km. Ubah lewat <b>Atur</b> sesuai spesifikasi pekerjaan.')],
    ['ts', 'ts', 'Total station', 'Bidikan, GSI, dan SDR33', 'ts', () => fig(FIG.ts, 'Sudut dihitung dari titik belakang ke titik baru, searah jarum jam.')
      + ol('Ketuk <b>Buku ukur baru</b>, lalu <b>Alat berdiri baru</b>.', 'Isi titik tempat alat, tinggi alat, dan titik belakang. Koordinatnya diambil dari Job.', 'Ketuk <b>Tambah bidikan</b>. Bidik titik belakang dulu untuk mengecek, lalu titik-titik detail.', 'Periksa baris <b>Cek</b>. Merah berarti selisihnya lebih dari 3 cm: periksa titik, tinggi alat, dan tinggi prisma.', 'Ketuk <b>Simpan titik ke Job</b>.')
      + h('Mengetik sudut') + p('Tulis derajat, menit, detik dengan spasi: <b>45 30 10</b>. Satu angka saja dibaca sebagai derajat desimal. Sudut vertikal memakai zenit: 90° berarti mendatar.')
      + h('Dari berkas alat') + p('Ketuk <b>Impor berkas</b> untuk GSI-8, GSI-16, atau SDR33. Satuannya harus meter dan derajat.')
      + warn('Bila faktor skala atau koreksi refraksi sudah aktif di alat, matikan pilihannya di <b>Atur</b> supaya tidak dihitung dua kali.')],
    ['poly', 'poly', 'Poligon', 'Titik kontrol dan Bowditch', 'poly', () => p('Menghitung koordinat titik kontrol dari sudut dan jarak, lalu membagi salah penutupnya dengan cara Bowditch.') + ul('<b>Tertutup:</b> kembali ke titik awal. Isi koordinat titik 1 dan azimut ke titik 2.', '<b>Terikat:</b> berakhir di titik lain yang koordinatnya diketahui.') + ol('Ketuk <b>Poligon baru</b>, pilih jenisnya, dan isi titik awal.', 'Ketuk <b>Tambah titik</b>. Isi sudut dari titik belakang ke titik muka, dan jarak datarnya.', 'Bila sudut dan jarak memenuhi toleransi, ketuk <b>Simpan titik ke Job</b>.')],
    ['rtk', 'rtk', 'RTK', 'Sambungan, CSV, ikat BM', 'rtk', () => fig(FIG.rtk, 'Tinggi tiang dikurangkan otomatis dari tinggi antena.')
      + h('Tiga cara memasukkan data') + ul('<b>Langsung:</b> ketuk Bluetooth LE atau Serial / USB. Hanya untuk receiver yang mengirim NMEA. Tidak tersedia di iPhone.', '<b>CSV:</b> ukur dengan controller seperti biasa, lalu <b>Impor CSV dari controller</b>.', '<b>Lokasi tiruan</b> (Android): aplikasi receiver mengirim posisi sebagai lokasi HP. Status Fix dipantau di aplikasi itu.')
      + h('Setelah tersambung') + ol('Ketuk <b>Atur</b>, isi tinggi tiang. Isi 0 bila controller sudah menguranginya.', 'Tunggu status <b>Fix</b>. Titik Float ditolak.', 'Di Peta, letakkan tiang di BM, lalu <b>Rekam titik</b>.', 'Kembali ke RTK, ketuk <b>Ikat ke BM</b>, dan isi elevasi BM sebenarnya. Semua titik RTK di Job ikut digeser.')
      + warn('Tanpa diikat ke BM, elevasi RTK bisa berbeda dari elevasi waterpass karena model geoidnya.')],
  ]],
  ['Saluran dan permukaan', [
    ['canal', 'canal', 'Saluran irigasi', 'Potongan, volume, gambar', 'canal', () => fig(FIG.sec, 'Jingga: tanah asli. Biru: rencana.')
      + ol('Ketuk <b>Saluran baru</b> dan beri nama.', '<b>As saluran:</b> pilih garis dari Peta, atau titik yang kodenya sama. Arah garis menentukan arah STA.', '<b>Rencana:</b> isi lebar dasar, talud, tinggi air, jagaan, dan tanggul. Elevasi dasar ditulis per baris, misalnya <b>0+000 12,500</b>.', 'Ambil tanah asli <b>Dari waterpass</b>, <b>Dari titik Job</b>, <b>Dari permukaan</b>, atau <b>Ketik</b>.', 'Periksa potongan di tiap STA, lalu unduh <b>PDF gambar</b>, <b>DXF</b>, atau <b>CSV volume</b>.')
      + h('Bangunan terjun') + p('Tulis STA yang sama dua kali di elevasi dasar: elevasi hulu, lalu elevasi hilir. Buat juga penampang tepat di STA itu supaya volumenya tepat.')
      + h('Arti peringatan') + ul('<b>Data tanah kurang lebar:</b> talud rencana melewati titik terluar Anda. Ukur lebih ke samping.', '<b>Di luar rencana dasar:</b> STA penampang tidak tercakup elevasi dasar.')
      + warn('Volume memakai luas rata-rata. Kembang susut tanah dan tebal pasangan belum dihitung.')],
    ['stake', 'stake', 'Stakeout', 'Mematok di lapangan', 'tab:map', () => fig(FIG.stake, 'Panah menunjuk ke titik tujuan. Lingkaran hijau berarti posisinya tepat.')
      + ol('Untuk saluran, buka Saluran irigasi dan ketuk <b>Titik stakeout</b>. Titik as, dasar, dan tepi tanggul dibuat beserta elevasi rencananya.', 'Sambungkan RTK dan tunggu status Fix.', 'Di Peta, ketuk <b>Stakeout</b>, lalu cari titiknya, misalnya <b>0+050 AS</b>.', 'Jalan mengikuti panah sampai lingkaran hijau.', 'Baca <b>Gali</b> atau <b>Timbun</b>: selisih dari posisi sekarang ke elevasi rencana.', 'Ketuk <b>Titik berikutnya</b>.')
      + p('Dengan RTK, hijau berarti dalam 3 cm. Dengan GPS HP hanya 2–5 m, jadi jangan dipakai untuk mematok.') + tip('Panah mengikuti utara. Ketuk <b>Pakai kompas</b> supaya mengikuti arah HP.')],
    ['surf', 'surf', 'Permukaan dan kontur', 'Model 3D dan volume', 'surf', () => p('Membuat model tanah dari titik berelevasi: kontur, tampilan 3D, dan volume.') + fig(FIG.tin, 'Garis patah menjaga bentuk tepi dan dasar saluran.')
      + ol('Ketuk <b>Permukaan baru</b>.', 'Isi <b>Kode garis patah</b>, misalnya <b>TKI, DKI, DKA, TKA</b>. Titik berkode sama dihubungkan urut nama.', 'Ketuk <b>Lihat 3D</b> atau <b>Kontur di peta</b>.', 'Isi elevasi acuan untuk melihat volume di atas dan di bawahnya.')
      + warn('Tanpa garis patah, segitiga bisa memotong saluran dan volumenya salah jauh.') + p('<b>LandXML</b> membawa permukaan ini ke Civil 3D.')],
    ['prof', 'prof', 'Profil elevasi', 'Potongan sepanjang garis', 'prof', () => ol('Gambar garis di Peta, rekam jalur, atau pakai as saluran.', 'Buka Profil elevasi. Pilih sumber elevasi: permukaan, GeoTIFF elevasi, atau elevasi garis itu sendiri.', 'Ketuk grafik untuk membaca nilai. Ketuk <b>CSV</b> untuk mengunduhnya.')],
    ['grid', 'grid', 'Grid lokal', 'Koordinat proyek sendiri', 'grid', () => p('Dipakai bila proyek punya koordinat sendiri, misalnya BM bernilai 1000, 1000.') + ol('Rekam atau impor titik yang koordinat lokalnya diketahui.', 'Ketuk <b>Grid lokal baru</b>, beri nama.', 'Ketuk <b>Tambah titik kalibrasi</b>, pilih titik Job, dan isi E dan N lokalnya. Ulangi untuk 3 titik atau lebih.', 'Periksa <b>Selisih terbesar</b>. Bila wajar, ketuk <b>Pakai untuk Job ini</b>.') + warn('Hanya E dan N yang diubah. Elevasi tetap diikat lewat menu RTK.')],
  ]],
  ['Data lapangan', [
    ['photo', 'photo', 'Foto, catatan, checklist', 'Dokumentasi lapangan', 'photo', () => h('Foto lapangan') + p('Foto disimpan bersama waktu, posisi, dan catatan. <b>Cetak timestamp di foto</b> menulis jam, tanggal, koordinat, dan nama Job langsung di gambar.') + ol('Ketuk <b>Ambil foto</b>. Tunggu posisinya muncul di bawah pratinjau.', 'Pilih ukuran timestamp dan isinya. Pratinjau langsung berubah.', 'Isi catatan, misalnya STA dan bagian salurannya, lalu ketuk <b>Simpan foto</b>.') + warn('Jam timestamp mengikuti jam HP. Nyalakan waktu otomatis di pengaturan HP. Timestamp yang sudah tercetak tidak bisa dihapus dari foto.') + h('Catatan survei') + p('Tulis kondisi lapangan. Posisinya bisa ikut disimpan.') + h('Checklist') + p('Ada tiga jenis: sebelum terbang UAV, sesudah terbang UAV, dan survei darat. Tandai tiap butir, lalu unduh sebagai PDF.')],
    ['dxf', 'dxf', 'Gambar DXF', 'Buka, ukur, tampilkan di peta', 'dxf', () => ol('Ketuk <b>Buka DXF</b> dan pilih berkasnya.', 'Ketuk gambar untuk membaca koordinat. Ketukan menempel ke ujung, tengah, atau pusat objek.', '<b>Ukur</b> menghitung jarak, azimut, dan luas.', '<b>Di peta</b> menampilkan gambar bersama posisi Anda.') + p('Berkas DWG harus disimpan sebagai DXF ASCII dulu. Gambar yang memakai koordinat lokal perlu Grid lokal supaya bisa tampil di peta.')],
    ['raster', 'raster', 'Peta offline', 'Citra tanpa sinyal', 'raster', () => p('Tambahkan peta atau citra Anda sendiri untuk daerah tanpa sinyal.') + ul('<b>MBTiles</b> berisi gambar, bukan vektor.', '<b>GeoTIFF</b>, misalnya ortofoto drone atau data elevasi.', '<b>GeoPDF</b>, yaitu PDF yang memuat posisi.') + tip('Pindahkan berkasnya ke HP selagi ada Wi-Fi. Berkas besar perlu waktu saat pertama dibuka.')],
    ['level', 'level', 'Kompas dan klinometer', 'Arah dan kemiringan', 'level', () => p('Mengukur arah dan kemiringan memakai sensor HP. Untuk bidang miring, letakkan punggung HP rata di permukaannya, lalu ketuk <b>Tahan</b>.') + warn('Arahnya memakai utara magnetik. Jauhkan dari besi dan kendaraan, dan gerakkan HP membentuk angka 8 bila melenceng.')],
    ['hitung', 'sci', 'Kalkulator dan hitungan', 'Azimut, polar, kemiringan', 'survey', () => ul('<b>Hitungan survei:</b> azimut dan jarak antara dua titik, titik baru dari azimut dan jarak, serta kemiringan.', '<b>Kalkulator ilmiah:</b> sudut dalam derajat. DMS ditulis <b>12°30\'15"</b>.')],
  ]],
  ['Bantuan', [
    ['masalah', 'help', 'Masalah umum', 'Bila ada yang tidak jalan', null, () => faq('GPS tidak muncul', 'Pastikan lokasi HP aktif dan izinnya diberikan untuk aplikasi ini. Coba di tempat terbuka dan tunggu 1–2 menit.')
      + faq('Peta kosong di lapangan', 'Peta hanya tersimpan untuk daerah yang pernah dibuka saat ada internet. Titik dan alat ukur tetap jalan tanpa peta. Untuk citra, pakai menu Peta offline.')
      + faq('Titik impor muncul jauh dari lokasi', 'Zona UTM atau urutan kolom E dan N salah. Hapus titiknya, lalu impor ulang dengan pilihan yang benar.')
      + faq('Waterpass tidak memenuhi toleransi', 'Cek baris yang ditandai merah, dan cocokkan benang tengah dengan rata-rata benang atas dan bawah. Bila semuanya benar, ukur ulang.')
      + faq('Receiver RTK tidak tersambung', 'Banyak receiver memakai Bluetooth lama yang tidak bisa dibuka browser. Pakai impor CSV, atau lokasi tiruan di Android.')
      + faq('Titik RTK tidak mau direkam', 'Statusnya belum Fix. Tunggu, pindah dari pohon atau bangunan, dan cek koneksi koreksi di receiver.')
      + faq('Panah stakeout berputar-putar', 'Kompas terganggu besi atau kendaraan. Lihat arah Utara/Selatan dan Timur/Barat dalam angka.')
      + faq('Aplikasi terasa lama atau versi lama', 'Buka selagi ada internet, tunggu pesan versi baru, lalu tutup dan buka lagi.')
      + p('Bila masih bermasalah, buka tab Job → <b>Periksa perangkat</b> → <b>Salin hasil</b>, dan kirimkan ke pembuat aplikasi.')],
    ['istilah', 'note', 'Arti istilah', 'STA, BM, offset, dan lainnya', null, () => terms(['As', 'Garis tengah saluran'], ['BM', 'Titik tetap yang elevasinya sudah diketahui (<i>benchmark</i>)'], ['STA', 'Jarak sepanjang as. 0+050 berarti 50 m dari awal'], ['Offset', 'Jarak tegak lurus dari as. Kiri negatif, kanan positif'], ['Slag', 'Satu kali alat waterpass berdiri: belakang dan muka'], ['BA, BT, BB', 'Benang atas, tengah, dan bawah pada rambu'], ['Salah penutup', 'Selisih elevasi hasil ukur dengan elevasi BM penutup'], ['Talud 1 : m', 'Turun 1 m setiap mendatar m meter'], ['Jagaan', 'Jarak dari muka air rencana ke puncak tanggul'], ['Fix / Float', 'Status RTK. Fix teliti sampai sentimeter, Float belum'], ['Undulasi geoid', 'Beda tinggi elipsoid dengan elevasi'], ['Garis patah', 'Garis tepi yang tidak boleh dipotong segitiga permukaan'], ['Grid lokal', 'Koordinat khusus proyek, bukan UTM atau TM-3'])],
  ]],
];
const FLAT = new Map(CHAPTERS.flatMap(([, l]) => l).map((c) => [c[0], c]));
const ALIAS = { note: 'photo', check: 'photo', sci: 'hitung', survey: 'hitung' };
export const chapterFor = (v) => ALIAS[v] || (FLAT.has(v) ? v : 'mulai');
const plain = (h2) => h2.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// go(tujuan) membuka menu atau tab; show(id) membuka bab
let seek = null; // detik yang diminta dari bab tertulis
export function renderGuide(box, id, { esc, go, show }) {
  const row = ([k, ic, t, s], extra = '') => `<button class="wideitem" data-ch="${k}"><span class="chip">${icon(ic)}</span><span><b>${t}</b><small>${extra || s}</small></span>${icon('next')}</button>`;
  const bind = (el) => el.querySelectorAll('[data-ch]').forEach((b) => { b.onclick = () => show(b.dataset.ch); });
  const c = FLAT.get(id);
  if (!c) {
    const all = CHAPTERS.map(([g, l]) => `<h2 class="group">${g}</h2>${l.map((x) => row(x)).join('')}`).join('');
    box.innerHTML = `<label class="field">Cari di panduan<input id="gd-q" type="search" placeholder="mis. toleransi, BM, CSV" autocomplete="off"></label><div id="gd-l">${all}</div>`;
    const out = box.querySelector('#gd-l'); bind(out);
    box.querySelector('#gd-q').oninput = (e) => {
      const q = e.target.value.trim().toLowerCase(); if (!q) { out.innerHTML = all; bind(out); return; }
      const hit = [...FLAT.values()].map((x) => { const t = plain(x[5]()), i = t.toLowerCase().indexOf(q), n = x[2].toLowerCase().includes(q); if (i < 0 && !n) return null; const a = Math.max(0, i - 30); return [n ? 0 : 1, x, i < 0 ? '' : `${a ? '…' : ''}${esc(t.slice(a, i))}<mark>${esc(t.slice(i, i + q.length))}</mark>${esc(t.slice(i + q.length, i + q.length + 60))}…`]; }).filter(Boolean).sort((a, b) => a[0] - b[0]);
      out.innerHTML = hit.map(([, x, s]) => row(x, s)).join('') || '<p class="blank">Tidak ditemukan. Coba kata lain yang lebih pendek.</p>'; bind(out);
    };
    return;
  }
  if (id === 'video') { const t = seek; seek = null; renderVideo(box, t); return; }
  const at = markFor(id), keys = [...FLAT.keys()].filter((k) => k !== 'video'), nx = FLAT.get(keys[keys.indexOf(id) + 1]), dest = { 'tab:job': 'Buka Job', 'tab:tools': 'Buka Alat', 'tab:map': 'Buka Peta', 'tab:pts': 'Buka Titik', 'tab:conv': 'Buka Konversi' }[c[4]] || (c[4] && `Buka ${c[2]}`);
  box.innerHTML = `${at === undefined ? '' : `<button class="watch" id="gd-w">${icon('play')}<span>Tonton di video</span><small>menit ${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')}</small></button>`}<div class="guide">${c[5]()}</div>${c[4] ? `<button class="primary wide" id="gd-go">${{ photo: 'Buka Foto lapangan', survey: 'Buka Hitungan survei' }[c[4]] || dest}</button>` : ''}${nx ? `<h2 class="group">Bab berikutnya</h2>${row(nx)}` : ''}`;
  if (at !== undefined) box.querySelector('#gd-w').onclick = () => { seek = at; show('video'); };
  if (c[4]) box.querySelector('#gd-go').onclick = () => go(c[4]); bind(box);
}
export const chapterTitle = (id) => FLAT.get(id)?.[2];
