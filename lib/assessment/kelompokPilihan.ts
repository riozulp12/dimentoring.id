/** Server only: nama prodi -> pemetaan_prodi_kelompok -> ref_kelompok_prodi. */
import { supabaseServer } from "@/lib/supabase/server";
import { normalisasiNamaProdi } from "@/lib/shared/kelompokProdi/normalisasi";
import type { KelompokMapel } from "@/lib/assessment/nilaiMapelPendukung";

const KOLOM_KELOMPOK =
  "maks_mapel, bebas, mapel_grup_merdeka, mapel_grup_k13_ipa, mapel_grup_k13_ips, mapel_grup_k13_bahasa";

export interface DataMapelForm {
  kelompok: Record<number, KelompokMapel>;
  /** ptnJurusanId -> id kelompok; prodi tanpa kelompok tidak ada di sini. */
  prodi: Record<string, number>;
}

/** Untuk formulir (hanya saat saklar menyala). Gagal baca -> kosong: formulir tampil "belum tersedia". */
export async function muatDataMapelForm(opsi: { id: string; jurusan: string }[]): Promise<DataMapelForm> {
  const hasil: DataMapelForm = { kelompok: {}, prodi: {} };
  const ref = await supabaseServer.from("ref_kelompok_prodi").select(`id, ${KOLOM_KELOMPOK}`);
  if (ref.error) {
    console.error("[assessment/kelompokPilihan] query kelompok gagal:", ref.error);
    return hasil;
  }
  for (const b of (ref.data ?? []) as unknown as (KelompokMapel & { id: number })[]) hasil.kelompok[b.id] = b;

  const peta = new Map<string, number>();
  for (let dari = 0; ; dari += 1000) {
    const { data, error } = await supabaseServer
      .from("pemetaan_prodi_kelompok")
      .select("nama_normal, status, kelompok_id")
      .order("nama_normal")
      .range(dari, dari + 999);
    if (error) {
      console.error("[assessment/kelompokPilihan] query pemetaan gagal:", error);
      break;
    }
    for (const b of data ?? []) {
      if (b.status !== "tanpa_kelompok" && b.kelompok_id) peta.set(b.nama_normal as string, b.kelompok_id as number);
    }
    if (!data || data.length < 1000) break;
  }
  for (const o of opsi) {
    const id = peta.get(normalisasiNamaProdi(o.jurusan));
    if (id) hasil.prodi[o.id] = id;
  }
  return hasil;
}

/** Urutan hasil = urutan nama. null (-> P = R) bila belum dipetakan, 'tanpa_kelompok', atau gagal baca. */
export async function ambilKelompokPilihan(namaJurusan: string[]): Promise<(KelompokMapel | null)[]> {
  const nama = namaJurusan.map(normalisasiNamaProdi);
  const { data, error } = await supabaseServer
    .from("pemetaan_prodi_kelompok")
    .select(
      `nama_normal, status, ref_kelompok_prodi(${KOLOM_KELOMPOK})`,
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
