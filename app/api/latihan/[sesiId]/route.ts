import type { NextRequest } from "next/server";
import { bacaPemilik, isUuid } from "@/lib/latihan/identitas";
import { galatServer, sesiTidakDitemukan, sukses, tahanLaju, tidakAktif } from "@/lib/latihan/http";
import { bacaLatihan } from "@/lib/latihan/server";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

/** GET /api/latihan/[sesiId] — soal sesi milik pemanggil. Kunci hanya untuk yang sudah dijawab. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ sesiId: string }> }) {
  if (!isLatihanSiswaAktif()) return tidakAktif();
  const { sesiId } = await params;
  if (!isUuid(sesiId)) return sesiTidakDitemukan();

  const pemilik = await bacaPemilik(request);
  if (pemilik === "gagal") return galatServer();
  if (!pemilik) return sesiTidakDitemukan();
  const tahan = await tahanLaju(request, "baca", pemilik);
  if (tahan) return tahan;

  const sesi = await bacaLatihan(pemilik, sesiId);
  if (sesi === "gagal") return galatServer();
  return sesi ? sukses({ sesi }) : sesiTidakDitemukan();
}
