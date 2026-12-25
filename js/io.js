// Impor dan ekspor: teks masuk, teks keluar. Tanpa DOM kecuali DOMParser untuk GPX.
import { project, unproject, parseAngle, parseNum, utmCodeFor, crsName, crsEpsg, crsParams, toMgrs } from './geo.js';
import { uid } from './store.js';
import { TEMPLATES } from './checklists.js';

const xml = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const cell = (s) => { s = String(s ?? ''); return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const fix = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : '');
const iso = (t) => new Date(t).toISOString();

// Sistem koordinat Job; "auto" diambil dari data pertama.
export function jobCrs(job) {
  if (job.crs !== 'auto') return job.crs;
  const p = job.points[0] || job.shapes.find((s) => s.pts.length)?.pts[0];
  return p ? utmCodeFor(p.lat, p.lon) : null;
}

// ---------- Ekspor ----------
export function toCsv(job) {
  const crs = jobCrs(job);
  const rows = [['Nama', 'E', 'N', 'Z', 'Kode', 'Lintang', 'Bujur', 'Akurasi_m', 'Catatan', 'Waktu', 'Sistem', 'Status_RTK', 'Sumber_Z']];
  for (const p of job.points) {
    const q = project(p.lat, p.lon, crs);
    rows.push([p.name, fix(q.e, 3), fix(q.n, 3), fix(p.h, 3), p.code, p.lat.toFixed(8), p.lon.toFixed(8),
      fix(p.acc, p.acc < 1 ? 3 : 1), p.note, p.t ? iso(p.t) : '', crsName(crs), { 1: 'Tunggal', 2: 'DGPS', 4: 'Fix', 5: 'Float' }[p.q] ?? '', { rtk: 'RTK', wp: 'Waterpass', ts: 'Total station' }[p.hs] ?? '']);
  }
  return '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

// PNEZD (koma) untuk Import Points di Civil 3D: tanpa judul kolom.
export function toPnezd(job) {
  const crs = jobCrs(job);
  const clean = (s) => String(s ?? '').replace(/[,\r\n]+/g, ' ').trim();
  return job.points.map((p) => {
    const q = project(p.lat, p.lon, crs);
    return [clean(p.name), fix(q.n, 3), fix(q.e, 3), fix(p.h ?? 0, 3), clean(p.code)].join(',');
  }).join('\r\n') + '\r\n';
}

export function toGpx(job) {
  const pt = (tag, p, extra = '') => `<${tag} lat="${p.lat.toFixed(8)}" lon="${p.lon.toFixed(8)}">` +
    (Number.isFinite(p.h) ? `<ele>${p.h.toFixed(2)}</ele>` : '') + (p.t ? `<time>${iso(p.t)}</time>` : '') + extra + `</${tag}>`;
  const w = job.points.map((p) => pt('wpt', p, `<name>${xml(p.name)}</name>` +
    (p.note ? `<desc>${xml(p.note)}</desc>` : '') + (p.code ? `<type>${xml(p.code)}</type>` : '')));
  const trk = job.shapes.filter((s) => s.pts.length).map((s) => {
    const pts = s.type === 'polygon' ? [...s.pts, s.pts[0]] : s.pts;
    return `<trk><name>${xml(s.name)}</name><trkseg>${pts.map((p) => pt('trkpt', p)).join('')}</trkseg></trk>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Patok" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `<metadata><name>${xml(job.name)}</name></metadata>\n${[...w, ...trk].join('\n')}\n</gpx>\n`;
}

export function toKml(job) {
  const c = (p) => `${p.lon.toFixed(8)},${p.lat.toFixed(8)},${fix(p.h ?? 0, 2)}`;
  const items = job.points.map((p) => `<Placemark><name>${xml(p.name)}</name><description>${xml([p.code, p.note].filter(Boolean).join(' – '))}</description><Point><coordinates>${c(p)}</coordinates></Point></Placemark>`);
  for (const s of job.shapes) {
    if (s.pts.length < 2) continue;
    const g = s.type === 'polygon'
      ? `<Polygon><outerBoundaryIs><LinearRing><coordinates>${[...s.pts, s.pts[0]].map(c).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon>`
      : `<LineString><tessellate>1</tessellate><coordinates>${s.pts.map(c).join(' ')}</coordinates></LineString>`;
    items.push(`<Placemark><name>${xml(s.name)}</name>${g}</Placemark>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(job.name)}</name>\n${items.join('\n')}\n</Document></kml>\n`;
}

export function toGeoJson(job) {
  const c = (p) => (Number.isFinite(p.h) ? [p.lon, p.lat, p.h] : [p.lon, p.lat]);
  const f = (geometry, properties) => ({ type: 'Feature', geometry, properties });
  return JSON.stringify({
    type: 'FeatureCollection',
    features: [
      ...job.points.map((p) => f({ type: 'Point', coordinates: c(p) }, { name: p.name, code: p.code, note: p.note, accuracy: p.acc ?? null })),
      ...job.shapes.filter((s) => s.pts.length > 1).map((s) => f(s.type === 'polygon'
        ? { type: 'Polygon', coordinates: [[...s.pts, s.pts[0]].map(c)] }
        : { type: 'LineString', coordinates: s.pts.map(c) }, { name: s.name, kind: s.type })),
    ],
  });
}

// DXF R12 dalam meter. Titik per layer kode; label di layer sendiri.
export function toDxf(job) {
  const crs = jobCrs(job);
  const out = [];
  const g = (...a) => { for (let i = 0; i < a.length; i += 2) out.push(String(a[i]), String(a[i + 1])); };
  const txt = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ')
    .replace(/[^\x20-\x7e]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
  const layer = (s) => (String(s || '').toUpperCase().replace(/[^A-Z0-9_$-]+/g, '_').slice(0, 31) || 'TITIK');
  const xyz = (p) => { const q = project(p.lat, p.lon, crs); return [10, q.e.toFixed(4), 20, q.n.toFixed(4), 30, fix(p.h ?? 0, 3)]; };
  const names = { track: 'JALUR', line: 'GARIS', polygon: 'BATAS' };
  const layers = new Set(['0', 'LABEL', ...job.points.map((p) => layer(p.code)), ...job.shapes.map((s) => names[s.type])]);
  g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 0, 'ENDSEC');
  g(0, 'SECTION', 2, 'TABLES');
  g(0, 'TABLE', 2, 'LTYPE', 70, 1, 0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, '0.0', 0, 'ENDTAB');
  g(0, 'TABLE', 2, 'LAYER', 70, layers.size);
  [...layers].forEach((l, i) => g(0, 'LAYER', 2, l, 70, 0, 62, i ? ((i - 1) % 6) + 1 : 7, 6, 'CONTINUOUS'));
  g(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  for (const p of job.points) {
    const c = xyz(p);
    g(0, 'POINT', 8, layer(p.code), ...c);
    g(0, 'TEXT', 8, 'LABEL', ...c, 40, '0.5', 1, txt(p.name));
  }
  for (const s of job.shapes) {
    if (s.pts.length < 2) continue;
    const l = names[s.type];
    // Batas dan garis digambar datar; jalur menyimpan tinggi tiap titik (polyline 3D)
    g(0, 'POLYLINE', 8, l, 66, 1, 10, '0.0', 20, '0.0', 30, '0.0', 70, s.type === 'polygon' ? 1 : s.type === 'track' ? 8 : 0);
    for (const p of s.pts) {
      const c = xyz(p); if (s.type !== 'track') c[5] = '0.0';
      g(0, 'VERTEX', 8, l, ...c, 70, s.type === 'track' ? 32 : 0);
    }
    g(0, 'SEQEND', 8, l);
  }
  g(0, 'ENDSEC', 0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

// ---------- Total station ----------
// Nama titik ASCII tanpa spasi, maksimal 16 huruf, dan tetap unik setelah dipotong
function stationNames(points) {
  const used = new Set();
  return points.map((p) => {
    const base = String(p.name).normalize('NFKD').replace(/[^\x21-\x7e]+/g, (m) => (/\s/.test(m) ? '_' : '')).replace(/[*,]/g, '-') || 'P';
    let n = base.slice(0, 16), k = 2;
    while (used.has(n)) { const t = `~${k++}`; n = base.slice(0, 16 - t.length) + t; }
    used.add(n); return n;
  });
}
const asciiText = (s, n) => String(s ?? '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '').trim().slice(0, n);

// Leica GSI-16: 11 nama, 71 kode, 81 E, 82 N, 83 tinggi; satuan 1 mm
export function toGsi(job) {
  const crs = jobCrs(job), names = stationNames(job.points);
  const mm = (wi, v) => { const r = Math.round(v * 1000); return `${wi}..10${r < 0 ? '-' : '+'}${String(Math.abs(r)).padStart(16, '0')}`; };
  return job.points.map((p, i) => {
    const q = project(p.lat, p.lon, crs), code = asciiText(p.code, 16).replace(/[\s*]+/g, '_');
    return `*11${String((i + 1) % 10000).padStart(4, '0')}+${names[i].padStart(16, '0')} ${code ? `71....+${code.padStart(16, '0')} ` : ''}${mm(81, q.e)} ${mm(82, q.n)} ${mm(83, p.h ?? 0)} \r\n`;
  }).join('');
}

// Sokkia SDR33: rekaman koordinat 08KI, urutan N, E, Z
export function toSdr(job, now = new Date()) {
  const crs = jobCrs(job), names = stationNames(job.points), f = (s, n = 16) => String(s).slice(0, n).padEnd(n), p2 = (n) => String(n).padStart(2, '0');
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][now.getMonth()];
  const rows = [`00NM${f('SDR33 V04-04.02')}    ${p2(now.getDate())}-${mon}-${p2(now.getFullYear() % 100)} ${p2(now.getHours())}:${p2(now.getMinutes())} 113111`, `10NM${f(asciiText(job.name, 16) || 'PATOK')}121111`];
  job.points.forEach((p, i) => { const q = project(p.lat, p.lon, crs); rows.push(`08KI${names[i].padStart(16)}${f(q.n.toFixed(3))}${f(q.e.toFixed(3))}${f((p.h ?? 0).toFixed(3))}${f(asciiText(p.code, 16))}`); });
  return rows.join('\r\n') + '\r\n';
}

// Data alat ukur di cadangan: s teks, n angka/null, b ya/tidak, i id baru, [x] daftar
const FIELD = {
  levels: [{ id: 'i', name: 's', t: 'n', operator: 's', gear: 's', bm: 's', z0: 'n', close: { pt: 's', z: 'n' }, tol: 'n', rows: [{ id: 'i', pt: 's', type: 's', ba: 'n', bt: 'n', bb: 'n', sta: 'n', off: 'n' }] }],
  stations: [{ id: 'i', name: 's', t: 'n', crs: 's', grid: 'b', curve: 'b', setups: [{ id: 'i', stn: 's', e: 'n', n: 'n', z: 'n', hi: 'n', bs: 's', az: 'n', hbs: 'n', obs: [{ id: 'i', pt: 's', code: 's', hr: 'n', vz: 'n', sd: 'n', ht: 'n' }] }] }],
  traverses: [{ id: 'i', name: 's', t: 'n', crs: 's', kind: 's', grid: 'b', e: 'n', n: 'n', az: 'n', end: { e: 'n', n: 'n' }, azEnd: 'n', tolA: 'n', tolL: 'n', rows: [{ pt: 's', ang: 'n', d: 'n' }] }],
  grids: [{ id: 'i', name: 's', t: 'n', code: 's', base: 's', fixed: 'b', pairs: [{ name: 's', lat: 'n', lon: 'n', e: 'n', n: 'n' }] }],
  surfaces: [{ id: 'i', name: 's', t: 'n', skip: 's', breaks: 's', lines: 'b', good: 'b', on: 'b', maxEdge: 'n', interval: 'n', boundary: { name: 's', pts: [{ lat: 'n', lon: 'n' }] } }],
  canals: [{ id: 'i', name: 's', t: 'n', axis: { name: 's', sta0: 'n', pts: [{ lat: 'n', lon: 'n' }] }, design: { b: 'n', m: 'n', h: 'n', w: 'n', wl: 'n', wr: 'n', mo: 'n', k: 'n', bed: [{ sta: 'n', z: 'n' }] }, sections: [{ sta: 'n', src: 's', pts: [{ off: 'n', z: 'n' }] }] }],
};
function cast(v, s) {
  if (s === 's') return typeof v === 'string' ? v : '';
  if (s === 'n') return Number.isFinite(v) ? v : null;
  if (s === 'b') return v === true;
  if (s === 'i') return uid();
  if (Array.isArray(s)) return (Array.isArray(v) ? v : []).map((x) => cast(x, s[0]));
  return Object.fromEntries(Object.entries(s).map(([k, t]) => [k, cast(v?.[k], t)]));
}
function fieldData(j) {
  const d = Object.fromEntries(Object.entries(FIELD).map(([k, s]) => [k, cast(j[k], s)])), all = (o, ks) => ks.every((k) => o[k] !== null);
  const okCrs = (o) => { try { crsParams(o.crs); return true; } catch { return false; } };
  for (const l of d.levels) { l.z0 ??= 0; l.tol ??= 10; if (l.close.z === null) l.close = null; l.rows = l.rows.filter((r) => r.bt !== null && ['b', 't', 'm'].includes(r.type)); }
  d.stations = d.stations.filter(okCrs); for (const s of d.stations) for (const u of s.setups) u.obs = u.obs.filter((o) => all(o, ['hr', 'vz', 'sd']));
  d.traverses = d.traverses.filter((t) => okCrs(t) && all(t, ['e', 'n', 'az'])); for (const t of d.traverses) { t.tolA ??= 10; t.tolL ??= 5000; if (t.kind !== 'link' || !all(t.end, ['e', 'n'])) { t.kind = 'loop'; t.end = null; } }
  d.grids = d.grids.filter((g) => (g.code === '' || okCrs({ crs: g.code })) && okCrs({ crs: g.base })); for (const g of d.grids) g.pairs = g.pairs.filter((p) => all(p, ['lat', 'lon', 'e', 'n']));
  for (const s of d.surfaces) { if (!(s.interval > 0)) s.interval = 0.5; if (!(s.maxEdge > 0)) s.maxEdge = null; s.boundary.pts = s.boundary.pts.filter((p) => all(p, ['lat', 'lon'])); if (s.boundary.pts.length < 3) s.boundary = null; }
  for (const c of d.canals) {
    c.axis.pts = c.axis.pts.filter((p) => all(p, ['lat', 'lon'])); c.axis.sta0 ??= 0; if (c.axis.pts.length < 2) c.axis = null;
    c.design.bed = c.design.bed.filter((b) => all(b, ['sta', 'z'])); if (!all(c.design, ['b', 'm', 'h', 'w', 'wl', 'wr', 'mo', 'k']) || c.design.bed.length < 2) c.design = null;
    c.sections = c.sections.filter((s) => s.sta !== null).map((s) => ({ ...s, pts: s.pts.filter((p) => all(p, ['off', 'z'])) }));
  }
  const r = cast(j.rtk, { pole: 'n', geoid: 'n', dz: 'n' });
  return { ...d, rtk: { pole: r.pole ?? 0, geoid: r.geoid, dz: r.dz ?? 0, fixOnly: j.rtk?.fixOnly !== false } };
}

// ---------- Surpac STR ----------
// Baris: nomor string, Y (utara), X (timur), Z, D1, D2. Baris bernomor 0 menutup segmen; END menutup berkas.
export function strText(title, strings) {
  const d = new Date(), f = (v) => v.toFixed(3), clean = (s) => asciiText(s, 60).replace(/,/g, ' '), mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  const out = [`${clean(title) || 'patok'},${String(d.getDate()).padStart(2, '0')}-${mon}-${String(d.getFullYear() % 100).padStart(2, '0')},,`, '0, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000'];
  for (const s of strings) { for (const p of s.pts) out.push([s.no, f(p.n), f(p.e), f(p.z), ...(p.d || []).map(clean)].join(', ')); out.push('0, 0.000, 0.000, 0.000,'); }
  out.push('0, 0.000, 0.000, 0.000, END'); return `${out.join('\r\n')}\r\n`;
}
export function toStr(job) {
  const crs = jobCrs(job), q = (p, d) => ({ ...project(p.lat, p.lon, crs), z: p.h ?? 0, d });
  return strText(job.name, [...job.points.map((p) => ({ no: 1, pts: [q(p, [p.name, p.code])] })),
    ...job.shapes.filter((s) => s.pts.length > 1).map((s, i) => ({ no: Math.min(32000, i + 2), pts: (s.type === 'polygon' ? [...s.pts, s.pts[0]] : s.pts).map((p) => q(p, [s.name])) }))]);
}
// mode: auto (segmen berisi satu titik atau bernama unik = titik), points, lines
export function fromStr(text, crs, mode = 'auto') {
  const rows = text.replace(/^\ufeff/, '').split(/\r?\n/).map((l) => l.split(',').map((s) => s.trim())), segs = [], errors = []; let cur = null, ended = false;
  if (rows.length < 3 || !/^0$/.test(rows[1]?.[0] ?? '')) throw new Error('Ini bukan berkas Surpac STR');
  rows.slice(2).forEach((r, i) => {
    if (ended || !r.some(Boolean)) return;
    const no = Number(r[0]), v = r.slice(1, 4).map((s) => (s === '' ? NaN : Number(s)));
    if (!Number.isInteger(no) || v.some(Number.isNaN)) { errors.push(`Baris ${i + 3}: angka tidak terbaca`); return; }
    if (no === 0) { cur = null; if (/^END$/i.test(r[4] ?? '')) ended = true; return; }
    if (!cur || cur.no !== no) { cur = { no, pts: [] }; segs.push(cur); }
    cur.pts.push({ n: v[0], e: v[1], z: v[2], d1: r[4] ?? '', d2: r[5] ?? '', line: i + 3 });
  });
  const points = [], shapes = [], bad = (p) => { const w = checkEN(p.e, p.n, crs); if (w) errors.push(`Baris ${p.line}: ${w}`); return w; };
  const pos = (p) => ({ ...unproject(p.e, p.n, crs), h: p.z, t: null }), count = new Map();
  for (const s of segs) {
    const pts = s.pts.filter((p) => !bad(p)), named = pts.every((p) => p.d1) && new Set(pts.map((p) => p.d1)).size === pts.length;
    if (mode === 'points' || (mode === 'auto' && (pts.length === 1 || named))) for (const p of pts) points.push({ id: uid(), name: p.d1 || `S${s.no}-${count.set(s.no, (count.get(s.no) || 0) + 1).get(s.no)}`, code: p.d2, note: '', acc: null, ...pos(p) });
    else if (pts.length > 1) {
      const a = pts[0], b = pts.at(-1), closed = pts.length > 3 && Math.hypot(a.e - b.e, a.n - b.n) < 0.0015, k = count.set(`g${s.no}`, (count.get(`g${s.no}`) || 0) + 1).get(`g${s.no}`);
      shapes.push({ id: uid(), type: closed ? 'polygon' : 'line', name: a.d1 && pts.every((p) => p.d1 === a.d1) ? a.d1 : `String ${s.no}${k > 1 ? `.${k}` : ''}`, pts: (closed ? pts.slice(0, -1) : pts).map(pos) });
    }
  }
  return { points, shapes, errors };
}

export const toBackup = (job, photos = []) => JSON.stringify({ format: 'patok-job', version: 2, job, photos });
export const EXPORTS = {
  csv: { label: 'CSV lengkap', hint: 'Excel, QGIS', ext: 'csv', mime: 'text/csv', fn: toCsv, points: true },
  pnezd: { label: 'Titik PNEZD', hint: 'Civil 3D', ext: 'txt', mime: 'text/plain', fn: toPnezd, points: true },
  gsi: { label: 'Leica GSI-16', hint: 'total station', ext: 'gsi', mime: 'text/plain', fn: toGsi, points: true },
  sdr: { label: 'Sokkia SDR33', hint: 'total station', ext: 'sdr', mime: 'text/plain', fn: toSdr, points: true },
  dxf: { label: 'DXF', hint: 'AutoCAD, Revit', ext: 'dxf', mime: 'application/dxf', fn: toDxf },
  str: { label: 'Surpac STR', hint: 'tambang', ext: 'str', mime: 'text/plain', fn: toStr, suffix: '1' },
  kml: { label: 'KML', hint: 'Google Earth', ext: 'kml', mime: 'application/vnd.google-earth.kml+xml', fn: toKml },
  gpx: { label: 'GPX', hint: 'GPS, peta', ext: 'gpx', mime: 'application/gpx+xml', fn: toGpx },
  geojson: { label: 'GeoJSON', hint: 'GIS, web', ext: 'geojson', mime: 'application/geo+json', fn: toGeoJson },
};
export const crsLabel = (crs) => (crs ? (crsEpsg(crs) ? `${crsName(crs)} · EPSG:${crsEpsg(crs)}` : `${crsName(crs)} · grid lokal`) : 'ditentukan dari titik pertama');

// ---------- Impor ----------
export function parseCsv(text) {
  text = text.replace(/^\ufeff/, '');
  const first = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const count = (d) => first.split(d).length;
  const delim = ['\t', ';', ','].sort((a, b) => count(b) - count(a))[0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"' && !cur) q = true;
    else if (c === delim) { row.push(cur.trim()); cur = ''; }
    else if (c === '\n') { row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  row.push(cur.trim()); rows.push(row);
  return rows.filter((r) => r.some(Boolean));
}

export const ORDERS = {
  pen: 'Nama, E, N, Z, Kode', pne: 'Nama, N, E, Z, Kode (PNEZD)',
  pll: 'Nama, Lintang, Bujur, Z, Kode',
};

// Kembalikan { points, errors }. Baris judul dilewati bila koordinatnya bukan angka.
export function rowsToPoints(rows, order, crs) {
  const points = [], errors = [];
  rows.forEach((r, i) => {
    try {
      let lat, lon;
      if (order === 'pll') { lat = parseAngle(r[1] ?? '', 'lat'); lon = parseAngle(r[2] ?? '', 'lon'); }
      else {
        const a = parseNum(r[1]), b = parseNum(r[2]);
        if (Number.isNaN(a) || Number.isNaN(b)) throw new Error('koordinat bukan angka');
        const [e, n] = order === 'pen' ? [a, b] : [b, a];
        const why = checkEN(e, n, crs);
        if (why) throw new Error(why);
        ({ lat, lon } = unproject(e, n, crs));
      }
      const h = parseNum(r[3]);
      points.push({ id: uid(), name: r[0] || `P${i + 1}`, code: r[4] || '', note: '', lat, lon, h: Number.isNaN(h) ? null : h, acc: null, t: null });
    } catch (e) {
      const header = i === 0 && r.length > 2 && !/\d/.test(r[1] + r[2]);
      if (!header) errors.push(`Baris ${i + 1}: ${e.message}`);
    }
  });
  return { points, errors };
}

// Tangkap E/N yang tertukar atau zona yang salah sebelum jadi titik ngawur.
export function checkEN(e, n, crs) {
  const p = crsParams(crs);
  // Grid lokal: cukup pastikan titiknya masih di sekitar titik kalibrasi
  if (p.local) return Math.hypot(e - p.local.E0, n - p.local.N0) > 1e5 * Math.hypot(p.local.a, p.local.b) ? 'koordinat lebih dari 100 km dari titik kalibrasi grid lokal' : null;
  if (Math.abs(e - p.fe) > 1e6) return 'nilai E di luar rentang; mungkin E dan N tertukar';
  if (n < p.fn - 1e7 || n > p.fn + 1e7) return 'nilai N di luar rentang';
  return null;
}

export function fromGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement.localName.includes('gpx')) throw new Error('Berkas GPX tidak terbaca');
  const kid = (el, tag) => [...el.children].find((c) => c.localName === tag)?.textContent.trim() || '';
  const pos = (el) => {
    const lat = parseFloat(el.getAttribute('lat')), lon = parseFloat(el.getAttribute('lon'));
    const h = parseFloat(kid(el, 'ele')), t = Date.parse(kid(el, 'time'));
    return { lat, lon, h: Number.isNaN(h) ? null : h, t: Number.isNaN(t) ? null : t };
  };
  const good = (p) => Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  const all = (tag) => [...doc.getElementsByTagNameNS('*', tag)];
  const points = all('wpt').map((w, i) => ({ id: uid(), name: kid(w, 'name') || `WPT${i + 1}`, code: kid(w, 'type'), note: kid(w, 'desc'), acc: null, ...pos(w) })).filter(good);
  const shapes = [
    ...all('trkseg').map((s) => ({ name: kid(s.parentElement, 'name') || 'Jalur', type: 'track', els: [...s.children].filter((c) => c.localName === 'trkpt') })),
    ...all('rte').map((r) => ({ name: kid(r, 'name') || 'Rute', type: 'line', els: [...r.children].filter((c) => c.localName === 'rtept') })),
  ].map((s) => ({ id: uid(), name: s.name, type: s.type, pts: s.els.map(pos).filter(good) })).filter((s) => s.pts.length > 1);
  return { points, shapes };
}

// Cadangan bisa datang dari orang lain, jadi setiap nilai diperiksa ulang.
export function fromBackup(text) {
  let d; try { d = JSON.parse(text); } catch { throw new Error('Berkas cadangan rusak'); }
  if (d?.format !== 'patok-job' || !d.job) throw new Error('Ini bukan cadangan Job Patok');
  const num = (v) => (Number.isFinite(v) ? v : null);
  const str = (v) => (typeof v === 'string' ? v : '');
  const pos = (p) => {
    if (!(Math.abs(p?.lat) <= 90 && Math.abs(p?.lon) <= 180)) throw new Error('Cadangan memuat koordinat yang tidak sah');
    return { lat: +p.lat, lon: +p.lon, h: num(p.h), t: num(p.t) };
  };
  const maybe = (p) => (Number.isFinite(p?.lat) && Number.isFinite(p?.lon) ? pos(p) : { lat: null, lon: null });
  const crs = str(d.job.crs) || 'auto';
  if (crs !== 'auto') crsParams(crs);
  return {
    id: uid(), name: str(d.job.name) || 'Job impor', crs, createdAt: num(d.job.createdAt) ?? Date.now(), updatedAt: Date.now(),
    ...fieldData(d.job),
    points: (d.job.points || []).map((p) => ({ id: uid(), name: str(p.name) || 'P', code: str(p.code), note: str(p.note), acc: num(p.acc), ...pos(p), ...(num(p.q) === null ? {} : { q: p.q }), ...(['rtk', 'wp', 'ts'].includes(p.hs) ? { hs: p.hs } : {}) })),
    shapes: (d.job.shapes || []).map((s) => ({ id: uid(), name: str(s.name) || 'Garis', type: ['track', 'line', 'polygon'].includes(s.type) ? s.type : 'line', pts: (s.pts || []).map(pos) })),
    notes: (d.job.notes || []).map((n) => { const { lat, lon } = maybe(n); return { id: uid(), title: str(n.title) || 'Catatan', text: str(n.text), t: num(n.t) ?? Date.now(), lat, lon }; }),
    checklists: (d.job.checklists || []).filter((c) => Object.hasOwn(TEMPLATES, c?.type)).map((c) => ({
      id: uid(), type: c.type, t: num(c.t) ?? Date.now(), operator: str(c.operator), gear: str(c.gear), weather: str(c.weather), note: str(c.note),
      items: (c.items || []).map((i) => ({ id: str(i.id), en: str(i.en) || str(i.id), s: ['ok', 'bad', 'na'].includes(i.s) ? i.s : '', note: str(i.note) })),
    })),
  };
}

// Keterangan foto di cadangan ZIP; fotonya sendiri ada di foto/<id>.jpg
export function photoMeta(text) {
  const n = (v) => (Number.isFinite(v) ? v : null);
  return (JSON.parse(text).photos || []).map((p) => {
    const ok = Math.abs(p.lat ?? NaN) <= 90 && Math.abs(p.lon ?? NaN) <= 180;
    return { id: String(p.id), t: n(p.t) ?? Date.now(), note: typeof p.note === 'string' ? p.note : '', lat: ok ? n(p.lat) : null, lon: ok ? n(p.lon) : null, h: n(p.h), acc: n(p.acc) ?? 0, heading: n(p.heading) };
  });
}

// ---------- Konversi batch ----------
export function batchConvert(rows, order, from, to) {
  const { points, errors } = rowsToPoints(rows, order, from);
  const head = to === 'latlon' ? ['Nama', 'Lintang', 'Bujur', 'Z', 'Kode'] : to === 'mgrs' ? ['Nama', 'MGRS', 'Z', 'Kode'] : ['Nama', 'E', 'N', 'Z', 'Kode'];
  const body = points.map((p) => {
    let c;
    if (to === 'latlon') c = [p.lat.toFixed(8), p.lon.toFixed(8)];
    else if (to === 'mgrs') c = [toMgrs(p.lat, p.lon) ?? ''];
    else { const q = project(p.lat, p.lon, to); c = [q.e.toFixed(3), q.n.toFixed(3)]; }
    return [p.name, ...c, p.h ?? '', p.code];
  });
  return { csv: '\ufeff' + [head, ...body].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n', count: points.length, errors };
}
