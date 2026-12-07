import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { cariPemilikKode } from "@/lib/referral/kodeReferral";
import { bacaJejak, catatJejakLogin, pasangCookiePerangkat } from "@/lib/referral/perangkat";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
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

  const jejak = bacaJejak(request);
  const referrer = await cariPemilikKode(kode);
  if (!referrer || referrer === "gagal") {
    const tanpaKode = NextResponse.redirect(daftarUrl, 302);
    pasangCookiePerangkat(tanpaKode, jejak);
    return tanpaKode;
  }

  // Pemilik kode membuka tautannya sendiri saat masih login: perangkat ini dicatat miliknya.
  const sesi = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (sesi?.userId === referrer.id) await catatJejakLogin(referrer.id, jejak);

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
  pasangCookiePerangkat(response, jejak);
  return response;
}
