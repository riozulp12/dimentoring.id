/** Pemilih bulan Analytics ("YYYY-MM", WIB). Murni. */
export const PERAN_TAMPIL = ["semua", "siswa", "pengunjung"] as const;
export type PeranTampil = (typeof PERAN_TAMPIL)[number];
export const bacaPeran = (nilai: unknown): PeranTampil => PERAN_TAMPIL.find((p) => p === nilai) ?? "semua";

export interface PilihanBulan {
  bulan: string;
  /** Bulan yang punya data ditambah bulan berjalan, terbaru dulu. */
  daftar: string[];
  sebelum: string | null;
  sesudah: string | null;
}

export function pilihBulan(diminta: unknown, punyaData: string[], sekarang: string): PilihanBulan {
  const daftar = [...new Set([sekarang, ...punyaData.map((b) => b.slice(0, 7))])].sort().reverse();
  const bulan = daftar.find((b) => b === diminta) ?? sekarang;
  const i = daftar.indexOf(bulan);
  return { bulan, daftar, sebelum: daftar[i + 1] ?? null, sesudah: daftar[i - 1] ?? null };
}

export const namaBulan = (bulan: string) =>
  new Date(`${bulan}-01T00:00:00Z`).toLocaleDateString("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });

/** Semua tanggal dalam bulan itu. */
export function hariDalamBulan(bulan: string): string[] {
  const [tahun, bln] = bulan.split("-").map(Number);
  return Array.from({ length: new Date(Date.UTC(tahun, bln, 0)).getUTCDate() }, (_, i) => `${bulan}-${String(i + 1).padStart(2, "0")}`);
}
