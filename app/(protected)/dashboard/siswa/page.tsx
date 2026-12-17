import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getSiswaDashboardData } from "@/lib/dashboard/getSiswaDashboardData";
import { getUserDisplayName } from "@/lib/dashboard/getUserDisplayName";
import { muatKartuLatihan } from "@/lib/latihan/halaman";
import { muatKartuPaketDashboard } from "@/lib/latihan/titikMasuk";
import { getTagihanBerlakuRingkas } from "@/lib/payment/tagihanSiswa";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";
import PageTitle from "@/components/dashboard/PageTitle";
import DashboardOverview from "@/components/dashboard/DashboardOverview";

export default async function StudentDashboard() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);

  // (protected)/layout.tsx sudah memastikan session ada — di sini cuma jaga
  // supaya role LAIN (mis. Mentor) tidak bisa buka Dashboard Siswa lewat URL.
  if (!session) return null;
  if (session.role !== "student") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }

  // Tagihan menunggu dibaca per siswa (satu query ringan), di luar data dashboard yang di-cache; dipakai hanya bila kartu Latihan tampil.
  const [userName, data, latihan, kartuPaket, tagihanMenunggu] = await Promise.all([
    getUserDisplayName(session.userId, "Kamu"),
    getSiswaDashboardData(session.userId),
    muatKartuLatihan(cookieStore),
    muatKartuPaketDashboard(cookieStore),
    isLatihanSiswaAktif() ? getTagihanBerlakuRingkas(session.userId, 3) : Promise.resolve([]),
  ]);

  return (
    <>
      <PageTitle value="Dashboard Siswa" />
      <DashboardOverview userName={userName} {...data} latihan={latihan} kartuPaket={kartuPaket} tagihanMenunggu={tagihanMenunggu} />
    </>
  );
}
