/** Keadaan halaman hasil pembelian Paket Latihan, diturunkan dari data server (murni; diuji). */

export type StatusPembayaran = "menunggu" | "berhasil" | "gagal" | "refunded";

export interface StatusPaket {
  status: StatusPembayaran;
  namaPaket: string | null;
  /** Menunggu lebih dari 24 jam (sama dengan expiredAt tagihan). */
  kedaluwarsa: boolean;
  /** Ada baris akses latihan aktif dari pembayaran ini. */
  aksesAktif: boolean;
}

export type KeadaanPaket = "akses_aktif" | "akses_disiapkan" | "kedaluwarsa" | "gagal" | "refunded" | "menunggu";

/** 'berhasil' belum cukup: baru "akses aktif" bila fulfillment sudah membuat akses; sebelum itu "akses disiapkan" (tetap polling). */
export function keadaanPaket(s: StatusPaket): KeadaanPaket {
  if (s.status === "berhasil") return s.aksesAktif ? "akses_aktif" : "akses_disiapkan";
  if (s.status === "refunded") return "refunded";
  if (s.status === "gagal") return "gagal";
  return s.kedaluwarsa ? "kedaluwarsa" : "menunggu";
}
