// Grafik potongan (SVG) dengan garis bidik dan keterangan nilai. Satu sumbu elevasi.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attr, parent) => { const e = document.createElementNS(NS, tag); for (const k in attr) e.setAttribute(k, attr[k]); parent?.append(e); return e; };
export const COLOR = { bed: '#257de0', ground: '#f47230', top: '#00b894' }; // biru, oranye, toska dari palet tervalidasi
const nice = (span, n) => { const r = span / n, p = 10 ** Math.floor(Math.log10(r)); return p * [1, 2, 2.5, 5, 10].find((k) => k * p >= r - 1e-12); };
const ticks = (a, b, n) => { const s = nice(b - a, n), out = []; for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + s * 1e-6; v += s) out.push(+v.toFixed(6)); return out; };
const at = (pts, x) => { if (x < pts[0][0] - 1e-6 || x > pts.at(-1)[0] + 1e-6) return null; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0] + 1e-9) { const [a, b] = [pts[i - 1], pts[i]]; return b[0] === a[0] ? b[1] : a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]); } return pts.at(-1)[1]; };

// series: [{ name, color, dash, pts: [[x, z]] }], bands: [{ pts, cut }], snaps: x yang bisa dibidik
export function sectionChart(box, { title, series, bands = [], snaps, xfmt, zfmt, maxH = 210, maxVe = 500, mark }) {
  series = series.map((s) => ({ ...s, runs: s.runs || [s.pts], pts: s.pts || s.runs.flat() })).filter((s) => s.pts.length); box.replaceChildren(); if (!series.length) return;
  const W = Math.max(280, box.clientWidth), ml = 48, mr = 14, mt = 10, mb = 26, all = series.flatMap((s) => s.pts);
  let x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0])), z0 = Math.min(...all.map((p) => p[1])), z1 = Math.max(...all.map((p) => p[1]));
  if (x1 - x0 < 1e-6) { x0 -= 1; x1 += 1; } const pad = Math.max(0.1, (z1 - z0) * 0.08); z0 -= pad; z1 += pad;
  const kx = (W - ml - mr) / (x1 - x0); let ve = 1; for (const v of [1, 2, 5, 10, 20, 50, 100, 200, 500]) if (v <= maxVe && kx * v * (z1 - z0) <= maxH) ve = v;
  const kz = Math.min(kx * ve, maxH / (z1 - z0)), ph = Math.max(90, kz * (z1 - z0)), H = ph + mt + mb, extra = (ph / kz - (z1 - z0)) / 2; z0 -= extra; z1 += extra;
  const X = (x) => ml + (x - x0) * kx, Z = (z) => mt + (z1 - z) * kz;
  const legend = document.createElement('div'); legend.className = 'legend';
  for (const s of series.length > 1 || bands.length ? series : []) { const i = document.createElement('span'), k = el('svg', { width: 22, height: 8, 'aria-hidden': 'true' }); el('line', { x1: 0, x2: 22, y1: 4, y2: 4, stroke: s.color, 'stroke-width': 2.5, ...(s.dash ? { 'stroke-dasharray': s.dash } : {}) }, k); i.append(k, s.name); legend.append(i); }
  for (const [n, c] of bands.length ? [['Galian', true], ['Timbunan', false]].filter(([, c]) => bands.some((b) => b.cut === c)) : []) { const i = document.createElement('span'), k = document.createElement('i'); k.style.background = c ? COLOR.ground : COLOR.bed; i.append(k, n); legend.append(i); }
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': title });
  for (const z of ticks(z0, z1, 4)) { el('line', { x1: ml, x2: W - mr, y1: Z(z), y2: Z(z), class: 'g' }, svg); el('text', { x: ml - 6, y: Z(z) + 4, 'text-anchor': 'end' }, svg).textContent = zfmt(z); }
  for (const x of ticks(x0, x1, Math.floor(W / 85))) el('text', { x: Math.min(W - mr - 8, X(x)), y: H - 6, 'text-anchor': 'middle' }, svg).textContent = xfmt(x);
  for (const b of bands) el('polygon', { points: b.pts.map(([x, z]) => `${X(x).toFixed(1)},${Z(z).toFixed(1)}`).join(' '), fill: b.cut ? COLOR.ground : COLOR.bed, 'fill-opacity': 0.22 }, svg);
  for (const s of series) for (const r of s.runs) el('polyline', { points: r.map(([x, z]) => `${X(x).toFixed(1)},${Z(z).toFixed(1)}`).join(' '), fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', ...(s.dash ? { 'stroke-dasharray': s.dash } : {}) }, svg);
  if (mark !== undefined) el('line', { x1: X(mark), x2: X(mark), y1: mt, y2: mt + ph, class: 'mk' }, svg);
  const hair = el('line', { y1: mt, y2: mt + ph, class: 'hair', visibility: 'hidden' }, svg), dots = series.map((s) => el('circle', { r: 4.5, fill: s.color, class: 'dot', visibility: 'hidden' }, svg));
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true;
  const xs = [...new Set(snaps)].sort((a, b) => a - b); let cur = -1;
  const show = (i) => {
    cur = Math.max(0, Math.min(xs.length - 1, i)); const x = xs[cur]; hair.setAttribute('x1', X(x)); hair.setAttribute('x2', X(x)); hair.setAttribute('visibility', 'visible');
    const head = document.createElement('b'); head.textContent = xfmt(x, true); tip.replaceChildren(head);
    series.forEach((s, j) => { const z = s.runs.reduce((v, r) => v ?? at(r, x), null); dots[j].setAttribute('visibility', z === null ? 'hidden' : 'visible'); if (z === null) return; dots[j].setAttribute('cx', X(x)); dots[j].setAttribute('cy', Z(z)); const r = document.createElement('span'), k = document.createElement('i'), v = document.createElement('strong'); k.style.background = s.color; v.textContent = zfmt(z, true); r.append(k, v, ` ${s.name}`); tip.append(r); });
    tip.hidden = false; const w = tip.offsetWidth, px = X(x); tip.style.left = `${px + 12 + w > W ? Math.max(0, px - w - 12) : px + 12}px`;
  };
  const hide = () => { cur = -1; tip.hidden = true; for (const e of [hair, ...dots]) e.setAttribute('visibility', 'hidden'); };
  const move = (e) => { const x = x0 + (e.clientX - svg.getBoundingClientRect().left - ml) / kx; let b = 0; xs.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(xs[b] - x)) b = i; }); show(b); };
  if (xs.length) { svg.onpointermove = move; svg.onpointerdown = move; svg.onpointerleave = (e) => { if (e.pointerType === 'mouse') hide(); }; svg.onblur = hide; svg.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); show(cur < 0 ? 0 : cur + d); } }; }
  const plot = document.createElement('div'); plot.className = 'plot'; plot.append(svg, tip);
  const note = document.createElement('small'); note.textContent = Math.abs(kz / kx - 1) < 0.02 ? 'Skala vertikal sama dengan horizontal' : `Skala vertikal diperbesar ${(kz / kx).toLocaleString('id-ID', { maximumFractionDigits: 1 })}×`;
  box.append(legend, plot, note);
}
