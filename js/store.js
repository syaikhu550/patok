// Penyimpanan di IndexedDB (lokal di perangkat, tanpa akun). Foto disimpan terpisah dari Job.
let dbp;
function db() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('patok', 3);
    r.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) r.result.createObjectStore('jobs', { keyPath: 'id' });
      if (e.oldVersion < 2) r.result.createObjectStore('photos', { keyPath: 'id' }).createIndex('job', 'jobId');
      if (e.oldVersion < 3) r.result.createObjectStore('files', { keyPath: 'id' }).createIndex('job', 'jobId');
    };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; res(r.result); };
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function run(stores, mode, fn) {
  const tx = (await db()).transaction(stores, mode);
  const req = fn(...[stores].flat().map((s) => tx.objectStore(s)));
  return new Promise((res, rej) => {
    tx.oncomplete = () => res(req?.result);
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
}
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
// Job lama (tahap 1) belum punya catatan dan checklist
const upgrade = (j) => {
  for (const k of ['notes', 'checklists', 'levels', 'stations', 'traverses', 'canals', 'grids', 'surfaces']) j[k] ??= [];
  j.rtk ??= { pole: 0, geoid: null, dz: 0, fixOnly: true }; return j;
};
export const allJobs = async () => (await run('jobs', 'readonly', (s) => s.getAll())).map(upgrade);
export const saveJob = (job) => { job.updatedAt = Date.now(); return run('jobs', 'readwrite', (s) => s.put(job)); };
export const deleteJob = (id) => run(['jobs', 'photos', 'files'], 'readwrite', (jobs, ...rest) => {
  jobs.delete(id);
  for (const s of rest) s.index('job').openKeyCursor(IDBKeyRange.only(id)).onsuccess = (e) => {
    const c = e.target.result; if (c) { s.delete(c.primaryKey); c.continue(); }
  };
});
// Job dan semua fotonya masuk bersama, atau tidak sama sekali
export const importJob = (job, list) => run(['jobs', 'photos'], 'readwrite', (jobs, photos) => { jobs.put(job); list.forEach((p) => photos.put(p)); });
export const jobPhotos = async (id) => (await run('photos', 'readonly', (s) => s.index('job').getAll(id))).sort((a, b) => b.t - a.t);
export const savePhoto = (p) => run('photos', 'readwrite', (s) => s.put(p));
export const deletePhoto = (id) => run('photos', 'readwrite', (s) => s.delete(id));
// Gambar dan peta offline milik Job (DXF, MBTiles, GeoTIFF)
export const jobFiles = async (id) => (await run('files', 'readonly', (s) => s.index('job').getAll(id))).sort((a, b) => b.t - a.t);
export const saveFile = (f) => run('files', 'readwrite', (s) => s.put(f));
export const deleteFile = (id) => run('files', 'readwrite', (s) => s.delete(id));
export const newJob = (name, crs = 'auto') => upgrade({
  id: uid(), name, crs, createdAt: Date.now(), updatedAt: Date.now(), points: [], shapes: [],
});
