"use client";

import Link from "next/link";
import { useId, useState } from "react";
import BatalkanTagihan from "@/components/siswa/BatalkanTagihan";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { formatRupiah } from "@/lib/shared/paymentLabels";
import {
  formatBatasBayarRingkas,
  formatBatasBayarWib,
  TEKS_METODE_BELUM_ADA,
  type TagihanMenunggu,
} from "@/lib/shared/tagihanMenunggu";

/**
 * Satu tagihan Paket Latihan 'menunggu': tertutup = nama paket + label + batas bayar singkat (satu baris, tombol);
 * terbuka = nominal, nomor pesanan, batas bayar WIB, Lanjutkan pembayaran, Batalkan tagihan.
 */
export function TagihanMenungguItem({
  t,
  onBatal,
  terbukaAwal = false,
}: {
  t: TagihanMenunggu;
  onBatal: (paymentId: string) => void;
  terbukaAwal?: boolean;
}) {
  const [terbuka, setTerbuka] = useState(terbukaAwal);
  const idDetail = useId();
  return (
    <li className="flex min-w-0 flex-col rounded-[20px] border-[0.8px] border-[#081EEA] bg-[#F3F4FF]">
      <button
        type="button"
        aria-expanded={terbuka}
        aria-controls={idDetail}
        onClick={() => setTerbuka((v) => !v)}
        className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 text-left sm:px-5"
      >
        <span className="min-w-0 break-words text-base font-semibold text-black">
          {t.namaPaket}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm text-[#4A4A4A]">
          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-[#081EEA]">
            Menunggu pembayaran
          </span>
          <span>Bayar sebelum {formatBatasBayarRingkas(t.batasBayar)}</span>
        </span>
      </button>
      {terbuka ? (
        <div
          id={idDetail}
          className="flex min-w-0 flex-col gap-3 border-t border-[#D9DCFB] px-4 py-3 sm:px-5"
        >
          <dl className="flex min-w-0 flex-col gap-1 text-sm text-black">
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-[#4A4A4A]">Nominal</dt>
              <dd className="font-medium">{formatRupiah(t.jumlah)}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-[#4A4A4A]">Nomor pesanan</dt>
              <dd className="min-w-0 break-all font-medium">{t.orderId}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-[#4A4A4A]">Batas bayar</dt>
              <dd className="font-medium">
                {formatBatasBayarWib(t.batasBayar)}
              </dd>
            </div>
            {t.metode ? (
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt className="text-[#4A4A4A]">Metode</dt>
                <dd className="font-medium uppercase">{t.metode}</dd>
              </div>
            ) : null}
          </dl>
          {t.metode ? null : (
            <p className="text-xs text-[#7E7C7C]">{TEKS_METODE_BELUM_ADA}</p>
          )}
          {t.tautanBayar ? (
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start">
              <a
                href={t.tautanBayar}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClassName({
                  size: "lg",
                  className: "w-full sm:w-auto",
                })}
              >
                Lanjutkan pembayaran
              </a>
              <BatalkanTagihan paymentId={t.paymentId} onSelesai={onBatal} />
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** Dashboard: maksimal `batas` tagihan; lebih dari itu -> tautan "Lihat semua" ke Pembayaran Saya. */
export default function DaftarTagihanMenunggu({
  tagihan,
  batas = 3,
  tautanSemua = "/pembayaran",
}: {
  tagihan: TagihanMenunggu[];
  batas?: number;
  /** null = tanpa tautan "Lihat semua" (mis. Admin, yang tidak punya halaman Pembayaran Saya). */
  tautanSemua?: string | null;
}) {
  const [dibatalkan, setDibatalkan] = useState<string[]>([]);
  const sisa = tagihan.filter((t) => !dibatalkan.includes(t.paymentId));
  if (sisa.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ul className="flex min-w-0 flex-col gap-2">
        {sisa.slice(0, batas).map((t) => (
          <TagihanMenungguItem
            key={t.paymentId}
            t={t}
            onBatal={(id) => setDibatalkan((d) => [...d, id])}
          />
        ))}
      </ul>
      {sisa.length > batas && tautanSemua ? (
        <Link
          href={tautanSemua}
          className="w-fit text-sm font-medium text-[#081EEA] underline"
        >
          Lihat semua
        </Link>
      ) : null}
    </div>
  );
}

/**
 * Dashboard tanpa kartu Latihan (saklar mati, penawaran paket tidak tampil, atau gagal baca): tagihan berlaku tetap harus terlihat
 * oleh pemiliknya, terlepas dari penjualan_aktif.
 */
export function KartuTagihanMandiri({
  tagihan,
  tautanSemua = "/pembayaran",
}: {
  tagihan: TagihanMenunggu[];
  tautanSemua?: string | null;
}) {
  if (tagihan.length === 0) return null;
  return (
    <section
      aria-labelledby="tagihan-menunggu"
      className="border-line flex min-w-0 flex-col gap-3 rounded-[20px] border-[0.8px] bg-white px-5 py-4 sm:px-8 sm:py-5"
    >
      <h3
        id="tagihan-menunggu"
        className="text-lg font-semibold tracking-[-0.02em] text-black sm:text-xl"
      >
        Tagihan menunggu pembayaran
      </h3>
      <DaftarTagihanMenunggu tagihan={tagihan} tautanSemua={tautanSemua} />
    </section>
  );
}
