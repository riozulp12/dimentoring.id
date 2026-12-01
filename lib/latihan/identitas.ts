import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import type { TipePemilik } from "@/lib/shared/latihan/kuota";

/**
 * Siapa pemilik latihan: siswa login (peran dibaca dari user_roles) atau
 * pengunjung anonim (cookie bertanda tangan). Tidak pernah dari body/URL.
 */

/** Awalan __Host-: browser hanya menerimanya dengan Secure, Path=/, tanpa Domain (subdomain tidak bisa menanam). */
export const COOKIE_ANON_LATIHAN = "__Host-dm_latihan_anon";
export const UMUR_COOKIE_ANON_DETIK = 90 * 24 * 60 * 60;

export interface Pemilik {
  tipe: TipePemilik;
  id: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

// Rahasia sama dengan session, tetapi pesan yang ditandatangani diberi awalan tujuan
// (mengandung ":" yang mustahil muncul di data token sesi base64url): token anonim tidak
// bisa dipakai sebagai token sesi, dan sebaliknya.
function tandaTangan(anonId: string, terbit: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET belum di-set di environment.");
  return createHmac("sha256", secret).update(`latihan-anon:v2:${anonId}.${terbit}`).digest("base64url");
}

/** Toleransi beda jam antar instance server. */
const SELISIH_JAM_DETIK = 5 * 60;
const detikSekarang = () => Math.floor(Date.now() / 1000);

/** Token = anonId.waktuTerbit.tandaTangan; waktu terbit ikut ditandatangani. */
export function buatTokenAnon(anonId: string, terbitDetik: number = detikSekarang()): string {
  return `${anonId}.${terbitDetik}.${tandaTangan(anonId, String(terbitDetik))}`;
}

/** anonId bila tanda tangan sah dan umurnya belum lewat 90 hari (diperiksa server, bukan hanya browser). */
export function bacaTokenAnon(token: string | undefined | null): string | null {
  if (!token) return null;
  const [anonId, terbit, tanda, ...sisa] = token.split(".");
  if (sisa.length > 0 || !tanda || !isUuid(anonId) || !/^\d{1,12}$/.test(terbit)) return null;
  const harap = Buffer.from(tandaTangan(anonId, terbit));
  const dapat = Buffer.from(tanda);
  if (dapat.length !== harap.length || !timingSafeEqual(dapat, harap)) return null;
  const umur = detikSekarang() - Number(terbit);
  return umur <= UMUR_COOKIE_ANON_DETIK && umur >= -SELISIH_JAM_DETIK ? anonId : null;
}

/** Cukup `get` — dipenuhi request.cookies (route) maupun cookies() (server component). */
export interface Kuki {
  get(nama: string): { value: string } | undefined;
}

export const anonDariCookie = (kuki: Kuki): string | null => bacaTokenAnon(kuki.get(COOKIE_ANON_LATIHAN)?.value);

export function pemilikAnonBaru(): Pemilik {
  return { tipe: "anon", id: randomUUID() };
}

export function pasangCookieAnon(response: NextResponse, anonId: string): void {
  response.cookies.set(COOKIE_ANON_LATIHAN, buatTokenAnon(anonId), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: UMUR_COOKIE_ANON_DETIK,
  });
}

/**
 * Dipakai sesudah klaim berhasil (tak ada lagi yang perlu diklaim) dan saat logout
 * (orang berikutnya di perangkat yang sama tidak mewarisi latihannya).
 */
export function hapusCookieAnon(response: NextResponse): void {
  // Atribut __Host- (Secure, Path=/) wajib ikut, kalau tidak browser menolak penghapusannya.
  response.cookies.set(COOKIE_ANON_LATIHAN, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
}

/** userId bila ia siswa aktif menurut database; null bila bukan. "gagal" = query error. */
export async function siswaAktif(userId: string): Promise<string | null | "gagal"> {
  const { data, error } = await supabaseServer
    .from("user_roles")
    .select("status")
    .eq("user_id", userId)
    .eq("role_type", "student")
    .maybeSingle();
  if (error) {
    console.error("[latihan] baca peran siswa gagal:", error);
    return "gagal";
  }
  return (data as { status?: string } | null)?.status === "active" ? userId : null;
}

/** null = tidak punya identitas apa pun (belum pernah latihan, tidak login sebagai siswa). */
export async function pemilikDariKuki(kuki: Kuki): Promise<Pemilik | null | "gagal"> {
  const session = verifySessionToken(kuki.get(SESSION_COOKIE_NAME)?.value);
  if (session) {
    const siswa = await siswaAktif(session.userId);
    if (siswa === "gagal") return "gagal";
    if (siswa) return { tipe: "siswa", id: siswa };
  }
  const anonId = anonDariCookie(kuki);
  return anonId ? { tipe: "anon", id: anonId } : null;
}

export const bacaPemilik = (request: NextRequest) => pemilikDariKuki(request.cookies);
