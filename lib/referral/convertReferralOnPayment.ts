import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { hitungDanUpdateLevel } from "@/lib/gamifikasi/hitungLevel";

/**
 * BR-10/BR-11 (PRD Bagian 8): reward referral cair setelah pembayaran PERTAMA
 * referee sukses. Seluruh keputusan dan penulisan (hitung poin dari sesi yang
 * dibeli, catat referral_rewards, tambah saldo kedua pihak, tandai referrals
 * terkonversi) ada di SATU transaksi: RPC konversi_referral
 * (db/ubah_poin_referral_bertingkat.sql; rumusnya lib/shared/poinReferral.ts).
 * RPC-nya idempoten, jadi aman dipanggil ulang.
 *
 * Tidak pernah melempar: pembayaran tidak boleh gagal gara-gara referral. Yang
 * gagal dicatat di log dan bisa diulang (lihat db/add_referral_penguatan_verify.sql).
 */
export async function convertReferralOnPayment(paymentId: string): Promise<void> {
  const { data, error } = await supabaseServer.rpc("konversi_referral", { p_payment_id: paymentId });
  if (error) {
    console.error(`[convertReferralOnPayment] konversi_referral gagal untuk payment ${paymentId}:`, error);
    return;
  }
  const hasil = data as { status?: string; referrer_id?: string; referee_id?: string } | null;
  if (hasil?.status !== "dikonversi") return;
  // Level hanya turunan saldo; gagal di sini terkoreksi pada perubahan poin berikutnya.
  if (hasil.referrer_id) await hitungDanUpdateLevel(hasil.referrer_id);
  if (hasil.referee_id) await hitungDanUpdateLevel(hasil.referee_id);
}
