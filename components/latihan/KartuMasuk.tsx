"use client";

import Link from "next/link";
import { useState } from "react";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";
import { signInWithGoogleIdToken } from "@/lib/auth/signInWithGoogleIdToken";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { KUOTA_LATIHAN } from "@/lib/shared/latihan/kuota";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

/** Ajakan masuk saat jatah anonim habis. Sesudah masuk kembali ke /latihan/subtes (klaim terjadi di sana). */
export default function KartuMasuk({ adaJawaban }: { adaJawaban: boolean }) {
  // Tanpa client ID, tombol Google hanya akan menampilkan galat teknis: tawarkan email saja.
  const adaGoogle = Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID);
  const [memuat, setMemuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  async function masuk(idToken: string) {
    setMemuat(true);
    setGalat(null);
    const r = await signInWithGoogleIdToken({
      supabase: getSupabaseBrowserClient(),
      idToken,
      // Akun baru mengisi profil dulu; tujuan ini dititipkan sampai selesai.
      returnTo: "/latihan/subtes",
    });
    if (!r.success || !r.redirectTo) {
      setGalat(r.error ?? "Gagal masuk dengan Google. Coba lagi, ya.");
      setMemuat(false);
      return;
    }
    // Muat penuh supaya server membaca akun yang baru masuk.
    window.location.assign(r.role === "student" ? "/latihan/subtes" : r.redirectTo);
  }

  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-black">Masuk dulu untuk lanjut latihan gratis</h2>
      <p className="text-sm text-black">
        {adaJawaban
          ? "Latihan yang sudah kamu kerjakan ikut tersimpan di akunmu."
          : `Dapat sampai ${KUOTA_LATIHAN.TOTAL} latihan gratis.`}
      </p>
      {adaGoogle ? (
        <div className="w-full max-w-[400px]">
          <GoogleSignInButton text="signin_with" onCredential={masuk} disabled={memuat} />
        </div>
      ) : null}
      <p role="status" className="text-sm text-danger empty:hidden">
        {galat}
      </p>
      <Link
        href="/login?returnTo=%2Flatihan%2Fsubtes"
        className={
          adaGoogle
            ? "w-fit py-1 text-sm font-medium text-primary hover:underline"
            : buttonClassName({ size: "lg", className: "w-full sm:w-fit" })
        }
      >
        {adaGoogle ? "Atau masuk pakai email" : "Masuk pakai email"}
      </Link>
    </section>
  );
}
