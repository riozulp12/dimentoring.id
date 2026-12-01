import type { NextResponse } from "next/server";

/**
 * Nama & penghapusan cookie anonim latihan. Sengaja tanpa dependensi (tanpa Supabase,
 * server-only, atau node:crypto) supaya logout tidak ikut memuat modul identitas.
 */

/** Awalan __Host-: browser hanya menerimanya dengan Secure, Path=/, tanpa Domain (subdomain tidak bisa menanam). */
export const COOKIE_ANON_LATIHAN = "__Host-dm_latihan_anon";

/**
 * Dipakai sesudah klaim berhasil (tak ada lagi yang perlu diklaim) dan saat logout
 * (orang berikutnya di perangkat yang sama tidak mewarisi latihannya).
 */
export function hapusCookieAnon(response: NextResponse): void {
  // Atribut __Host- (Secure, Path=/) wajib ikut, kalau tidak browser menolak penghapusannya.
  response.cookies.set(COOKIE_ANON_LATIHAN, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
}
