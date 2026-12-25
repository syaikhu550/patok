// Layar alat ukur: buku waterpass, total station, poligon, dan RTK.
import * as geo from './geo.js';
import * as io from './io.js';
import * as store from './store.js';
import * as sv from './survey.js';
import { parseTs, guessColumns, rtkPoints, RTK_FIELDS, QNAME } from './instruments.js';
import { canSerial, canBle } from './rtk.js';
import { parseSta, staText } from './canal.js';
import { makeForms } from './forms.js';
import { Pdf } from './media.js';

export function initField(ctx) {
  const { $, esc, nf, ask, toast, persist, download, pickFile } = ctx, { inp, num, two, form, OK, res, item, show } = makeForms(ctx);
  const open = { wp: null, ts: null, poly: null }; // buku yang sedang dibuka, per alat
  const m3 = (v) => (v === null || v === undefined ? '–' : nf(v, 3)), mm = (v) => `${nf(v * 1000, 1)} mm`;
  const today = () => new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  const crsNow = () => io.jobCrs(ctx.job) || (ctx.fix ? geo.utmCodeFor(ctx.fix.lat, ctx.fix.lon) : null);
  const crsPick = () => `<label class="field">Sistem koordinat<select name="crs">${ctx.crsOptions}</select></label>`;
  const setCrs = (d, v) => { d.querySelector('[name=crs]').value = v || crsNow() || 'utm:48:S'; };
  const known = (crs) => new Map(ctx.job.points.map((p) => { const q = geo.project(p.lat, p.lon, crs); return [p.name.trim().toLowerCase(), { e: q.e, n: q.n, z: p.h }]; }));
  const names = (id) => `<datalist id="${id}">${ctx.job.points.slice(0, 500).map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>`;
  // Job kosong mengikuti sistem koordinat data pertamanya
  const keepCrs = (crs) => { if (ctx.job.crs === 'auto' && !ctx.job.points.length && !ctx.job.shapes.length) ctx.job.crs = crs; };
  const save = async (view) => { await persist(); view(); };
  const back = (fn, label) => { const b = document.createElement('button'); b.textContent = `‹ ${label}`; b.className = 'subback'; b.onclick = fn; $('u-body').prepend(b); };
  const csvCell = (s) => { s = String(s ?? ''); return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = (rows) => `\ufeff${rows.map((r) => r.map((c) => csvCell(typeof c === 'number' ? String(c).replace('.', ',') : c)).join(';')).join('\r\n')}\r\n`;
  // Daftar buku yang sama bentuknya untuk ketiga alat
  function list(kind, arr, empty, add, sub, view) {
    $('u-body').innerHTML = `<button id="fl-new" class="primary wide">${add}</button>${arr.length ? [...arr].sort((a, b) => b.t - a.t).map((b) => item(`data-b="${b.id}"`, b.name, sub(b))).join('') : `<p class="blank">${empty}</p>`}`;
    $('u-body').querySelectorAll('[data-b]').forEach((b) => { b.onclick = () => { open[kind] = b.dataset.b; view(); $('tab-tools').scrollTop = 0; }; });
  }
  const current = (kind, arr) => arr.find((b) => b.id === open[kind]);
  async function dropBook(kind, key, b, view) {
    if (!await ask(`Hapus ${b.name}?`, 'Semua bacaan di dalamnya hilang permanen. Titik yang sudah disimpan ke Job tetap ada.', 'Hapus')) return;
    ctx.job[key] = ctx.job[key].filter((x) => x !== b); open[kind] = null; await save(view);
  }

  // ---------- Waterpass ----------
  const TYPE = { b: 'Belakang', t: 'Tengah', m: 'Muka' };
  async function levelBook(b) {
    const { r, v } = await form(b ? 'Atur buku ukur' : 'Buku ukur waterpass', `${inp('name', 'Nama', b?.name ?? `Waterpass ${today()}`)}
      ${two(inp('bm', 'BM awal', b?.bm ?? '', 'list="wp-pts" placeholder="mis. BM1"'), num('z0', 'Elevasi BM awal (m)', b?.z0))}
      <p>Penutup: isi bila berakhir di BM lain. Kosongkan bila kembali ke BM awal.</p>${two(inp('cp', 'BM akhir', b?.close?.pt ?? '', 'list="wp-pts"'), num('cz', 'Elevasi BM akhir (m)', b?.close?.z))}
      ${num('tol', 'Toleransi (mm × √jarak km)', b?.tol ?? 10)}${two(inp('operator', 'Juru ukur', b?.operator ?? ''), inp('gear', 'Alat', b?.gear ?? ''))}${names('wp-pts')}`,
    b ? [['del', 'Hapus buku', 'danger'], ...OK] : OK, (f) => {
      const cp = f.at('cp'), cz = f.num('cz', 'Elevasi BM akhir', true); if (Boolean(cp) !== (cz !== null)) throw new Error('BM akhir perlu nama dan elevasi');
      const tol = f.num('tol', 'Toleransi'); if (tol <= 0) throw new Error('Toleransi harus lebih dari 0');
      if (cp && sv.same(cp, f.at('bm'))) throw new Error('BM akhir sama dengan BM awal. Kosongkan saja.');
      return { name: f.text('name', 'Nama'), bm: f.text('bm', 'BM awal'), z0: f.num('z0', 'Elevasi BM awal'), close: cp ? { pt: cp, z: cz } : null, tol, operator: f.at('operator'), gear: f.at('gear') };
    }, (d) => { for (const [n, z] of [['bm', 'z0'], ['cp', 'cz']]) d.querySelector(`[name=${n}]`).onchange = (e) => { const p = ctx.job.points.find((x) => sv.same(x.name, e.target.value)), t = d.querySelector(`[name=${z}]`); if (p && p.h !== null && p.hs && !t.value) t.value = show(+p.h.toFixed(4)); }; });
    if (r === 'del') return dropBook('wp', 'levels', b, levelView);
    if (r !== 'ok') return;
    if (b) Object.assign(b, v); else { b = { id: store.uid(), t: Date.now(), rows: [], ...v }; ctx.job.levels.push(b); open.wp = b.id; }
    await save(levelView);
  }
  async function levelRow(b, i = null, again = false) {
    const c = sv.level(i === null ? b : { ...b, rows: b.rows.slice(0, i) }), r0 = i === null ? null : b.rows[i], prev = b.rows.at(-1);
    const lastFull = !c.open && c.n > 0, type = r0?.type ?? (c.open ? (prev?.type === 't' ? 't' : 'm') : 'b');
    const hint = c.open ? `Tinggi garis bidik ${m3(c.open.hi)} m, dari ${c.open.b.pt}.` : `Pindah alat: baca belakang ke ${c.tp}.`;
    const { r, v } = await form(i === null ? 'Tambah bacaan' : 'Ubah bacaan', `${lastFull && !r0 && again ? '<p class="okmsg">Tersimpan.</p>' : ''}<p>${esc(hint)}</p>
      <div class="seg" id="wr-t">${Object.entries(TYPE).map(([k, l]) => `<button type="button" data-k="${k}" aria-pressed="${k === type}">${l}</button>`).join('')}</div>
      ${inp('pt', 'Titik', r0?.pt ?? (type === 'b' ? c.tp : ''))}
      <div class="three">${num('ba', 'Atas (BA)', r0?.ba)}${num('bt', 'Tengah (BT)', r0?.bt)}${num('bb', 'Bawah (BB)', r0?.bb)}</div><p id="wr-live"></p>
      ${two(inp('sta', 'STA (bila penampang)', r0 && r0.sta !== null ? staText(r0.sta) : r0 || prev?.type !== 't' || prev.sta === null || prev.sta === undefined ? '' : staText(prev.sta), 'placeholder="0+050"'), num('off', 'Offset dari as (m)', r0?.off, 'placeholder="kiri −, kanan +"'))}`,
    [...(i === null ? [['', 'Selesai']] : [['del', 'Hapus', 'danger'], ['', 'Batal']]), ...(i === null ? [['next', 'Simpan, lanjut', 'primary']] : [['ok', 'Simpan', 'primary']])], (f) => {
      const k = $('wr-t').querySelector('[aria-pressed=true]').dataset.k, ba = f.via('ba', 'BA', sv.rod, true), bb = f.via('bb', 'BB', sv.rod, true);
      if ((ba === null) !== (bb === null)) throw new Error('Isi BA dan BB, atau kosongkan keduanya');
      if (ba !== null && ba <= bb) throw new Error('BA harus lebih besar dari BB');
      let bt = f.via('bt', 'BT', sv.rod, ba !== null); bt ??= Math.round((ba + bb) * 5000) / 10000;
      if (ba !== null && (bt > ba || bt < bb)) throw new Error('BT harus di antara BA dan BB');
      const sta = f.via('sta', 'STA', parseSta, true), off = f.num('off', 'Offset', true); if (off !== null && sta === null) throw new Error('Offset perlu STA');
      const pt = f.at('pt') || (sta !== null ? `${staText(sta)}/${off === null || off === 0 ? 'AS' : `${off < 0 ? 'KI' : 'KA'}${show(Math.abs(off))}`}` : '');
      if (!pt) throw new Error('Nama titik belum diisi');
      if (i === null) { if (k === 'b' && c.open) throw new Error('Baca muka dulu sebelum pindah alat'); if (k !== 'b' && !c.open) throw new Error(`Baca belakang ke ${c.tp} dulu`); if (k === 'b' && !sv.same(pt, c.tp)) throw new Error(`Bacaan belakang harus ke ${c.tp}`); }
      return { pt, type: k, ba, bt, bb, sta, off: sta === null ? null : off ?? 0 };
    }, (d) => {
      const at = (n) => { try { return sv.rod(d.querySelector(`[name=${n}]`).value); } catch { return null; } };
      const live = () => {
        const [a, t, bb] = ['ba', 'bt', 'bb'].map(at), out = [];
        if (t !== null) out.push(`BT ${m3(t)} m`);
        if (a !== null && bb !== null) { out.push(`jarak ${nf((a - bb) * 100, 1)} m`); const g = (a + bb) / 2; if (t === null) out.push(`BT dari rata-rata ${m3(g)} m`); else if (Math.abs(g - t) > 0.0021) out.push(`cek bacaan: (BA+BB)/2 = ${m3(g)}`); }
        const k = $('wr-t').querySelector('[aria-pressed=true]').dataset.k; if (k !== 'b' && c.open && t !== null) out.push(`elevasi ${m3(c.open.hi - t)}`);
        $('wr-live').textContent = out.join(' · ') || 'Bacaan bulat dibaca sebagai mm: 1234 = 1,234 m.';
      };
      $('wr-t').onclick = (e) => { const k = e.target.dataset.k; if (!k) return; for (const x of $('wr-t').children) x.setAttribute('aria-pressed', String(x === e.target)); const p = d.querySelector('[name=pt]'); if (k === 'b') p.value = c.tp; else if (p.value === c.tp) p.value = ''; live(); };
      d.oninput = live; live(); setTimeout(() => d.querySelector(type === 'b' && !r0 ? '[name=ba]' : '[name=pt]').focus(), 50);
    });
    $('dlg').oninput = null;
    if (r === 'del') { if (await ask('Hapus bacaan ini?', 'Bacaan sesudahnya dihitung ulang dan bisa menjadi tidak sah.', 'Hapus')) { b.rows.splice(i, 1); await save(levelView); } return; }
    if (!v || (r !== 'ok' && r !== 'next')) { levelView(); return; }
    if (i === null) b.rows.push({ id: store.uid(), ...v }); else Object.assign(b.rows[i], v);
    await save(levelView); if (r === 'next') await levelRow(b, null, true);
  }
  function levelSummary(b, c) {
    const out = [['BM awal', `${esc(b.bm)} · ${m3(b.z0)} m`], ['Slag selesai', String(c.n)]];
    if (c.D) out.push(['Jarak total', `${nf(c.D, 1)} m`], ['Jumlah jarak belakang / muka', `${nf(c.db, 1)} / ${nf(c.dm, 1)} m`, Math.abs(c.db - c.dm) > 0.1 * c.D]);
    if (c.n) out.push(['ΣB − ΣM', `${m3(c.sumB - c.sumM)} m`]);
    if (c.f !== null) {
      out.push(['Salah penutup', `${c.f > 0 ? '+' : ''}${mm(c.f)}`, c.ok === false], ['Toleransi', c.tol === null ? 'tidak bisa dicek: BA dan BB belum lengkap' : `± ${mm(c.tol)} · ${c.ok ? 'memenuhi' : 'tidak memenuhi, elevasi belum dikoreksi'}`, c.ok === false]);
      if (c.adjusted) out.push(['Koreksi dibagi menurut', c.by]);
    } else if (c.n) out.push(['Penutup', `belum tertutup ke ${esc(b.close?.pt || b.bm)}; elevasi belum dikoreksi`]);
    return out;
  }
  function levelView() {
    if (ctx.current() !== 'wp') return; // pemakai sudah pindah layar
    const b = current('wp', ctx.job.levels);
    if (!b) { list('wp', ctx.job.levels, 'Catat bacaan rambu di lapangan. Elevasi, salah penutup, dan koreksinya langsung dihitung.', 'Buku ukur baru', (x) => { const c = sv.level(x); return `${esc(x.bm)} · ${c.n} slag${c.f === null ? '' : ` · penutup ${mm(c.f)}`}`; }, levelView); $('fl-new').onclick = () => levelBook(null); return; }
    const c = sv.level(b), bad = c.rows.find((r) => r.err);
    $('u-body').innerHTML = `<h2 class="tight">${esc(b.name)}</h2>${res(levelSummary(b, c))}${bad ? `<p class="err">${esc(bad.pt)}: ${esc(bad.err)}. Baris sesudahnya belum dihitung.</p>` : ''}
      <button id="wp-add" class="primary wide">Tambah bacaan</button><div class="row gap"><button id="wp-set">Atur</button><button id="wp-z" ${c.rows.some((r) => r.adj !== null) ? '' : 'disabled'}>Pakai elevasi</button><button id="wp-csv">CSV</button><button id="wp-pdf">PDF</button></div>
      ${c.rows.map((r, i) => item(`data-i="${i}"`, `${r.pt}`, `${TYPE[r.type]} ${m3(r.bt)}${r.d === null ? '' : ` · ${nf(r.d, 1)} m`}${r.sta === null ? '' : ` · STA ${staText(r.sta)} ${r.off ? nf(r.off, 2) : 'as'}`}${r.warn || r.err ? `<br><span class="err">${esc(r.err || r.warn)}</span>` : ''}`, r.adj === null ? '' : m3(r.adj), r.type === 'b' ? 'slag' : '')).join('') || '<p class="blank">Belum ada bacaan. Mulai dengan bacaan belakang ke BM awal.</p>'}`;
    back(() => { open.wp = null; levelView(); }, 'Semua buku');
    $('wp-add').onclick = () => levelRow(b); $('wp-set').onclick = () => levelBook(b);
    $('u-body').querySelectorAll('[data-i]').forEach((x) => { x.onclick = () => levelRow(b, Number(x.dataset.i)); });
    $('wp-z').onclick = async () => {
      const z = new Map(); for (const r of c.rows) if (r.adj !== null) z.set(r.pt.trim().toLowerCase(), r.adj);
      z.set(b.bm.trim().toLowerCase(), b.z0); if (b.close) z.set(b.close.pt.trim().toLowerCase(), b.close.z);
      const hit = ctx.job.points.filter((p) => z.has(p.name.trim().toLowerCase()));
      if (!hit.length) { toast('Tidak ada titik Job dengan nama yang sama. Samakan nama titiknya dulu.'); return; }
      if (!await ask(`Ganti elevasi ${hit.length} titik?`, `${hit.slice(0, 8).map((p) => p.name).join(', ')}${hit.length > 8 ? '…' : ''}. Elevasi lama diganti hasil waterpass${c.adjusted ? ' yang sudah dikoreksi' : ' yang belum dikoreksi'}. Posisi E dan N tetap.`, 'Ganti elevasi')) return;
      for (const p of hit) { p.h = z.get(p.name.trim().toLowerCase()); p.hs = 'wp'; }
      await persist(); ctx.redraw(); toast(`Elevasi ${hit.length} titik diganti`);
    };
    const table = c.rows.map((r) => [r.pt, r.sta === null ? '' : staText(r.sta), r.off ?? '', TYPE[r.type], r.ba ?? '', r.bt, r.bb ?? '', r.d === null ? '' : +r.d.toFixed(1), r.z === null ? '' : +r.z.toFixed(4), r.adj === null ? '' : +r.adj.toFixed(4)]);
    $('wp-csv').onclick = () => download(csv([['Titik', 'STA', 'Offset', 'Bacaan', 'BA', 'BT', 'BB', 'Jarak_m', 'Elevasi_hitung', 'Elevasi_koreksi'], ...table]), `${b.name}.csv`, 'text/csv');
    $('wp-pdf').onclick = () => {
      const p = new Pdf(), X = [40, 130, 185, 225, 275, 320, 365, 410, 455, 510], head = ['Titik', 'STA', 'Offset', 'Bacaan', 'BA', 'BT', 'BB', 'Jarak', 'Elevasi', 'Koreksi']; let y = 0;
      const page = () => { p.addPage(); p.text(40, 50, b.name, { size: 15, bold: true }); p.text(40, 68, `${ctx.job.name} · ${today()}${b.operator ? ` · Juru ukur: ${b.operator}` : ''}${b.gear ? ` · Alat: ${b.gear}` : ''}`, { size: 9 }); y = 92; };
      const row = (r, bold) => { r.forEach((s, i) => p.text(X[i], y, typeof s === 'number' ? nf(s, i === 7 ? 1 : i === 2 ? 2 : 3) : p.wrap(s, (X[i + 1] ?? 560) - X[i] - 4, 8.5, bold)[0], { size: 8.5, bold })); p.line(40, y + 4, 555, y + 4); y += 15; };
      page(); for (const [a, v] of levelSummary(b, c)) { p.text(40, y, a.replace(/Σ/g, 'Jumlah ').replace('−', '-'), { size: 9 }); p.text(210, y, v.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)), { size: 9, bold: true }); y += 14; }
      y += 12; row(head, true); for (const r of table) { if (y > 800) { page(); row(head, true); } row(r); }
      download(p.output(b.name), `${b.name}.pdf`, 'application/pdf');
    };
  }

  // ---------- Total station ----------
  const toJob = (pts, crs) => pts.map((p) => ({ name: p.name, code: p.code, h: p.z, ...geo.unproject(p.e, p.n, crs) }));
  async function tsBook(b) {
    const { r, v } = await form(b ? 'Atur buku ukur' : 'Buku ukur total station', `${inp('name', 'Nama', b?.name ?? `Total station ${today()}`)}${crsPick()}
      <label class="tick"><input type="checkbox" name="grid" ${b?.grid === false ? '' : 'checked'}><span>Ubah jarak lapangan ke jarak grid<br><small>Matikan bila faktor skala sudah diatur di alat</small></span></label>
      <label class="tick"><input type="checkbox" name="curve" ${b?.curve === false ? '' : 'checked'}><span>Koreksi lengkung bumi dan refraksi<br><small>Matikan bila sudah aktif di alat</small></span></label>`,
    b ? [['del', 'Hapus buku', 'danger'], ...OK] : OK, (f) => ({ name: f.text('name', 'Nama'), crs: f.at('crs'), grid: f.on('grid'), curve: f.on('curve') }), (d) => setCrs(d, b?.crs));
    if (r === 'del') { await dropBook('ts', 'stations', b, tsView); return null; }
    if (r !== 'ok') return null;
    if (b) Object.assign(b, v); else { b = { id: store.uid(), t: Date.now(), setups: [], ...v }; ctx.job.stations.push(b); open.ts = b.id; }
    await save(tsView); return b;
  }
  async function tsSetup(b, s) {
    const { r, v } = await form(s ? 'Ubah tempat alat' : 'Alat berdiri', `<p>Kosongkan koordinat bila titiknya sudah ada di Job atau sudah diukur di buku ini.</p>${two(inp('stn', 'Alat di titik', s?.stn, 'list="ts-pts"'), num('hi', 'Tinggi alat (m)', s?.hi))}
      <div class="three">${num('e', 'E', s?.e)}${num('n', 'N', s?.n)}${num('z', 'Z', s?.z)}</div>
      ${two(inp('bs', 'Titik belakang', s?.bs, 'list="ts-pts"'), inp('hbs', 'Bacaan Hz ke belakang', s ? sv.dms(s.hbs ?? 0, 1) : '0'))}${inp('az', 'Azimut ke belakang (bila koordinatnya tidak ada)', s?.az === null || s?.az === undefined ? '' : sv.dms(s.az, 1), 'placeholder="45 30 10"')}${names('ts-pts')}`,
    s ? [['del', 'Hapus', 'danger'], ...OK] : OK, (f) => {
      const e = f.num('e', 'E', true), n = f.num('n', 'N', true); if ((e === null) !== (n === null)) throw new Error('Isi E dan N, atau kosongkan keduanya');
      if (e !== null) { const why = io.checkEN(e, n, b.crs); if (why) throw new Error(why); }
      const o = { stn: f.text('stn', 'Alat di titik'), hi: f.num('hi', 'Tinggi alat', true), e, n, z: f.num('z', 'Z', true), bs: f.at('bs'), hbs: f.via('hbs', 'Bacaan belakang', sv.angle, true) ?? 0, az: f.via('az', 'Azimut', sv.angle, true) };
      if (!o.bs && o.az === null) throw new Error('Isi titik belakang atau azimutnya');
      return o;
    });
    if (r === 'del') { if (await ask('Hapus tempat alat ini?', `${s.obs.length} bidikannya ikut terhapus.`, 'Hapus')) { b.setups = b.setups.filter((x) => x !== s); await save(tsView); } return; }
    if (r !== 'ok') return;
    if (s) Object.assign(s, v); else b.setups.push({ id: store.uid(), obs: [], ...v });
    await save(tsView);
  }
  async function tsObs(b, s, o) {
    const last = s.obs.at(-1);
    const { r, v } = await form(o ? 'Ubah bidikan' : `Bidikan dari ${s.stn}`, `${two(inp('pt', 'Titik', o?.pt), inp('code', 'Kode', o?.code ?? last?.code))}${two(inp('hr', 'Horizontal (Hz)', o ? sv.dms(o.hr, 1) : '', 'placeholder="45 30 10"'), inp('vz', 'Vertikal (zenit)', o ? sv.dms(o.vz, 1) : '', 'placeholder="89 58 20"'))}
      ${two(num('sd', 'Jarak miring (m)', o?.sd), num('ht', 'Tinggi prisma (m)', o?.ht ?? last?.ht))}<p>Satu angka dibaca sebagai derajat desimal. Bacaan luar biasa boleh dimasukkan dengan nama titik yang sama; hasilnya dirata-rata.</p>`,
    o ? [['del', 'Hapus', 'danger'], ...OK] : [['', 'Selesai'], ['next', 'Simpan, lanjut', 'primary']], (f) => {
      const x = { pt: f.text('pt', 'Titik'), code: f.at('code'), hr: f.via('hr', 'Horizontal', sv.angle), vz: f.via('vz', 'Vertikal', sv.angle), sd: f.num('sd', 'Jarak miring'), ht: f.num('ht', 'Tinggi prisma', true) };
      if (x.sd <= 0) throw new Error('Jarak miring harus lebih dari 0');
      const t = x.vz > 180 ? 360 - x.vz : x.vz; if (t < 20 || t > 160) throw new Error('Sudut vertikal harus zenit: 90° berarti mendatar'); return x;
    });
    if (r === 'del') { s.obs = s.obs.filter((x) => x !== o); await save(tsView); return; }
    if (!v || (r !== 'ok' && r !== 'next')) return;
    if (o) Object.assign(o, v); else s.obs.push({ id: store.uid(), ...v });
    await save(tsView); if (r === 'next') await tsObs(b, s, null);
  }
  async function tsImport(b) {
    const f = await pickFile('.gsi,.sdr,.txt,.raw,text/plain'); if (!f) return;
    let d; try { d = parseTs(await f.text()); } catch (e) { toast(e.message); return; }
    if (!d.points.length && !d.setups.length) { toast('Tidak ada data ukur yang terbaca'); return; }
    const { r } = await form('Impor total station', `<p>${esc(f.name)}</p>${res([['Titik berkoordinat', d.points.length], ['Tempat alat', d.setups.length], ['Bidikan', d.setups.reduce((a, s) => a + s.obs.length, 0)], ...(d.skipped ? [['Baris dilewati', d.skipped]] : [])])}
      ${d.points.length ? '<label class="tick"><input type="checkbox" name="pts" checked>Simpan titik berkoordinat ke Job</label>' : ''}<p>Koordinat dibaca sebagai ${geo.crsName(b.crs)}.</p>`, [['', 'Batal'], ['ok', 'Impor', 'primary']], (x) => {
      const bad = d.points.map((p) => io.checkEN(p.e, p.n, b.crs)).find(Boolean); if (bad && x.on('pts')) throw new Error(`Titik tidak cocok dengan ${geo.crsName(b.crs)}: ${bad}`); return x.on('pts');
    }, null);
    if (r !== 'ok') return;
    const want = d.points.length && $('dlg').querySelector('[name=pts]')?.checked;
    for (const s of d.setups) b.setups.push({ ...s, id: store.uid(), obs: s.obs.map((o) => ({ ...o, id: store.uid() })) });
    await save(tsView); if (want) { keepCrs(b.crs); await ctx.savePoints(toJob(d.points, b.crs), 'ts'); tsView(); }
  }
  function tsView() {
    if (ctx.current() !== 'ts') return; // pemakai sudah pindah layar
    const b = current('ts', ctx.job.stations);
    if (!b) { list('ts', ctx.job.stations, 'Catat bidikan sudut dan jarak, atau impor berkas GSI dan SDR33 dari alat.', 'Buku ukur baru', (x) => `${x.setups.length} tempat alat · ${x.setups.reduce((a, s) => a + s.obs.length, 0)} bidikan · ${geo.crsName(x.crs)}`, tsView); $('fl-new').onclick = () => tsBook(null); return; }
    const all = sv.station(b, known(b.crs)), n = new Set();
    $('u-body').innerHTML = `<h2 class="tight">${esc(b.name)}</h2><p>${geo.crsName(b.crs)}</p><button id="ts-add" class="primary wide">Alat berdiri baru</button><div class="row gap"><button id="ts-imp">Impor berkas</button><button id="ts-set">Atur</button><button id="ts-csv">CSV</button></div>
      ${b.setups.map((s, i) => {
        const c = all[i], ck = c.check;
        return `<section class="setup"><h2>${esc(s.stn || 'Tanpa nama')}</h2>${c.err ? `<p class="err">${esc(c.err)}</p>` : `<p>Azimut ke ${esc(s.bs || 'belakang')} ${sv.dms(c.az0)}${b.grid ? ` · skala ${nf(c.k, 6)}` : ''}</p>${ck ? `<p class="${Math.hypot(ck.de, ck.dn) > 0.03 || Math.abs(ck.dz ?? 0) > 0.03 ? 'err' : ''}">Cek ${esc(s.bs)}: ΔE ${mm(ck.de)}, ΔN ${mm(ck.dn)}${ck.dz === null ? '' : `, ΔZ ${mm(ck.dz)}`}</p>` : ''}`}
          <div class="row"><button data-o="${i}">Tambah bidikan</button><button data-s="${i}">Ubah alat</button></div>${s.obs.map((o, j) => { const p = c.pts.find((x) => sv.same(x.name, o.pt)); if (p && !p.isBs) n.add(`${i}|${p.name}`); return item(`data-j="${i},${j}"`, o.pt, `Hz ${sv.dms(o.hr)} · V ${sv.dms(o.vz)} · ${m3(o.sd)} m${p ? `<br>E ${m3(p.e)} N ${m3(p.n)}${p.count > 1 ? ` · ${p.count} bacaan, sebaran ${mm(p.spread)}` : ''}` : ''}`, p?.z === null || !p ? '' : m3(p.z)); }).join('')}</section>`;
      }).join('') || '<p class="blank">Tentukan dulu tempat alat dan titik belakangnya.</p>'}${n.size ? `<button id="ts-save" class="primary wide">Simpan ${n.size} titik ke Job</button>` : ''}`;
    back(() => { open.ts = null; tsView(); }, 'Semua buku');
    $('ts-add').onclick = () => tsSetup(b, null); $('ts-set').onclick = () => tsBook(b); $('ts-imp').onclick = () => tsImport(b);
    $('u-body').querySelectorAll('[data-s]').forEach((x) => { x.onclick = () => tsSetup(b, b.setups[x.dataset.s]); });
    $('u-body').querySelectorAll('[data-o]').forEach((x) => { x.onclick = () => tsObs(b, b.setups[x.dataset.o], null); });
    $('u-body').querySelectorAll('[data-j]').forEach((x) => { x.onclick = () => { const [i, j] = x.dataset.j.split(',').map(Number); tsObs(b, b.setups[i], b.setups[i].obs[j]); }; });
    // Tempat alat dan titik belakang adalah titik kontrol: tidak pernah ditimpa hasil bidikan
    const ctrl = new Set(b.setups.flatMap((s) => (s.e !== null || known(b.crs).has(s.stn.trim().toLowerCase()) ? [s.stn, s.bs] : [s.bs])).map((s) => s.trim().toLowerCase()).filter((k) => known(b.crs).has(k)));
    const pts = [...new Map(all.flatMap((c) => c.pts).filter((p) => !p.isBs && !ctrl.has(p.name.trim().toLowerCase())).map((p) => [p.name.trim().toLowerCase(), p])).values()];
    if ($('ts-save')) { $('ts-save').textContent = `Simpan ${pts.length} titik ke Job`; $('ts-save').disabled = !pts.length; $('ts-save').onclick = () => { keepCrs(b.crs); ctx.savePoints(toJob(pts, b.crs), 'ts'); }; }
    $('ts-csv').onclick = () => download(csv([['Alat', 'Titik', 'Kode', 'E', 'N', 'Z', 'Azimut', 'Jarak_datar', 'Bacaan'], ...all.flatMap((c, i) => c.pts.map((p) => [b.setups[i].stn, p.name, p.code, +p.e.toFixed(4), +p.n.toFixed(4), p.z === null ? '' : +p.z.toFixed(4), sv.dms(p.az, 1), +p.hd.toFixed(4), p.count]))]), `${b.name}.csv`, 'text/csv');
  }

  // ---------- Poligon ----------
  async function polyBook(b) {
    const { r, v } = await form(b ? 'Atur poligon' : 'Poligon baru', `${inp('name', 'Nama', b?.name ?? `Poligon ${today()}`)}${crsPick()}<label class="field">Jenis<select name="kind"><option value="loop">Tertutup, kembali ke titik awal</option><option value="link">Terikat, berakhir di titik lain yang diketahui</option></select></label>
      ${two(num('e', 'E titik awal', b?.e), num('n', 'N titik awal', b?.n))}<label class="field"><span id="pb-az"></span><input name="az" autocomplete="off" value="${b ? sv.dms(b.az, 1).replace(/"/g, '&quot;') : ''}" placeholder="45 30 10"></label>
      <div id="pb-end">${two(num('ee', 'E titik akhir', b?.end?.e), num('en', 'N titik akhir', b?.end?.n))}${inp('ae', 'Azimut akhir ke titik muka (boleh kosong)', b?.azEnd === null || b?.azEnd === undefined ? '' : sv.dms(b.azEnd, 1))}</div>
      ${two(num('ta', 'Toleransi sudut (detik × √n)', b?.tolA ?? 10), num('tl', 'Ketelitian jarak 1 :', b?.tolL ?? 5000))}<label class="tick"><input type="checkbox" name="grid" ${b?.grid === false ? '' : 'checked'}><span>Ubah jarak lapangan ke jarak grid</span></label>`,
    b ? [['del', 'Hapus', 'danger'], ...OK] : OK, (f) => {
      const o = { name: f.text('name', 'Nama'), crs: f.at('crs'), kind: f.at('kind'), e: f.num('e', 'E titik awal'), n: f.num('n', 'N titik awal'), az: f.via('az', 'Azimut awal', sv.angle), end: null, azEnd: null, tolA: f.num('ta', 'Toleransi sudut'), tolL: f.num('tl', 'Ketelitian'), grid: f.on('grid') };
      if (o.kind === 'link') { o.end = { e: f.num('ee', 'E titik akhir'), n: f.num('en', 'N titik akhir') }; o.azEnd = f.via('ae', 'Azimut akhir', sv.angle, true); }
      for (const q of [o, o.end]) if (q) { const why = io.checkEN(q.e, q.n, o.crs); if (why) throw new Error(why); }
      return o;
    }, (d) => {
      const k = d.querySelector('[name=kind]'), up = () => { $('pb-end').hidden = k.value === 'loop'; $('pb-az').textContent = k.value === 'loop' ? 'Azimut sisi pertama (titik 1 ke titik 2)' : 'Azimut titik awal ke titik belakang'; };
      k.value = b?.kind ?? 'loop'; k.onchange = up; up(); setCrs(d, b?.crs);
    });
    if (r === 'del') return dropBook('poly', 'traverses', b, polyView);
    if (r !== 'ok') return;
    if (b) Object.assign(b, v); else { b = { id: store.uid(), t: Date.now(), rows: [], ...v }; ctx.job.traverses.push(b); open.poly = b.id; }
    await save(polyView);
  }
  async function polyRow(b, i = null) {
    const o = i === null ? null : b.rows[i];
    const { r, v } = await form(o ? 'Ubah titik' : `Titik ke-${b.rows.length + 1}`, `<p>Sudut diukur dari titik belakang ke titik muka, searah jarum jam.</p>${inp('pt', 'Titik alat', o?.pt ?? '')}${two(inp('ang', 'Sudut', o && o.ang !== null ? sv.dms(o.ang, 1) : '', 'placeholder="92 15 30"'), num('d', 'Jarak datar ke titik muka (m)', o?.d))}${b.kind === 'link' ? '<p>Di titik terakhir, kosongkan jarak. Sudutnya diisi hanya bila ada azimut akhir.</p>' : ''}`,
      o ? [['del', 'Hapus', 'danger'], ...OK] : [['', 'Selesai'], ['next', 'Simpan, lanjut', 'primary']], (f) => ({ pt: f.text('pt', 'Titik alat'), ang: f.via('ang', 'Sudut', sv.angle, b.kind === 'link'), d: f.num('d', 'Jarak', b.kind === 'link') }));
    if (r === 'del') { b.rows.splice(i, 1); await save(polyView); return; }
    if (!v || (r !== 'ok' && r !== 'next')) return;
    if (o) Object.assign(o, v); else b.rows.push(v);
    await save(polyView); if (r === 'next') await polyRow(b);
  }
  function polyView() {
    if (ctx.current() !== 'poly') return; // pemakai sudah pindah layar
    const b = current('poly', ctx.job.traverses);
    if (!b) { list('poly', ctx.job.traverses, 'Hitung koordinat titik kontrol dari sudut dan jarak, dengan koreksi Bowditch.', 'Poligon baru', (x) => `${x.rows.length} titik · ${x.kind === 'loop' ? 'tertutup' : 'terikat'}`, polyView); $('fl-new').onclick = () => polyBook(null); return; }
    let c = null, err = ''; const k = b.grid ? sv.gridScale(b.e, b.n, b.crs) : 1; try { c = sv.traverse({ ...b, k }); } catch (e) { err = e.message; }
    $('u-body').innerHTML = `<h2 class="tight">${esc(b.name)}</h2>${c ? res([...(c.fa === null ? [] : [['Salah penutup sudut', `${sv.dms(c.fa, 1)} · batas ${sv.dms(c.angTol, 1)}`, !c.angOk]]), ['Salah penutup jarak', `${mm(c.fl)} (E ${mm(c.fe)}, N ${mm(c.fn)})`], ['Ketelitian', Number.isFinite(c.ratio) ? `1 : ${nf(c.ratio, 0)} · ${c.ratio >= b.tolL ? 'memenuhi' : `batas 1 : ${nf(b.tolL, 0)}`}` : 'sempurna', c.ratio < b.tolL], ['Panjang', `${m3(c.len)} m`], ...(c.area ? [['Luas', `${nf(c.area, 2)} m²`]] : [])]) : `<p>${esc(err)}.</p>`}
      <button id="po-add" class="primary wide">Tambah titik</button><div class="row gap"><button id="po-set">Atur</button><button id="po-csv" ${c ? '' : 'disabled'}>CSV</button></div>
      ${b.rows.map((r, i) => { const p = c?.pts[i]; return item(`data-i="${i}"`, r.pt, `${r.ang === null ? 'tanpa sudut' : `Sudut ${sv.dms(r.ang)}`}${r.d === null ? '' : ` · ${m3(r.d)} m`}${p ? `<br>E ${m3(p.e)} N ${m3(p.n)}` : ''}`); }).join('')}${c ? `<button id="po-save" class="primary wide" ${c.ok ? '' : 'disabled'}>${c.ok ? 'Simpan titik ke Job' : 'Belum memenuhi toleransi'}</button>` : ''}`;
    back(() => { open.poly = null; polyView(); }, 'Semua poligon');
    $('po-add').onclick = () => polyRow(b); $('po-set').onclick = () => polyBook(b);
    $('u-body').querySelectorAll('[data-i]').forEach((x) => { x.onclick = () => polyRow(b, Number(x.dataset.i)); });
    if (!c) return;
    const uniq = c.pts.slice(0, b.rows.length);
    // Titik awal dan akhir adalah titik ikat, jadi hanya titik baru yang disimpan
    $('po-save').onclick = () => { const zs = known(b.crs); keepCrs(b.crs); ctx.savePoints(toJob(uniq.slice(1, b.kind === 'link' ? -1 : undefined).map((p) => ({ ...p, code: 'POLIGON', z: zs.get(p.name.trim().toLowerCase())?.z ?? null })), b.crs), 'ts'); };
    $('po-csv').onclick = () => download(csv([['Titik', 'Sudut', 'Jarak', 'Azimut_koreksi', 'E', 'N'], ...uniq.map((p, i) => [p.name, b.rows[i].ang === null ? '' : sv.dms(b.rows[i].ang, 1), b.rows[i].d ?? '', c.az[i] === undefined ? '' : sv.dms(c.az[i], 1), +p.e.toFixed(4), +p.n.toFixed(4)])]), `${b.name}.csv`, 'text/csv');
  }

  // ---------- RTK ----------
  function rtkStatus() {
    const el = $('rk-now'), r = ctx.rtk; if (!el) return;
    if (!r) { el.innerHTML = '<p>Belum tersambung.</p>'; return; }
    const g = r.last; if (!g) { el.innerHTML = `<p>Tersambung ke ${esc(r.name)}. Menunggu data NMEA…</p>`; return; }
    const crs = io.jobCrs(ctx.job) || geo.utmCodeFor(g.lat, g.lon), q = geo.project(g.lat, g.lon, crs);
    el.innerHTML = `<p class="big ${g.q === 4 ? 'ok' : ''}">${QNAME[g.q] ?? `Status ${g.q}`}</p>${res([['Akurasi horizontal', `± ${nf(g.acc, 3)} m${g.nominal ? ' (perkiraan, alat tidak mengirim GST)' : ''}`], ...(g.vacc === null ? [] : [['Akurasi vertikal', `± ${nf(g.vacc, 3)} m`]]), ['Satelit / HDOP', `${g.sats ?? '–'} / ${g.hdop === null ? '–' : nf(g.hdop, 1)}`], ['E', m3(q.e)], ['N', m3(q.n)], ['Z ujung tiang', m3(g.h)]])}`;
  }
  async function rtkImport() {
    const f = await pickFile('.csv,.txt,text/csv,text/plain'); if (!f) return;
    const rows = io.parseCsv(await f.text()); if (!rows.length) { toast('Berkas kosong'); return; }
    const g = guessColumns(rows), wide = Math.max(...rows.slice(0, 20).map((r) => r.length)), S = ctx.job.rtk;
    const cols = (sel) => `<option value="-1">Tidak ada</option>${Array.from({ length: wide }, (_, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(g.header ? rows[0][i] || `Kolom ${i + 1}` : `Kolom ${i + 1}: ${rows[0][i] ?? ''}`)}</option>`).join('')}`;
    const opts = (fr) => ({ header: g.header, crs: fr.at('crs'), fixOnly: fr.on('fix'), und: fr.at('hz') === 'ell' ? fr.num('und', 'Undulasi geoid') : 0, dz: S.dz });
    const mapOf = (fr) => Object.fromEntries(Object.keys(RTK_FIELDS).map((k) => [k, Number(fr.at(`c-${k}`))]));
    const { r, v } = await form('Impor RTK', `<p>${esc(f.name)}. Cocokkan kolomnya.</p>${two(...Object.entries(RTK_FIELDS).map(([k, l]) => `<label class="field">${l}<select name="c-${k}">${cols(g.map[k])}</select></label>`))}${crsPick()}
      <label class="field">Nilai Z di berkas<select name="hz"><option value="ort">Elevasi, sudah memakai geoid</option><option value="ell">Tinggi elipsoid</option></select></label><div id="ri-u">${num('und', 'Undulasi geoid (m)', S.geoid)}</div>
      <label class="tick"><input type="checkbox" name="fix" ${S.fixOnly ? 'checked' : ''}>Hanya titik berstatus Fix</label>${S.dz ? `<p>Koreksi BM ${m3(S.dz)} m ikut ditambahkan ke Z.</p>` : ''}<p id="ri-prev"></p>`,
    [['', 'Batal'], ['ok', 'Impor', 'primary']], (fr) => { const x = rtkPoints(rows, mapOf(fr), opts(fr)); if (!x.points.length) throw new Error(x.skipped ? `Tidak ada titik Fix. ${x.skipped} titik dilewati.` : x.errors[0] || 'Tidak ada titik terbaca'); return { ...x, crs: mapOf(fr).e >= 0 ? fr.at('crs') : null }; }, (d) => {
      setCrs(d); const at = (n) => d.querySelector(`[name="${n}"]`), fr = { at: (n) => at(n).value.trim(), on: (n) => at(n).checked, num: (n) => geo.parseNum(at(n).value) };
      const up = () => { $('ri-u').hidden = at('hz').value !== 'ell'; const x = rtkPoints(rows, mapOf(fr), { ...opts(fr), und: at('hz').value === 'ell' ? geo.parseNum(at('und').value) || 0 : 0 }), p = x.points[0]; $('ri-prev').textContent = `${x.points.length} titik siap${x.skipped ? `, ${x.skipped} bukan Fix` : ''}${x.errors.length ? `, ${x.errors.length} baris bermasalah` : ''}.${p ? ` Contoh: ${p.name}, Z ${m3(p.h)}, ${p.q === null ? 'tanpa status' : QNAME[p.q] ?? p.q}` : ''}`; };
      d.onchange = up; d.oninput = up; up();
    });
    $('dlg').onchange = $('dlg').oninput = null;
    if (r !== 'ok') return;
    if (v.crs) keepCrs(v.crs);
    await ctx.savePoints(v.points, 'rtk'); if (v.errors.length) toast(`${v.errors.length} baris dilewati. ${v.errors[0]}`); rtkView();
  }
  async function rtkSettings() {
    const S = ctx.job.rtk;
    const { r, v } = await form('Atur RTK', `${num('pole', 'Tinggi tiang antena (m)', S.pole)}<p>Isi 0 bila controller atau receiver sudah menguranginya.</p>${num('geoid', 'Undulasi geoid setempat (m, boleh kosong)', S.geoid)}<p>Kosong berarti memakai geoid bawaan receiver.</p><label class="tick"><input type="checkbox" name="fix" ${S.fixOnly ? 'checked' : ''}>Hanya rekam saat Fix</label>`, OK, (f) => {
      const pole = f.num('pole', 'Tinggi tiang'), geoid = f.num('geoid', 'Undulasi', true); if (pole < 0 || pole > 10) throw new Error('Tinggi tiang di luar 0–10 m'); if (geoid !== null && Math.abs(geoid) > 110) throw new Error('Undulasi di luar rentang'); return { pole, geoid, fixOnly: f.on('fix') };
    });
    if (r === 'ok') { Object.assign(S, v); await save(rtkView); }
  }
  // Semua titik RTK di Job selalu memakai koreksi BM yang sama
  async function rtkBm() {
    const S = ctx.job.rtk, pts = ctx.job.points.filter((p) => p.hs === 'rtk' && p.h !== null);
    if (!pts.length) { toast('Ukur BM dengan RTK dulu, lalu simpan sebagai titik.'); return; }
    const { r, v } = await form('Ikat tinggi ke BM', `<p>Selisih elevasi BM dengan hasil RTK ditambahkan ke semua titik RTK, yang sudah ada maupun yang baru.</p><label class="field">BM yang diukur RTK<select name="p">${pts.map((p, i) => `<option value="${i}">${esc(p.name)} · Z ${m3(p.h)}</option>`).join('')}</select></label>${num('z', 'Elevasi BM sebenarnya (m)', null)}<p>Koreksi saat ini: ${m3(S.dz)} m.</p>`, [['', 'Batal'], ...(S.dz ? [['zero', 'Hapus koreksi', 'plain']] : []), ['ok', 'Terapkan', 'primary']], (f) => { const d = f.num('z', 'Elevasi BM') - pts[f.at('p')].h; return d; });
    const d = r === 'zero' ? -S.dz : r === 'ok' ? v : null; if (d === null) return;
    if (Math.abs(d) > 1 && r === 'ok' && !await ask(`Geser ${nf(d, 3)} m?`, 'Selisihnya lebih dari 1 m. Ini wajar bila Z masih tinggi elipsoid; bila tidak, cek nama BM dan elevasinya.', 'Terapkan')) return;
    S.dz += d; for (const p of pts) p.h += d; await persist(); ctx.redraw(); toast(`${pts.length} titik RTK digeser ${nf(d, 3)} m`); rtkView();
  }
  function rtkView() {
    if (ctx.current() !== 'rtk') return; // pemakai sudah pindah layar
    const S = ctx.job.rtk, on = ctx.rtk;
    $('u-body').innerHTML = `<div id="rk-now"></div><div class="row">${on ? '<button id="rk-off">Putuskan</button>' : `${canBle() ? '<button id="rk-ble">Bluetooth LE</button>' : ''}${canSerial() ? '<button id="rk-ser">Serial / USB</button>' : ''}`}</div>${on || canBle() || canSerial() ? '' : '<p>Browser ini tidak bisa tersambung langsung ke receiver. Pakai lokasi tiruan atau impor CSV.</p>'}
      ${canSerial() && !on ? '<label class="field">Kecepatan serial<select id="rk-baud"><option>115200</option><option>9600</option><option>19200</option><option>38400</option><option>57600</option><option>230400</option></select></label>' : ''}
      <button id="rk-imp" class="primary wide">Impor CSV dari controller</button><h2>Pengaturan di Job ini</h2>${res([['Tinggi tiang', `${m3(S.pole)} m`], ['Undulasi geoid', S.geoid === null ? 'geoid receiver' : `${m3(S.geoid)} m`], ['Koreksi ke BM', `${m3(S.dz)} m`], ['Perekaman', S.fixOnly ? 'hanya saat Fix' : 'semua status']])}<div class="row"><button id="rk-set">Atur</button><button id="rk-bm">Ikat ke BM</button></div>
      <p class="fine">Setelah tersambung, tombol Rekam titik dan Stakeout di Peta otomatis memakai RTK. Di Android ada jalan lain: aplikasi bawaan receiver mengirim posisi sebagai lokasi tiruan (mock location). Patok membacanya seperti GPS biasa, tanpa status Fix, jadi pantau statusnya di aplikasi itu.</p>`;
    rtkStatus(); if (on) on.watch = rtkStatus;
    const go = (kind) => async () => { try { await ctx.connectRtk(kind, Number($('rk-baud')?.value || 115200)); } catch (e) { if (e.name !== 'NotFoundError') { console.error(e); toast(`Gagal tersambung: ${e.message}`); } } rtkView(); };
    if ($('rk-ble')) $('rk-ble').onclick = go('ble'); if ($('rk-ser')) $('rk-ser').onclick = go('serial');
    if ($('rk-off')) $('rk-off').onclick = () => { on.close(); setTimeout(() => { if ($('rk-now')) rtkView(); }, 300); };
    $('rk-imp').onclick = rtkImport; $('rk-set').onclick = rtkSettings; $('rk-bm').onclick = rtkBm;
  }
  return { levelView, tsView, polyView, rtkView, leave: () => { if (ctx.rtk) ctx.rtk.watch = null; }, reset: () => { open.wp = open.ts = open.poly = null; } };
}
