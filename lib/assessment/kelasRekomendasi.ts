/** Kelas yang disarankan di halaman hasil Assessment (semua jalur). Server saja. */
import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { hitungHargaSetelahDiskon, normalizeDiskonPersen } from "@/lib/shared/kelasDiskon";
import { aksiKartuKelas, pilihKelasUmum, type StatusKelasPengguna } from "@/lib/shared/saranProdukAssessment";
import type { KelasRekomendasiData } from "@/app/assessment/hasil/[id]/AssessmentHasilAccordions";

const KELAS_SELECT = "id, nama, harga, diskon_persen, program_kategori, tingkat_kelas";

interface KelasQueryRow {
  id: string;
  nama: string;
  harga: number | string;
  diskon_persen: number | null;
  program_kategori: string;
  tingkat_kelas: string;
}

export async function muatKelasRekomendasi(
  assessmentUserId: string | null,
  session: { userId: string } | null,
): Promise<{ kelasRekomendasi: KelasRekomendasiData[]; kelasPersonal: boolean }> {
  // ---- Accordion 2: Saran Kelas (revisi v2) — tampil untuk SEMUA pengunjung.
  // Personal (mapel tersulit) kalau hasil ini milik akun dan ada kecocokan;
  // selain itu kelas umum persiapan PTN dari katalog. Kartu hanya membuka
  // detail publik (alur beli & login ada di sana), lihat
  // lib/shared/saranProdukAssessment.ts. ----
  let kelasRows: KelasQueryRow[] = [];
  let kelasPersonal = false;
  if (assessmentUserId) {
    const { data: mapelRows } = await supabaseServer
      .from("user_mapel_tersulit")
      .select("subtes_id")
      .eq("user_id", assessmentUserId);

    const subtesIds = (mapelRows ?? []).map((row) => row.subtes_id as string);
    if (subtesIds.length > 0) {
      const { data } = await supabaseServer
        .from("kelas")
        .select(KELAS_SELECT)
        .eq("tampil_di_katalog", true)
        .in("subtes_id", subtesIds)
        .order("nama", { ascending: true })
        .limit(3);
      kelasRows = (data ?? []) as KelasQueryRow[];
      kelasPersonal = kelasRows.length > 0;
    }
  }
  if (kelasRows.length === 0) {
    const { data, error } = await supabaseServer
      .from("kelas")
      .select(KELAS_SELECT)
      .eq("tampil_di_katalog", true)
      .limit(50);
    if (error) console.error("[assessment/hasil] query kelas umum failed:", error);
    kelasRows = pilihKelasUmum(
      ((data ?? []) as KelasQueryRow[]).map((row) => ({
        ...row,
        programKategori: row.program_kategori,
        tingkatKelas: row.tingkat_kelas,
      })),
    );
  }

  // Status kepemilikan PENGUNJUNG (bukan pemilik hasil) supaya kelas yang
  // sudah dibeli tidak ditawarkan ulang.
  const statusKelasById = new Map<string, StatusKelasPengguna>();
  if (session && kelasRows.length > 0) {
    const { data: enrollmentRows, error: enrollmentError } = await supabaseServer
      .from("enrollments")
      .select("kelas_id, status_pembayaran")
      .eq("user_id", session.userId)
      .in(
        "kelas_id",
        kelasRows.map((row) => row.id),
      );
    if (enrollmentError) console.error("[assessment/hasil] query enrollments failed:", enrollmentError);
    for (const row of enrollmentRows ?? []) {
      statusKelasById.set(row.kelas_id as string, row.status_pembayaran as StatusKelasPengguna);
    }
  }

  const kelasRekomendasi: KelasRekomendasiData[] = kelasRows.map((row) => {
    const harga = Number(row.harga);
    const aksi = aksiKartuKelas(row.id, statusKelasById.get(row.id) ?? null);
    return {
      id: row.id,
      nama: row.nama,
      harga: hitungHargaSetelahDiskon(harga, normalizeDiskonPersen(row.diskon_persen)),
      href: aksi.href,
      labelAksi: aksi.label,
      status: aksi.status,
    };
  });

  // ---- Accordion 3: Try Out (revisi v2). Try Out berjalan di portal partner
  // lewat /tryout (SSO); tabel `tryouts` di sini belum dipakai dan tidak ada
  // halaman detail per paket, jadi yang ditampilkan satu kartu jujur menuju
  // /tryout. Tamu diarahkan ke login lalu kembali ke /tryout. Dimentoring
  // belum menyimpan data kepemilikan paket tryout, jadi status beli tidak
  // bisa ditampilkan di sini. ----
  // Soft launch: selama Try Out belum dibuka (lib/shared/fiturSegera.ts) tamu
  // tidak perlu login dulu hanya untuk melihat alert "Segera hadir".

  return { kelasRekomendasi, kelasPersonal };
}
