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
import { periksaTurnstile, turnstileAktif } from "@/lib/auth/turnstile";
import { ambilIp } from "@/lib/shared/rateLimit";
import { aksesSiswa, aksesUntukSubtes, mulaiLatihan, subtesBolehDilatih } from "@/lib/latihan/server";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";
import { bacaPenjualanAktif } from "@/lib/latihan/penjualan";
import { PESAN_BONUS_HABIS } from "@/lib/shared/latihan/klien";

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
  // Hanya subtes yang ditampilkan di halaman pilih (kategori SNBT); selain itu ditolak ramah.
  const boleh = await subtesBolehDilatih(subtesId);
  if (boleh === "gagal") return galatServer();
  if (!boleh) return gagal("Pilih subtes yang valid.", 400);

  if (!dikenal) {
    // Identitas anonim baru butuh lolos Turnstile (bila kuncinya terpasang) SEBELUM dihitung
    // pada batas per IP. Yang sudah punya cookie anon sah atau login sebagai siswa tidak ke sini.
    if (turnstileAktif()) {
      const cek = await periksaTurnstile(body?.captchaToken, ambilIp(request));
      if (cek === "gagal") {
        return gagal("Pemeriksaan keamanan sedang tidak bisa dihubungi. Coba lagi sebentar, ya.", 503, { kode: "captcha" });
      }
      if (cek === "ditolak") return gagal("Pemeriksaan keamanan belum berhasil. Coba lagi, ya.", 400, { kode: "captcha" });
    }
    const penuh = await tahanAnonBaru(request);
    if (penuh) return penuh;
  } else if (dikenal.tipe === "siswa") {
    // Verifikasi dulu: akun yang belum terbukti tidak memakan jatah akun baru per IP.
    const belum = await tahanBelumTerverifikasi(dikenal.id);
    if (belum) return belum;
    // Pemegang akses berbayar tidak memakai jatah gratis, jadi tidak dihitung sebagai akun baru per IP.
    const akses = await aksesSiswa(dikenal.id);
    if (akses === "gagal" || aksesUntukSubtes(akses, subtesId).length === 0) {
      const penuh = await tahanAkunBaru(request, dikenal.id);
      if (penuh) return penuh;
    }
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
  if (r.status === "kuota_bonus_habis") {
    // Tombol lihat akses penuh hanya muncul bila Penjualan aktif menyala (bendera database, sama dengan titik masuk lain).
    return gagal(PESAN_BONUS_HABIS, 403, { kode: r.status, bonus: r.bonus, tawarkanPaket: await bacaPenjualanAktif() });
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
    ...(r.bonus ? { bonus: r.bonus } : {}),
  });
}
