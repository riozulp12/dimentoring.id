import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getNavbarProps } from "@/lib/dashboard/getNavbarProps";
import { muatDataHalamanAssessment } from "@/lib/assessment/dataHalaman";
import { mapelPendukungAktif } from "@/lib/assessment/nilaiMapelPendukung";
import { muatDataMapelForm } from "@/lib/assessment/kelompokPilihan";
import Navbar from "@/components/ui/Navbar";
import Footer from "@/components/sections/Footer";
import AssessmentSNBPForm from "./AssessmentSNBPForm";

/**
 * Assessment Prediksi Masuk PTN — PRD Bagian 7.4. Fase 1 fokus ke tab SNBP
 * (7.4.1-7.4.2); tab SNBT hidup bila ada konfigurasi aktif (snbt_konfigurasi),
 * Jalur Mandiri masih placeholder "Segera Hadir".
 *
 * PRD Bagian 7.4.1b/BR-29: halaman ini WAJIB bisa diakses tanpa login (trial
 * anonim, cookie dm_trial_id di-set oleh middleware.ts) — jangan tambahkan
 * redirect ke /login di sini.
 *
 * Akses role (revisi Oktober 2026): TERBUKA untuk SEMUA role (Siswa, Mentor,
 * Admin) + visitor anonim. Guard "khusus akun Siswa" yang lama DIHAPUS —
 * Mentor/Admin perlu bisa mencoba & mendemokan fitur ini. Konsekuensinya,
 * validasi provinsi BR-28 (satu dari dua pilihan wajib seprovinsi dengan
 * profil siswa) cuma berlaku untuk role Student, lihat
 * app/api/assessment/snbp/route.ts.
 *
 * Server Component: daftar PTN/Jurusan jalur='snbp' untuk dropdown "Pilihan
 * Universitas dan Jurusan" disiapkan di sini lalu diteruskan ke Client
 * Component. Data SNBT diambil terpisah saat tabnya dibuka.
 */
export default async function AssessmentPage() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  const navbarProps = await getNavbarProps(session);

  const { ptnJurusanOptions, tahunData, snbtDibuka } = await muatDataHalamanAssessment();

  const mapelPendukung = mapelPendukungAktif() ? await muatDataMapelForm(ptnJurusanOptions) : undefined;

  return (
    <div className="flex w-full flex-col">
      <Navbar activeItem="cek-peluang" {...navbarProps} />
      <AssessmentSNBPForm
        ptnJurusanOptions={ptnJurusanOptions}
        tahunData={tahunData}
        snbtDibuka={snbtDibuka}
        mapelPendukung={mapelPendukung}
      />
      <Footer />
    </div>
  );
}
