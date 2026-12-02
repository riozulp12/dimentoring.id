import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { verifySessionToken, type Sesi } from "@/lib/auth/session";

/**
 * SATU pintu pembacaan sesi di server (halaman & rute /api). Selain tanda tangan
 * dan kedaluwarsa, token yang terbit sebelum users.sesi_valid_sejak ditolak —
 * kolom itu diisi saat password berubah (db/add_sesi_valid_sejak.sql).
 * Dibaca paling sering sekali per akun per 60 detik per instance server.
 */

const UMUR_CACHE_MS = 60_000;
const BATAS_ENTRI = 5000;
/** Kode galat "kolom tidak ada": Postgres (baca) dan PostgREST (tulis). */
const KOLOM_TIDAK_ADA = new Set(["42703", "PGRST204"]);

/** sejak = batas terbit (epoch ms); null = akun tidak punya batas. */
const cache = new Map<string, { sejak: number | null; sampai: number }>();

const kolomBelumAda = (galat: { code?: string; message?: string }) =>
  KOLOM_TIDAK_ADA.has(galat.code ?? "") && (galat.message ?? "").includes("sesi_valid_sejak");

async function batasSesi(userId: string): Promise<number | null | "gagal" | "hilang"> {
  const tersimpan = cache.get(userId);
  if (tersimpan && tersimpan.sampai > Date.now()) return tersimpan.sejak;

  const gagalBaca = (galat: unknown) => {
    console.error("[sesi] baca sesi_valid_sejak gagal:", galat);
    // Nilai terakhir masih lebih baik daripada menebak; tanpa nilai = tolak.
    return tersimpan ? tersimpan.sejak : ("gagal" as const);
  };

  let nilai: string | null | undefined;
  const { data, error } = await supabaseServer.from("users").select("sesi_valid_sejak").eq("id", userId).maybeSingle();
  if (error && kolomBelumAda(error)) {
    // Kolom belum ada: cukup pastikan akunnya masih ada.
    const { data: baris, error: galatAda } = await supabaseServer.from("users").select("id").eq("id", userId).maybeSingle();
    if (galatAda) return gagalBaca(galatAda);
    if (!baris) return "hilang";
  } else if (error) {
    return gagalBaca(error);
  } else if (!data) {
    // Akun sudah tidak ada: sesinya tidak boleh lolos. Tidak disimpan di cache.
    return "hilang";
  } else {
    nilai = (data as { sesi_valid_sejak?: string | null }).sesi_valid_sejak;
  }
  const sejak = nilai ? Date.parse(nilai) : null;
  if (cache.size >= BATAS_ENTRI) cache.clear();
  cache.set(userId, { sejak, sampai: Date.now() + UMUR_CACHE_MS });
  return sejak;
}

export async function bacaSesi(token: string | undefined | null): Promise<Sesi | null> {
  const sesi = verifySessionToken(token);
  if (!sesi) return null;
  const sejak = await batasSesi(sesi.userId);
  if (sejak === "gagal" || sejak === "hilang") return null;
  return sejak !== null && sesi.iat < sejak ? null : sesi;
}

/** Buang cache satu akun (atau semuanya). */
export function lupakanSesi(userId?: string): void {
  if (userId === undefined) cache.clear();
  else cache.delete(userId);
}

/**
 * Simpan perubahan akun (password) sekaligus membatalkan semua sesi yang sudah
 * terbit, dalam satu UPDATE, dan menandai SEMUA token reset password akun yang
 * masih aktif sebagai terpakai (tautan lama di email tidak boleh hidup sesudah
 * password berubah). Token dimatikan DULU: bila gagal, password tidak diubah dan
 * pemanggil mendapat galatnya. Bila kolom sesi_valid_sejak belum ada, perubahannya
 * tetap disimpan tanpa pembatalan sesi. Sesi pengganti harus dibuat SESUDAH ini.
 */
export async function ubahAkunDanCabutSesi(userId: string, perubahan: Record<string, unknown>) {
  const { error: galatToken } = await supabaseServer
    .from("password_reset_tokens")
    .update({ used_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("used_at", null);
  if (galatToken) {
    console.error("[sesi] mematikan token reset akun gagal:", galatToken);
    return { error: galatToken };
  }

  const simpan = (isi: Record<string, unknown>) => supabaseServer.from("users").update(isi).eq("id", userId);
  let { error } = await simpan({ ...perubahan, sesi_valid_sejak: new Date().toISOString() });
  if (error && kolomBelumAda(error)) {
    console.warn("[sesi] kolom sesi_valid_sejak belum ada; sesi lama tidak dibatalkan.");
    ({ error } = await simpan(perubahan));
  }
  lupakanSesi(userId);
  return { error };
}
