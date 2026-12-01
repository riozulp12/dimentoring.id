import "server-only";
import { anonDariCookie, isUuid, pemilikDariKuki, type Kuki } from "@/lib/latihan/identitas";
import { tahanLaju } from "@/lib/latihan/http";
import { bacaLatihan, daftarSubtesLatihan, kuotaLatihan, type SesiMuatan, type SisaKuota } from "@/lib/latihan/server";

/**
 * Data halaman /latihan*. Memakai identitas, batas laju, dan fungsi baca yang SAMA
 * dengan /api/latihan/*; hasilnya persis yang dikirim ke browser (muatan RSC).
 */

type Kepala = Pick<Headers, "get">;
export type Terhalang = { status: "terlalu_sering" | "gagal" };

const penghalang = (status: number): Terhalang => ({ status: status === 429 ? "terlalu_sering" : "gagal" });

export type DataPilih =
  | {
      status: "ok";
      subtes: { id: string; nama: string }[];
      kuota: SisaKuota;
      siswa: boolean;
      /** Siswa login yang browsernya masih membawa latihan anonim. */
      perluKlaim: boolean;
    }
  | Terhalang;

export async function muatHalamanPilih(kuki: Kuki, kepala: Kepala): Promise<DataPilih> {
  const pemilik = await pemilikDariKuki(kuki);
  if (pemilik === "gagal") return { status: "gagal" };
  const tahan = await tahanLaju({ headers: kepala as Headers }, "baca", pemilik);
  if (tahan) return penghalang(tahan.status);
  const [subtes, kuota] = await Promise.all([daftarSubtesLatihan(), kuotaLatihan(pemilik)]);
  if (subtes === "gagal" || kuota === "gagal") return { status: "gagal" };
  const siswa = pemilik?.tipe === "siswa";
  return { status: "ok", subtes, kuota, siswa, perluKlaim: siswa && anonDariCookie(kuki) !== null };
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
