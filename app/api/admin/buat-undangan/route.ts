import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { hashTokenUndangan } from "@/lib/admin/adminInvitations";
import { basisUrlTautan } from "@/lib/shared/basisUrlTautan";

/** Buat undangan Admin baru — PRD Bagian 8 BR-3, Bagian 13 (admin_invitations). */

const EXPIRY_HOURS = 48;

interface BuatUndanganBody {
  label?: string;
  /** Email calon Admin — hanya email ini yang bisa memakai undangannya. */
  email?: string;
}

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

export async function POST(request: NextRequest) {
  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return errorResponse("Belum login.", 401);
  }
  if (session.role !== "admin") {
    return errorResponse("Cuma Admin yang bisa membuat undangan Admin baru.", 403);
  }

  let body: BuatUndanganBody;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Body request harus JSON yang valid.", 400);
  }

  const label = typeof body.label === "string" && body.label.trim() ? body.label.trim() : null;
  const emailTarget = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (emailTarget.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTarget)) {
    return errorResponse("Isi email calon Admin dengan benar.", 400);
  }
  const token = randomBytes(32).toString("hex");
  const expiredAt = new Date(Date.now() + EXPIRY_HOURS * 60 * 60 * 1000).toISOString();

  const { data, error: insertError } = await supabaseServer
    .from("admin_invitations")
    .insert({
      invited_by_id: session.userId,
      label,
      email_target: emailTarget,
      token_hash: hashTokenUndangan(token),
      expired_at: expiredAt,
    })
    .select("id, created_at, expired_at")
    .single();

  if (insertError) {
    console.error("[buat-undangan] insert failed:", JSON.stringify(insertError, null, 2));
    return errorResponse("Gagal membuat undangan. Coba lagi nanti.", 500);
  }

  // Satu-satunya saat token asli keluar dari server.
  const link = `${basisUrlTautan()}/daftar-admin?token=${token}`;

  return NextResponse.json(
    {
      success: true,
      link,
      invitation: {
        id: data.id as string,
        label,
        createdAt: data.created_at as string,
        expiredAt: data.expired_at as string,
      },
    },
    { status: 201 },
  );
}
