/**
 * Keketatan per pilihan = daya tampung / peminat tahun lalu x 100, dihitung dan dilabeli
 * dengan fungsi yang sama dengan Assessment SNBP. Bukan perkiraan hasil seleksi. Modul murni.
 */
import { calculateKeketatan } from "@/lib/assessment/calculatePeluang";
import { URUTAN_TINGKAT } from "@/lib/shared/saranJurusan";

/** Peminat per 1 kursi; null bila datanya belum ada (0 diperlakukan belum ada: tidak ditebak). */
export function hitungRasio(peminat: number | null, dayaTampung: number | null): number | null {
  if (!peminat || !dayaTampung || peminat < 0 || dayaTampung < 0) return null;
  return Math.round((peminat / dayaTampung) * 100) / 100;
}

export function keketatanSnbt(peminat: number | null, dayaTampung: number | null): { score: number; label: string } | null {
  return hitungRasio(peminat, dayaTampung) === null ? null : calculateKeketatan(dayaTampung as number, peminat as number);
}

/** Arah makna angka keketatan, dalam kalimat. */
export function artiKeketatan(score: number): string {
  if (score > 100) return "Daya tampung lebih besar dari peminat tahun lalu";
  const dari100 = score < 0.5 ? "Kurang dari 1" : `Kira-kira ${Math.round(score)}`;
  return `${dari100} dari 100 peminat tahun lalu tertampung`;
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
  /** Label keketatan; null bila datanya belum ada. */
  tingkat: string | null;
}

export interface RingkasanPortofolio {
  /** Jumlah pilihan per label keketatan, dari paling ketat. */
  campuran: { tingkat: string; jumlah: number }[];
  /** Label pilihan dalam urutan yang disarankan; kosong bila urutan sekarang sudah begitu. */
  saranUrutan: string[];
  catatan: string[];
}

export function ringkasanPortofolio(pilihan: ButirPortofolio[]): RingkasanPortofolio {
  const campuran = URUTAN_TINGKAT.map((tingkat) => ({ tingkat, jumlah: pilihan.filter((p) => p.tingkat === tingkat).length })).filter(
    (c) => c.jumlah > 0,
  );

  // Persaingan tertinggi (ambisius) di depan; yang datanya belum ada di belakang.
  const urut = [...pilihan].sort((a, b) => (b.rasio ?? -1) - (a.rasio ?? -1) || a.urutan - b.urutan);
  const berubah = urut.some((p, i) => p !== pilihan[i]);

  const catatan: string[] = [];
  const berlabel = pilihan.flatMap((p) => p.tingkat ?? []);
  if (pilihan.length === 1) {
    catatan.push("Baru ada satu pilihan. Kamu masih bisa menambah pilihan lain dengan tingkat persaingan berbeda.");
  }
  if (berlabel.length > 1) {
    if (berlabel.every((t) => t.endsWith("Ketat"))) {
      catatan.push("Semua pilihanmu ketat. Pertimbangkan satu pilihan yang lebih longgar sebagai cadangan.");
    } else if (berlabel.every((t) => t.endsWith("Longgar"))) {
      catatan.push("Semua pilihanmu longgar. Kalau ada prodi yang lebih kamu inginkan, masih ada ruang untuk pilihan ambisius.");
    }
  }
  if (pilihan.some((p) => p.rasio === null)) {
    catatan.push("Ada pilihan yang datanya belum tersedia, jadi tidak bisa dibandingkan.");
  }
  return { campuran, saranUrutan: berubah ? urut.map((p) => p.label) : [], catatan };
}
