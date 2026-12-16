import "server-only";

/**
 * Cache singkat per proses (pola sama dengan cache sesi di lib/auth/sesiAktif.ts): hanya untuk data yang SAMA untuk semua
 * pengguna (katalog, kelas, bendera). Jangan dipakai untuk data per siswa. Hasil gagal tidak disimpan (`bolehSimpan`).
 * Di serverless tiap instans punya cache sendiri, jadi perubahan terlihat paling lambat sekitar satu umur cache.
 */
export const UMUR_CACHE_SINGKAT_MS = 60_000;
const BATAS_ENTRI = 50;
const simpan = new Map<string, { sampai: number; nilai: unknown }>();

export async function cacheSingkat<T>(
  kunci: string,
  ambil: () => Promise<T>,
  { umurMs = UMUR_CACHE_SINGKAT_MS, bolehSimpan = () => true }: { umurMs?: number; bolehSimpan?: (nilai: T) => boolean } = {},
): Promise<T> {
  const ada = simpan.get(kunci);
  if (ada && ada.sampai > Date.now()) return ada.nilai as T;
  const nilai = await ambil();
  if (bolehSimpan(nilai)) {
    if (simpan.size >= BATAS_ENTRI) simpan.clear();
    simpan.set(kunci, { sampai: Date.now() + umurMs, nilai });
  }
  return nilai;
}

/** Untuk tes dan saat data berubah di proses yang sama. */
export function kosongkanCacheSingkat(): void {
  simpan.clear();
}
