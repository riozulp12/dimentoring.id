"use client";

import { useState } from "react";
import KontenInfoAdminList from "./KontenInfoAdminList";
import ReviewKontenList from "@/components/mentor/ReviewKontenList";
import KatalogRewardAdminClient from "./KatalogRewardAdminClient";
import LandingCampaignAdminList from "./LandingCampaignAdminList";
import TabKelolaKonten, { type TabKonten } from "./TabKelolaKonten";
import type { KontenInfoAdminItem, LandingCampaignAdminItem } from "@/lib/admin/getKelolaKontenData";
import type { ReviewKontenItem } from "@/lib/mentor/reviewKonten";
import type { RedemptionRequestAdminItem, RewardCatalogAdminItem } from "@/lib/admin/getKatalogRewardData";

/**
 * "Kelola Konten" (Admin) — 4 tab, PRD Bagian 13 & 7.7/BR-31 & 7.2. Tab
 * "Review Konten AI" REUSE ReviewKontenList (komponen sama dengan Mentor di
 * app/(protected)/(mentor)/review-konten/), cuma datanya lintas subtes. Tab
 * "Katalog Reward" beda domain dari tab lain (gamifikasi, bukan konten), tab
 * "Banner Campaign" beda domain lagi (landing_campaign — BARU, promosi
 * landing page) — keduanya ditaruh di sini sesuai instruksi produk, bukan
 * halaman terpisah.
 */

export default function KelolaKontenClient({
  initialInfo,
  initialReview,
  initialRewardCatalog,
  initialRedemptionRequests,
  initialCampaign,
  tabAwal = "info",
}: {
  initialInfo: KontenInfoAdminItem[];
  initialReview: ReviewKontenItem[];
  initialRewardCatalog: RewardCatalogAdminItem[];
  initialRedemptionRequests: RedemptionRequestAdminItem[];
  initialCampaign: LandingCampaignAdminItem[];
  tabAwal?: TabKonten;
}) {
  const [tab, setTab] = useState<TabKonten>(tabAwal);

  return (
    <div className="flex flex-col gap-6">
      <TabKelolaKonten aktif={tab} antreanReview={initialReview.length} onPilih={setTab} />

      {tab === "info" ? (
        <KontenInfoAdminList initialItems={initialInfo} />
      ) : tab === "review" ? (
        <ReviewKontenList items={initialReview} />
      ) : tab === "reward" ? (
        <KatalogRewardAdminClient initialCatalog={initialRewardCatalog} initialRequests={initialRedemptionRequests} />
      ) : (
        <LandingCampaignAdminList initialItems={initialCampaign} />
      )}
    </div>
  );
}
