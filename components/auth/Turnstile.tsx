"use client";

import { useEffect, useRef, useState } from "react";
import { opsiTurnstile, PESAN_CAPTCHA_BUNTU } from "@/lib/shared/turnstile";

/**
 * Widget Cloudflare Turnstile. Skripnya baru dimuat saat komponen ini dipasang
 * (hanya halaman daftar), bukan di seluruh situs.
 */

const SKRIP = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render(wadah: HTMLElement, opsi: ReturnType<typeof opsiTurnstile>): string;
  reset(id: string): void;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let pemuatan: Promise<TurnstileApi> | null = null;

function muatTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  pemuatan ??= new Promise<TurnstileApi>((selesai, tolak) => {
    const skrip = document.createElement("script");
    skrip.src = SKRIP;
    skrip.async = true;
    skrip.onload = () => (window.turnstile ? selesai(window.turnstile) : tolak(new Error("turnstile kosong")));
    skrip.onerror = () => tolak(new Error("skrip turnstile gagal dimuat"));
    document.head.appendChild(skrip);
  }).catch((galat) => {
    pemuatan = null;
    throw galat;
  });
  return pemuatan;
}

export default function Turnstile({
  siteKey,
  putaran,
  onToken,
}: {
  siteKey: string;
  /** Naikkan untuk meminta token baru (token lama sekali pakai). */
  putaran: number;
  onToken: (token: string | null) => void;
}) {
  const wadah = useRef<HTMLDivElement>(null);
  const terima = useRef(onToken);
  const [masalah, setMasalah] = useState<string | null>(null);

  useEffect(() => {
    terima.current = onToken;
  }, [onToken]);

  useEffect(() => {
    let id: string | null = null;
    let batal = false;
    muatTurnstile().then(
      (api) => {
        if (batal || !wadah.current) return;
        const opsi = opsiTurnstile(
          siteKey,
          {
            onToken: (t) => terima.current(t),
            onMasalah: setMasalah,
            ulang: () => {
              if (id) api.reset(id);
            },
          },
          wadah.current.offsetWidth,
        );
        id = api.render(wadah.current, opsi);
      },
      () => {
        if (!batal) setMasalah(PESAN_CAPTCHA_BUNTU);
      },
    );
    return () => {
      batal = true;
      if (id) window.turnstile?.remove(id);
    };
  }, [siteKey, putaran]);

  return (
    <div className="flex w-full flex-col items-center gap-1">
      <div ref={wadah} data-turnstile="" aria-label="Pemeriksaan keamanan" className="flex min-h-[65px] w-full justify-center" />
      <p role="status" aria-live="polite" className="text-center text-xs text-black empty:hidden sm:text-sm">
        {masalah}
      </p>
    </div>
  );
}
