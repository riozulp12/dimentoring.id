import { PAYMENT_EXPIRY_HOURS } from "@/lib/payment/mayarLogic";

/**
 * Tagihan Paket Latihan berstatus 'menunggu' yang tampil di sisi siswa. Kedaluwarsa = dibuat_pada + PAYMENT_EXPIRY_HOURS
 * (konstanta yang sama dengan expiredAt yang dikirim ke Mayar). Hanya menghitung, tidak menulis apa pun.
 */

export interface TagihanMenunggu {
  paymentId: string;
  orderId: string;
  /** paket_latihan_produk.id (payments.item_id). */
  produkId: string;
  namaPaket: string;
  jumlah: number;
  dibuatPada: string;
  /** ISO: dibuat_pada + PAYMENT_EXPIRY_HOURS. */
  batasBayar: string;
  kedaluwarsa: boolean;
  /** payments.metode: baru terisi saat lunas (webhook); selama menunggu hampir selalu null. */
  metode: string | null;
  /** Hanya terisi untuk tagihan yang belum kedaluwarsa; kedaluwarsa selalu null. */
  tautanBayar: string | null;
}

export const KONFIRMASI_BATAL_TAGIHAN =
  "Batalkan tagihan ini? Jangan bayar tautan lama setelah dibatalkan. Kalau kamu sudah membayar, jangan dibatalkan; tunggu konfirmasi.";

export function batasBayarIso(dibuatPada: string | Date): string {
  return new Date(new Date(dibuatPada).getTime() + PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000).toISOString();
}

export function tagihanKedaluwarsa(dibuatPada: string | Date, now: Date = new Date()): boolean {
  return now.getTime() > new Date(batasBayarIso(dibuatPada)).getTime();
}

/** "17 Des, 14.30 WIB" (ringkas, untuk baris tertutup). Deterministik (zona WIB tetap), aman untuk render server. */
export function formatBatasBayarRingkas(iso: string): string {
  const d = new Date(iso);
  const tanggal = d.toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" });
  const jam = d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jakarta" }).replace(":", ".");
  return `${tanggal}, ${jam} WIB`;
}

export const TEKS_METODE_BELUM_ADA = "Metode dan kode bayar muncul setelah kamu memilih metode di halaman pembayaran.";

/** "17 Desember 2026, 14.30 WIB" */
export function formatBatasBayarWib(iso: string): string {
  const d = new Date(iso);
  const tanggal = d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });
  const jam = d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jakarta" }).replace(":", ".");
  return `${tanggal}, ${jam} WIB`;
}
