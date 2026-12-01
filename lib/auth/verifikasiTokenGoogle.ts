import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Identitas login Google HANYA boleh berasal dari token sesi Supabase yang
 * diperiksa server di sini — tidak pernah dari body/URL kiriman browser.
 * Ditolak: token tak sah/kedaluwarsa, akun tanpa identitas Google, sesi yang
 * dibuat lewat password/OTP, dan email yang tidak sama dengan email identitas
 * Google atau belum terverifikasi.
 */

export type HasilTokenGoogle =
  | { ok: true; email: string; nama: string | null }
  | { ok: false; status: 401 | 502 };

/** Cara masuk selain OAuth: sesi semacam ini bukan bukti kepemilikan akun Google. */
const BUKAN_OAUTH = new Set([
  "password",
  "otp",
  "magiclink",
  "email/signup",
  "recovery",
  "invite",
  "anonymous",
  "sso/saml",
  "web3",
]);

/** Klaim amr dari token. Hanya dibaca SESUDAH Supabase menyatakan tokennya sah. */
function caraMasuk(token: string): string[] {
  try {
    const isi = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
    if (!Array.isArray(isi?.amr)) return [];
    return isi.amr.map((a: unknown) => String(typeof a === "string" ? a : ((a as { method?: unknown })?.method ?? "")));
  } catch {
    return [];
  }
}

const rapikan = (v: unknown): string => (typeof v === "string" ? v.trim().toLowerCase() : "");

export async function verifikasiTokenGoogle(otorisasi: string | null): Promise<HasilTokenGoogle> {
  const token = /^Bearer ([^\s]+)$/.exec(otorisasi ?? "")?.[1];
  if (!token) return { ok: false, status: 401 };

  let hasil: Awaited<ReturnType<typeof supabaseServer.auth.getUser>>;
  try {
    hasil = await supabaseServer.auth.getUser(token);
  } catch (galat) {
    console.error("[google-callback] pemeriksaan token gagal:", galat);
    return { ok: false, status: 502 };
  }
  const user = hasil.data?.user;
  if (hasil.error || !user) {
    console.error("[google-callback] token ditolak:", hasil.error?.message);
    return { ok: false, status: 401 };
  }

  const cara = caraMasuk(token);
  const email = rapikan(user.email);
  // identity_data diisi Supabase dari Google; pengguna tidak bisa mengubahnya (beda dengan user_metadata).
  const google = (user.identities ?? []).find(
    (i) => i.provider === "google" && rapikan(i.identity_data?.email) === email,
  );
  const sah =
    email !== "" &&
    !!user.email_confirmed_at &&
    !!google &&
    google.identity_data?.email_verified !== false &&
    cara.length > 0 &&
    !cara.some((c) => BUKAN_OAUTH.has(c));
  if (!sah) {
    console.error("[google-callback] identitas Google tidak memenuhi syarat");
    return { ok: false, status: 401 };
  }

  const nama = google.identity_data?.full_name ?? google.identity_data?.name;
  return { ok: true, email, nama: typeof nama === "string" && nama.trim() ? nama.trim() : null };
}
