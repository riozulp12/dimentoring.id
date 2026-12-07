import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS, createSessionToken } from "@/lib/auth/session";
import { bacaSesi, ubahAkunDanCabutSesi } from "@/lib/auth/sesiAktif";
import { resolveSessionForUser } from "@/lib/auth/resolveSession";
import { generateReferralCode } from "@/lib/auth/generateReferralCode";
import { TRIAL_COOKIE_NAME } from "@/lib/assessment/trial";
import { writeReturnToCookie } from "@/lib/auth/returnToCookie";
import { catatReferral, hapusCookieReferral, pilihKode } from "@/lib/referral/kodeReferral";
import { bacaJejak, catatJejakLogin, pasangCookiePerangkat } from "@/lib/referral/perangkat";
import { COOKIE_REFERRAL } from "@/lib/shared/referral";
import { bacaAtribusi, pilihUtmPendaftaran } from "@/lib/shared/atribusi";
import { verifikasiTokenGoogle } from "@/lib/auth/verifikasiTokenGoogle";
import { menungguVerifikasiDaftar, tandaiTerbukti, verifikasiEmailAktif } from "@/lib/auth/verifikasiEmail";

/**
 * Bridge "Google OAuth sukses -> session aplikasi kita" — dipanggil dari
 * lib/auth/signInWithGoogleIdToken.ts (dan app/auth/callback/page.tsx) sesudah
 * Supabase membuat sesi di browser. Browser mengirim token sesi itu di header
 * Authorization; email & nama diambil dari token yang DIPERIKSA SERVER
 * (lib/auth/verifikasiTokenGoogle.ts), tidak pernah dari body — body bisa diisi
 * siapa saja. SATU rute dipakai baik dari tombol "Daftar dengan Google" (/daftar)
 * maupun "Login dengan Google" (/login) — PRD Bagian 7.0.2/7.0.1 sengaja minta
 * behavior akhirnya IDENTIK di kedua pintu masuk:
 *   - Email belum ada di `users` -> buat akun baru (treat sebagai register,
 *     termasuk kalau dipicu dari tombol Login — "UX lebih ramah daripada nolak").
 *   - Email sudah ada -> treat sebagai Login biasa (cek profiling_selesai lewat
 *     resolveSessionForUser, SAMA dengan app/api/auth/login/route.ts).
 */

interface GoogleCallbackBody {
  /** Hanya pembanding: bila dikirim dan berbeda dari email token, permintaan ditolak. */
  email?: string;
  pendingAssessmentId?: string;
  // PRD Bagian 13 (BARU) — dititipkan dari URL /daftar sebelum redirect ke
  // Google (lihat app/auth/callback/page.tsx), cuma dipakai kalau ini akun BARU.
  utmSource?: string;
  utmCampaign?: string;
  /** Isian kode di /daftar; cuma dipakai kalau ini akun BARU. */
  kodeReferral?: string;
  /** true hanya dari /daftar: bila isian kosong, titipan cookie dari /r/[kode] boleh dipakai. */
  dariDaftar?: boolean;
  /** Path internal tujuan setelah onboarding (alur "Daftar Sekarang" kelas) —
   * dititipkan ke cookie, lihat lib/auth/returnToCookie.ts. Divalidasi di sana. */
  returnTo?: string;
}

function errorResponse(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ success: false, error: message, ...extra }, { status });
}

/**
 * Masuk Google membuktikan pemilik email. Bila akunnya daftar-email yang belum
 * pernah diverifikasi, password yang dipasang pendaftar dibuang dulu: bisa jadi
 * bukan pemilik email ini yang mendaftarkannya. Gagal = akun tetap belum terbukti.
 */
async function buktikanLewatGoogle(userId: string, statusAkun: unknown): Promise<void> {
  const menunggu = await menungguVerifikasiDaftar(userId, statusAkun);
  if (menunggu === "gagal") return;
  if (menunggu) {
    // Sesi yang dipegang pendaftar itu ikut dibatalkan.
    const { error } = await ubahAkunDanCabutSesi(userId, { password_hash: null });
    if (error) {
      console.error("[google-callback] buang password akun belum terverifikasi gagal:", error);
      return;
    }
  }
  await tandaiTerbukti(userId);
}

export async function POST(request: NextRequest) {
  let body: GoogleCallbackBody;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Body request harus JSON yang valid.", 400);
  }

  // Identitas dulu, sebelum database disentuh sama sekali.
  const identitas = await verifikasiTokenGoogle(request.headers.get("authorization"));
  const klaimBody = typeof body?.email === "string" ? body.email.trim().toLowerCase() : null;
  if (!identitas.ok || (klaimBody !== null && klaimBody !== identitas.email)) {
    return errorResponse(
      "Akun Google kamu belum bisa dipastikan. Coba masuk lagi, ya.",
      identitas.ok ? 401 : identitas.status,
    );
  }
  const email = identitas.email;

  const { data: existingUser, error: userQueryError } = await supabaseServer
    .from("users")
    .select("id, profiling_selesai, status_verifikasi_akun")
    .eq("email", email)
    .maybeSingle();

  if (userQueryError) {
    console.error("[google-callback] query users failed:", userQueryError);
    return errorResponse("Gagal memproses login Google. Coba lagi nanti.", 500);
  }

  let userId: string;
  let profilingSelesai: boolean;
  const warnings: string[] = [];
  let buangTitipan = false;
  const jejak = bacaJejak(request);

  if (existingUser) {
    userId = existingUser.id as string;
    profilingSelesai = existingUser.profiling_selesai as boolean;
    if (verifikasiEmailAktif()) await buktikanLewatGoogle(userId, existingUser.status_verifikasi_akun);
  } else {
    // ---- Belum pernah daftar -> buat akun baru (register implisit). ----
    const namaLengkap = identitas.nama || email.split("@")[0];
    // Kosong = NULL di database (dianggap "organic"), bukan default string.
    // Query kosong -> cadangan dari cookie first-touch dm_attr (BR-38).
    const { utmSource, utmCampaign } = pilihUtmPendaftaran(
      body.utmSource,
      body.utmCampaign,
      bacaAtribusi(request.cookies),
    );

    const MAX_REFERRAL_ATTEMPTS = 5;
    let newUser: { id: string } | null = null;
    let insertError: { code?: string; message: string } | null = null;

    for (let attempt = 0; attempt < MAX_REFERRAL_ATTEMPTS; attempt++) {
      const result = await supabaseServer
        .from("users")
        .insert({
          nama: namaLengkap,
          email,
          status_verifikasi_akun: "verified", // Google sudah memverifikasi kepemilikan email ini
          kode_referral: generateReferralCode(namaLengkap),
          utm_source: utmSource,
          utm_campaign: utmCampaign,
        })
        .select("id")
        .single();

      newUser = result.data;
      insertError = result.error;
      if (!insertError) break;
      const isReferralCollision =
        insertError.code === "23505" && insertError.message.includes("kode_referral");
      if (!isReferralCollision) break;
    }

    if (insertError || !newUser) {
      console.error("[google-callback] insert users failed:", insertError);
      return errorResponse("Gagal membuat akun. Coba lagi nanti.", 500);
    }

    userId = newUser.id;
    profilingSelesai = false;

    const { error: gamifikasiError } = await supabaseServer
      .from("gamifikasi_profiles")
      .insert({ user_id: userId });
    if (gamifikasiError) {
      console.error("[google-callback] insert gamifikasi_profiles failed:", gamifikasiError);
      await supabaseServer.from("users").delete().eq("id", userId);
      return errorResponse("Gagal menyiapkan profil gamifikasi. Coba lagi nanti.", 500);
    }

    const titipanReferral = body.dariDaftar === true ? request.cookies.get(COOKIE_REFERRAL)?.value : undefined;
    const pesanReferral = await catatReferral(userId, pilihKode(body.kodeReferral, titipanReferral), jejak);
    if (pesanReferral) warnings.push(pesanReferral);
    // Akun baru sudah dibuat: titipan dibuang di respons apa pun, termasuk galat.
    buangTitipan = request.cookies.has(COOKIE_REFERRAL);
  }

  const previousSession = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  const trialId = request.cookies.get(TRIAL_COOKIE_NAME)?.value ?? null;

  const resolved = await resolveSessionForUser({
    userId,
    profilingSelesai,
    previousSessionUserId: previousSession?.userId ?? null,
    previousSessionRole: previousSession?.role ?? null,
    pendingAssessmentId: body.pendingAssessmentId,
    trialId,
  });

  if (!resolved.ok) {
    const galat = errorResponse(resolved.error, resolved.status, resolved.reason ? { reason: resolved.reason } : undefined);
    if (buangTitipan) hapusCookieReferral(galat);
    return galat;
  }

  await catatJejakLogin(userId, jejak);

  const response = NextResponse.json({
    success: true,
    role: resolved.role,
    redirectTo: resolved.redirectTo,
    ...(resolved.mentorStatus ? { mentorStatus: resolved.mentorStatus } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  });
  if (buangTitipan) hapusCookieReferral(response);
  pasangCookiePerangkat(response, jejak);

  response.cookies.set(SESSION_COOKIE_NAME, createSessionToken({ userId, role: resolved.role }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  // Cuma akun BARU / onboarding belum selesai yang perlu titipan cookie — akun
  // lama langsung diproses resolvePostLoginTarget() di halaman Login lewat query.
  if (resolved.role === "unassigned") {
    writeReturnToCookie(response, body.returnTo);
  }

  return response;
}
