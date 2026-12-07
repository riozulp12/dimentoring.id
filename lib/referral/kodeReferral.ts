import "server-only";
import type { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { bakukanKode, COOKIE_REFERRAL, PESAN_KODE_GAGAL_DICATAT, PESAN_KODE_TIDAK_DIKENALI } from "@/lib/shared/referral";

export interface PemilikKode {
  id: string;
  kode: string;
  klik: number;
}

/** Pencocokan mengabaikan huruf besar/kecil. "gagal" = query galat (bukan "tidak ada"). */
export async function cariPemilikKode(mentah: unknown): Promise<PemilikKode | null | "gagal"> {
  const kode = bakukanKode(mentah);
  if (!kode) return null;
  const { data, error } = await supabaseServer
    .from("users")
    .select("id, kode_referral, referral_click_count")
    .ilike("kode_referral", kode) // aman: bakukanKode menolak % dan _
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[referral] cari pemilik kode gagal:", error);
    return "gagal";
  }
  if (!data) return null;
  return { id: data.id as string, kode: data.kode_referral as string, klik: Number(data.referral_click_count ?? 0) };
}

/**
 * Catat referral untuk akun yang BARU dibuat. Tidak pernah menggagalkan pendaftaran:
 * kembaliannya pesan untuk pengguna, atau null bila tercatat / tidak ada kode.
 */
export async function catatReferral(refereeId: string, mentah: unknown): Promise<string | null> {
  if (typeof mentah !== "string" || !mentah.trim()) return null;
  const pemilik = await cariPemilikKode(mentah);
  if (pemilik === "gagal") return PESAN_KODE_GAGAL_DICATAT;
  if (!pemilik || pemilik.id === refereeId) return PESAN_KODE_TIDAK_DIKENALI;

  const { error } = await supabaseServer.from("referrals").insert({
    referrer_id: pemilik.id,
    referee_id: refereeId,
    kode_referral: pemilik.kode,
    status: "terdaftar",
  });
  if (error) {
    console.error("[referral] insert referrals gagal:", error);
    return PESAN_KODE_GAGAL_DICATAT;
  }
  return null;
}

/** Isian pengguna menang; kosong atau tidak dikirim = titipan cookie dari /r/[kode]. */
export function pilihKode(isian: unknown, titipan: string | undefined): unknown {
  return typeof isian === "string" && isian.trim() ? isian : titipan;
}

export function hapusCookieReferral(response: NextResponse): void {
  response.cookies.set(COOKIE_REFERRAL, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
}
