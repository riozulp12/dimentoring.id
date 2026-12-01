"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { buttonClassName } from "@/components/ui/buttonClassName";

/** Halaman tujuan tautan di email: satu tombol konfirmasi, lalu layar sukses. */
export default function KonfirmasiEmail({ token, lanjut }: { token: string; lanjut: string | null }) {
  const [mengirim, setMengirim] = useState(false);
  const [tujuan, setTujuan] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);

  // Muat penuh supaya server membaca sesi yang baru dipasang.
  useEffect(() => {
    if (!tujuan) return;
    const id = setTimeout(() => window.location.assign(tujuan), 2500);
    return () => clearTimeout(id);
  }, [tujuan]);

  async function konfirmasi() {
    setMengirim(true);
    setGalat(null);
    const r = await fetch("/api/auth/verifikasi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, lanjut }),
    }).catch(() => null);
    const isi = await r?.json().catch(() => null);
    if (r?.ok && isi?.redirectTo) setTujuan(isi.redirectTo);
    else setGalat(isi?.error ?? "Tidak bisa terhubung. Cek internetmu lalu coba lagi.");
    setMengirim(false);
  }

  return (
    <main className="flex min-h-dvh w-full items-center justify-center bg-[#F9FAFF] px-5 py-10">
      <div className="flex w-full max-w-[440px] flex-col items-center gap-4 rounded-[24px] border border-line bg-white p-6 text-center">
        {tujuan ? (
          <>
            <h1 role="status" className="text-xl font-semibold text-success">
              Emailmu sudah terverifikasi
            </h1>
            <p className="text-sm text-black">Sebentar, kami antar kamu ke halaman berikutnya.</p>
            <a href={tujuan} className={buttonClassName({ size: "lg", className: "w-full" })}>
              Lanjut
            </a>
          </>
        ) : (
          <>
            <h1 className="text-xl font-semibold text-black">Verifikasi emailmu</h1>
            <p className="text-sm text-muted">Tekan tombol di bawah untuk memastikan email ini milikmu.</p>
            <Button type="button" size="lg" className="w-full" onClick={konfirmasi} disabled={mengirim}>
              {mengirim ? "Memeriksa…" : "Verifikasi emailku"}
            </Button>
            <p role="alert" className="text-sm text-danger empty:hidden">
              {galat}
            </p>
            {galat ? (
              <Link href="/login" className="min-h-11 text-sm font-medium text-primary hover:underline">
                Ke halaman masuk
              </Link>
            ) : null}
          </>
        )}
      </div>
    </main>
  );
}
