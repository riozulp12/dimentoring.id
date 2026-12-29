import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { hariDalamBulan, type PeranTampil } from "@/lib/admin/bulanAnalytics";

export interface BarisPengunjung {
  tanggal: string;
  peran: string;
  pengunjung_unik: number;
  total_kunjungan: number;
  kunjungan_1: number;
  kunjungan_2: number;
  kunjungan_3: number;
  kunjungan_4plus: number;
}

export interface HariPengunjung {
  tanggal: string;
  unik: number;
  kunjungan: number;
  sebaran: [number, number, number, number];
}

export const rataKunjungan = (kunjungan: number, unik: number) => (unik ? (kunjungan / unik).toFixed(2) : "-");

/** Gabungkan per tanggal sesuai peran yang dipilih; semua hari bulan itu ada. */
export function susunPengunjung(baris: BarisPengunjung[], bulan: string, peran: PeranTampil) {
  const hari: HariPengunjung[] = hariDalamBulan(bulan).map((tanggal) => ({ tanggal, unik: 0, kunjungan: 0, sebaran: [0, 0, 0, 0] }));
  const peta = new Map(hari.map((h) => [h.tanggal, h]));
  for (const b of baris) {
    const h = peta.get(b.tanggal);
    if (!h || (peran !== "semua" && b.peran !== peran)) continue;
    h.unik += b.pengunjung_unik;
    h.kunjungan += b.total_kunjungan;
    [b.kunjungan_1, b.kunjungan_2, b.kunjungan_3, b.kunjungan_4plus].forEach((n, i) => (h.sebaran[i] += n));
  }
  const unik = hari.reduce((n, h) => n + h.unik, 0);
  const kunjungan = hari.reduce((n, h) => n + h.kunjungan, 0);
  return { hari, unik, kunjungan, rata: rataKunjungan(kunjungan, unik) };
}

/** Daftar bulan yang punya data; null = gagal dibaca. */
export async function getBulanPengunjung(): Promise<string[] | null> {
  const { data, error } = await supabaseServer.rpc("pengunjung_bulan");
  if (error) {
    console.error("[pengunjung] baca bulan gagal:", error.message);
    return null;
  }
  return ((data ?? []) as { bulan: string }[]).map((r) => r.bulan);
}

export async function getPengunjungBulan(bulan: string): Promise<BarisPengunjung[] | null> {
  const hari = hariDalamBulan(bulan);
  const { data, error } = await supabaseServer
    .from("pengunjung_harian")
    .select("tanggal, peran, pengunjung_unik, total_kunjungan, kunjungan_1, kunjungan_2, kunjungan_3, kunjungan_4plus")
    .gte("tanggal", hari[0])
    .lte("tanggal", hari[hari.length - 1]);
  if (error) {
    console.error("[pengunjung] baca gagal:", error.message);
    return null;
  }
  return data as BarisPengunjung[];
}
