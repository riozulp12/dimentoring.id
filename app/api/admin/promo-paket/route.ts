import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdminAktif, SESSION_COOKIE_NAME } from "@/lib/admin/enrollmentManual";

/**
 * POST /api/admin/promo-paket { kodePromoId, berlaku, produkIds } — cakupan kode promo untuk Paket Latihan.
 * Admin diperiksa di sini DAN di SQL (latihan_atur_promo_paket); perubahan dicatat di log_paket_latihan dalam transaksi yang sama.
 */
const POLA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && POLA_ID.test(v);
const galat = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

const PESAN: Record<string, [string, number]> = {
  bukan_admin: ["Cuma Admin yang bisa melakukan ini.", 403],
  kode_tidak_ditemukan: ["Kode promo tidak ditemukan.", 404],
  produk_tidak_ditemukan: ["Ada paket yang dipilih tidak ditemukan.", 400],
  input_tidak_valid: ["Isian tidak valid.", 400],
};

export async function POST(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);

  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return galat("Body request harus JSON yang valid.", 400);
  }
  if (!isId(body.kodePromoId) || typeof body.berlaku !== "boolean") return galat("Isian tidak valid.", 400);
  const produkIds = body.produkIds ?? [];
  if (!Array.isArray(produkIds) || produkIds.length > 200 || !produkIds.every(isId)) return galat("Pilihan paket tidak valid.", 400);

  const { data, error } = await supabaseServer.rpc("latihan_atur_promo_paket", {
    p_admin_id: auth.adminId,
    p_kode_promo_id: body.kodePromoId,
    p_berlaku: body.berlaku,
    p_produk_ids: body.berlaku ? produkIds : [],
  });
  const status = (data as { status?: string } | null)?.status ?? "";
  if (!error && (status === "ok" || status === "tidak_berubah")) return NextResponse.json({ success: true, status });
  const baku = error ? undefined : PESAN[status];
  if (baku) return galat(baku[0], baku[1]);
  console.error("[admin/promo-paket] gagal (kode " + (error?.code ?? status) + ").");
  return galat("Gagal menyimpan. Coba lagi nanti.", 500);
}
