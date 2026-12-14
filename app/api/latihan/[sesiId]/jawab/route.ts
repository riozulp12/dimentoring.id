import type { NextRequest } from "next/server";
import { bacaPemilik, isUuid } from "@/lib/latihan/identitas";
import {
  bacaBody,
  bodyTerlaluBesar,
  gagal,
  galatServer,
  sesiTidakDitemukan,
  sukses,
  tahanLaju,
  tahanLajuKasar,
  tidakAktif,
  tolakLintasSitus,
} from "@/lib/latihan/http";
import { aksesSiswa, jawabLatihan } from "@/lib/latihan/server";
import { batasJawabPerJam } from "@/lib/shared/latihan/kuota";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

/** POST /api/latihan/[sesiId]/jawab { soalId, jawaban } — nilai di server, sekali per soal. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ sesiId: string }> }) {
  if (!isLatihanSiswaAktif()) return tidakAktif();
  const lintas = tolakLintasSitus(request);
  if (lintas) return lintas;
  const { sesiId } = await params;
  if (!isUuid(sesiId)) return sesiTidakDitemukan();

  // Identitas & batas laju dulu, baru body dibaca.
  const pemilik = await bacaPemilik(request);
  if (pemilik === "gagal") return galatServer();
  if (!pemilik) return sesiTidakDitemukan();
  // Pembatas kasar dulu (sebelum RPC akses), lalu pembatas sesuai tingkat di bawah.
  const kasar = await tahanLajuKasar(pemilik);
  if (kasar) return kasar;
  // Pemegang akses berbayar/Admin dapat batas jam lebih longgar; gagal baca akses = batas standar (aman).
  const akses = pemilik.tipe === "siswa" ? await aksesSiswa(pemilik.id) : [];
  const batas = batasJawabPerJam(akses === "gagal" ? [] : akses.map((a) => a.sumber));
  const tahan = await tahanLaju(request, "jawab", pemilik, batas);
  if (tahan) return tahan;

  const body = await bacaBody(request);
  if (body === "terlalu_besar") return bodyTerlaluBesar();
  const soalId = body?.soalId;
  if (!isUuid(soalId)) return gagal("Soal tidak valid.", 400);

  const r = await jawabLatihan(pemilik, sesiId, soalId, body?.jawaban);
  if (r === "gagal") return galatServer();
  if (r.status === "dicatat") return sukses({ selesai: r.selesai, soal: r.soal });
  if (r.status === "sudah_dijawab") return gagal("Soal ini sudah dijawab.", 409, { kode: r.status });
  if (r.status === "jawaban_tidak_valid") return gagal("Jawaban kosong atau tidak valid.", 400, { kode: r.status });
  return sesiTidakDitemukan();
}
