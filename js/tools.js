// Tab Alat: foto, catatan, checklist, kompas/klinometer, kalkulator.
import * as geo from './geo.js';
import * as io from './io.js';
import * as store from './store.js';
import * as calc from './calc.js';
import { addExif, exifTime, zip, unzip, Pdf } from './media.js';
import { TEMPLATES, STATUS } from './checklists.js';
import { icon } from './icons.js';
import { level } from './survey.js';
import { renderGuide, chapterFor, chapterTitle } from './guide.js';

export function initTools(ctx) {
  const { $, esc, nf, sheet, ask, toast, persist, download, pickFile } = ctx;
  let photos = [], view = null, urls = [], locked = null, ans = 0;
  const when = (t, lang = 'id') => new Date(t).toLocaleString(lang === 'en' ? 'en-GB' : 'id-ID', { dateStyle: 'medium', timeStyle: 'short' });
  const url = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
  const hasPos = (p) => Number.isFinite(p.lat);
  const grid = (p) => { const c = io.jobCrs(ctx.job) || geo.utmCodeFor(p.lat, p.lon), q = geo.project(p.lat, p.lon, c); return `E ${nf(q.e, 1)} N ${nf(q.n, 1)} (${geo.crsName(c)})`; };
  const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
  const fileSafe = (s) => s.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
  const stamp = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
  const photoNames = (list) => { const used = new Set(); return list.map((p) => { const b = `foto_${stamp(p.t)}`; let n = b, k = 2; while (used.has(n)) n = `${b}_${k++}`; used.add(n); return `${n}.jpg`; }); };

  // ---------- Kerangka ----------
  // Kelompok menu: [kunci, nama, keterangan]
  const MENU = [
    ['Alat ukur', [['wp', 'Waterpass', () => `${ctx.job.levels.length} buku ukur`], ['ts', 'Total station', () => `${ctx.job.stations.length} buku ukur`], ['rtk', 'RTK', () => (ctx.rtk ? `tersambung ke ${ctx.rtk.name}` : 'sambung atau impor CSV')], ['poly', 'Poligon', () => `${ctx.job.traverses.length} poligon`]]],
    ['Saluran dan permukaan', [['canal', 'Saluran irigasi', () => `${ctx.job.canals.length} saluran`], ['surf', 'Permukaan dan kontur', () => `${ctx.job.surfaces.length} permukaan`], ['prof', 'Profil elevasi', () => 'sepanjang garis atau jalur'], ['grid', 'Grid lokal', () => `${ctx.job.grids.length} kalibrasi`]]],
    ['Data lapangan', [['photo', 'Foto lapangan', () => `${photos.length} foto`], ['note', 'Catatan survei', () => `${ctx.job.notes.length} catatan`], ['check', 'Checklist', () => `${ctx.job.checklists.length} checklist`], ['dxf', 'Gambar DXF', () => `${ctx.plans.count(true)} gambar`], ['raster', 'Peta offline', () => `${ctx.plans.count(false)} berkas`]]],
    ['Hitungan', [['level', 'Kompas dan klinometer', () => 'arah, kemiringan, strike/dip'], ['sci', 'Kalkulator ilmiah', () => 'sin, DMS, akar, pangkat'], ['survey', 'Hitungan survei', () => 'azimut, polar, kemiringan']]],
  ];
  const NAMES = new Map(MENU.flatMap(([, l]) => l).map(([k, n]) => [k, n]));
  // Langkah saluran dinyatakan selesai dari datanya, bukan dari tombol
  function flow() {
    const j = ctx.job, c = j.canals, st = [['pts', 'Titik', 'pts', j.points.some((p) => p.h !== null)], ['wp', 'Waterpass', 'wp', j.levels.some((b) => { const r = level(b); return r.f !== null && r.ok !== false; })],
      ['canal', 'Rencana', 'dxf', c.some((x) => x.axis && x.design)], ['canal', 'Penampang', 'canal', c.some((x) => x.sections.length > 1)], ['stake', 'Stakeout', 'stake', j.points.some((p) => /^RENCANA_/.test(p.code))]], now = st.findIndex((x) => !x[3]);
    return `<section class="flow"><b>Alur saluran irigasi</b><p>${now < 0 ? 'Semua langkah sudah ada datanya.' : `Berikutnya: ${st[now][1].toLowerCase()}.`}</p><div class="steps">${st.map(([k, n, ic, ok], i) => `<button class="step ${ok ? 'done' : i === now ? 'now' : ''}" data-step="${k}" aria-label="${n}, ${ok ? 'sudah ada' : 'belum ada'}"><i>${icon(ok ? 'tick' : ic)}</i>${n}</button>`).join('')}</div></section>`;
  }
  let prior = null, chapter = null, from = null; // bab panduan yang terbuka, dan layar asal
  function open(v) {
    urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; view = v; locked = null; ctx.plans.leave(); ctx.field.leave(); ctx.surf.leave();
    const el = $('u-view'), band = (back, t, sub, help) => `<header class="band">${back ? `<button id="u-back">‹ ${back}</button>` : ''}<div><h1>${t}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${help ? '<button class="help" id="u-help" aria-label="Panduan layar ini"><svg><use href="#i-help"/></svg></button>' : ''}</header>`;
    if (!v) {
      el.innerHTML = `${band('', 'Alat', ctx.job.name)}${flow()}<button class="wideitem hot" data-v="guide"><span class="chip">${icon('guide')}</span><span><b>Panduan pemakaian</b><small>Langkah tiap alat, bisa dibaca tanpa sinyal</small></span>${icon('next')}</button>
        ${MENU.map(([g, l]) => `<h2 class="group">${g}</h2><div class="menu">${l.map(([k, n, s]) => `<button class="tile" data-v="${k}"><span class="chip">${icon(k)}</span><span><b>${n}</b><small>${esc(s())}</small></span></button>`).join('')}</div>`).join('')}`;
      el.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => (b.dataset.v === 'guide' ? guide(null) : open(b.dataset.v)); });
      el.querySelectorAll('[data-step]').forEach((b) => { b.onclick = () => { const k = b.dataset.step; if (k === 'pts') ctx.show('pts'); else if (k === 'stake') { if (ctx.job.points.some((p) => /^RENCANA_/.test(p.code))) ctx.show('map'); else open('canal'); } else open(k); }; });
    } else if (v === 'guide') {
      el.innerHTML = `${band(chapter ? 'Panduan' : from === null ? 'Alat' : 'Kembali', chapter ? chapterTitle(chapter) : 'Panduan', '')}<div id="u-body"></div>`;
      $('u-back').onclick = () => { if (prior) { chapter = prior; prior = null; open('guide'); } else if (chapter && from === null) { chapter = null; open('guide'); } else leaveGuide(); };
      if (chapter && from !== null) $('u-back').textContent = '‹ Kembali';
      renderGuide($('u-body'), chapter, { esc, show: (id) => { prior = id === 'video' && chapter ? chapter : null; if (id !== 'video') from = null; chapter = id; open('guide'); }, go: (d) => { chapter = from = null; if (d.startsWith('tab:')) { view = null; ctx.show(d.slice(4)); } else open(d); } });
    } else {
      el.innerHTML = `${band('Alat', NAMES.get(v), '', true)}<div id="u-body"></div>`;
      $('u-back').onclick = () => open(null); $('u-help').onclick = () => guide(chapterFor(v), v);
      ({ wp: ctx.field.levelView, ts: ctx.field.tsView, poly: ctx.field.polyView, rtk: ctx.field.rtkView, canal: ctx.canal.view, surf: ctx.surf.surfView, prof: ctx.surf.profView, grid: ctx.surf.gridView, photo: photoView, note: noteView, check: checkView, dxf: ctx.plans.dxfView, raster: ctx.plans.rasterView, level: levelView, sci: sciView, survey: surveyView })[v]();
    }
    $('tab-tools').scrollTop = 0;
  }
  // back: menu Alat atau 'tab:nama' tempat kembali; null berarti daftar bab
  function guide(id, back = null) { prior = null; chapter = id; from = back; open('guide'); }
  function leaveGuide() { const b = from; chapter = from = null; if (b?.startsWith('tab:')) { view = null; ctx.show(b.slice(4)); } else open(b); }
  const again = () => { if (!$('tab-tools').hidden) open(view); };

  // ---------- Foto ----------
  const canvasBlob = (c, q) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Foto gagal diproses'))), 'image/jpeg', q));
  function scaled(src, max) {
    const k = Math.min(1, max / Math.max(src.width, src.height)), c = document.createElement('canvas');
    c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c;
  }
  // ---------- Timestamp di foto ----------
  const SIZE = { kecil: 0.75, sedang: 1, besar: 1.35 };
  const stampPref = () => { try { const q = JSON.parse(localStorage.getItem('patok-stamp')); return { on: q.on !== false, pos: q.pos !== false, job: q.job !== false, size: SIZE[q.size] ? q.size : 'sedang' }; } catch { return { on: true, pos: true, job: true, size: 'sedang' }; } };
  const zone = (t) => new Date(t).toLocaleTimeString('id-ID', { timeZoneName: 'short' }).split(' ').at(-1);
  // Isi: jam besar, tanggal lengkap, lalu posisi, Job, dan catatan
  function stampLines(p, o) {
    const d = new Date(p.t), out = []; if (o.pos && hasPos(p)) out.push(grid(p), `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)} ± ${nf(p.acc, p.acc < 1 ? 3 : 1)} m`, [p.q && p.h !== null ? `Z ${nf(p.h, 3)} m` : '', p.heading === null ? '' : `Arah ${nf(p.heading, 0)}°`].filter(Boolean).join(' · '));
    if (o.job) out.push(ctx.job.name); if (p.note) out.push(p.note);
    return { time: `${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/\./g, ':')} ${zone(p.t)}`, date: d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), lines: out.filter(Boolean) };
  }
  function drawStamp(c, { time, date, lines }, size) {
    const g = c.getContext('2d'), F = (w, s) => `${w} ${s}px Barlow, sans-serif`, short = Math.min(c.width, c.height), s = (short / 27) * SIZE[size], pad = short / 28, room = c.width - 2 * pad - s;
    const fit = (t, w, z) => { g.font = F(w, z); const m = g.measureText(t).width; return m > room ? (z * room) / m : z; };
    const wrap = (t) => { g.font = F(500, s); const out = ['']; for (const w of t.split(/\s+/)) { const n = `${out.at(-1)} ${w}`.trim(); if (out.at(-1) && g.measureText(n).width > room) out.push(w); else out[out.length - 1] = n; } return out.slice(0, 3); };
    const rows = [[time, 700, fit(time, 700, s * 2.3)], [date, 600, fit(date, 600, s * 1.25)], ...lines.flatMap(wrap).map((t) => [t, 500, fit(t, 500, s)])], h = rows.reduce((a, r) => a + r[2] * 1.28, 0), top = c.height - pad - h;
    const sh = g.createLinearGradient(0, top - pad * 2.5, 0, c.height); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(0.35, 'rgba(0,0,0,.55)'); sh.addColorStop(1, 'rgba(0,0,0,.72)'); g.fillStyle = sh; g.fillRect(0, top - pad * 2.5, c.width, c.height);
    g.fillStyle = '#ffd21f'; g.fillRect(pad, top, Math.max(2, s * 0.22), h); // garis kuning seperti patok
    g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = s * 0.18; let y = top; for (const [t, w, z] of rows) { g.font = F(w, z); g.fillText(t, pad + s * 0.7, y + z * 0.64); y += z * 1.28; } g.shadowBlur = 0;
  }
  async function takePhoto() {
    ctx.startGps();
    const f = await pickFile('image/*', true); if (!f) return;
    let bmp; try { bmp = await createImageBitmap(f); } catch { toast('Foto tidak terbaca. Pakai JPEG atau PNG.'); return; }
    await Promise.all([500, 600, 700].map((w) => document.fonts?.load(`${w} 20px Barlow`).catch(() => {})));
    const taken = exifTime(new Uint8Array(await f.slice(0, 262144).arrayBuffer())), t = taken || f.lastModified || Date.now();
    const recent = Math.abs(Date.now() - t) < 120000; // foto galeri lama tidak boleh diberi posisi sekarang
    const small = scaled(bmp, 1000), o = stampPref(); let pos = null, heading = ctx.heading, note = '', withPos = false;
    const make = () => ({ t, note, lat: null, lon: null, h: null, acc: null, heading: null, ...(withPos && pos ? { lat: pos.lat, lon: pos.lon, h: pos.h, acc: pos.acc, heading, ...(pos.q ? { q: pos.q } : {}) } : {}) });
    const r = await sheet(`<h2>Simpan foto</h2><canvas class="shot" id="f-pre" width="${small.width}" height="${small.height}" role="img" aria-label="Pratinjau foto dengan timestamp"></canvas><p id="f-pos"></p>${recent ? '' : `<p>Foto ini diambil ${when(t)}${taken ? '' : ' (menurut berkasnya)'}. Timestamp memakai waktu itu, bukan waktu sekarang.</p>`}
      <label class="tick"><input type="checkbox" id="f-stamp" ${o.on ? 'checked' : ''}>Cetak timestamp di foto</label>
      <div id="f-opt"><div class="seg" id="f-size" role="group" aria-label="Ukuran timestamp">${Object.keys(SIZE).map((k) => `<button type="button" data-k="${k}" aria-pressed="${k === o.size}">${k[0].toUpperCase()}${k.slice(1)}</button>`).join('')}</div>
      <label class="tick"><input type="checkbox" id="f-spos" ${o.pos ? 'checked' : ''}>Tampilkan koordinat</label><label class="tick"><input type="checkbox" id="f-sjob" ${o.job ? 'checked' : ''}>Tampilkan nama Job</label></div>
      <label class="tick"><input type="checkbox" id="f-use" ${recent ? 'checked' : ''}><span>Pakai posisi GPS sekarang${recent ? '' : '<br><small>Matikan bila Anda sudah tidak di lokasi foto</small>'}</span></label>
      <label class="field">Catatan<input id="f-note" maxlength="120" placeholder="mis. STA 0+050 tanggul kiri"></label>
      <div class="row stick"><button value="">Batal</button><button class="primary" id="f-ok" value="ok">Simpan foto</button></div>`, (d) => {
      const upd = () => {
        if (ctx.fix) { pos = { ...ctx.fix }; heading = ctx.heading; }
        withPos = $('f-use').checked; note = $('f-note').value.trim(); Object.assign(o, { on: $('f-stamp').checked, pos: $('f-spos').checked, job: $('f-sjob').checked }); $('f-opt').hidden = !o.on;
        $('f-pos').textContent = !withPos ? 'Foto disimpan tanpa posisi.' : pos ? `${grid(pos)} ± ${nf(pos.acc, pos.acc < 1 ? 3 : 1)} m` : 'Menunggu GPS… Bila disimpan sekarang, foto tidak punya posisi.';
        const c = $('f-pre'); c.getContext('2d').drawImage(small, 0, 0); if (o.on) drawStamp(c, stampLines(make(), o), o.size);
      };
      d.upd = upd; upd(); ctx.waiters.add(upd); for (const id of ['f-use', 'f-stamp', 'f-spos', 'f-sjob']) $(id).onchange = upd; $('f-note').oninput = upd;
      $('f-size').onclick = (e) => { const k = e.target.dataset.k; if (!k) return; o.size = k; for (const b of $('f-size').children) b.setAttribute('aria-pressed', String(b === e.target)); upd(); };
      $('f-ok').onclick = upd;
    });
    ctx.waiters.delete($('dlg').upd);
    if (r !== 'ok') { bmp.close(); return; }
    localStorage.setItem('patok-stamp', JSON.stringify(o));
    try {
      const c = scaled(bmp, 2560); bmp.close();
      const p = { id: store.uid(), jobId: ctx.job.id, pw: c.width, ph: c.height, ...make() };
      if (o.on) drawStamp(c, stampLines(p, o), o.size);
      const jpg = await bytesOf(await canvasBlob(c, 0.88));
      p.blob = new Blob([addExif(jpg, { ...p, text: `${ctx.job.name}${note ? ` - ${note}` : ''}` })], { type: 'image/jpeg' });
      p.thumb = await canvasBlob(scaled(c, 240), 0.7);
      await store.savePhoto(p); photos.unshift(p); ctx.redraw(); again(); toast(hasPos(p) ? 'Foto tersimpan dengan posisi' : 'Foto tersimpan tanpa posisi');
    } catch (e) { console.error(e); toast('Foto gagal disimpan. Periksa ruang penyimpanan.'); }
  }
  async function photoSheet(p) {
    const u = URL.createObjectURL(p.blob);
    const r = await sheet(`<h2>${when(p.t)}</h2><img class="shot" src="${u}" alt="${esc(p.note || 'Foto lapangan')}"><p>${esc(p.note)}</p><p>${hasPos(p) ? `${grid(p)} ± ${nf(p.acc, p.acc < 1 ? 3 : 1)} m` : 'Tanpa posisi'}</p>
      <div class="row"><button class="primary" value="dl">Unduh</button>${hasPos(p) ? '<button value="map">Lihat di peta</button>' : ''}<button value="del">Hapus</button><button value="">Tutup</button></div>`);
    URL.revokeObjectURL(u);
    if (r === 'dl') { download(p.blob, photoNames([p])[0], 'image/jpeg'); toast('Foto diunduh'); }
    if (r === 'map') ctx.goTo(p);
    if (r === 'del' && await ask('Hapus foto ini?', 'Foto tidak bisa dikembalikan.', 'Hapus foto')) { await store.deletePhoto(p.id); photos = photos.filter((x) => x !== p); ctx.redraw(); again(); }
  }
  function photoView() {
    $('u-body').innerHTML = `<div class="row"><button id="f-new" class="primary">Ambil foto</button><button id="f-pdf" ${photos.length ? '' : 'disabled'}>Laporan PDF</button><button id="f-zip" ${photos.length ? '' : 'disabled'}>Unduh semua</button></div>
      <div class="shots">${photos.map((p, i) => `<button data-i="${i}" aria-label="Foto ${esc(p.note || when(p.t))}"><img src="${url(p.thumb)}" alt="" loading="lazy"><small>${new Date(p.t).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${hasPos(p) ? '' : '<br>tanpa posisi'}</small></button>`).join('')}</div>${photos.length ? '' : '<p>Belum ada foto di Job ini.</p>'}`;
    $('f-new').onclick = takePhoto; $('f-pdf').onclick = photoReport; $('f-zip').onclick = photoZip;
    $('u-body').querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => photoSheet(photos[b.dataset.i]); });
  }
  async function photoZip() {
    try {
      toast('Menyiapkan ZIP…');
      const names = photoNames(photos), cell = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
      const csv = '\ufeff' + [['Berkas', 'Waktu', 'Lintang', 'Bujur', 'Tinggi', 'Akurasi_m', 'Arah', 'Catatan'], ...photos.map((p, i) => [names[i], new Date(p.t).toISOString(), p.lat, p.lon, p.h, p.acc, p.heading, p.note])].map((r) => r.map(cell).join(',')).join('\r\n');
      const files = await Promise.all(photos.map(async (p, i) => ({ name: names[i], bytes: await bytesOf(p.blob) })));
      download(zip([{ name: 'daftar_foto.csv', bytes: new TextEncoder().encode(csv) }, ...files]), `${ctx.job.name}-foto.zip`, 'application/zip'); toast('ZIP diunduh');
    } catch (e) { console.error(e); toast('ZIP gagal dibuat. Coba unduh foto satu per satu.'); }
  }

  // ---------- PDF ----------
  const GREEN = [0.043, 0.365, 0.231];
  function pdfHead(pdf, title, sub) {
    pdf.addPage(); pdf.rect(0, 0, pdf.W, 56, GREEN);
    pdf.text(40, 26, title, { size: 16, bold: true, color: [1, 1, 1] });
    pdf.text(40, 44, pdf.wrap(sub, 515, 10)[0], { color: [1, 1, 1] }); return 80;
  }
  const pdfFoot = (pdf, word) => pdf.pages.forEach((_, i) => { const all = pdf.pages; pdf.pages = [all[i]]; pdf.text(40, 822, `Patok · ${word} ${i + 1} / ${all.length}`, { size: 8, color: [0.35, 0.4, 0.37] }); pdf.pages = all; });
  async function photoReport() {
    try {
      toast('Menyiapkan PDF…');
      const pdf = new Pdf(), list = [...photos].reverse(); let y = 0;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (i % 2 === 0) y = pdfHead(pdf, 'Laporan foto lapangan', `${ctx.job.name} · ${list.length} foto`);
        const bmp = await createImageBitmap(p.blob), c = scaled(bmp, 1200); bmp.close();
        const k = Math.min(515 / c.width, 285 / c.height), w = c.width * k, h = c.height * k;
        pdf.image(await bytesOf(await canvasBlob(c, 0.8)), c.width, c.height, 40, y, w, h);
        pdf.text(40, y + h + 15, `${i + 1}. ${when(p.t)}`, { bold: true });
        pdf.text(40, y + h + 29, hasPos(p) ? `${grid(p)} ± ${nf(p.acc, p.acc < 1 ? 3 : 1)} m` : 'Tanpa posisi');
        pdf.wrap(p.note, 515, 10).slice(0, 2).forEach((l, j) => pdf.text(40, y + h + 43 + j * 13, l));
        y += 365;
      }
      pdfFoot(pdf, 'Halaman'); download(pdf.output(`Foto ${ctx.job.name}`), `${ctx.job.name}-foto.pdf`, 'application/pdf'); toast('PDF diunduh');
    } catch (e) { console.error(e); toast('PDF gagal dibuat'); }
  }

  // ---------- Catatan ----------
  async function noteSheet(n, isNew) {
    const r = await sheet(`<h2>${isNew ? 'Catatan baru' : 'Catatan'}</h2>${hasPos(n) ? `<p>${grid(n)}</p>` : ''}<label class="field">Judul<input id="n-t" maxlength="100" value="${esc(n.title)}"></label><label class="field">Isi<textarea id="n-b" rows="7">${esc(n.text)}</textarea></label>
      ${isNew && ctx.fix ? '<label class="tick"><input type="checkbox" id="n-p" checked>Sertakan posisi GPS sekarang</label>' : ''}<div class="row"><button value="">Batal</button>${isNew ? '' : '<button value="del">Hapus</button>'}${hasPos(n) && !isNew ? '<button value="map">Lihat di peta</button>' : ''}<button class="primary" value="ok">Simpan</button></div>`);
    if (r === 'ok') {
      n.title = $('n-t').value.trim(); n.text = $('n-b').value.trim();
      if (!n.title && !n.text) { toast('Catatan kosong tidak disimpan'); return; }
      n.title ||= n.text.split('\n')[0].slice(0, 60);
      if (isNew) { if ($('n-p')?.checked && ctx.fix) Object.assign(n, { lat: ctx.fix.lat, lon: ctx.fix.lon }); ctx.job.notes.unshift(n); }
      if (await persist()) toast('Catatan tersimpan');
    }
    if (r === 'map') return ctx.goTo(n);
    if (r === 'del' && await ask('Hapus catatan ini?', n.title, 'Hapus catatan')) { ctx.job.notes = ctx.job.notes.filter((x) => x !== n); await persist(); }
    again();
  }
  const newNote = (title = '', text = '') => ({ id: store.uid(), title, text, t: Date.now(), lat: null, lon: null });
  function noteView() {
    const list = ctx.job.notes;
    $('u-body').innerHTML = `<div class="row"><button id="n-new" class="primary">Catatan baru</button><button id="n-dl" ${list.length ? '' : 'disabled'}>Unduh TXT</button></div>${list.map((n, i) => `<button class="item" data-i="${i}"><span><b>${esc(n.title)}</b><small>${when(n.t)}${hasPos(n) ? ' · ada posisi' : ''}</small></span></button>`).join('') || '<p>Belum ada catatan di Job ini.</p>'}`;
    $('n-new').onclick = () => noteSheet(newNote(), true);
    $('n-dl').onclick = () => { download('\ufeff' + [...list].reverse().map((n) => [n.title, when(n.t), ...(hasPos(n) ? [`${n.lat.toFixed(7)}, ${n.lon.toFixed(7)} | ${grid(n)}`] : []), '', n.text].join('\r\n')).join('\r\n\r\n----------\r\n\r\n') + '\r\n', `${ctx.job.name}-catatan.txt`, 'text/plain'); toast('Catatan diunduh'); };
    $('u-body').querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => noteSheet(list[b.dataset.i], false); });
  }

  // ---------- Checklist ----------
  const tally = (c) => { const k = { ok: 0, bad: 0, na: 0, '': 0 }; c.items.forEach((i) => k[i.s]++); return k; };
  function checkView() {
    const list = ctx.job.checklists;
    $('u-body').innerHTML = `<p>Mulai checklist baru:</p><div class="row">${Object.entries(TEMPLATES).map(([k, t]) => `<button data-new="${k}">${t.name[0]}</button>`).join('')}</div>${list.map((c, i) => { const k = tally(c); return `<button class="item" data-i="${i}"><span><b>${TEMPLATES[c.type].name[0]}</b><small>${when(c.t)}${k.bad ? ` · ${k.bad} masalah` : ''}</small></span><em>${c.items.length - k['']} / ${c.items.length}</em></button>`; }).join('')}`;
    $('u-body').querySelectorAll('[data-new]').forEach((b) => { b.onclick = async () => {
      const type = b.dataset.new, c = { id: store.uid(), type, t: Date.now(), operator: list[0]?.operator || '', gear: list.find((x) => x.type === type)?.gear || '', weather: '', note: '', items: TEMPLATES[type].items.map(([id, en]) => ({ id, en, s: '', note: '' })) };
      list.unshift(c); await persist(); editCheck(c);
    }; });
    $('u-body').querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => editCheck(list[b.dataset.i]); });
  }
  function editCheck(c) {
    const t = TEMPLATES[c.type], F = [['operator', 'Petugas'], ['gear', t.gear[0]], ['weather', 'Cuaca']];
    $('u-body').innerHTML = `<h2>${t.name[0]}</h2><p>${when(c.t)} · <span id="k-n"></span></p>${F.map(([k, l]) => `<label class="field">${l}<input data-f="${k}" maxlength="100" value="${esc(c[k])}"></label>`).join('')}
      ${c.items.map((x, i) => `<div class="chk"><p>${i + 1}. ${esc(x.id)}</p><div class="seg" role="group" aria-label="${esc(x.id)}">${['ok', 'bad', 'na'].map((s) => `<button data-i="${i}" data-s="${s}" aria-pressed="${x.s === s}">${STATUS[s][0]}</button>`).join('')}</div><input data-r="${i}" maxlength="200" aria-label="Keterangan ${i + 1}" placeholder="Keterangan" value="${esc(x.note)}" ${x.s === 'bad' || x.note ? '' : 'hidden'}></div>`).join('')}
      <button id="k-add">Tambah baris</button><label class="field">Catatan umum<textarea data-f="note" rows="3">${esc(c.note)}</textarea></label>
      <div class="row"><button id="k-id" class="primary">PDF Indonesia</button><button id="k-en">PDF Inggris</button><button id="k-del">Hapus</button><button id="k-done">Kembali ke daftar</button></div>`;
    const b = $('u-body'), count = () => { const k = tally(c); $('k-n').textContent = `${c.items.length - k['']} dari ${c.items.length} diperiksa${k.bad ? `, ${k.bad} masalah` : ''}`; }; count();
    b.querySelectorAll('[data-f]').forEach((e) => { e.onchange = () => { c[e.dataset.f] = e.value.trim(); persist(); }; });
    b.querySelectorAll('[data-r]').forEach((e) => { e.onchange = () => { c.items[e.dataset.r].note = e.value.trim(); persist(); }; });
    b.querySelectorAll('[data-s]').forEach((e) => { e.onclick = () => {
      const x = c.items[e.dataset.i]; x.s = x.s === e.dataset.s ? '' : e.dataset.s;
      for (const o of e.parentElement.children) o.setAttribute('aria-pressed', String(o.dataset.s === x.s));
      b.querySelector(`[data-r="${e.dataset.i}"]`).hidden = x.s !== 'bad' && !x.note; count(); persist();
    }; });
    $('k-add').onclick = async () => {
      if (await sheet('<h2>Tambah baris</h2><label class="field">Yang diperiksa<input id="k-t" maxlength="150"></label><div class="row"><button value="">Batal</button><button class="primary" value="ok">Tambah</button></div>') !== 'ok') return;
      const s = $('k-t').value.trim(); if (s) { c.items.push({ id: s, en: s, s: '', note: '' }); await persist(); editCheck(c); }
    };
    $('k-id').onclick = () => checkPdf(c, 0); $('k-en').onclick = () => checkPdf(c, 1); $('k-done').onclick = () => open('check');
    $('k-del').onclick = async () => { if (await ask('Hapus checklist ini?', `${t.name[0]}, ${when(c.t)}`, 'Hapus checklist')) { ctx.job.checklists = ctx.job.checklists.filter((x) => x !== c); await persist(); open('check'); } };
  }
  function checkPdf(c, en) {
    const t = TEMPLATES[c.type], L = (a, b) => (en ? b : a), pdf = new Pdf(), title = `Checklist ${t.name[en]}`, sub = `${ctx.job.name} · ${when(c.t, en ? 'en' : 'id')}`;
    let y = pdfHead(pdf, title, sub);
    const room = (h) => { if (y + h > 800) y = pdfHead(pdf, title, sub); };
    for (const [l, v] of [[L('Petugas', 'Operator'), c.operator], [t.gear[en], c.gear], [L('Cuaca', 'Weather'), c.weather]]) {
      pdf.text(40, y, l, { bold: true }); pdf.wrap(v || '-', 375, 10).forEach((s) => { pdf.text(180, y, s); y += 14; });
    }
    y += 12;
    const col = { ok: GREEN, bad: [0.7, 0.13, 0.1], na: [0.35, 0.4, 0.37], '': [0.35, 0.4, 0.37] };
    c.items.forEach((x, i) => {
      const a = pdf.wrap(x[en ? 'en' : 'id'], 400, 10), b = x.note ? pdf.wrap(x.note, 400, 9) : [], h = a.length * 13 + b.length * 12 + 8;
      room(h); pdf.line(40, y - 11, 555, y - 11);
      pdf.text(40, y, `${i + 1}.`); pdf.text(485, y, STATUS[x.s][en], { bold: true, color: col[x.s] });
      a.forEach((s) => { pdf.text(62, y, s); y += 13; }); b.forEach((s) => { pdf.text(62, y, s, { size: 9, color: [0.35, 0.4, 0.37] }); y += 12; }); y += 8;
    });
    const k = tally(c); room(30); pdf.line(40, y - 11, 555, y - 11); y += 6;
    pdf.text(40, y, ['ok', 'bad', 'na', ''].map((s) => `${STATUS[s][en]}: ${k[s]}`).join('     '), { bold: true }); y += 22;
    if (c.note) { room(30); pdf.text(40, y, L('Catatan umum', 'General notes'), { bold: true }); y += 14; for (const s of pdf.wrap(c.note, 515, 10)) { room(14); pdf.text(40, y, s); y += 14; } }
    room(90); y += 20; pdf.text(40, y, L('Tanda tangan petugas', 'Operator signature')); pdf.text(320, y, L('Diperiksa oleh', 'Reviewed by')); pdf.line(40, y + 55, 240, y + 55); pdf.line(320, y + 55, 520, y + 55);
    pdfFoot(pdf, L('Halaman', 'Page'));
    download(pdf.output(title), `${ctx.job.name}-checklist-${c.type}-${en ? 'EN' : 'ID'}.pdf`, 'application/pdf'); toast('PDF diunduh');
  }

  // ---------- Kompas dan klinometer ----------
  function levelView() {
    const ticks = Array.from({ length: 36 }, (_, i) => `<line x1="100" y1="8" x2="100" y2="${i % 9 ? 16 : 24}" transform="rotate(${i * 10} 100 100)"/>`).join('');
    const names = [['U', 0], ['T', 90], ['S', 180], ['B', 270]].map(([n, a]) => `<text x="100" y="44" transform="rotate(${a} 100 100)" class="${n === 'U' ? 'north' : ''}">${n}</text>`).join('');
    $('u-body').innerHTML = `<div class="level"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="96"/><g id="v-rose">${ticks}${names}</g><path d="M100 0 107 12H93Z"/><circle cx="100" cy="100" r="30" class="ring"/><circle id="v-bub" cx="100" cy="100" r="9"/></svg><strong id="v-h">–</strong></div>
      <p id="v-msg">Tekan Mulai, lalu izinkan akses sensor.</p><div class="row"><button id="v-go" class="primary">Mulai</button><button id="v-lock" disabled>Tahan</button><button id="v-note" disabled>Simpan ke catatan</button></div>
      <dl id="v-out"></dl><p class="fine">Untuk strike dan dip, letakkan punggung ponsel rata di bidang batuan. Arah memakai utara magnetik. Jauhkan dari logam, dan gerakkan ponsel membentuk angka 8 bila arahnya melenceng. Tonjolan kamera bisa menambah galat kemiringan.</p>`;
    $('v-go').onclick = async () => { if (await ctx.startSensors()) { $('v-go').hidden = true; levelUpdate(); setTimeout(() => { if (view === 'level' && !ctx.tilt) { $('v-msg').textContent = 'Sensor kemiringan tidak tersedia di perangkat ini.'; $('v-go').hidden = false; } }, 1500); } };
    $('v-lock').onclick = () => { locked = locked ? null : { ...ctx.tilt, heading: ctx.heading }; $('v-lock').textContent = locked ? 'Lanjutkan' : 'Tahan'; levelUpdate(); };
    $('v-note').onclick = () => { const d = locked || { ...ctx.tilt, heading: ctx.heading }; const rows = levelRows(d); noteSheet(newNote('Pengukuran strike/dip', rows.map(([a, b]) => `${a}: ${b}`).join('\n')), true); };
    if (ctx.tilt) { $('v-go').hidden = true; levelUpdate(); }
  }
  function levelRows(d) {
    const p = calc.plane(d.alpha, d.beta, d.gamma), a3 = (v) => `${String(Math.round(v) % 360).padStart(3, '0')}°`;
    return [['Dip (kemiringan bidang)', `${nf(p.dip, 1)}° · ${p.dip > 89 ? 'tegak' : `${nf(p.pct, 1)}%`}`], ['Arah dip', p.dir === null ? 'perlu kompas' : p.dip < 1 ? 'bidang datar' : a3(p.dir)], ['Strike', p.dir === null ? 'perlu kompas' : p.dip < 1 ? 'bidang datar' : a3(p.strike)],
      ['Miring depan–belakang', `${nf(d.beta, 1)}°`], ['Miring kiri–kanan', `${nf(d.gamma, 1)}°`], ...(d.heading === null ? [] : [['Arah ponsel', a3(d.heading)]])];
  }
  function levelUpdate() {
    if (view !== 'level' || !ctx.tilt || !$('v-out')) return;
    const d = locked || { ...ctx.tilt, heading: ctx.heading }, cap = (v) => Math.max(-85, Math.min(85, v * 3));
    $('v-lock').disabled = $('v-note').disabled = false;
    $('v-msg').textContent = locked ? 'Bacaan ditahan.' : d.heading === null ? 'Kompas tidak tersedia; kemiringan tetap terbaca.' : '';
    $('v-h').textContent = d.heading === null ? '–' : `${nf(d.heading, 0)}°`;
    $('v-rose').setAttribute('transform', `rotate(${-(d.heading ?? 0)} 100 100)`);
    $('v-bub').setAttribute('cx', 100 - cap(d.gamma)); $('v-bub').setAttribute('cy', 100 - cap(d.beta)); // gelembung naik ke sisi yang tinggi
    $('v-out').innerHTML = levelRows(d).map(([a, b]) => `<div class="res"><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  }

  // ---------- Kalkulator ----------
  const KEYS = ['sin', 'cos', 'tan', '(', ')', 'asin', 'acos', 'atan', '^', '√', '7', '8', '9', '÷', '⌫', '4', '5', '6', '×', 'C', '1', '2', '3', '−', 'Ans', '0', ',', 'π', '+', '=', '°', "'", '"', 'ln', 'log'];
  function sciView() {
    $('u-body').innerHTML = `<label class="field">Perhitungan (sudut dalam derajat)<input id="q-in" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="none"></label><output id="q-out">&nbsp;</output><div class="keys">${KEYS.map((k) => `<button data-k="${esc(k)}" class="${k === '=' ? 'primary' : ''}" ${k === '⌫' ? 'aria-label="Hapus satu"' : k === 'C' ? 'aria-label="Bersihkan"' : ''}>${esc(k)}</button>`).join('')}</div><p class="fine">Contoh DMS: 12°30'15" + 5°45'. Hasil juga ditampilkan sebagai derajat, menit, detik.</p>`;
    const inp = $('q-in');
    const go = (final) => {
      if (!inp.value.trim()) { $('q-out').textContent = '\u00a0'; return; }
      try {
        const v = calc.evaluate(inp.value, ans);
        $('q-out').textContent = `= ${calc.show(v)}${Math.abs(v) < 1e5 && !Number.isInteger(v) ? `   (${v < 0 ? '-' : ''}${geo.toDms(Math.abs(v), 'lat', 2).slice(0, -1)})` : ''}`;
        if (final) { ans = v; inp.value = calc.show(v); }
      } catch (e) { $('q-out').textContent = final ? e.message : '\u00a0'; }
    };
    inp.oninput = () => go(false); inp.onkeydown = (e) => { if (e.key === 'Enter') go(true); };
    $('u-body').querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => {
      const k = b.dataset.k, s = inp.selectionStart ?? inp.value.length, e = inp.selectionEnd ?? s;
      if (k === '=') return go(true);
      if (k === 'C') inp.value = '';
      else if (k === '⌫') { const a = s === e ? Math.max(0, s - 1) : s; inp.setRangeText('', a, e, 'end'); } else inp.setRangeText(/^[a-z]{2,}$/.test(k) || k === '√' ? `${k}(` : k, s, e, 'end');
      go(false);
    }; });
  }
  function surveyView() {
    const pts = ctx.job.points.slice(0, 500), pick = (n) => (pts.length ? `<label class="field">Ambil dari titik Job<select data-pick="${n}"><option value="">Isi manual</option>${pts.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('')}</select></label>` : '');
    const num = (id, l) => `<label class="field">${l}<input id="${id}" inputmode="text" autocomplete="off"></label>`, two = (...x) => `<div class="two">${x.join('')}</div>`;
    $('u-body').innerHTML = `<h2>Titik 1</h2>${pick(1)}${two(num('h-e1', 'E1 (m)'), num('h-n1', 'N1 (m)'))}<h2>Azimut dan jarak ke titik 2</h2>${pick(2)}${two(num('h-e2', 'E2 (m)'), num('h-n2', 'N2 (m)'))}<dl id="h-join"></dl>
      <h2>Titik baru dari titik 1 (polar)</h2>${two(num('h-az', "Azimut (mis. 45°30'10\")"), num('h-d', 'Jarak datar (m)'))}<dl id="h-pol"></dl>
      <h2>Kemiringan</h2>${two(num('h-h', 'Jarak datar (m)'), num('h-v', 'Beda tinggi (m)'))}<dl id="h-slope"></dl><p class="fine">Hitungan memakai bidang datar grid tanpa koreksi faktor skala.</p>`;
    const out = (id, need, fn) => {
      const vals = need.map((k) => $(k).value.trim());
      if (vals.some((v) => !v)) { $(id).innerHTML = ''; return; }
      try {
        const v = vals.map((s, i) => { const x = need[i] === 'h-az' ? calc.evaluate(s) : geo.parseNum(s); if (Number.isNaN(x)) throw new Error(`"${s}" bukan angka`); return x; });
        $(id).innerHTML = fn(...v).map(([a, b]) => `<div class="res"><dt>${a}</dt><dd>${b}</dd></div>`).join('');
      } catch (e) { $(id).innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    };
    const all = () => {
      out('h-join', ['h-e1', 'h-n1', 'h-e2', 'h-n2'], (...a) => { const r = calc.joinEN(...a); return [['Jarak datar', `${nf(r.dist, 3)} m`], ['Azimut grid', r.dist ? `${geo.toDms(r.az, 'lat', 1).slice(0, -1)} (${nf(r.az, 5)}°)` : 'titik sama'], ['ΔE / ΔN', `${nf(r.de, 3)} / ${nf(r.dn, 3)} m`]]; });
      out('h-pol', ['h-e1', 'h-n1', 'h-az', 'h-d'], (...a) => { const r = calc.polar(...a); return [['E', `${nf(r.e, 3)} m`], ['N', `${nf(r.n, 3)} m`]]; });
      out('h-slope', ['h-h', 'h-v'], (...a) => { const r = calc.slope(...a); return [['Kemiringan', `${nf(r.pct, 2)}%`], ['Sudut', `${nf(r.deg, 3)}°`], ['Perbandingan', Number.isFinite(r.ratio) ? `1 : ${nf(r.ratio, 2)}` : 'datar'], ['Jarak miring', `${nf(r.len, 3)} m`]]; });
    };
    $('u-body').oninput = (e) => {
      const n = e.target.dataset.pick;
      if (n && e.target.value !== '') { const p = pts[e.target.value], q = geo.project(p.lat, p.lon, io.jobCrs(ctx.job)); $(`h-e${n}`).value = q.e.toFixed(3); $(`h-n${n}`).value = q.n.toFixed(3); }
      all();
    };
  }

  // ---------- Cadangan ----------
  async function backup(job) {
    const list = await store.jobPhotos(job.id);
    if (!list.length) return { data: io.toBackup(job), ext: 'json', mime: 'application/json' };
    const meta = list.map(({ blob, thumb, jobId, ...m }) => m);
    const files = await Promise.all(list.map(async (p) => ({ name: `foto/${p.id}.jpg`, bytes: await bytesOf(p.blob) })));
    return { data: zip([{ name: 'job.json', bytes: new TextEncoder().encode(io.toBackup(job, meta)) }, ...files]), ext: 'zip', mime: 'application/zip' };
  }
  async function restore(file) {
    const bytes = await bytesOf(file), dec = new TextDecoder();
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { job: io.fromBackup(dec.decode(bytes)), list: [], lost: 0 };
    const files = await unzip(bytes);
    if (!files.has('job.json')) throw new Error('Ini bukan cadangan Job Patok');
    const text = dec.decode(files.get('job.json')), job = io.fromBackup(text), list = []; let lost = 0;
    for (const m of io.photoMeta(text)) {
      try {
        const blob = new Blob([files.get(`foto/${m.id}.jpg`)], { type: 'image/jpeg' }), bmp = await createImageBitmap(blob);
        list.push({ ...m, id: store.uid(), jobId: job.id, pw: bmp.width, ph: bmp.height, blob, thumb: await canvasBlob(scaled(bmp, 240), 0.7) }); bmp.close();
      } catch { lost++; }
    }
    return { job, list, lost };
  }

  return {
    async load() { photos = await store.jobPhotos(ctx.job.id).catch((e) => { console.error(e); return []; }); view = chapter = from = null; },
    render: () => open(view), onTilt: () => { if (!locked) levelUpdate(); }, photoSheet, backup, restore,
    get photos() { return photos.filter(hasPos); }, get view() { return view; }, guide,
  };
}
