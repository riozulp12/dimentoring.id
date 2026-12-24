import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, requireAdminAktif } from "@/lib/admin/enrollmentManual";
import { getDiajakAmbassador, getRekapAmbassador } from "@/lib/admin/rekapAmbassador";
import { parseFilterRekap } from "@/lib/shared/rekapAmbassador";

/**
 * GET /api/admin/rekap-ambassador — baca-saja. Tanpa ?pengajak: ringkasan + tabel per halaman.
 * Dengan ?pengajak=<id>: daftar yang diajak (nama disamarkan).
 */
const POLA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const galat = (pesan: string, status: number) => NextResponse.json({ success: false, error: pesan }, { status });

export async function GET(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);

  const filter = parseFilterRekap(request.nextUrl.searchParams);
  const pengajak = request.nextUrl.searchParams.get("pengajak");
  if (pengajak !== null) {
    if (!POLA_ID.test(pengajak)) return galat("Pengajak tidak valid.", 400);
    const diajak = await getDiajakAmbassador(pengajak, filter);
    if (diajak === "gagal") return galat("Gagal memuat daftar. Coba lagi nanti.", 500);
    return NextResponse.json({ success: true, diajak });
  }

  const rekap = await getRekapAmbassador(filter);
  if (rekap === "gagal") return galat("Gagal memuat rekap. Coba lagi nanti.", 500);
  return NextResponse.json({ success: true, ...rekap });
}
