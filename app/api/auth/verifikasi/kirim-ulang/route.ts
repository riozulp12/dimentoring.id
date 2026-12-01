import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import {
  buatTokenVerifikasi,
  emailTerbukti,
  menungguVerifikasiDaftar,
  verifikasiEmailAktif,
} from "@/lib/auth/verifikasiEmail";
import { kirimTautanVerifikasi } from "@/lib/email/kirimEmailVerifikasi";
import { bacaBody, catatLaju, tolakLintasSitus } from "@/lib/latihan/http";
import { ambilIp, hashIp } from "@/lib/shared/rateLimit";
import { JEDA_KIRIM_ULANG_DETIK } from "@/lib/shared/verifikasiEmail";

/**
 * POST /api/auth/verifikasi/kirim-ulang
 *   { email, lanjut? } — tanpa login (halaman "Cek emailmu" & login): hanya untuk akun
 *     daftar-email baru; jawabannya SAMA untuk email apa pun (anti-enumeration).
 *   { lanjut? } — yang sedang masuk (banner Latihan): ke email akunnya sendiri.
 * Batas memakai penghitung atomik latihan_batas_laju; email & IP hanya sebagai HMAC.
 */

const BATAS = { perIpPerJam: 30, perEmailPerHari: 5 } as const;
const GENERIK = "Kalau email itu perlu diverifikasi, tautannya sudah kami kirim.";
const GALAT_SERVER = "Email belum terkirim. Coba lagi sebentar, ya.";

interface Akun {
  id: string;
  nama: string;
  email: string;
  status_verifikasi_akun: string;
}

const galat = (error: string, status: number, kode?: string) =>
  NextResponse.json({ success: false, error, kode }, { status });
const beres = (message: string, lain: Record<string, unknown> = {}) =>
  NextResponse.json({ success: true, message, ...lain });

const cariAkun = (kolom: "id" | "email", nilai: string) =>
  supabaseServer.from("users").select("id, nama, email, status_verifikasi_akun").eq(kolom, nilai).maybeSingle();

export async function POST(request: NextRequest) {
  if (!verifikasiEmailAktif()) return galat("Tidak ditemukan.", 404);
  const lintas = tolakLintasSitus(request);
  if (lintas) return lintas;
  const body = await bacaBody(request);
  if (body === "terlalu_besar" || !body) return galat("Permintaan tidak valid.", 400);

  const diminta = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const sesi = diminta ? null : await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!diminta && !sesi) return galat("Masuk dulu, ya.", 401);

  let akun: Akun | null = null;
  let email = diminta;
  if (sesi) {
    const { data, error } = await cariAkun("id", sesi.userId);
    if (error || !data) return galat(GALAT_SERVER, 500);
    akun = data as Akun;
    email = akun.email;
    const terbukti = await emailTerbukti(akun.id);
    if (terbukti === "gagal") return galat(GALAT_SERVER, 500);
    if (terbukti) return beres("Emailmu sudah terverifikasi. Muat ulang halaman, ya.", { sudah: true });
  }

  // Dihitung sebelum akun dicari, supaya perilakunya sama untuk email apa pun.
  const kunci = hashIp(email);
  const penjaga = [
    { kunci: `verifikasi-ip:${hashIp(ambilIp(request) ?? "tidak-diketahui")}`, batas: BATAS.perIpPerJam, detik: 3600, kode: "batas" },
    { kunci: `verifikasi-jeda:${kunci}`, batas: 1, detik: JEDA_KIRIM_ULANG_DETIK, kode: "jeda" },
    { kunci: `verifikasi-hari:${kunci}`, batas: BATAS.perEmailPerHari, detik: 86400, kode: "batas" },
  ];
  for (const p of penjaga) {
    const boleh = await catatLaju(p.kunci, p.batas, p.detik);
    if (boleh === "gagal") return galat(GALAT_SERVER, 500);
    if (!boleh) {
      return galat(
        p.kode === "jeda"
          ? "Tunggu sebentar sebelum mengirim ulang, ya."
          : "Sudah beberapa kali dikirim. Coba lagi besok atau hubungi kami lewat WhatsApp.",
        429,
        p.kode,
      );
    }
  }

  if (!akun) {
    const { data, error } = await cariAkun("email", email);
    if (error) return galat(GALAT_SERVER, 500);
    if (!data) return beres(GENERIK);
    akun = data as Akun;
    const menunggu = await menungguVerifikasiDaftar(akun.id, akun.status_verifikasi_akun);
    if (menunggu === "gagal") return galat(GALAT_SERVER, 500);
    if (!menunggu) return beres(GENERIK);
  }

  const token = await buatTokenVerifikasi(akun.id, "ulang");
  if (!token) return galat(GALAT_SERVER, 500);
  const terkirim = await kirimTautanVerifikasi({
    email: akun.email,
    nama: akun.nama,
    token,
    lanjut: body.lanjut,
    asal: request.nextUrl.origin,
  });
  if (!terkirim) return galat(GALAT_SERVER, 502);
  return beres(sesi ? "Tautannya sudah kami kirim ke email akunmu." : GENERIK);
}
