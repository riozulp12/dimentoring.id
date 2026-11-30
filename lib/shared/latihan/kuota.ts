/**
 * Angka latihan siswa — SATU tempat. Database tidak menanam angka ini: server
 * mengirimnya ke RPC latihan_mulai / latihan_klaim_anon (db/add_latihan_siswa.sql).
 */

/** Jumlah sesi latihan, dihitung per pemilik lintas semua subtes. */
export const KUOTA_LATIHAN = {
  /** Pemilik anonim. */
  ANON: 5,
  /** Siswa login, total — termasuk latihan anonim yang dipindahkan ke akunnya. */
  TOTAL: 15,
} as const;

export const SOAL_PER_LATIHAN = 5;

export type TipePemilik = "anon" | "siswa";

export const batasKuota = (tipe: TipePemilik): number => (tipe === "siswa" ? KUOTA_LATIHAN.TOTAL : KUOTA_LATIHAN.ANON);

/**
 * Batas percobaan per jendela JENDELA_LAJU_DETIK. Batas IP sengaja longgar: satu
 * sekolah sering berbagi satu alamat IP.
 */
export const JENDELA_LAJU_DETIK = 60 * 60;
export const BATAS_LAJU_LATIHAN = {
  mulai: { perPemilik: 30, perIp: 120 },
  jawab: { perPemilik: 150, perIp: 900 },
  baca: { perPemilik: 300, perIp: 1800 },
  klaim: { perPemilik: 20, perIp: 120 },
} as const;

/** Identitas anonim BARU per IP: penahan pengurasan bank soal dengan membuang cookie. */
export const BATAS_ANON_BARU = { perIp: 10, jendelaDetik: 24 * 60 * 60 } as const;
