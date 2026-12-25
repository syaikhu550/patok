// Pembaca SQLite minimal (hanya baca) untuk MBTiles. Mengambil halaman seperlunya dari Blob,
// jadi berkas berukuran besar tidak perlu dimuat ke memori.
class Sqlite {
  constructor(blob) { this.blob = blob; this.cache = new Map(); }
  async bytes(at, n) { return new Uint8Array(await this.blob.slice(at, at + n).arrayBuffer()); }
  async init() {
    const h = await this.bytes(0, 100);
    if (new TextDecoder().decode(h.subarray(0, 15)) !== 'SQLite format 3') throw new Error('Berkas ini bukan MBTiles');
    const v = new DataView(h.buffer); this.ps = v.getUint16(16) === 1 ? 65536 : v.getUint16(16); this.use = this.ps - h[20];
    this.dec = new TextDecoder(['utf-8', 'utf-8', 'utf-16le', 'utf-16be'][v.getUint32(56)] || 'utf-8');
    this.schema = []; for await (const r of this.scan(1)) this.schema.push({ type: r[0], name: r[1], tbl: r[2], root: r[3], sql: r[4] });
    return this;
  }
  page(n) {
    let p = this.cache.get(n);
    if (p) this.cache.delete(n); // geser ke yang terbaru
    else p = this.bytes((n - 1) * this.ps, this.ps).then((b) => {
      if (b.length < this.ps) throw new Error('Berkas MBTiles terpotong');
      const o = n === 1 ? 100 : 0, v = new DataView(b.buffer), type = b[o], inner = type === 2 || type === 5, count = v.getUint16(o + 3);
      const cells = []; for (let i = 0; i < count; i++) cells.push(v.getUint16(o + (inner ? 12 : 8) + i * 2));
      return { b, v, type, cells, right: inner ? v.getUint32(o + 8) : 0 };
    });
    this.cache.set(n, p); if (this.cache.size > 400) this.cache.delete(this.cache.keys().next().value);
    return p;
  }
  varint(b, o) { let v = 0; for (let i = 0; i < 9; i++) { const c = b[o + i]; if (i === 8) return [v * 256 + c, o + 9]; v = v * 128 + (c & 127); if (c < 128) return [v, o + i + 1]; } }
  // Isi sel; sambungan (overflow) hanya dibaca bila perlu
  async payload(p, o, size, index) {
    const U = this.use, max = index ? Math.floor(((U - 12) * 64) / 255) - 23 : U - 35;
    if (size <= max) return p.b.subarray(o, o + size);
    const min = Math.floor(((U - 12) * 32) / 255) - 23, k = min + ((size - min) % (U - 4)), local = k <= max ? k : min;
    const out = new Uint8Array(size); out.set(p.b.subarray(o, o + local)); let at = local, next = p.v.getUint32(o + local);
    while (next && at < size) { const q = await this.bytes((next - 1) * this.ps, this.ps); const n = Math.min(U - 4, size - at); out.set(q.subarray(4, 4 + n), at); at += n; next = new DataView(q.buffer).getUint32(0); }
    if (at < size) throw new Error('Berkas MBTiles rusak');
    return out;
  }
  record(b) {
    let [hl, o] = this.varint(b, 0), d = hl; const out = [], v = new DataView(b.buffer, b.byteOffset, b.length);
    while (o < hl) {
      let t; [t, o] = this.varint(b, o);
      if (t === 0) out.push(null); else if (t === 8 || t === 9) out.push(t - 8);
      else if (t < 7) { const n = [0, 1, 2, 3, 4, 6, 8][t]; let x = v.getInt8(d); for (let i = 1; i < n; i++) x = x * 256 + b[d + i]; out.push(x); d += n; }
      else if (t === 7) { out.push(v.getFloat64(d)); d += 8; }
      else { const n = (t - 12 - (t & 1)) / 2; out.push(t & 1 ? this.dec.decode(b.subarray(d, d + n)) : b.subarray(d, d + n)); d += n; }
    }
    return out;
  }
  async* scan(root) { // tabel ber-rowid
    const p = await this.page(root);
    if (p.type === 5) { for (const c of p.cells) yield* this.scan(p.v.getUint32(c)); yield* this.scan(p.right); return; }
    if (p.type !== 13) throw new Error('Susunan tabel MBTiles ini belum didukung');
    for (const c of p.cells) { let [n, o] = this.varint(p.b, c), id; [id, o] = this.varint(p.b, o); const r = this.record(await this.payload(p, o, n, false)); r.rowid = id; yield r; }
  }
  async row(root, id) {
    for (let n = root; ;) {
      const p = await this.page(n); let next = p.right;
      for (const c of p.cells) {
        if (p.type === 5) { const [k] = this.varint(p.b, c + 4); if (id <= k) { next = p.v.getUint32(c); break; } } else { let [len, o] = this.varint(p.b, c), k; [k, o] = this.varint(p.b, o); if (k === id) return this.record(await this.payload(p, o, len, false)); }
      }
      if (p.type !== 5) return null; n = next;
    }
  }
  async entry(p, c) { const [n, o] = this.varint(p.b, p.type === 2 ? c + 4 : c); return this.record(await this.payload(p, o, n, true)); }
  // Cari di indeks: entri pertama yang awalannya sama dengan key
  async find(root, key) {
    const enc = new TextEncoder(), cmp = (r) => { for (let i = 0; i < key.length; i++) { let a = r[i], b = key[i]; if (typeof b === 'string') { a = enc.encode(a ?? ''); b = enc.encode(b); for (let j = 0; j < Math.min(a.length, b.length); j++) if (a[j] !== b[j]) return a[j] - b[j]; if (a.length !== b.length) return a.length - b.length; } else if (a !== b) return a - b; } return 0; };
    for (let n = root; ;) {
      const p = await this.page(n); let lo = 0, hi = p.cells.length;
      while (lo < hi) { const m = (lo + hi) >> 1, r = await this.entry(p, p.cells[m]), d = cmp(r); if (d === 0) return r; if (d < 0) lo = m + 1; else hi = m; }
      if (p.type !== 2) return null; n = lo < p.cells.length ? p.v.getUint32(p.cells[lo]) : p.right;
    }
  }
  async edge(root, last) { for (let n = root; ;) { const p = await this.page(n); if (p.type === 2) { n = last ? p.right : p.v.getUint32(p.cells[0]); continue; } if (!p.cells.length) return null; return this.entry(p, p.cells.at(last ? -1 : 0)); } }
}

const columns = (sql) => { const s = sql.slice(sql.indexOf('(') + 1); return s.replace(/\([^()]*\)/g, '').split(',').map((c) => c.trim().split(/\s+/)[0].replace(/["'`[\])]/g, '').toLowerCase()); };

export async function openMbtiles(blob) {
  const db = await new Sqlite(blob).init(), table = (n) => db.schema.find((s) => s.type === 'table' && s.name.toLowerCase() === n);
  const meta = {}, mt = table('metadata'); if (mt) for await (const r of db.scan(mt.root)) meta[r[0]] = r[1];
  if (/pbf|mvt/.test(meta.format || '')) throw new Error('MBTiles vektor belum didukung. Ekspor sebagai MBTiles raster (PNG/JPG).');
  const main = table('tiles') || table('map'); if (!main) throw new Error('Tabel tile tidak ditemukan di berkas ini');
  const cols = columns(main.sql), at = (n) => cols.indexOf(n), KEY = ['zoom_level', 'tile_column', 'tile_row'], pos = KEY.map(at);
  if (pos.some((p) => p < 0)) throw new Error('Kolom tile di berkas ini tidak dikenal');
  // Indeks z/x/y; indeks otomatis dari UNIQUE tidak menyimpan SQL, urutannya z, x, y
  let index = null, order = null;
  for (const s of db.schema.filter((x) => x.type === 'index' && x.tbl === main.name && x.root)) {
    const c = s.sql ? columns(s.sql.slice(s.sql.toLowerCase().indexOf(' on '))) : KEY, o = c.slice(0, 3).map((n) => KEY.indexOf(n)), e = await db.edge(s.root, false);
    if (o.length === 3 && o.every((x) => x >= 0) && e?.length === 4) { index = s.root; order = o; break; }
  }
  let direct = null;
  if (!index) { direct = new Map(); for await (const r of db.scan(main.root)) direct.set(pos.map((p) => r[p]).join('/'), r.rowid); }
  let image = null;
  if (main.name.toLowerCase() === 'map') {
    const t = table('images'); if (!t) throw new Error('Tabel gambar tidak ditemukan'); const c = columns(t.sql); image = { root: t.root, id: c.indexOf('tile_id'), data: c.indexOf('tile_data') };
    for (const s of db.schema.filter((x) => x.type === 'index' && x.tbl === t.name && x.root)) if (!s.sql || columns(s.sql.slice(s.sql.toLowerCase().indexOf(' on ')))[0] === 'tile_id') { image.index = s.root; break; }
    if (!image.index) { image.map = new Map(); for await (const r of db.scan(t.root)) image.map.set(r[image.id], r.rowid); }
  }
  async function tile(z, x, tms) {
    const key = [z, x, tms]; let id;
    if (index) id = (await db.find(index, order.map((o) => key[o])))?.[3]; else id = direct.get(key.join('/'));
    if (id === undefined) return null;
    const r = await db.row(main.root, id); if (!r) return null;
    if (!image) return r[at('tile_data')];
    const k = r[at('tile_id')], im = image.index ? (await db.find(image.index, [k]))?.[1] : image.map.get(k);
    return im === undefined ? null : (await db.row(image.root, im))?.[image.data] ?? null;
  }
  let min = parseInt(meta.minzoom, 10), max = parseInt(meta.maxzoom, 10);
  if (Number.isNaN(min) || Number.isNaN(max)) {
    if (index && order[0] === 0) { min = (await db.edge(index, false))[0]; max = (await db.edge(index, true))[0]; } else { const zs = direct ? [...direct.keys()].map((k) => +k.split('/')[0]) : [0, 22]; min = zs.reduce((a, b) => Math.min(a, b), 30); max = zs.reduce((a, b) => Math.max(a, b), 0); }
  }
  let bounds = (meta.bounds || '').split(',').map(Number); if (bounds.length !== 4 || bounds.some(Number.isNaN)) bounds = null;
  if (!bounds) { // kira-kira dari tile di zoom terbesar
    let b = [Infinity, Infinity, -Infinity, -Infinity], k = 0;
    const add = (z, x, y) => { if (z === max) { b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x + 1), Math.max(b[3], y + 1)]; } };
    if (direct) for (const q of direct.keys()) add(...q.split('/').map(Number)); else for await (const r of db.scan(main.root)) { add(...pos.map((p) => r[p])); if (++k > 200000) break; }
    const n = 2 ** max, lat = (y) => (Math.atan(Math.sinh(Math.PI * ((2 * y) / n - 1))) * 180) / Math.PI;
    bounds = [(b[0] / n) * 360 - 180, lat(b[1]), (b[2] / n) * 360 - 180, lat(b[3])];
  }
  return { name: meta.name || '', min, max, bounds, tile };
}
