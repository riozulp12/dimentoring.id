import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { getPendaftaranBelumLengkap } from "@/lib/admin/pendaftaranBelumLengkap";

/** Muat ulang daftar "Belum Lengkap" di Manajemen Siswa — khusus Admin. */

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

export async function GET(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return errorResponse("Belum login.", 401);
  }
  if (session.role !== "admin") {
    return errorResponse("Cuma Admin yang bisa melihat daftar ini.", 403);
  }

  const data = await getPendaftaranBelumLengkap();
  if (!data.ok) {
    return errorResponse("Daftar belum bisa dimuat. Coba lagi sebentar lagi.", 500);
  }

  return NextResponse.json(
    { success: true, items: data.items, jumlah: data.jumlah },
    { headers: { "Cache-Control": "no-store" } },
  );
}
