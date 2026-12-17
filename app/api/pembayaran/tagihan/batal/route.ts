import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { bacaBody, tolakLintasSitus } from "@/lib/latihan/http";
import { tagihanKedaluwarsa } from "@/lib/shared/tagihanMenunggu";

/**
 * Siswa membatalkan tagihan Paket Latihan 'menunggu' miliknya. Kepemilikan, jenis, status, dan umur diperiksa di sini; perubahan status
 * lewat latihan_gagalkan_tagihan (hanya menunggu -> gagal, berhasil/refunded tidak disentuh). Idempoten: tagihan yang sudah 'gagal' = sukses.
 * Pembayaran yang masuk setelah pembatalan dicatat sebagai anomali (tanpa akses), bukan hilang.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADER = { "Cache-Control": "private, no-store" };

function balas(isi: Record<string, unknown>, status: number) {
  return NextResponse.json(isi, { status, headers: HEADER });
}

export async function POST(request: NextRequest) {
  const ditolak = tolakLintasSitus(request);
  if (ditolak) return ditolak;

  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return balas({ success: false, error: "Belum login." }, 401);
  if (session.role !== "student" && session.role !== "admin") return balas({ success: false, error: "Hanya siswa yang punya tagihan." }, 403);

  const body = await bacaBody(request);
  if (body === "terlalu_besar") return balas({ success: false, error: "Kiriman terlalu besar." }, 413);
  if (!body) return balas({ success: false, error: "Body request harus JSON yang valid." }, 400);
  const paymentId = body.paymentId;
  if (typeof paymentId !== "string" || !UUID_RE.test(paymentId)) return balas({ success: false, error: "Tagihan tidak valid." }, 400);

  const { data: p, error } = await supabaseServer
    .from("payments")
    .select("id, user_id, item_type, status, dibuat_pada")
    .eq("id", paymentId)
    .eq("user_id", session.userId)
    .eq("item_type", "paket_latihan")
    .maybeSingle();
  if (error) {
    console.error("[pembayaran/tagihan/batal] baca tagihan gagal (kode " + (error.code ?? "?") + ").");
    return balas({ success: false, error: "Gagal membatalkan tagihan. Coba lagi nanti." }, 500);
  }
  // Milik orang lain dan tidak ada dijawab sama: tidak membocorkan keberadaan tagihan.
  if (!p) return balas({ success: false, error: "Tagihan tidak ditemukan." }, 404);

  if (p.status === "gagal") return balas({ success: true, sudah_dibatalkan: true }, 200);
  if (p.status !== "menunggu") return balas({ success: false, error: "Tagihan ini sudah dibayar dan tidak bisa dibatalkan.", status: p.status }, 409);
  if (tagihanKedaluwarsa(p.dibuat_pada as string)) {
    return balas({ success: false, error: "Tagihan ini sudah kedaluwarsa dan tidak bisa dibatalkan.", status: "kedaluwarsa" }, 409);
  }

  const { data, error: rpcError } = await supabaseServer.rpc("latihan_gagalkan_tagihan", { p_payment_id: paymentId, p_alasan: "dibatalkan_siswa" });
  if (rpcError || !data) {
    console.error("[pembayaran/tagihan/batal] gagalkan tagihan gagal (kode " + (rpcError?.code ?? "tanpa hasil") + ").");
    return balas({ success: false, error: "Gagal membatalkan tagihan. Coba lagi nanti." }, 500);
  }
  const status = (data as { status?: string }).status;
  if (status === "ok" || status === "sudah_gagal") return balas({ success: true }, 200);
  if (status === "tidak_diubah") return balas({ success: false, error: "Tagihan ini sudah dibayar dan tidak bisa dibatalkan." }, 409);
  return balas({ success: false, error: "Tagihan tidak ditemukan." }, 404);
}
