"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { JEDA_KIRIM_ULANG_DETIK, tafsirKirimUlang } from "@/lib/shared/verifikasiEmail";

/** Tombol kirim (ulang) email verifikasi dengan hitung mundur. Batas sebenarnya di server. */
export default function KirimUlang({
  email,
  lanjut,
  jedaAwal = 0,
  label = "Kirim ulang email",
}: {
  /** Kosong = kirim ke email akun yang sedang masuk. */
  email?: string;
  lanjut?: string;
  jedaAwal?: number;
  label?: string;
}) {
  const [sisa, setSisa] = useState(jedaAwal);
  const [mengirim, setMengirim] = useState(false);
  const [kabar, setKabar] = useState<{ ok: boolean; pesan: string } | null>(null);

  useEffect(() => {
    if (sisa <= 0) return;
    const id = setTimeout(() => setSisa((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [sisa]);

  async function kirim() {
    setMengirim(true);
    setKabar(null);
    const r = await fetch("/api/auth/verifikasi/kirim-ulang", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, lanjut }),
    }).catch(() => null);
    const hasil = tafsirKirimUlang(r?.status ?? 0, await r?.json().catch(() => null));
    setKabar(hasil);
    if (hasil.jeda) setSisa(JEDA_KIRIM_ULANG_DETIK);
    setMengirim(false);
  }

  return (
    <div className="flex w-full flex-col items-center gap-2">
      <Button type="button" size="lg" className="w-full" onClick={kirim} disabled={mengirim || sisa > 0}>
        {mengirim ? "Mengirim…" : sisa > 0 ? `${label} (${sisa} dtk)` : label}
      </Button>
      <p role="status" aria-live="polite" className={`text-center text-sm empty:hidden ${kabar?.ok ? "text-success" : "text-black"}`}>
        {kabar?.pesan}
      </p>
    </div>
  );
}
