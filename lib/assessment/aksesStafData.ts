import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getKepemilikanSiswa } from "@/lib/mentor/siswaMilikMentor";
import { verifyStudentExists } from "@/lib/admin/getManajemenSiswaData";
import { muatHasilSnbt } from "@/lib/assessment/snbt/server";
import type { TampilanHasilSnbt } from "@/lib/assessment/snbt/tampilan";
import type { AssessmentRingkas, DepsAksesStaf, PeranPembuka } from "./aksesStaf";
import { bacaNilaiPilihan, bacaRumus, type Rumus } from "./calculatePeluang";
import { posisiPilihan, type Posisi } from "./posisiBersaing";
import { susunKeterangan } from "./keteranganNilai";

/** Pembaca database untuk lib/assessment/aksesStaf.ts. Tidak pernah membaca kontak siswa (WA, email). */

interface ProdiJoin {
  nama_universitas: string;
  nama_jurusan: string;
  jenjang: string;
  tahun_data: number;
}

export interface PilihanSnbp {
  urutan: number;
  keketatanScore: number;
  keketatanLabel: string;
  posisi: Posisi | null;
  prodi: ProdiJoin | null;
}

export interface HasilSnbpStaf {
  nilaiRapor: number[];
  prestasi: { jenisPrestasi?: string; tingkatKejuaraan?: string; juaraBerapa?: string } | null;
  rataRataRapor: number | null;
  /** Tidak ada = tidak ditampilkan (Mentor, atau hasil v4). */
  nilaiPrestasi?: number | null;
  nilaiAkhir: number | null;
  nilaiAkhirLabel: string | null;
  rumus: Rumus | null;
  keterangan: string[] | null;
  pilihan: PilihanSnbp[];
}

export interface IsiAssessmentStaf {
  nama: string;
  snbp?: HasilSnbpStaf;
  snbt?: TampilanHasilSnbt;
}

/** Siswa yang tampil di Siswa Binaan mentor ini: enrollment lunas miliknya dan belum resmi keluar. */
async function siswaMilikMentorIni(mentorId: string, siswaId: string): Promise<boolean> {
  const milik = await getKepemilikanSiswa([mentorId]);
  if (milik === "gagal") return false;
  const ids = milik.filter((m) => m.mentorId === mentorId && m.userId === siswaId).map((m) => m.enrollmentId);
  if (ids.length === 0) return false;
  const { data, error } = await supabaseServer.from("enrollments").select("id, tanggal_keluar").in("id", ids);
  if (error) {
    console.error("[assessment/staf] cek siswa keluar gagal:", error);
    return false;
  }
  return (data ?? []).some((row) => !row.tanggal_keluar);
}

/** Rincian hitungan (rentang, mapel, bonus, nilai per pilihan) hanya untuk Admin. */
async function muatSnbp(assessmentId: string, peran: PeranPembuka): Promise<HasilSnbpStaf | null> {
  const [asesmen, pilihan] = await Promise.all([
    supabaseServer
      .from("assessments")
      .select("input_data, rata_rata_rapor, nilai_prestasi, nilai_akhir, nilai_akhir_label")
      .eq("id", assessmentId)
      .maybeSingle(),
    supabaseServer
      .from("assessment_pilihan")
      .select(
        "*, ptn_jurusan:ptn_jurusan_id(nama_universitas, nama_jurusan, jenjang, tahun_data)",
      )
      .eq("assessment_id", assessmentId)
      .eq("is_rekomendasi", false)
      .order("urutan_pilihan", { ascending: true }),
  ]);
  if (asesmen.error || pilihan.error || !asesmen.data) {
    console.error("[assessment/staf] baca hasil SNBP gagal:", asesmen.error ?? pilihan.error ?? "baris tidak ada");
    return null;
  }
  const input = (asesmen.data.input_data ?? {}) as {
    nilaiRapor?: Record<string, number>;
    prestasi?: HasilSnbpStaf["prestasi"];
  };
  const angka = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const header = {
    nilaiAkhir: angka(asesmen.data.nilai_akhir),
    label: (asesmen.data.nilai_akhir_label as string | null) ?? null,
  };
  const admin = peran === "admin";
  const rumus = admin ? bacaRumus(asesmen.data.input_data, header.nilaiAkhir) : null;
  const keterangan = admin
    ? susunKeterangan(
        rumus,
        (pilihan.data ?? []).map((row) => ({ urutan: row.urutan_pilihan as number, nilai: bacaNilaiPilihan(row, header) })),
      )
    : null;
  return {
    nilaiRapor: [1, 2, 3, 4, 5].map((n) => input.nilaiRapor?.[`semester${n}`]).filter((v): v is number => typeof v === "number"),
    prestasi: input.prestasi ?? null,
    rataRataRapor: angka(asesmen.data.rata_rata_rapor),
    ...(admin && rumus?.versi !== "v4" && { nilaiPrestasi: angka(asesmen.data.nilai_prestasi) }),
    nilaiAkhir: angka(asesmen.data.nilai_akhir),
    nilaiAkhirLabel: (asesmen.data.nilai_akhir_label as string | null) ?? null,
    rumus,
    keterangan,
    pilihan: (pilihan.data ?? []).map((row) => {
      const prodi = row.ptn_jurusan as unknown as ProdiJoin | ProdiJoin[] | null;
      return {
        urutan: row.urutan_pilihan as number,
        keketatanScore: Number(row.keketatan_score),
        keketatanLabel: row.keketatan_label as string,
        posisi: posisiPilihan(row as Parameters<typeof posisiPilihan>[0], header.nilaiAkhir),
        prodi: Array.isArray(prodi) ? (prodi[0] ?? null) : prodi,
      };
    }),
  };
}

export const depsAksesStaf: DepsAksesStaf<IsiAssessmentStaf> = {
  async peranAktif(userId, peran) {
    const { data, error } = await supabaseServer
      .from("user_roles")
      .select("status")
      .eq("user_id", userId)
      .eq("role_type", peran)
      .maybeSingle();
    if (error) console.error("[assessment/staf] cek peran gagal:", error);
    return data?.status === "active";
  },
  adalahSiswa: verifyStudentExists,
  siswaMilikMentorIni,
  async assessmentTerakhir(siswaId): Promise<AssessmentRingkas | null | "gagal"> {
    // Assessment tamu (user_id NULL) tidak pernah ikut.
    const { data, error } = await supabaseServer
      .from("assessments")
      .select("id, jalur, created_at")
      .eq("user_id", siswaId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      console.error("[assessment/staf] cari assessment terakhir gagal:", error);
      return "gagal";
    }
    return data ? { id: data.id as string, jalur: data.jalur as string, dibuatPada: data.created_at as string } : null;
  },
  async tulisLog(baris) {
    const { error } = await supabaseServer.from("assessment_akses_log").insert(baris);
    if (error) console.error("[assessment/staf] tulis log akses gagal:", error);
    return !error;
  },
  async muatIsi(siswaId, ringkas, peran) {
    const { data, error } = await supabaseServer.from("users").select("nama").eq("id", siswaId).maybeSingle();
    if (error || !data) return null;
    const nama = data.nama as string;
    if (!ringkas) return { nama };
    if (ringkas.jalur === "snbt") {
      const snbt = await muatHasilSnbt(ringkas.id);
      return snbt ? { nama, snbt } : null;
    }
    const snbp = await muatSnbp(ringkas.id, peran);
    return snbp ? { nama, snbp } : null;
  },
};
