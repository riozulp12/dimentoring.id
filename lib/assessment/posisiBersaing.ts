/**
 * Posisi bersaing (perkiraan) SNBP (PRD FR-3.9). Modul murni. Bukan probabilitas: aturan transparan
 * dari Nilai Akhir (N), keketatan (K = kuota dibanding peminat tahun lalu, persen), dan urutan pilihan.
 * Dihitung SAAT TAMPIL dari N dan K tersimpan, jadi hasil lama ikut memakai aturan ini.
 */
import { AMBANG_NILAI, bacaNilaiPilihan } from "./calculatePeluang";

export type Posisi = "BESAR" | "SEDANG" | "TANTANGAN" | "KECIL";
export type PitaKeketatan = "Sangat ketat" | "Ketat" | "Sedang" | "Longgar";
/** Dari paling ketat. */
export const URUTAN_PITA: readonly PitaKeketatan[] = ["Sangat ketat", "Ketat", "Sedang", "Longgar"];

export const LABEL_POSISI: Record<Posisi, string> = { BESAR: "Besar", SEDANG: "Sedang", TANTANGAN: "Tantangan", KECIL: "Kecil" };
export const PERINGKAT_POSISI: Record<Posisi, number> = { KECIL: 0, TANTANGAN: 1, SEDANG: 2, BESAR: 3 };

export const KETERANGAN_POSISI =
  "Posisi bersaing menggabungkan dua hal: seberapa tinggi nilai akhirmu dan seberapa ketat prodi yang kamu pilih (berapa dari 100 peminat yang bisa diterima menurut kuota tahun ini). Ini perkiraan untuk membantumu menyusun strategi memilih prodi, bukan jaminan diterima atau tidak diterima. Pilihan kedua dibuat lebih rendah karena pilihan kedua jauh lebih sulit diterima.";
export const KALIMAT_PILIHAN_DUA_SANGAT_KETAT =
  "Prodi ini sangat ketat; kuotanya biasanya sudah terisi dari pilihan pertama, jadi pilihan kedua jarang diterima.";
export const KALIMAT_TANPA_KEKETATAN = "Data keketatan prodi ini belum tersedia";

/**
 * Label keketatan (FR-3.2b): SATU-SATUNYA tempat skalanya didefinisikan. K = kuota dibanding peminat
 * dalam persen. null = K tidak ada (kosong, atau 0 karena datanya belum ada). Batas tepat masuk pita
 * yang lebih longgar.
 */
export function pitaKeketatan(k: number | null | undefined): PitaKeketatan | null {
  if (typeof k !== "number" || !Number.isFinite(k) || k <= 0) return null;
  if (k < 5) return "Sangat ketat";
  if (k < 10) return "Ketat";
  return k < 20 ? "Sedang" : "Longgar";
}

/** Baris: posisi nilai. Kolom: sangat ketat, ketat, sedang, longgar. */
const MATRIKS: Record<"kuat" | "menengah" | "rendah", Record<PitaKeketatan, Posisi>> = {
  kuat: { "Sangat ketat": "TANTANGAN", Ketat: "SEDANG", Sedang: "SEDANG", Longgar: "BESAR" },
  menengah: { "Sangat ketat": "KECIL", Ketat: "KECIL", Sedang: "SEDANG", Longgar: "SEDANG" },
  rendah: { "Sangat ketat": "KECIL", Ketat: "KECIL", Sedang: "KECIL", Longgar: "SEDANG" },
};

/** Pilihan kedua diturunkan; tidak pernah BESAR. */
const TURUN: Record<Posisi, Posisi> = { BESAR: "SEDANG", SEDANG: "KECIL", TANTANGAN: "KECIL", KECIL: "KECIL" };

export function posisiBersaing(n: number | null | undefined, k: number | null | undefined, urutanPilihan: number): Posisi | null {
  const pita = pitaKeketatan(k);
  if (!pita || typeof n !== "number" || !Number.isFinite(n)) return null;
  const baris = n >= AMBANG_NILAI.tinggi ? "kuat" : n >= AMBANG_NILAI.sedang ? "menengah" : "rendah";
  const posisi = MATRIKS[baris][pita];
  return urutanPilihan > 1 ? TURUN[posisi] : posisi;
}

/** Dari satu baris assessment_pilihan; nilai per pilihan bila ada, selain itu nilai di assessments. */
export function posisiPilihan(
  baris: { urutan_pilihan: number; keketatan_score: unknown; nilai_akhir?: unknown },
  nilaiAssessment: number | null,
): Posisi | null {
  const n = bacaNilaiPilihan(baris, { nilaiAkhir: nilaiAssessment, label: null }).nilaiAkhir;
  const k = baris.keketatan_score === null ? null : Number(baris.keketatan_score);
  return posisiBersaing(n === null ? null : Number(n), k, baris.urutan_pilihan);
}
