import type { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { hapusCookieAnon } from "@/lib/latihan/cookieAnon";
import { anonDariCookie, siswaAktif } from "@/lib/latihan/identitas";
import { gagal, galatServer, sukses, tahanLaju, tidakAktif, tolakLintasSitus } from "@/lib/latihan/http";
import { klaimLatihanAnon } from "@/lib/latihan/server";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";
import { KUOTA_LATIHAN } from "@/lib/shared/latihan/kuota";

/**
 * POST /api/latihan/klaim — dipanggil sesudah login: pindahkan latihan anonim browser ini ke
 * akun siswa. Kedua identitas berasal dari cookie bertanda tangan; body tidak dibaca.
 */
export async function POST(request: NextRequest) {
  if (!isLatihanSiswaAktif()) return tidakAktif();
  const lintas = tolakLintasSitus(request);
  if (lintas) return lintas;
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return gagal("Masuk dulu untuk menyimpan latihanmu.", 401);
  const siswa = await siswaAktif(session.userId);
  if (siswa === "gagal") return galatServer();
  if (!siswa) return gagal("Hanya akun Siswa yang bisa menyimpan latihan.", 403);
  const tahan = await tahanLaju(request, "klaim", { tipe: "siswa", id: siswa });
  if (tahan) return tahan;

  const anonId = anonDariCookie(request.cookies);
  if (!anonId) return sukses({ dipindahkan: 0, tersisa: 0 });

  const r = await klaimLatihanAnon(anonId, siswa);
  if (r === "gagal") return galatServer();
  const response = sukses({
    dipindahkan: r.dipindahkan,
    tersisa: r.tersisa,
    kuota: { terpakai: r.terpakai, batas: KUOTA_LATIHAN.TOTAL },
  });
  // Klaim berhasil (walau 0 sesi): tidak ada lagi yang perlu diklaim dari browser ini.
  // Bila gagal, cookie dipertahankan supaya bisa dicoba lagi.
  hapusCookieAnon(response);
  return response;
}
