// Kalibrasi grid lokal: transformasi sebangun (Helmert 2D) dengan kuadrat terkecil.
// pairs: [{ e, n, E, N }] = koordinat proyeksi dan koordinat lokal titik yang sama.
export function calibrate(pairs, fixed = false) {
  const k = pairs.length; if (k < 2) throw new Error('Perlu paling sedikit 2 titik');
  const mean = (f) => pairs.reduce((s, p) => s + f(p), 0) / k, e0 = mean((p) => p.e), n0 = mean((p) => p.n), E0 = mean((p) => p.E), N0 = mean((p) => p.N);
  let sa = 0, sb = 0, sq = 0, sl = 0;
  for (const p of pairs) { const x = p.e - e0, y = p.n - n0, X = p.E - E0, Y = p.N - N0; sa += x * X + y * Y; sb += y * X - x * Y; sq += x * x + y * y; sl += X * X + Y * Y; }
  if (sq < 1 || sl < 1) throw new Error('Titik kalibrasi terlalu berdekatan');
  let a = sa / sq, b = sb / sq; const free = Math.hypot(a, b); if (free < 1e-6) throw new Error('Pasangan titik tidak cocok satu sama lain');
  if (fixed) { a /= free; b /= free; }
  const res = pairs.map((p) => { const x = p.e - e0, y = p.n - n0, dE = E0 + a * x + b * y - p.E, dN = N0 - b * x + a * y - p.N; return { dE, dN, d: Math.hypot(dE, dN) }; });
  const dof = 2 * k - (fixed ? 3 : 4);
  return { a, b, e0, n0, E0, N0, scale: Math.hypot(a, b), free, rot: (Math.atan2(b, a) * 180) / Math.PI, res, max: Math.max(...res.map((r) => r.d)), rms: dof > 0 ? Math.sqrt(res.reduce((s, r) => s + r.d * r.d, 0) / dof) : null };
}
