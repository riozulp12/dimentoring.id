/** Kelas yang disarankan di halaman hasil Assessment (semua jalur). Server saja. */
import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { idKelasDiikuti, queryKelasKatalog, toCardPreviewList, type KelasCardPreview } from "@/lib/dashboard/getProgramData";
import { bisaDitawarkan, kartuRekomendasi, MAKS_KELAS_REKOMENDASI, type KartuRekomendasi } from "@/lib/shared/kartuRekomendasi";
import { pilihKelasUmum } from "@/lib/shared/saranProdukAssessment";

type BarisKatalog = Parameters<typeof toCardPreviewList>[0];

export async function muatKelasRekomendasi(
  assessmentUserId: string | null,
  session: { userId: string } | null,
): Promise<{ kelasRekomendasi: KartuRekomendasi[]; kelasPersonal: boolean }> {
  // Kelas yang sudah diikuti PENGUNJUNG (bukan pemilik hasil) tidak ditawarkan; gagal baca = tanpa rekomendasi.
  const diikuti = session ? await idKelasDiikuti(session.userId) : new Set<string>();
  if (diikuti === null) return { kelasRekomendasi: [], kelasPersonal: false };
  const layak = async (rows: unknown): Promise<KelasCardPreview[]> =>
    (await toCardPreviewList((rows ?? []) as BarisKatalog)).filter((k) => !diikuti.has(k.id) && bisaDitawarkan(k));

  // Personal (mapel tersulit) kalau hasil ini milik akun dan ada kecocokan.
  if (assessmentUserId) {
    const { data: mapelRows } = await supabaseServer
      .from("user_mapel_tersulit")
      .select("subtes_id")
      .eq("user_id", assessmentUserId);

    const subtesIds = (mapelRows ?? []).map((row) => row.subtes_id as string);
    if (subtesIds.length > 0) {
      const { data } = await queryKelasKatalog().in("subtes_id", subtesIds).order("nama", { ascending: true });
      const personal = await layak(data);
      if (personal.length > 0) return { kelasRekomendasi: kartuRekomendasi(personal), kelasPersonal: true };
    }
  }

  // Selain itu: kelas umum persiapan PTN dari katalog (tampil untuk semua pengunjung).
  const { data, error } = await queryKelasKatalog().limit(50);
  if (error) console.error("[assessment/hasil] query kelas umum failed:", error);
  return { kelasRekomendasi: kartuRekomendasi(pilihKelasUmum(await layak(data), MAKS_KELAS_REKOMENDASI)), kelasPersonal: false };
}
