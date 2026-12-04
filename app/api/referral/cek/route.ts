import { NextRequest, NextResponse } from "next/server";
import { cariPemilikKode } from "@/lib/referral/kodeReferral";

/**
 * Pemeriksaan kode sebelum mendaftar. Hanya menjawab dikenal/tidak — informasi
 * yang sama sudah terbuka lewat /r/[kode]. Tidak ada identitas pemilik.
 */
export async function GET(request: NextRequest) {
  const pemilik = await cariPemilikKode(request.nextUrl.searchParams.get("kode"));
  if (pemilik === "gagal") return NextResponse.json({ error: "Gagal memeriksa kode." }, { status: 500 });
  return NextResponse.json({ dikenal: pemilik !== null });
}
