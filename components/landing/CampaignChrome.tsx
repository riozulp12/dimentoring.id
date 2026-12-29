"use client";

import { useCallback, useEffect, useState } from "react";
import Navbar, { type NavItemKey } from "@/components/ui/Navbar";
import type { NavbarSessionProps } from "@/lib/dashboard/getNavbarProps";
import CampaignPopup from "./CampaignPopup";
import CampaignBanner from "./CampaignBanner";
import type { ActiveLandingCampaign } from "@/lib/landing/getActiveLandingCampaign";

/**
 * Alur pop-up lalu banner di beranda (PRD 7.5.7). Menggantikan <Navbar/> di
 * app/page.tsx supaya CampaignBanner bisa menggeser Navbar lewat topOffsetPx.
 * Banner muncul sesudah pop-up ditutup (atau tidak perlu tampil) dan tidak
 * pernah bersamaan dengannya. Keadaan tertutup disimpan di sessionStorage per
 * versi brosur, jadi brosur baru tampil lagi.
 */

export default function CampaignChrome({
  campaign,
  activeItem,
  navbarProps,
}: {
  campaign: ActiveLandingCampaign | null;
  activeItem: NavItemKey;
  navbarProps: NavbarSessionProps;
}) {
  const [popupSelesai, setPopupSelesai] = useState(false);
  const [bannerDitutup, setBannerDitutup] = useState(false);
  const [bannerHeight, setBannerHeight] = useState(0);
  const kunciBanner = campaign ? `campaign_banner_ditutup:${campaign.id}:${campaign.versi}` : "";

  useEffect(() => {
    try {
      // sessionStorage hanya ada di browser, dibaca sesudah hidrasi.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (kunciBanner && sessionStorage.getItem(kunciBanner) === "true") setBannerDitutup(true);
    } catch {
      // Tidak bisa dibaca: anggap belum ditutup.
    }
  }, [kunciBanner]);

  const selesaikanPopup = useCallback(() => setPopupSelesai(true), []);
  const closeBanner = useCallback(() => {
    try {
      sessionStorage.setItem(kunciBanner, "true");
    } catch {
      // Gagal disimpan: banner muncul lagi di muatan berikutnya.
    }
    setBannerHeight(0);
    setBannerDitutup(true);
  }, [kunciBanner]);

  const banner = !!campaign && popupSelesai && !bannerDitutup;

  return (
    <>
      {banner ? (
        <CampaignBanner
          judul={campaign.judul}
          linkTujuan={campaign.tautan}
          onClose={closeBanner}
          onHeightChange={setBannerHeight}
        />
      ) : null}
      <Navbar activeItem={activeItem} {...navbarProps} topOffsetPx={banner ? bannerHeight : 0} />
      {campaign && !bannerDitutup ? <CampaignPopup campaign={campaign} onSelesai={selesaikanPopup} /> : null}
    </>
  );
}
