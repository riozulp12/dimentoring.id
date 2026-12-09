/** Aturan Paket Latihan yang dipakai form Admin DAN API. Database (add_latihan_akses.sql) tetap penentu akhir. */
import { formatRupiah } from "@/lib/shared/paymentLabels";

/** Jumlah soal satu latihan berbayar bila Admin belum mengisi (sama dengan bawaan di latihan_mulai). */
export const JUMLAH_SOAL_BAWAAN = 20;
export const PESAN_PENJAGA_HARGA =
  "Harga paket semua subtes harus lebih murah daripada total harga paket per subtes yang aktif.";

export interface IsianProduk {
  hargaNormal: number | null;
  hargaDiskon: number | null;
  /** yyyy-mm-dd */
  berlakuSampai: string | null;
  dijualSampai: string | null;
  durasiMinimumHari: number | null;
  aktif: boolean;
}

export interface Produk extends IsianProduk {
  id: string;
  nama: string;
  cakupan: "subtes" | "semua";
  subtesId: string | null;
  tingkat: "reguler" | "hots";
}

const hargaEfektif = (p: IsianProduk) => p.hargaDiskon ?? p.hargaNormal ?? 0;

/** null = lolos. */
export function cekPenjagaHarga(produk: Produk[]): string | null {
  for (const semua of produk.filter((p) => p.aktif && p.cakupan === "semua")) {
    const total = produk
      .filter((p) => p.aktif && p.cakupan === "subtes" && p.tingkat === semua.tingkat)
      .reduce((n, p) => n + hargaEfektif(p), 0);
    if (hargaEfektif(semua) >= total) {
      return `${PESAN_PENJAGA_HARGA} Paket semua ${formatRupiah(hargaEfektif(semua))}, total per subtes ${formatRupiah(total)}.`;
    }
  }
  return null;
}

const bulatAntara = (v: unknown, min: number, maks: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= maks;

export function tanggalSah(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(v);
}

export const PESAN_TANGGAL_LAMPAU =
  "Tanggal berakhir akses sudah lewat. Ganti tanggalnya, atau simpan produk ini dalam keadaan nonaktif.";

const hariIniWib = (): string => new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

const ISIAN_KOSONG = {
  hargaNormal: null,
  hargaDiskon: null,
  berlakuSampai: null,
  dijualSampai: null,
  durasiMinimumHari: null,
};

/** Isian yang tidak dikirim memakai nilai `tersimpan`; null yang dikirim berarti dikosongkan. */
export function periksaIsian(v: unknown, tersimpan?: IsianProduk): { data: IsianProduk } | { pesan: string } {
  const kiriman = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  const i: Record<string, unknown> = { ...ISIAN_KOSONG, ...tersimpan, ...kiriman };
  const { hargaNormal, hargaDiskon, berlakuSampai, dijualSampai, durasiMinimumHari, aktif } = i;
  if (hargaNormal !== null && !bulatAntara(hargaNormal, 1, 100_000_000)) return { pesan: "Harga normal harus angka rupiah tanpa koma." };
  if (hargaDiskon !== null && (!bulatAntara(hargaDiskon, 1, 100_000_000) || hargaNormal === null || (hargaDiskon as number) >= (hargaNormal as number))) {
    return { pesan: "Harga setelah diskon harus lebih kecil daripada harga normal." };
  }
  if (berlakuSampai !== null && !tanggalSah(berlakuSampai)) return { pesan: "Tanggal berakhir akses tidak valid." };
  if (dijualSampai !== null && !tanggalSah(dijualSampai)) return { pesan: "Tanggal penjualan ditutup tidak valid." };
  if (durasiMinimumHari !== null && !bulatAntara(durasiMinimumHari, 1, 3650)) return { pesan: "Durasi minimum diisi 1 sampai 3650 hari." };
  if (typeof aktif !== "boolean") return { pesan: "Status aktif tidak valid." };
  if (aktif && (hargaNormal === null || berlakuSampai === null)) {
    return { pesan: "Produk aktif wajib punya harga normal dan tanggal berakhir akses." };
  }
  if (aktif && (berlakuSampai as string) < hariIniWib()) return { pesan: PESAN_TANGGAL_LAMPAU };
  return { data: { hargaNormal, hargaDiskon, berlakuSampai, dijualSampai, durasiMinimumHari, aktif } as IsianProduk };
}

/** Isian kartu produk di form Admin: angka dan tanggal disimpan sebagai teks input. */
export interface IsianKartu {
  hargaNormal: string;
  hargaDiskon: string;
  berlakuSampai: string;
  dijualSampai: string;
  durasiMinimumHari: string;
  aktif: boolean;
}

const teksKartu = (v: number | string | null) => (v === null ? "" : String(v));
const angkaKartu = (v: string) => (v === "" ? null : Number(v));

export const muatIsianKartu = (p: IsianProduk): IsianKartu => ({
  hargaNormal: teksKartu(p.hargaNormal),
  hargaDiskon: teksKartu(p.hargaDiskon),
  berlakuSampai: teksKartu(p.berlakuSampai),
  dijualSampai: teksKartu(p.dijualSampai),
  durasiMinimumHari: teksKartu(p.durasiMinimumHari),
  aktif: p.aktif,
});

export const nilaiDariKartu = (i: IsianKartu): IsianProduk => ({
  hargaNormal: angkaKartu(i.hargaNormal),
  hargaDiskon: angkaKartu(i.hargaDiskon),
  berlakuSampai: i.berlakuSampai || null,
  dijualSampai: i.dijualSampai || null,
  durasiMinimumHari: angkaKartu(i.durasiMinimumHari),
  aktif: i.aktif,
});

/**
 * Hanya isian yang BERBEDA dari nilai yang dimuat kartu. Isian yang tidak dikirim dipertahankan database,
 * jadi kartu yang sudah usang tidak menimpa perubahan Admin lain pada kolom yang tidak ia ubah.
 */
export function isianBerubah(dimuat: IsianProduk, sekarang: IsianProduk): Partial<IsianProduk> {
  const beda: Partial<Record<keyof IsianProduk, IsianProduk[keyof IsianProduk]>> = {};
  for (const kunci of Object.keys(sekarang) as (keyof IsianProduk)[]) {
    if (sekarang[kunci] !== dimuat[kunci]) beda[kunci] = sekarang[kunci];
  }
  return beda as Partial<IsianProduk>;
}

/** Tanggal terakhir akses masih bisa dipakai (WIB) dari batas akhir yang eksklusif. */
export const tanggalAkhirAkses = (iso: string): string =>
  new Date(Date.parse(iso) - 1000).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });

/** Akhir hari tanggal itu menurut WIB (batas eksklusif, sama dengan latihan_akhir_akses). */
export const akhirTanggalWib = (tanggal: string): string =>
  new Date(Date.parse(`${tanggal}T00:00:00+07:00`) + 24 * 60 * 60 * 1000).toISOString();
