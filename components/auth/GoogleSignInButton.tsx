"use client";

import { useEffect, useRef, useState } from "react";
import StatusTombolGoogle from "@/components/auth/StatusTombolGoogle";
import { buatPemuatGis, pasangTombolGis, SKRIP_GIS, type StatusGis } from "@/lib/shared/googleGis";

/**
 * Tombol resmi Google Identity Services (GIS) — dipakai /login & /daftar.
 * Alur ID token, BUKAN authorization code redirect: initialize() lalu
 * renderButton() menaruh tombol Google asli (bukan tombol custom kita) di
 * dalam container ini; callback initialize() menerima ID token JWT langsung
 * di browser, TIDAK ADA redirect ke /auth/callback sama sekali di jalur ini.
 * Business logic (signInWithIdToken + POST /api/auth/google-callback) ada di
 * pemanggil lewat prop onCredential, supaya komponen ini murni render tombol.
 *
 * client_id di sini HARUS OAuth Client ID (bukan secret) yang SAMA dengan yang
 * sudah dikonfigurasi Supabase Auth provider Google — nilainya publik/aman
 * ditaruh di NEXT_PUBLIC_GOOGLE_CLIENT_ID. Domain (dimentoring.id, plus origin
 * dev) wajib terdaftar di "Authorized JavaScript origins" OAuth Client itu di
 * Google Cloud Console (BUKAN "Authorized redirect URIs" — itu punya alur lama).
 */

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential: string }) => void;
            cancel_on_tap_outside?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              type?: "standard" | "icon";
              theme?: "outline" | "filled_blue" | "filled_black";
              size?: "large" | "medium" | "small";
              text?: "signin_with" | "signup_with" | "continue_with" | "signin";
              shape?: "rectangular" | "pill" | "circle" | "square";
              logo_alignment?: "left" | "center";
              width?: number;
              locale?: string;
            },
          ) => void;
        };
      };
    };
  }
}

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const GIS_MAX_BUTTON_WIDTH = 400; // batas resmi renderButton() dari Google

// Satu pemuat untuk seluruh umur halaman: skrip cukup dipasang sekali.
const pemuatGis = buatPemuatGis({
  ambil: () => window.google?.accounts.id,
  pasangSkrip: (selesai, gagal) => {
    const skrip = document.createElement("script");
    skrip.src = SKRIP_GIS;
    skrip.async = true;
    skrip.onload = selesai;
    skrip.onerror = gagal;
    document.head.appendChild(skrip);
    return () => skrip.remove();
  },
});

interface GoogleSignInButtonProps {
  text: "signin_with" | "signup_with";
  onCredential: (idToken: string) => void;
  disabled?: boolean;
}

export default function GoogleSignInButton({ text, onCredential, disabled }: GoogleSignInButtonProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<StatusGis>("memuat");
  const [percobaan, setPercobaan] = useState(0);
  // Ref supaya effect render tombol di bawah tidak perlu re-run tiap kali
  // onCredential (closure baru tiap render) berubah.
  const onCredentialRef = useRef(onCredential);
  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    const clientId = GOOGLE_CLIENT_ID;
    let observer: ResizeObserver | null = null;

    const lepas = pasangTombolGis({
      pemuat: pemuatGis,
      onStatus: setStatus,
      tampilkan: (gis) => {
        const wadah = wrapperRef.current;
        const tombol = buttonRef.current;
        if (!wadah || !tombol) return;

        // initialize() diulang tiap pemasangan supaya callback menunjuk komponen yang hidup.
        gis.initialize({
          client_id: clientId,
          callback: (response) => onCredentialRef.current(response.credential),
          cancel_on_tap_outside: true,
        });

        let lebarTerakhir = -1;
        const render = () => {
          const width = Math.min(GIS_MAX_BUTTON_WIDTH, Math.round(wadah.offsetWidth));
          if (width === lebarTerakhir) return;
          lebarTerakhir = width;
          tombol.innerHTML = "";
          gis.renderButton(tombol, {
            type: "standard",
            theme: "outline",
            size: "large",
            text,
            shape: "rectangular",
            logo_alignment: "left",
            width,
            locale: "id",
          });
        };

        render();
        // Tombol Google berukuran fixed-px (bukan CSS width: 100%) — render ulang
        // saat lebar container berubah (resize window, breakpoint) biar tetap pas.
        observer = new ResizeObserver(render);
        observer.observe(wadah);
      },
    });

    return () => {
      lepas();
      observer?.disconnect();
    };
  }, [text, percobaan]);

  function cobaLagi() {
    pemuatGis.buang();
    setStatus("memuat");
    setPercobaan((n) => n + 1);
  }

  if (!GOOGLE_CLIENT_ID) {
    return (
      <p className="w-full text-center text-xs leading-[1.5] tracking-[-0.24px] text-[#E70A0A] sm:text-sm">
        Login Google belum dikonfigurasi (env NEXT_PUBLIC_GOOGLE_CLIENT_ID kosong).
      </p>
    );
  }

  return (
    <div ref={wrapperRef} className="w-full">
      <div
        ref={buttonRef}
        className={`flex w-full justify-center ${disabled ? "pointer-events-none opacity-50" : ""}`}
      />
      <StatusTombolGoogle status={status} onCobaLagi={cobaLagi} />
    </div>
  );
}
