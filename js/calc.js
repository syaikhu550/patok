// Kalkulator: pengurai ekspresi (tanpa eval) dan rumus survei. Sudut dalam derajat.
const R = Math.PI / 180;
const snap = (v) => (Math.abs(v) < 1e-15 ? 0 : v);
const FN = {
  sin: (x) => snap(Math.sin(x * R)), cos: (x) => snap(Math.cos(x * R)),
  tan: (x) => { if (Math.abs(Math.cos(x * R)) < 1e-15) throw new Error('Tan tidak terdefinisi di sudut ini'); return snap(Math.tan(x * R)); },
  asin: (x) => Math.asin(x) / R, acos: (x) => Math.acos(x) / R, atan: (x) => Math.atan(x) / R,
  sqrt: Math.sqrt, ln: Math.log, log: Math.log10, abs: Math.abs,
};

function tokens(s) {
  s = s.toLowerCase().replace(/(\d),(\d)/g, '$1.$2').replace(/×/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/√/g, 'sqrt').replace(/’|′/g, "'").replace(/”|″/g, '"');
  const out = [], re = /\s*(?:(\d+(?:\.\d+)?)°(?:\s*(\d+(?:\.\d+)?)')?(?:\s*(\d+(?:\.\d+)?)")?|(\d+(?:\.\d*)?(?:e[-+]?\d+)?|\.\d+)|([a-zπ]+)|([-+*/^()%]))/y;
  let i = 0; s = s.trimEnd();
  while (i < s.length) {
    re.lastIndex = i; const m = re.exec(s);
    if (!m) throw new Error(`Tidak terbaca: ${s.slice(i).trim().slice(0, 8)}`);
    i = re.lastIndex;
    if (m[1]) {
      if (+(m[2] || 0) >= 60 || +(m[3] || 0) >= 60) throw new Error('Menit dan detik harus di bawah 60');
      out.push(+m[1] + (m[2] || 0) / 60 + (m[3] || 0) / 3600);
    } else out.push(m[4] ? +m[4] : m[5] || m[6]);
  }
  return out;
}

export function evaluate(text, ans = 0) {
  const t = tokens(text); let i = 0;
  if (!t.length) throw new Error('Isi perhitungan dulu');
  const eat = (x) => t[i] === x && (i++, true);
  const sum = () => { let v = term(); for (;;) { if (eat('+')) v += term(); else if (eat('-')) v -= term(); else return v; } };
  const starts = () => typeof t[i] === 'number' || t[i] === '(' || /^[a-zπ]/.test(t[i] ?? '');
  const term = () => {
    let v = unary();
    for (;;) {
      if (typeof t[i] === 'number' && typeof t[i - 1] === 'number') throw new Error('Tanda hitung kurang');
      if (eat('*')) v *= unary();
      else if (eat('/')) { const d = unary(); if (d === 0) throw new Error('Tidak bisa dibagi nol'); v /= d; } else if (starts()) v *= power(); // 2π, 3(4)
      else return v;
    }
  };
  const unary = () => (eat('-') ? -unary() : eat('+') ? unary() : power());
  const power = () => { let v = atom(); while (eat('%')) v /= 100; return eat('^') ? v ** unary() : v; };
  const atom = () => {
    const x = t[i++];
    if (typeof x === 'number') return x;
    if (x === '(') { const v = sum(); if (!eat(')') && i < t.length) throw new Error('Kurung tidak lengkap'); return v; }
    if (x === 'pi' || x === 'π') return Math.PI;
    if (x === 'e') return Math.E;
    if (x === 'ans') return ans;
    if (Object.hasOwn(FN, x ?? '')) {
      const v = FN[x](t[i] === '(' ? atom() : unary());
      if (Number.isNaN(v)) throw new Error(`Nilai di luar batas ${x}`);
      return v;
    }
    throw new Error(x === undefined ? 'Perhitungan belum lengkap' : `Tidak dikenal: ${x}`);
  };
  const v = sum();
  if (i < t.length) throw new Error(`Tidak terduga: ${t[i]}`);
  if (!Number.isFinite(v)) throw new Error('Hasil tidak terdefinisi');
  return v;
}
export const show = (v) => String(+v.toPrecision(12)).replace('.', ',');

// ---------- Rumus survei (bidang datar) ----------
export function joinEN(e1, n1, e2, n2) {
  const de = e2 - e1, dn = n2 - n1;
  return { dist: Math.hypot(de, dn), az: (Math.atan2(de, dn) / R + 360) % 360, de, dn };
}
export const polar = (e, n, az, d) => ({ e: e + d * Math.sin(az * R), n: n + d * Math.cos(az * R) });
export function slope(h, v) {
  if (!(h > 0)) throw new Error('Jarak datar harus lebih dari 0');
  return { pct: (v / h) * 100, deg: Math.atan2(v, h) / R, ratio: v ? Math.abs(h / v) : Infinity, len: Math.hypot(h, v) };
}

// Bidang tempat ponsel diletakkan. alpha dari utara, sesuai DeviceOrientation.
// Proyeksi datar normal bidang menunjuk ke arah turun (dip direction).
export function plane(alpha, beta, gamma) {
  const a = (alpha ?? 0) * R, b = beta * R, g = gamma * R;
  const x = Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g);
  const y = Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g);
  const z = Math.cos(b) * Math.cos(g), s = z < 0 ? -1 : 1; // ponsel telungkup: balik normal
  const dip = Math.acos(Math.min(1, Math.abs(z))) / R;
  const dir = alpha === null ? null : (Math.atan2(s * x, s * y) / R + 360) % 360;
  return { dip, pct: Math.tan(dip * R) * 100, dir, strike: dir === null ? null : (dir + 270) % 360 };
}
