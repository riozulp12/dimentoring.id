import { supabaseServer } from "@/lib/supabase/server";
import { normalisasiNamaProdi } from "@/lib/shared/kelompokProdi/normalisasi";
import { petakanOtomatis } from "@/lib/shared/kelompokProdi/petakan";

export type StatusPemetaan = "belum" | "tinjau" | "otomatis" | "manual" | "tanpa_kelompok";

export interface BarisPemetaan {
  namaNormal: string;
  contoh: string;
  jumlahBaris: number;
  jumlahDipilih: number;
  status: StatusPemetaan;
  kelompokId: number | null;
  /** Kandidat dari aturan kata kunci, hanya untuk membantu Admin memilih. */
  saran: number[];
}

export interface KelompokProdi {
  id: number;
  rumpun: string;
  nama: string;
  mapel_merdeka_teks: string;
  mapel_k13_ipa_teks: string;
  mapel_k13_ips_teks: string;
  mapel_k13_bahasa_teks: string;
  perlu_tinjau: boolean;
  diverifikasi_manusia: boolean;
}

const HALAMAN = 1000;

/** PostgREST membatasi 1000 baris per permintaan. */
async function semua<T>(
  ambil: (dari: number, sampai: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[] | null> {
  const hasil: T[] = [];
  for (let dari = 0; ; dari += HALAMAN) {
    const { data, error } = await ambil(dari, dari + HALAMAN - 1);
    if (error) {
      console.error("[kelompokProdi] baca data gagal:", error);
      return null;
    }
    const baris = (data ?? []) as T[];
    hasil.push(...baris);
    if (baris.length < HALAMAN) return hasil;
  }
}

export async function getKelompokProdi(): Promise<KelompokProdi[] | null> {
  const { data, error } = await supabaseServer
    .from("ref_kelompok_prodi")
    .select(
      "id, rumpun, nama, mapel_merdeka_teks, mapel_k13_ipa_teks, mapel_k13_ips_teks, mapel_k13_bahasa_teks, perlu_tinjau, diverifikasi_manusia",
    )
    .order("id");
  if (error) {
    console.error("[kelompokProdi] baca ref_kelompok_prodi gagal:", error);
    return null;
  }
  return (data ?? []) as KelompokProdi[];
}

/** Daftar nama dari ptn_jurusan SNBP (bukan dari CSV), supaya nama di luar benih tetap muncul sebagai "belum". */
export async function getPemetaanProdi(): Promise<BarisPemetaan[] | null> {
  const [prodi, pilihan, peta] = await Promise.all([
    semua<{ id: string; nama_jurusan: string }>((a, b) =>
      supabaseServer.from("ptn_jurusan").select("id, nama_jurusan").eq("jalur", "snbp").order("id").range(a, b),
    ),
    // Hanya pilihan siswa sendiri, bukan baris rekomendasi.
    semua<{ ptn_jurusan_id: string }>((a, b) =>
      supabaseServer.from("assessment_pilihan").select("ptn_jurusan_id").eq("is_rekomendasi", false).order("id").range(a, b),
    ),
    semua<{ nama_normal: string; kelompok_id: number | null; status: StatusPemetaan }>((a, b) =>
      supabaseServer.from("pemetaan_prodi_kelompok").select("nama_normal, kelompok_id, status").order("nama_normal").range(a, b),
    ),
  ]);
  if (!prodi || !pilihan || !peta) return null;

  const dipilih = new Map<string, number>();
  for (const p of pilihan) dipilih.set(p.ptn_jurusan_id, (dipilih.get(p.ptn_jurusan_id) ?? 0) + 1);
  const petaNama = new Map(peta.map((p) => [p.nama_normal, p]));
  const hasil = new Map<string, BarisPemetaan>();
  for (const p of prodi) {
    const nama = normalisasiNamaProdi(p.nama_jurusan);
    if (!nama) continue;
    let b = hasil.get(nama);
    if (!b) {
      const ada = petaNama.get(nama);
      const otomatis = petakanOtomatis(nama);
      b = {
        namaNormal: nama,
        contoh: p.nama_jurusan,
        jumlahBaris: 0,
        jumlahDipilih: 0,
        status: ada?.status ?? "belum",
        kelompokId: ada?.kelompok_id ?? null,
        saran: otomatis === null ? [] : otomatis.status === "otomatis" ? [otomatis.kelompokId] : otomatis.kandidat,
      };
      hasil.set(nama, b);
    }
    b.jumlahBaris += 1;
    b.jumlahDipilih += dipilih.get(p.id) ?? 0;
  }
  return [...hasil.values()];
}
