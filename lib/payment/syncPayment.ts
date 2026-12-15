import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getPaymentProvider } from "@/lib/payment/provider";
import { checkAmount, decideRecheckAction, type MayarStatus } from "@/lib/payment/mayarLogic";
import { tandaiLunasDanProses } from "@/lib/payment/fulfillPayment";
import { catatAnomaliPembayaran, jenisAnomaliLunasTerlambat, tutupAnomaliOtomatis } from "@/lib/payment/anomali";

/**
 * Cocokkan satu baris payments dengan status ASLI di gateway (GET ke API,
 * bukan isi payload webhook) — dipakai webhook Mayar & recheck Admin.
 * Lunas HANYA kalau gateway bilang paid DAN nominal cocok dengan tagihan
 * yang kita kirim (payments.jumlah).
 */

export const SYNC_PAYMENT_COLUMNS = "id, order_id, status, jumlah, gateway_reference, dibuat_pada";

export interface SyncablePayment {
  id: string;
  order_id: string;
  status: string;
  jumlah: number | string;
  gateway_reference: string;
  dibuat_pada: string;
}

export type SyncOutcome =
  | "lunas_diproses"
  | "sudah_lunas"
  | "menunggu"
  | "ditandai_gagal"
  | "nominal_tidak_cocok"
  | "nominal_ragu"
  | "bukan_menunggu";

export interface SyncResult {
  outcome: SyncOutcome;
  mayarStatus: MayarStatus;
  rawStatus: string | null;
}

export async function syncPaymentDariGateway(
  payment: SyncablePayment,
  opts: { bolehTandaiGagal: boolean; now?: Date },
): Promise<SyncResult> {
  const gateway = await getPaymentProvider().getPaymentStatus(payment.gateway_reference);
  const base = { mayarStatus: gateway.status, rawStatus: gateway.rawStatus };

  if (gateway.status === "paid") {
    const amount = checkAmount({
      expected: Number(payment.jumlah),
      actual: gateway.amount,
      feeBorneByCustomer: gateway.feeBorneByCustomer,
    });
    if (amount !== "cocok") {
      // TIDAK dilunasi otomatis — perlu dicek manual oleh Admin.
      console.error(
        `[syncPayment] nominal ${amount} untuk order ${payment.order_id}: tagihan=${Number(payment.jumlah)} gateway=${gateway.amount} biayaDitanggungPembeli=${gateway.feeBorneByCustomer}`,
      );
      await catatAnomaliPembayaran(
        payment.id,
        "nominal_beda",
        `Nominal di Mayar (${gateway.amount}) tidak sama dengan tagihan (${Number(payment.jumlah)}); tidak dilunasi otomatis.`,
      );
      return { ...base, outcome: amount === "ragu" ? "nominal_ragu" : "nominal_tidak_cocok" };
    }

    const outcome = await tandaiLunasDanProses(payment.id, { metode: gateway.metode });
    if (outcome === "diproses" || outcome === "sudah_lunas") {
      // Nominal akhirnya cocok dan payment lunas: anomali 'nominal_beda' (kalau pernah dicatat) sudah teratasi.
      await tutupAnomaliOtomatis(payment.id, "nominal_beda");
      return { ...base, outcome: outcome === "diproses" ? "lunas_diproses" : "sudah_lunas" };
    }
    console.error(`[syncPayment] gateway paid tapi payment order ${payment.order_id} tidak 'menunggu' — cek manual.`);
    await catatAnomaliLunasTerlambat(payment);
    return { ...base, outcome: "bukan_menunggu" };
  }

  if (opts.bolehTandaiGagal && payment.status === "menunggu") {
    const action = decideRecheckAction({
      mayarStatus: gateway.status,
      createdAt: new Date(payment.dibuat_pada),
      now: opts.now ?? new Date(),
    });
    if (action === "gagal") {
      // Cuma menunggu -> gagal; status 'berhasil' tidak pernah ditimpa.
      const { error } = await supabaseServer
        .from("payments")
        .update({ status: "gagal" })
        .eq("id", payment.id)
        .eq("status", "menunggu");
      if (error) throw new Error(`update payments gagal (kode ${error.code ?? "?"})`);
      return { ...base, outcome: "ditandai_gagal" };
    }
  }

  return { ...base, outcome: payment.status === "menunggu" ? "menunggu" : "bukan_menunggu" };
}

/**
 * Mayar bilang lunas, tetapi payment kita sudah gagal/kedaluwarsa/refunded (semua item_type): TIDAK dilunasi dan TIDAK
 * memberi akses, hanya dicatat untuk Admin. Status dibaca ulang (bukan dari baris yang dibaca di awal webhook).
 */
async function catatAnomaliLunasTerlambat(payment: SyncablePayment): Promise<void> {
  const { data, error } = await supabaseServer.from("payments").select("status").eq("id", payment.id).maybeSingle();
  if (error || !data) return;
  const jenis = jenisAnomaliLunasTerlambat(data.status as string, payment.dibuat_pada);
  if (jenis) {
    await catatAnomaliPembayaran(
      payment.id,
      jenis,
      `Mayar melaporkan lunas, tetapi status pembayaran kita '${data.status}'. Tidak dilunasi otomatis; cek manual.`,
    );
  }
}
