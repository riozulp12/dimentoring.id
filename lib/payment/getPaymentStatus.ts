import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { PAYMENT_EXPIRY_HOURS } from "@/lib/payment/mayarLogic";

/**
 * Data layer halaman "Menunggu Konfirmasi" — PRD Bagian 13 (payments.status,
 * order_id). Dipakai bareng oleh page.tsx (fetch awal, server-side) dan
 * app/api/payment/status/[orderId]/route.ts (polling client) — SATU query,
 * SELALU scoped ke user_id supaya user tidak bisa intip status order orang
 * lain lewat tebak-tebakan order_id di URL.
 *
 * item_id bersifat polymorphic (kelas.id ATAU tryouts.id, tidak ada FK asli
 * di skema) — jadi JOIN kelas dilakukan manual di query terpisah, bukan lewat
 * embed relasi PostgREST (yang butuh FK sungguhan).
 */

export interface PaymentStatusData {
  orderId: string;
  status: "menunggu" | "berhasil" | "gagal" | "refunded";
  itemId: string;
  kelasNama: string | null;
  /** 'kelas' | 'tryout' | 'lainnya' | 'paket_latihan' (payment_item_type). */
  itemType: string;
  /** Paket Latihan: nama dari item_snapshot saat tagihan dibuat. */
  namaPaket: string | null;
  /** Paket Latihan: menunggu lebih dari 24 jam (sama dengan expiredAt tagihan) = kedaluwarsa. */
  kedaluwarsa: boolean;
  /** Paket Latihan berhasil: akses latihan dari pembayaran ini sudah ada (fulfillment selesai). */
  aksesAktif: boolean;
}

/** Sama dengan expiredAt yang dikirim ke Mayar (PAYMENT_EXPIRY_HOURS, satu sumber). */
const KEDALUWARSA_MS = PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000;

export async function getPaymentStatusForUser(orderId: string, userId: string): Promise<PaymentStatusData | null> {
  const { data: payment, error } = await supabaseServer
    .from("payments")
    .select("id, order_id, status, item_id, item_type, item_snapshot, dibuat_pada")
    .eq("order_id", orderId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    console.error("[getPaymentStatusForUser] query payments failed:", error);
    return null;
  }
  if (!payment) return null;

  let kelasNama: string | null = null;
  if (payment.item_type === "kelas") {
    const { data: kelas } = await supabaseServer
      .from("kelas")
      .select("nama")
      .eq("id", payment.item_id)
      .maybeSingle();
    kelasNama = (kelas?.nama as string | undefined) ?? null;
  }

  const paket = payment.item_type === "paket_latihan";
  const snapshot = (payment.item_snapshot ?? null) as { nama_paket?: unknown } | null;
  const status = payment.status as PaymentStatusData["status"];
  let aksesAktif = false;
  if (paket && status === "berhasil") {
    const { count } = await supabaseServer
      .from("latihan_akses")
      .select("id", { count: "exact", head: true })
      .eq("payment_id", payment.id as string)
      .is("dicabut_pada", null);
    aksesAktif = (count ?? 0) > 0;
  }

  return {
    orderId: payment.order_id as string,
    status,
    itemId: payment.item_id as string,
    kelasNama,
    itemType: payment.item_type as string,
    namaPaket: paket && typeof snapshot?.nama_paket === "string" ? snapshot.nama_paket : null,
    kedaluwarsa: paket && status === "menunggu" && Date.now() - new Date(payment.dibuat_pada as string).getTime() > KEDALUWARSA_MS,
    aksesAktif,
  };
}
