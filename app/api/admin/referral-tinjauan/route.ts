import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { hitungDanUpdateLevel } from "@/lib/gamifikasi/hitungLevel";

/**
 * Keputusan Admin atas poin referral yang ditahan. Saldo, status, dan notifikasi
 * diubah dalam satu transaksi oleh RPC putuskan_tinjauan_referral (sekali saja).
 */
const POLA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

export async function PATCH(request: NextRequest) {
  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return errorResponse("Belum login.", 401);
  if (session.role !== "admin") return errorResponse("Cuma Admin yang bisa meninjau referral.", 403);

  let body: { referralId?: unknown; keputusan?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorResponse("Body request harus JSON yang valid.", 400);
  }
  const { referralId, keputusan } = body;
  if (typeof referralId !== "string" || !POLA_ID.test(referralId)) return errorResponse("Referral tidak valid.", 400);
  if (keputusan !== "setujui" && keputusan !== "tolak") return errorResponse("Keputusan tidak valid.", 400);

  const { data, error } = await supabaseServer.rpc("putuskan_tinjauan_referral", {
    p_referral_id: referralId,
    p_keputusan: keputusan,
  });
  if (error) {
    console.error("[admin/referral-tinjauan] putuskan_tinjauan_referral gagal:", error);
    return errorResponse("Gagal menyimpan keputusan. Coba lagi nanti.", 500);
  }
  const hasil = data as { status: string; referrer_id?: string; referee_id?: string };
  if (hasil.status === "sudah_dikembalikan") {
    return errorResponse("Pembelian ini sudah dikembalikan, jadi poinnya tidak bisa diaktifkan.", 409);
  }
  if (hasil.status !== "ok") return errorResponse("Referral ini sudah diputuskan.", 409);

  if (keputusan === "setujui") {
    if (hasil.referrer_id) await hitungDanUpdateLevel(hasil.referrer_id);
    if (hasil.referee_id) await hitungDanUpdateLevel(hasil.referee_id);
  }
  return NextResponse.json({ success: true });
}
