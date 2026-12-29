"use client";

import { useEffect } from "react";
import { kirimKunjungan } from "@/lib/analytics/kunjungan";

/** Root layout: dijalankan sekali pada halaman pertama yang dimuat. */
export default function PencatatKunjungan() {
  useEffect(() => {
    try {
      kirimKunjungan(window.location.pathname, navigator as Navigator & { globalPrivacyControl?: boolean }, sessionStorage, () => {
        void fetch("/api/analytics/kunjungan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          keepalive: true,
        }).catch(() => {});
      });
    } catch {
      // Pencatatan tidak boleh mengganggu halaman.
    }
  }, []);
  return null;
}
