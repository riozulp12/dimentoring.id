import { posisiPilihan } from "@/lib/assessment/posisiBersaing";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { TRIAL_COOKIE_NAME } from "@/lib/assessment/trial";
import { hasilTamuTerkunci } from "@/lib/assessment/aksesHasil";
import { muatKelasRekomendasi } from "@/lib/assessment/kelasRekomendasi";
import { muatLatihanAssessment } from "@/lib/latihan/titikMasuk";
import { muatHasilSnbt } from "@/lib/assessment/snbt/server";
import HasilSnbt from "./HasilSnbt";
import { DisclaimerEstimasi, KELAS_MAIN_HASIL, KepalaHasil } from "./KartuHasil";
import { harusTampilLeadCapture, isLeadCaptureEnabled } from "@/lib/shared/leadCaptureFlag";
import { kalimatSaran, kalimatTanpaSaran, tingkatKeketatan, URUTAN_TINGKAT } from "@/lib/shared/saranJurusan";
import { CATATAN_CADANGAN, rapikanCatatan } from "@/lib/shared/catatanAssessment";
import { catatanTampil, namaPilihan, type DataCatatan } from "@/lib/shared/catatanPersonal";
import { aksiTryout, HREF_TRYOUT } from "@/lib/shared/saranProdukAssessment";
import { fiturTerbuka } from "@/lib/shared/fiturSegera";
import { getNavbarProps, type NavbarSessionProps } from "@/lib/dashboard/getNavbarProps";
import Navbar from "@/components/ui/Navbar";
import Footer from "@/components/sections/Footer";
import Mascot from "@/components/ui/Mascot";
import AssessmentHasilAccordions, {
  type AssessmentHasilData,
  type PilihanCardData,
  type RekomendasiJurusanGroup,
} from "./AssessmentHasilAccordions";

/**
 * Hasil Assessment SNBP — PRD Bagian 7.4.3 (direvisi): 1 card utama (Nilai
 * Akhir + Hasil Prediksi, selalu terbuka) + 4 accordion collapsible
 * (Rekomendasi Jurusan/Kelas/Paket Tryout/Note), Bagian 7.4.1b/BR-29
 * (akses anonim), BR-5 (akses hasil assessment rahasia).
 *
 * PENTING: halaman ini WAJIB public route (sama seperti /assessment) — TIDAK
 * boleh dipindah ke route group yang mewajibkan login, karena user anonim
 * dalam 2x trial gratis harus tetap bisa buka URL ini tanpa akun. Akses
 * sesungguhnya dikontrol manual di bawah (cek user_id/trial cookie), bukan
 * lewat middleware/layout auth guard.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PageProps {
  params: Promise<{ id: string }>;
}

interface PtnJurusanJoin {
  nama_universitas: string;
  nama_jurusan: string;
  jenjang: string;
  tahun_data: number;
  kuota_tahun_berjalan: number;
  jumlah_peminat_tahun_lalu: number;
}

interface AssessmentPilihanRow {
  urutan_pilihan: number;
  keketatan_score: number;
  keketatan_label: string;
  /** Per pilihan; kolomnya bisa belum ada (dibaca dengan "*"). */
  nilai_akhir?: number | null;
  ptn_jurusan: PtnJurusanJoin | PtnJurusanJoin[] | null;
}

function resolvePtnJurusan(row: AssessmentPilihanRow): PtnJurusanJoin | null {
  const value = row.ptn_jurusan;
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function toPilihanCard(row: AssessmentPilihanRow, nilaiAssessment: number | null): PilihanCardData | null {
  const ptnJurusan = resolvePtnJurusan(row);
  if (!ptnJurusan) return null;
  return {
    urutanPilihan: row.urutan_pilihan,
    jenjang: ptnJurusan.jenjang,
    namaJurusan: ptnJurusan.nama_jurusan,
    namaUniversitas: ptnJurusan.nama_universitas,
    keketatanScore: row.keketatan_score,
    keketatanLabel: row.keketatan_label,
    posisi: posisiPilihan(row, nilaiAssessment),
    kuotaTahunBerjalan: ptnJurusan.kuota_tahun_berjalan,
    jumlahPeminatTahunLalu: ptnJurusan.jumlah_peminat_tahun_lalu,
  };
}

/** Data catatan dari hasil tersimpan, untuk menulis ulang catatan lama saat tampil. */
function dataCatatanSnbp(
  a: { input_data?: unknown; rata_rata_rapor?: unknown; nilai_akhir?: unknown; nilai_akhir_label?: unknown },
  pilihan: PilihanCardData[],
): DataCatatan {
  const input = (a.input_data ?? {}) as {
    p_sumber?: DataCatatan["pSumber"];
    prestasi?: { tingkatKejuaraan?: string; juaraBerapa?: string } | null;
  };
  const { tingkatKejuaraan, juaraBerapa } = input.prestasi ?? {};
  return {
    jalur: "snbp",
    rataRataRapor: a.rata_rata_rapor == null ? undefined : Number(a.rata_rata_rapor),
    nilaiAkhir: a.nilai_akhir == null ? undefined : Number(a.nilai_akhir),
    nilaiAkhirLabel: (a.nilai_akhir_label as string | null) ?? undefined,
    pSumber: input.p_sumber,
    prestasi: tingkatKejuaraan && juaraBerapa ? { tingkat: tingkatKejuaraan, juara: juaraBerapa } : null,
    pilihan: pilihan.map((p) => ({
      jurusan: p.namaJurusan,
      ptn: p.namaUniversitas,
      keketatanLabel: p.keketatanLabel,
      posisi: p.posisi,
    })),
  };
}

function CenteredMessageState({
  title,
  description,
  navbarProps,
}: {
  title: string;
  description: string;
  navbarProps: NavbarSessionProps;
}) {
  return (
    <div className="flex w-full flex-col">
      <Navbar activeItem="cek-peluang" {...navbarProps} />
      <main className="mx-auto flex min-h-[60vh] w-full max-w-[1760px] flex-col items-center justify-center gap-4 px-5 py-20 text-center sm:px-8 md:px-12 lg:px-20">
        <Mascot variant="Confuse" alt="" className="h-24 w-auto sm:h-32" />
        <p className="text-lg font-semibold text-[#081EEA] sm:text-xl">{title}</p>
        <p className="max-w-md text-base text-[#7E7C7C] sm:text-lg">{description}</p>
      </main>
      <Footer />
    </div>
  );
}

export default async function AssessmentHasilPage({ params }: PageProps) {
  const { id } = await params;

  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  const trialId = cookieStore.get(TRIAL_COOKIE_NAME)?.value ?? null;
  const navbarProps = await getNavbarProps(session);

  if (!UUID_RE.test(id)) {
    return (
      <CenteredMessageState
        title="Hasil Tidak Ditemukan"
        description="Link hasil Assessment ini tidak valid. Coba isi ulang Assessment untuk dapat hasil baru."
        navbarProps={navbarProps}
      />
    );
  }

  const { data: assessment, error: assessmentError } = await supabaseServer
    .from("assessments")
    .select("id, user_id, anonymous_trial_id, jalur, rata_rata_rapor, nilai_prestasi, nilai_akhir, nilai_akhir_label, note_ai, input_data")
    .eq("id", id)
    .maybeSingle();

  if (assessmentError) {
    console.error("[assessment/hasil] query assessments failed:", assessmentError);
  }

  if (!assessment) {
    return (
      <CenteredMessageState
        title="Hasil Tidak Ditemukan"
        description="Hasil Assessment yang kamu cari tidak ditemukan. Coba isi ulang Assessment untuk dapat hasil baru."
        navbarProps={navbarProps}
      />
    );
  }

  // ---- Akses control (BR-5 revisi, Bagian 7.4.1b) ----
  const assessmentUserId = assessment.user_id as string | null;
  const anonymousTrialId = assessment.anonymous_trial_id as string | null;

  if (assessmentUserId) {
    if (!session || session.userId !== assessmentUserId) {
      const loginParams = new URLSearchParams({
        message: "Masuk dulu untuk lihat hasil ini",
        redirect: `/assessment/hasil/${id}`,
      });
      redirect(`/login?${loginParams.toString()}`);
    }
  } else if (!trialId || trialId !== anonymousTrialId) {
    // Cookie trial di browser ini tidak cocok (beda browser/cookie sudah dihapus) —
    // BR-5: tidak ada cara pihak lain mengakses hasil assessment anonim orang lain.
    return (
      <CenteredMessageState
        title="Hasil Ini Tidak Bisa Diakses Dari Sini"
        description="Hasil Assessment anonim hanya bisa dibuka lewat browser yang sama saat mengisinya. Isi ulang Assessment kalau kamu ingin lihat hasil baru di sini."
        navbarProps={navbarProps}
      />
    );
  }

  // BR-29: jatah gratis tamu juga berlaku bila URL dibuka langsung, bukan cuma saat submit.
  if (!assessmentUserId && !session && trialId) {
    const terkunci = await hasilTamuTerkunci(trialId, id);
    if (terkunci === "gagal") {
      return (
        <CenteredMessageState
          title="Hasil Belum Bisa Dimuat"
          description="Ada gangguan saat memuat hasil. Muat ulang halaman ini sebentar lagi."
          navbarProps={navbarProps}
        />
      );
    }
    if (terkunci) redirect(`/daftar?pending_assessment=${id}`);
  }

  // ---- CTA Lead Capture (PRD 7.4.6 / BR-38): tamu, atau user login yang akunnya
  // belum punya no_wa. Halaman ini cuma menentukan tampil/tidak. ----
  const muatLeadCapture = async () => {
    const leadCaptureEnabled = isLeadCaptureEnabled();
    let userPunyaNoWa = false;
    if (leadCaptureEnabled && assessmentUserId) {
      const { data: userRow } = await supabaseServer
        .from("users")
        .select("no_wa")
        .eq("id", assessmentUserId)
        .maybeSingle();
      // Baris user tidak ditemukan -> jangan tampilkan (sama seperti punya nomor).
      userPunyaNoWa = !userRow || Boolean(userRow.no_wa);
    }
    const showLeadCapture = harusTampilLeadCapture({
      enabled: leadCaptureEnabled,
      milikUserLogin: Boolean(assessmentUserId),
      userPunyaNoWa,
    });
    let leadSudahTerkirim = false;
    if (showLeadCapture) {
      const { data: leadRow, error: leadError } = await supabaseServer
        .from("leads")
        .select("id")
        .eq("assessment_id", id)
        .limit(1)
        .maybeSingle();
      if (leadError) console.error("[assessment/hasil] query leads failed:", leadError);
      leadSudahTerkirim = Boolean(leadRow);
    }
    return { showLeadCapture, leadSudahTerkirim };
  };

  if (assessment.jalur === "snbt") {
    const [hasil, kelas, lead] = await Promise.all([
      muatHasilSnbt(id),
      muatKelasRekomendasi(assessmentUserId, session),
      muatLeadCapture(),
    ]);
    if (!hasil) {
      return (
        <CenteredMessageState
          title="Hasil Belum Bisa Dimuat"
          description="Ada gangguan saat memuat hasil. Muat ulang halaman ini sebentar lagi."
          navbarProps={navbarProps}
        />
      );
    }
    // Skor hasil (UTBK/tryout, bukan target) menentukan subtes terlemah; tanpa skor = paket umum.
    const latihan = await muatLatihanAssessment(session, hasil.skor.find((g) => g.jenisSumber !== "target")?.butir ?? []);
    return (
      <div className="flex w-full flex-col">
        <Navbar activeItem="cek-peluang" {...navbarProps} />
        <HasilSnbt
          data={hasil}
          cta={{ assessmentId: id, latihan, noteAi: assessment.note_ai
            ? rapikanCatatan(assessment.note_ai as string, hasil.pilihan.map((p) => namaPilihan(p.nama_jurusan, p.nama_universitas)))
            : null, ...kelas, ...lead, isGuest: !session, showDaftarCta: !assessmentUserId }}
        />
        <Footer />
      </div>
    );
  }

  const nilaiAssessment = assessment.nilai_akhir === null ? null : Number(assessment.nilai_akhir);
  const [{ data: pilihanRows }, { data: rekomendasiRows }] = await Promise.all([
    supabaseServer
      .from("assessment_pilihan")
      .select(
        "*, ptn_jurusan:ptn_jurusan_id(nama_universitas, nama_jurusan, jenjang, tahun_data, kuota_tahun_berjalan, jumlah_peminat_tahun_lalu)",
      )
      .eq("assessment_id", id)
      .eq("is_rekomendasi", false)
      .order("urutan_pilihan", { ascending: true }),
    supabaseServer
      .from("assessment_pilihan")
      .select(
        "*, ptn_jurusan:ptn_jurusan_id(nama_universitas, nama_jurusan, jenjang, tahun_data, kuota_tahun_berjalan, jumlah_peminat_tahun_lalu)",
      )
      .eq("assessment_id", id)
      .eq("is_rekomendasi", true)
      .order("urutan_pilihan", { ascending: true }),
  ]);

  const hasilPrediksi = ((pilihanRows ?? []) as AssessmentPilihanRow[])
    .map((row) => toPilihanCard(row, nilaiAssessment))
    .filter((row): row is PilihanCardData => row !== null);

  // Rekomendasi Jurusan (DIREVISI, per-pilihan): backend menyimpan
  // urutan_pilihan baris rekomendasi = urutan PILIHAN ASAL-nya (bukan index
  // rekomendasi sendiri), lihat app/api/assessment/snbp/route.ts — jadi
  // tinggal di-map balik ke tiap pilihan siswa. Satu grup per pilihan siswa
  // (1 atau 2), `rekomendasi: null` kalau pilihan itu tidak dapat kandidat
  // qualify — TIDAK menyembunyikan grup pilihan lain yang masih dapat.
  const rekomendasiByAsal = new Map(
    ((rekomendasiRows ?? []) as AssessmentPilihanRow[])
      .map((row) => toPilihanCard(row, nilaiAssessment))
      .filter((row): row is PilihanCardData => row !== null)
      .map((row) => [row.urutanPilihan, row]),
  );
  const rekomendasiJurusan: RekomendasiJurusanGroup[] = hasilPrediksi.map((pilihan) => {
    const rekomendasi = rekomendasiByAsal.get(pilihan.urutanPilihan) ?? null;
    // Alasan kosong diturunkan dari tingkat keketatan pilihan itu sendiri
    // (lib/shared/saranJurusan.ts): paling longgar = memang tidak dicarikan.
    const sudahPalingLonggar = tingkatKeketatan(pilihan.keketatanScore) >= URUTAN_TINGKAT.length - 1;
    return {
      pilihanAsalUrutan: pilihan.urutanPilihan,
      rekomendasi,
      keterangan: rekomendasi
        ? kalimatSaran(pilihan, rekomendasi)
        : kalimatTanpaSaran(sudahPalingLonggar ? "sudah_paling_longgar" : "tidak_ada_kandidat"),
    };
  });

  // Disclaimer (BR-4/FR-3.6) wajib tampilkan tahun data — ambil tahun TERBARU
  // di antara seluruh ptn_jurusan yang dipakai di hasil ini.
  const tahunData = [...((pilihanRows ?? []) as AssessmentPilihanRow[]), ...((rekomendasiRows ?? []) as AssessmentPilihanRow[])]
    .map((row) => resolvePtnJurusan(row)?.tahun_data)
    .reduce<number | null>((latest, tahun) => {
      if (typeof tahun !== "number") return latest;
      return latest === null || tahun > latest ? tahun : latest;
    }, null);

  const { kelasRekomendasi, kelasPersonal } = await muatKelasRekomendasi(assessmentUserId, session);
  // Jalur SNBP tidak punya skor per subtes: paket umum.
  const latihan = await muatLatihanAssessment(session, []);

  const tryoutSegera = !fiturTerbuka("tryout");
  const tryoutAksi = tryoutSegera
    ? { href: HREF_TRYOUT, label: "Lihat Try Out", segera: true }
    : aksiTryout(Boolean(session));

  const { showLeadCapture, leadSudahTerkirim } = await muatLeadCapture();

  // ---- CTA Daftar (item 4): tampil kalau hasil ini masih anonim (sudah pasti
  // trial 1/2 karena akses control di atas sudah memvalidasi cookie trial cocok). ----
  const hasilData: AssessmentHasilData = {
    rataRataRapor: assessment.rata_rata_rapor as number | null,
    nilaiPrestasi: assessment.nilai_prestasi as number | null,
    nilaiAkhir: assessment.nilai_akhir as number | null,
    nilaiAkhirLabel: assessment.nilai_akhir_label as string | null,
    // Penyaring gaya juga dijalankan saat tampil, supaya catatan lama (dibuat
    // sebelum penyaring ada) ikut rapi. Aman dijalankan berulang.
    noteAi: rapikanCatatan(
      catatanTampil((assessment.note_ai as string | null) ?? CATATAN_CADANGAN, dataCatatanSnbp(assessment, hasilPrediksi)),
      hasilPrediksi.map((p) => namaPilihan(p.namaJurusan, p.namaUniversitas)),
    ),
    hasilPrediksi,
    rekomendasiJurusan,
    latihan,
    kelasRekomendasi,
    kelasPersonal,
    tryoutAksi,
    isGuest: !session,
    showDaftarCta: !assessmentUserId,
    assessmentId: id,
    showLeadCapture,
    leadSudahTerkirim,
  };

  return (
    <div className="flex w-full flex-col">
      <Navbar activeItem="cek-peluang" {...navbarProps} />
      <main className={KELAS_MAIN_HASIL}>
        <KepalaHasil
          judul="Hasil Assessment Prediksi SNBP"
          subjudul="Jalur nilai raport dan prestasi"
          disclaimer={<DisclaimerEstimasi tahunData={tahunData ?? "-"} />}
        />

        <AssessmentHasilAccordions data={hasilData} />
      </main>
      <Footer />
    </div>
  );
}
