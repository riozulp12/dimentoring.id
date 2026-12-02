"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";

/**
 * Kartu "Buat password" untuk akun yang daftar lewat Google. Tidak ada form
 * password di sini: pembuktian kepemilikan email lewat tautan yang dikirim ke
 * email akun (rute server mengambil emailnya dari akun, bukan dari klien).
 */
export default function BuatPasswordCard() {
  const [sedangKirim, setSedangKirim] = useState(false);
  const [terkirim, setTerkirim] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  async function kirimTautan() {
    setSedangKirim(true);
    setGalat(null);
    try {
      const response = await fetch("/api/pengaturan/buat-password", { method: "POST" });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        setGalat(json?.error ?? "Gagal mengirim tautan. Coba lagi nanti.");
        return;
      }
      setTerkirim(true);
    } catch {
      setGalat("Gagal terhubung ke server. Periksa koneksi internet kamu.");
    } finally {
      setSedangKirim(false);
    }
  }

  return (
    <section aria-labelledby="buat-password-judul" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id="buat-password-judul" className="text-sm font-semibold text-black sm:text-base">
          Buat password
        </h3>
        <p className="text-xs text-[#7E7C7C] sm:text-sm">
          Dengan password kamu bisa masuk lewat email, selain lewat Google.
        </p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button
          type="button"
          variant="primary"
          size="md"
          className="w-full sm:w-auto"
          disabled={sedangKirim}
          onClick={kirimTautan}
        >
          {sedangKirim ? "Mengirim..." : terkirim ? "Kirim ulang tautan" : "Kirim tautan ke emailku"}
        </Button>
      </div>
      <div aria-live="polite" className="flex flex-col gap-1">
        {terkirim ? (
          <p className="text-sm text-[#0CBA00]">
            Tautan sudah kami kirim ke emailmu. Cek kotak masuk (atau folder spam), ya. Tautannya berlaku 30 menit.
          </p>
        ) : null}
        {galat ? <p className="text-sm text-[#E70A0A]">{galat}</p> : null}
      </div>
    </section>
  );
}
