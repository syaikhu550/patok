// Mesin koordinat: fungsi murni tanpa DOM.
// Semua datum dianggap WGS84. DGN95/SRGI2013 dianggap berimpit dengan WGS84
// (selisihnya jauh di bawah ketelitian GPS ponsel).

const A = 6378137.0;
const F = 1 / 298.257223563;
const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

// ---------- Transverse Mercator (deret Krueger orde 6) ----------
const n = F / (2 - F);
const E1 = Math.sqrt(F * (2 - F)); // eksentrisitas pertama
const n2 = n * n, n3 = n2 * n, n4 = n3 * n, n5 = n4 * n, n6 = n5 * n;
const RECT = (A / (1 + n)) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
const ALPHA = [
  n / 2 - (2 / 3) * n2 + (5 / 16) * n3 + (41 / 180) * n4 - (127 / 288) * n5 + (7891 / 37800) * n6,
  (13 / 48) * n2 - (3 / 5) * n3 + (557 / 1440) * n4 + (281 / 630) * n5 - (1983433 / 1935360) * n6,
  (61 / 240) * n3 - (103 / 140) * n4 + (15061 / 26880) * n5 + (167603 / 181440) * n6,
  (49561 / 161280) * n4 - (179 / 168) * n5 + (6601661 / 7257600) * n6,
  (34729 / 80640) * n5 - (3418889 / 1995840) * n6,
  (212378941 / 319334400) * n6,
];
const BETA = [
  n / 2 - (2 / 3) * n2 + (37 / 96) * n3 - (1 / 360) * n4 - (81 / 512) * n5 + (96199 / 604800) * n6,
  (1 / 48) * n2 + (1 / 15) * n3 - (437 / 1440) * n4 + (46 / 105) * n5 - (1118711 / 3870720) * n6,
  (17 / 480) * n3 - (37 / 840) * n4 - (209 / 4480) * n5 + (5569 / 90720) * n6,
  (4397 / 161280) * n4 - (11 / 504) * n5 - (830251 / 7257600) * n6,
  (4583 / 161280) * n5 - (108847 / 3991680) * n6,
  (20648693 / 638668800) * n6,
];

function tmForward(lat, lon, p) {
  const phi = lat * RAD;
  const lam = normLon(lon - p.lon0) * RAD;
  const tau = Math.tan(phi);
  const sigma = Math.sinh(E1 * Math.atanh((E1 * tau) / Math.hypot(1, tau)));
  const tauP = tau * Math.hypot(1, sigma) - sigma * Math.hypot(1, tau);
  const xiP = Math.atan2(tauP, Math.cos(lam));
  const etaP = Math.asinh(Math.sin(lam) / Math.hypot(tauP, Math.cos(lam)));
  let xi = xiP, eta = etaP;
  ALPHA.forEach((a, i) => {
    const k = 2 * (i + 1);
    xi += a * Math.sin(k * xiP) * Math.cosh(k * etaP);
    eta += a * Math.cos(k * xiP) * Math.sinh(k * etaP);
  });
  return { e: p.fe + p.k0 * RECT * eta, n: p.fn + p.k0 * RECT * xi };
}

function tmInverse(e, north, p) {
  const xi = (north - p.fn) / (p.k0 * RECT);
  const eta = (e - p.fe) / (p.k0 * RECT);
  let xiP = xi, etaP = eta;
  BETA.forEach((b, i) => {
    const k = 2 * (i + 1);
    xiP -= b * Math.sin(k * xi) * Math.cosh(k * eta);
    etaP -= b * Math.cos(k * xi) * Math.sinh(k * eta);
  });
  const tauP = Math.sin(xiP) / Math.hypot(Math.sinh(etaP), Math.cos(xiP));
  const lam = Math.atan2(Math.sinh(etaP), Math.cos(xiP));
  let tau = tauP;
  const e2 = E1 * E1;
  for (let i = 0; i < 8; i++) {
    const s = Math.sinh(E1 * Math.atanh((E1 * tau) / Math.hypot(1, tau)));
    const ti = tau * Math.hypot(1, s) - s * Math.hypot(1, tau);
    const d = ((tauP - ti) / Math.hypot(1, ti)) *
      ((1 + (1 - e2) * tau * tau) / ((1 - e2) * Math.hypot(1, tau)));
    tau += d;
    if (Math.abs(d) < 1e-14) break;
  }
  return { lat: Math.atan(tau) * DEG, lon: normLon(p.lon0 + lam * DEG) };
}

export function normLon(l) {
  return ((((l + 180) % 360) + 360) % 360) - 180;
}

// ---------- Sistem koordinat ----------
// Kode: "utm:48:S" atau "tm3:48.2"
export const TM3_ZONES = Array.from({ length: 16 }, (_, i) => ({
  zone: `${46 + Math.floor((i + 1) / 2)}.${i % 2 === 0 ? 2 : 1}`,
  lon0: 94.5 + 3 * i,
  epsg: 23830 + i,
}));

// Grid lokal: "local:nama:sistem dasar:a:b:e0:n0:E0:N0". Semua parameter ada di kodenya,
// jadi Job, buku ukur, dan cadangan tetap utuh tanpa tabel tambahan.
const locals = new Map();
export function localGrid(code) {
  if (!String(code).startsWith('local:')) return null;
  let g = locals.get(code); if (g) return g;
  const p = code.split(':'), base = (p[2] || '').replace(/~/g, ':'), v = p.slice(3).map(Number);
  if (p.length !== 9 || !/^(utm|tm3):/.test(base) || p.slice(3).some((s) => s === '') || !v.every(Number.isFinite) || Math.hypot(v[0], v[1]) < 1e-6) throw new Error('Grid lokal tidak sah');
  let name; try { name = decodeURIComponent(p[1]); } catch { throw new Error('Grid lokal tidak sah'); }
  const [a, b, e0, n0, E0, N0] = v; crsParams(base);
  g = { name, base, a, b, e0, n0, E0, N0 }; locals.set(code, g); return g;
}
export const localCode = (name, base, g) => ['local', encodeURIComponent(name), base.replace(/:/g, '~'), g.a, g.b, g.e0, g.n0, g.E0, g.N0].join(':');

export function crsParams(code) {
  const g = localGrid(code); if (g) return { ...crsParams(g.base), local: g };
  const [kind, z, h] = code.split(':');
  if (kind === 'utm') {
    const zone = Number(z);
    if (!Number.isInteger(zone) || zone < 1 || zone > 60 || (h !== 'N' && h !== 'S')) {
      throw new Error('Zona UTM harus 1–60 dengan belahan N atau S');
    }
    return { lon0: zone * 6 - 183, k0: 0.9996, fe: 500000, fn: h === 'S' ? 1e7 : 0 };
  }
  if (kind === 'tm3') {
    const t = TM3_ZONES.find((x) => x.zone === z);
    if (!t) throw new Error(`Zona TM-3 ${z} tidak dikenal`);
    return { lon0: t.lon0, k0: 0.9999, fe: 200000, fn: 1500000 };
  }
  throw new Error(`Sistem koordinat ${code} tidak dikenal`);
}

export function crsName(code) {
  if (!code || code === 'auto') return 'UTM otomatis';
  const g = localGrid(code); if (g) return g.name;
  const [kind, z, h] = code.split(':');
  return kind === 'utm' ? `UTM ${z}${h}` : `TM-3 ${z}`;
}

export function crsEpsg(code) {
  const [kind, z, h] = code.split(':');
  if (kind === 'utm') return (h === 'S' ? 32700 : 32600) + Number(z);
  return TM3_ZONES.find((t) => t.zone === z)?.epsg;
}

export function utmZoneFor(lat, lon) {
  lon = normLon(lon);
  let zone = Math.floor((lon + 180) / 6) + 1;
  // Pengecualian resmi Norwegia dan Svalbard
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
  if (lat >= 72 && lat < 84 && lon >= 0 && lon < 42) {
    zone = lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37;
  }
  return zone;
}

export const utmCodeFor = (lat, lon) => `utm:${utmZoneFor(lat, lon)}:${lat < 0 ? 'S' : 'N'}`;

export function tm3CodeFor(lat, lon) {
  const t = TM3_ZONES.find((x) => lon >= x.lon0 - 1.5 && lon < x.lon0 + 1.5);
  return t && lat >= -15 && lat <= 10 ? `tm3:${t.zone}` : null;
}

export function project(lat, lon, code) {
  const g = localGrid(code), p = tmForward(lat, lon, crsParams(g ? g.base : code)); if (!g) return p;
  const x = p.e - g.e0, y = p.n - g.n0; return { ...p, e: g.E0 + g.a * x + g.b * y, n: g.N0 - g.b * x + g.a * y };
}
export function unproject(e, north, code) {
  const g = localGrid(code); if (!g) return tmInverse(e, north, crsParams(code));
  const X = e - g.E0, Y = north - g.N0, k = g.a * g.a + g.b * g.b;
  return tmInverse(g.e0 + (g.a * X - g.b * Y) / k, g.n0 + (g.b * X + g.a * Y) / k, crsParams(g.base));
}

// ---------- MGRS ----------
const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
const COLS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
const ROWS = 'ABCDEFGHJKLMNPQRSTUV';

export function toMgrs(lat, lon, digits = 5) {
  if (lat < -80 || lat > 84) return null; // wilayah kutub memakai UPS
  const zone = utmZoneFor(lat, lon);
  const { e, n: north } = project(lat, lon, `utm:${zone}:${lat < 0 ? 'S' : 'N'}`);
  const band = BANDS[Math.min(19, Math.floor((lat + 80) / 8))];
  // MGRS memotong (bukan membulatkan); 1e-6 meredam galat floating point
  const ei = Math.floor(e + 1e-6), ni = Math.floor(north + 1e-6);
  const col = COLS[(zone - 1) % 3][Math.floor(ei / 1e5) - 1];
  const row = ROWS[(Math.floor(ni / 1e5) + (zone % 2 === 0 ? 5 : 0)) % 20];
  const cut = (v) => String(v % 1e5).padStart(5, '0').slice(0, digits);
  return `${zone}${band} ${col}${row} ${cut(ei)} ${cut(ni)}`;
}

export function fromMgrs(text) {
  const m = /^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d*)$/.exec(
    text.toUpperCase().replace(/\s+/g, ''));
  if (!m || m[5].length % 2 || m[5].length > 10) {
    throw new Error('Format MGRS tidak dikenal. Contoh: 48M YU 01234 56789');
  }
  const zone = Number(m[1]);
  if (zone < 1 || zone > 60) throw new Error('Zona MGRS harus 1–60');
  const col = COLS[(zone - 1) % 3].indexOf(m[3]);
  if (col < 0) throw new Error(`Huruf kolom ${m[3]} tidak berlaku di zona ${zone}`);
  const half = m[5].length / 2;
  const unit = 10 ** (5 - half);
  // Titik tengah kotak, kecuali presisi 1 m yang memakai sudut barat daya
  const mid = half === 5 ? 0 : unit / 2;
  const e = (col + 1) * 1e5 + (half ? Number(m[5].slice(0, half)) * unit : 0) + mid;
  const rowBase = ((ROWS.indexOf(m[4]) - (zone % 2 === 0 ? 5 : 0) + 20) % 20) * 1e5 +
    (half ? Number(m[5].slice(half)) * unit : 0) + mid;
  const bandIdx = BANDS.indexOf(m[2]);
  const latMin = -80 + bandIdx * 8;
  const latMax = m[2] === 'X' ? 84 : latMin + 8;
  const code = `utm:${zone}:${latMin < 0 ? 'S' : 'N'}`;
  // Huruf baris berulang tiap 2.000 km; pilih yang jatuh di pita lintangnya
  for (let k = 0; k < 5; k++) {
    const north = rowBase + k * 2e6;
    const ll = unproject(e, north, code);
    if (ll.lat >= latMin - 0.02 && ll.lat <= latMax + 0.02) return ll;
  }
  throw new Error('Kotak MGRS tidak cocok dengan pita lintangnya');
}

// ---------- Derajat ----------
// Menerima -6.2, "6,2 S", "6°12'30\"S", "106 49 35 BT", "6.2 LS"
export function parseAngle(text, axis) {
  let s = String(text).trim().toUpperCase();
  if (!s) throw new Error(axis === 'lat' ? 'Isi lintang' : 'Isi bujur');
  const label = axis === 'lat' ? 'Lintang' : 'Bujur';
  let sign = 1;
  const suffix = /\s*(LS|LU|BT|BB|[NSEW])$/.exec(s) || /^([NSEW])\s*/.exec(s);
  if (suffix) {
    const h = suffix[1];
    const ok = axis === 'lat' ? ['LS', 'LU', 'N', 'S'] : ['BT', 'BB', 'E', 'W'];
    if (!ok.includes(h)) throw new Error(`${label} tidak boleh memakai arah ${h}`);
    if (['LS', 'S', 'BB', 'W'].includes(h)) sign = -1;
    s = s.replace(suffix[0], ' ').trim();
  }
  if (/^[-−]/.test(s)) { sign = -1; s = s.slice(1); }
  const parts = s.replace(/^\+/, '').replace(/(\d),(\d)/g, '$1.$2')
    .split(/[\s°º'′’"″”:]+/).filter(Boolean);
  if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) {
    throw new Error(`${label} tidak terbaca. Contoh: -6.2 atau 6°12'30"S`);
  }
  const [d, m = 0, sec = 0] = parts.map(Number);
  if (m >= 60 || sec >= 60) throw new Error(`${label}: menit dan detik harus di bawah 60`);
  const v = sign * (d + m / 60 + sec / 3600);
  if (Math.abs(v) > (axis === 'lat' ? 90 : 180)) throw new Error(`${label} di luar rentang`);
  return v;
}

export function toDms(v, axis, dec = 3) {
  const unit = 10 ** dec;
  const total = Math.round(Math.abs(v) * 3600 * unit); // hindari 59.9999 -> 60
  const d = Math.floor(total / (3600 * unit));
  const m = Math.floor((total % (3600 * unit)) / (60 * unit));
  const s = ((total % (60 * unit)) / unit).toFixed(dec).padStart(dec + 3, '0');
  const h = axis === 'lat' ? (v < 0 ? 'S' : 'N') : (v < 0 ? 'W' : 'E');
  return `${d}°${String(m).padStart(2, '0')}'${s}"${h}`;
}

// Angka dari pengguna: "9.314.250,5", "9314250.5", dan "9314250,5"
export function parseNum(text) {
  let s = String(text ?? '').trim().replace(/\s/g, '');
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if ((s.match(/,/g) || []).length > 1) s = s.replace(/,/g, '');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  else s = s.replace(',', '.');
  return /^[-+]?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

// ---------- Jarak, azimut, luas ----------
// Vincenty inverse di elipsoid WGS84; azimut dari utara sebenarnya.
export function inverse(lat1, lon1, lat2, lon2) {
  if (lat1 === lat2 && lon1 === lon2) return { dist: 0, az: 0 };
  const b = A * (1 - F);
  const L = normLon(lon2 - lon1) * RAD;
  const U1 = Math.atan((1 - F) * Math.tan(lat1 * RAD));
  const U2 = Math.atan((1 - F) * Math.tan(lat2 * RAD));
  const sU1 = Math.sin(U1), cU1 = Math.cos(U1), sU2 = Math.sin(U2), cU2 = Math.cos(U2);
  let lam = L, sinS, cosS, sig, cos2A, c2M;
  for (let i = 0; i < 100; i++) {
    const sl = Math.sin(lam), cl = Math.cos(lam);
    sinS = Math.hypot(cU2 * sl, cU1 * sU2 - sU1 * cU2 * cl);
    if (sinS === 0) return { dist: 0, az: 0 };
    cosS = sU1 * sU2 + cU1 * cU2 * cl;
    sig = Math.atan2(sinS, cosS);
    const sinA = (cU1 * cU2 * sl) / sinS;
    cos2A = 1 - sinA * sinA;
    c2M = cos2A ? cosS - (2 * sU1 * sU2) / cos2A : 0;
    const C = (F / 16) * cos2A * (4 + F * (4 - 3 * cos2A));
    const prev = lam;
    lam = L + (1 - C) * F * sinA * (sig + C * sinS * (c2M + C * cosS * (2 * c2M * c2M - 1)));
    if (Math.abs(lam - prev) < 1e-12) break;
  }
  const u2 = (cos2A * (A * A - b * b)) / (b * b);
  const AA = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const BB = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const dS = BB * sinS * (c2M + (BB / 4) * (cosS * (2 * c2M * c2M - 1) -
    (BB / 6) * c2M * (4 * sinS * sinS - 3) * (4 * c2M * c2M - 3)));
  const az = Math.atan2(cU2 * Math.sin(lam), cU1 * sU2 - sU1 * cU2 * Math.cos(lam)) * DEG;
  return { dist: b * AA * (sig - dS), az: (az + 360) % 360 };
}

export function pathLength(pts) {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    sum += inverse(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon).dist;
  }
  return sum;
}

// Luas bidang (m²) pada proyeksi yang berpusat di poligon, k0 = 1,
// supaya tidak terkena faktor skala UTM/TM-3.
export function polygonArea(pts) {
  if (pts.length < 3) return 0;
  const p = { lon0: pts[0].lon, k0: 1, fe: 0, fn: 0 };
  const xy = pts.map((q) => tmForward(q.lat, q.lon, p));
  const o = xy[0];
  let s = 0;
  for (let i = 0; i < xy.length; i++) {
    const a = xy[i], c = xy[(i + 1) % xy.length];
    s += (a.e - o.e) * (c.n - o.n) - (c.e - o.e) * (a.n - o.n);
  }
  return Math.abs(s) / 2;
}
