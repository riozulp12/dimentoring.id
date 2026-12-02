import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { createPasswordResetToken } from "@/lib/auth/passwordResetToken";
import { kirimEmailBuatPassword } from "@/lib/email/kirimEmailBuatPassword";
import { basisUrlTautan } from "@/lib/shared/basisUrlTautan";
import { tahanLajuBuatPassword } from "@/lib/latihan/http";

/**
 * Buat password untuk akun yang daftar lewat Google (password_hash kosong).
 * Pembuktian kepemilikan = tautan reset password yang dikirim ke email AKUN
 * (diambil dari database, bukan dari body), jadi sesi yang bocor tidak bisa
 * memasang password. Tautannya memakai halaman /reset-password yang sudah ada.
 * Dibatasi 3 per jam per akun dan 5 per jam per IP.
 */

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

export async function POST(request: NextRequest) {
  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return errorResponse("Belum login.", 401);

  const laju = await tahanLajuBuatPassword(request, session.userId);
  if (laju === "gagal") return errorResponse("Gagal memproses permintaan. Coba lagi nanti.", 500);
  if (laju === "tahan") return errorResponse("Terlalu banyak permintaan. Coba lagi dalam satu jam.", 429);

  const { data: user, error: userError } = await supabaseServer
    .from("users")
    .select("id, nama, email, password_hash")
    .eq("id", session.userId)
    .maybeSingle();
  if (userError || !user) {
    console.error("[pengaturan/buat-password] query users failed:", userError);
    return errorResponse("Gagal memuat akun kamu. Coba lagi nanti.", 500);
  }

  if (user.password_hash) {
    return errorResponse("Akunmu sudah punya password. Kamu bisa menggantinya lewat form Ganti Password.", 400);
  }

  let resetLink: string;
  try {
    const token = await createPasswordResetToken(user.id as string);
    resetLink = `${basisUrlTautan()}/reset-password?token=${token}`;
  } catch (error) {
    console.error("[pengaturan/buat-password] createPasswordResetToken failed:", error);
    return errorResponse("Gagal memproses permintaan. Coba lagi nanti.", 500);
  }

  const kirim = await kirimEmailBuatPassword({
    email: user.email as string,
    nama: user.nama as string,
    resetLink,
  });
  if (!kirim.success) {
    return errorResponse("Gagal mengirim email. Coba lagi nanti.", 502);
  }

  return NextResponse.json({ success: true, message: "Tautan sudah kami kirim ke emailmu." });
}
