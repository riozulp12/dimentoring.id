/**
 * Data halaman /assessment. Data SNBT (opsi prodi + konfigurasi) sengaja TIDAK ikut di
 * halaman: diambil terpisah lewat GET /api/assessment/snbt saat tab SNBT dibuka.
 */
import "server-only";
import { bacaPtnJurusan, type PtnJurusanOptionRow, type SaringanPtn } from "@/lib/landing/getPtnJurusanOptions";
import type { PtnJurusanOption } from "@/app/assessment/AssessmentSNBPForm";
import { konfigurasiUntukForm, type KonfigurasiForm } from "./snbt/konfigurasi";
import { muatKonfigurasiAktif } from "./snbt/server";

export interface DataFormSnbt {
  konfigurasi: KonfigurasiForm;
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

interface OpsiProdi {
  options: PtnJurusanOption[];
  tahunTerbaru: number | null;
  lengkap: boolean;
}

/**
 * Cache di memori instance server, per jalur + tahun data, 10 menit. Isinya HANYA daftar
 * prodi publik dari ptn_jurusan: tidak ada yang bergantung pada pengguna atau request.
 * Konfigurasi SNBT tidak ikut di-cache supaya perubahan aturan langsung berlaku.
 */
const CACHE_OPSI_MS = 10 * 60 * 1000;
const cacheOpsi = new Map<string, { sampai: number; isi: Promise<OpsiProdi> }>();

export const kosongkanCacheOpsi = () => cacheOpsi.clear();

async function bacaOpsi(saringan: SaringanPtn): Promise<OpsiProdi> {
  const { rows, lengkap } = await bacaPtnJurusan(saringan);
  const tahunTerbaru = rows.reduce<number | null>((latest, row) => (latest === null || row.tahunData > latest ? row.tahunData : latest), null);
  return { options: keOpsi(rows), tahunTerbaru, lengkap };
}

function opsiProdi(saringan: SaringanPtn): Promise<OpsiProdi> {
  const kunci = `${saringan.jalur}:${saringan.tahunData ?? "semua"}`;
  const ada = cacheOpsi.get(kunci);
  if (ada && ada.sampai > Date.now()) return ada.isi;
  // Promise-nya yang disimpan: permintaan bersamaan berbagi satu pembacaan.
  const entri = { sampai: Date.now() + CACHE_OPSI_MS, isi: bacaOpsi(saringan) };
  cacheOpsi.set(kunci, entri);
  const buang = () => {
    if (cacheOpsi.get(kunci) === entri) cacheOpsi.delete(kunci);
  };
  // Gagal, tidak lengkap, atau kosong tidak disimpan.
  entri.isi.then((h) => {
    if (!h.lengkap || h.options.length === 0) buang();
  }, buang);
  return entri.isi;
}

export async function muatDataHalamanAssessment() {
  // SNBP tidak disaring per tahun: datanya tidak punya konfigurasi tahun, semua tahun ditawarkan.
  const [snbp, konfigurasiSnbt] = await Promise.all([opsiProdi({ jalur: "snbp" }), muatKonfigurasiAktif()]);
  // Disclaimer (BR-4/FR-3.6) wajib menampilkan tahun data — ptn_jurusan.tahun_data
  // per-baris, jadi dipakai tahun TERBARU di antara seluruh data SNBP sebagai
  // representasi tunggal di banner sebelum siswa memilih prodi manapun.
  return { ptnJurusanOptions: snbp.options, tahunData: snbp.tahunTerbaru, snbtDibuka: konfigurasiSnbt !== null };
}

/** null = SNBT belum dibuka, atau tidak ada prodi untuk tahun data konfigurasinya. */
export async function muatDataFormSnbt(): Promise<DataFormSnbt | null> {
  const cfg = await muatKonfigurasiAktif();
  if (!cfg) return null;
  const { options } = await opsiProdi({ jalur: "snbt", tahunData: cfg.snapshotData.tahun_daya_tampung });
  if (options.length === 0) return null;
  return { konfigurasi: konfigurasiUntukForm(cfg), options };
}
