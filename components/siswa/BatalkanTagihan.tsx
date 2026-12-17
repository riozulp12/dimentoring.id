"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import { KONFIRMASI_BATAL_TAGIHAN } from "@/lib/shared/tagihanMenunggu";

/** Batalkan tagihan Paket Latihan 'menunggu' (konfirmasi dulu). Status diubah server lewat latihan_gagalkan_tagihan. */
export default function BatalkanTagihan({
  paymentId,
  onSelesai,
  gaya = "tombol",
}: {
  paymentId: string;
  onSelesai: (paymentId: string) => void;
  gaya?: "tombol" | "tautan";
}) {
  const [konfirmasi, setKonfirmasi] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  async function batalkan() {
    setSibuk(true);
    setGalat(null);
    try {
      const res = await fetch("/api/pembayaran/tagihan/batal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId }),
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
      if (!res.ok || !json?.success) {
        setGalat(json?.error ?? "Gagal membatalkan tagihan. Coba lagi nanti.");
        return;
      }
      onSelesai(paymentId);
    } catch {
      setGalat("Gagal membatalkan tagihan. Coba lagi nanti.");
    } finally {
      setSibuk(false);
    }
  }

  if (!konfirmasi) {
    return gaya === "tautan" ? (
      <button type="button" onClick={() => setKonfirmasi(true)} className="w-fit text-xs font-medium text-[#7E7C7C] underline">
        Batalkan tagihan
      </button>
    ) : (
      <Button variant="secondary" onClick={() => setKonfirmasi(true)} className="w-full sm:w-fit">
        Batalkan tagihan
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-[14px] bg-[#F8F8F8] p-3" role="group" aria-label="Konfirmasi pembatalan tagihan">
      <p className="text-sm text-black">{KONFIRMASI_BATAL_TAGIHAN}</p>
      {galat ? (
        <p role="alert" className="text-sm text-[#C62828]">
          {galat}
        </p>
      ) : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Button variant="secondary" size="sm" onClick={() => setKonfirmasi(false)} disabled={sibuk}>
          Tidak jadi
        </Button>
        <Button size="sm" onClick={batalkan} disabled={sibuk}>
          {sibuk ? "Membatalkan..." : "Ya, batalkan"}
        </Button>
      </div>
    </div>
  );
}
