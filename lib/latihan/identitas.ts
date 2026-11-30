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

export const COOKIE_ANON_LATIHAN = "dm_latihan_anon";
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
function tandaTangan(anonId: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET belum di-set di environment.");
  return createHmac("sha256", secret).update(`latihan-anon:v1:${anonId}`).digest("base64url");
}

export function buatTokenAnon(anonId: string): string {
  return `${anonId}.${tandaTangan(anonId)}`;
}

export function bacaTokenAnon(token: string | undefined | null): string | null {
  if (!token) return null;
  const [anonId, tanda, ...sisa] = token.split(".");
  if (sisa.length > 0 || !tanda || !isUuid(anonId)) return null;
  const harap = Buffer.from(tandaTangan(anonId));
  const dapat = Buffer.from(tanda);
  return dapat.length === harap.length && timingSafeEqual(dapat, harap) ? anonId : null;
}

export const anonDariCookie = (request: NextRequest): string | null =>
  bacaTokenAnon(request.cookies.get(COOKIE_ANON_LATIHAN)?.value);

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
export async function bacaPemilik(request: NextRequest): Promise<Pemilik | null | "gagal"> {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (session) {
    const siswa = await siswaAktif(session.userId);
    if (siswa === "gagal") return "gagal";
    if (siswa) return { tipe: "siswa", id: siswa };
  }
  const anonId = anonDariCookie(request);
  return anonId ? { tipe: "anon", id: anonId } : null;
}
