import type { NextRequest } from "next/server";
import { bacaPemilik, isUuid, pasangCookieAnon, pemilikAnonBaru } from "@/lib/latihan/identitas";
import { bacaBody, gagal, galatServer, sukses, tahanLaju, tidakAktif } from "@/lib/latihan/http";
import { mulaiLatihan } from "@/lib/latihan/server";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

/** POST /api/latihan/mulai { subtesId } — mulai atau lanjutkan latihan. Publik (anonim boleh). */
export async function POST(request: NextRequest) {
  if (!isLatihanSiswaAktif()) return tidakAktif();
  const subtesId = (await bacaBody(request))?.subtesId;
  if (!isUuid(subtesId)) return gagal("Pilih subtes yang valid.", 400);

  const dikenal = await bacaPemilik(request);
  if (dikenal === "gagal") return galatServer();
  const tahan = await tahanLaju(request, "mulai", dikenal);
  if (tahan) return tahan;

  const pemilik = dikenal ?? pemilikAnonBaru();
  const r = await mulaiLatihan(pemilik, subtesId);
  if (r === "gagal") return galatServer();

  if (r.status === "soal_belum_tersedia") {
    return gagal("Soal untuk subtes ini belum tersedia.", 409, { kode: r.status });
  }
  if (r.status === "kuota_habis") {
    return gagal("Jatah latihan gratis sudah habis.", 403, {
      kode: r.status,
      kuota: r.kuota,
      perluLogin: pemilik.tipe === "anon",
    });
  }
  const response = sukses({
    sesiId: r.sesiId,
    dilanjutkan: r.status === "dilanjutkan",
    stokMenipis: r.stokMenipis,
    kuota: r.kuota,
  });
  // Cookie anonim baru hanya dipasang saat benar-benar punya sesi.
  if (!dikenal) pasangCookieAnon(response, pemilik.id);
  return response;
}
