/**
 * Data halaman /assessment. Data SNBT (opsi prodi + konfigurasi) sengaja TIDAK ikut di
 * halaman: diambil terpisah lewat GET /api/assessment/snbt saat tab SNBT dibuka.
 */
import "server-only";
import { getPtnJurusanOptions, type PtnJurusanOptionRow } from "@/lib/landing/getPtnJurusanOptions";
import type { PtnJurusanOption } from "@/app/assessment/AssessmentSNBPForm";
import type { KonfigurasiSnbt } from "./snbt/konfigurasi";
import { muatKonfigurasiAktif } from "./snbt/server";

export interface DataFormSnbt {
  konfigurasi: KonfigurasiSnbt;
  options: PtnJurusanOption[];
}

function keOpsi(rows: PtnJurusanOptionRow[]): PtnJurusanOption[] {
  return [...rows]
    .sort(
      (a, b) =>
        a.namaUniversitas.localeCompare(b.namaUniversitas) ||
        a.namaJurusan.localeCompare(b.namaJurusan) ||
        a.jenjang.localeCompare(b.jenjang),
    )
    .map((row) => ({ id: row.id, universitas: row.namaUniversitas, jurusan: row.namaJurusan, jenjang: row.jenjang }));
}

export async function muatDataHalamanAssessment() {
  const [semua, konfigurasiSnbt] = await Promise.all([getPtnJurusanOptions(), muatKonfigurasiAktif()]);
  const snbpRows = semua.filter((row) => row.jalur === "snbp");
  // Disclaimer (BR-4/FR-3.6) wajib menampilkan tahun data — ptn_jurusan.tahun_data
  // per-baris, jadi dipakai tahun TERBARU di antara seluruh data SNBP sebagai
  // representasi tunggal di banner sebelum siswa memilih prodi manapun.
  const tahunData = snbpRows.reduce<number | null>((latest, row) => {
    return latest === null || row.tahunData > latest ? row.tahunData : latest;
  }, null);
  return { ptnJurusanOptions: keOpsi(snbpRows), tahunData, snbtDibuka: konfigurasiSnbt !== null };
}

/** null = SNBT belum dibuka, atau tidak ada prodi untuk tahun data konfigurasinya. */
export async function muatDataFormSnbt(): Promise<DataFormSnbt | null> {
  const cfg = await muatKonfigurasiAktif();
  if (!cfg) return null;
  const options = keOpsi(
    (await getPtnJurusanOptions()).filter((row) => row.jalur === "snbt" && row.tahunData === cfg.snapshotData.tahun_daya_tampung),
  );
  if (options.length === 0) return null;
  // Catatan ambang itu urusan internal: tidak dikirim ke browser.
  return { konfigurasi: { ...cfg, ambang: { ...cfg.ambang, catatan: "" } }, options };
}
