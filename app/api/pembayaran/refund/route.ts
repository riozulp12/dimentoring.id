import { NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { bacaBody, catatLaju, gagal, sukses, tolakLintasSitus } from "@/lib/latihan/http";
import { JENDELA_LAJU_DETIK } from "@/lib/shared/latihan/kuota";
import { ambilIp, hashIp } from "@/lib/shared/rateLimit";
import { notifyAdminRefundDiajukan } from "@/lib/notifikasi/notify";
import { ALASAN_REFUND_MAKS, PESAN_REFUND_AJUKAN } from "@/lib/shared/refund";

/**
 * POST /api/pembayaran/refund { paymentId, alasan } — siswa mengajukan refund (db/add_latihan_3b1.sql: refund_ajukan).
 * Kepemilikan pembayaran dicek di database (payment.user_id harus sama dengan sesi); siswa di bawah 18 tahun boleh
 * mengajukan sendiri. Uang TIDAK diproses di sini: Admin mengecek lalu mentransfer manual di luar aplikasi.
 */
const POLA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BATAS = { perAkun: 5, perIp: 30 } as const;
const GALAT_SERVER = "Gagal mengirim permintaan. Coba lagi nanti.";

export async function POST(request: NextRequest) {
  const tolak = tolakLintasSitus(request);
  if (tolak) return tolak;

  const sesi = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!sesi) return gagal("Belum login.", 401);
  if (sesi.role !== "student") return gagal("Cuma siswa yang bisa mengajukan refund.", 403);

  const daftarLaju = [
    { kunci: `refund-ajukan:akun:${sesi.userId}`, batas: BATAS.perAkun },
    { kunci: `refund-ajukan:ip:${hashIp(ambilIp(request) ?? "tidak-diketahui")}`, batas: BATAS.perIp },
  ];
  for (const d of daftarLaju) {
    const boleh = await catatLaju(d.kunci, d.batas, JENDELA_LAJU_DETIK);
    if (boleh === "gagal") return gagal(GALAT_SERVER, 500);
    if (!boleh) return gagal("Terlalu banyak percobaan. Coba lagi dalam satu jam.", 429);
  }

  const body = await bacaBody(request);
  if (body === "terlalu_besar") return gagal("Kiriman terlalu besar.", 413);
  if (!body) return gagal("Body request harus JSON yang valid.", 400);

  const paymentId = body.paymentId;
  const alasan = typeof body.alasan === "string" ? body.alasan.trim() : "";
  if (typeof paymentId !== "string" || !POLA_ID.test(paymentId)) return gagal("Pembayaran tidak valid.", 400);
  if (alasan.length < 1 || alasan.length > ALASAN_REFUND_MAKS) return gagal(PESAN_REFUND_AJUKAN.alasan_tidak_valid[0], 400);

  const { data, error } = await supabaseServer.rpc("refund_ajukan", {
    p_payment_id: paymentId,
    p_user_id: sesi.userId,
    p_alasan: alasan,
  });
  const hasil = (data ?? null) as { status?: string; item_type?: string } | null;
  if (error || !hasil?.status) {
    console.error("[pembayaran/refund] refund_ajukan gagal:", error ? `kode ${error.code ?? "?"}` : "respons kosong");
    return gagal(GALAT_SERVER, 500);
  }
  if (hasil.status !== "ok") {
    const baku = PESAN_REFUND_AJUKAN[hasil.status];
    if (!baku) {
      console.error("[pembayaran/refund] status tak dikenal:", hasil.status);
      return gagal(GALAT_SERVER, 500);
    }
    return gagal(baku[0], baku[1]);
  }

  // Pemberitahuan ke Admin tidak boleh menggagalkan permintaan yang sudah tersimpan.
  try {
    await notifyAdminRefundDiajukan(hasil.item_type === "paket_latihan" ? "paket_latihan" : "kelas");
  } catch (e) {
    console.error("[pembayaran/refund] notifikasi Admin gagal:", (e as Error).message);
  }
  return sukses({ status: "ok" });
}
