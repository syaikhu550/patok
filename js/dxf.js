// Pembaca, penggambar, dan pencari titik snap untuk DXF ASCII.
// Hasil: prims berisi pts [x,y,z, x,y,z, …] dalam meter.
const RAD = Math.PI / 180;
export const UNITS = { 1: ['inci', 0.0254], 2: ['kaki', 0.3048], 4: ['mm', 0.001], 5: ['cm', 0.01], 6: ['m', 1], 7: ['km', 1000] };
const MAX_PRIMS = 500000;

export function decodeDxf(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  if (head.startsWith('AutoCAD Binary DXF')) throw new Error('DXF biner belum didukung. Simpan ulang sebagai DXF ASCII.');
  if (/^AC10\d\d/.test(head)) throw new Error('Ini berkas DWG. Simpan sebagai DXF ASCII dari program CAD Anda.');
  if (!/^\s*(0|999)\s*\r?\n/.test(head.replace(/^ï»¿/, ''))) throw new Error('Berkas DXF tidak terbaca');
  const ver = /\$ACADVER\s+1\s+AC(\d+)/.exec(head)?.[1], cp = /\$DWGCODEPAGE\s+3\s+ANSI_(\d+)/i.exec(head)?.[1];
  let enc = 'utf-8';
  if (!ver || +ver < 1021) { try { enc = new TextDecoder(`windows-${cp || 1252}`).encoding; } catch { enc = 'windows-1252'; } }
  return new TextDecoder(enc).decode(bytes).replace(/^\ufeff/, '');
}

function* pairs(text) {
  let i = 0; const n = text.length;
  const line = () => { let e = text.indexOf('\n', i); if (e < 0) e = n; const s = text.slice(i, text.charCodeAt(e - 1) === 13 ? e - 1 : e); i = e + 1; return s; };
  while (i < n) { const c = line(); if (i > n && !c.trim()) return; const code = parseInt(c, 10); const v = line(); if (Number.isNaN(code)) { if (!c.trim()) continue; throw new Error('Struktur DXF rusak'); } yield [code, v]; }
}

const plain = (s) => s.replace(/\\U\+([0-9A-F]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/%%d/gi, '°').replace(/%%c/gi, 'Ø').replace(/%%p/gi, '±').replace(/%%[uo]/gi, '');
const mtext = (s) => plain(s).replace(/\\\\/g, '\u0001').replace(/\\P/g, '\n').replace(/\\~/g, ' ').replace(/\\S([^;]*?)[\^#]([^;]*);/g, '$1/$2').replace(/\\S([^;]*);/g, '$1').replace(/\\[ACFHQTWfp][^;\\{}]*;/g, '').replace(/\\[LlOoKkNX]/g, '').replace(/[{}]/g, '').replace(/\u0001/g, '\\');

function aci(i) {
  const fix = { 1: '#f00', 2: '#ff0', 3: '#0f0', 4: '#0ff', 5: '#00f', 6: '#f0f', 7: '#000', 8: '#666', 9: '#999' };
  if (fix[i]) return fix[i];
  if (i >= 250) { const g = Math.round(51 + (i - 250) * 40.8); return `rgb(${g},${g},${g})`; }
  if (i < 10) return '#000';
  const h = (Math.floor(i / 10) - 1) * 15, v = [1, 0.65, 0.5, 0.3, 0.15][Math.floor((i % 10) / 2)], s = i % 2 ? 0.5 : 1;
  const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return `rgb(${f(5)},${f(3)},${f(1)})`;
}
// Latar penampil terang: warna yang terlalu cerah digelapkan agar terbaca di luar ruangan
function readable(css) {
  let c = css.startsWith('#') ? [...css.slice(1)].map((x) => parseInt(x + x, 16)) : css.match(/\d+/g).map(Number);
  const lum = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255;
  if (lum > 0.45) c = c.map((x) => Math.round((x * 0.45) / lum));
  return `rgb(${c.join(',')})`;
}

export function parseDxf(text, unitCode) {
  const layers = new Map(), blocks = new Map(), ents = [], header = {}, skipped = {};
  const layerOf = (n) => { if (!layers.has(n)) layers.set(n, { name: n, color: 7, off: false, count: 0 }); return layers.get(n); };
  let section = '', cur = null, block = null, hv = null, poly = null, sawEnd = false;
  const flush = () => {
    if (!cur) return;
    const e = cur; cur = null;
    if (section === 'TABLES') {
      if (e.type === 'LAYER' && e.s[2] !== undefined) { const c = +(e.s[62] ?? 7), l = layerOf(e.s[2]); l.color = Math.abs(c) || 7; l.off = c < 0 || (+(e.s[70] ?? 0) & 1) === 1; if (e.s[420]) l.rgb = +e.s[420]; }
      return;
    }
    if (section !== 'ENTITIES' && section !== 'BLOCKS') return;
    if (e.type === 'BLOCK') { block = { x: +(e.s[10] ?? 0), y: +(e.s[20] ?? 0), z: +(e.s[30] ?? 0), ents: [] }; blocks.set((e.s[2] ?? '').toUpperCase(), block); return; }
    if (e.type === 'ENDBLK') { block = null; poly = null; return; }
    if (e.type === 'SEQEND') { poly = null; return; }
    if ((e.type === 'VERTEX' || e.type === 'ATTRIB') && poly) { poly.kids.push(e); return; }
    if (section === 'BLOCKS' && !block) return;
    if (+(e.s[67] ?? 0) === 1 && !block) return; // paper space
    if (+(e.s[60] ?? 0) === 1) return;
    poly = null;
    if (e.type === 'POLYLINE' || (e.type === 'INSERT' && +(e.s[66] ?? 0) === 1)) { e.kids = []; poly = e; }
    (block ? block.ents : ents).push(e);
  };
  for (const [c, v] of pairs(text)) {
    if (c === 0) {
      flush(); const t = v.trim();
      if (t === 'SECTION') { section = '?'; } else if (t === 'ENDSEC') section = '';
      else if (t === 'EOF') { sawEnd = true; break; } else if (section !== '?') cur = { type: t, s: {}, a: [] };
    } else if (section === '?' && c === 2) section = v.trim();
    else if (section === 'HEADER') { if (c === 9) hv = v.trim(); else if (hv === '$INSUNITS' && c === 70) header.units = parseInt(v, 10); }
    else if (cur) {
      // s: nilai pertama tiap kode; a: semua pasangan (hanya tipe yang membutuhkannya)
      if (cur.s[c] === undefined) cur.s[c] = c === 1 || c === 3 ? v : v.trim();
      if (cur.type === 'LWPOLYLINE' || cur.type === 'SPLINE' || cur.type === 'MTEXT' || cur.type === 'LEADER') cur.a.push([c, v]);
    }
  }
  flush();
  const code = unitCode ?? (UNITS[header.units] ? header.units : 6), U = UNITS[code][1];

  const prims = []; let full = false;
  const T0 = { a: U, b: 0, c: 0, d: U, e: 0, f: 0, zs: U, z: 0 };
  const mul = (t, m) => ({ a: t.a * m.a + t.c * m.b, b: t.b * m.a + t.d * m.b, c: t.a * m.c + t.c * m.d, d: t.b * m.c + t.d * m.d, e: t.a * m.e + t.c * m.f + t.e, f: t.b * m.e + t.d * m.f + t.f, zs: t.zs * m.zs, z: t.z + t.zs * m.z });
  const FLIP = { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0, zs: -1, z: 0 };

  function emit(ctx, t, raw, o = {}) {
    if (prims.length >= MAX_PRIMS) { full = true; return; }
    const pts = new Float64Array(raw.length * 3), box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < raw.length; i++) {
      const [x, y, z = 0] = raw[i], X = t.a * x + t.c * y + t.e, Y = t.b * x + t.d * y + t.f;
      if (!Number.isFinite(X) || !Number.isFinite(Y)) return;
      pts.set([X, Y, t.z + t.zs * z], i * 3);
      if (X < box[0]) box[0] = X; if (Y < box[1]) box[1] = Y; if (X > box[2]) box[2] = X; if (Y > box[3]) box[3] = Y;
    }
    if (!raw.length) return;
    let center = null;
    if (o.center) { const [x, y, z = 0] = o.center; center = [t.a * x + t.c * y + t.e, t.b * x + t.d * y + t.f, t.z + t.zs * z]; }
    layerOf(ctx.layer).count++;
    prims.push({ kind: o.kind || 'path', layer: ctx.layer, color: ctx.color, pts, box, closed: !!o.closed, soft: o.soft || null, center, text: o.text, ax: o.ax || 0, ay: o.ay || 0 });
  }
  const arc = (cx, cy, z, r, a0, sweep) => { const n = Math.max(2, Math.ceil(Math.abs(sweep) / (4 * RAD))), out = []; for (let i = 0; i <= n; i++) { const a = a0 + (sweep * i) / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a), z]); } return out; };
  const softMid = (n) => { const s = new Uint8Array(n).fill(1); s[0] = s[n - 1] = 0; return s; };
  function bulged(vs, closed) { // vs: [x,y,z,bulge]
    const pts = [], soft = []; let any = false;
    vs.forEach((v, i) => {
      pts.push(v); soft.push(0);
      const w = vs[i + 1] || (closed ? vs[0] : null);
      if (!w || !v[3]) return;
      const th = 4 * Math.atan(v[3]), dx = w[0] - v[0], dy = w[1] - v[1], ch = Math.hypot(dx, dy);
      if (!ch) return;
      const k = (1 - v[3] ** 2) / (4 * v[3]), cx = (v[0] + w[0]) / 2 - dy * k, cy = (v[1] + w[1]) / 2 + dx * k;
      const p = arc(cx, cy, v[2], Math.hypot(v[0] - cx, v[1] - cy), Math.atan2(v[1] - cy, v[0] - cx), th).slice(1, -1);
      pts.push(...p); soft.push(...p.map(() => 1)); any = true;
    });
    return { pts, soft: any ? Uint8Array.from(soft) : null };
  }
  function spline(e) {
    const deg = +(e.s[71] ?? 3), knots = [], ctrl = [], fit = [], w = [];
    for (const [c, v] of e.a) {
      if (c === 40) knots.push(+v); else if (c === 41) w.push(+v);
      else if (c === 10) ctrl.push([+v, 0, 0]); else if (c === 20 && ctrl.length) ctrl.at(-1)[1] = +v; else if (c === 30 && ctrl.length) ctrl.at(-1)[2] = +v;
      else if (c === 11) fit.push([+v, 0, 0]); else if (c === 21 && fit.length) fit.at(-1)[1] = +v; else if (c === 31 && fit.length) fit.at(-1)[2] = +v;
    }
    if (knots.length !== ctrl.length + deg + 1 || ctrl.length <= deg) return fit.length > 1 ? fit : ctrl;
    const out = [], lo = knots[deg], hi = knots[ctrl.length], n = Math.min(400, Math.max(16, ctrl.length * 8));
    for (let i = 0; i <= n; i++) {
      const u = lo + ((hi - lo) * i) / n; let k = deg; while (k < ctrl.length - 1 && u >= knots[k + 1]) k++;
      const d = []; for (let j = 0; j <= deg; j++) { const p = ctrl[k - deg + j], q = w[k - deg + j] ?? 1; d.push([p[0] * q, p[1] * q, p[2] * q, q]); }
      for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) { const q = knots[j + 1 + k - r] - knots[j + k - deg], al = q ? (u - knots[j + k - deg]) / q : 0; d[j] = d[j].map((x, m) => (1 - al) * d[j - 1][m] + al * x); }
      const p = d[deg]; out.push([p[0] / p[3], p[1] / p[3], p[2] / p[3]]);
    }
    return out;
  }
  // Teks disimpan sebagai titik dasar + titik setinggi huruf, supaya ukuran dan putaran ikut transformasi
  function label(ctx, t, x, y, z, h, rot, s, ax, ay) { if (s.trim() && h > 0) emit(ctx, t, [[x, y, z], [x - h * Math.sin(rot), y + h * Math.cos(rot), z]], { kind: 'text', text: s, ax, ay }); }

  function walk(list, t, parent, depth) {
    for (const e of list) {
      if (full) return;
      const s = e.s, f = (c, d = 0) => { const v = parseFloat(s[c]); return Number.isFinite(v) ? v : d; };
      const own = s[8] ?? '0', layer = own === '0' && parent ? parent.layer : own, L = layerOf(layer), ci = s[62] === undefined ? 256 : +s[62];
      const color = s[420] !== undefined ? readable(`rgb(${(+s[420] >> 16) & 255},${(+s[420] >> 8) & 255},${+s[420] & 255})`) : ci === 0 && parent ? parent.color : ci === 256 || ci === 0 ? null : readable(aci(ci));
      const ctx = { layer, color }; let m = t;
      if (f(230, 1) < -0.99 && !['LINE', 'POINT', 'SPLINE', '3DFACE', 'ELLIPSE', 'MTEXT', 'LEADER', 'DIMENSION'].includes(e.type)) m = mul(t, FLIP);
      switch (e.type) {
        case 'LINE': emit(ctx, m, [[f(10), f(20), f(30)], [f(11), f(21), f(31)]]); break;
        case 'POINT': emit(ctx, m, [[f(10), f(20), f(30)]], { kind: 'point' }); break;
        case 'CIRCLE': { const c = [f(10), f(20), f(30)], p = arc(...c, f(40), 0, 2 * Math.PI); p.pop(); emit(ctx, m, p, { closed: true, soft: new Uint8Array(p.length).fill(1), center: c }); break; }
        case 'ARC': { const c = [f(10), f(20), f(30)], a = f(50) * RAD; let sw = f(51) * RAD - a; while (sw <= 0) sw += 2 * Math.PI; const p = arc(...c, f(40), a, sw); emit(ctx, m, p, { soft: softMid(p.length), center: c }); break; }
        case 'ELLIPSE': {
          const c = [f(10), f(20), f(30)], ax = f(11), ay = f(21), r = f(40, 1) * (f(230, 1) < 0 ? -1 : 1), a = f(41); let sw = f(42, 2 * Math.PI) - a; while (sw <= 0) sw += 2 * Math.PI;
          const n = Math.max(8, Math.ceil(sw / (4 * RAD))), p = Array.from({ length: n + 1 }, (_, i) => { const q = a + (sw * i) / n; return [c[0] + ax * Math.cos(q) - ay * r * Math.sin(q), c[1] + ay * Math.cos(q) + ax * r * Math.sin(q), c[2]]; });
          emit(ctx, m, p, { soft: softMid(p.length), center: c }); break;
        }
        case 'SPLINE': { const p = spline(e); if (p.length > 1) emit(ctx, m, p, { soft: softMid(p.length) }); break; }
        case 'LWPOLYLINE': {
          const vs = []; for (const [c, v] of e.a) { if (c === 10) vs.push([+v, 0, f(38), 0]); else if (vs.length && c === 20) vs.at(-1)[1] = +v; else if (vs.length && c === 42) vs.at(-1)[3] = +v; }
          const cl = (f(70) & 1) === 1, b = bulged(vs, cl); emit(ctx, m, b.pts, { closed: cl, soft: b.soft }); break;
        }
        case 'POLYLINE': {
          const fl = f(70), g = (k, c) => parseFloat(k.s[c] ?? 0) || 0, V = e.kids.filter((k) => k.type === 'VERTEX');
          if (fl & 64) { // polyface
            const pos = V.filter((k) => g(k, 70) & 64).map((k) => [g(k, 10), g(k, 20), g(k, 30)]);
            for (const k of V) if ((g(k, 70) & 128) && !(g(k, 70) & 64)) { const p = [71, 72, 73, 74].map((c) => pos[Math.abs(g(k, c)) - 1]).filter(Boolean); if (p.length > 1) emit(ctx, m, p, { closed: true }); }
          } else if (fl & 16) skipped['POLYLINE mesh'] = (skipped['POLYLINE mesh'] || 0) + 1;
          else { const vs = V.filter((k) => !(g(k, 70) & 16)).map((k) => [g(k, 10), g(k, 20), fl & 8 ? g(k, 30) : f(30), g(k, 42)]), cl = (fl & 1) === 1, b = bulged(vs, cl); emit(ctx, m, b.pts, { closed: cl, soft: b.soft }); }
          break;
        }
        case 'SOLID': case 'TRACE': case '3DFACE': {
          const p = [0, 1, 2, 3].filter((i) => s[10 + i] !== undefined).map((i) => [f(10 + i), f(20 + i), f(30 + i)]);
          emit(ctx, m, e.type === '3DFACE' || p.length < 4 ? p : [p[0], p[1], p[3], p[2]], { closed: true }); break;
        }
        case 'LEADER': { const p = []; for (const [c, v] of e.a) { if (c === 10) p.push([+v, 0, 0]); else if (p.length && c === 20) p.at(-1)[1] = +v; } if (p.length > 1) emit(ctx, m, p); break; }
        case 'TEXT': case 'ATTRIB': {
          if (e.type === 'ATTRIB' && f(70) & 1) break;
          const ha = f(72), va = f(e.type === 'ATTRIB' ? 74 : 73), al = (ha || va) && s[11] !== undefined && ha !== 3 && ha !== 5;
          label(ctx, m, al ? f(11) : f(10), al ? f(21) : f(20), f(30), f(40), f(50) * RAD, plain(s[1] ?? ''), al ? [0, 0.5, 1, 0, 0.5][ha] : 0, al ? (ha === 4 ? 0.5 : [0, 0, 0.5, 1][va]) : 0); break;
        }
        case 'MTEXT': {
          const raw = e.a.filter(([c]) => c === 3 || c === 1).map(([, v]) => v).join(''), rot = s[11] !== undefined ? Math.atan2(f(21), f(11)) : f(50) * RAD, at = f(71, 1) - 1;
          label(ctx, m, f(10), f(20), f(30), f(40), rot, mtext(raw), [0, 0.5, 1][at % 3], [1, 0.5, 0][Math.floor(at / 3)]); break;
        }
        case 'INSERT': case 'DIMENSION': {
          const b = blocks.get((s[2] ?? '').toUpperCase());
          if (b && depth < 16) {
            if (e.type === 'DIMENSION') { walk(b.ents, m, ctx, depth + 1); break; }
            const r = f(50) * RAD, sx = f(41, 1), sy = f(42, 1), cs = Math.cos(r), sn = Math.sin(r), nc = Math.max(1, f(70, 1)), nr = Math.max(1, f(71, 1));
            for (let i = 0; i < nc && !full; i++) for (let j = 0; j < nr && !full; j++) {
              const ox = i * f(44), oy = j * f(45), M = { a: cs * sx, b: sn * sx, c: -sn * sy, d: cs * sy, e: f(10) + cs * ox - sn * oy, f: f(20) + sn * ox + cs * oy, zs: f(43, 1), z: f(30) };
              walk(b.ents, mul(mul(m, M), { a: 1, b: 0, c: 0, d: 1, e: -b.x, f: -b.y, zs: 1, z: -b.z }), ctx, depth + 1);
            }
          }
          if (e.kids) walk(e.kids, t, ctx, depth + 1);
          break;
        }
        case 'ATTDEF': case 'VIEWPORT': case 'SEQEND': break;
        default: skipped[e.type] = (skipped[e.type] || 0) + 1;
      }
    }
  }
  walk(ents, T0, null, 0);
  for (const l of layers.values()) l.css = readable(l.rgb !== undefined ? `rgb(${(l.rgb >> 16) & 255},${(l.rgb >> 8) & 255},${l.rgb & 255})` : aci(l.color));
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of prims) { box[0] = Math.min(box[0], p.box[0]); box[1] = Math.min(box[1], p.box[1]); box[2] = Math.max(box[2], p.box[2]); box[3] = Math.max(box[3], p.box[3]); }
  if (!prims.length) throw new Error(sawEnd ? 'Tidak ada objek yang bisa ditampilkan di model space' : 'Berkas DXF kosong atau terpotong');
  return { prims, layers: [...layers.values()].filter((l) => l.count).sort((a, b) => a.name.localeCompare(b.name)), box, unit: code, skipped, full, cut: !sawEnd };
}

// ---------- Gambar ----------
// layar = x*sx + ox, y*sy + oy. Kunci k: 'pts' (gambar) atau 'map' (Mercator untuk peta).
export function render(g, dxf, hidden, v, W, H, k = 'pts') {
  const boxK = k === 'pts' ? 'box' : 'mbox'; let last = null; const texts = [];
  g.lineWidth = 1.3; g.lineJoin = 'round';
  const css = new Map(dxf.layers.map((l) => [l.name, l.css]));
  const end = () => { if (last) { g.strokeStyle = last; g.stroke(); } };
  g.beginPath();
  for (const p of dxf.prims) {
    const a = p[k], b = p[boxK]; if (!a || hidden.has(p.layer)) continue;
    const x0 = b[0] * v.sx + v.ox, x1 = b[2] * v.sx + v.ox, ya = b[1] * v.sy + v.oy, yb = b[3] * v.sy + v.oy;
    if (p.kind === 'text') { if (x1 > -400 && x0 < W + 400 && Math.max(ya, yb) > -400 && Math.min(ya, yb) < H + 400) texts.push(p); continue; }
    if (x1 < 0 || x0 > W || Math.max(ya, yb) < 0 || Math.min(ya, yb) > H) continue;
    const c = p.color || css.get(p.layer); if (c !== last) { end(); g.beginPath(); last = c; }
    if (p.kind === 'point') { g.moveTo(x0 - 3, ya); g.lineTo(x0 + 3, ya); g.moveTo(x0, ya - 3); g.lineTo(x0, ya + 3); continue; }
    if (x1 - x0 < 0.7 && Math.abs(ya - yb) < 0.7) { g.moveTo(x0, ya); g.lineTo(x0 + 1, ya); continue; }
    g.moveTo(a[0] * v.sx + v.ox, a[1] * v.sy + v.oy);
    for (let i = 3; i < a.length; i += 3) g.lineTo(a[i] * v.sx + v.ox, a[i + 1] * v.sy + v.oy);
    if (p.closed) g.closePath();
  }
  end();
  for (const p of texts) {
    const a = p[k], x = a[0] * v.sx + v.ox, y = a[1] * v.sy + v.oy, dx = a[3] * v.sx + v.ox - x, dy = a[4] * v.sy + v.oy - y, h = Math.hypot(dx, dy);
    if (h < 4 || h > 2000) continue;
    g.save(); g.translate(x, y); g.rotate(Math.atan2(dx, -dy)); g.fillStyle = p.color || css.get(p.layer); g.font = `${h * 1.35}px sans-serif`;
    g.textAlign = ['left', 'center', 'right'][p.ax * 2]; const ls = p.text.split('\n'), lh = h * 1.65, total = (ls.length - 1) * lh + h;
    ls.forEach((s, i) => g.fillText(s, 0, h + i * lh - total * (1 - p.ay)));
    g.restore();
  }
}

// ---------- Snap ----------
// Prioritas: ujung/pusat/titik, lalu tengah, lalu garis terdekat; r dalam meter.
export function snap(dxf, hidden, x, y, r) {
  let best = null; const rank = { ujung: 0, pusat: 0, titik: 0, tengah: 1, garis: 2 };
  const tryIt = (px, py, pz, type, p) => { const d = Math.hypot(px - x, py - y); if (d <= r && (!best || rank[type] < rank[best.type] || (rank[type] === rank[best.type] && d < best.d))) best = { x: px, y: py, z: pz, type, d, layer: p.layer }; };
  for (const p of dxf.prims) {
    if (hidden.has(p.layer)) continue;
    if (p.center) tryIt(...p.center, 'pusat', p);
    const b = p.box; if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) continue;
    const a = p.pts, n = a.length / 3;
    if (p.kind === 'text') { tryIt(a[0], a[1], a[2], 'titik', p); continue; }
    for (let i = 0; i < n; i++) {
      const ax = a[i * 3], ay = a[i * 3 + 1], az = a[i * 3 + 2];
      if (!p.soft?.[i]) tryIt(ax, ay, az, p.kind === 'point' ? 'titik' : 'ujung', p);
      const j = i + 1 < n ? i + 1 : p.closed && n > 2 ? 0 : -1; if (j < 0) continue;
      const dx = a[j * 3] - ax, dy = a[j * 3 + 1] - ay, dz = a[j * 3 + 2] - az, l2 = dx * dx + dy * dy; if (!l2) continue;
      if (!p.soft) tryIt(ax + dx / 2, ay + dy / 2, az + dz / 2, 'tengah', p);
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)); tryIt(ax + t * dx, ay + t * dy, az + t * dz, 'garis', p);
    }
  }
  return best;
}
