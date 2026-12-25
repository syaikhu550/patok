// Hitungan saluran: STA, penampang rencana, galian/timbunan, Strickler, gambar DXF. Tanpa DOM.
import { parseNum } from './geo.js';

const R = Math.PI / 180;
export function parseSta(text) {
  const s = String(text ?? '').trim(), m = /^(\d+)\s*\+\s*(\d+(?:[.,]\d+)?)$/.exec(s);
  const v = m ? Number(m[1]) * 1000 + Number(m[2].replace(',', '.')) : parseNum(s);
  if (Number.isNaN(v) || v < 0) throw new Error(`"${text}" bukan STA. Contoh: 0+050`);
  return v;
}
export function staText(v) {
  let r = Math.round(v * 1000) / 1000; const km = Math.floor(r / 1000); r = Math.round((r - km * 1000) * 1000) / 1000;
  const [a, b] = String(r).split('.'); return `${km}+${a.padStart(3, '0')}${b ? `,${b}` : ''}`;
}
// Teks "a b" per baris → pasangan angka
export function parsePairs(text, first, what) {
  return String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l, i) => {
    const p = l.split(/[\s;]+/); if (p.length !== 2) throw new Error(`Baris ${i + 1}: isi ${what}, dipisah spasi`);
    const b = parseNum(p[1]); if (Number.isNaN(b)) throw new Error(`Baris ${i + 1}: "${p[1]}" bukan angka`);
    return [first(p[0]), b];
  });
}

// ---------- As saluran ----------
// pts: [{e, n}]; offset kanan positif, kiri negatif (melihat ke arah STA naik)
export function makeAxis(pts, sta0 = 0) {
  const p = []; let s = sta0;
  for (const q of pts) { const a = p.at(-1), d = a ? Math.hypot(q.e - a.e, q.n - a.n) : 0; if (a && d < 1e-6) continue; s += d; p.push({ e: q.e, n: q.n, s }); }
  if (p.length < 2) throw new Error('As saluran perlu paling sedikit 2 titik');
  return p;
}
export function toStaOff(axis, e, n) {
  let best = null;
  for (let i = 1; i < axis.length; i++) {
    const a = axis[i - 1], b = axis[i], L = b.s - a.s, ue = (b.e - a.e) / L, un = (b.n - a.n) / L;
    let t = (e - a.e) * ue + (n - a.n) * un; const side = (e - a.e) * un - (n - a.n) * ue, over = i === 1 && t < 0 ? -t : i === axis.length - 1 && t > L ? t - L : 0;
    t = Math.max(0, Math.min(L, t));
    const de = e - a.e - t * ue, dn = n - a.n - t * un, d = Math.hypot(de, dn);
    if (!best || d < best.d - 1e-9) best = { sta: a.s + t, off: over ? side : Math.sign(de * un - dn * ue) * d || 0, d, over, outside: over > 0.01 };
  }
  return best;
}
export function fromStaOff(axis, sta, off = 0) {
  let i = 1; while (i < axis.length - 1 && sta > axis[i].s) i++;
  const a = axis[i - 1], b = axis[i], L = b.s - a.s, ue = (b.e - a.e) / L, un = (b.n - a.n) / L, t = sta - a.s;
  return { e: a.e + t * ue + off * un, n: a.n + t * un - off * ue };
}
// Titik {e,n,z} → penampang: dikelompokkan bila jarak STA berdekatan, lalu dibulatkan ke STA bulat terdekat
export function sectionsFrom(axis, points, { gap = 2, step = 25, maxOff = 50 } = {}) {
  const on = points.map((p) => ({ ...toStaOff(axis, p.e, p.n), z: p.z })).filter((p) => p.over <= gap && p.z !== null && p.d <= maxOff).sort((a, b) => a.sta - b.sta);
  const groups = [];
  for (const p of on) { const g = groups.at(-1); if (g && p.sta - g[0].sta <= 2 * gap) g.push(p); else groups.push([p]); }
  return groups.map((g) => {
    const mean = g.reduce((s, p) => s + p.sta, 0) / g.length, r = Math.round(mean / step) * step;
    return { sta: Math.abs(mean - r) <= gap ? r : Math.round(mean * 100) / 100, pts: g.map((p) => ({ off: p.off, z: p.z })).sort((a, b) => a.off - b.off) };
  });
}

// ---------- Rencana ----------
// bed: [{sta, z}] urut; dua titik pada STA yang sama = bangunan terjun
export function bedAt(bed, sta, side = 'up') {
  const seg = [];
  for (let i = 1; i < bed.length; i++) { const a = bed[i - 1], b = bed[i]; if (b.sta > a.sta && sta >= a.sta - 1e-6 && sta <= b.sta + 1e-6) seg.push([a, b]); }
  if (!seg.length) return null;
  const [a, b] = side === 'up' ? seg[0] : seg.at(-1);
  return { z: a.z + ((b.z - a.z) * (sta - a.sta)) / (b.sta - a.sta), slope: (a.z - b.z) / (b.sta - a.sta) };
}
export function groundAt(g, x) {
  if (x <= g[0].off) return g[0].z;
  for (let i = 1; i < g.length; i++) if (x <= g[i].off) { const a = g[i - 1], b = g[i]; return b.off === a.off ? b.z : a.z + ((b.z - a.z) * (x - a.off)) / (b.off - a.off); }
  return g.at(-1).z;
}
// Talud luar dari tepi tanggul sampai bertemu tanah asli
function daylight(g, x0, z0, dir, m) {
  const g0 = groundAt(g, x0), up = g0 > z0 ? 1 : -1;
  if (Math.abs(g0 - z0) < 1e-9 || m <= 0) return { x: x0, z: g0 };
  const ray = (x) => z0 + (up * Math.abs(x - x0)) / m, far = x0 + dir * 1e4;
  const xs = [x0, ...g.map((p) => p.off).filter((x) => (x - x0) * dir > 1e-9).sort((a, b) => (a - b) * dir), far];
  for (let i = 1; i < xs.length; i++) {
    const d1 = groundAt(g, xs[i - 1]) - ray(xs[i - 1]), d2 = groundAt(g, xs[i]) - ray(xs[i]);
    if (d1 * up > 0 && d2 * up <= 0) { const x = xs[i - 1] + ((xs[i] - xs[i - 1]) * d1) / (d1 - d2); return { x, z: ray(x) }; }
  }
  return { x: x0, z: z0 };
}
export function cross(sec, d, side = 'up') {
  const g = [...sec.pts].sort((a, b) => a.off - b.off), bed = bedAt(d.bed, sec.sta, side);
  if (g.length < 2) return { err: 'Perlu paling sedikit 2 titik tanah' };
  if (!bed) return { err: 'STA di luar rencana dasar saluran', ground: g };
  const H = d.h + d.w, zt = bed.z + H, i = d.b / 2, t = i + d.m * H;
  const core = [[-t - d.wl, zt], [-t, zt], [-i, bed.z], [i, bed.z], [t, zt], [t + d.wr, zt]];
  const L = daylight(g, core[0][0], zt, -1, d.mo), Rr = daylight(g, core[5][0], zt, 1, d.mo);
  const line = [[L.x, L.z], ...core, [Rr.x, Rr.z]].map(([off, z]) => ({ off, z }));
  // Luas tepat: potong di semua titik patah, lalu di titik silang tanah dan rencana
  const xs = [...new Set([...line, ...g].map((p) => p.off).filter((x) => x >= L.x - 1e-9 && x <= Rr.x + 1e-9))].sort((a, b) => a - b);
  const on = (poly, xm) => { // garis lurus yang berlaku di sekitar xm
    if (xm <= poly[0].off) return () => poly[0].z;
    for (let k = 1; k < poly.length; k++) { const a = poly[k - 1], b = poly[k]; if (xm > a.off && xm < b.off) return (x) => a.z + ((b.z - a.z) * (x - a.off)) / (b.off - a.off); }
    return () => poly.at(-1).z;
  };
  let cut = 0, fill = 0; const bands = [], band = (x1, g1, d1, x2, g2, d2, isCut) => bands.push({ pts: [[x1, g1], [x2, g2], [x2, d2], [x1, d1]], cut: isCut });
  for (let k = 1; k < xs.length; k++) {
    const w = xs[k] - xs[k - 1]; if (w < 1e-9) continue;
    const xm = (xs[k] + xs[k - 1]) / 2, fg = on(g, xm), fd = on(line, xm), a = fg(xs[k - 1]) - fd(xs[k - 1]), b = fg(xs[k]) - fd(xs[k]);
    if (a * b >= 0) { const s = ((a + b) / 2) * w; if (s > 0) cut += s; else fill -= s; if (Math.abs(s) > 1e-9) band(xs[k - 1], fg(xs[k - 1]), fd(xs[k - 1]), xs[k], fg(xs[k]), fd(xs[k]), s > 0); } else {
      const xc = xs[k - 1] + (w * a) / (a - b), zc = fg(xc);
      band(xs[k - 1], fg(xs[k - 1]), fd(xs[k - 1]), xc, zc, zc, a > 0); band(xc, zc, zc, xs[k], fg(xs[k]), fd(xs[k]), b > 0);
      const s1 = (a * a * w) / (2 * (Math.abs(a) + Math.abs(b))), s2 = (b * b * w) / (2 * (Math.abs(a) + Math.abs(b)));
      if (a > 0) { cut += s1; fill += s2; } else { fill += s1; cut += s2; }
    }
  }
  return { ground: g, line, bed: bed.z, top: zt, slope: bed.slope, cut, fill, bands, short: L.x < g[0].off - 1e-6 || Rr.x > g.at(-1).off + 1e-6 };
}
// Metode luas rata-rata antar-STA
export function volumes(sections, d) {
  const s = [...sections].sort((a, b) => a.sta - b.sta), rows = []; let cut = 0, fill = 0;
  s.forEach((x, i) => {
    const up = cross(x, d, 'up'), row = { sta: x.sta, ...up, len: 0, vCut: 0, vFill: 0, gap: false };
    if (i) {
      const p = cross(s[i - 1], d, 'down'); row.len = x.sta - s[i - 1].sta;
      if (p.err || up.err) row.gap = true; else { row.vCut = ((p.cut + up.cut) / 2) * row.len; row.vFill = ((p.fill + up.fill) / 2) * row.len; cut += row.vCut; fill += row.vFill; }
    }
    rows.push(row);
  });
  return { rows, cut, fill, bad: rows.filter((r) => r.err).length, short: rows.filter((r) => r.short).length };
}
// Rumus Strickler: v = k · R^(2/3) · √S, dengan k = 1/n Manning
export function flow(d) {
  const A = (d.b + d.m * d.h) * d.h, P = d.b + 2 * d.h * Math.sqrt(1 + d.m * d.m), T = d.b + 2 * d.m * d.h, rh = A / P;
  const out = [];
  for (let i = 1; i < d.bed.length; i++) {
    const a = d.bed[i - 1], b = d.bed[i]; if (b.sta <= a.sta) continue;
    const S = (a.z - b.z) / (b.sta - a.sta), v = S > 0 && d.k > 0 && A > 0 ? d.k * rh ** (2 / 3) * Math.sqrt(S) : null;
    out.push({ from: a.sta, to: b.sta, S, v, q: v === null ? null : v * A, fr: v === null ? null : v / Math.sqrt((9.81 * A) / T) });
  }
  return { A, P, R: rh, rows: out };
}
// Titik stakeout rencana: as, tepi dasar, dan tepi atas dalam kiri/kanan
export function stakePoints(axis, d, stas) {
  const H = d.h + d.w, out = [];
  for (const sta of stas) {
    const bed = bedAt(d.bed, sta, 'down'); if (!bed || sta < axis[0].s - 1e-6 || sta > axis.at(-1).s + 1e-6) continue;
    const i = d.b / 2, t = i + d.m * H;
    for (const [tag, off, z] of [['AS', 0, bed.z], ...(i > 0 ? [['DKI', -i, bed.z], ['DKA', i, bed.z]] : []), ['TKI', -t, bed.z + H], ['TKA', t, bed.z + H]]) out.push({ name: `${staText(sta)} ${tag}`, code: `RENCANA_${tag}`, z, ...fromStaOff(axis, sta, off) });
  }
  return out;
}

// ---------- DXF R12 ----------
export function canalDxf(name, vol, d, VE = 10) {
  const out = [], g = (...a) => { for (let i = 0; i < a.length; i += 2) out.push(String(a[i]), String(a[i + 1])); };
  const txt = (s) => String(s).replace(/[^\x20-\x7e]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`), n = (v) => v.toFixed(4);
  const layers = { 0: 7, TANAH_ASLI: 30, RENCANA: 5, TANGGUL: 3, GRID: 8, TEKS: 7 };
  g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, 1, 0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, '0.0', 0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, Object.keys(layers).length);
  for (const [l, c] of Object.entries(layers)) g(0, 'LAYER', 2, l, 70, 0, 62, c, 6, 'CONTINUOUS');
  g(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const line = (l, x1, y1, x2, y2) => g(0, 'LINE', 8, l, 10, n(x1), 20, n(y1), 30, '0.0', 11, n(x2), 21, n(y2), 31, '0.0');
  const text = (x, y, h, s, rot = 0) => g(0, 'TEXT', 8, 'TEKS', 10, n(x), 20, n(y), 30, '0.0', 40, h, 1, txt(s), 50, rot);
  const poly = (l, pts) => { if (pts.length < 2) return; g(0, 'POLYLINE', 8, l, 66, 1, 10, '0.0', 20, '0.0', 30, '0.0', 70, 0); for (const [x, y] of pts) g(0, 'VERTEX', 8, l, 10, n(x), 20, n(y), 30, '0.0'); g(0, 'SEQEND', 8, l); };
  const rows = vol.rows.filter((r) => r.ground), H = d.h + d.w;
  const axisZ = (r) => groundAt(r.ground, 0), zs = [...rows.map(axisZ), ...d.bed.flatMap((b) => [b.z, b.z + H])], datum = Math.floor(Math.min(...zs)) - 1, Y = (z) => (z - datum) * VE;
  text(0, Y(Math.max(...zs)) + 12, 4, `POTONGAN MEMANJANG ${name} (vertikal ${VE}x, datum ${datum.toFixed(2)})`);
  poly('TANAH_ASLI', rows.map((r) => [r.sta, Y(axisZ(r))]));
  poly('RENCANA', d.bed.map((b) => [b.sta, Y(b.z)])); poly('TANGGUL', d.bed.map((b) => [b.sta, Y(b.z + H)]));
  const lab = ['STA', 'TANAH ASLI', 'DASAR RENCANA', 'TANGGUL RENCANA'], x0 = Math.min(d.bed[0].sta, rows[0]?.sta ?? 0) - 45;
  lab.forEach((s, i) => text(x0, -8 - i * 16, 2.5, s));
  for (const r of rows) {
    line('GRID', r.sta, 0, r.sta, Y(axisZ(r)));
    [staText(r.sta), axisZ(r).toFixed(3), r.err ? '-' : r.bed.toFixed(3), r.err ? '-' : r.top.toFixed(3)].forEach((s, i) => text(r.sta + 1, -14 - i * 16, 2, s, 90));
  }
  // Penampang melintang skala 1:1, tiga kolom di bawah potongan memanjang
  const wide = Math.max(10, ...rows.flatMap((r) => [...r.ground, ...(r.line || [])].map((p) => Math.abs(p.off)))) * 2 + 10; let top = -100;
  for (let i = 0; i < rows.length; i += 3) {
    const set = rows.slice(i, i + 3), zz = set.map((r) => [...r.ground, ...(r.line || [])].map((p) => p.z)), hgt = Math.max(...zz.map((z) => Math.max(...z) - Math.min(...z)));
    set.forEach((r, k) => {
      const cx = wide * (k + 0.5), lo = Math.min(...zz[k]), y = (z) => top - hgt - 4 + (z - lo);
      text(cx - 6, top, 0.6, `STA ${staText(r.sta)}${r.err ? '' : `  Galian ${r.cut.toFixed(3)} m2  Timbunan ${r.fill.toFixed(3)} m2`}`);
      poly('TANAH_ASLI', r.ground.map((p) => [cx + p.off, y(p.z)])); if (r.line) poly('RENCANA', r.line.map((p) => [cx + p.off, y(p.z)]));
      line('GRID', cx, y(lo) - 0.5, cx, y(Math.max(...zz[k])) + 0.5);
    });
    top -= hgt + 10;
  }
  g(0, 'ENDSEC', 0, 'EOF'); return `${out.join('\r\n')}\r\n`;
}
