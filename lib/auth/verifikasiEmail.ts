import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { supabaseServer } from "@/lib/supabase/server";
import { MASA_TAUTAN_JAM } from "@/lib/shared/verifikasiEmail";

/**
 * Verifikasi kepemilikan email (tabel verification_tokens, tanpa migrasi).
 *
 * - Token acak 32 byte; yang disimpan hanya "<jenis>:<sha256>". Sekali pakai, 24 jam.
 * - Bukti email = baris dengan used_at terisi. used_at TIDAK dipakai untuk
 *   mematikan token lama (itu lewat expired_at).
 * - "daftar:" menandai akun yang dibuat saat verifikasi aktif: hanya akun itu yang
 *   tertahan di login sampai mengklik tautan. Akun lama tidak pernah dikunci.
 */

/** Saklar eksplisit: RESEND_API_KEY sudah dipakai fitur lain, jadi tidak boleh menyalakan sendiri. */
export const verifikasiEmailAktif = (): boolean =>
  process.env.VERIFIKASI_EMAIL_AKTIF === "true" && !!process.env.RESEND_API_KEY;

export type JenisToken = "daftar" | "ulang";
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

interface BarisToken {
  token: string;
  used_at: string | null;
}

async function tokenAkun(userId: string): Promise<BarisToken[] | "gagal"> {
  const { data, error } = await supabaseServer
    .from("verification_tokens")
    .select("token, used_at")
    .eq("user_id", userId)
    .eq("channel", "email");
  if (error) {
    console.error("[verifikasi-email] baca token gagal:", error);
    return "gagal";
  }
  return (data ?? []) as BarisToken[];
}

/** Akun Google (tanpa password) dianggap terbukti. */
export async function emailTerbukti(userId: string): Promise<boolean | "gagal"> {
  const { data, error } = await supabaseServer.from("users").select("password_hash").eq("id", userId).maybeSingle();
  if (error || !data) {
    console.error("[verifikasi-email] baca akun gagal:", error);
    return "gagal";
  }
  if (!(data as { password_hash?: string | null }).password_hash) return true;
  const baris = await tokenAkun(userId);
  return baris === "gagal" ? "gagal" : baris.some((b) => !!b.used_at);
}

/** true = akun daftar-email baru yang belum mengklik tautannya (statusAkun dari tabel users). */
export async function menungguVerifikasiDaftar(userId: string, statusAkun: unknown): Promise<boolean | "gagal"> {
  if (statusAkun !== "unverified") return false;
  const baris = await tokenAkun(userId);
  return baris === "gagal" ? "gagal" : baris.some((b) => b.token.startsWith("daftar:"));
}

/** Buat token baru dan matikan yang lama. null = gagal disimpan. */
export async function buatTokenVerifikasi(userId: string, jenis: JenisToken): Promise<string | null> {
  const lama = await supabaseServer
    .from("verification_tokens")
    .update({ expired_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("used_at", null);
  if (lama.error) console.error("[verifikasi-email] mematikan token lama gagal:", lama.error);

  const token = randomBytes(32).toString("hex");
  const { error } = await supabaseServer.from("verification_tokens").insert({
    user_id: userId,
    token: `${jenis}:${hash(token)}`,
    channel: "email",
    expired_at: new Date(Date.now() + MASA_TAUTAN_JAM * 60 * 60 * 1000).toISOString(),
    used_at: null,
  });
  if (error) {
    console.error("[verifikasi-email] simpan token gagal:", error);
    return null;
  }
  return token;
}

async function tandaiAkunTerverifikasi(userId: string): Promise<boolean> {
  const { error } = await supabaseServer.from("users").update({ status_verifikasi_akun: "verified" }).eq("id", userId);
  if (error) console.error("[verifikasi-email] ubah status akun gagal:", error);
  return !error;
}

export type HasilPakai = { status: "dipakai"; userId: string; akunBaru: boolean } | { status: "ditolak" | "gagal" };

/** Konsumsi token: satu UPDATE bersyarat, jadi hanya satu permintaan yang berhasil. */
export async function pakaiToken(token: unknown): Promise<HasilPakai> {
  if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) return { status: "ditolak" };
  const sekarang = new Date().toISOString();
  const { data, error } = await supabaseServer
    .from("verification_tokens")
    .update({ used_at: sekarang })
    .in("token", [`daftar:${hash(token)}`, `ulang:${hash(token)}`])
    .is("used_at", null)
    .gt("expired_at", sekarang)
    .select("user_id")
    .maybeSingle();
  if (error) {
    console.error("[verifikasi-email] pakai token gagal:", error);
    return { status: "gagal" };
  }
  if (!data) return { status: "ditolak" };
  const userId = (data as { user_id: string }).user_id;

  const akun = await supabaseServer.from("users").select("status_verifikasi_akun").eq("id", userId).maybeSingle();
  if (akun.error || !akun.data) return { status: "gagal" };
  const status = (akun.data as { status_verifikasi_akun?: string }).status_verifikasi_akun;
  const akunBaru = await menungguVerifikasiDaftar(userId, status);
  if (akunBaru === "gagal" || !(await tandaiAkunTerverifikasi(userId))) return { status: "gagal" };
  return { status: "dipakai", userId, akunBaru };
}

/** Catat bukti dari jalur lain (masuk Google, reset password lewat email). */
export async function tandaiTerbukti(userId: string): Promise<boolean> {
  const baris = await tokenAkun(userId);
  if (baris === "gagal") return false;
  if (!baris.some((b) => !!b.used_at)) {
    const sekarang = new Date().toISOString();
    const { error } = await supabaseServer.from("verification_tokens").insert({
      user_id: userId,
      token: `bukti:${randomBytes(32).toString("hex")}`,
      channel: "email",
      expired_at: sekarang,
      used_at: sekarang,
    });
    if (error) {
      console.error("[verifikasi-email] catat bukti gagal:", error);
      return false;
    }
  }
  return tandaiAkunTerverifikasi(userId);
}
