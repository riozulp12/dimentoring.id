"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Mascot from "@/components/ui/Mascot";
import MaskotLoading from "@/components/ui/MaskotLoading";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { TAUTAN_WA } from "@/lib/email/layoutEmail";
import { keadaanPaket, type StatusPaket, type StatusPembayaran } from "@/lib/shared/latihan/statusPaket";

/**
 * Halaman hasil pembelian Paket Latihan. Status SELALU dibaca dari server (/api/payment/status/[orderId]); kembali dari halaman Mayar
 * BUKAN bukti bayar, dan tidak ada tombol/jalur untuk menandai lunas dari sini (hanya webhook terverifikasi atau Admin yang bisa).
 */

const POLL_INTERVAL_MS = 4000;
const TIMEOUT_MS = 10 * 60 * 1000;

function NomorPesanan({ orderId }: { orderId: string }) {
  return (
    <p className="text-xs text-[#7E7C7C]">
      Nomor pesanan: <span className="font-mono text-black">{orderId}</span>
    </p>
  );
}

const KOTAK = "flex flex-col items-center gap-4 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-10 text-center";

export default function PaymentStatusPaketLatihan({ orderId, awal }: { orderId: string; awal: StatusPaket }) {
  const [data, setData] = useState<StatusPaket>(awal);
  const [habisWaktu, setHabisWaktu] = useState(false);
  const mulaiRef = useRef<number>(0);
  const keadaan = keadaanPaket(data);
  const perluPoll = keadaan === "menunggu" || keadaan === "akses_disiapkan";

  useEffect(() => {
    if (!perluPoll) return;
    mulaiRef.current = Date.now();
    const id = setInterval(async () => {
      if (Date.now() - mulaiRef.current > TIMEOUT_MS) {
        setHabisWaktu(true);
        clearInterval(id);
        return;
      }
      try {
        const respons = await fetch(`/api/payment/status/${encodeURIComponent(orderId)}`, { cache: "no-store" });
        const json = await respons.json();
        if (!respons.ok || !json.success) return;
        setData({
          status: json.status as StatusPembayaran,
          namaPaket: typeof json.namaPaket === "string" ? json.namaPaket : null,
          kedaluwarsa: json.kedaluwarsa === true,
          aksesAktif: json.aksesAktif === true,
        });
      } catch {
        // gagal terhubung sesaat: coba lagi pada tik berikutnya
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [perluPoll, orderId]);

  const nama = data.namaPaket ?? "Paket Latihan";

  if (keadaan === "akses_aktif") {
    return (
      <div className={KOTAK}>
        <Mascot variant="Happy" alt="Pembayaran berhasil" className="h-32 w-auto" />
        <p className="text-lg font-medium text-black">Akses aktif</p>
        <p className="text-sm text-[#7E7C7C]">Pembayaran untuk {nama} sudah kami terima. Selamat berlatih!</p>
        <Link href="/latihan/subtes" className={buttonClassName({ size: "md" })}>
          Mulai latihan
        </Link>
        <NomorPesanan orderId={orderId} />
      </div>
    );
  }

  if (keadaan === "gagal" || keadaan === "kedaluwarsa") {
    return (
      <div className={KOTAK}>
        <Mascot variant="Sad" alt="Pembayaran tidak selesai" className="h-32 w-auto" />
        <p className="text-lg font-medium text-black">{keadaan === "kedaluwarsa" ? "Tagihan kedaluwarsa" : "Pembayaran gagal diproses"}</p>
        <p className="text-sm text-[#7E7C7C]">Pembayaran untuk {nama} tidak selesai. Kamu bisa membuat tagihan baru.</p>
        <Link href="/latihan/paket" className={buttonClassName({ size: "md" })}>
          Coba lagi
        </Link>
        <NomorPesanan orderId={orderId} />
      </div>
    );
  }

  if (keadaan === "refunded") {
    return (
      <div className={KOTAK}>
        <p className="text-lg font-medium text-black">Pembayaran dikembalikan</p>
        <p className="text-sm text-[#7E7C7C]">Pembayaran untuk {nama} sudah dikembalikan, jadi aksesnya tidak aktif.</p>
        <Link href="/pembayaran" className={buttonClassName({ size: "md" })}>
          Lihat Pembayaran Saya
        </Link>
        <NomorPesanan orderId={orderId} />
      </div>
    );
  }

  const disiapkan = keadaan === "akses_disiapkan";
  return (
    <div className={KOTAK}>
      <MaskotLoading size="lg" variant="Listen" />
      <p className="text-lg font-medium text-black">{disiapkan ? "Pembayaran diterima, akses sedang disiapkan..." : "Menunggu konfirmasi pembayaran..."}</p>
      <p className="text-sm text-[#7E7C7C]">
        {disiapkan
          ? `Pembayaran untuk ${nama} sudah masuk. Halaman ini diperbarui otomatis begitu aksesmu aktif.`
          : `Status diperbarui otomatis begitu pembayaran untuk ${nama} kami terima. Halaman ini tidak perlu di-refresh.`}
      </p>
      <NomorPesanan orderId={orderId} />
      {habisWaktu ? (
        <p className="text-sm text-[#7E7C7C]">
          Butuh waktu lebih lama dari biasanya? Kalau kamu sudah membayar, hubungi kami lewat{" "}
          <a href={TAUTAN_WA} target="_blank" rel="noopener noreferrer" className="font-medium text-[#081EEA]">
            WhatsApp
          </a>{" "}
          dan sebutkan nomor pesanan <span className="font-mono text-black">{orderId}</span>.
        </p>
      ) : null}
    </div>
  );
}
