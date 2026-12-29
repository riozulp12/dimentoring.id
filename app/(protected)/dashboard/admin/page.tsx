import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import {
  getAdminStats,
  getMentorPengajuanQueue,
  getSiswaTerbaru,
} from "@/lib/admin/dashboardData";
import { getPembeliKelasTerbaru } from "@/lib/admin/getRiwayatTransaksiData";
import { getUserDisplayName } from "@/lib/dashboard/getUserDisplayName";
import PageTitle from "@/components/dashboard/PageTitle";
import AdminDashboardOverview from "@/components/dashboard/AdminDashboardOverview";
import { KartuTagihanMandiri } from "@/components/siswa/TagihanMenunggu";
import { getTagihanBerlakuRingkas } from "@/lib/payment/tagihanSiswa";

export default async function AdminDashboard() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);

  // (protected)/layout.tsx sudah memastikan session ada — di sini cuma jaga
  // supaya role LAIN (mis. Siswa/Mentor) tidak bisa buka Dashboard Admin lewat URL.
  if (!session) return null;
  if (session.role !== "admin") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }

  const [adminName, stats, mentorPengajuan, siswaTerbaru, pembeliKelas, tagihanUji] = await Promise.all([
    getUserDisplayName(session.userId, "Admin"),
    getAdminStats(),
    getMentorPengajuanQueue(),
    getSiswaTerbaru(),
    getPembeliKelasTerbaru(),
    // Tagihan uji beli milik akun Admin sendiri (Admin tidak punya halaman Pembayaran Saya, jadi tanpa "Lihat semua").
    getTagihanBerlakuRingkas(session.userId, 3),
  ]);

  return (
    <>
      <PageTitle value="Dashboard Admin" />
      {tagihanUji.length > 0 ? (
        <div className="mx-auto w-full max-w-[1600px] px-4 pt-4 sm:px-6 sm:pt-6 lg:px-10 lg:pt-10">
          <KartuTagihanMandiri tagihan={tagihanUji} tautanSemua={null} />
        </div>
      ) : null}
      <AdminDashboardOverview
        adminName={adminName}
        stats={stats}
        mentorPengajuan={mentorPengajuan}
        siswaTerbaru={siswaTerbaru}
        pembeliKelas={pembeliKelas}
      />
    </>
  );
}
