/**
 * Assessment SNBP — perhitungan Nilai Akhir, Keketatan, dan Peluang.
 * PRD Bagian 7.4.3/7.4.4 (FR-3.7, FR-3.8), Bagian 8 BR-4.
 *
 * PERINGATAN: Formula `calculatePeluang` (dan skala label di bawahnya) adalah
 * PLACEHOLDER Fase 1 — BELUM divalidasi tim akademik Dimentoring. Sengaja
 * dipisah ke modul ini (bukan ditulis inline di route handler) supaya gampang
 * diganti begitu formula final tersedia, tanpa menyentuh logic request/DB.
 */

export type TingkatKejuaraan = "internasional" | "nasional" | "provinsi" | "kabupaten_kota";
export type JuaraBerapa = "juara_1" | "juara_2" | "juara_3" | "partisipasi";

export const TINGKAT_KEJUARAAN_OPTIONS: { value: TingkatKejuaraan; label: string }[] = [
  { value: "internasional", label: "Internasional" },
  { value: "nasional", label: "Nasional" },
  { value: "provinsi", label: "Provinsi" },
  { value: "kabupaten_kota", label: "Kabupaten/Kota" },
];

export const JUARA_BERAPA_OPTIONS: { value: JuaraBerapa; label: string }[] = [
  { value: "juara_1", label: "Juara 1" },
  { value: "juara_2", label: "Juara 2" },
  { value: "juara_3", label: "Juara 3" },
  { value: "partisipasi", label: "Peserta/Partisipasi" },
];

// FR-3.7 — mapping Tingkat Kejuaraan x Juara Berapa -> skala 0-100 (PLACEHOLDER,
// perlu divalidasi tim akademik).
const PRESTASI_SCORE_MAP: Record<TingkatKejuaraan, Record<JuaraBerapa, number>> = {
  internasional: { juara_1: 100, juara_2: 95, juara_3: 90, partisipasi: 80 },
  nasional: { juara_1: 90, juara_2: 85, juara_3: 80, partisipasi: 70 },
  provinsi: { juara_1: 80, juara_2: 75, juara_3: 70, partisipasi: 60 },
  kabupaten_kota: { juara_1: 70, juara_2: 65, juara_3: 60, partisipasi: 50 },
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isTingkatKejuaraan(value: string): value is TingkatKejuaraan {
  // Object.hasOwn, bukan `in`: "toString"/"__proto__"/"constructor" bukan tingkat.
  return typeof value === "string" && Object.hasOwn(PRESTASI_SCORE_MAP, value);
}

export function isJuaraBerapa(value: string): value is JuaraBerapa {
  return value === "juara_1" || value === "juara_2" || value === "juara_3" || value === "partisipasi";
}

/** FR-3.7 — konversi 1 entri prestasi jadi skala 0-100. */
export function convertPrestasiToNilai(
  tingkatKejuaraan: TingkatKejuaraan,
  juaraBerapa: JuaraBerapa,
): number {
  return PRESTASI_SCORE_MAP[tingkatKejuaraan][juaraBerapa];
}

/** FR-3.8 (DIREVISI — skala resmi ditetapkan Rio, bukan lagi placeholder). */
export function getNilaiAkhirLabel(nilaiAkhir: number): string {
  if (nilaiAkhir >= 95) return "Sangat Tinggi";
  if (nilaiAkhir >= 86) return "Tinggi";
  if (nilaiAkhir >= 76) return "Sedang";
  if (nilaiAkhir >= 66) return "Rendah";
  if (nilaiAkhir >= 50) return "Sangat Rendah";
  return "Perlu Ditingkatkan";
}

/** Parameter rumus nilai akhir (PRD FR-3.8b). `w` = bobot rapor untuk nilai_akhir
 * dan label; `wAtas` = batas atas bobot untuk rentang; `u` = porsi prestasi. */
export const RUMUS_NILAI_AKHIR = { versi: "v4", w: 0.5, wAtas: 0.7, u: 0.5 } as const;

export const KALIMAT_ASUMSI_NILAI =
  "Estimasi dengan asumsi bobot rapor 50-70% dan nilai mapel pendukung setara rapor. Bobot sebenarnya ditetapkan tiap PTN dan belum dirilis untuk SNBP 2027. Bukan peluang lolos dan bukan rumus resmi.";

/** Pembulatan 2 desimal; toPrecision membuang galat floating point (79,86499999999 -> 79,87). */
export function bulatkanNilai(value: number): number {
  return Math.round(Number((value * 100).toPrecision(12))) / 100;
}

/**
 * N = w x R + (1 - w) x K2, dengan K2 = max(P, (1 - u) x P + u x A).
 * R = rata-rata rapor (belum dibulatkan), P = nilai mapel pendukung (asumsi
 * sementara: sama dengan R), A = skor prestasi atau null. Tanpa prestasi K2 = P.
 */
export function hitungNilaiAkhirV2(
  r: number,
  a: number | null,
  { w, u, p = r }: { w: number; u: number; p?: number },
): number {
  const k2 = a === null ? p : Math.max(p, (1 - u) * p + u * a);
  return bulatkanNilai(w * r + (1 - w) * k2);
}

export function calculateNilaiAkhir(
  rataRataRapor: number,
  nilaiPrestasi: number | null,
  nilaiMapelPendukung?: number,
): { nilaiAkhir: number; nilaiW70: number; label: string } {
  const { w, wAtas, u } = RUMUS_NILAI_AKHIR;
  const p = nilaiMapelPendukung;
  const nilaiAkhir = hitungNilaiAkhirV2(rataRataRapor, nilaiPrestasi, { w, u, p });
  const nilaiW70 = hitungNilaiAkhirV2(rataRataRapor, nilaiPrestasi, { w: wAtas, u, p });
  return { nilaiAkhir, nilaiW70, label: getNilaiAkhirLabel(nilaiAkhir) };
}

/** FR-3.8e: bonus prestasi (poin) untuk hasil v4. Total dibatasi BONUS_PRESTASI_MAKS. */
export const BONUS_PRESTASI: Record<TingkatKejuaraan, Record<JuaraBerapa, number>> = {
  internasional: { juara_1: 3, juara_2: 2.5, juara_3: 2, partisipasi: 1 },
  nasional: { juara_1: 2, juara_2: 1.5, juara_3: 1, partisipasi: 0.5 },
  provinsi: { juara_1: 1.5, juara_2: 1, juara_3: 0.75, partisipasi: 0.25 },
  kabupaten_kota: { juara_1: 1, juara_2: 0.75, juara_3: 0.5, partisipasi: 0.25 },
};
export const BONUS_PRESTASI_MAKS = 3;

export function bonusPrestasi(tingkat: string, juara: string): number {
  if (!Object.hasOwn(BONUS_PRESTASI, tingkat)) return 0;
  const baris = BONUS_PRESTASI[tingkat as TingkatKejuaraan];
  if (!Object.hasOwn(baris, juara)) return 0;
  return Math.min(BONUS_PRESTASI_MAKS, baris[juara as JuaraBerapa]);
}

/** N = min(100, w x R + (1 - w) x P + bonus). P default R. */
export function hitungNilaiAkhirV4(r: number, bonus: number, { w, p = r }: { w: number; p?: number }): number {
  return bulatkanNilai(Math.min(100, w * r + (1 - w) * p + Math.min(BONUS_PRESTASI_MAKS, Math.max(0, bonus))));
}

export interface Rumus {
  versi: "v2" | "v3" | "v4";
  /** null kalau kedua bobot memberi angka yang sama. */
  rentang: [number, number] | null;
  bonus: number;
}

/** Dari input_data tersimpan. Hasil tanpa rumus_versi (v1) -> null. */
export function bacaRumus(inputData: unknown, nilaiAkhir: number | null): Rumus | null {
  const d = inputData as { rumus_versi?: unknown; nilai_w70?: unknown; bonus_prestasi?: unknown } | null;
  const versi = d?.rumus_versi;
  if (versi !== "v2" && versi !== "v3" && versi !== "v4") return null;
  const w70 = d!.nilai_w70;
  const rentang: Rumus["rentang"] =
    typeof w70 !== "number" || nilaiAkhir === null || w70 === nilaiAkhir
      ? null
      : [Math.min(nilaiAkhir, w70), Math.max(nilaiAkhir, w70)];
  return { versi, rentang, bonus: typeof d!.bonus_prestasi === "number" ? d!.bonus_prestasi : 0 };
}

export type SumberNilaiPendukung = "mapel_pendukung" | "smk" | "asumsi_sama_dengan_rapor";

export const KALIMAT_MAPEL_PENDUKUNG =
  "Estimasi dengan asumsi bobot rapor 50-70%. Mapel pendukung mengikuti Kepmendikdasmen 102/M/2025 untuk kelompok prodi ini; mapel dan bobot akhir ditetapkan tiap PTN, dan bobot belum dirilis untuk SNBP 2027. Bukan peluang lolos dan bukan rumus resmi.";

export interface NilaiPilihan {
  nilaiAkhir: number | null;
  label: string | null;
  rentang: [number, number] | null;
  /** null = baris tanpa nilai per pilihan (data lama): angka di atas berasal dari assessments. */
  rinci: { pSumber: SumberNilaiPendukung; pNilai: number; pMapel: { mapel: string; nilai: number }[] } | null;
}

/** Kolom per pilihan di assessment_pilihan; NULL/tidak ada -> jatuh ke nilai di assessments. */
export function bacaNilaiPilihan(
  baris: { nilai_akhir?: unknown; nilai_akhir_w70?: unknown; p_nilai?: unknown; p_sumber?: unknown; p_mapel?: unknown },
  header: { nilaiAkhir: number | null; label: string | null },
): NilaiPilihan {
  if (baris.nilai_akhir === null || baris.nilai_akhir === undefined) return { ...header, rentang: null, rinci: null };
  const n = Number(baris.nilai_akhir);
  const w70 = baris.nilai_akhir_w70 === null || baris.nilai_akhir_w70 === undefined ? n : Number(baris.nilai_akhir_w70);
  return {
    nilaiAkhir: n,
    label: getNilaiAkhirLabel(n),
    rentang: w70 === n ? null : [Math.min(n, w70), Math.max(n, w70)],
    rinci: {
      pSumber: (baris.p_sumber as SumberNilaiPendukung | null) ?? "asumsi_sama_dengan_rapor",
      pNilai: Number(baris.p_nilai),
      pMapel: Array.isArray(baris.p_mapel) ? (baris.p_mapel as { mapel: string; nilai: number }[]) : [],
    },
  };
}

/** Skala label Keketatan — resmi (FR-3.2b, ditulis pertama kali di PRD Bagian
 * 7.4.4, REVISI dari skala lama yang tidak pernah tercatat di PRD). SATU-
 * SATUNYA tempat skala ini boleh didefinisikan — Assessment SNBP, Rekomendasi
 * Jurusan, dan Widget Cek Keketatan landing page semuanya lewat
 * calculateKeketatan (yang memanggil fungsi ini), jangan hardcode ulang. */
export function getKeketatanLabel(keketatanScore: number): string {
  if (keketatanScore > 30) return "Sangat Longgar";
  if (keketatanScore > 25) return "Longgar";
  if (keketatanScore > 17) return "Sedang";
  if (keketatanScore > 9) return "Ketat";
  return "Sangat Ketat";
}

/** Formula publik (FR-3.2) — sama untuk semua siswa pada PTN+jurusan+jenjang yang sama. */
export function calculateKeketatan(
  kuotaTahunBerjalan: number,
  jumlahPeminatTahunLalu: number,
): { score: number; label: string } {
  // Peminat 0 tidak seharusnya terjadi (data historis nyata), tapi dijaga di sini
  // supaya tidak menghasilkan Infinity/NaN kalau data sumber (snpmb.id) belum lengkap.
  const score = jumlahPeminatTahunLalu > 0 ? round2((kuotaTahunBerjalan / jumlahPeminatTahunLalu) * 100) : 0;
  return { score, label: getKeketatanLabel(score) };
}

/** Skala label Peluang — resmi (FR-3.9, ditulis pertama kali di PRD Bagian
 * 7.4.3/7.4.4). Formula penghitung skor (calculatePeluang di bawah) masih
 * PLACEHOLDER belum divalidasi statistik, tapi skala label >85/60-85/<60 ini
 * sudah resmi, bukan placeholder lagi. */
export function getPeluangLabel(peluangScore: number): string {
  if (peluangScore > 85) return "Peluang Besar";
  if (peluangScore >= 60) return "Peluang Sedang";
  return "Peluang Kecil";
}

/**
 * Formula PLACEHOLDER — belum divalidasi tim akademik Dimentoring (FR-3.9).
 * Personal (FR-3.2): mempertimbangkan Nilai Akhir siswa relatif terhadap
 * tingkat Keketatan. Hasil sudah berskala 0-100 (persen) — tampilkan dengan
 * simbol "%" di frontend, sama format dengan Keketatan.
 */
export function calculatePeluang(
  nilaiAkhir: number,
  keketatanScore: number,
): { score: number; label: string } {
  const score = round2(nilaiAkhir * 0.6 + Math.min(keketatanScore, 100) * 0.4);
  return { score, label: getPeluangLabel(score) };
}
