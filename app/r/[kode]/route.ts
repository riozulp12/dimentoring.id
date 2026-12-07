import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { cariPemilikKode } from "@/lib/referral/kodeReferral";
import { COOKIE_REFERRAL, UMUR_COOKIE_REFERRAL_DETIK } from "@/lib/shared/referral";

/**
 * Tracking klik link referral — PRD Bagian 7.1 (FR-R3). Route publik, TIDAK
 * perlu login (link ini yang dibagikan siswa/mentor ke calon referee lewat
 * chat/sosmed). Kode tidak ketemu (salah ketik/kadaluarsa) tetap redirect
 * normal ke /daftar tanpa parameter — bukan error 500, supaya link rusak
 * tidak mem-block calon siswa daftar biasa.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ kode: string }> }) {
  const { kode } = await params;
  const daftarUrl = new URL("/daftar", request.url);

  const referrer = await cariPemilikKode(kode);
  if (!referrer || referrer === "gagal") {
    return NextResponse.redirect(daftarUrl, 302);
  }

  const { error: updateError } = await supabaseServer
    .from("users")
    .update({ referral_click_count: referrer.klik + 1 })
    .eq("id", referrer.id);

  if (updateError) {
    // Gagal update counter TIDAK boleh menghalangi calon siswa lanjut ke
    // form daftar — kode referral tetap diteruskan di bawah.
    console.error("[r/[kode]] update referral_click_count failed:", updateError);
  }

  const redirectUrl = new URL("/daftar", request.url);
  redirectUrl.searchParams.set("ref", referrer.kode);
  const response = NextResponse.redirect(redirectUrl, 302);
  // Titipan untuk jalur Google dari halaman mana pun; hanya server yang membacanya.
  response.cookies.set(COOKIE_REFERRAL, referrer.kode, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: UMUR_COOKIE_REFERRAL_DETIK,
  });
  return response;
}
