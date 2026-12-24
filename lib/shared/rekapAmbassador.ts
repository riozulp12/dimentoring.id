/** Bentuk data & pembacaan filter "Rekap Ambassador", dipakai rute Admin dan halamannya. */

export const PER_HALAMAN_REKAP = 25;

export interface FilterRekap {
  dari: string | null;
  sampai: string | null;
  cari: string | null;
  halaman: number;
}

export interface BarisRekap {
  id: string;
  nama: string;
  kode: string;
  klik: number;
  pendaftar: number;
  cekPeluang: number;
  pembeli: number;
  poinPending: number;
  poinAktif: number;
  poinDicairkan: number;
  tinjauan: number;
  terakhir: string | null;
}

export interface HasilRekap {
  total: number;
  ringkasan: {
    pengajak: number;
    pendaftar: number;
    pembeli: number;
    poinPending: number;
    poinAktif: number;
    poinDicairkan: number;
  };
  baris: BarisRekap[];
}

export interface DiajakItem {
  id: string;
  /** Sudah disamarkan di server. */
  nama: string;
  status: string;
  tanggal: string;
  cekPeluang: boolean;
  beli: boolean;
  poin: number | null;
  statusPoin: string | null;
}

/** Hanya tanggal kalender yang benar (YYYY-MM-DD); selain itu dianggap tidak diisi. */
function tanggal(v: string | null): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) ? v : null;
}

export function parseFilterRekap(params: URLSearchParams): FilterRekap {
  const halaman = Number(params.get("halaman"));
  return {
    dari: tanggal(params.get("dari")),
    sampai: tanggal(params.get("sampai")),
    cari: params.get("cari")?.trim().slice(0, 100) || null,
    halaman: Number.isInteger(halaman) && halaman >= 1 && halaman <= 10_000 ? halaman : 1,
  };
}
