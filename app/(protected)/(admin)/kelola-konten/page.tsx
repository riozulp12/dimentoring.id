import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import {
  getAdminReviewKontenQueue,
  getKontenInfoAdminList,
  getLandingCampaignAdminList,
} from "@/lib/admin/getKelolaKontenData";
import { getRedemptionRequestsAdmin, getRewardCatalogAdminList } from "@/lib/admin/getKatalogRewardData";
import PageTitle from "@/components/dashboard/PageTitle";
import KelolaKontenClient from "@/components/admin/KelolaKontenClient";

/** "Kelola Konten" (Admin) — PRD Bagian 13 (konten_info, soal_ai, materi), Bagian 7.7, BR-31. */
export default async function KelolaKontenPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "admin") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }

  const [infoItems, reviewItems, rewardCatalog, redemptionRequests, campaignItems] = await Promise.all([
    getKontenInfoAdminList(),
    getAdminReviewKontenQueue(),
    getRewardCatalogAdminList(),
    getRedemptionRequestsAdmin(),
    getLandingCampaignAdminList(),
  ]);

  return (
    <>
      <PageTitle value="Kelola Konten" />
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 p-4 sm:gap-8 sm:p-6 lg:p-10">
        <KelolaKontenClient
          tabAwal={(await searchParams).tab === "review" ? "review" : "info"}
          initialInfo={infoItems}
          initialReview={reviewItems}
          initialRewardCatalog={rewardCatalog}
          initialRedemptionRequests={redemptionRequests}
          initialCampaign={campaignItems}
        />
      </div>
    </>
  );
}
