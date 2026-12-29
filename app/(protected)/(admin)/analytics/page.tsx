import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { hasRoleAktif } from "@/lib/admin/enrollmentManual";
import {
  getCampaignList,
  getMarketingStats,
  getPendaftaranPerSumber,
  getPengeluaranList,
  getPengeluaranPerBulan,
  getSalesPerBulan,
} from "@/lib/admin/getAnalyticsData";
import PageTitle from "@/components/dashboard/PageTitle";
import AnalyticsClient from "@/components/admin/AnalyticsClient";
import CrmLeadsTab from "@/components/admin/CrmLeadsTab";
import KlikMenuTab from "@/components/admin/KlikMenuTab";
import { bacaRentang, getKlikMenu } from "@/lib/admin/klikMenu";

/** "Analytics" (Admin) — PRD Bagian 13 (utm_source/utm_campaign, iklan_campaign, pengeluaran_bisnis, enrollments+kelas). */
function TabAnalytics({ aktif }: { aktif: "ringkasan" | "leads" | "klik" }) {
  const kelas = (aktif: boolean) =>
    `px-4 py-2.5 text-sm font-medium ${aktif ? "border-b-2 border-[#081EEA] text-[#081EEA]" : "text-[#7E7C7C] hover:text-black"}`;
  return (
    <nav className="flex gap-2 border-b border-[#E3E3E3]">
      <Link href="/analytics" className={kelas(aktif === "ringkasan")}>Ringkasan</Link>
      <Link href="/analytics?tab=leads" className={kelas(aktif === "leads")}>Leads</Link>
      <Link href="/analytics?tab=klik" className={kelas(aktif === "klik")}>Klik menu</Link>
    </nav>
  );
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ tab?: string; hari?: string }> }) {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "admin") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }

  const { tab, hari } = await searchParams;
  if (tab === "klik") {
    if ((await hasRoleAktif(session.userId, "admin")) !== true) redirect("/login");
    const rentang = bacaRentang(hari);
    return (
      <>
        <PageTitle value="Analytics" />
        <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 p-4 sm:p-6 lg:p-10">
          <TabAnalytics aktif="klik" />
          <KlikMenuTab baris={await getKlikMenu(rentang)} hari={rentang} />
        </div>
      </>
    );
  }

  if (tab === "leads") {
    // Data pribadi siswa: cek juga role admin masih aktif di DB.
    if ((await hasRoleAktif(session.userId, "admin")) !== true) redirect("/login");
    return (
      <>
        <PageTitle value="Analytics" />
        <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 p-4 sm:p-6 lg:p-10">
          <TabAnalytics aktif="leads" />
          <CrmLeadsTab />
        </div>
      </>
    );
  }

  const [stats, perSumber, campaigns, salesPerBulan, pengeluaranPerBulan, pengeluaranList] = await Promise.all([
    getMarketingStats(),
    getPendaftaranPerSumber(),
    getCampaignList(),
    getSalesPerBulan(),
    getPengeluaranPerBulan(),
    getPengeluaranList(),
  ]);

  return (
    <>
      <PageTitle value="Analytics" />
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 p-4 sm:gap-8 sm:p-6 lg:p-10">
        <TabAnalytics aktif="ringkasan" />
        <AnalyticsClient
          stats={stats}
          perSumber={perSumber}
          salesPerBulan={salesPerBulan}
          pengeluaranPerBulan={pengeluaranPerBulan}
          initialCampaigns={campaigns}
          initialPengeluaran={pengeluaranList}
        />
      </div>
    </>
  );
}
