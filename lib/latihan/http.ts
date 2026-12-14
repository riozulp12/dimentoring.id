import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { ambilIp, hashIp } from "@/lib/shared/rateLimit";
import {
  BATAS_AKUN_BARU,
  BATAS_ANON_BARU,
  BATAS_JAWAB_KASAR_PER_JAM,
  BATAS_LAJU_LATIHAN,
  JENDELA_LAJU_DETIK,
} from "@/lib/shared/latihan/kuota";
import type { Pemilik } from "@/lib/latihan/identitas";
import { kuotaLatihan } from "@/lib/latihan/server";
import { emailTerbukti, verifikasiEmailAktif } from "@/lib/auth/verifikasiEmail";
import { PESAN_PERLU_VERIFIKASI } from "@/lib/shared/verifikasiEmail";

/** Bentuk respons & penjaga bersama rute /api/latihan/*. Tidak ada respons yang boleh di-cache. */

const HEADER = { "Cache-Control": "private, no-store" };

export const sukses = (isi: Record<string, unknown>) => NextResponse.json({ success: true, ...isi }, { headers: HEADER });

export const gagal = (error: string, status: number, isi: Record<string, unknown> = {}) =>
  NextResponse.json({ success: false, error, ...isi }, { status, headers: HEADER });

/** Saklar mati: seolah rutenya tidak ada. */
export const tidakAktif = () => gagal("Tidak ditemukan.", 404);
export const sesiTidakDitemukan = () => gagal("Latihan tidak ditemukan.", 404);
export const galatServer = () => gagal("Gagal memproses latihan. Coba lagi nanti.", 500);
export const bodyTerlaluBesar = () => gagal("Kiriman terlalu besar.", 413);

/**
 * Penjaga CSRF untuk semua POST, dipanggil sebelum apa pun dibaca atau ditulis.
 * Content-Type JSON memaksa preflight pada permintaan lintas asal; Origin /
 * Sec-Fetch-Site harus menunjukkan situs ini. null = boleh lanjut.
 */
export function tolakLintasSitus(request: NextRequest): NextResponse | null {
  const situs = request.headers.get("sec-fetch-site");
  const asal = request.headers.get("origin");
  let sah = situs !== "cross-site" && situs !== "none";
  if (sah && asal !== null) {
    // Host Origin harus sama dengan host yang dituju ("null" atau bukan URL = ditolak).
    sah = URL.canParse(asal) && new URL(asal).host === (request.headers.get("host") ?? request.nextUrl.host);
  } else if (sah) {
    sah = situs === "same-origin";
  }
  if (!sah) return gagal("Permintaan ditolak.", 403);
  const jenis = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  return jenis === "application/json" ? null : gagal("Content-Type harus application/json.", 415);
}

export const BATAS_BODY_BYTE = 16 * 1024;

/**
 * Body JSON berbentuk objek, dibaca bertahap sampai BATAS_BODY_BYTE — ukuran
 * diperiksa SEBELUM parse, juga bila Content-Length tidak ada atau bohong.
 * null = bukan objek JSON.
 */
export async function bacaBody(request: NextRequest): Promise<Record<string, unknown> | null | "terlalu_besar"> {
  if (Number(request.headers.get("content-length") ?? 0) > BATAS_BODY_BYTE) return "terlalu_besar";
  const pembaca = request.body?.getReader();
  if (!pembaca) return null;
  const potongan: Uint8Array[] = [];
  let ukuran = 0;
  try {
    for (;;) {
      const { done, value } = await pembaca.read();
      if (done) break;
      ukuran += value.byteLength;
      if (ukuran > BATAS_BODY_BYTE) {
        await pembaca.cancel();
        return "terlalu_besar";
      }
      potongan.push(value);
    }
    const body: unknown = JSON.parse(Buffer.concat(potongan).toString("utf8"));
    return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Hitung & catat secara atomik di database (db/add_latihan_siswa.sql). Galat = tidak diloloskan. */
export async function catatLaju(kunci: string, batas: number, jendelaDetik: number): Promise<boolean | "gagal"> {
  const { data, error } = await supabaseServer.rpc("latihan_batas_laju", {
    p_kunci: kunci,
    p_batas: batas,
    p_jendela_detik: jendelaDetik,
  });
  if (error || typeof data !== "boolean") {
    console.error("[latihan] batas laju gagal:", error ?? data);
    return "gagal";
  }
  return data;
}

const ipTersamar = (request: Pick<NextRequest, "headers">) => hashIp(ambilIp(request) ?? "tidak-diketahui");

/** null = boleh lanjut; selain itu respons 429/500 yang harus dikembalikan. */
export async function tahanLaju(
  request: Pick<NextRequest, "headers">,
  aksi: keyof typeof BATAS_LAJU_LATIHAN,
  pemilik: Pemilik | null,
  /** Mengganti batas per pemilik (mis. pemegang akses berbayar); batas per IP tetap. */
  batasPemilik?: number,
): Promise<NextResponse | null> {
  const batas = BATAS_LAJU_LATIHAN[aksi];
  const daftar = [
    ...(pemilik ? [{ kunci: `latihan-${aksi}:${pemilik.tipe}:${pemilik.id}`, batas: batasPemilik ?? batas.perPemilik }] : []),
    { kunci: `latihan-${aksi}:ip:${ipTersamar(request)}`, batas: batas.perIp },
  ];
  for (const d of daftar) {
    const boleh = await catatLaju(d.kunci, d.batas, JENDELA_LAJU_DETIK);
    if (boleh === "gagal") return galatServer();
    if (!boleh) return gagal("Terlalu banyak percobaan. Coba lagi dalam satu jam.", 429);
  }
  return null;
}

/**
 * Pembatas kasar jawaban per pemilik (BATAS_JAWAB_KASAR_PER_JAM), dipanggil SEBELUM membaca akses. Kunci tersendiri, jadi
 * tidak menghitung ganda dengan pembatas sesuai tingkat di tahanLaju. null = lanjut; selain itu respons 429/500.
 */
export async function tahanLajuKasar(pemilik: Pemilik): Promise<NextResponse | null> {
  const boleh = await catatLaju(`latihan-jawab-kasar:${pemilik.tipe}:${pemilik.id}`, BATAS_JAWAB_KASAR_PER_JAM, JENDELA_LAJU_DETIK);
  if (boleh === "gagal") return galatServer();
  return boleh ? null : gagal("Terlalu banyak percobaan. Coba lagi dalam satu jam.", 429);
}

/** Pemeriksaan kode referral di /daftar, per IP per jam (longgar: Wi-Fi sekolah dipakai bersama). */
export const BATAS_LAJU_CEK_REFERRAL = 60;

/** null = boleh lanjut; selain itu respons 429/500 yang harus dikembalikan. */
export async function tahanLajuCekReferral(request: Pick<NextRequest, "headers">): Promise<NextResponse | null> {
  const boleh = await catatLaju(`cek-referral:ip:${ipTersamar(request)}`, BATAS_LAJU_CEK_REFERRAL, JENDELA_LAJU_DETIK);
  if (boleh === "gagal") return galatServer();
  return boleh ? null : gagal("Terlalu banyak percobaan. Coba lagi dalam satu jam.", 429);
}

/** Lupa Password, per jam. */
// Per IP longgar karena Wi-Fi sekolah / NAT operator dipakai banyak siswa; per email tetap ketat.
export const BATAS_LAJU_LUPA_PASSWORD = { perIp: 20, perEmail: 3 } as const;

/** "tahan" = jangan kirim apa pun; pemanggil membalas 429 yang sama untuk semua email. */
export async function tahanLajuLupaPassword(
  request: Pick<NextRequest, "headers">,
  email: string,
): Promise<"lanjut" | "tahan" | "gagal"> {
  const daftar = [
    { jenis: "IP", kunci: `lupa-password:ip:${ipTersamar(request)}`, batas: BATAS_LAJU_LUPA_PASSWORD.perIp },
    { jenis: "email", kunci: `lupa-password:email:${hashIp(email)}`, batas: BATAS_LAJU_LUPA_PASSWORD.perEmail },
  ];
  for (const d of daftar) {
    const boleh = await catatLaju(d.kunci, d.batas, JENDELA_LAJU_DETIK);
    if (boleh === "gagal") return "gagal";
    if (!boleh) {
      console.warn(`[forgot-password] batas laju per ${d.jenis} terlampaui.`);
      return "tahan";
    }
  }
  return "lanjut";
}

/** Ganti Password & Buat Password di Pengaturan, per jam. */
export const BATAS_LAJU_GANTI_PASSWORD = { perIp: 5, perAkun: 5 } as const;
export const BATAS_LAJU_BUAT_PASSWORD = { perIp: 5, perAkun: 3 } as const;

/** Batas per akun + per IP untuk satu aksi. "tahan" = tolak 429; "gagal" = pencatat laju galat (jangan diloloskan). */
async function tahanLajuAkunDanIp(
  request: Pick<NextRequest, "headers">,
  aksi: string,
  userId: string,
  batas: { perIp: number; perAkun: number },
): Promise<"lanjut" | "tahan" | "gagal"> {
  const daftar = [
    { jenis: "akun", kunci: `${aksi}:akun:${userId}`, batas: batas.perAkun },
    { jenis: "IP", kunci: `${aksi}:ip:${ipTersamar(request)}`, batas: batas.perIp },
  ];
  for (const d of daftar) {
    const boleh = await catatLaju(d.kunci, d.batas, JENDELA_LAJU_DETIK);
    if (boleh === "gagal") return "gagal";
    if (!boleh) {
      console.warn(`[${aksi}] batas laju per ${d.jenis} terlampaui.`);
      return "tahan";
    }
  }
  return "lanjut";
}

export const tahanLajuGantiPassword = (request: Pick<NextRequest, "headers">, userId: string) =>
  tahanLajuAkunDanIp(request, "ganti-password", userId, BATAS_LAJU_GANTI_PASSWORD);

export const tahanLajuBuatPassword = (request: Pick<NextRequest, "headers">, userId: string) =>
  tahanLajuAkunDanIp(request, "buat-password", userId, BATAS_LAJU_BUAT_PASSWORD);

/** Saat verifikasi email aktif, latihan butuh email akun yang terbukti. null = boleh. */
export async function tahanBelumTerverifikasi(siswaId: string): Promise<NextResponse | null> {
  if (!verifikasiEmailAktif()) return null;
  const terbukti = await emailTerbukti(siswaId);
  if (terbukti === "gagal") return galatServer();
  return terbukti ? null : gagal(PESAN_PERLU_VERIFIKASI, 403, { kode: "email_belum_terverifikasi" });
}

/**
 * Dipanggil tepat sebelum pemakaian pertama sebuah akun siswa (mulai, atau klaim yang membawa
 * latihan). Akun yang sudah punya sesi tidak dihitung. null = boleh.
 */
export async function tahanAkunBaru(request: NextRequest, siswaId: string): Promise<NextResponse | null> {
  const kuota = await kuotaLatihan({ tipe: "siswa", id: siswaId });
  if (kuota === "gagal") return galatServer();
  if (kuota.terpakai > 0) return null;
  const ip = ipTersamar(request);
  const jendela = [
    { nama: "jam", batas: BATAS_AKUN_BARU.perJam, detik: 60 * 60 },
    { nama: "hari", batas: BATAS_AKUN_BARU.perHari, detik: 24 * 60 * 60 },
  ];
  for (const j of jendela) {
    const boleh = await catatLaju(`latihan-akun-baru-${j.nama}:ip:${ip}`, j.batas, j.detik);
    if (boleh === "gagal") return galatServer();
    if (!boleh) {
      return gagal("Terlalu banyak pendaftaran dari jaringan ini. Coba lagi nanti atau hubungi kami lewat WhatsApp.", 429, {
        kode: "batas_akun_baru",
      });
    }
  }
  return null;
}

/** Dipanggil tepat sebelum identitas anonim baru dibuat. null = boleh. */
export async function tahanAnonBaru(request: NextRequest): Promise<NextResponse | null> {
  const boleh = await catatLaju(
    `latihan-anon-baru:ip:${ipTersamar(request)}`,
    BATAS_ANON_BARU.perIp,
    BATAS_ANON_BARU.jendelaDetik,
  );
  if (boleh === "gagal") return galatServer();
  return boleh
    ? null
    : gagal(
        "Sudah banyak yang mencoba latihan dari jaringan ini hari ini. Masuk dengan akunmu untuk lanjut, atau coba lagi besok.",
        429,
        { kode: "batas_pengunjung_baru" },
      );
}

/** Assessment tanpa login (SNBP & SNBT berbagi jatah), per IP per jam. Longgar: satu sekolah sering satu IP. */
export const BATAS_LAJU_ASSESSMENT_TAMU = 60;

/**
 * Khusus tamu, dipanggil SEBELUM trial ID dibuat dan sebelum apa pun disimpan.
 * null = boleh lanjut; selain itu respons 429/500 yang harus dikembalikan.
 */
export async function tahanLajuAssessmentTamu(request: Pick<NextRequest, "headers">): Promise<NextResponse | null> {
  const boleh = await catatLaju(`assessment-tamu:ip:${ipTersamar(request)}`, BATAS_LAJU_ASSESSMENT_TAMU, JENDELA_LAJU_DETIK);
  if (boleh === "gagal") return gagal("Gagal memproses Assessment. Coba lagi nanti.", 500);
  return boleh ? null : gagal("Terlalu banyak percobaan. Coba lagi dalam satu jam.", 429);
}
