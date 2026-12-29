import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { ANONYMOUS_FREE_RESULT_LIMIT, TRIAL_COOKIE_MAX_AGE_SECONDS, TRIAL_COOKIE_NAME } from "@/lib/assessment/trial";
import { generateAssessmentNote } from "@/lib/ai/generateNote";
import { bacaAtribusi } from "@/lib/shared/atribusi";
import { tahanLajuAssessmentTamu } from "@/lib/latihan/http";
import { filterKandidat, hitungSaranJurusan, type ProdiSaran } from "@/lib/shared/saranJurusan";
import {
  calculateKeketatan,
  getKeketatanLabel,
  calculatePeluang,
  convertPrestasiToNilai,
  bonusPrestasi,
  isJuaraBerapa,
  isTingkatKejuaraan,
  bulatkanNilai,
  RUMUS_NILAI_AKHIR,
  type JuaraBerapa,
  type TingkatKejuaraan,
} from "@/lib/assessment/calculatePeluang";
import { persaingan, posisiBersaing } from "@/lib/assessment/posisiBersaing";
import {
  hitungPilihan,
  mapelPendukungAktif,
  pelanggaranBatas,
  selMapel,
  uraiMasukanMapel,
  type MasukanMapel,
} from "@/lib/assessment/nilaiMapelPendukung";
import { ambilKelompokPilihan } from "@/lib/assessment/kelompokPilihan";

/**
 * Assessment SNBP API — PRD Bagian 7.4.1b/7.4.2/7.4.4 (FR-3.1–FR-3.10),
 * Bagian 8 BR-4, BR-5, BR-16, BR-28, BR-29.
 *
 * BR-16 (direvisi): Provinsi diambil otomatis dari users.provinsi_id (diisi di
 * halaman Profil), TIDAK diminta ulang lewat body request. Nama Sekolah sudah
 * jadi teks bebas dan tidak lagi dipakai untuk validasi provinsi manapun.
 * BR-28/FR-3.10: maksimal 2 pilihan prodi; kalau 2 DAN sudah login, minimal
 * satu wajib berada di provinsi yang sama dengan users.provinsi_id siswa.
 * BR-29/7.4.1b: login OPSIONAL. Anonim (trial cookie) boleh isi & submit
 * form, validasi provinsi DILEWATI (belum ada data sekolah), dan dibatasi
 * 2x lihat hasil lengkap gratis (lintas jalur digabung) — submit ke-3 dst
 * tetap tersimpan tapi digembok di balik Login/Register.
 */

const NILAI_RAPOR_MIN = 0;
const NILAI_RAPOR_MAX = 100;

interface NilaiRaporInput {
  semester1: number;
  semester2: number;
  semester3: number;
  semester4: number;
  semester5: number;
}

interface PrestasiInput {
  jenisPrestasi: string;
  tingkatKejuaraan: string;
  juaraBerapa: string;
}

interface PilihanInput {
  ptnJurusanId: string;
}

interface SnbpAssessmentRequestBody {
  nilaiRapor: NilaiRaporInput;
  prestasi?: PrestasiInput | null;
  pilihan: PilihanInput[];
}

function errorResponse(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ success: false, error: message, ...extra }, { status });
}

const HALAMAN_KANDIDAT = 1000;

/** Kandidat saran jurusan (jalur SNBP) sesuai filter dari filterKandidat().
 * Dibaca per halaman 1000 baris karena PostgREST membatasi jumlah baris per
 * request, dan filter rumpun bisa mencakup ribuan prodi. */
async function ambilKandidatSaran(kolom: string, nilai: string[]) {
  const hasil: Record<string, unknown>[] = [];
  for (let dari = 0; ; dari += HALAMAN_KANDIDAT) {
    const { data, error } = await supabaseServer
      .from("ptn_jurusan")
      .select("id, nama_universitas, nama_jurusan, jenjang, rumpun, kuota_tahun_berjalan, jumlah_peminat_tahun_lalu")
      .eq("jalur", "snbp")
      .in(kolom, nilai)
      .order("id", { ascending: true })
      .range(dari, dari + HALAMAN_KANDIDAT - 1);
    if (error) throw error;
    hasil.push(...(data ?? []));
    if (!data || data.length < HALAMAN_KANDIDAT) break;
  }
  return hasil;
}

export async function POST(request: NextRequest) {
  console.log("=== SNBP ROUTE DIPANGGIL ===");
  // ---- Auth OPSIONAL (BR-29): tidak ada session -> jalan sebagai trial
  // anonim lewat cookie dm_trial_id. Kalau ada session, SEMUA role boleh
  // submit (revisi Oktober 2026 — guard "khusus akun Siswa" dihapus supaya
  // Mentor & Admin bisa mencoba/mendemokan fitur ini). ----
  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  const userId = session?.userId ?? null;
  // Batas laju tamu SEBELUM trial ID dibuat dan sebelum apa pun dibaca/disimpan.
  if (!session) {
    const tahan = await tahanLajuAssessmentTamu(request);
    if (tahan) return tahan;
  }
  // Aturan SNBP yang bergantung profil siswa (provinsi, BR-28) cuma relevan
  // untuk pendaftar sungguhan — Mentor/Admin diperlakukan seperti anonim di
  // titik itu, lihat blok validasi provinsi di bawah.
  const isStudent = session?.role === "student";

  let trialId = userId ? null : (request.cookies.get(TRIAL_COOKIE_NAME)?.value ?? null);
  let trialCookieNeedsSet = false;
  if (!userId && !trialId) {
    // Fallback kalau request langsung ke API (tidak lewat middleware /assessment
    // di browser) — tetap harus punya trial ID supaya baris assessments valid
    // (CHECK constraint: salah satu dari user_id/anonymous_trial_id wajib ada).
    trialId = randomUUID();
    trialCookieNeedsSet = true;
  }

  let body: SnbpAssessmentRequestBody;
  try {
    body = await request.json();
  } catch (error) {
    console.error("[assessment/snbp] Error saat parse JSON body:", error);
    return errorResponse("Body request harus JSON yang valid.", 400);
  }

  // ---- Validasi Nilai Raport (Semester 1-5) ----
  const semesterKeys = ["semester1", "semester2", "semester3", "semester4", "semester5"] as const;
  const nilaiSemester: number[] = [];
  for (const key of semesterKeys) {
    const value = body.nilaiRapor?.[key];
    if (typeof value !== "number" || Number.isNaN(value) || value < NILAI_RAPOR_MIN || value > NILAI_RAPOR_MAX) {
      return errorResponse(`Nilai Raport tidak valid (${key} harus angka 0-100).`, 400);
    }
    nilaiSemester.push(value);
  }
  // Tidak dibulatkan di sini: pembulatan hanya di akhir rumus dan untuk kolom tampilan.
  const rataRataRapor = nilaiSemester.reduce((sum, n) => sum + n, 0) / nilaiSemester.length;

  // ---- Validasi Prestasi (opsional) ----
  let nilaiPrestasi: number | null = null;
  let bonus = 0;
  let tingkatKejuaraan: TingkatKejuaraan | null = null;
  let juaraBerapa: JuaraBerapa | null = null;
  let jenisPrestasi: string | null = null;

  if (body.prestasi) {
    const jenis: unknown = body.prestasi.jenisPrestasi;
    jenisPrestasi = typeof jenis === "string" ? jenis.trim() : null;
    if (!jenisPrestasi) {
      return errorResponse("Jenis Prestasi wajib diisi kalau accordion Prestasi dibuka.", 400);
    }
    if (!isTingkatKejuaraan(body.prestasi.tingkatKejuaraan)) {
      return errorResponse("Tingkat Kejuaraan tidak valid.", 400);
    }
    if (!isJuaraBerapa(body.prestasi.juaraBerapa)) {
      return errorResponse("Juara Berapa tidak valid.", 400);
    }
    tingkatKejuaraan = body.prestasi.tingkatKejuaraan;
    juaraBerapa = body.prestasi.juaraBerapa;
    nilaiPrestasi = convertPrestasiToNilai(tingkatKejuaraan, juaraBerapa);
    bonus = bonusPrestasi(tingkatKejuaraan, juaraBerapa);
  }

  // ---- Nilai mapel pendukung (FR-3.8d). Saklar mati: field baru diabaikan total (hasil = v2). ----
  const aktif = mapelPendukungAktif();
  let masukan: MasukanMapel = {
    jenisSekolah: null,
    kurikulum: null,
    peminatanK13: null,
    nilaiMapel: new Map(),
    smk: [],
  };
  if (aktif) {
    const urai = uraiMasukanMapel(body as unknown as Record<string, unknown>);
    if (!urai.ok) return errorResponse(urai.error, 400);
    masukan = urai.data;
  }

  // ---- FR-3.10/BR-28(a): jumlah pilihan wajib 1 atau 2 ----
  const pilihanInput = body.pilihan ?? [];
  if (pilihanInput.length < 1 || pilihanInput.length > 2) {
    return errorResponse("Pilih 1 atau 2 program studi (maksimal 2 sesuai aturan SNBP 2026).", 400);
  }
  const ptnJurusanIds = pilihanInput.map((p) => p.ptnJurusanId);
  if (ptnJurusanIds.some((id) => !id)) {
    return errorResponse("Pilihan program studi tidak valid.", 400);
  }
  if (ptnJurusanIds.length === 2 && ptnJurusanIds[0] === ptnJurusanIds[1]) {
    return errorResponse("Pilihan 1 dan Pilihan 2 tidak boleh sama.", 400);
  }

  // ---- Ambil data ptn_jurusan yang dipilih (wajib jalur='snbp') ----
  const { data: ptnJurusanRows, error: ptnJurusanError } = await supabaseServer
    .from("ptn_jurusan")
    .select(
      "id, nama_universitas, nama_jurusan, jenjang, provinsi_id, kuota_tahun_berjalan, jumlah_peminat_tahun_lalu, jalur, rumpun",
    )
    .in("id", ptnJurusanIds)
    .eq("jalur", "snbp");

  if (ptnJurusanError) {
    console.error("[assessment/snbp] query ptn_jurusan failed:", ptnJurusanError);
    return errorResponse("Gagal memuat data program studi. Coba lagi nanti.", 500);
  }

  const ptnJurusanById = new Map((ptnJurusanRows ?? []).map((row) => [row.id as string, row]));
  const orderedPilihan = ptnJurusanIds.map((id) => ptnJurusanById.get(id));
  if (orderedPilihan.some((row) => !row)) {
    return errorResponse("Salah satu pilihan program studi tidak ditemukan/tidak berlaku untuk SNBP.", 400);
  }
  const resolvedPilihan = orderedPilihan as NonNullable<(typeof orderedPilihan)[number]>[];

  // ---- Ambil Provinsi siswa secara OTOMATIS (BR-16/BR-28 DIREVISI) — langsung
  // dari users.provinsi_id (diisi di halaman Profil), BUKAN lagi diturunkan
  // lewat sekolah->kota->provinsi. HANYA relevan kalau login SEBAGAI SISWA —
  // anonim belum punya profil sama sekali (7.4.1b), dan Mentor/Admin tidak
  // punya profil akademik siswa untuk divalidasi. ----
  let provinsiSiswa: { id: string; nama: string } | null = null;

  if (userId && isStudent) {
    const { data: userRow, error: userError } = await supabaseServer
      .from("users")
      .select("id, provinsi_id, provinsi:provinsi_id(id, nama)")
      .eq("id", userId)
      .maybeSingle();

    if (userError || !userRow) {
      console.error("[assessment/snbp] query users failed:", userError);
      return errorResponse("Gagal memuat profil kamu. Coba lagi nanti.", 500);
    }

    const provinsi = userRow.provinsi as unknown as { id: string; nama: string } | null;
    if (userRow.provinsi_id && provinsi) {
      provinsiSiswa = provinsi;
    }
  }

  // ---- FR-3.10/BR-28(b): kalau 2 pilihan DAN login sebagai Siswa, minimal
  // satu wajib satu provinsi dengan Profil siswa. Anonim & role non-Siswa:
  // dilewati total (7.4.1b/BR-29). ----
  if (userId && isStudent && resolvedPilihan.length === 2) {
    if (!provinsiSiswa) {
      return errorResponse(
        "Lengkapi Provinsi di halaman Profil dulu sebelum isi Assessment dengan 2 pilihan.",
        400,
      );
    }
    const salahSatuSeprovinsi = resolvedPilihan.some((p) => p.provinsi_id === provinsiSiswa!.id);
    if (!salahSatuSeprovinsi) {
      return errorResponse(
        `Salah satu pilihan harus berada di PTN provinsi ${provinsiSiswa.nama}.`,
        400,
      );
    }
  }

  // ---- Hitung Nilai Akhir & Keketatan per pilihan (peluang: hanya kolom lama) ----
  const kelompok =
    masukan.jenisSekolah === "sma"
      ? await ambilKelompokPilihan(resolvedPilihan.map((p) => p.nama_jurusan as string))
      : resolvedPilihan.map(() => null);
  for (const [i, k] of kelompok.entries()) {
    const sel = selMapel(k, masukan.kurikulum, masukan.peminatanK13);
    const pesan = sel && pelanggaranBatas(new Set(masukan.nilaiMapel.keys()), sel);
    if (pesan) return errorResponse(`Pilihan ${i + 1} (${resolvedPilihan[i].nama_jurusan}): ${pesan}`, 400);
  }

  const pilihanResults = resolvedPilihan.map((ptnJurusan, i) => {
    const keketatan = calculateKeketatan(
      ptnJurusan.kuota_tahun_berjalan as number,
      ptnJurusan.jumlah_peminat_tahun_lalu as number,
    );
    const nilai = hitungPilihan(rataRataRapor, bonus, masukan, kelompok[i]);
    const peluang = calculatePeluang(nilai.nilaiAkhir, keketatan.score);
    return { ptnJurusan, keketatan, peluang, nilai };
  });
  // Nilai di assessments (ringkasan, rekomendasi, catatan) = nilai pilihan PERTAMA.
  const { nilaiAkhir, nilaiW70, label: nilaiAkhirLabel, pSumber } = pilihanResults[0].nilai;
  // ---- Simpan header assessments (user_id XOR anonymous_trial_id) ----
  // BR-38: atribusi first-touch dari cookie dm_attr (bukan dari body).
  const atribusi = bacaAtribusi(request.cookies);
  const assessmentRow = {
    user_id: userId,
    anonymous_trial_id: userId ? null : trialId,
    jalur: "snbp",
    input_data: {
      nilaiRapor: body.nilaiRapor,
      prestasi: body.prestasi
        ? { jenisPrestasi, tingkatKejuaraan, juaraBerapa }
        : null,
      pilihan: ptnJurusanIds,
      rumus_versi: RUMUS_NILAI_AKHIR.versi,
      w: RUMUS_NILAI_AKHIR.w,
      nilai_w70: nilaiW70,
      bonus_prestasi: bonus,
      p_sumber: pSumber,
      ...(aktif && {
        jenisSekolah: masukan.jenisSekolah,
        kurikulum: masukan.kurikulum,
        peminatanK13: masukan.peminatanK13,
        nilaiMapel: Object.fromEntries(masukan.nilaiMapel),
        smk: masukan.smk,
      }),
    },
    rata_rata_rapor: bulatkanNilai(rataRataRapor),
    nilai_prestasi: nilaiPrestasi,
    nilai_akhir: nilaiAkhir,
    nilai_akhir_label: nilaiAkhirLabel,
    hasil_breakdown: { provinsi: provinsiSiswa },
  };
  const utmRow = {
    utm_source: atribusi?.utm_source ?? null,
    utm_medium: atribusi?.utm_medium ?? null,
    utm_campaign: atribusi?.utm_campaign ?? null,
  };
  let { data: assessment, error: assessmentError } = await supabaseServer
    .from("assessments")
    .insert({ ...assessmentRow, ...utmRow })
    .select("id")
    .single();

  // Kolom utm_* datang dari db/add_leads.sql. Kalau kode ini sudah ter-deploy
  // sebelum migrasi dijalankan, simpan tanpa atribusi daripada menggagalkan
  // Assessment gratis.
  if (assessmentError?.code === "PGRST204" && /utm_/.test(assessmentError.message ?? "")) {
    console.error("[assessment/snbp] kolom utm_* belum ada (jalankan db/add_leads.sql):", assessmentError.message);
    ({ data: assessment, error: assessmentError } = await supabaseServer
      .from("assessments")
      .insert(assessmentRow)
      .select("id")
      .single());
  }

  if (assessmentError || !assessment) {
    console.error("[assessment/snbp] insert assessments failed:", assessmentError);
    return errorResponse("Gagal menyimpan hasil Assessment. Coba lagi nanti.", 500);
  }

  const assessmentId = assessment.id as string;

  // ---- Simpan assessment_pilihan (1-2 baris, urutan sesuai submit) ----
  const { error: pilihanError } = await supabaseServer.from("assessment_pilihan").insert(
    pilihanResults.map(({ ptnJurusan, keketatan, peluang, nilai }, index) => ({
      assessment_id: assessmentId,
      urutan_pilihan: index + 1,
      ptn_jurusan_id: ptnJurusan.id,
      keketatan_score: keketatan.score,
      keketatan_label: keketatan.label,
      peluang_score: peluang.score,
      peluang_label: peluang.label,
      is_rekomendasi: false,
      // Kolom baru hanya ditulis saat saklar menyala, supaya deploy tidak bergantung pada SQL-nya.
      ...(aktif && {
        nilai_akhir: nilai.nilaiAkhir,
        nilai_akhir_w70: nilai.nilaiW70,
        p_nilai: nilai.pNilai,
        p_sumber: nilai.pSumber,
        p_mapel: nilai.pMapel,
      }),
    })),
  );

  if (pilihanError) {
    console.error("[assessment/snbp] insert assessment_pilihan failed:", pilihanError);
    // ON DELETE CASCADE membersihkan baris assessment_pilihan parsial (kalau ada).
    await supabaseServer.from("assessments").delete().eq("id", assessmentId);
    return errorResponse("Gagal menyimpan pilihan program studi. Coba lagi nanti.", 500);
  }

  // ---- Accordion "Rekomendasi Jurusan" (PRD 7.4.3 #1, revisi v2): aturan
  // lengkapnya di lib/shared/saranJurusan.ts (fungsi murni, ada tesnya).
  // Ringkasnya: saran per pilihan, hanya 1 sampai 2 tingkat keketatan lebih
  // longgar, tidak pernah prodi yang sudah diinput, dan kalau tidak ada yang
  // pas dibiarkan kosong (bukan loncat ke yang paling longgar).
  //
  // Baris rekomendasi disimpan dengan urutan_pilihan = urutan PILIHAN ASAL-nya
  // (maksimal 1 saran per pilihan), jadi tetap unik terhadap
  // UNIQUE(assessment_id, urutan_pilihan, is_rekomendasi) dan dipakai frontend
  // untuk mengelompokkan saran ke pilihan yang benar.
  //
  // Kegagalan di sini tidak menggagalkan submit.
  try {
    const pilihanSaran: ProdiSaran[] = pilihanResults.map(({ ptnJurusan, keketatan }) => ({
      id: ptnJurusan.id as string,
      namaUniversitas: ptnJurusan.nama_universitas as string,
      namaJurusan: ptnJurusan.nama_jurusan as string,
      jenjang: ptnJurusan.jenjang as string,
      rumpun: ptnJurusan.rumpun as string,
      keketatanScore: keketatan.score,
    }));

    const filter = filterKandidat(pilihanSaran);
    const kandidatRows = await ambilKandidatSaran(filter.kolom, filter.nilai);
    const kandidat: ProdiSaran[] = kandidatRows.map((row) => ({
      id: row.id as string,
      namaUniversitas: row.nama_universitas as string,
      namaJurusan: row.nama_jurusan as string,
      jenjang: row.jenjang as string,
      rumpun: row.rumpun as string,
      keketatanScore: calculateKeketatan(
        row.kuota_tahun_berjalan as number,
        row.jumlah_peminat_tahun_lalu as number,
      ).score,
    }));

    const rekomendasiInserts = hitungSaranJurusan(pilihanSaran, kandidat)
      .filter((hasil) => hasil.saran !== null)
      .map((hasil) => {
        const saran = hasil.saran as ProdiSaran;
        const keketatan = { score: saran.keketatanScore, label: getKeketatanLabel(saran.keketatanScore) };
        const peluang = calculatePeluang(nilaiAkhir, keketatan.score);
        return {
          assessment_id: assessmentId,
          urutan_pilihan: hasil.urutanPilihan,
          ptn_jurusan_id: saran.id,
          keketatan_score: keketatan.score,
          keketatan_label: keketatan.label,
          peluang_score: peluang.score,
          peluang_label: peluang.label,
          is_rekomendasi: true,
        };
      });

    if (rekomendasiInserts.length > 0) {
      const { error: rekomendasiError } = await supabaseServer.from("assessment_pilihan").insert(rekomendasiInserts);
      if (rekomendasiError) {
        console.error("[assessment/snbp] insert rekomendasi jurusan failed:", rekomendasiError);
      }
    }
  } catch (error) {
    console.error("[assessment/snbp] hitung rekomendasi jurusan gagal:", error);
  }

  // ---- BR-30: generate section "Note" (Gemini) — prompt anonim total, hanya
  // angka/label, TIDAK PERNAH nama/email/WA siswa. generateAssessmentNote()
  // sendiri tidak pernah throw (fallback internal), tapi tetap dibungkus di
  // sini supaya kegagalan simpan note_ai juga tidak menggagalkan submit. ----
  try {
    const noteAi = await generateAssessmentNote({
      jalur: "snbp",
      rataRataRapor,
      prestasi: tingkatKejuaraan && juaraBerapa ? { tingkat: tingkatKejuaraan, juara: juaraBerapa } : null,
      nilaiAkhir,
      nilaiAkhirLabel,
      pSumber,
      pilihan: pilihanResults.map(({ ptnJurusan, keketatan, nilai }, i) => ({
        jurusan: ptnJurusan.nama_jurusan as string,
        ptn: ptnJurusan.nama_universitas as string,
        keketatanLabel: persaingan(keketatan.score),
        posisi: posisiBersaing(nilai.nilaiAkhir, keketatan.score, i + 1),
      })),
    });

    const { error: noteUpdateError } = await supabaseServer
      .from("assessments")
      .update({ note_ai: noteAi })
      .eq("id", assessmentId);

    if (noteUpdateError) {
      console.error("[assessment/snbp] update note_ai failed:", noteUpdateError);
    }
  } catch (error) {
    // Section "Note" pelengkap, bukan inti fitur (PRD 7.4.3 #6) — kegagalan
    // apa pun di sini tidak boleh menggagalkan submit assessment.
    console.error("[assessment/snbp] generate/simpan note_ai gagal:", error);
  }

  // ---- Redirect logic (BR-29): login -> selalu hasil lengkap. Anonim -> 2x
  // pertama (lintas jalur digabung) hasil lengkap, submit ke-3 dst digembok
  // di balik Login/Register. ----
  let redirectTo = `/assessment/hasil/${assessmentId}`;
  if (!userId) {
    const { count, error: countError } = await supabaseServer
      .from("assessments")
      .select("id", { count: "exact", head: true })
      .eq("anonymous_trial_id", trialId as string);

    if (countError) {
      console.error("[assessment/snbp] count trial assessments failed:", countError);
    } else if ((count ?? 0) > ANONYMOUS_FREE_RESULT_LIMIT) {
      redirectTo = `/daftar?pending_assessment=${assessmentId}`;
    }
  }

  const response = NextResponse.json({ success: true, assessmentId, redirectTo }, { status: 201 });

  if (trialCookieNeedsSet && trialId) {
    response.cookies.set(TRIAL_COOKIE_NAME, trialId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: TRIAL_COOKIE_MAX_AGE_SECONDS,
    });
  }

  return response;
}
