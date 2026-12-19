import "server-only";
import { anonDariCookie, isUuid, pemilikDariKuki, type Kuki } from "@/lib/latihan/identitas";
import { turnstileAktif } from "@/lib/auth/turnstile";
import { tahanLaju } from "@/lib/latihan/http";
import {
  aksesSiswa,
  aksesUntukSubtes,
  bacaLatihan,
  bonusRingkas,
  daftarSubtesLatihan,
  kuotaLatihan,
  progresLatihan,
  riwayatLatihan,
  soalBaruMenipis,
  type ProgresLatihan,
  type RiwayatLatihan,
  type SesiMuatan,
  type SisaKuota,
} from "@/lib/latihan/server";
import type { Pemilik } from "@/lib/latihan/identitas";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import type { AksesKartu, SesiBerjalan, SubtesPilihan } from "@/lib/shared/latihan/klien";
import type { SoalMuatan } from "@/lib/latihan/muatan";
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

/** Sisa soal baru untuk kartu subtes, hanya milik pemanggil (identitas dari cookie). {} = tidak ada yang perlu disampaikan. */
export async function muatSoalBaru(kuki: Kuki): Promise<Record<string, number>> {
  const pemilik = await pemilikDariKuki(kuki);
  return pemilik === null || pemilik === "gagal" ? {} : soalBaruMenipis(pemilik);
}

/** Akses Paket Latihan untuk kartu subtes. {} = tidak punya, bukan siswa, atau gagal baca. */
export async function muatAksesKartu(kuki: Kuki, subtes: SubtesPilihan[]): Promise<AksesKartu> {
  const pemilik = await pemilikDariKuki(kuki);
  if (pemilik === "gagal" || pemilik?.tipe !== "siswa") return {};
  const akses = await aksesSiswa(pemilik.id);
  if (akses === "gagal") return {};
  const dataBonus = await bonusRingkas(pemilik.id);
  // Gagal baca kuota bonus: kartu tetap tampil tanpa angka (server tetap membatasi sendiri saat mulai).
  const ringkas = dataBonus === "gagal" ? new Map<string, { sisa: number; kuota: number }>() : dataBonus;
  const hasil: AksesKartu = {};
  for (const s of subtes) {
    const punya = aksesUntukSubtes(akses, s.id);
    if (punya.length === 0) continue;
    // NULL berarti lain per sumber: akses BAYAR tanpa tanggal = tanpa batas waktu (mengalahkan semua yang lain);
    // bonus kelas tanpa tanggal = mengikuti kelas. Selain itu tanggal paling lambat yang pasti.
    const tanpaBatas = punya.some((a) => a.sumber === "bayar" && a.berakhir_pada === null);
    const akhir = punya.flatMap((a) => (a.berakhir_pada ? [a.berakhir_pada] : []));
    // Bonus kelas hanya membatasi bila itu satu-satunya akses reguler subtes ini; pembeli/admin tidak dibatasi.
    const reguler = punya.filter((a) => a.tingkat === "reguler");
    const ringkasBonus = reguler.length > 0 && reguler.every((a) => a.sumber === "bonus_kelas") ? ringkas.get(s.id) : undefined;
    // Akses bayar/admin pada tingkat lain (mis. HOTS) tetap bisa dikerjakan walau kuota bonus reguler habis.
    const aksesLain = punya.some((a) => a.sumber !== "bonus_kelas");
    const bonus = ringkasBonus ? { ...ringkasBonus, ...(aksesLain ? { aksesLain: true } : {}) } : undefined;
    hasil[s.id] = { sampai: akhir.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null, tanpaBatas, ...(bonus ? { bonus } : {}) };
  }
  return hasil;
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

export type DataRiwayat = (RiwayatLatihan & { status: "ok" }) | { status: "tidak_ada" } | Terhalang;

/** /latihan-soal/riwayat. Khusus siswa; daftarnya hanya latihan miliknya sendiri. */
export async function muatHalamanRiwayat(kuki: Kuki, kepala: Kepala, halaman?: string): Promise<DataRiwayat> {
  const pemilik = await pemilikDariKuki(kuki);
  if (pemilik === "gagal") return { status: "gagal" };
  if (pemilik?.tipe !== "siswa") return { status: "tidak_ada" };
  const tahan = await tahanLaju({ headers: kepala as Headers }, "baca", pemilik);
  if (tahan) return penghalang(tahan.status);
  const riwayat = await riwayatLatihan(pemilik, Number(halaman));
  return riwayat === "gagal" ? { status: "gagal" } : { status: "ok", ...riwayat };
}

export type DataRiwayatSesi =
  | {
      status: "ok";
      sesiId: string;
      subtesNama: string;
      berjalan: boolean;
      jumlahSoal: number;
      /** HANYA soal yang sudah dijawab; yang belum cukup dihitung. */
      dijawab: SoalMuatan[];
      belumDijawab: number;
    }
  | { status: "tidak_ada" }
  | Terhalang;

/** Detail riwayat (hanya baca). Khusus siswa; kepemilikan diperiksa latihan_baca_sesi. */
export async function muatRiwayatSesi(kuki: Kuki, kepala: Kepala, sesiId: string): Promise<DataRiwayatSesi> {
  const pemilik = await pemilikDariKuki(kuki);
  if (pemilik === "gagal") return { status: "gagal" };
  if (pemilik?.tipe !== "siswa") return { status: "tidak_ada" };
  const data = await muatHalamanSesi(kuki, kepala, sesiId);
  if (data.status !== "ok") return data;
  const { subtes, status, soal } = data.sesi;
  const dijawab = soal.filter((x) => x.dijawab);
  return {
    status: "ok",
    sesiId,
    subtesNama: subtes.nama,
    berjalan: status === "berjalan",
    jumlahSoal: soal.length,
    dijawab,
    belumDijawab: soal.length - dijawab.length,
  };
}

export interface ItemRiwayatSingkat {
  sesiId: string;
  subtesNama: string;
  /** Waktu selesai, atau waktu mulai bila masih berlangsung. */
  waktu: string;
  selesai: boolean;
  /** Selesai: jumlah benar. Berlangsung: jumlah soal dijawab. */
  nilai: number;
  total: number;
}

export interface RiwayatSingkatData {
  item: ItemRiwayatSingkat[];
  /** Ada latihan selesai: halaman Riwayat penuh punya isi. */
  adaSelesai: boolean;
}

export const MAKS_RIWAYAT_SINGKAT = 5;

/** "Riwayat latihan" di bawah kartu langkah 1. Khusus siswa, hanya miliknya; gagal baca = kosong (tidak dirender). */
export async function muatRiwayatSingkat(
  kuki: Kuki,
  berjalan: SesiBerjalan[],
  mulaiBerjalan: Readonly<Record<string, string>>,
): Promise<RiwayatSingkatData> {
  const pemilik = await pemilikDariKuki(kuki);
  if (pemilik === "gagal" || pemilik?.tipe !== "siswa") return { item: [], adaSelesai: false };
  const riwayat = await riwayatLatihan(pemilik, 1);
  const selesai = riwayat === "gagal" ? [] : riwayat.item;
  const item: ItemRiwayatSingkat[] = [
    ...berjalan.map((b) => ({ sesiId: b.sesiId, subtesNama: b.subtes.nama, waktu: mulaiBerjalan[b.sesiId] ?? "", selesai: false, nilai: b.dijawab, total: b.jumlahSoal })),
    ...selesai.map((x) => ({ sesiId: x.sesiId, subtesNama: x.subtesNama, waktu: x.selesaiPada, selesai: true, nilai: x.benar, total: x.total })),
  ];
  item.sort((a, b) => (Date.parse(b.waktu) || 0) - (Date.parse(a.waktu) || 0));
  return { item: item.slice(0, MAKS_RIWAYAT_SINGKAT), adaSelesai: selesai.length > 0 };
}
