import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import {
  ROLE_DASHBOARD_PATH,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  createSessionToken,
} from "@/lib/auth/session";
import { bacaJejak, catatJejakLogin, pasangCookiePerangkat } from "@/lib/referral/perangkat";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { resolveSessionForUser } from "@/lib/auth/resolveSession";
import { writeReturnToCookie } from "@/lib/auth/returnToCookie";
import { safeInternalPath } from "@/lib/auth/safeInternalPath";
import { pakaiToken, verifikasiEmailAktif } from "@/lib/auth/verifikasiEmail";
import { bacaBody, tolakLintasSitus } from "@/lib/latihan/http";

/**
 * POST /api/auth/verifikasi { token, lanjut } — dipanggil tombol di halaman tautan
 * (bukan GET, supaya pemindai email tidak menghabiskan token sekali pakai).
 * Sesi baru HANYA untuk akun daftar-email baru; akun lama tidak pernah diberi sesi
 * hanya karena membuka tautan.
 */

const galat = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });
const kirim = (redirectTo: string) => NextResponse.json({ success: true, redirectTo });
const GALAT_SERVER = "Verifikasi belum berhasil. Coba lagi sebentar, ya.";

export async function POST(request: NextRequest) {
  if (!verifikasiEmailAktif()) return galat("Tidak ditemukan.", 404);
  const lintas = tolakLintasSitus(request);
  if (lintas) return lintas;
  const body = await bacaBody(request);
  if (body === "terlalu_besar" || !body) return galat("Permintaan tidak valid.", 400);

  const hasil = await pakaiToken(body.token);
  if (hasil.status === "ditolak") {
    return galat("Tautan ini sudah tidak berlaku. Kalau emailmu sudah terverifikasi, langsung masuk saja.", 410);
  }
  if (hasil.status !== "dipakai") return galat(GALAT_SERVER, 500);

  const tujuan = typeof body.lanjut === "string" ? safeInternalPath(body.lanjut) : null;
  const sesi = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (sesi?.userId === hasil.userId) {
    return kirim(sesi.role === "unassigned" ? ROLE_DASHBOARD_PATH.unassigned : (tujuan ?? ROLE_DASHBOARD_PATH[sesi.role]));
  }
  const keLogin = tujuan ? `/login?returnTo=${encodeURIComponent(tujuan)}` : "/login";
  if (!hasil.akunBaru) return kirim(keLogin);

  const akun = await supabaseServer.from("users").select("profiling_selesai").eq("id", hasil.userId).maybeSingle();
  if (akun.error || !akun.data) return kirim(keLogin);
  const resolved = await resolveSessionForUser({
    userId: hasil.userId,
    profilingSelesai: (akun.data as { profiling_selesai?: boolean }).profiling_selesai === true,
    previousSessionUserId: null,
    previousSessionRole: null,
  });
  if (!resolved.ok) return kirim(keLogin);

  const response = kirim(resolved.role === "student" ? (tujuan ?? resolved.redirectTo) : resolved.redirectTo);
  const jejak = bacaJejak(request);
  await catatJejakLogin(hasil.userId, jejak);
  pasangCookiePerangkat(response, jejak);
  response.cookies.set(SESSION_COOKIE_NAME, createSessionToken({ userId: hasil.userId, role: resolved.role }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  // Akun baru mengisi profil dulu; tujuan semula dititipkan sampai selesai.
  if (resolved.role === "unassigned") writeReturnToCookie(response, tujuan);
  return response;
}
