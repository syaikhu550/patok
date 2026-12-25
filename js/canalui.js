// Layar saluran irigasi: data penampang, rencana, potongan, volume, dan ekspor.
import * as geo from './geo.js';
import * as io from './io.js';
import * as store from './store.js';
import * as cn from './canal.js';
import { level } from './survey.js';
import { makeForms } from './forms.js';
import { sectionChart, COLOR } from './chart.js';
import { slice, thin } from './surface.js';
import { Pdf } from './media.js';

export function initCanal(ctx) {
  const { $, esc, nf, ask, toast, persist, download } = ctx, { inp, num, two, form, OK, res, item, show } = makeForms(ctx);
  let openId = null, at = 0;
  const sta = cn.staText, m3 = (v) => nf(v, 3), today = () => new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  const save = async () => { await persist(); view(); };
  const axisOf = (c) => { if (!c.axis) return null; const crs = io.jobCrs(ctx.job); return cn.makeAxis(c.axis.pts.map((p) => geo.project(p.lat, p.lon, crs)), c.axis.sta0); };
  const bedText = (d) => (d ? d.bed.map((b) => `${sta(b.sta)} ${show(b.z)}`).join('\n') : '');
  const area = (name, label, val, rows, ph) => `<label class="field">${label}<textarea name="${name}" rows="${rows}" placeholder="${ph}" inputmode="text" autocapitalize="off">${esc(val)}</textarea></label>`;
  // Penampang di STA yang sama diganti data terbaru
  function put(c, list, src, skip = 0) {
    for (const s of list) { c.sections = c.sections.filter((x) => Math.abs(x.sta - s.sta) > 0.01); c.sections.push({ sta: s.sta, src, pts: s.pts }); }
    c.sections.sort((a, b) => a.sta - b.sta); toast(`${list.length} penampang dimasukkan${skip ? `, ${skip} dilewati karena hanya 1 titik` : ''}`);
  }

  async function rename(c) {
    const { r, v } = await form(c ? 'Atur saluran' : 'Saluran baru', inp('name', 'Nama saluran', c?.name ?? '', 'placeholder="mis. Saluran Sekunder Kanan"'), c ? [['del', 'Hapus saluran', 'danger'], ...OK] : OK, (f) => f.text('name', 'Nama saluran'));
    if (r === 'del') { if (await ask(`Hapus ${c.name}?`, 'As, rencana, dan semua penampangnya hilang permanen. Titik Job dan buku ukur tetap ada.', 'Hapus')) { ctx.job.canals = ctx.job.canals.filter((x) => x !== c); openId = null; await save(); } return; }
    if (r !== 'ok') return;
    if (c) c.name = v; else { c = { id: store.uid(), name: v, t: Date.now(), axis: null, design: null, sections: [] }; ctx.job.canals.push(c); openId = c.id; at = 0; }
    await save();
  }
  async function setAxis(c) {
    const shapes = ctx.job.shapes.filter((s) => s.type !== 'polygon' && s.pts.length > 1), codes = [...new Set(ctx.job.points.map((p) => p.code).filter(Boolean))].filter((k) => ctx.job.points.filter((p) => p.code === k).length > 1);
    if (!shapes.length && !codes.length) { toast('Gambar garis as di Peta, atau beri kode yang sama (mis. AS) pada titik-titik as.'); return; }
    const { r, v } = await form('As saluran', `<p>Arah garis menentukan arah STA. Kiri dan kanan dilihat ke arah hilir.</p><label class="field">Ambil dari<select name="s">${shapes.map((s, i) => `<option value="s${i}">Garis: ${esc(s.name)}</option>`).join('')}${codes.map((k, i) => `<option value="c${i}">Titik berkode ${esc(k)}, urut nama</option>`).join('')}</select></label>${inp('sta0', 'STA awal', sta(c.axis?.sta0 ?? 0))}<label class="tick"><input type="checkbox" name="rev">Balik arah</label>`, OK, (f) => {
      const k = f.at('s'), i = Number(k.slice(1)); let name, pts;
      if (k[0] === 's') ({ name, pts } = shapes[i]); else { name = `Titik ${codes[i]}`; pts = ctx.job.points.filter((p) => p.code === codes[i]).sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true })); }
      pts = pts.map(({ lat, lon }) => ({ lat, lon })); if (f.on('rev')) pts.reverse();
      const axis = { name, sta0: f.via('sta0', 'STA awal', cn.parseSta), pts }; axisOf({ axis }); return axis;
    });
    if (r === 'ok') { c.axis = v; await save(); }
  }
  async function setDesign(c) {
    const d = c.design || { b: 1, m: 1, h: 0.8, w: 0.3, wl: 1, wr: 1, mo: 1, k: 40 };
    const { r, v } = await form('Rencana saluran', `${two(num('b', 'Lebar dasar b (m)', d.b), num('m', 'Talud dalam 1 : m', d.m))}${two(num('h', 'Tinggi air h (m)', d.h), num('w', 'Tinggi jagaan w (m)', d.w))}${two(num('wl', 'Tanggul kiri (m)', d.wl), num('wr', 'Tanggul kanan (m)', d.wr))}${two(num('mo', 'Talud luar 1 : m', d.mo), num('k', 'Kekasaran Strickler k', d.k))}<p>Nilai k yang umum: tanah 35–45, pasangan batu 60, beton 70.</p>
      ${area('bed', 'Elevasi dasar: STA lalu elevasi, satu per baris', bedText(c.design), 5, '0+000 12,500&#10;0+100 12,450')}<p>Bangunan terjun: tulis STA yang sama dua kali, elevasi hulu lalu hilir.</p>`, OK, (f) => {
      const o = { b: f.num('b', 'Lebar dasar'), m: f.num('m', 'Talud dalam'), h: f.num('h', 'Tinggi air'), w: f.num('w', 'Tinggi jagaan'), wl: f.num('wl', 'Tanggul kiri'), wr: f.num('wr', 'Tanggul kanan'), mo: f.num('mo', 'Talud luar'), k: f.num('k', 'Kekasaran') };
      if (Object.values(o).some((x) => x < 0)) throw new Error('Ukuran tidak boleh negatif'); if (o.h <= 0) throw new Error('Tinggi air harus lebih dari 0'); if (!o.b && !o.m) throw new Error('Lebar dasar dan talud tidak boleh sama-sama 0');
      o.bed = cn.parsePairs(f.at('bed'), cn.parseSta, 'STA dan elevasi').map(([s, z]) => ({ sta: s, z }));
      if (o.bed.length < 2) throw new Error('Isi elevasi dasar paling sedikit di 2 STA'); o.bed.forEach((b, i) => { if (i && b.sta < o.bed[i - 1].sta) throw new Error(`STA ${sta(b.sta)} tidak urut`); });
      if (o.bed.at(-1).sta <= o.bed[0].sta) throw new Error('STA akhir harus lebih besar dari STA awal'); return o;
    });
    if (r === 'ok') { c.design = v; await save(); }
  }
  async function fromLevel(c) {
    const books = ctx.job.levels.map((b) => ({ b, c: level(b) })).map((x) => ({ ...x, rows: x.c.rows.filter((r) => r.sta !== null && r.adj !== null) })).filter((x) => x.rows.length);
    if (!books.length) { toast('Belum ada bacaan waterpass yang berisi STA dan offset.'); return; }
    const { r, v } = await form('Penampang dari waterpass', `<label class="field">Buku ukur<select name="b">${books.map((x, i) => `<option value="${i}">${esc(x.b.name)} · ${x.rows.length} bacaan${x.c.adjusted ? '' : ' · belum dikoreksi'}</option>`).join('')}</select></label><p>STA yang sudah ada akan diganti.</p>`, [['', 'Batal'], ['ok', 'Ambil', 'primary']], (f) => books[f.at('b')]);
    if (r !== 'ok') return;
    const by = new Map(); for (const x of v.rows) { const k = x.sta.toFixed(3); if (!by.has(k)) by.set(k, { sta: x.sta, pts: new Map() }); by.get(k).pts.set((x.off ?? 0).toFixed(3), { off: x.off ?? 0, z: x.adj }); }
    put(c, [...by.values()].map((s) => ({ sta: s.sta, pts: [...s.pts.values()].sort((a, b) => a.off - b.off) })), 'waterpass'); await save();
  }
  async function fromPoints(c) {
    let axis; try { axis = axisOf(c); } catch (e) { toast(e.message); return; } if (!axis) { toast('Tentukan as saluran dulu'); return; }
    const src = ctx.job.points.filter((p) => p.h !== null && !/^(RENCANA_|BM|POLIGON)/i.test(p.code) && !/^BM/i.test(p.name));
    const { r, v } = await form('Penampang dari titik Job', `<p>Titik diproyeksikan ke as saluran. Titik yang STA-nya berdekatan menjadi satu penampang. Titik BM, poligon, dan rencana tidak diikutkan.</p>${two(num('step', 'Jarak antar-STA (m)', 25), num('gap', 'Toleransi STA (± m)', 2))}${num('max', 'Offset terjauh (m)', 30)}<label class="tick"><input type="checkbox" name="good" checked><span>Hanya titik dari RTK, total station, waterpass, atau impor<br><small>Tinggi dari GPS ponsel terlalu kasar</small></span></label>`, [['', 'Batal'], ['ok', 'Ambil', 'primary']], (f) => {
      const o = { step: f.num('step', 'Jarak STA'), gap: f.num('gap', 'Toleransi'), maxOff: f.num('max', 'Offset') }; if (o.step <= 0 || o.gap <= 0 || o.gap * 2 >= o.step) throw new Error('Toleransi harus kurang dari setengah jarak STA');
      const crs = io.jobCrs(ctx.job), use = src.filter((p) => !f.on('good') || p.hs || p.acc === null).map((p) => ({ ...geo.project(p.lat, p.lon, crs), z: p.h })), all = cn.sectionsFrom(axis, use, o), out = all.filter((s) => s.pts.length > 1);
      if (!out.length) throw new Error('Tidak ada penampang dengan paling sedikit 2 titik'); return { out, skip: all.length - out.length };
    });
    if (r === 'ok') { put(c, v.out, 'titik Job', v.skip); await save(); }
  }
  // Potong permukaan TIN tegak lurus as di setiap STA
  async function fromSurface(c) {
    let axis; try { axis = axisOf(c); } catch (e) { toast(e.message); return; } if (!axis) { toast('Tentukan as saluran dulu'); return; }
    const list = ctx.surf.list; if (!list.length) { toast('Buat permukaan dulu di menu Permukaan dan kontur.'); return; }
    const { r, v } = await form('Penampang dari permukaan', `<p>Permukaan dipotong tegak lurus as saluran di setiap STA.</p><label class="field">Permukaan<select name="s">${list.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join('')}</select></label>${two(num('step', 'Jarak antar-STA (m)', 25), num('w', 'Lebar ke tiap sisi (m)', 15))}`, [['', 'Batal'], ['ok', 'Ambil', 'primary']], (f) => {
      const o = { s: list[f.at('s')], step: f.num('step', 'Jarak STA'), w: f.num('w', 'Lebar') }, a = axis[0].s, b = axis.at(-1).s; if (o.step < 1 || o.w <= 0) throw new Error('Jarak STA paling kecil 1 m, dan lebar harus lebih dari 0');
      o.stas = [a]; for (let x = Math.floor(a / o.step + 1) * o.step; x < b - 0.01; x += o.step) o.stas.push(x); o.stas.push(b); for (const q of c.design?.bed.filter((q, i, l) => i && q.sta === l[i - 1].sta && q.sta > a && q.sta < b) ?? []) if (!o.stas.some((x) => Math.abs(x - q.sta) < 0.01)) o.stas.push(q.sta);
      if (o.stas.length > 400) throw new Error('Terlalu banyak penampang. Perbesar jarak STA.'); return o;
    });
    if (r !== 'ok') return; let t; try { t = await ctx.surf.tinOf(v.s); } catch (e) { toast(e.message); return; } const out = []; let part = 0;
    // Ujung as sering tepat di tepi permukaan, jadi potongannya digeser 5 mm ke dalam
    for (const s of v.stas.sort((a, b) => a - b)) { const x = Math.min(axis.at(-1).s - 0.005, Math.max(axis[0].s + 0.005, s)), p = cn.fromStaOff(axis, x, -v.w), q = cn.fromStaOff(axis, x, v.w), run = slice(t, [[p.e, p.n], [q.e, q.n]]).find((l) => l[0][0] <= v.w + 1e-6 && l.at(-1)[0] >= v.w - 1e-6); if (run && (run[0][0] > 0.05 || run.at(-1)[0] < 2 * v.w - 0.05)) part++; if (run) out.push({ sta: Math.round(s * 1000) / 1000, pts: thin(run, 0.003).map(([d, z]) => ({ off: Math.round((d - v.w) * 1000) / 1000, z: Math.round(z * 1e4) / 1e4 })) }); }
    if (!out.length) { toast('As saluran berada di luar permukaan'); return; } put(c, out, `permukaan ${v.s.name}`); if (out.length < v.stas.length || part) toast(`${out.length} penampang dimasukkan${part ? `, ${part} lebih sempit karena tepi permukaan` : ''}${out.length < v.stas.length ? `, ${v.stas.length - out.length} STA di luar permukaan` : ''}`); await save();
  }
  async function editSection(c, s) {
    const { r, v } = await form(s ? `Penampang ${sta(s.sta)}` : 'Penampang baru', `${inp('sta', 'STA', s ? sta(s.sta) : '', 'placeholder="0+050"')}${area('pts', 'Tanah asli: offset lalu elevasi, satu per baris', s ? s.pts.map((p) => `${show(+p.off.toFixed(3))} ${show(+p.z.toFixed(4))}`).join('\n') : '', 7, '-5 13,20&#10;0 12,85&#10;5 13,10')}<p>Offset kiri negatif, kanan positif.</p>`, s ? [['del', 'Hapus', 'danger'], ...OK] : OK, (f) => {
      const pts = cn.parsePairs(f.at('pts'), (x) => { const q = geo.parseNum(x); if (Number.isNaN(q)) throw new Error(`"${x}" bukan angka`); return q; }, 'offset dan elevasi').map(([off, z]) => ({ off, z })).sort((a, b) => a.off - b.off);
      if (pts.length < 2) throw new Error('Isi paling sedikit 2 titik'); return { sta: f.via('sta', 'STA', cn.parseSta), pts };
    });
    if (r === 'del') { c.sections = c.sections.filter((x) => x !== s); await save(); return; }
    if (r !== 'ok') return;
    if (s) c.sections = c.sections.filter((x) => x !== s); put(c, [v], 'manual'); at = c.sections.findIndex((x) => Math.abs(x.sta - v.sta) < 0.01); await save();
  }
  async function stakeout(c) {
    const axis = axisOf(c); if (!axis || !c.design) { toast('Lengkapi as dan rencana saluran dulu'); return; }
    const { r, v } = await form('Titik stakeout rencana', `<p>Membuat titik as, tepi dasar, dan tepi atas saluran beserta elevasi rencananya. Bidik dengan RTK di menu Stakeout; selisih galian atau timbunan langsung tampil.</p>${num('step', 'Jarak antar-STA (m)', 25)}`, [['', 'Batal'], ['ok', 'Buat titik', 'primary']], (f) => {
      const st = f.num('step', 'Jarak STA'); if (st < 1) throw new Error('Jarak paling kecil 1 m'); const a = Math.max(axis[0].s, c.design.bed[0].sta), b = Math.min(axis.at(-1).s, c.design.bed.at(-1).sta); if (b <= a) throw new Error('STA as dan STA rencana tidak bertemu');
      const l = [a]; for (let x = Math.floor(a / st + 1) * st; x < b - 0.01; x += st) l.push(x); l.push(b); if (l.length > 400) throw new Error('Terlalu banyak titik. Perbesar jarak STA.'); return cn.stakePoints(axis, c.design, l);
    });
    if (r === 'ok') { const crs = io.jobCrs(ctx.job); await ctx.savePoints(v.map((p) => ({ name: p.name, code: p.code, h: p.z, ...geo.unproject(p.e, p.n, crs) })), null); }
  }

  // ---------- Tampilan ----------
  function view() {
    if (ctx.current() !== 'canal') return; // pemakai sudah pindah layar
    const c = ctx.job.canals.find((x) => x.id === openId);
    if (!c) {
      $('u-body').innerHTML = `<button id="cn-new" class="primary wide">Saluran baru</button>${ctx.job.canals.map((x) => item(`data-c="${x.id}"`, x.name, `${x.sections.length} penampang${x.design ? '' : ' · rencana belum diisi'}`)).join('') || '<p class="blank">Gabungkan hasil ukur dengan rencana saluran untuk mendapat potongan memanjang, melintang, dan volume galian.</p>'}`;
      $('cn-new').onclick = () => rename(null); $('u-body').querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { openId = b.dataset.c; at = 0; view(); $('tab-tools').scrollTop = 0; }; }); return;
    }
    const d = c.design, vol = d ? cn.volumes(c.sections, d) : null, rows = vol ? vol.rows : c.sections.map((s) => ({ sta: s.sta, ground: s.pts, err: 'Rencana belum diisi' })); at = Math.max(0, Math.min(at, c.sections.length - 1));
    const drops = d ? d.bed.filter((b, i) => i && b.sta === d.bed[i - 1].sta && rows.some((r) => r.sta < b.sta) && rows.some((r) => r.sta > b.sta) && !rows.some((r) => Math.abs(r.sta - b.sta) < 0.01)) : [];
    const has = rows.length > 0, fl = d ? cn.flow(d) : null;
    $('u-body').innerHTML = `<button class="subback" id="cn-back">‹ Semua saluran</button><h2 class="tight">${esc(c.name)}</h2>
      ${vol && has ? `<div class="tiles"><div><small>Galian</small><b>${nf(vol.cut, 1)} m³</b></div><div><small>Timbunan</small><b>${nf(vol.fill, 1)} m³</b></div></div>` : ''}
      ${vol?.bad ? `<p class="err">${vol.bad} penampang tidak terhitung karena di luar STA rencana atau titiknya kurang. Volumenya belum lengkap.</p>` : ''}${vol?.short ? `<p class="err">${vol.short} penampang datanya kurang lebar. Tanah di luar data dianggap datar.</p>` : ''}${drops.length ? `<p class="err">Bangunan terjun di ${drops.map((b) => sta(b.sta)).join(', ')} belum punya penampang di STA itu, jadi volumenya hanya perkiraan.</p>` : ''}
      ${item('id="cn-axis"', 'As saluran', c.axis ? `${esc(c.axis.name)} · mulai ${sta(c.axis.sta0)}` : 'Belum ada. Perlu untuk data RTK atau total station, dan stakeout.', 'Ubah')}
      ${item('id="cn-des"', 'Rencana', d ? `b ${nf(d.b, 2)} · 1:${nf(d.m, 2)} · h ${nf(d.h, 2)} · jagaan ${nf(d.w, 2)} m` : 'Belum diisi', d ? 'Ubah' : 'Isi')}
      <h2>Tambah data tanah asli</h2><div class="row"><button id="cn-wp">Dari waterpass</button><button id="cn-pt">Dari titik Job</button><button id="cn-sf">Dari permukaan</button><button id="cn-man">Ketik</button></div>
      ${has ? `<h2>Potongan memanjang</h2><div class="chart" id="cn-long"></div>
        <h2>Potongan melintang</h2><div class="stepper"><button id="cn-prev" aria-label="Penampang sebelumnya">‹</button><select id="cn-at" aria-label="STA">${rows.map((r, i) => `<option value="${i}" ${i === at ? 'selected' : ''}>STA ${sta(r.sta)}</option>`).join('')}</select><button id="cn-next" aria-label="Penampang berikutnya">›</button></div><div class="chart" id="cn-cross"></div><div id="cn-info"></div>
        <button id="cn-edit">Ubah penampang ini</button>` : '<p class="blank">Belum ada penampang.</p>'}
      ${fl ? `<h2>Kapasitas aliran</h2><p>Luas basah ${m3(fl.A)} m², jari-jari hidrolis ${m3(fl.R)} m</p><div class="scroll"><table><tr><th>Ruas</th><th>Kemiringan</th><th>v (m/s)</th><th>Q (m³/s)</th><th>Froude</th></tr>${fl.rows.map((r) => `<tr><td>${sta(r.from)}–${sta(r.to)}</td><td>${nf(r.S, 5)}</td>${r.v === null ? '<td colspan="3">dasar tidak menurun</td>' : `<td>${nf(r.v, 2)}</td><td>${m3(r.q)}</td><td>${nf(r.fr, 2)}</td>`}</tr>`).join('')}</table></div>` : ''}
      ${vol && has ? `<h2>Volume</h2><div class="scroll"><table><tr><th>STA</th><th>Tanah</th><th>Dasar</th><th>Galian m²</th><th>Timbunan m²</th><th>Galian m³</th><th>Timbunan m³</th></tr>${rows.map((r) => `<tr><td>${sta(r.sta)}</td><td>${r.ground?.length ? m3(cn.groundAt(r.ground, 0)) : '–'}</td>${r.err ? `<td colspan="5">${esc(r.err)}</td>` : `<td>${m3(r.bed)}</td><td>${m3(r.cut)}</td><td>${m3(r.fill)}</td>${r.gap ? '<td colspan="2">tidak terhitung</td>' : `<td>${nf(r.vCut, 2)}</td><td>${nf(r.vFill, 2)}</td>`}`}</tr>`).join('')}</table></div><p>Metode luas rata-rata. Belum termasuk kembang susut tanah dan tebal pasangan.</p>` : ''}
      <h2>Keluaran</h2><div class="row"><button id="cn-pdf" ${vol && has ? '' : 'disabled'}>PDF gambar</button><button id="cn-dxf" ${vol && has ? '' : 'disabled'}>DXF</button><button id="cn-csv" ${vol && has ? '' : 'disabled'}>CSV volume</button></div><div class="row gap"><button id="cn-stk" ${d && c.axis ? '' : 'disabled'}>Titik stakeout</button><button id="cn-set">Atur nama</button></div>`;
    const on = (id, fn) => { if ($(id)) $(id).onclick = fn; };
    on('cn-back', () => { openId = null; view(); }); on('cn-axis', () => setAxis(c)); on('cn-des', () => setDesign(c)); on('cn-wp', () => fromLevel(c)); on('cn-pt', () => fromPoints(c)); on('cn-sf', () => fromSurface(c)); on('cn-man', () => editSection(c, null)); on('cn-stk', () => stakeout(c)); on('cn-set', () => rename(c));
    on('cn-pdf', () => pdf(c, vol)); on('cn-dxf', () => download(cn.canalDxf(c.name, vol, d), `${c.name}.dxf`, 'application/dxf')); on('cn-csv', () => csv(c, vol));
    if (!has) return;
    const long = () => { const g = rows.filter((r) => r.ground?.length), H = d ? d.h + d.w : 0; sectionChart($('cn-long'), { title: `Potongan memanjang ${c.name}`, mark: rows[at].sta, series: [...(d ? [{ name: 'Dasar rencana', color: COLOR.bed, pts: d.bed.map((b) => [b.sta, b.z]) }] : []), { name: 'Tanah asli di as', color: COLOR.ground, pts: g.map((r) => [r.sta, cn.groundAt(r.ground, 0)]) }, ...(d ? [{ name: 'Tanggul rencana', color: COLOR.top, dash: '6 4', pts: d.bed.map((b) => [b.sta, b.z + H]) }] : [])], snaps: [...g.map((r) => r.sta), ...(d ? d.bed.map((b) => b.sta) : [])], xfmt: (x, full) => (full ? `STA ${sta(x)}` : sta(x)), zfmt: (z, full) => nf(z, full ? 3 : 2) }); };
    const cross = () => {
      const r = rows[at]; $('cn-at').value = at; $('cn-prev').disabled = !at; $('cn-next').disabled = at === rows.length - 1;
      sectionChart($('cn-cross'), { title: `Potongan melintang STA ${sta(r.sta)}`, maxVe: 2, bands: r.bands, series: [...(r.line ? [{ name: 'Rencana', color: COLOR.bed, pts: r.line.map((p) => [p.off, p.z]) }] : []), { name: 'Tanah asli', color: COLOR.ground, pts: r.ground.map((p) => [p.off, p.z]) }], snaps: [...r.ground, ...(r.line || [])].map((p) => +p.off.toFixed(4)), xfmt: (x, full) => (full ? (Math.abs(x) < 0.005 ? 'As' : `${x < 0 ? 'Kiri' : 'Kanan'} ${nf(Math.abs(x), 2)} m`) : nf(x, Number.isInteger(x) ? 0 : 1)), zfmt: (z, full) => nf(z, full ? 3 : 2) });
      $('cn-info').innerHTML = r.err ? `<p class="err">${esc(r.err)}</p>` : res([['Galian', `${m3(r.cut)} m²`], ['Timbunan', `${m3(r.fill)} m²`], ['Sumber', esc(c.sections[at].src)]]);
    };
    const go = (i) => { at = i; cross(); long(); }; long(); cross(); on('cn-prev', () => go(at - 1)); on('cn-next', () => go(at + 1)); $('cn-at').onchange = (e) => go(Number(e.target.value)); on('cn-edit', () => editSection(c, c.sections[at]));
  }
  function csv(c, vol) {
    let a = 0, b = 0; const f = (v, k = 3) => v.toFixed(k).replace('.', ',');
    const body = vol.rows.map((r) => { const g = r.ground?.length ? f(cn.groundAt(r.ground, 0)) : ''; if (r.err) return [sta(r.sta), f(r.len, 2), g, r.err]; a += r.vCut; b += r.vFill; return [sta(r.sta), f(r.len, 2), g, f(r.bed), f(r.top), f(r.cut), f(r.fill), r.gap ? '' : f(r.vCut), r.gap ? '' : f(r.vFill), f(a), f(b)]; });
    download(`\ufeff${[['STA', 'Jarak', 'Tanah_asli_as', 'Dasar_rencana', 'Tanggul_rencana', 'Luas_galian', 'Luas_timbunan', 'Vol_galian', 'Vol_timbunan', 'Kumulatif_galian', 'Kumulatif_timbunan'], ...body].map((r) => r.join(';')).join('\r\n')}\r\n`, `${c.name}-volume.csv`, 'text/csv');
  }

  // ---------- PDF A4 mendatar, berskala ----------
  function pdf(c, vol) {
    const p = new Pdf(); p.W = 842; p.H = 595; const MM = 72 / 25.4, BLUE = [0.1, 0.4, 0.8], BROWN = [0.75, 0.32, 0.05], TEAL = [0, 0.5, 0.4], d = c.design, H = d.h + d.w, rows = vol.rows, good = rows.filter((r) => r.ground?.length);
    const head = (t, s) => { p.addPage(); p.text(40, 36, `${t} ${c.name}`, { size: 13, bold: true }); p.text(40, 52, s, { size: 9 }); p.text(660, 36, `${ctx.job.name}`.slice(0, 32), { size: 9 }); p.text(660, 48, today(), { size: 9 }); };
    const key = (y, ks) => { let x = 40; for (const [n, col] of ks) { p.line(x, y - 3, x + 18, y - 3, col); p.text(x + 22, y, n, { size: 8 }); x += 32 + p.width(n, 8); } };
    const clip = (pts, a, b) => { const o = []; for (let i = 0; i < pts.length; i++) { const [q, r] = [pts[i], pts[i + 1]]; if (q[0] >= a - 1e-6 && q[0] <= b + 1e-6) o.push(q); if (r && r[0] > q[0]) for (const x of [a, b]) if (x > q[0] + 1e-6 && x < r[0] - 1e-6) o.push([x, q[1] + ((r[1] - q[1]) * (x - q[0])) / (r[0] - q[0])]); } return o; };
    const poly = (pts, X, Y, col) => { for (let i = 1; i < pts.length; i++) p.line(X(pts[i - 1][0]), Y(pts[i - 1][1]), X(pts[i][0]), Y(pts[i][1]), col); };
    const gnd = good.map((r) => [r.sta, cn.groundAt(r.ground, 0)]), bed = d.bed.map((b) => [b.sta, b.z]), top = d.bed.map((b) => [b.sta, b.z + H]);
    const s0 = Math.min(bed[0][0], gnd[0]?.[0] ?? Infinity), s1 = Math.max(bed.at(-1)[0], gnd.at(-1)?.[0] ?? -Infinity), LX = 150, sh = [500, 1000, 2000, 5000, 10000].find((s) => (s1 - s0) / ((655 / MM / 1000) * s) <= 6) || 10000, per = Math.floor(((655 / MM) * sh) / 1000 / 20) * 20;
    for (let a = s0; a < s1 - 1e-6; a += per) {
      const b = Math.min(a + per, s1), sets = [bed, gnd, top].map((q) => clip(q, a, b)), zs = sets.flat().map((q) => q[1]); if (!zs.length) continue;
      const lo = Math.floor(Math.min(...zs)) - 1, hi = Math.max(...zs), sv = [20, 50, 100, 200, 500, 1000, 2000].find((s) => ((hi - lo) * 1000 * MM) / s <= 330) || 5000, yb = 425, X = (x) => LX + ((x - a) * 1000 * MM) / sh, Y = (z) => yb - ((z - lo) * 1000 * MM) / sv;
      head('Potongan memanjang', `STA ${sta(a)} – ${sta(b)} · Skala H 1:${sh}, V 1:${sv} · Datum ${nf(lo, 2)} m`); key(70, [['Tanah asli di as', BROWN], ['Dasar rencana', BLUE], ['Tanggul rencana', TEAL]]);
      p.line(LX, yb, X(b), yb); const dz = [0.5, 1, 2, 5, 10, 20].find((k) => (k * 1000 * MM) / sv >= 22) || 50; for (let z = lo; z <= hi + 1e-6; z += dz) { p.line(LX - 4, Y(z), LX, Y(z)); p.text(LX - 38, Y(z) + 3, nf(z, 1), { size: 7.5 }); }
      poly(sets[1], X, Y, BROWN); poly(sets[0], X, Y, BLUE); poly(sets[2], X, Y, TEAL);
      ['STA', 'Tanah asli', 'Dasar rencana', 'Tanggul rencana', 'Beda tanah–dasar'].forEach((t, i) => { p.text(40, 447 + i * 20, t, { size: 8, bold: true }); p.line(40, 452 + i * 20, X(b), 452 + i * 20); });
      let last = -99; for (const r of good) { if (r.sta < a - 1e-6 || r.sta > b + 1e-6) continue; const x = X(r.sta), g = cn.groundAt(r.ground, 0); p.line(x, yb, x, Y(g)); if (x - last < 36) continue; last = x; [sta(r.sta), m3(g), ...(r.err ? ['–', '–', '–'] : [m3(r.bed), m3(r.top), m3(g - r.bed)])].forEach((t, i) => p.text(x - 13, 447 + i * 20, t, { size: 7.5 })); }
    }
    // Penampang: satu skala untuk semua, dua per halaman
    const ext = good.map((r) => { const q = [...r.ground, ...(r.line || [])]; return { w: Math.max(...q.map((v) => Math.abs(v.off))), lo: Math.min(...q.map((v) => v.z)), hi: Math.max(...q.map((v) => v.z)) }; });
    const sc = [20, 50, 100, 200, 250, 500, 1000].find((s) => ext.every((e) => (e.w * 2000 * MM) / s <= 740 && ((e.hi - e.lo) * 1000 * MM) / s <= 165)) || 2000;
    good.forEach((r, i) => {
      if (i % 2 === 0) { head('Potongan melintang', `Skala H = V = 1:${sc}`); key(70, [['Tanah asli', BROWN], ['Rencana', BLUE]]); }
      const y0 = 92 + (i % 2) * 245, e = ext[i], X = (x) => 421 + (x * 1000 * MM) / sc, Y = (z) => y0 + 190 - ((z - e.lo) * 1000 * MM) / sc;
      p.text(40, y0, `STA ${sta(r.sta)}`, { size: 11, bold: true }); p.text(130, y0, r.err || `Galian ${m3(r.cut)} m² · Timbunan ${m3(r.fill)} m² · Dasar rencana ${m3(r.bed)} · Tanah di as ${m3(cn.groundAt(r.ground, 0))}${r.short ? ' · data tanah kurang lebar' : ''}`, { size: 9 });
      p.line(421, y0 + 12, 421, y0 + 195); poly(r.ground.map((q) => [q.off, q.z]), X, Y, BROWN); if (r.line) poly(r.line.map((q) => [q.off, q.z]), X, Y, BLUE);
      let lx = -99; for (const q of r.ground) { const x = X(q.off); p.line(x, y0 + 195, x, y0 + 199); if (x - lx < 34) continue; lx = x; p.text(x - 12, y0 + 208, nf(q.off, 2), { size: 7 }); p.text(x - 12, y0 + 218, m3(q.z), { size: 7 }); } p.text(40, y0 + 208, 'Offset', { size: 7 }); p.text(40, y0 + 218, 'Elevasi', { size: 7 });
    });
    const X = [40, 110, 170, 260, 350, 440, 530, 630, 730], hd = ['STA', 'Jarak (m)', 'Galian (m²)', 'Timbunan (m²)', 'Galian (m³)', 'Timbunan (m³)', 'Kum. galian', 'Kum. timbunan']; let y = 999, A = 0, B = 0;
    const row = (t, bold) => { t.forEach((s, i) => p.text(X[i], y, s, { size: 9, bold })); p.line(40, y + 5, 802, y + 5); y += 17; };
    for (const r of rows) { if (y > 555) { head('Volume', 'Metode luas rata-rata. Belum termasuk kembang susut tanah dan tebal pasangan.'); y = 80; row(hd, true); } if (r.err) { row([sta(r.sta), nf(r.len, 2), r.err]); continue; } A += r.vCut; B += r.vFill; row([sta(r.sta), nf(r.len, 2), m3(r.cut), m3(r.fill), r.gap ? '–' : nf(r.vCut, 2), r.gap ? '–' : nf(r.vFill, 2), nf(A, 2), nf(B, 2)]); }
    y += 4; p.text(40, y, `Jumlah galian ${nf(vol.cut, 2)} m³, timbunan ${nf(vol.fill, 2)} m³${vol.bad ? ` (${vol.bad} penampang tidak terhitung)` : ''}`, { size: 11, bold: true });
    download(p.output(c.name), `${c.name}.pdf`, 'application/pdf');
  }
  return { view, reset: () => { openId = null; at = 0; } };
}
