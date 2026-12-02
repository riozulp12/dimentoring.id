import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { createSessionToken, SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "@/lib/auth/session";
import { bacaSesi, ubahAkunDanCabutSesi } from "@/lib/auth/sesiAktif";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { kirimEmailPasswordDiganti } from "@/lib/email/kirimEmailPasswordDiganti";
import { tahanLajuGantiPassword } from "@/lib/latihan/http";

/**
 * Ganti Password — PRD 8 Section 1 (Pengaturan). Password Saat Ini
 * diverifikasi lewat verifyPassword() yang SAMA dengan Login
 * (app/api/auth/login/route.ts), Password Baru di-hash lewat hashPassword()
 * yang SAMA dengan Register — satu fungsi hash/compare dipakai di semua
 * jalur auth, bukan diimplementasi ulang.
 *
 * Sukses membatalkan semua sesi yang sudah terbit (sesi_valid_sejak), lalu
 * menerbitkan sesi baru untuk perangkat ini — pengguna tidak auto-logout di
 * sini, tapi harus login ulang di perangkat lain.
 *
 * Dibatasi 5 percobaan per jam per akun dan per IP; Password Baru tidak boleh
 * sama dengan yang lama; sukses mengirim email pemberitahuan (gagal kirim hanya
 * dicatat, penggantian tetap berhasil).
 */

const MIN_PASSWORD_LENGTH = 8;

interface GantiPasswordBody {
  passwordSaatIni?: string;
  passwordBaru?: string;
  konfirmasiPasswordBaru?: string;
}

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

export async function PATCH(request: NextRequest) {
  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return errorResponse("Belum login.", 401);

  let body: GantiPasswordBody;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Body request harus JSON yang valid.", 400);
  }

  const passwordSaatIni = body.passwordSaatIni ?? "";
  const passwordBaru = body.passwordBaru ?? "";
  const konfirmasiPasswordBaru = body.konfirmasiPasswordBaru ?? "";

  if (!passwordSaatIni || !passwordBaru || !konfirmasiPasswordBaru) {
    return errorResponse("Semua field wajib diisi.", 400);
  }
  if (passwordBaru !== konfirmasiPasswordBaru) {
    return errorResponse("Password Baru dan Konfirmasi Password Baru tidak sama.", 400);
  }
  if (passwordBaru.length < MIN_PASSWORD_LENGTH) {
    return errorResponse(`Password Baru minimal ${MIN_PASSWORD_LENGTH} karakter.`, 400);
  }

  // Setiap percobaan memeriksa password dihitung, per akun dan per IP.
  const laju = await tahanLajuGantiPassword(request, session.userId);
  if (laju === "gagal") return errorResponse("Gagal memproses permintaan. Coba lagi nanti.", 500);
  if (laju === "tahan") return errorResponse("Terlalu banyak percobaan. Coba lagi dalam satu jam.", 429);

  const { data: user, error: userError } = await supabaseServer
    .from("users")
    .select("id, nama, email, password_hash")
    .eq("id", session.userId)
    .maybeSingle();

  if (userError || !user) {
    console.error("[pengaturan/ganti-password] query users failed:", userError);
    return errorResponse("Gagal memuat akun kamu. Coba lagi nanti.", 500);
  }

  // Akun yang cuma pernah pakai "Daftar/Login dengan Google" tidak punya password
  // lokal sama sekali (password_hash NULL, lihat db/make_no_wa_password_nullable.sql)
  // — belum ada UI untuk "set password pertama kali" di iterasi ini.
  if (!user.password_hash) {
    return errorResponse(
      "Akun ini belum punya password (dibuat lewat Google) — fitur ganti password belum tersedia untuk akun ini.",
      400,
    );
  }

  const currentValid = await verifyPassword(passwordSaatIni, user.password_hash as string);
  if (!currentValid) {
    return errorResponse("Password saat ini salah.", 401);
  }
  if (passwordBaru === passwordSaatIni) {
    return errorResponse("Password Baru tidak boleh sama dengan password saat ini.", 400);
  }

  const newHash = await hashPassword(passwordBaru);
  const { error: updateError } = await ubahAkunDanCabutSesi(session.userId, { password_hash: newHash });

  if (updateError) {
    console.error("[pengaturan/ganti-password] update failed:", updateError);
    return errorResponse("Gagal menyimpan password baru. Coba lagi nanti.", 500);
  }

  // Kegagalan kirim hanya dicatat (pengirim sudah mencatat sendiri); password sudah berubah.
  try {
    await kirimEmailPasswordDiganti({ email: user.email as string, nama: user.nama as string });
  } catch (error) {
    console.error("[pengaturan/ganti-password] email pemberitahuan gagal:", error);
  }

  const response = NextResponse.json({ success: true });
  response.cookies.set(SESSION_COOKIE_NAME, createSessionToken({ userId: session.userId, role: session.role }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return response;
}
