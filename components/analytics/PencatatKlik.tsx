"use client";

import { useEffect } from "react";
import { buatPenampung } from "@/lib/analytics/pencatatKlik";

/** Satu titik pencatat klik: elemen bertanda data-menu-key (root layout). */
export default function PencatatKlik() {
  useEffect(() => {
    const penampung = buatPenampung((badan) => {
      try {
        const isi = new Blob([badan], { type: "application/json" });
        if (!navigator.sendBeacon?.("/api/analytics/klik", isi)) {
          void fetch("/api/analytics/klik", { method: "POST", body: isi, keepalive: true }).catch(() => {});
        }
      } catch {
        // Pencatatan tidak boleh mengganggu halaman.
      }
    });
    const klik = (e: MouseEvent) => {
      const kunci = e.target instanceof Element ? e.target.closest("[data-menu-key]")?.getAttribute("data-menu-key") : null;
      if (kunci) penampung.catat(kunci);
    };
    const sembunyi = () => {
      if (document.visibilityState === "hidden") penampung.kirim();
    };
    document.addEventListener("click", klik, true);
    document.addEventListener("visibilitychange", sembunyi);
    window.addEventListener("pagehide", penampung.kirim);
    const jeda = setInterval(penampung.kirim, 15_000);
    return () => {
      clearInterval(jeda);
      document.removeEventListener("click", klik, true);
      document.removeEventListener("visibilitychange", sembunyi);
      window.removeEventListener("pagehide", penampung.kirim);
    };
  }, []);
  return null;
}
