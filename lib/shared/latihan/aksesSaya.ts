/**
 * "Akses Latihanmu": satu kartu per paket yang sedang berlaku. Logika tampilan murni; hak akses tetap diputuskan database
 * (latihan_akses_berlaku), baris yang dicabut atau berakhir tidak pernah sampai ke sini.
 */
import { labelAkses } from "@/lib/shared/latihan/klien";

export interface BarisAkses {
  akses_id: string;
  cakupan: "subtes" | "semua";
  subtes_id: string | null;
  tingkat: "reguler" | "hots";
  sumber: "bayar" | "bonus_kelas" | "admin";
  berakhir_pada: string | null;
  grup_id: string | null;
  produk_id: string | null;
  mulai_pada: string;
}

export interface KartuAksesSaya {
  kunci: string;
  nama: string;
  /** Nama subtes yang dicakup; kosong bila semua subtes. */
  isi: string[];
  semua: boolean;
  /** Terisi bila kartu hanya mencakup satu subtes (tujuan tombol Mulai latihan). */
  subtesId: string | null;
  tingkat: "reguler" | "hots";
  sumber: "bayar" | "bonus_kelas" | "admin";
  mulaiPada: string;
  berakhirPada: string | null;
}

export const LABEL_SUMBER_AKSES: Record<KartuAksesSaya["sumber"], string> = { bayar: "Dibeli", bonus_kelas: "Bonus kelas", admin: "Dari admin" };
export const LABEL_TINGKAT_AKSES: Record<KartuAksesSaya["tingkat"], string> = { reguler: "Reguler", hots: "HOTS" };

/** Baris ber-grup_id sama (paket gabungan) menjadi satu kartu. Terbaru di atas. */
export function gabungAkses(
  baris: readonly BarisAkses[],
  namaSubtes: ReadonlyMap<string, string>,
  namaProduk: ReadonlyMap<string, string>,
): KartuAksesSaya[] {
  const grup = new Map<string, BarisAkses[]>();
  for (const b of baris) {
    const kunci = b.grup_id ?? b.akses_id;
    grup.set(kunci, [...(grup.get(kunci) ?? []), b]);
  }
  return [...grup]
    .map(([kunci, isiGrup]): KartuAksesSaya => {
      const [pertama] = isiGrup;
      const semua = isiGrup.some((b) => b.cakupan === "semua");
      const ids = semua ? [] : [...new Set(isiGrup.flatMap((b) => (b.subtes_id ? [b.subtes_id] : [])))];
      const isi = ids.map((id) => namaSubtes.get(id) ?? "Subtes").sort((a, b) => a.localeCompare(b, "id"));
      const akhir = isiGrup.map((b) => b.berakhir_pada);
      return {
        kunci,
        nama: (pertama.produk_id && namaProduk.get(pertama.produk_id)) || (semua ? "Semua subtes" : isi.join(", ")),
        isi,
        semua,
        subtesId: ids.length === 1 ? ids[0] : null,
        tingkat: pertama.tingkat,
        sumber: pertama.sumber,
        mulaiPada: isiGrup.map((b) => b.mulai_pada).sort((a, b) => Date.parse(a) - Date.parse(b))[0],
        berakhirPada: akhir.includes(null) ? null : (akhir as string[]).sort((a, b) => Date.parse(b) - Date.parse(a))[0],
      };
    })
    .sort((a, b) => Date.parse(b.mulaiPada) - Date.parse(a.mulaiPada));
}

/** Bonus kelas tanpa tanggal mengikuti kelasnya; selain itu NULL = tanpa batas waktu. */
export const teksMasaAkses = (k: Pick<KartuAksesSaya, "sumber" | "berakhirPada">): string =>
  k.berakhirPada === null && k.sumber !== "bonus_kelas" ? "Akses tidak ada batas waktu" : labelAkses(k.berakhirPada);

export const MAKS_SUBTES_PROGRES = 3;

export interface ProgresAksesBeli {
  subtes: { nama: string; dikerjakan: number }[];
  /** Subtes dimiliki lainnya yang tidak ditampilkan. */
  lainnya: number;
}

/** Progres per subtes yang dibeli: yang paling banyak dikerjakan dulu, sisanya mengikuti urutan daftar subtes. */
export function progresAksesBeli(
  daftar: readonly { id: string; nama: string }[],
  milik: { semua: boolean; subtesIds: readonly string[] },
  dikerjakan: Readonly<Record<string, number>>,
): ProgresAksesBeli {
  const punya = daftar
    .filter((s) => milik.semua || milik.subtesIds.includes(s.id))
    .map((s) => ({ nama: s.nama, dikerjakan: dikerjakan[s.id] ?? 0 }))
    .sort((a, b) => b.dikerjakan - a.dikerjakan);
  return { subtes: punya.slice(0, MAKS_SUBTES_PROGRES), lainnya: Math.max(punya.length - MAKS_SUBTES_PROGRES, 0) };
}
