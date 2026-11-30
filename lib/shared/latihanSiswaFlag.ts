/**
 * Saklar Latihan Siswa: env SERVER `LATIHAN_SISWA_AKTIF`. Menyala hanya kalau persis "true";
 * selain itu semua rute /api/latihan/* menjawab 404.
 */
export function isLatihanSiswaAktif(): boolean {
  return process.env.LATIHAN_SISWA_AKTIF === "true";
}
