/**
 * Refund & anomali pembayaran (db/add_latihan_3b1.sql) — teks dan tipe yang dipakai bersama server dan client.
 * Tanpa "server-only" supaya aman diimpor Client Component. Kebijakan refund resmi: lib/shared/kebijakan.ts.
 *
 * Uang TIDAK dikembalikan oleh aplikasi: Mayar tidak punya fitur refund, jadi Admin mentransfer manual di luar aplikasi.
 * Aplikasi hanya mencatat permintaan, keputusan, dan status transfernya.
 */

export const ALASAN_REFUND_MAKS = 500;
export const CATATAN_ADMIN_MAKS = 500;

export type StatusRefund = "diajukan" | "disetujui" | "ditolak" | "selesai";
export type JenisRefund = "kesalahan_kami" | "lainnya";
export type JenisItemRefund = "kelas" | "paket_latihan";

/** Teks status untuk siswa (bahasa sehari-hari). */
export function teksStatusRefundSiswa(
  status: StatusRefund,
  alasanAdmin: string | null,
): string {
  switch (status) {
    case "diajukan":
      return "Diajukan. Tim kami sedang mengecek.";
    case "disetujui":
      return "Disetujui. Menunggu transfer dari tim kami.";
    case "ditolak":
      return alasanAdmin ? `Ditolak: ${alasanAdmin}` : "Ditolak.";
    case "selesai":
      return "Selesai. Uangmu sudah ditransfer.";
  }
}

export const LABEL_ITEM_REFUND: Record<string, string> = { kelas: "Kelas", paket_latihan: "Paket Latihan" };

export const LABEL_JENIS_ANOMALI: Record<string, string> = {
  lunas_setelah_gagal: "Lunas setelah ditandai gagal",
  lunas_setelah_refund: "Lunas setelah di-refund",
  lunas_setelah_kedaluwarsa: "Lunas setelah tagihan kedaluwarsa",
  bayar_ganda: "Bayar ganda",
  nominal_beda: "Nominal berbeda",
  fulfillment_gagal: "Akses gagal diberikan",
  promo_melebihi_batas: "Kuota promo terlampaui",
  lainnya: "Lainnya",
};

/** Status keluaran refund_ajukan -> [pesan untuk siswa, HTTP status]. */
export const PESAN_REFUND_AJUKAN: Record<string, [string, number]> = {
  sudah_ada: ["Permintaan refund untuk pembayaran ini sudah ada dan sedang diproses.", 409],
  sudah_selesai: ["Refund untuk pembayaran ini sudah selesai.", 409],
  tidak_ditemukan: ["Pembayaran tidak ditemukan.", 404],
  alasan_tidak_valid: [`Tulis alasanmu, paling banyak ${ALASAN_REFUND_MAKS} karakter.`, 400],
  jenis_tidak_didukung: ["Refund hanya bisa diajukan untuk pembayaran kelas atau Paket Latihan.", 400],
  status_pembayaran_tidak_valid: ["Refund hanya bisa diajukan untuk pembayaran yang sudah berhasil.", 409],
  input_tidak_valid: ["Isian tidak valid.", 400],
};

/** Status keluaran refund_putuskan / refund_tandai_selesai / pembayaran_anomali_selesai -> [pesan untuk Admin, HTTP status]. */
export const PESAN_REFUND_ADMIN: Record<string, [string, number]> = {
  bukan_admin: ["Cuma Admin yang bisa melakukan ini.", 403],
  tidak_ditemukan: ["Data tidak ditemukan.", 404],
  alasan_wajib: ["Alasan penolakan wajib diisi.", 400],
  input_tidak_valid: ["Isian tidak valid.", 400],
  jumlah_tidak_valid: ["Jumlah dana harus lebih dari 0 dan tidak lebih dari jumlah pembayaran.", 400],
  status_pembayaran_tidak_valid: ["Status pembayaran tidak memungkinkan keputusan ini.", 409],
  sudah_disetujui: ["Permintaan ini sudah disetujui.", 409],
  sudah_ditolak: ["Permintaan ini sudah ditolak.", 409],
  sudah_diputuskan: ["Permintaan ini sudah diputuskan.", 409],
  belum_disetujui: ["Permintaan ini belum disetujui.", 409],
  sudah_selesai: ["Sudah ditandai selesai.", 409],
};

export interface PembayaranSiswaItem {
  paymentId: string;
  orderId: string;
  itemType: string;
  namaItem: string;
  jumlah: number;
  status: "berhasil" | "refunded";
  tanggal: string;
  refund: { status: StatusRefund; alasanAdmin: string | null } | null;
}

export interface PermintaanRefundItem {
  id: string;
  paymentId: string;
  orderId: string;
  itemType: JenisItemRefund;
  namaItem: string;
  namaSiswa: string;
  jumlahBayar: number;
  alasanSiswa: string;
  status: StatusRefund;
  jenisRefund: JenisRefund | null;
  jumlahDana: number | null;
  alasanAdmin: string | null;
  eksekusiManualDiperlukan: boolean;
  transferCatatan: string | null;
  dibuatPada: string;
}

export interface AnomaliItem {
  id: string;
  paymentId: string;
  orderId: string;
  jenis: string;
  catatan: string | null;
  dibuatPada: string;
  selesaiPada: string | null;
  catatanSelesai: string | null;
}
