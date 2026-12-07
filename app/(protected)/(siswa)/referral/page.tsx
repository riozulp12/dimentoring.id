import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getReferralHistory, getReferralStats, getRewardHistory } from "@/lib/referral/getReferralData";
import { getAvailableRewardCatalog, getRedemptionHistory } from "@/lib/reward/getRewardCatalogData";
import { basisUrlTautan } from "@/lib/shared/basisUrlTautan";
import PageTitle from "@/components/dashboard/PageTitle";
import ReferralSummary from "@/components/shared/ReferralSummary";

// Angka referral berubah saat orang lain mendaftar: jangan pernah disajikan dari cache.
export const dynamic = "force-dynamic";

/** "Referral & Poin" (Siswa) — PRD Bagian 7.1. */
export default async function ReferralPage() {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "student") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }

  const [stats, referralHistory, rewardHistory, rewardCatalog, redemptionHistory] = await Promise.all([
    getReferralStats(session.userId),
    getReferralHistory(session.userId),
    getRewardHistory(session.userId),
    getAvailableRewardCatalog(),
    getRedemptionHistory(session.userId),
  ]);

  // Link referral butuh domain lengkap — dari konfigurasi server (bukan header
  // permintaan atau window.location), tanpa hydration mismatch.
  const referralLink = stats.kodeReferral ? `${basisUrlTautan()}/r/${stats.kodeReferral}` : "";

  return (
    <>
      <PageTitle value="Referral & Poin" />
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 p-4 sm:gap-8 sm:p-6 lg:p-10">
        <ReferralSummary
          stats={stats}
          link={referralLink}
          referralHistory={referralHistory}
          rewardHistory={rewardHistory}
          rewardCatalog={rewardCatalog}
          redemptionHistory={redemptionHistory}
        />
      </div>
    </>
  );
}
