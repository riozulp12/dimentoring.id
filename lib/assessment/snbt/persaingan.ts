/**
 * Perkiraan tingkat persaingan = peminat tahun lalu / daya tampung pada tahun data konfigurasi,
 * dikelompokkan dengan ambang dari konfigurasi. Klasifikasi Dimentoring, bukan
 * istilah resmi SNPMB, dan bukan perkiraan hasil seleksi. Modul murni.
 */
import type { AmbangPersaingan } from "./konfigurasi";

export type Kategori = "rendah" | "sedang" | "tinggi" | "sangat_tinggi";

/** Dari persaingan terendah ke tertinggi. */
export const URUTAN_KATEGORI: Kategori[] = ["rendah", "sedang", "tinggi", "sangat_tinggi"];

export const LABEL_KATEGORI: Record<Kategori, string> = {
  rendah: "Rendah",
  sedang: "Sedang",
  tinggi: "Tinggi",
  sangat_tinggi: "Sangat tinggi",
};

export function kategoriPersaingan(
  peminat: number | null,
  dayaTampung: number | null,
  ambang: AmbangPersaingan,
): { rasio: number | null; kategori: Kategori | null } {
  // 0 diperlakukan sebagai data belum ada: tidak ditebak.
  if (!peminat || !dayaTampung || peminat < 0 || dayaTampung < 0) return { rasio: null, kategori: null };
  const rasio = Math.round((peminat / dayaTampung) * 100) / 100;
  if (!ambang.disetujui) return { rasio, kategori: null };
  const i = ambang.batas.findIndex((b) => rasio <= b);
  return { rasio, kategori: URUTAN_KATEGORI[i === -1 ? URUTAN_KATEGORI.length - 1 : i] };
}

/** Rasio dalam kalimat; di bawah 10 satu desimal supaya tidak membulat jadi nol. */
export function peminatPerKursi(rasio: number, tahunPeminat: number, tahunDayaTampung: number): string {
  const bulat = rasio < 10 ? Math.round(rasio * 10) / 10 : Math.round(rasio);
  const n = rasio < 0.1 ? "kurang dari 0,1" : `sekitar ${bulat.toLocaleString("id-ID")}`;
  return `${n} peminat tahun ${tahunPeminat} untuk tiap 1 kursi (daya tampung ${tahunDayaTampung})`;
}

export interface ButirPortofolio {
  urutan: number;
  label: string;
  rasio: number | null;
  kategori: Kategori | null;
}

export interface RingkasanPortofolio {
  /** Jumlah pilihan per kategori, dari persaingan tertinggi. Kosong bila kategori tidak aktif. */
  campuran: { kategori: Kategori; jumlah: number }[];
  /** Label pilihan dalam urutan yang disarankan; kosong bila urutan sekarang sudah begitu. */
  saranUrutan: string[];
  catatan: string[];
}

export function ringkasanPortofolio(pilihan: ButirPortofolio[]): RingkasanPortofolio {
  const campuran = [...URUTAN_KATEGORI]
    .reverse()
    .map((kategori) => ({ kategori, jumlah: pilihan.filter((p) => p.kategori === kategori).length }))
    .filter((c) => c.jumlah > 0);

  // Persaingan tertinggi (ambisius) di depan; yang datanya belum ada di belakang.
  const urut = [...pilihan].sort((a, b) => (b.rasio ?? -1) - (a.rasio ?? -1) || a.urutan - b.urutan);
  const berubah = urut.some((p, i) => p !== pilihan[i]);

  const catatan: string[] = [];
  const berkategori = pilihan.filter((p) => p.kategori !== null);
  if (pilihan.length === 1) {
    catatan.push("Baru ada satu pilihan. Kamu masih bisa menambah pilihan lain dengan tingkat persaingan berbeda.");
  }
  if (berkategori.length > 1) {
    if (berkategori.every((p) => p.kategori === "tinggi" || p.kategori === "sangat_tinggi")) {
      catatan.push("Semua pilihanmu bersaing ketat. Pertimbangkan satu pilihan dengan persaingan lebih rendah sebagai pilihan aman.");
    } else if (berkategori.every((p) => p.kategori === "rendah")) {
      catatan.push("Semua pilihanmu berpersaingan rendah. Kalau ada prodi yang lebih kamu inginkan, masih ada ruang untuk pilihan ambisius.");
    }
  }
  if (pilihan.some((p) => p.rasio === null)) {
    catatan.push("Ada pilihan yang datanya belum tersedia, jadi tidak bisa dibandingkan.");
  }
  return { campuran, saranUrutan: berubah ? urut.map((p) => p.label) : [], catatan };
}
