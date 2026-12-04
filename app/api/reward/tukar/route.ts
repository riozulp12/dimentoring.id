import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { notifyRedemptionDiproses } from "@/lib/notifikasi/notify";
import { hitungDanUpdateLevel } from "@/lib/gamifikasi/hitungLevel";

/**
 * Tukar Poin — PRD Bagian 7.2 (FR-G5) & Bagian 13 (reward_catalog,
 * reward_redemptions), BR-13. Saldo dan stok diperiksa serta dipotong di
 * database lewat RPC tukar_poin, yang mengunci baris profil poin dan reward,
 * jadi dua permintaan serentak tidak bisa memakai saldo yang sama.
 */

interface TukarRequestBody {
  rewardCatalogId?: string;
}

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

export async function POST(request: NextRequest) {
  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return errorResponse("Belum login.", 401);
  }

  let body: TukarRequestBody;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Body request harus JSON yang valid.", 400);
  }

  const rewardCatalogId = body.rewardCatalogId;
  if (!rewardCatalogId || typeof rewardCatalogId !== "string") {
    return errorResponse("Reward tidak valid.", 400);
  }

  // Cek saldo & stok, potong, dan catat dalam SATU transaksi (db/add_referral_penguatan.sql).
  const { data, error } = await supabaseServer.rpc("tukar_poin", {
    p_user_id: session.userId,
    p_reward_id: rewardCatalogId,
  });
  if (error) {
    console.error("[reward/tukar] tukar_poin gagal:", error);
    return errorResponse("Gagal memproses penukaran. Coba lagi nanti.", 500);
  }
  const hasil = data as { status: string; nama_reward?: string };
  if (hasil.status === "reward_tidak_ada") return errorResponse("Reward tidak ditemukan.", 404);
  if (hasil.status === "stok_habis") return errorResponse("Stok reward ini sudah habis.", 409);
  if (hasil.status === "poin_kurang") return errorResponse("Poin kamu belum cukup.", 400);
  if (hasil.status !== "ok") return errorResponse("Gagal memproses penukaran. Coba lagi nanti.", 500);

  // FR-G2: penukaran bisa MENURUNKAN level.
  await hitungDanUpdateLevel(session.userId);

  await notifyRedemptionDiproses(session.userId, hasil.nama_reward ?? "reward");

  return NextResponse.json({ success: true });
}
