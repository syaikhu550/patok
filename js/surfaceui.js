// Layar permukaan (TIN, kontur, 3D, volume), profil elevasi, dan kalibrasi grid lokal.
import * as geo from './geo.js';
import * as io from './io.js';
import * as store from './store.js';
import * as sf from './surface.js';
import { calibrate } from './grid.js';
import { view3d, RAMP } from './view3d.js';
import { staText } from './canal.js';
import { sectionChart, COLOR } from './chart.js';
import { dms } from './survey.js';
import { makeForms } from './forms.js';

const LIMIT = 50000, NICE = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50];
export function initSurface(ctx) {
  const { $, L, map, esc, nf, ask, toast, persist, download } = ctx, { inp, num, two, form, OK, res, item, show } = makeForms(ctx);
  const open = { surf: null, grid: null }, cache = new Map(), onMap = new Map(), P = { src: '', line: '' }; let level = null, V = null, my = 0;
  const m3 = (v) => nf(v, 3), crsNow = () => io.jobCrs(ctx.job), list = (s) => String(s || '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
  const vol = (v) => `${nf(v, v < 100 ? 2 : 1)} m³`, areaT = (a) => (a >= 1e4 ? `${nf(a / 1e4, 3)} ha` : `${nf(a, 1)} m²`);
  const back = (fn, label) => { const b = document.createElement('button'); b.textContent = `‹ ${label}`; b.className = 'subback'; b.onclick = fn; $('u-body').prepend(b); };

  // ---------- Data permukaan ----------
  function dataOf(s) {
    const crs = crsNow(), skip = list(s.skip), xy = (p) => ({ ...geo.project(p.lat, p.lon, crs), z: p.h });
    const use = ctx.job.points.filter((p) => { const c = (p.code || '').toUpperCase(), n = p.name.toUpperCase(); return p.h !== null && (!s.good || p.hs || p.acc === null) && !skip.some((k) => c.startsWith(k) || (k === 'BM' && n.startsWith('BM'))); });
    const breaks = list(s.breaks).map((k) => use.filter((p) => (p.code || '').toUpperCase() === k).sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true })).map(xy)).filter((l) => l.length > 1);
    if (s.lines) for (const g of ctx.job.shapes) if (g.type !== 'track' && g.pts.length > 1 && g.pts.every((p) => Number.isFinite(p.h))) breaks.push([...g.pts, ...(g.type === 'polygon' ? [g.pts[0]] : [])].map(xy));
    return { crs, pts: use.map(xy), breaks, boundary: s.boundary?.pts.map(xy) ?? null };
  }
  const sign = (s) => { let h = 7; const add = (v) => { h = (h * 31 + Math.round(v)) | 0; }; for (const p of ctx.job.points) { add(p.lat * 1e9); add(p.lon * 1e9); add((p.h ?? -9999) * 1e4); for (const c of `${p.code}|${p.name}`) add(c.charCodeAt(0)); } if (s.lines) for (const g of ctx.job.shapes) if (g.type !== 'track') for (const p of g.pts) { add(p.lat * 1e9); add(p.lon * 1e9); add((p.h ?? -9999) * 1e4); } return `${h}|${crsNow()}|${s.skip}|${s.breaks}|${s.lines}|${s.good}|${s.maxEdge}|${JSON.stringify(s.boundary?.pts ?? 0)}`; };
  async function tinOf(s) {
    const k = sign(s), c = cache.get(s.id); if (c?.k === k) return c.p;
    const p = (async () => { const d = dataOf(s); if (!d.crs) throw new Error('Job ini belum punya titik'); if (d.pts.length > LIMIT) throw new Error(`Terlalu banyak titik (${d.pts.length}). Batasnya ${LIMIT}.`); const t = await sf.buildTin(d.pts, { breaks: d.breaks, boundary: d.boundary, maxEdge: s.maxEdge }); t.crs = d.crs; t.used = d.pts.length; return t; })();
    cache.set(s.id, { k, p }); p.catch(() => {}); return p;
  }
  const linesOf = (s, t) => { const l = sf.levels(t, s.interval); if (l.length > 400) throw new Error('Kontur terlalu rapat. Perbesar intervalnya.'); return sf.contours(t, l); };

  // ---------- Kontur di peta ----------
  let busy = false, again = false;
  async function sync() {
    if (busy) { again = true; return; } busy = true; const job = ctx.job;
    try {
      for (const [id, m] of onMap) if (!job.surfaces.some((s) => s.id === id && s.on)) { m.g.remove(); onMap.delete(id); }
      for (const s of job.surfaces.filter((x) => x.on)) {
        const k = `${sign(s)}|${s.interval}`; if (onMap.get(s.id)?.k === k) continue;
        let g = L.layerGroup(); try {
          const t = await tinOf(s); if (ctx.job !== job) break; let lab = 0;
          for (const c of linesOf(s, t)) { const ix = sf.isIndex(c.z, s.interval), ll = c.pts.map(([e, n]) => { const p = geo.unproject(e, n, t.crs); return [p.lat, p.lon]; }), o = { color: '#9a3f0c', weight: ix ? 2.5 : 1.2, interactive: false }; (c.closed ? L.polygon(ll, { ...o, fill: false }) : L.polyline(ll, o)).addTo(g); if (ix && c.pts.length > 3 && lab++ < 80) L.marker(ll[ll.length >> 1], { interactive: false, icon: L.divIcon({ className: 'clab', html: `<span>${nf(c.z, Number.isInteger(+c.z.toFixed(4)) ? 0 : 2)}</span>`, iconSize: [0, 0] }) }).addTo(g); }
        } catch (e) { console.warn(s.name, e.message); }
        onMap.get(s.id)?.g.remove(); g.addTo(map); onMap.set(s.id, { k, g });
      }
    } finally { busy = false; if (again) { again = false; sync(); } }
  }
  async function toggle(s, on) { if (on) linesOf(s, await tinOf(s)); s.on = on; await persist(); await sync(); }

  // ---------- Layar permukaan ----------
  async function edit(s) {
    const polys = ctx.job.shapes.filter((g) => g.type === 'polygon'), d = s || { name: `Permukaan ${ctx.job.surfaces.length + 1}`, skip: 'BM, RENCANA, POLIGON', breaks: '', lines: true, good: true, maxEdge: null, interval: null, boundary: null };
    const { r, v } = await form(s ? 'Atur permukaan' : 'Permukaan baru', `${inp('name', 'Nama', d.name)}${inp('skip', 'Kode yang tidak dipakai', d.skip)}${inp('breaks', 'Kode garis patah (boleh kosong)', d.breaks, 'placeholder="mis. TKI, TKA, AS"')}<p>Titik berkode sama dihubungkan urut nama, misalnya bibir tanggul atau dasar saluran, supaya segitiga tidak memotong lekukannya.</p>
      ${two(num('interval', 'Interval kontur (m)', d.interval, s ? '' : 'placeholder="otomatis"'), num('max', 'Sisi terpanjang (m)', d.maxEdge, 'placeholder="tanpa batas"'))}<label class="field">Batas<select name="b"><option value="">Tanpa batas</option>${s?.boundary ? `<option value="keep" selected>${esc(s.boundary.name)} (tersimpan)</option>` : ''}${polys.map((g, i) => `<option value="${i}">${esc(g.name)}</option>`).join('')}</select></label>
      <label class="tick"><input type="checkbox" name="lines" ${d.lines ? 'checked' : ''}>Pakai garis Job yang punya elevasi</label><label class="tick"><input type="checkbox" name="good" ${d.good ? 'checked' : ''}><span>Hanya titik dari alat ukur atau impor<br><small>Tinggi dari GPS ponsel terlalu kasar</small></span></label>`, s ? [['del', 'Hapus', 'danger'], ...OK] : OK, (f) => {
      const o = { name: f.text('name', 'Nama'), skip: f.at('skip'), breaks: f.at('breaks'), interval: f.num('interval', 'Interval', true), maxEdge: f.num('max', 'Sisi terpanjang', true), lines: f.on('lines'), good: f.on('good') }, b = f.at('b');
      if ((o.interval !== null && o.interval < 0.01) || (o.maxEdge !== null && o.maxEdge <= 0)) throw new Error('Interval paling kecil 0,01 m dan sisi terpanjang harus lebih dari 0'); o.boundary = b === '' ? null : b === 'keep' ? s.boundary : { name: polys[b].name, pts: polys[b].pts.map(({ lat, lon }) => ({ lat, lon })) }; return o;
    });
    if (r === 'del') { if (await ask(`Hapus ${s.name}?`, 'Titik Job tetap ada.', 'Hapus')) { ctx.job.surfaces = ctx.job.surfaces.filter((x) => x !== s); open.surf = null; await persist(); sync(); surfView(); } return; }
    if (r !== 'ok') return;
    const n = s || { id: store.uid(), t: Date.now(), on: false }, was = s && { ...s }; Object.assign(n, v);
    try { const t = await tinOf(n); n.interval ??= NICE.find((k) => (t.z1 - t.z0) / k <= 15) ?? 100; } catch (e) { if (was) Object.assign(s, was); toast(e.message); return; }
    if (!s) { ctx.job.surfaces.push(n); open.surf = n.id; level = null; } await persist(); sync(); surfView();
  }
  async function surfView() {
    if (ctx.current() !== 'surf') return; const s = ctx.job.surfaces.find((x) => x.id === open.surf);
    if (!s) {
      const n = ctx.job.points.filter((p) => p.h !== null).length;
      $('u-body').innerHTML = `<button id="sf-new" class="primary wide">Permukaan baru</button>${ctx.job.surfaces.map((x) => item(`data-s="${x.id}"`, x.name, `kontur ${nf(x.interval, 2)} m`, x.on ? 'Di peta' : '')).join('') || `<p class="blank">Buat model tanah dari titik berelevasi untuk melihat kontur, bentuk 3D, dan volume. Job ini punya ${n} titik berelevasi.</p>`}`;
      $('sf-new').onclick = () => edit(null); $('u-body').querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => { open.surf = b.dataset.s; level = null; surfView(); $('tab-tools').scrollTop = 0; }; }); return;
    }
    const k = ++my; let t, err = ''; $('u-body').innerHTML = '<p class="blank">Menghitung permukaan…</p>'; try { t = await tinOf(s); } catch (e) { err = e.message; }
    if (k !== my || ctx.current() !== 'surf') return;
    if (level === null && t) level = +((t.z0 + t.z1) / 2).toFixed(2);
    $('u-body').innerHTML = `<h2 class="tight">${esc(s.name)}</h2>${err ? `<p class="err">${esc(err)}</p>` : `${t.broken ? `<p class="err">${t.broken} ruas garis patah saling memotong, jadi tidak dipakai.</p>` : ''}${t.clash ? `<p class="err">${t.clash} titik berimpit tetapi elevasinya berbeda lebih dari 5 cm. Rata-ratanya yang dipakai.</p>` : ''}
      <div class="row"><button id="sf-3d" class="primary">Lihat 3D</button><button id="sf-map">${s.on ? 'Sembunyikan kontur' : 'Kontur di peta'}</button></div>${res([['Titik dan segitiga', `${nf(t.n, 0)} / ${nf(t.tri.length / 3, 0)}`], ['Elevasi', `${m3(t.z0)} – ${m3(t.z1)} m`], ['Luas datar', areaT(t.area)], ['Luas permukaan', areaT(t.area3)], ['Interval kontur', `${nf(s.interval, 2)} m`], ...(t.breaks ? [['Ruas garis patah', nf(t.breaks, 0)]] : [])])}
      <h2>Volume terhadap elevasi</h2>${num('lv', 'Elevasi acuan (m)', level)}<div id="sf-vol"></div>
      <h2>Keluaran</h2><div class="row"><button id="sf-xml">LandXML</button><button id="sf-dxf">DXF</button><button id="sf-str">STR kontur</button></div><p class="fine">LandXML membawa permukaan TIN ke Civil 3D. DXF berisi kontur dan segitiganya.</p>`}<div class="row gap"><button id="sf-set">Atur</button></div>`;
    back(() => { open.surf = null; surfView(); }, 'Semua permukaan'); $('sf-set').onclick = () => edit(s); if (err) return;
    const volume = () => {
      const v = geo.parseNum($('u-body').querySelector('[name=lv]').value); if (Number.isNaN(v)) { $('sf-vol').innerHTML = '<p class="err">Isi elevasi berupa angka.</p>'; return; } level = v; const q = sf.volumeAt(t, v);
      const st = NICE.concat(100).find((x) => (t.z1 - t.z0) / x <= 10) ?? 100, rows = sf.levels(t, st).map((z) => [z, sf.volumeAt(t, z)]);
      $('sf-vol').innerHTML = `${res([['Tanah di atas elevasi ini', vol(q.above)], ['Ruang kosong di bawahnya', vol(q.below)], ['Luas tergenang', areaT(q.wet)]])}<div class="scroll"><table><tr><th>Elevasi</th><th>Luas tergenang</th><th>Tampungan</th></tr>${rows.map(([z, x]) => `<tr><td>${nf(z, 2)}</td><td>${areaT(x.wet)}</td><td>${vol(x.below)}</td></tr>`).join('')}</table></div><p>Tampungan dihitung sampai tepi permukaan, seolah ada dinding tegak di sana. Pastikan datanya mencakup seluruh tanggul.</p>`;
    };
    volume(); $('u-body').querySelector('[name=lv]').oninput = volume;
    const safe = (fn) => async () => { try { await fn(); } catch (e) { console.error(e); toast(e.message); } };
    $('sf-3d').onclick = safe(() => viewer(s, t)); $('sf-map').onclick = safe(async () => { const on = !s.on; await toggle(s, on); if (on) { const c = [[0, 0], [1, 1]].map(([i, j]) => { const X = t.tri.map((q) => t.X[q]), Y = t.tri.map((q) => t.Y[q]), f = i ? (a) => a.reduce((x, y) => Math.max(x, y)) : (a) => a.reduce((x, y) => Math.min(x, y)); const p = geo.unproject(t.ox + f(X), t.oy + f(Y), t.crs); return [p.lat, p.lon]; }); ctx.goBounds(L.latLngBounds(c)); } else surfView(); });
    $('sf-xml').onclick = safe(() => download(sf.toLandXml(s.name, t), `${s.name}.xml`, 'application/xml')); $('sf-dxf').onclick = safe(() => download(sf.toSurfaceDxf(t, linesOf(s, t), s.interval), `${s.name}.dxf`, 'application/dxf'));
    $('sf-str').onclick = safe(() => download(io.strText(s.name, linesOf(s, t).map((c) => ({ no: sf.isIndex(c.z, s.interval) ? 2 : 1, pts: [...c.pts, ...(c.closed ? [c.pts[0]] : [])].map(([e, n]) => ({ e, n, z: c.z })) }))), `${s.name.replace(/\s+/g, '_')}1.str`, 'text/plain'));
  }
  function viewer(s, t) {
    let lines = []; try { lines = linesOf(s, t); } catch (e) { toast(e.message); }
    $('u-view').insertAdjacentHTML('beforeend', `<div class="viewer" id="d3"><div class="vtop"><button id="d3-x">‹ Tutup</button><b>${esc(s.name)}</b><button id="d3-top">Dari atas</button></div><div class="vbox"><canvas id="d3-c" tabindex="0" role="img" aria-label="Permukaan 3D ${esc(s.name)}"></canvas><button id="d3-fit" aria-label="Kembali ke tampilan awal"><svg><use href="#i-fit"/></svg></button><div class="ramp"><span>${nf(t.z1, 2)}</span><i style="background:linear-gradient(to top,${RAMP.join()})"></i><span>${nf(t.z0, 2)}</span></div></div>
      <div class="d3bar"><p>Putar dengan satu jari, geser dan perbesar dengan dua jari.</p><div class="seg" id="d3-ex">${[1, 2, 5, 10].map((x) => `<button data-x="${x}" aria-pressed="${x === 1}">Tegak ${x}×</button>`).join('')}</div><label class="tick"><input type="checkbox" id="d3-l" checked>Garis kontur ${nf(s.interval, 2)} m</label></div></div>`);
    let v; try { v = view3d($('d3-c'), t, lines); } catch (e) { $('d3').remove(); throw e; } V = { close() { v.close(); $('d3')?.remove(); V = null; }, v };
    $('d3-x').onclick = () => V.close(); $('d3-fit').onclick = v.reset; $('d3-top').onclick = v.top; $('d3-l').onchange = (e) => { v.S.lines = e.target.checked; v.draw(); };
    const ex = (x) => { v.S.ex = x; for (const b of $('d3-ex').children) b.setAttribute('aria-pressed', String(+b.dataset.x === x)); v.draw(); }; $('d3-ex').onclick = (e) => { if (e.target.dataset.x) ex(+e.target.dataset.x); };
    const wide = Math.sqrt(t.area); if ((t.z1 - t.z0) / wide < 0.03) ex(5); else if ((t.z1 - t.z0) / wide < 0.08) ex(2);
  }

  // ---------- Profil elevasi ----------
  const lineList = () => { const j = ctx.job, codes = [...new Set(j.points.map((p) => p.code).filter(Boolean))].map((k) => [k, j.points.filter((p) => p.code === k)]).filter(([, l]) => l.length > 1 && l.length < 1000); return [...j.shapes.filter((s) => s.pts.length > 1).map((s) => ({ k: `s:${s.id}`, name: `${{ track: 'Jalur', line: 'Garis', polygon: 'Batas' }[s.type]}: ${s.name}`, pts: s.type === 'polygon' ? [...s.pts, s.pts[0]] : s.pts })), ...j.canals.filter((c) => c.axis).map((c) => ({ k: `c:${c.id}`, name: `As saluran: ${c.name}`, pts: c.axis.pts, sta0: c.axis.sta0 })), ...codes.map(([k, l]) => ({ k: `p:${k}`, name: `Titik berkode ${k}, urut nama`, pts: [...l].sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true })) }))]; };
  const dems = () => ctx.plans.files.filter((f) => f.kind === 'geotiff');
  async function profile(src, line) {
    const crs = crsNow(), xy = line.pts.map((p) => { const q = geo.project(p.lat, p.lon, crs); return [q.e, q.n]; });
    if (src === 'own') { let d = 0; const runs = [[]]; line.pts.forEach((p, i) => { if (i) d += Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]); if (Number.isFinite(p.h)) runs.at(-1).push([d, p.h]); else if (runs.at(-1).length) runs.push([]); }); return runs.filter((r) => r.length > 1); }
    if (src.startsWith('s:')) { const s = ctx.job.surfaces.find((x) => `s:${x.id}` === src); return sf.slice(await tinOf(s), xy); }
    const f = dems().find((x) => `f:${x.id}` === src), r = await ctx.plans.rasterOf(f); if (r.needCrs || !r.sample) throw new Error(`${f.name} bukan data elevasi`);
    let tot = 0; for (let i = 1; i < xy.length; i++) tot += Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]); const step = Math.max(r.mpp, tot / 2000), at = []; let base = 0;
    for (let i = 1; i < xy.length; i++) { const [a, b] = [xy[i - 1], xy[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(l / step)); for (let j = i === 1 ? 0 : 1; j <= k; j++) at.push([base + (l * j) / k, a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]); base += l; }
    const z = await r.sample(at.map(([, e, n]) => geo.unproject(e, n, crs))), runs = [[]]; at.forEach(([d], i) => { if (z[i] !== null) runs.at(-1).push([d, z[i]]); else if (runs.at(-1).length) runs.push([]); }); return runs.filter((q) => q.length > 1);
  }
  function profView() {
    if (ctx.current() !== 'prof') return; const lines = lineList(), src = [...ctx.job.surfaces.map((s) => [`s:${s.id}`, `Permukaan: ${s.name}`]), ...dems().map((f) => [`f:${f.id}`, `GeoTIFF: ${f.name}`]), ['own', 'Elevasi garis itu sendiri']];
    if (!lines.length) { $('u-body').innerHTML = '<p class="blank">Belum ada garis. Gambar garis atau rekam jalur di Peta dulu, atau buat as saluran.</p>'; return; }
    if (!src.some(([k]) => k === P.src)) P.src = src[0][0]; if (!lines.some((l) => l.k === P.line)) P.line = lines[0].k; const opts = (l, v) => l.map(([k, n]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(n)}</option>`).join('');
    $('u-body').innerHTML = `<label class="field">Sumber elevasi<select id="pr-s">${opts(src, P.src)}</select></label><label class="field">Sepanjang<select id="pr-l">${opts(lines.map((l) => [l.k, l.name]), P.line)}</select></label><div id="pr-o"></div>`;
    const run = async () => {
      P.src = $('pr-s').value; P.line = $('pr-l').value; const k = ++my, l = lines.find((x) => x.k === P.line), out = $('pr-o'); out.innerHTML = '<p>Menghitung…</p>'; let runs, err = ''; try { runs = await profile(P.src, l); if (!runs.length) err = P.src === 'own' ? 'Garis ini tidak punya elevasi.' : 'Garis ini berada di luar data elevasi.'; } catch (e) { console.warn(e); err = e.message; }
      if (k !== my || !out.isConnected) return; if (err) { out.innerHTML = `<p class="err">${esc(err)}</p>`; return; }
      const st = sf.runStats(runs), sta0 = l.sta0 ?? 0, fall = st.len ? ((st.a - st.b) / (runs.at(-1).at(-1)[0] - runs[0][0][0])) : 0, clean = runs.map((r) => sf.thin(r, 0.002));
      out.innerHTML = `<div class="chart" id="pr-c"></div>${runs.length > 1 ? `<p class="err">Data terputus di ${runs.length - 1} tempat.</p>` : ''}${res([['Panjang', `${nf(st.len, 1)} m`], ['Elevasi awal / akhir', `${m3(st.a)} / ${m3(st.b)} m`], ['Kemiringan rata-rata', `${Math.abs(fall) < 1e-6 ? 'datar' : `${fall > 0 ? 'turun' : 'naik'} ${nf(Math.abs(fall) * 100, 3)}%`}`], ['Terendah / tertinggi', `${m3(st.lo)} / ${m3(st.hi)} m`], ['Total naik / turun', `${nf(st.up, 2)} / ${nf(st.down, 2)} m`]])}<button id="pr-csv">CSV</button>`;
      sectionChart($('pr-c'), { title: `Profil ${l.name}`, series: [{ name: 'Elevasi', color: COLOR.ground, runs: clean.map((r) => r.map(([d, z]) => [d + sta0, z])) }], snaps: clean.flat().map(([d]) => d + sta0), xfmt: (x, full) => (l.sta0 !== undefined ? `${full ? 'STA ' : ''}${staText(+x.toFixed(full ? 2 : 1))}` : `${nf(x, full ? 2 : 0)} m`), zfmt: (z, full) => nf(z, full ? 3 : 2) });
      $('pr-csv').onclick = () => download(`\ufeffJarak;Elevasi\r\n${runs.map((r) => r.map(([d, z]) => `${(d + sta0).toFixed(3)};${z.toFixed(3)}`.replace(/\./g, ',')).join('\r\n')).join('\r\n\r\n')}\r\n`, `profil-${l.name.replace(/^[^:]*: |, urut nama$/g, '')}.csv`, 'text/csv');
    };
    $('pr-s').onchange = $('pr-l').onchange = run; run();
  }

  // ---------- Grid lokal ----------
  const solve = (g) => calibrate(g.pairs.map((p) => { const q = geo.project(p.lat, p.lon, g.base); return { e: q.e, n: q.n, E: p.e, N: p.n }; }), g.fixed);
  const users = (code) => [ctx.job.crs === code && 'Job ini', ...ctx.job.stations.concat(ctx.job.traverses).filter((x) => x.crs === code).map((x) => x.name), ...ctx.plans.files.filter((f) => f.crs === code).map((f) => f.name)].filter(Boolean);
  // Hitung ulang; semua yang memakai kode lama ikut pindah ke hasil kalibrasi baru
  async function recalc(g) {
    const was = g.code; let now = ''; if (g.pairs.length > 1) now = geo.localCode(g.name, g.base, solve(g)); if (!now && was && users(was).length) throw new Error('Grid ini sedang dipakai, jadi harus tetap punya 2 titik kalibrasi');
    g.code = now; if (was && was !== now) { if (ctx.job.crs === was) ctx.job.crs = now; for (const x of ctx.job.stations.concat(ctx.job.traverses)) if (x.crs === was) x.crs = now; await ctx.plans.swapCrs(was, now); }
    await persist(); ctx.crsChanged();
  }
  async function gridEdit(g) {
    const cur = crsNow(), base = g?.base ?? (cur ? geo.localGrid(cur)?.base ?? cur : 'utm:48:S');
    const { r, v } = await form(g ? 'Atur grid lokal' : 'Grid lokal baru', `${inp('name', 'Nama grid', g?.name ?? '', 'placeholder="mis. Grid Bendung" maxlength="40"')}<label class="field">Dihitung dari<select name="base">${ctx.baseCrs}</select></label><label class="tick"><input type="checkbox" name="fixed" ${g?.fixed ? 'checked' : ''}><span>Kunci skala ke 1<br><small>Pakai bila grid lokal memang berjarak grid UTM atau TM-3</small></span></label>`, g ? [['del', 'Hapus', 'danger'], ...OK] : OK, (f) => ({ name: f.text('name', 'Nama grid'), base: f.at('base'), fixed: f.on('fixed') }), (d) => { d.querySelector('[name=base]').value = base; });
    if (r === 'del') { const u = g.code ? users(g.code) : []; if (u.length) { toast(`Masih dipakai oleh ${u.slice(0, 3).join(', ')}. Ganti dulu sistem koordinatnya.`); return; } if (await ask(`Hapus ${g.name}?`, 'Titik Job tetap ada.', 'Hapus')) { ctx.job.grids = ctx.job.grids.filter((x) => x !== g); open.grid = null; await persist(); ctx.crsChanged(); gridView(); } return; }
    if (r !== 'ok') return; if (!g) { g = { id: store.uid(), t: Date.now(), code: '', pairs: [] }; ctx.job.grids.push(g); open.grid = g.id; } Object.assign(g, v); try { await recalc(g); } catch (e) { toast(e.message); } gridView();
  }
  async function pairEdit(g, i = null) {
    const o = i === null ? null : g.pairs[i], free = ctx.job.points.filter((p) => !g.pairs.some((q) => q !== o && q.name === p.name)); if (!o && !free.length) { toast('Rekam atau impor titik kalibrasinya ke Job dulu.'); return; }
    const { r, v } = await form(o ? 'Ubah titik kalibrasi' : 'Titik kalibrasi', `<p>Pilih titik yang sudah diukur RTK atau GPS, lalu isi koordinat lokalnya.</p><label class="field">Titik Job<select name="p">${o ? `<option value="keep">${esc(o.name)} (posisi tersimpan)</option>` : ''}${free.map((p, k) => `<option value="${k}">${esc(p.name)}${p.acc ? ` ± ${nf(p.acc, p.acc < 1 ? 3 : 1)} m` : ''}</option>`).join('')}</select></label>${two(num('e', 'E / X lokal (m)', o?.e), num('n', 'N / Y lokal (m)', o?.n))}`, o ? [['del', 'Hapus', 'danger'], ...OK] : OK, (f) => { const k = f.at('p'), p = k === 'keep' ? o : free[k]; const q = { name: p.name, lat: p.lat, lon: p.lon, e: f.num('e', 'E lokal'), n: f.num('n', 'N lokal') }; const l = [...g.pairs]; if (o) l[i] = q; else l.push(q); if (l.length > 1) solve({ ...g, pairs: l }); return l; });
    const was = g.pairs; if (r === 'del') g.pairs = g.pairs.filter((x) => x !== o); else if (r === 'ok') g.pairs = v; else return; try { await recalc(g); } catch (e) { g.pairs = was; toast(e.message); } gridView();
  }
  function gridView() {
    if (ctx.current() !== 'grid') return; const g = ctx.job.grids.find((x) => x.id === open.grid);
    if (!g) { $('u-body').innerHTML = `<button id="gr-new" class="primary wide">Grid lokal baru</button>${ctx.job.grids.map((x) => item(`data-g="${x.id}"`, x.name, `${x.pairs.length} titik kalibrasi`, x.code && ctx.job.crs === x.code ? 'Dipakai Job' : '')).join('') || '<p class="blank">Untuk proyek dengan koordinat sendiri, misalnya BM bernilai 1000, 1000. Cukup 2 titik yang diketahui di kedua sistem; pakai 3 atau lebih agar bisa diperiksa.</p>'}`; $('gr-new').onclick = () => gridEdit(null); $('u-body').querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => { open.grid = b.dataset.g; gridView(); }; }); return; }
    let c = null, err = ''; if (g.pairs.length > 1) try { c = solve(g); } catch (e) { err = e.message; }
    $('u-body').innerHTML = `<h2 class="tight">${esc(g.name)}</h2><p>Dihitung dari ${geo.crsName(g.base)}</p>${err ? `<p class="err">${esc(err)}</p>` : ''}${c ? `${res([['Selisih terbesar', `${nf(c.max * 1000, 1)} mm`, c.max > 0.05], ['Simpangan baku', c.rms === null ? 'tidak bisa diperiksa dengan 2 titik' : `${nf(c.rms * 1000, 1)} mm`], ['Skala', `${nf(c.scale, 7)}`, !g.fixed && Math.abs(c.scale - 1) > 0.002], ['Putaran', dms(c.rot, 1)]])}${!g.fixed && Math.abs(c.scale - 1) > 0.002 ? '<p class="err">Skalanya jauh dari 1. Periksa apakah ada koordinat yang salah ketik atau E dan N tertukar.</p>' : ''}${g.fixed && Math.abs(c.free - 1) > 5e-5 ? `<p>Skala terbaik sebenarnya ${nf(c.free, 6)}.</p>` : ''}` : err ? '' : '<p>Perlu paling sedikit 2 titik kalibrasi.</p>'}
      <button id="gr-add" class="primary wide">Tambah titik kalibrasi</button>${g.pairs.map((p, i) => item(`data-i="${i}"`, p.name, `E ${m3(p.e)} N ${m3(p.n)}`, c ? `${nf(c.res[i].d * 1000, 1)} mm` : '')).join('')}
      <div class="row gap"><button id="gr-use" ${c && ctx.job.crs !== g.code ? '' : 'disabled'}>${ctx.job.crs === g.code && g.code ? 'Dipakai Job ini' : 'Pakai untuk Job ini'}</button><button id="gr-set">Atur</button></div><p class="fine">Setelah dikalibrasi, grid ini muncul di semua pilihan sistem koordinat: impor, ekspor, konversi, total station, dan DXF. Hanya E dan N yang diubah; elevasi diikat lewat menu RTK. Pakailah di dalam atau dekat area titik kalibrasi.</p>`;
    back(() => { open.grid = null; gridView(); }, 'Semua grid'); $('gr-add').onclick = () => pairEdit(g); $('gr-set').onclick = () => gridEdit(g); $('u-body').querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => pairEdit(g, +b.dataset.i); });
    $('gr-use').onclick = async () => { ctx.job.crs = g.code; await persist(); ctx.redraw(); ctx.crsChanged(); toast(`Job ini memakai ${g.name}`); gridView(); };
  }
  return { surfView, profView, gridView, sync, toggle, tinOf, leave: () => V?.close(), reset: () => { V?.close(); open.surf = open.grid = null; level = null; my++; cache.clear(); for (const m of onMap.values()) m.g.remove(); onMap.clear(); }, get list() { return ctx.job.surfaces; } };
}
