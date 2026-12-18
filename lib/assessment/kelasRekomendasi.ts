/** Kelas yang disarankan di halaman hasil Assessment (semua jalur). Server saja. */
import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { queryKelasKatalog, toCardPreviewList, type KelasCardPreview } from "@/lib/dashboard/getProgramData";
import { bisaDitawarkan, kartuRekomendasi, MAKS_KELAS_REKOMENDASI, type KartuRekomendasi } from "@/lib/shared/kartuRekomendasi";
import { pilihKelasUmum } from "@/lib/shared/saranProdukAssessment";

type BarisKatalog = Parameters<typeof toCardPreviewList>[0];

/**
 * Enrollment PENGUNJUNG (bukan pemilik hasil): kelas yang sudah diikuti tidak ditawarkan; yang pembayarannya masih
 * menunggu tetap ditawarkan dengan label. null = gagal baca.
 */
async function enrollmentPengunjung(userId: string): Promise<{ diikuti: Set<string>; menunggu: Set<string> } | null> {
  const { data, error } = await supabaseServer.from("enrollments").select("kelas_id, status_pembayaran").eq("user_id", userId);
  if (error) {
    console.error("[assessment/hasil] query enrollments failed:", error);
    return null;
  }
  const baris = (data ?? []) as { kelas_id: string; status_pembayaran: string }[];
  // Satu kelas bisa punya lebih dari satu baris: status selain "menunggu" menang (sudah diikuti).
  const diikuti = new Set(baris.filter((r) => r.status_pembayaran !== "menunggu").map((r) => r.kelas_id));
  return { diikuti, menunggu: new Set(baris.map((r) => r.kelas_id).filter((id) => !diikuti.has(id))) };
}

export async function muatKelasRekomendasi(
  assessmentUserId: string | null,
  session: { userId: string } | null,
): Promise<{ kelasRekomendasi: KartuRekomendasi[]; kelasPersonal: boolean }> {
  // Gagal baca enrollment = tanpa rekomendasi.
  const milik = session ? await enrollmentPengunjung(session.userId) : { diikuti: new Set<string>(), menunggu: new Set<string>() };
  if (milik === null) return { kelasRekomendasi: [], kelasPersonal: false };
  const { diikuti, menunggu } = milik;
  const layak = async (rows: unknown): Promise<KelasCardPreview[]> =>
    (await toCardPreviewList((rows ?? []) as BarisKatalog)).filter(
      (k) => !diikuti.has(k.id) && (menunggu.has(k.id) || bisaDitawarkan(k)),
    );
  const kartu = (kelas: KelasCardPreview[]) => kartuRekomendasi(kelas, undefined, menunggu);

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
      if (personal.length > 0) return { kelasRekomendasi: kartu(personal), kelasPersonal: true };
    }
  }

  // Selain itu: kelas umum persiapan PTN dari katalog (tampil untuk semua pengunjung).
  const { data, error } = await queryKelasKatalog().limit(50);
  if (error) console.error("[assessment/hasil] query kelas umum failed:", error);
  return { kelasRekomendasi: kartu(pilihKelasUmum(await layak(data), MAKS_KELAS_REKOMENDASI)), kelasPersonal: false };
}
