import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Bridge ID token dari Google Identity Services -> sesi aplikasi kita.
 * Dipakai bareng components/auth/GoogleSignInButton.tsx dari /login & /daftar.
 *
 * BEDA dari alur lama (app/auth/callback/page.tsx, authorization code + PKCE):
 * signInWithIdToken() memverifikasi ID token Google LANGSUNG (JWT signature,
 * audience = client_id, issuer, expiry) tanpa exchange code/flow_state di
 * server Supabase sama sekali -> tidak kena bug "flow_state_not_found". Tidak
 * ada redirect, jadi tidak perlu halaman perantara /auth/callback untuk alur ini.
 *
 * Setelah sesi Supabase Auth didapat (email sudah diverifikasi Google), POST
 * ke /api/auth/google-callback yang SAMA dengan alur lama — endpoint itu generik,
 * cuma butuh email terverifikasi + nama, tidak peduli mekanisme OAuth di baliknya.
 * Sesi Supabase Auth dibuang (signOut) setelahnya, sama seperti alur lama:
 * identitas aplikasi SELALU dari cookie session sendiri (lib/auth/session.ts).
 */

interface SignInWithGoogleIdTokenParams {
  supabase: SupabaseClient;
  idToken: string;
  pendingAssessmentId?: string;
  utmSource?: string;
  utmCampaign?: string;
  /** Isi field kode di /daftar. */
  kodeReferral?: string;
  /** Hanya /daftar: server boleh memakai titipan tautan /r/ bila kode kosong. */
  dariDaftar?: boolean;
  /** Diteruskan ke google-callback — dititipkan ke cookie HANYA kalau akun
   * baru/onboarding belum selesai (lib/auth/returnToCookie.ts). */
  returnTo?: string;
}

interface SignInWithGoogleIdTokenResult {
  success: boolean;
  error?: string;
  redirectTo?: string;
  /** Role aktif yang di-resolve server — dipakai halaman Login untuk
   * memutuskan apakah param `returnTo` dihormati (cuma untuk siswa). */
  role?: string;
  /** Pesan non-fatal dari server (mis. kode referral tidak dikenali). */
  warnings?: string[];
}

export async function signInWithGoogleIdToken({
  supabase,
  idToken,
  pendingAssessmentId,
  utmSource,
  utmCampaign,
  kodeReferral,
  dariDaftar,
  returnTo,
}: SignInWithGoogleIdTokenParams): Promise<SignInWithGoogleIdTokenResult> {
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: "google",
    token: idToken,
  });

  if (error || !data.session?.user.email) {
    console.error("[signInWithGoogleIdToken] signInWithIdToken gagal:", error);
    return { success: false, error: "Gagal login dengan Google. Coba lagi nanti." };
  }

  const email = data.session.user.email;

  let json: { success: boolean; error?: string; redirectTo?: string; role?: string; warnings?: string[] };
  try {
    const response = await fetch("/api/auth/google-callback", {
      method: "POST",
      // Server memeriksa token ini; email di body hanya pembanding.
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ email, pendingAssessmentId, utmSource, utmCampaign, kodeReferral, dariDaftar, returnTo }),
    });
    json = await response.json();
  } catch (postError) {
    console.error("[signInWithGoogleIdToken] POST /api/auth/google-callback gagal:", postError);
    await supabase.auth.signOut();
    return { success: false, error: "Gagal terhubung ke server. Periksa koneksi internet kamu." };
  }

  // Sesi Supabase Auth sudah tidak diperlukan lagi setelah titik ini.
  await supabase.auth.signOut();

  if (!json.success || !json.redirectTo) {
    return { success: false, error: json.error ?? "Gagal login dengan Google. Coba lagi nanti." };
  }

  return { success: true, redirectTo: json.redirectTo, role: json.role, warnings: json.warnings };
}
