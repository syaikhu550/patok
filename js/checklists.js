// Isi checklist: [Indonesia, Inggris]. Ubah atau tambah baris sesuai SOP Anda.
export const TEMPLATES = {
  pre: { name: ['Pra-terbang UAV', 'UAV pre-flight'], gear: ['Drone / nomor seri', 'Aircraft / serial no.'], items: [
    ['Izin terbang dan izin lokasi tersedia', 'Flight and site permits available'],
    ['Zona larangan terbang dan batas ketinggian diperiksa', 'No-fly zones and altitude limits checked'],
    ['Cuaca dan angin dalam batas aman', 'Weather and wind within safe limits'],
    ['Area lepas landas bebas orang dan halangan', 'Take-off area clear of people and obstacles'],
    ['Rangka, lengan, dan baling-baling tidak retak', 'Frame, arms and propellers free of damage'],
    ['Baterai drone dan remote terisi penuh', 'Aircraft and controller batteries fully charged'],
    ['Kartu memori terpasang dan ruang cukup', 'Memory card inserted with enough space'],
    ['Lensa kamera bersih dan gimbal bebas', 'Camera lens clean and gimbal free'],
    ['Kompas dan IMU normal', 'Compass and IMU normal'],
    ['Satelit GNSS cukup dan status RTK sesuai', 'Sufficient GNSS satellites and RTK status as required'],
    ['Titik home dan ketinggian RTH diatur', 'Home point and RTH altitude set'],
    ['Misi terbang, overlap, dan GSD diperiksa', 'Flight mission, overlap and GSD checked'],
    ['GCP dan ICP terpasang dan sudah diukur', 'GCPs and check points placed and surveyed']] },
  post: { name: ['Pasca-terbang UAV', 'UAV post-flight'], gear: ['Drone / nomor seri', 'Aircraft / serial no.'], items: [
    ['Drone mendarat aman dan motor mati', 'Aircraft landed safely and motors off'],
    ['Kerusakan fisik diperiksa', 'Physical damage checked'],
    ['Suhu dan kondisi baterai normal', 'Battery temperature and condition normal'],
    ['Jumlah foto sesuai misi', 'Photo count matches the mission'],
    ['Foto tajam dan pencahayaan baik', 'Photos sharp and well exposed'],
    ['Data GNSS / PPK / RTK lengkap', 'GNSS / PPK / RTK data complete'],
    ['Data disalin ke dua tempat', 'Data copied to two locations'],
    ['Log terbang dicatat', 'Flight log recorded'],
    ['Peralatan dan GCP dikumpulkan', 'Equipment and GCPs collected']] },
  land: { name: ['Survei darat', 'Ground survey'], gear: ['Alat / nomor seri', 'Instrument / serial no.'], items: [
    ['Alat pelindung diri lengkap', 'Personal protective equipment complete'],
    ['Izin masuk lokasi dan briefing keselamatan selesai', 'Site access and safety briefing completed'],
    ['Sertifikat kalibrasi alat masih berlaku', 'Instrument calibration certificate valid'],
    ['Baterai utama dan cadangan terisi', 'Main and spare batteries charged'],
    ['Koordinat titik kontrol tersedia', 'Control point coordinates available'],
    ['Statif stabil dan alat datar', 'Tripod stable and instrument level'],
    ['Tinggi alat dan tinggi target diukur', 'Instrument and target heights measured'],
    ['Konstanta prisma, suhu, dan tekanan diatur', 'Prism constant, temperature and pressure set'],
    ['Backsight diperiksa dan dalam toleransi', 'Backsight checked and within tolerance'],
    ['Data diunduh dan dicadangkan', 'Data downloaded and backed up']] },
};
export const STATUS = { ok: ['OK', 'OK'], bad: ['Masalah', 'Issue'], na: ['T/A', 'N/A'], '': ['Belum', 'Open'] };
