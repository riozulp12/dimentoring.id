import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { PAYMENT_EXPIRY_HOURS } from "@/lib/payment/mayarLogic";

/**
 * Anomali pembayaran (db/add_latihan_3b1.sql: pembayaran_anomali). Dicatat HANYA sebagai jejak untuk Admin:
 * tidak pernah mengubah status pembayaran dan TIDAK PERNAH melempar galat (pembayaran dan webhook tidak boleh gagal
 * gara-gara pencatatan). Idempoten di SQL per (payment, jenis) selagi belum selesai.
 */

export type JenisAnomali =
  | "lunas_setelah_gagal"
  | "lunas_setelah_refund"
  | "lunas_setelah_kedaluwarsa"
  | "bayar_ganda"
  | "nominal_beda"
  | "fulfillment_gagal"
  | "promo_melebihi_batas"
  | "lainnya";

export async function catatAnomaliPembayaran(paymentId: string, jenis: JenisAnomali, catatan: string | null = null): Promise<void> {
  try {
    const { error } = await supabaseServer.rpc("catat_pembayaran_anomali", { p_payment_id: paymentId, p_jenis: jenis, p_catatan: catatan });
    if (error) console.error(`[anomali] catat ${jenis} untuk payment ${paymentId} gagal (kode ${error.code ?? "?"}).`);
  } catch (error) {
    console.error(`[anomali] catat ${jenis} untuk payment ${paymentId} gagal:`, (error as Error).message);
  }
}

/**
 * Tutup otomatis (oleh sistem) anomali yang teratasi dengan sendirinya. Hanya 'nominal_beda' dan 'fulfillment_gagal' yang diizinkan
 * oleh SQL (tutup_anomali_otomatis); jenis lain butuh keputusan manusia. Tidak pernah melempar; fungsi SQL belum ada = diam.
 */
export async function tutupAnomaliOtomatis(paymentId: string, jenis: "nominal_beda" | "fulfillment_gagal"): Promise<void> {
  try {
    const { error } = await supabaseServer.rpc("tutup_anomali_otomatis", { p_payment_id: paymentId, p_jenis: jenis });
    if (error && error.code !== "PGRST202" && error.code !== "42883") {
      console.error(`[anomali] tutup ${jenis} untuk payment ${paymentId} gagal (kode ${error.code ?? "?"}).`);
    }
  } catch (error) {
    console.error(`[anomali] tutup ${jenis} untuk payment ${paymentId} gagal:`, (error as Error).message);
  }
}

/**
 * Jenis anomali untuk pembayaran yang SUDAH berstatus final di sisi kita padahal gateway melaporkan lunas.
 * 'gagal' yang sudah lewat masa berlaku tagihan = kedaluwarsa. null = bukan anomali (mis. masih 'menunggu').
 */
export function jenisAnomaliLunasTerlambat(status: string, dibuatPada: string | Date, now: Date = new Date()): JenisAnomali | null {
  if (status === "refunded") return "lunas_setelah_refund";
  if (status !== "gagal") return null;
  const umurMs = now.getTime() - new Date(dibuatPada).getTime();
  return umurMs > PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000 ? "lunas_setelah_kedaluwarsa" : "lunas_setelah_gagal";
}
