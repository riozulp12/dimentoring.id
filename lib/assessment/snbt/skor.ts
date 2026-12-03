/**
 * Skor subtes: formulir tahap 1 tidak lagi mengisinya (tabel assessment_snbt_skor
 * dipakai Tahap 2). Modul ini tinggal untuk menampilkan skor pada hasil lama. Modul murni.
 */
export const JENIS_SUMBER = ["utbk_resmi", "tryout", "target"] as const;
export type JenisSumber = (typeof JENIS_SUMBER)[number];

export const LABEL_SUMBER: Record<JenisSumber, string> = {
  utbk_resmi: "Skor UTBK resmi",
  tryout: "Skor tryout",
  target: "Target",
};

export interface BarisSkor {
  subtes: string;
  jenis_sumber: JenisSumber;
  skor: number;
}
