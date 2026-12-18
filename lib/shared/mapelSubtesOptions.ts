/**
 * Daftar LENGKAP opsi checklist "Mapel Tersulit" (Siswa) & "Mapel/Subtes
 * Diampu" (Mentor) di onboarding — PRD Bagian 7.0.2.
 *
 * Dikelompokkan per section supaya tidak membingungkan saat di-scroll:
 * subtes resmi SNBT, lalu TKA (Mapel Utama wajib semua jurusan + Mapel
 * Pilihan per rumpun IPA/IPS). Satu sumber untuk kedua checklist — kalau
 * daftar resminya berubah, cukup diubah di sini.
 *
 * PENTING (backward compatibility): nilai di sini adalah teks yang DISIMPAN
 * ke database. Daftar lama masih punya varian penamaan berbeda (mis.
 * "Literasi B. Indonesia", "Pemahaman Bacaan & Menulis") yang sudah tersimpan
 * di akun existing. Nilai lama itu TIDAK dimigrasikan/dihapus — ChecklistGrid
 * tetap merender pilihan tersimpan yang tidak ada di daftar ini sebagai
 * section terpisah, jadi user lama tidak kehilangan pilihannya.
 */

export interface ChecklistGroup {
  label: string;
  options: string[];
}

/** 7 subtes resmi SNBT (UTBK). */
export const SUBTES_SNBT = [
  "Penalaran Umum",
  "Pengetahuan dan Pemahaman Umum",
  "Pemahaman Bacaan dan Menulis",
  "Pengetahuan Kuantitatif",
  "Literasi Ilmu Pengetahuan",
  "Literasi dalam Bahasa Inggris",
  "Penalaran Matematika",
] as const;

/** TKA Mapel Utama — wajib untuk SEMUA jurusan. */
export const TKA_MAPEL_UTAMA = ["Matematika", "Bahasa Indonesia", "Bahasa Inggris"] as const;

/** TKA Mapel Pilihan — 3 mapel sesuai rumpun jurusan siswa. */
export const TKA_MAPEL_PILIHAN_IPA = ["Kimia", "Fisika", "Biologi"] as const;
export const TKA_MAPEL_PILIHAN_IPS = ["Sejarah", "Ekonomi", "Geografi"] as const;

/** Dipakai kedua checklist (Mapel Tersulit siswa & Subtes Diampu mentor) —
 * daftarnya sengaja SAMA supaya siswa & mentor memakai kosakata yang identik. */
export const MAPEL_SUBTES_GROUPS: ChecklistGroup[] = [
  { label: "SNBT", options: [...SUBTES_SNBT] },
  { label: "TKA — Mapel Utama", options: [...TKA_MAPEL_UTAMA] },
  { label: "TKA — Mapel Pilihan (IPA/Saintek)", options: [...TKA_MAPEL_PILIHAN_IPA] },
  { label: "TKA — Mapel Pilihan (IPS/Soshum)", options: [...TKA_MAPEL_PILIHAN_IPS] },
  { label: "Lainnya", options: ["Lainnya"] },
];

/** Semua nilai valid (flat) — dipakai untuk membedakan pilihan tersimpan lama
 * yang tidak lagi ada di daftar resmi. */
export const MAPEL_SUBTES_ALL: string[] = MAPEL_SUBTES_GROUPS.flatMap((group) => group.options);

/**
 * Nama lama di tabel master `subtes`, per nama resmi di atas. Dipakai untuk semua pencocokan lewat NAMA
 * (pilihan checklist, profil mentor, berkas impor soal) supaya tetap kena subtes yang sama selama masa
 * transisi: database yang belum menjalankan db/rename_subtes_*.sql, layar yang dimuat sebelum ganti nama,
 * dan berkas Excel/template lama.
 */
const SUBTES_NAMA_ALIAS: Record<string, string[]> = {
  "Pemahaman Bacaan dan Menulis": ["Pemahaman Bacaan & Menulis"],
  "Literasi Ilmu Pengetahuan": [
    "Literasi dalam Bahasa Indonesia",
    "Literasi Bahasa Indonesia",
    "Literasi B. Indonesia",
    "Literasi Indonesia",
  ],
  "Literasi dalam Bahasa Inggris": ["Literasi B. Inggris"],
};

/** Nama resmi untuk nama lama; nama lain dikembalikan apa adanya. */
export function namaSubtesResmi(nama: string): string {
  const kunci = nama.trim().toLowerCase();
  return Object.entries(SUBTES_NAMA_ALIAS).find(([, lama]) => lama.some((a) => a.toLowerCase() === kunci))?.[0] ?? nama;
}

/** Semua kemungkinan `subtes.nama` untuk satu nama: nama itu sendiri, nama resmi, lalu alias lamanya. */
export function subtesNamaCandidates(label: string): string[] {
  const resmi = namaSubtesResmi(label);
  return [...new Set([label, resmi, ...(SUBTES_NAMA_ALIAS[resmi] ?? [])])];
}
