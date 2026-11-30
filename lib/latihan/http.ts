import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ambilIp, cekRateLimit, hashIp } from "@/lib/shared/rateLimit";
import { BATAS_LAJU_LATIHAN } from "@/lib/shared/latihan/kuota";
import type { Pemilik } from "@/lib/latihan/identitas";

/** Bentuk respons & batas laju bersama rute /api/latihan/*. Tidak ada respons yang boleh di-cache. */

const HEADER = { "Cache-Control": "private, no-store" };

export const sukses = (isi: Record<string, unknown>) => NextResponse.json({ success: true, ...isi }, { headers: HEADER });

export const gagal = (error: string, status: number, isi: Record<string, unknown> = {}) =>
  NextResponse.json({ success: false, error, ...isi }, { status, headers: HEADER });

/** Saklar mati: seolah rutenya tidak ada. */
export const tidakAktif = () => gagal("Tidak ditemukan.", 404);
export const sesiTidakDitemukan = () => gagal("Latihan tidak ditemukan.", 404);
export const galatServer = () => gagal("Gagal memproses latihan. Coba lagi nanti.", 500);

export async function bacaBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  const body = await request.json().catch(() => null);
  return typeof body === "object" && body !== null && !Array.isArray(body) ? body : null;
}

/** null = boleh lanjut; selain itu respons 429/500 yang harus dikembalikan. */
export async function tahanLaju(
  request: NextRequest,
  aksi: keyof typeof BATAS_LAJU_LATIHAN,
  pemilik: Pemilik | null,
): Promise<NextResponse | null> {
  const batas = BATAS_LAJU_LATIHAN[aksi];
  const boleh = await cekRateLimit([
    ...(pemilik ? [{ kunci: `latihan-${aksi}:${pemilik.tipe}:${pemilik.id}`, batas: batas.perPemilik }] : []),
    { kunci: `latihan-${aksi}:ip:${hashIp(ambilIp(request) ?? "tidak-diketahui")}`, batas: batas.perIp },
  ]);
  if (boleh === "gagal") return galatServer();
  return boleh ? null : gagal("Terlalu banyak percobaan. Coba lagi dalam satu jam.", 429);
}
