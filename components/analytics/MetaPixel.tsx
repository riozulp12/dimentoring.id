"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { getMetaPixelId, kunjungiHalaman } from "@/lib/analytics/metaPixel";

/**
 * Meta Pixel + PageView per perpindahan halaman (SPA). Env NEXT_PUBLIC_META_PIXEL_ID kosong = mati.
 * Aturan rute privat ada di lib/analytics/metaPixel.ts. Tanpa advanced matching.
 */
export default function MetaPixel() {
  const pixelId = getMetaPixelId();
  const pathname = usePathname();
  const terakhir = useRef<string | null>(null);

  useEffect(() => {
    if (!pixelId || terakhir.current === pathname) return;
    terakhir.current = pathname;
    kunjungiHalaman(pixelId, pathname);
  }, [pixelId, pathname]);

  return null;
}
