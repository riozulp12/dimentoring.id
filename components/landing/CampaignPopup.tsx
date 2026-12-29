"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { kunciPopup, perluPopup } from "@/lib/shared/campaignBrosur";
import type { ActiveLandingCampaign } from "@/lib/landing/getActiveLandingCampaign";

/**
 * Pop-up brosur campaign (PRD 7.5.7), sekali per sesi per versi brosur.
 * Gambar baru dimuat kalau pop-up memang akan tampil; gagal dimuat = tidak tampil.
 */

function sudahDitutup(kunci: string): boolean {
  try {
    return sessionStorage.getItem(kunci) === "true";
  } catch {
    return false;
  }
}

export default function CampaignPopup({
  campaign,
  onSelesai,
}: {
  campaign: ActiveLandingCampaign;
  /** Dipanggil saat pop-up ditutup atau tidak akan tampil. */
  onSelesai?: () => void;
}) {
  const pathname = usePathname();
  const [tampil, setTampil] = useState(false);
  const tombolTutup = useRef<HTMLButtonElement>(null);
  const selesai = useRef(onSelesai);
  useEffect(() => {
    selesai.current = onSelesai;
  }, [onSelesai]);

  const { id, versi, brosurUrl } = campaign;
  useEffect(() => {
    if (!brosurUrl || !perluPopup({ id, versi, brosurUrl }, pathname, sudahDitutup)) {
      selesai.current?.();
      return;
    }
    let batal = false;
    const gambar = new window.Image();
    gambar.onload = () => !batal && setTampil(true);
    gambar.onerror = () => !batal && selesai.current?.();
    gambar.src = brosurUrl;
    return () => {
      batal = true;
    };
  }, [id, versi, brosurUrl, pathname]);

  function tutup() {
    try {
      sessionStorage.setItem(kunciPopup(id, versi), "true");
    } catch {
      // Gagal disimpan: pop-up muncul lagi di muatan berikutnya.
    }
    setTampil(false);
    selesai.current?.();
  }
  const tutupRef = useRef(tutup);
  useEffect(() => {
    tutupRef.current = tutup;
  });

  useEffect(() => {
    if (!tampil) return;
    const sebelumnya = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    tombolTutup.current?.focus({ preventScroll: true });
    const tekan = (e: KeyboardEvent) => {
      if (e.key === "Escape") tutupRef.current();
    };
    document.addEventListener("keydown", tekan);
    return () => {
      document.removeEventListener("keydown", tekan);
      if (sebelumnya?.isConnected) sebelumnya.focus({ preventScroll: true });
    };
  }, [tampil]);

  if (!tampil || !brosurUrl) return null;

  // eslint-disable-next-line @next/next/no-img-element
  const gambar = <img src={brosurUrl} alt={campaign.alt} className="block max-h-[80dvh] w-auto max-w-full rounded-[16px]" />;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={tutup} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-label={campaign.judul} className="relative flex max-w-md justify-center">
        {campaign.tautan ? (
          <a href={campaign.tautan} target="_blank" rel="noopener noreferrer" onClick={tutup}>
            {gambar}
          </a>
        ) : (
          gambar
        )}
        <button
          ref={tombolTutup}
          type="button"
          onClick={tutup}
          aria-label="Tutup"
          className="absolute right-2 top-2 flex size-11 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
        >
          <svg viewBox="0 0 24 24" fill="none" className="size-6" aria-hidden="true">
            <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}
