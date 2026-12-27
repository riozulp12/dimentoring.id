/** Server only: nama prodi -> pemetaan_prodi_kelompok -> ref_kelompok_prodi. */
import { supabaseServer } from "@/lib/supabase/server";
import { normalisasiNamaProdi } from "@/lib/shared/kelompokProdi/normalisasi";
import type { KelompokMapel } from "@/lib/assessment/nilaiMapelPendukung";

/** Urutan hasil = urutan nama. null (-> P = R) bila belum dipetakan, 'tanpa_kelompok', atau gagal baca. */
export async function ambilKelompokPilihan(namaJurusan: string[]): Promise<(KelompokMapel | null)[]> {
  const nama = namaJurusan.map(normalisasiNamaProdi);
  const { data, error } = await supabaseServer
    .from("pemetaan_prodi_kelompok")
    .select(
      "nama_normal, status, ref_kelompok_prodi(maks_mapel, bebas, mapel_grup_merdeka, mapel_grup_k13_ipa, mapel_grup_k13_ips, mapel_grup_k13_bahasa)",
    )
    .in("nama_normal", nama);
  if (error) {
    console.error("[assessment/kelompokPilihan] query pemetaan gagal:", error);
    return nama.map(() => null);
  }
  const peta = new Map(
    (data ?? [])
      .filter((b) => b.status !== "tanpa_kelompok")
      .map((b) => [b.nama_normal as string, b.ref_kelompok_prodi as unknown as KelompokMapel | null]),
  );
  return nama.map((n) => peta.get(n) ?? null);
}
