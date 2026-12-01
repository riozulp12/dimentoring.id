import type { NextRequest } from "next/server";
import { bacaPemilik } from "@/lib/latihan/identitas";
import { galatServer, sukses, tahanLaju, tidakAktif } from "@/lib/latihan/http";
import { kuotaLatihan } from "@/lib/latihan/server";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

/** GET /api/latihan/kuota — sisa jatah latihan pemanggil. Tidak membuat identitas atau sesi. */
export async function GET(request: NextRequest) {
  if (!isLatihanSiswaAktif()) return tidakAktif();
  const pemilik = await bacaPemilik(request);
  if (pemilik === "gagal") return galatServer();
  const tahan = await tahanLaju(request, "baca", pemilik);
  if (tahan) return tahan;

  const kuota = await kuotaLatihan(pemilik);
  return kuota === "gagal" ? galatServer() : sukses({ kuota });
}
