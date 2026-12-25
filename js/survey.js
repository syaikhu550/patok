// Hitungan waterpass, total station, dan poligon. Tanpa DOM. Satuan: meter dan derajat.
import { parseNum, unproject, inverse } from './geo.js';

const R = Math.PI / 180, EARTH = 6371000;
export const norm360 = (a) => ((a % 360) + 360) % 360;
export const norm180 = (a) => { const x = norm360(a); return x > 180 ? x - 360 : x; };
export const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

// Bacaan rambu: 1234 = mm, 1,234 = m. Batasnya 10 karena rambu paling panjang 5–7 m.
export function rod(text) {
  const v = parseNum(text);
  if (Number.isNaN(v)) throw new Error(`"${text}" bukan bacaan rambu`);
  const m = v >= 10 ? v / 1000 : v;
  if (m < 0 || m > 7) throw new Error(`Bacaan ${text} di luar panjang rambu`);
  return m;
}

// Sudut: "45 30 10", 45°30'10", 45-30-10, atau satu angka derajat desimal
export function angle(text) {
  const s = String(text ?? '').trim().replace(/,/g, '.');
  const p = s.match(/\d+(?:\.\d+)?/g);
  if (!p || p.length > 3 || !/^[\d.\s°º'"’”′″:dms-]+$/i.test(s) || s.startsWith('-')) throw new Error(`"${text}" bukan sudut. Contoh: 45 30 10`);
  const [d, m = 0, sec = 0] = p.map(Number);
  if (p.length > 1 && (!Number.isInteger(d) || m >= 60 || sec >= 60 || (p.length === 3 && !Number.isInteger(m)))) throw new Error(`Menit atau detik "${text}" tidak sah`);
  const v = d + m / 60 + sec / 3600;
  if (v > 360) throw new Error('Sudut lebih dari 360°');
  return v;
}
export function dms(v, dec = 0) {
  const k = 10 ** dec; let s = Math.round(Math.abs(v) * 3600 * k);
  const sec = s % (60 * k); s = (s - sec) / (60 * k); const m = s % 60, d = (s - m) / 60;
  return `${v < 0 ? '-' : ''}${d}°${String(m).padStart(2, '0')}'${(sec / k).toFixed(dec).padStart(dec ? 3 + dec : 2, '0').replace('.', ',')}"`;
}

// ---------- Waterpass ----------
// Baris: { pt, type: b|t|m (belakang, tengah, muka), ba, bt, bb, sta, off }. Metode tinggi garis bidik.
export function level(book) {
  let z = book.z0, tp = book.bm, cur = null, broken = false, sumB = 0, sumM = 0;
  const setups = [];
  const rows = book.rows.map((r) => {
    const o = { ...r, z: null, adj: null, err: '', warn: '', d: r.ba !== null && r.bb !== null ? (r.ba - r.bb) * 100 : null };
    if (o.d !== null && Math.abs((r.ba + r.bb) / 2 - r.bt) > 0.0021) o.warn = `(BA + BB) / 2 berbeda ${Math.round(Math.abs((r.ba + r.bb) / 2 - r.bt) * 1000)} mm dari BT`;
    if (broken) return o;
    const fail = (m) => { o.err = m; broken = true; return o; };
    if (r.type === 'b') {
      if (cur) return fail('Slag sebelumnya belum punya bacaan muka');
      if (!same(r.pt, tp)) return fail(`Bacaan belakang harus ke ${tp}`);
      cur = { b: o, mid: [], m: null, hi: z + r.bt }; o.z = z; setups.push(cur);
    } else {
      if (!cur) return fail('Belum ada bacaan belakang di slag ini');
      o.z = cur.hi - r.bt;
      if (r.type === 't') cur.mid.push(o); else { cur.m = o; z = o.z; tp = r.pt; sumB += cur.b.bt; sumM += r.bt; cur = null; }
    }
    return o;
  });
  const done = setups.filter((s) => s.m), last = done.at(-1);
  const target = !last || cur || broken ? null : book.close && same(last.m.pt, book.close.pt) ? book.close.z : same(last.m.pt, book.bm) ? book.z0 : null;
  const byDist = done.length > 0 && done.every((s) => s.b.d > 0 && s.m.d > 0);
  const D = byDist ? done.reduce((a, s) => a + s.b.d + s.m.d, 0) : null;
  const f = target === null ? null : z - target;
  const tol = f !== null && D ? (book.tol * Math.sqrt(D / 1000)) / 1000 : null;
  const ok = f === null || tol === null ? null : Math.abs(f) <= tol + 1e-9;
  const use = f !== null && ok !== false; // di luar toleransi: jangan dikoreksi, harus diukur ulang
  const total = byDist ? D : done.length; let cum = 0;
  for (const s of setups) {
    const at = use ? (-f * cum) / total : 0;
    s.b.adj = s.b.z + at; for (const o of s.mid) o.adj = o.z + at;
    if (s.m) { cum += byDist ? s.b.d + s.m.d : 1; s.m.adj = s.m.z + (use ? (-f * cum) / total : 0); }
  }
  return { rows, tp, open: cur, broken, n: done.length, sumB, sumM, zEnd: z, D, f, tol, ok, adjusted: use, by: byDist ? 'jarak' : 'jumlah slag',
    db: byDist ? done.reduce((a, s) => a + s.b.d, 0) : null, dm: byDist ? done.reduce((a, s) => a + s.m.d, 0) : null };
}

// ---------- Total station ----------
// Jarak lapangan → jarak grid: faktor skala proyeksi dikali faktor tinggi
export function gridScale(e, n, crs, h = 0) {
  const len = (a, b) => 1000 / inverse(a.lat, a.lon, b.lat, b.lon).dist;
  const ew = len(unproject(e - 500, n, crs), unproject(e + 500, n, crs)), ns = len(unproject(e, n - 500, crs), unproject(e, n + 500, crs));
  return ((ew + ns) / 2) * (EARTH / (EARTH + (h || 0)));
}
// Bacaan luar biasa (vertikal > 180°) dibalik ke kedudukan biasa
export function reduce(o) {
  const two = o.vz > 180, vz = (two ? 360 - o.vz : o.vz) * R;
  return { hr: norm360(two ? o.hr + 180 : o.hr), hd: o.sd * Math.sin(vz), vd: o.sd * Math.cos(vz) };
}
const azTo = (a, b) => norm360(Math.atan2(b.e - a.e, b.n - a.n) / R);

// known: Map nama kecil → {e, n, z}. Titik hasil satu alat berdiri bisa dipakai alat berdiri berikutnya.
export function station(book, known) {
  const all = new Map(known), key = (s) => String(s).trim().toLowerCase();
  return book.setups.map((s) => {
    const out = { id: s.id, stn: null, az0: null, k: 1, pts: [], check: null, err: '' };
    const p = s.e !== null && s.n !== null ? { e: s.e, n: s.n, z: s.z } : all.get(key(s.stn));
    if (!p) { out.err = `Koordinat ${s.stn || 'tempat alat'} belum diketahui`; return out; }
    out.stn = { ...p, z: s.z ?? p.z ?? null };
    const bs = all.get(key(s.bs)); let az = s.az;
    if (az === null) {
      if (!bs) { out.err = `Isi azimut, atau koordinat titik belakang ${s.bs || ''}`.trim(); return out; }
      if (Math.hypot(bs.e - p.e, bs.n - p.n) < 0.01) { out.err = 'Titik belakang sama dengan tempat alat'; return out; }
      az = azTo(p, bs);
    }
    out.az0 = az; const orient = az - (s.hbs ?? 0);
    if (book.grid) out.k = gridScale(p.e, p.n, book.crs, out.stn.z);
    const groups = new Map();
    for (const o of s.obs) {
      const r = reduce(o), a = (orient + r.hr) * R, d = r.hd * out.k;
      const c = book.curve ? (0.87 * r.hd * r.hd) / (2 * EARTH) : 0; // bumi melengkung dikurangi refraksi (k = 0,13)
      const q = { e: p.e + d * Math.sin(a), n: p.n + d * Math.cos(a), z: out.stn.z === null || s.hi === null || o.ht === null ? null : out.stn.z + s.hi + r.vd + c - o.ht, hd: r.hd };
      const g = groups.get(key(o.pt)) || { name: o.pt, code: o.code, q: [] }; g.q.push(q); g.code ||= o.code; groups.set(key(o.pt), g);
    }
    for (const [id, g] of groups) {
      const mean = (f) => g.q.reduce((x, q) => x + f(q), 0) / g.q.length, zs = g.q.every((q) => q.z !== null);
      const m = { name: g.name, code: g.code, e: mean((q) => q.e), n: mean((q) => q.n), z: zs ? mean((q) => q.z) : null, hd: mean((q) => q.hd), count: g.q.length };
      m.az = azTo(p, m); m.spread = Math.max(...g.q.map((q) => Math.hypot(q.e - m.e, q.n - m.n))) * 2;
      m.isBs = id === key(s.bs);
      if (m.isBs && bs) out.check = { de: m.e - bs.e, dn: m.n - bs.n, dz: m.z === null || bs.z === null || bs.z === undefined ? null : m.z - bs.z };
      if (!m.isBs && !all.has(id)) all.set(id, { e: m.e, n: m.n, z: m.z });
      out.pts.push(m);
    }
    return out;
  });
}

// ---------- Poligon (Bowditch) ----------
// kind 'loop': az = azimut sisi pertama, sudut dan jarak di setiap titik, kembali ke titik 1.
// kind 'link': az = azimut titik 1 ke titik belakang; berakhir di end {e, n}, azEnd boleh kosong.
// Sudut: dari titik belakang ke titik muka, searah jarum jam.
export function traverse(t) {
  const loop = t.kind === 'loop', n = t.rows.length, legs = loop ? n : n - 1;
  if (n < (loop ? 3 : 2)) throw new Error(loop ? 'Poligon tertutup perlu paling sedikit 3 titik' : 'Poligon terikat perlu paling sedikit 2 titik');
  const useEnd = !loop && t.azEnd !== null;
  t.rows.forEach((r, i) => {
    if (i < legs && !(r.d > 0)) throw new Error(`Jarak di ${r.pt} belum diisi`);
    if (r.ang === null && (i < legs || useEnd)) throw new Error(`Sudut di ${r.pt} belum diisi`);
  });
  const run = (corr) => {
    const az = []; let a = loop ? t.az : norm360(t.az + t.rows[0].ang + corr); az.push(a);
    for (let i = 1; i < legs; i++) { a = norm360(a + 180 + t.rows[i].ang + corr); az.push(a); }
    return { az, last: loop ? norm360(a + 180 + t.rows[0].ang + corr) : useEnd ? norm360(a + 180 + t.rows[n - 1].ang + corr) : null };
  };
  const raw = run(0), fa = raw.last === null ? null : norm180(raw.last - (loop ? t.az : t.azEnd));
  const angTol = fa === null ? null : (t.tolA * Math.sqrt(n)) / 3600, angOk = fa === null ? null : Math.abs(fa) <= angTol + 1e-9;
  const { az } = run(fa === null ? 0 : -fa / n), k = t.k ?? 1;
  let e = t.e, nn = t.n, len = 0; const pts = [{ name: t.rows[0].pt, e, n: nn, len }];
  for (let i = 0; i < legs; i++) {
    const d = t.rows[i].d * k; len += d; e += d * Math.sin(az[i] * R); nn += d * Math.cos(az[i] * R);
    pts.push({ name: loop && i === legs - 1 ? t.rows[0].pt : t.rows[i + 1].pt, e, n: nn, len });
  }
  const goal = loop ? { e: t.e, n: t.n } : t.end, fe = e - goal.e, fn = nn - goal.n, fl = Math.hypot(fe, fn);
  const out = pts.map((p) => ({ ...p, e: p.e - (fe * p.len) / len, n: p.n - (fn * p.len) / len }));
  let area = 0; if (loop) for (let i = 0; i < n; i++) area += out[i].e * out[i + 1].n - out[i + 1].e * out[i].n;
  return { pts: out, az, fa, angTol, angOk, fe, fn, fl, len, ratio: fl > 1e-9 ? len / fl : Infinity, ok: angOk !== false && (fl < 1e-9 || len / fl >= t.tolL), area: loop ? Math.abs(area) / 2 : null };
}
