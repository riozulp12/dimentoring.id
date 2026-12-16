import type { NextRequest } from "next/server";
import { bacaPemilik, isUuid } from "@/lib/latihan/identitas";
import { galatServer, sesiTidakDitemukan, sukses, tahanLaju, tidakAktif } from "@/lib/latihan/http";
import { ringkasanSesi } from "@/lib/latihan/server";
import { muatPenawaranHasil } from "@/lib/latihan/titikMasuk";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

/**
 * GET /api/latihan/[sesiId]/penawaran — rekomendasi paket & kelas untuk layar hasil. Hanya membaca; tidak mengubah status
 * pembayaran atau akses. `penawaran: null` = tidak ada yang ditampilkan (bukan siswa/admin, atau tidak ada isi).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ sesiId: string }> }) {
  if (!isLatihanSiswaAktif()) return tidakAktif();
  const { sesiId } = await params;
  if (!isUuid(sesiId)) return sesiTidakDitemukan();

  const pemilik = await bacaPemilik(request);
  if (pemilik === "gagal") return galatServer();
  if (!pemilik) return sesiTidakDitemukan();
  const tahan = await tahanLaju(request, "baca", pemilik);
  if (tahan) return tahan;

  const sesi = await ringkasanSesi(pemilik, sesiId);
  if (sesi === "gagal") return galatServer();
  if (!sesi) return sesiTidakDitemukan();
  return sukses({ penawaran: await muatPenawaranHasil(request.cookies, pemilik, sesi) });
}
