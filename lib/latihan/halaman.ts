import "server-only";
import { anonDariCookie, isUuid, pemilikDariKuki, type Kuki } from "@/lib/latihan/identitas";
import { turnstileAktif } from "@/lib/auth/turnstile";
import { tahanLaju } from "@/lib/latihan/http";
import {
  bacaLatihan,
  daftarSubtesLatihan,
  kuotaLatihan,
  progresLatihan,
  type ProgresLatihan,
  type SesiMuatan,
  type SisaKuota,
} from "@/lib/latihan/server";
import type { Pemilik } from "@/lib/latihan/identitas";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import type { SesiBerjalan, SubtesPilihan } from "@/lib/shared/latihan/klien";
import { emailTerbukti, verifikasiEmailAktif } from "@/lib/auth/verifikasiEmail";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

/**
 * Data halaman /latihan*. Memakai identitas, batas laju, dan fungsi baca yang SAMA
 * dengan /api/latihan/*; hasilnya persis yang dikirim ke browser (muatan RSC).
 */

type Kepala = Pick<Headers, "get">;
export type Terhalang = { status: "terlalu_sering" | "gagal" };

const penghalang = (status: number): Terhalang => ({ status: status === 429 ? "terlalu_sering" : "gagal" });

export type RingkasanLatihan = ProgresLatihan & { kuota: SisaKuota };

/** Sisa jatah & latihan berjalan satu pemilik. */
async function ringkasanLatihan(pemilik: Pemilik | null): Promise<RingkasanLatihan | "gagal"> {
  const [kuota, progres] = await Promise.all([kuotaLatihan(pemilik), progresLatihan(pemilik)]);
  return kuota === "gagal" || progres === "gagal" ? "gagal" : { kuota, ...progres };
}

export type DataPilih =
  | (RingkasanLatihan & {
      status: "ok";
      subtes: SubtesPilihan[];
      siswa: boolean;
      /** Siswa login yang browsernya masih membawa latihan anonim. */
      perluKlaim: boolean;
      /** Siswa yang emailnya belum terbukti (verifikasi email aktif): tampilkan ajakan. */
      perluVerifikasi: boolean;
      /** Pengunjung tanpa identitas (belum punya cookie anon sah): latihan pertama butuh Turnstile. */
      perluCaptcha: boolean;
    })
  | Terhalang;

export async function muatHalamanPilih(kuki: Kuki, kepala: Kepala): Promise<DataPilih> {
  const pemilik = await pemilikDariKuki(kuki);
  if (pemilik === "gagal") return { status: "gagal" };
  const tahan = await tahanLaju({ headers: kepala as Headers }, "baca", pemilik);
  if (tahan) return penghalang(tahan.status);
  const [subtes, ringkasan] = await Promise.all([daftarSubtesLatihan(), ringkasanLatihan(pemilik)]);
  if (subtes === "gagal" || ringkasan === "gagal") return { status: "gagal" };
  const siswa = pemilik?.tipe === "siswa";
  const perluVerifikasi =
    pemilik?.tipe === "siswa" && verifikasiEmailAktif() && (await emailTerbukti(pemilik.id)) === false;
  // Selama belum terverifikasi server menolak klaim, jadi jangan memintanya.
  const perluKlaim = siswa && !perluVerifikasi && anonDariCookie(kuki) !== null;
  const perluCaptcha = pemilik === null && turnstileAktif();
  return { status: "ok", subtes, ...ringkasan, siswa, perluKlaim, perluVerifikasi, perluCaptcha };
}

export interface DataKartuLatihan {
  kuota: SisaKuota;
  berjalan: SesiBerjalan | null;
}

/** Kartu Latihan di Dashboard Siswa. null = tidak ditampilkan (saklar mati, bukan sesi siswa, atau gagal baca). */
export async function muatKartuLatihan(kuki: Kuki): Promise<DataKartuLatihan | null> {
  if (!isLatihanSiswaAktif()) return null;
  if ((await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value))?.role !== "student") return null;
  const pemilik = await pemilikDariKuki(kuki);
  if (pemilik === "gagal" || pemilik?.tipe !== "siswa") return null;
  const r = await ringkasanLatihan(pemilik);
  return r === "gagal" ? null : { kuota: r.kuota, berjalan: r.berjalan[0] ?? null };
}

export type DataSesi = { status: "ok"; sesi: SesiMuatan } | { status: "tidak_ada" } | Terhalang;

export async function muatHalamanSesi(kuki: Kuki, kepala: Kepala, sesiId: string): Promise<DataSesi> {
  if (!isUuid(sesiId)) return { status: "tidak_ada" };
  const pemilik = await pemilikDariKuki(kuki);
  if (pemilik === "gagal") return { status: "gagal" };
  if (!pemilik) return { status: "tidak_ada" };
  const tahan = await tahanLaju({ headers: kepala as Headers }, "baca", pemilik);
  if (tahan) return penghalang(tahan.status);
  const sesi = await bacaLatihan(pemilik, sesiId);
  if (sesi === "gagal") return { status: "gagal" };
  return sesi ? { status: "ok", sesi } : { status: "tidak_ada" };
}
