/**
 * Angka latihan siswa — SATU tempat. Database tidak menanam angka ini: server
 * mengirimnya ke RPC latihan_mulai / latihan_klaim_anon (db/add_latihan_siswa.sql).
 */

/** Jumlah sesi latihan, dihitung per pemilik lintas semua subtes. */
export const KUOTA_LATIHAN = {
  /** Pemilik anonim. */
  ANON: 1,
  /** Siswa login, total — termasuk latihan anonim yang dipindahkan ke akunnya. */
  TOTAL: 7,
} as const;

export const SOAL_PER_LATIHAN = 5;

/** Jatah soal per tingkat dalam satu latihan; jumlahnya tidak boleh melebihi SOAL_PER_LATIHAN. */
export type KomposisiKesulitan = Partial<Record<"mudah" | "sedang" | "hots", number>>;

/** null = tanpa aturan kesulitan. */
export const KOMPOSISI_LATIHAN: { gratis: KomposisiKesulitan | null } = { gratis: null };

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

/**
 * Akun siswa BARU (belum pernah punya sesi latihan) per IP, dihitung pada pemakaian pertamanya:
 * penahan akun buatan massal untuk menambah jatah. Jendela tetap per jam dan per hari.
 */
export const BATAS_AKUN_BARU = { perJam: 5, perHari: 15 } as const;

/** Identitas anonim BARU per IP: penahan pengurasan bank soal dengan membuang cookie. */
export const BATAS_ANON_BARU = { perIp: 30,jendelaDetik: 24 * 60 * 60 } as const;
