import type { NextRequest } from "next/server";
import { bacaPemilik, isUuid, pasangCookieAnon, pemilikAnonBaru, type Pemilik } from "@/lib/latihan/identitas";
import {
  bacaBody,
  bodyTerlaluBesar,
  gagal,
  galatServer,
  sukses,
  tahanAkunBaru,
  tahanAnonBaru,
  tahanBelumTerverifikasi,
  tahanLaju,
  tidakAktif,
  tolakLintasSitus,
} from "@/lib/latihan/http";
import { mulaiLatihan } from "@/lib/latihan/server";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

/** POST /api/latihan/mulai { subtesId } — mulai atau lanjutkan latihan. Publik (anonim boleh). */
export async function POST(request: NextRequest) {
  if (!isLatihanSiswaAktif()) return tidakAktif();
  const lintas = tolakLintasSitus(request);
  if (lintas) return lintas;

  // Identitas & batas laju dulu, baru body dibaca.
  const dikenal = await bacaPemilik(request);
  if (dikenal === "gagal") return galatServer();
  const tahan = await tahanLaju(request, "mulai", dikenal);
  if (tahan) return tahan;

  const body = await bacaBody(request);
  if (body === "terlalu_besar") return bodyTerlaluBesar();
  const subtesId = body?.subtesId;
  if (!isUuid(subtesId)) return gagal("Pilih subtes yang valid.", 400);

  if (!dikenal) {
    const penuh = await tahanAnonBaru(request);
    if (penuh) return penuh;
  } else if (dikenal.tipe === "siswa") {
    // Verifikasi dulu: akun yang belum terbukti tidak memakan jatah akun baru per IP.
    const ditahan = (await tahanBelumTerverifikasi(dikenal.id)) ?? (await tahanAkunBaru(request, dikenal.id));
    if (ditahan) return ditahan;
  }
  const pemilik = dikenal ?? pemilikAnonBaru();
  const response = await jalankan(pemilik, subtesId);
  // Identitas baru sudah dihitung pada batas per IP: selalu diberi cookie supaya tidak dihitung lagi.
  if (!dikenal) pasangCookieAnon(response, pemilik.id);
  return response;
}

async function jalankan(pemilik: Pemilik, subtesId: string) {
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
  return sukses({
    sesiId: r.sesiId,
    dilanjutkan: r.status === "dilanjutkan",
    stokMenipis: r.stokMenipis,
    kuota: r.kuota,
  });
}
