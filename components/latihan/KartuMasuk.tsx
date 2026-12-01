"use client";

import Link from "next/link";
import { useState } from "react";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";
import { signInWithGoogleIdToken } from "@/lib/auth/signInWithGoogleIdToken";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

/** Ajakan masuk saat jatah anonim habis. Sesudah masuk kembali ke /latihan (klaim terjadi di sana). */
export default function KartuMasuk() {
  const [memuat, setMemuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  async function masuk(idToken: string) {
    setMemuat(true);
    setGalat(null);
    const r = await signInWithGoogleIdToken({
      supabase: getSupabaseBrowserClient(),
      idToken,
      // Akun baru mengisi profil dulu; tujuan ini dititipkan sampai selesai.
      returnTo: "/latihan",
    });
    if (!r.success || !r.redirectTo) {
      setGalat(r.error ?? "Gagal masuk dengan Google. Coba lagi, ya.");
      setMemuat(false);
      return;
    }
    // Muat penuh supaya server membaca akun yang baru masuk.
    window.location.assign(r.role === "student" ? "/latihan" : r.redirectTo);
  }

  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-black">Masuk dulu untuk lanjut latihan gratis</h2>
      <p className="text-sm text-black">Latihan yang sudah kamu kerjakan ikut tersimpan di akunmu.</p>
      <div className="w-full max-w-[400px]">
        <GoogleSignInButton text="signin_with" onCredential={masuk} disabled={memuat} />
      </div>
      <p role="status" className="text-sm text-danger empty:hidden">
        {galat}
      </p>
      <Link href="/login?returnTo=%2Flatihan" className="w-fit py-1 text-sm font-medium text-primary hover:underline">
        Atau masuk pakai email
      </Link>
    </section>
  );
}
