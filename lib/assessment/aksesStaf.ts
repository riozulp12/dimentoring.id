/**
 * Pembukaan hasil Assessment TERAKHIR seorang siswa oleh Admin atau Mentor (hanya baca).
 * Urutan wajib: (1) peran dan izin, (2) tulis assessment_akses_log, (3) baru ambil isi.
 * Gagal di langkah mana pun sebelum (3) = isi tidak pernah dibaca. Tanpa DB: pembacaan
 * disuntikkan (lib/assessment/aksesStafData.ts).
 */

export type PeranPembuka = "admin" | "mentor";

export interface AssessmentRingkas {
  id: string;
  jalur: string;
  dibuatPada: string;
}

export interface BarisLogAkses {
  pembuka_user_id: string;
  pembuka_peran: PeranPembuka;
  siswa_user_id: string;
  assessment_id: string | null;
  jalur: string | null;
}

export interface DepsAksesStaf<Isi> {
  /** user_roles peran itu berstatus 'active' (dibaca dari database). */
  peranAktif(userId: string, peran: PeranPembuka): Promise<boolean>;
  adalahSiswa(siswaId: string): Promise<boolean>;
  /** Relasi Siswa Binaan. Galat baca = false. */
  siswaMilikMentorIni(mentorId: string, siswaId: string): Promise<boolean>;
  assessmentTerakhir(siswaId: string): Promise<AssessmentRingkas | null | "gagal">;
  tulisLog(baris: BarisLogAkses): Promise<boolean>;
  /** `peran` menentukan rincian yang boleh ikut; disaring di server. */
  muatIsi(siswaId: string, ringkas: AssessmentRingkas | null, peran: PeranPembuka): Promise<Isi | null>;
}

export type HasilAksesStaf<Isi> =
  | { status: "ditolak" }
  | { status: "gagal" }
  | { status: "boleh"; ringkas: AssessmentRingkas | null; isi: Isi };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function bukaAssessmentSiswa<Isi>(
  pembuka: { userId: string; role: string } | null,
  peran: PeranPembuka,
  siswaId: string,
  deps: DepsAksesStaf<Isi>,
): Promise<HasilAksesStaf<Isi>> {
  const ditolak = { status: "ditolak" } as const;
  if (!pembuka || pembuka.role !== peran || !UUID_RE.test(siswaId)) return ditolak;
  if (!(await deps.peranAktif(pembuka.userId, peran))) return ditolak;
  const boleh =
    peran === "admin" ? await deps.adalahSiswa(siswaId) : await deps.siswaMilikMentorIni(pembuka.userId, siswaId);
  if (!boleh) return ditolak;

  const ringkas = await deps.assessmentTerakhir(siswaId);
  if (ringkas === "gagal") return { status: "gagal" };
  const tercatat = await deps.tulisLog({
    pembuka_user_id: pembuka.userId,
    pembuka_peran: peran,
    siswa_user_id: siswaId,
    assessment_id: ringkas?.id ?? null,
    jalur: ringkas?.jalur ?? null,
  });
  if (!tercatat) return { status: "gagal" };

  const isi = await deps.muatIsi(siswaId, ringkas, peran);
  return isi === null ? { status: "gagal" } : { status: "boleh", ringkas, isi };
}
