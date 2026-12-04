/**
 * Pemuatan skrip Google Identity Services untuk tombol "Masuk dengan Google".
 *
 * Sengaja TIDAK memakai onLoad dari next/script: onLoad hanya terpanggil sekali
 * selama halaman hidup, sehingga tombol yang dipasang ulang (pindah halaman
 * tanpa refresh) tidak pernah tahu skripnya sudah siap.
 */

export const SKRIP_GIS = "https://accounts.google.com/gsi/client";
export const BATAS_TUNGGU_GIS_MS = 10_000;

export type StatusGis = "memuat" | "siap" | "gagal";

export interface LingkunganGis<T> {
  /** API-nya bila skrip sudah berjalan. */
  ambil: () => T | undefined;
  /** Pasang elemen skrip; kembaliannya membuang elemen itu. */
  pasangSkrip: (selesai: () => void, gagal: () => void) => () => void;
}

export interface PemuatGis<T> {
  muat: () => Promise<T>;
  /** Lupakan percobaan yang menggantung, supaya muat() berikutnya memasang skrip baru. */
  buang: () => void;
}

export function buatPemuatGis<T>(lingkungan: LingkunganGis<T>): PemuatGis<T> {
  let pemuatan: Promise<T> | null = null;
  let lepasSkrip: (() => void) | null = null;
  let nomor = 0;

  function buang() {
    if (lingkungan.ambil()) return;
    nomor += 1;
    lepasSkrip?.();
    lepasSkrip = null;
    pemuatan = null;
  }

  function muat(): Promise<T> {
    const siap = lingkungan.ambil();
    if (siap) return Promise.resolve(siap);
    if (pemuatan) return pemuatan;
    const ini = ++nomor;
    pemuatan = new Promise<T>((selesai, tolak) => {
      const gagal = () => {
        if (ini !== nomor) return;
        buang();
        tolak(new Error("skrip Google gagal dimuat"));
      };
      lepasSkrip = lingkungan.pasangSkrip(() => {
        const api = lingkungan.ambil();
        if (api) selesai(api);
        else gagal();
      }, gagal);
    });
    return pemuatan;
  }

  return { muat, buang };
}

/**
 * Siklus satu tombol terpasang: tampilkan begitu skrip siap (kapan pun itu),
 * laporkan "gagal" bila skrip galat atau lewat batas waktu. Kembaliannya
 * dipanggil saat komponen dilepas.
 */
export function pasangTombolGis<T>(opsi: {
  pemuat: PemuatGis<T>;
  tampilkan: (api: T) => void;
  onStatus: (status: StatusGis) => void;
  batasMs?: number;
}): () => void {
  let batal = false;
  const jam = setTimeout(() => opsi.onStatus("gagal"), opsi.batasMs ?? BATAS_TUNGGU_GIS_MS);
  opsi.pemuat
    .muat()
    .then((api) => {
      if (batal) return;
      opsi.tampilkan(api);
      opsi.onStatus("siap");
    })
    .catch(() => {
      if (!batal) opsi.onStatus("gagal");
    })
    .finally(() => clearTimeout(jam));
  return () => {
    batal = true;
    clearTimeout(jam);
  };
}
