import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { createPasswordResetToken } from "@/lib/auth/passwordResetToken";
import { kirimEmailResetPassword } from "@/lib/email/kirimEmailResetPassword";
import { basisUrlTautan } from "@/lib/shared/basisUrlTautan";
import { tahanLajuLupaPassword } from "@/lib/latihan/http";
import { setelahRespons } from "@/lib/shared/setelahRespons";

/**
 * Minta link Reset Password — PRD Bagian 7.0.3 lanjutan (Lupa Password).
 *
 * Anti-enumeration (pola sama dengan app/api/auth/login/route.ts): balasan
 * email terdaftar dan tidak terdaftar HARUS sama, termasuk saat pengiriman
 * gagal. Tautan reset selalu memakai basis URL dari konfigurasi server.
 * Dibatasi per IP (20/jam) & per email (3/jam, untuk SEMUA email, terdaftar atau
 * tidak); yang melampaui mendapat 429 dengan pesan yang sama. Penghitungan dan
 * penahanan terjadi sebelum email dicari, jadi permintaan yang ditahan tidak
 * pernah mematikan tautan reset yang sudah terkirim.
 */

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

const GENERIC_SUCCESS_MESSAGE = "Kalau email itu terdaftar, link reset password sudah kami kirim.";

export async function POST(request: NextRequest) {
  let body: { email?: string };
  try {
    body = await request.json();
  } catch {
    return errorResponse("Body request harus JSON yang valid.", 400);
  }

  const email = body.email?.trim().toLowerCase();
  if (!email || !isValidEmail(email)) {
    return errorResponse("Email tidak valid.", 400);
  }

  // Diperiksa SEBELUM mencari email, supaya galatnya sama untuk siapa pun.
  if (!process.env.RESEND_API_KEY) {
    console.error("[forgot-password] RESEND_API_KEY belum diset.");
    return errorResponse("Layanan email belum dikonfigurasi. Coba lagi nanti.", 502);
  }

  // Juga sebelum mencari email: hitungannya sama untuk email apa pun.
  const laju = await tahanLajuLupaPassword(request, email);
  if (laju === "gagal") {
    return errorResponse("Gagal memproses permintaan. Coba lagi nanti.", 500);
  }
  if (laju === "tahan") {
    return errorResponse("Terlalu banyak permintaan. Coba lagi dalam satu jam.", 429);
  }

  // Mencari akun, membuat token, dan mengirim email dikerjakan SETELAH respons
  // terkirim: balasan untuk email terdaftar dan tidak terdaftar sama persis dan
  // sama cepatnya. Kegagalan di sini hanya dicatat (balasan galat khusus email
  // terdaftar akan membocorkan bahwa email itu terdaftar).
  setelahRespons(async () => {
    const { data: user, error: userQueryError } = await supabaseServer
      .from("users")
      .select("id, nama, email")
      .eq("email", email)
      .maybeSingle();

    if (userQueryError) {
      console.error("[forgot-password] query users failed:", userQueryError);
      return;
    }
    // Email tidak ditemukan: tidak ada token dibuat, tidak ada email dikirim.
    if (!user) return;

    try {
      const token = await createPasswordResetToken(user.id as string);
      // Pengirim sudah mencatat sendiri alasan kegagalannya.
      await kirimEmailResetPassword({
        email: user.email as string,
        nama: user.nama as string,
        resetLink: `${basisUrlTautan()}/reset-password?token=${token}`,
      });
    } catch (error) {
      console.error("[forgot-password] createPasswordResetToken failed:", error);
    }
  });

  return NextResponse.json({ success: true, message: GENERIC_SUCCESS_MESSAGE });
}
