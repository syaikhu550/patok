// Pembaca data alat: Leica GSI, Sokkia SDR33, CSV controller RTK, dan NMEA. Tanpa DOM.
import { parseNum, parseAngle, unproject } from './geo.js';
import { checkEN } from './io.js';

const R = Math.PI / 180;
const newSetup = (o = {}) => ({ stn: '', e: null, n: null, z: null, hi: null, bs: '', az: null, hbs: 0, obs: [], ...o });

export function parseTs(text) {
  if (/(^|\s)\*?11\d{4}[+-]/.test(text)) return parseGsi(text);
  if (/^\s*00[A-Z]{2}SDR/m.test(text)) return parseSdr(text);
  throw new Error('Format tidak dikenal. Pakai GSI-8, GSI-16, atau SDR33.');
}

// Leica GSI: tiap kata = kode 2 angka, info 4 huruf, tanda, lalu 8 atau 16 angka
export function parseGsi(text) {
  const points = [], setups = []; let cur = null, skipped = 0, ht = null;
  const start = (o) => { cur = newSetup(o); setups.push(cur); };
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const w = {};
    for (const m of line.matchAll(/(?:^|\s)\*?(\d{2})([\d.]{4})([+-])([^\s]{16}|[^\s]{8})(?=\s|$)/g)) w[m[1]] = { unit: m[2][3], v: m[4], neg: m[3] === '-' };
    const id = w[11]?.v.replace(/^0+(?=.)/, '') || '';
    if (!w[11]) { skipped++; continue; }
    const len = (x) => {
      if (!x) return null;
      const k = { 0: 1e3, 6: 1e4, 8: 1e5 }[x.unit]; if (!k) throw new Error('Satuan GSI bukan meter. Ubah satuan alat ke meter.');
      return ((x.neg ? -1 : 1) * Number(x.v)) / k;
    };
    const ang = (x) => {
      if (!x) return null; const v = Number(x.v);
      if (x.unit === '2') return (v / 1e5) * 0.9;
      if (x.unit === '3') return v / 1e5;
      if (x.unit === '4') { const s = (v % 1000) / 10, t = Math.floor(v / 1000), mm = t % 100; return Math.floor(t / 100) + mm / 60 + s / 3600; }
      throw new Error('Satuan sudut GSI tidak didukung');
    };
    const code = w[71]?.v.replace(/^0+(?=.)/, '').replace(/^0$/, '') || '';
    if (w[84] && w[85]) { start({ stn: id, e: len(w[84]), n: len(w[85]), z: len(w[86]), hi: len(w[88]) }); if (!w[21]) continue; }
    if (w[88] && cur) cur.hi ??= len(w[88]);
    if (w[87]) ht = len(w[87]);
    if (w[21] && (w[31] || w[32])) {
      if (!cur) start({ hi: len(w[88]) });
      const hd = len(w[32]), dh = len(w[33]);
      let sd = len(w[31]), vz = ang(w[22]);
      if (sd === null || vz === null) { if (hd === null) { skipped++; continue; } sd = Math.hypot(hd, dh ?? 0); vz = Math.atan2(hd, dh ?? 0) / R; }
      cur.obs.push({ pt: id, code, hr: ang(w[21]), vz, sd, ht });
    } else if (w[21]) { if (cur) { cur.bs ||= id; cur.hbs = ang(w[21]); } else skipped++; }
    if (w[81] && w[82]) points.push({ name: id, code, e: len(w[81]), n: len(w[82]), z: len(w[83]) });
    else if (!w[21]) skipped++;
  }
  return { points, setups: setups.filter((s) => s.obs.length), skipped };
}

// Sokkia SDR33: kolom 16 huruf. 02 alat berdiri, 03 tinggi target, 07 belakang, 08 koordinat, 09 bidikan
export function parseSdr(text) {
  const points = [], setups = []; let cur = null, skipped = 0, ht = null, ne = true;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const type = line.slice(0, 2), body = line.slice(4), f = Array.from({ length: 6 }, (_, i) => body.slice(i * 16, i * 16 + 16).trim());
    const num = (s) => { const v = s === '' ? NaN : Number(s); return Number.isFinite(v) ? v : null; };
    if (type === '00') {
      if (!/SDR33/.test(line)) throw new Error('Hanya SDR33 yang didukung, bukan SDR2x. Ekspor ulang sebagai SDR33.');
      const u = /(\d{6})\s*$/.exec(line)?.[1];
      if (u && u[0] !== '1') throw new Error('Sudut SDR bukan derajat. Ubah satuan alat ke derajat.');
      if (u && u[1] !== '1') throw new Error('Jarak SDR bukan meter. Ubah satuan alat ke meter.');
      if (u) ne = u[4] !== '2';
    } else if (type === '02' || type === '08') {
      const [a, b] = [num(f[1]), num(f[2])], n = ne ? a : b, e = ne ? b : a, z = num(f[3]);
      if (type === '02') { cur = newSetup({ stn: f[0], e, n, z, hi: num(f[4]) }); setups.push(cur); } else if (e !== null && n !== null) points.push({ name: f[0], e, n, z, code: f[4] }); else skipped++;
    } else if (type === '03') ht = num(f[0]);
    else if (type === '07') { if (cur) { cur.bs = f[1]; cur.az = num(f[2]); cur.hbs = num(f[3]) ?? 0; } }
    else if (type === '09' && /^F[12]$/.test(line.slice(2, 4))) {
      const [sd, vz, hr] = [num(f[2]), num(f[3]), num(f[4])];
      if (!cur) { cur = newSetup({ stn: f[0] }); setups.push(cur); }
      if (sd !== null && vz !== null && hr !== null) cur.obs.push({ pt: f[1], code: f[5], hr, vz, sd, ht }); else skipped++;
    } else if (type !== '10' && type !== '13' && type !== '01') skipped++;
  }
  return { points, setups: setups.filter((s) => s.obs.length), skipped };
}

// ---------- CSV controller RTK ----------
export const RTK_FIELDS = { name: 'Nama titik', e: 'E / Easting', n: 'N / Northing', lat: 'Lintang', lon: 'Bujur', z: 'Tinggi / Z', code: 'Kode', q: 'Status solusi', hacc: 'Akurasi horizontal' };
const GUESS = {
  name: /^(point|pt|nama|name|titik|no\.?|id|point ?(name|id|number))$/, e: /^(e|east|easting|x|e \(m\)|local e|grid e)/, n: /^(n|north|northing|y|n \(m\)|local n|grid n)(?!ame)/,
  lat: /^(lat|lintang)/, lon: /^(lon|lng|bujur|long)/, z: /^(z|elev|h$|height|tinggi|ortho|alt|h \(m\)|ellip)/, code: /^(code|kode|desc|feature)/,
  q: /(status|solution|solusi|fix ?type|quality|sol)/, hacc: /(hrms|h ?rms|hacc|horz|sigma ?h|hsdv|akurasi)/,
};
export function guessColumns(rows) {
  const head = rows[0].map((s) => s.toLowerCase().replace(/[_"]+/g, ' ').trim()), header = rows[0].length > 2 && rows[0].filter((s) => /^[-+]?[\d.,]+$/.test(s)).length < 2;
  const map = Object.fromEntries(Object.keys(RTK_FIELDS).map((k) => [k, -1]));
  if (header) { const used = new Set(); for (const k of Object.keys(GUESS)) { const i = head.findIndex((h, j) => !used.has(j) && GUESS[k].test(h)); if (i >= 0) { map[k] = i; used.add(i); } } } else Object.assign(map, { name: 0, n: 1, e: 2, z: 3, code: 4 });
  return { header, map };
}
// Kode kualitas NMEA: 4 Fix, 5 Float, 2 DGPS, 1 tunggal. null = tidak dikenal
export function quality(s) {
  s = String(s ?? '').trim().toLowerCase();
  if (/^\d$/.test(s)) return Number(s);
  if (/^(no|not|none|un)/.test(s)) return 0;
  if (/float|wide/.test(s)) return 5;
  if (/fix|narrow|integer/.test(s)) return 4;
  if (/dgps|dgnss|sbas|diff/.test(s)) return 2;
  if (/single|auton|sps|gps|stand/.test(s)) return 1;
  return null;
}
export const QNAME = { 0: 'Belum ada posisi', 1: 'Tunggal', 2: 'DGPS', 4: 'Fix', 5: 'Float' };
export function rtkPoints(rows, map, { header, crs, fixOnly, und = 0, dz = 0 }) {
  const points = [], errors = []; let skipped = 0;
  const at = (r, k) => (map[k] >= 0 ? r[map[k]] ?? '' : '');
  rows.slice(header ? 1 : 0).forEach((r, i) => {
    try {
      const q = map.q >= 0 ? quality(at(r, 'q')) : null;
      if (fixOnly && map.q >= 0 && q !== 4) { skipped++; return; }
      let lat, lon;
      if (map.e >= 0 && map.n >= 0) {
        const e = parseNum(at(r, 'e')), n = parseNum(at(r, 'n')); if (Number.isNaN(e) || Number.isNaN(n)) throw new Error('koordinat bukan angka');
        const why = checkEN(e, n, crs); if (why) throw new Error(why);
        ({ lat, lon } = unproject(e, n, crs));
      } else if (map.lat >= 0 && map.lon >= 0) { lat = parseAngle(at(r, 'lat'), 'lat'); lon = parseAngle(at(r, 'lon'), 'lon'); } else throw new Error('kolom koordinat belum dipilih');
      const z = parseNum(at(r, 'z')), a = parseNum(at(r, 'hacc'));
      points.push({ name: at(r, 'name') || `R${i + 1}`, code: at(r, 'code'), lat, lon, h: Number.isNaN(z) ? null : z - und + dz, q, acc: Number.isNaN(a) ? null : a });
    } catch (e) { errors.push(`Baris ${i + 1 + (header ? 1 : 0)}: ${e.message}`); }
  });
  return { points, errors, skipped };
}

// ---------- NMEA ----------
// Akurasi umum per status, dipakai hanya bila receiver tidak mengirim GST
const NOMINAL = { 1: 3, 2: 1, 4: 0.02, 5: 0.4 };
export function nmeaReader(onFix) {
  let buf = '', gst = null;
  const deg = (s, h) => { const i = s.indexOf('.') < 0 ? s.length : s.indexOf('.'); const v = Number(s.slice(0, i - 2)) + Number(s.slice(i - 2)) / 60; return /[SW]/.test(h) ? -v : v; };
  const num = (s) => (s === '' || s === undefined ? null : Number(s));
  return (chunk) => {
    buf += chunk; const lines = buf.split(/[\r\n]+/); buf = lines.pop().slice(-2000);
    for (const raw of lines) {
      const m = /\$([A-Z]{2})([A-Z]{3}),([^*]*)\*([0-9A-F]{2})/i.exec(raw); if (!m) continue;
      let x = 0; for (const c of `${m[1]}${m[2]},${m[3]}`) x ^= c.charCodeAt(0);
      if (x !== parseInt(m[4], 16)) continue; // baris rusak di jalan
      const f = m[3].split(',');
      if (m[2] === 'GST') { const [a, b, c] = [num(f[5]), num(f[6]), num(f[7])]; if (a !== null && b !== null) gst = { time: f[0], acc: Math.hypot(a, b), vacc: c }; }
      if (m[2] === 'GGA') {
        const q = Number(f[5]) || 0; if (!q || !f[1] || !f[3]) { onFix(null); continue; }
        const age = gst && Math.abs(Number(gst.time) - Number(f[0])) <= 2 ? gst : null;
        onFix({ lat: deg(f[1], f[2]), lon: deg(f[3], f[4]), q, sats: num(f[6]), hdop: num(f[7]), alt: num(f[8]), sep: num(f[10]), acc: age?.acc ?? NOMINAL[q] ?? 5, vacc: age?.vacc ?? null, nominal: !age });
      }
    }
  };
}
