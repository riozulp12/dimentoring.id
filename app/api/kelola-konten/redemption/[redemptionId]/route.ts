import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { hitungDanUpdateLevel } from "@/lib/gamifikasi/hitungLevel";

/**
 * Proses Permintaan Penukaran Poin — PRD Bagian 13 (reward_redemptions).
 * "Tandai Selesai" (Admin sudah transfer manual di luar sistem) atau "Tolak"
 * (reward ternyata tidak bisa diberikan — poin WAJIB dikembalikan ke user
 * supaya tidak dirugikan). RPC putuskan_penukaran mengunci baris permintaan dan
 * hanya memproses yang masih 'diproses' — klik dobel/retry tidak memicu refund dobel.
 */

interface RedemptionActionBody {
  status?: "selesai" | "gagal";
}

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ redemptionId: string }> }) {
  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return errorResponse("Belum login.", 401);
  }
  if (session.role !== "admin") {
    return errorResponse("Cuma Admin yang bisa memproses permintaan penukaran.", 403);
  }

  const { redemptionId } = await params;

  let body: RedemptionActionBody;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Body request harus JSON yang valid.", 400);
  }

  if (body.status !== "selesai" && body.status !== "gagal") {
    return errorResponse("Status harus 'selesai' atau 'gagal'.", 400);
  }

  // Status dan pengembalian poin dalam SATU transaksi (db/add_referral_penguatan.sql).
  const { data, error } = await supabaseServer.rpc("putuskan_penukaran", {
    p_redemption_id: redemptionId,
    p_status: body.status,
  });
  if (error) {
    console.error("[redemption PATCH] putuskan_penukaran gagal:", error);
    return errorResponse("Gagal memproses permintaan. Coba lagi nanti.", 500);
  }
  const hasil = data as { status: string; user_id?: string };
  if (hasil.status !== "ok") {
    return errorResponse("Permintaan tidak ditemukan atau sudah diproses sebelumnya.", 409);
  }

  // FR-G2: refund poin bisa menaikkan level lagi — hitung ulang, bukan cuma saat berkurang.
  if (body.status === "gagal" && hasil.user_id) await hitungDanUpdateLevel(hasil.user_id);

  return NextResponse.json({ success: true });
}
