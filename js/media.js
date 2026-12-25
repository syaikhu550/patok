// Pembuat berkas biner tanpa pustaka luar: EXIF, ZIP, dan PDF.
const enc = new TextEncoder();
export function concat(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const pad = (n, w = 2) => String(n).padStart(w, '0');

// ---------- EXIF ----------
// Sisipkan waktu, keterangan, dan posisi GPS ke JPEG. m: {t, lat, lon, h, acc, heading, text}
export function addExif(jpeg, m) {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('Foto bukan JPEG');
  const ascii = (s) => { const b = enc.encode(String(s).normalize('NFKD').replace(/[^\x20-\x7e]/g, '') + '\0'); return { type: 2, count: b.length, bytes: b }; };
  const u8 = (...v) => ({ type: 1, count: v.length, bytes: Uint8Array.from(v) });
  const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v); return { type: 4, count: 1, bytes: b }; };
  const rat = (...v) => {
    const b = new Uint8Array(v.length * 8), d = new DataView(b.buffer);
    v.forEach(([a, c], i) => { d.setUint32(i * 8, a); d.setUint32(i * 8 + 4, c); });
    return { type: 5, count: v.length, bytes: b };
  };
  const dms = (v) => { // bulatkan di satuan 1/10000 detik supaya tidak muncul 60"
    const s = Math.round(Math.abs(v) * 36e6);
    return rat([Math.floor(s / 36e6), 1], [Math.floor((s % 36e6) / 6e5), 1], [s % 6e5, 10000]);
  };
  const d = new Date(m.t);
  const local = `${d.getFullYear()}:${pad(d.getMonth() + 1)}:${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const off = -d.getTimezoneOffset(), zone = `${off < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  const exif = [[0x9003, ascii(local)], [0x9011, ascii(zone)]];
  const gps = Number.isFinite(m.lat) ? [
    [0, u8(2, 3, 0, 0)], [1, ascii(m.lat < 0 ? 'S' : 'N')], [2, dms(m.lat)], [3, ascii(m.lon < 0 ? 'W' : 'E')], [4, dms(m.lon)],
    ...(Number.isFinite(m.h) ? [[5, u8(m.h < 0 ? 1 : 0)], [6, rat([Math.round(Math.abs(m.h) * 100), 100])]] : []),
    [7, rat([d.getUTCHours(), 1], [d.getUTCMinutes(), 1], [d.getUTCSeconds(), 1])],
    ...(Number.isFinite(m.heading) ? [[16, ascii('M')], [17, rat([Math.round(m.heading * 10), 10])]] : []),
    [18, ascii('WGS-84')], [29, ascii(`${d.getUTCFullYear()}:${pad(d.getUTCMonth() + 1)}:${pad(d.getUTCDate())}`)],
    ...(Number.isFinite(m.acc) ? [[31, rat([Math.round(m.acc * 100), 100])]] : []),
  ] : null;
  const size = (ifd) => 6 + ifd.length * 12 + ifd.reduce((s, [, v]) => s + (v.bytes.length > 4 ? v.bytes.length + (v.bytes.length % 2) : 0), 0);
  const ifd0 = [[0x010e, ascii(m.text || 'Patok')], [0x0131, ascii('Patok')], [0x0132, ascii(local)], [0x8769, u32(0)], ...(gps ? [[0x8825, u32(0)]] : [])];
  const exifAt = 8 + size(ifd0), gpsAt = exifAt + size(exif);
  ifd0[3][1] = u32(exifAt); if (gps) ifd0[4][1] = u32(gpsAt);
  const write = (ifd, at) => {
    const b = new Uint8Array(size(ifd)), v = new DataView(b.buffer);
    let data = 6 + ifd.length * 12;
    v.setUint16(0, ifd.length);
    ifd.forEach(([tag, x], i) => {
      const o = 2 + i * 12;
      v.setUint16(o, tag); v.setUint16(o + 2, x.type); v.setUint32(o + 4, x.count);
      if (x.bytes.length <= 4) b.set(x.bytes, o + 8);
      else { v.setUint32(o + 8, at + data); b.set(x.bytes, data); data += x.bytes.length + (x.bytes.length % 2); }
    });
    return b;
  };
  const tiff = concat([Uint8Array.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8]), write(ifd0, 8), write(exif, exifAt), ...(gps ? [write(gps, gpsAt)] : [])]);
  const len = tiff.length + 8;
  return concat([jpeg.subarray(0, 2), Uint8Array.from([0xff, 0xe1, len >> 8, len & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]), tiff, jpeg.subarray(2)]);
}

// Waktu pengambilan dari EXIF kamera (jam setempat), atau null
export function exifTime(b) {
  try {
    if (b[0] !== 0xff || b[1] !== 0xd8) return null; const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let o = 2;
    while (o + 10 < b.length && b[o] === 0xff) {
      const len = v.getUint16(o + 2);
      if (b[o + 1] === 0xe1 && v.getUint32(o + 4) === 0x45786966) {
        const T = o + 10, le = v.getUint16(T) === 0x4949, u16 = (p) => v.getUint16(p, le), u32 = (p) => v.getUint32(p, le);
        const find = (at, tag) => { const n = u16(T + at); for (let i = 0; i < n; i++) { const e = T + at + 2 + i * 12; if (u16(e) === tag) return e; } return 0; };
        const ifd = u32(T + 4), sub = find(ifd, 0x8769), e = (sub && find(u32(sub + 8), 0x9003)) || find(ifd, 0x0132); if (!e) return null;
        const at = T + u32(e + 8), m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(String.fromCharCode(...b.subarray(at, at + 19))); if (!m) return null;
        const t = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime(); return t > 9466848e5 && t < Date.now() + 864e5 ? t : null;
      }
      if (b[o + 1] === 0xda) return null; o += 2 + len;
    }
  } catch { /* EXIF rusak */ }
  return null;
}

// ---------- ZIP ----------
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };

// files: [{name, bytes}] tanpa kompresi (JPEG sudah terkompresi)
export function zip(files) {
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const body = [], dir = []; let at = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.bytes);
    const head = (central) => {
      const b = new Uint8Array(central ? 46 : 30), v = new DataView(b.buffer), s = central ? 2 : 0;
      v.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
      if (central) v.setUint16(4, 20, true);
      v.setUint16(4 + s, 20, true); v.setUint16(6 + s, 0x0800, true); // nama UTF-8
      v.setUint16(10 + s, time, true); v.setUint16(12 + s, date, true); v.setUint32(14 + s, crc, true);
      v.setUint32(18 + s, f.bytes.length, true); v.setUint32(22 + s, f.bytes.length, true); v.setUint16(26 + s, name.length, true);
      if (central) v.setUint32(42, at, true);
      return b;
    };
    dir.push(head(true), name); body.push(head(false), name, f.bytes);
    at += 30 + name.length + f.bytes.length;
  }
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true);
  v.setUint32(12, dir.reduce((s, x) => s + x.length, 0), true); v.setUint32(16, at, true);
  return concat([...body, ...dir, end]);
}

export async function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), out = new Map();
  let e = bytes.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Berkas ZIP rusak atau tidak lengkap');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Berkas ZIP rusak');
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl));
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    let data = bytes.slice(from, from + size);
    if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if (method !== 0) throw new Error('Jenis kompresi ZIP tidak didukung');
    if (crc32(data) !== v.getUint32(p + 16, true)) throw new Error(`${name} di dalam ZIP rusak`);
    out.set(name, data);
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

// ---------- PDF ----------
const REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
const WIN = { '–': 150, '—': 151, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '…': 133, '€': 128 };
const code = (c) => WIN[c] ?? (c.charCodeAt(0) >= 32 && c.charCodeAt(0) < 256 && !(c >= '\x7f' && c < '\xa0') ? c.charCodeAt(0) : 63);

// Halaman A4; satuan point, titik asal di kiri atas.
export class Pdf {
  W = 595; H = 842; pages = []; images = [];
  addPage() { this.pages.push({ ops: [], imgs: [] }); return this; }
  get page() { return this.pages.at(-1); }
  width(s, size, bold) { let w = 0; for (const c of String(s)) w += (bold ? BOLD : REG)[code(c) - 32] ?? 556; return (w * size) / 1000; }
  wrap(s, w, size, bold) {
    const out = [];
    for (const para of String(s).split(/\r?\n/)) {
      let line = '';
      for (let word of para.split(/\s+/)) {
        while (this.width(word, size, bold) > w && word.length > 1) { // pecah kata yang terlalu panjang
          let k = word.length; while (k > 1 && this.width(word.slice(0, k), size, bold) > w) k--;
          if (line) { out.push(line); line = ''; }
          out.push(word.slice(0, k)); word = word.slice(k);
        }
        const next = line ? `${line} ${word}` : word;
        if (line && this.width(next, size, bold) > w) { out.push(line); line = word; } else line = next;
      }
      out.push(line);
    }
    return out;
  }
  text(x, y, s, { size = 10, bold = false, color = [0.08, 0.13, 0.1] } = {}) {
    const hex = [...String(s)].map((c) => code(c).toString(16).padStart(2, '0')).join('');
    this.page.ops.push(`BT ${color.join(' ')} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${(this.H - y).toFixed(2)} Td <${hex}> Tj ET`);
  }
  rect(x, y, w, h, color) { this.page.ops.push(`${color.join(' ')} rg ${x} ${(this.H - y - h).toFixed(2)} ${w} ${h} re f`); }
  line(x1, y1, x2, y2, color = [0.75, 0.8, 0.77]) { this.page.ops.push(`${color.join(' ')} RG 0.7 w ${x1} ${(this.H - y1).toFixed(2)} m ${x2} ${(this.H - y2).toFixed(2)} l S`); }
  image(jpeg, pw, ph, x, y, w, h) {
    const i = this.images.push({ jpeg, pw, ph }) - 1; this.page.imgs.push(i);
    this.page.ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(this.H - y - h).toFixed(2)} cm /I${i} Do Q`);
  }
  output(title = 'Patok') {
    const parts = [], offs = []; let len = 0;
    const put = (b) => { b = typeof b === 'string' ? enc.encode(b) : b; parts.push(b); len += b.length; };
    const obj = (n, ...body) => { offs[n] = len; put(`${n} 0 obj\n`); body.forEach(put); put('\nendobj\n'); };
    const n = this.pages.length, m = this.images.length, img = (i) => 6 + i, pg = (i) => 6 + m + i * 2;
    put('%PDF-1.4\n'); put(Uint8Array.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 10]));
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${n} /Kids [${this.pages.map((_, i) => `${pg(i)} 0 R`).join(' ')}] >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    obj(5, `<< /Title <${[...title].map((c) => code(c).toString(16).padStart(2, '0')).join('')}> /Producer (Patok) >>`);
    this.images.forEach((x, i) => obj(img(i), `<< /Type /XObject /Subtype /Image /Width ${x.pw} /Height ${x.ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${x.jpeg.length} >>\nstream\n`, x.jpeg, '\nendstream'));
    this.pages.forEach((p, i) => {
      obj(pg(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.W} ${this.H}] /Contents ${pg(i) + 1} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${p.imgs.map((k) => `/I${k} ${img(k)} 0 R`).join(' ')} >> >> >>`);
      const s = p.ops.join('\n'); obj(pg(i) + 1, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
    });
    const xref = len, total = 6 + m + n * 2;
    put(`xref\n0 ${total}\n0000000000 65535 f \n${offs.slice(1).map((o) => `${pad(o, 10)} 00000 n \n`).join('')}trailer\n<< /Size ${total} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return concat(parts);
  }
}
