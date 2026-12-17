"use client";

import Link from "next/link";
import { useState } from "react";
import Button from "@/components/ui/Button";
import BatalkanTagihan from "@/components/siswa/BatalkanTagihan";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { formatBatasBayarWib, type TagihanMenunggu } from "@/lib/shared/tagihanMenunggu";
import { HREF_KEBIJAKAN_PAKET_LATIHAN, HREF_KEBIJAKAN_REFUND } from "@/lib/shared/kebijakan";
import { formatRupiah } from "@/lib/shared/paymentLabels";
import {
  ALASAN_REFUND_MAKS,
  LABEL_ITEM_REFUND,
  teksStatusRefundSiswa,
  type PembayaranSiswaItem,
  type StatusRefund,
} from "@/lib/shared/refund";

/**
 * Riwayat pembayaran lunas + tombol "Ajukan refund". Alur: siswa mengajukan -> Admin mengecek -> Admin mentransfer manual
 * (Mayar tidak punya fitur refund) -> Admin menandai selesai. Siswa di bawah 18 tahun boleh mengajukan sendiri.
 */

function tanggal(iso: string): string {
  return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

type Refund = PembayaranSiswaItem["refund"];

function BarisPembayaran({ item, onTerkirim }: { item: PembayaranSiswaItem; onTerkirim: (id: string, refund: Refund) => void }) {
  const [buka, setBuka] = useState(false);
  const [alasan, setAlasan] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  // Boleh mengajukan: belum pernah, atau permintaan sebelumnya ditolak. Yang sedang diproses/selesai tidak.
  const bolehAjukan = item.status === "berhasil" && (!item.refund || item.refund.status === "ditolak");

  async function kirim() {
    setSibuk(true);
    setGalat(null);
    try {
      const res = await fetch("/api/pembayaran/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId: item.paymentId, alasan }),
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
      if (!res.ok || !json?.success) {
        setGalat(json?.error ?? "Gagal mengirim permintaan. Coba lagi nanti.");
        return;
      }
      onTerkirim(item.paymentId, { status: "diajukan", alasanAdmin: null });
      setBuka(false);
      setAlasan("");
    } catch {
      setGalat("Gagal mengirim permintaan. Coba lagi nanti.");
    } finally {
      setSibuk(false);
    }
  }

  return (
    <li className="flex flex-col gap-3 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <p className="text-base font-semibold text-black">{item.namaItem}</p>
          <p className="text-sm text-[#7E7C7C]">
            {LABEL_ITEM_REFUND[item.itemType] ?? item.itemType} · {tanggal(item.tanggal)} · {formatRupiah(item.jumlah)}
          </p>
        </div>
        {item.status === "refunded" && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-[#7E7C7C]">Sudah di-refund</span>}
      </div>

      {item.refund && (
        <p className="text-sm text-black" role="status">
          Refund: {teksStatusRefundSiswa(item.refund.status as StatusRefund, item.refund.alasanAdmin)}
        </p>
      )}

      {bolehAjukan && !buka && (
        <div>
          <Button variant="secondary" size="sm" onClick={() => setBuka(true)}>
            Ajukan refund
          </Button>
        </div>
      )}

      {bolehAjukan && buka && (
        <div className="flex flex-col gap-2">
          <label htmlFor={`alasan-${item.paymentId}`} className="text-sm font-medium text-black">
            Ceritakan kenapa kamu minta refund
          </label>
          <textarea
            id={`alasan-${item.paymentId}`}
            value={alasan}
            maxLength={ALASAN_REFUND_MAKS}
            rows={4}
            onChange={(e) => setAlasan(e.target.value)}
            className="w-full rounded-[12px] border-[0.8px] border-[#E3E3E3] px-3 py-2 text-sm"
          />
          {galat && (
            <p className="text-sm text-[#E70A0A]" role="alert">
              {galat}
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" disabled={sibuk || alasan.trim().length === 0} onClick={kirim}>
              {sibuk ? "Mengirim..." : "Kirim permintaan"}
            </Button>
            <Button variant="secondary" size="sm" disabled={sibuk} onClick={() => setBuka(false)}>
              Batal
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function KartuMenunggu({ t, onBatal }: { t: TagihanMenunggu; onBatal: (paymentId: string) => void }) {
  return (
    <li className="flex flex-col gap-3 rounded-[20px] border-[0.8px] border-[#081EEA] bg-[#F3F4FF] px-5 py-4 sm:px-6">
      <div className="flex flex-col gap-0.5">
        <p className="text-base font-semibold text-black">{t.namaPaket}</p>
        <p className="text-sm text-[#4A4A4A]">
          {formatRupiah(t.jumlah)} · No. pesanan {t.orderId}
        </p>
        <p className="text-sm text-[#4A4A4A]">Bayar sebelum {formatBatasBayarWib(t.batasBayar)}</p>
      </div>
      {t.tautanBayar ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <a
            href={t.tautanBayar}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClassName({ size: "lg", className: "w-full sm:w-auto" })}
          >
            Lanjutkan pembayaran
          </a>
          <BatalkanTagihan paymentId={t.paymentId} onSelesai={onBatal} />
        </div>
      ) : null}
    </li>
  );
}

function BarisKedaluwarsa({ t }: { t: TagihanMenunggu }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 sm:px-6">
      <div className="flex flex-col gap-0.5">
        <p className="text-base font-semibold text-black">{t.namaPaket}</p>
        <p className="text-sm text-[#7E7C7C]">
          Paket Latihan · {tanggal(t.dibuatPada)} · {formatRupiah(t.jumlah)}
        </p>
      </div>
      <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-[#7E7C7C]">Kedaluwarsa</span>
    </li>
  );
}

export default function PembayaranSayaClient({
  items,
  tagihan = [],
}: {
  items: PembayaranSiswaItem[] | null;
  /** Tagihan Paket Latihan 'menunggu' milik siswa (null = gagal dimuat). Berlaku -> kartu di atas; kedaluwarsa -> riwayat. */
  tagihan?: TagihanMenunggu[] | null;
}) {
  const [daftar, setDaftar] = useState<PembayaranSiswaItem[]>(items ?? []);
  const [dibatalkan, setDibatalkan] = useState<string[]>([]);
  const menunggu = (tagihan ?? []).filter((t) => !t.kedaluwarsa && !dibatalkan.includes(t.paymentId));
  const kedaluwarsa = (tagihan ?? []).filter((t) => t.kedaluwarsa);

  function setRefund(paymentId: string, refund: Refund) {
    setDaftar((prev) => prev.map((d) => (d.paymentId === paymentId ? { ...d, refund } : d)));
  }

  // Tautan ketentuan mengikuti jenis pembayaran yang ada: Paket Latihan -> bagian #paket-latihan; kelas -> Kebijakan Refund kelas.
  const adaKelas = daftar.some((d) => d.itemType === "kelas");
  const adaPaket = daftar.some((d) => d.itemType === "paket_latihan") || !adaKelas;

  return (
    <div className="flex flex-col gap-4">
      {tagihan === null ? (
        <p className="text-sm text-[#E70A0A]" role="alert">
          Gagal memuat tagihanmu. Coba muat ulang halaman ini.
        </p>
      ) : null}

      {menunggu.length > 0 ? (
        <section aria-labelledby="menunggu-bayar" className="flex flex-col gap-3">
          <h2 id="menunggu-bayar" className="text-lg font-semibold text-black">
            Menunggu pembayaran
          </h2>
          <ul className="flex flex-col gap-3">
            {menunggu.map((t) => (
              <KartuMenunggu key={t.paymentId} t={t} onBatal={(id) => setDibatalkan((d) => [...d, id])} />
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-col gap-2 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 text-sm text-black sm:px-6">
        <p>
          Kalau pembayaranmu bermasalah karena kesalahan dari pihak kami, atau kamu terbayar dua kali, uangmu dikembalikan penuh.
          {adaPaket ? (
            <>
              {" "}
              Di luar itu, Paket Latihan yang sudah dibayar tidak bisa di-refund. Ketentuan lengkapnya ada di{" "}
              <Link href={HREF_KEBIJAKAN_PAKET_LATIHAN} className="text-[#081EEA] underline">
                Ketentuan Paket Latihan
              </Link>
              .
            </>
          ) : null}
          {adaKelas ? (
            <>
              {" "}
              Aturan refund kelas ada di{" "}
              <Link href={HREF_KEBIJAKAN_REFUND} className="text-[#081EEA] underline">
                Kebijakan Refund
              </Link>
              .
            </>
          ) : null}
        </p>
        <p className="text-[#7E7C7C]">
          Setelah kamu mengajukan, tim kami mengecek dulu. Kalau disetujui, uangmu kami transfer sendiri. Kami akan memberi kabar di sini. Kamu
          boleh mengajukan sendiri. Kalau kamu masih di bawah 18 tahun, orang tua atau wali boleh menemanimu.
        </p>
      </div>

      {items === null ? (
        <p className="text-sm text-[#E70A0A]" role="alert">
          Gagal memuat pembayaranmu. Coba muat ulang halaman ini.
        </p>
      ) : daftar.length === 0 && kedaluwarsa.length === 0 ? (
        <div className="rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-12 text-center text-base text-[#7E7C7C]">
          Belum ada pembayaran yang berhasil.
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {kedaluwarsa.map((t) => (
            <BarisKedaluwarsa key={t.paymentId} t={t} />
          ))}
          {daftar.map((item) => (
            <BarisPembayaran key={item.paymentId} item={item} onTerkirim={setRefund} />
          ))}
        </ul>
      )}
    </div>
  );
}
