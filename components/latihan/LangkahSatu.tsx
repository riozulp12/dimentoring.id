"use client";

import Link from "next/link";
import { useState } from "react";
import BannerVerifikasi from "@/components/latihan/BannerVerifikasi";
import { LatihanBerjalan, useKlaim } from "@/components/latihan/Bersama";
import KartuBatasAkun from "@/components/latihan/KartuBatasAkun";
import KelasCardFrame from "@/components/program/KelasCardFrame";
import { buttonClassName } from "@/components/ui/buttonClassName";
import type { SisaKuota } from "@/lib/latihan/server";
import { formatRupiah } from "@/lib/shared/kelasDiskon";
import { MAKS_SUBTES_PROGRES, type ProgresAksesBeli } from "@/lib/shared/latihan/aksesSaya";
import { buatAlurLatihan, type SesiBerjalan } from "@/lib/shared/latihan/klien";
import { SOAL_PER_LATIHAN } from "@/lib/shared/latihan/kuota";

/**
 * Langkah 1 Latihan Soal: dua kartu bergaya kartu kelas (Coba Gratis, Akses Penuh). Daftar subtes ada di langkah 2.
 * Tampil atau tidaknya Akses Penuh diputuskan server (muatKartuAksesPenuh); di sini hanya dirender.
 */

export default function LangkahSatu({
  kuota,
  berjalan,
  perluKlaim,
  perluVerifikasi,
  soalGratis,
  bonus = [],
  semuaTerbuka = false,
  akses,
  hrefGratis,
}: {
  kuota: SisaKuota;
  berjalan: SesiBerjalan[];
  perluKlaim: boolean;
  perluVerifikasi: boolean;
  /** Soal yang sudah dijawab dari jatah gratis; null = tamu (tanpa progres). */
  soalGratis: number | null;
  /** Pemakaian kuota bonus kelas per subtes (kosong bila tidak punya). */
  bonus?: { nama: string; terpakai: number; kuota: number }[];
  /** Semua subtes sudah terbuka: jatah gratis tidak relevan lagi. */
  semuaTerbuka?: boolean;
  /** null = kartu Akses Penuh tidak dirender. progres terisi = sudah dibeli; hargaMulai null = harga tidak ditulis. */
  akses: { bolehPaket: boolean; hargaMulai: number | null; progres: ProgresAksesBeli | null } | null;
  hrefGratis: string;
}) {
  const [alur] = useState(() => buatAlurLatihan({ ambil: (url, init) => fetch(url, init), perluKlaim }));
  const { ditolakVerifikasi, batasAkun } = useKlaim(alur, perluKlaim);
  const milik = akses?.progres ?? null;
  const habis = !semuaTerbuka && kuota.sisa <= 0;
  const latihan = Math.min(kuota.terpakai, kuota.batas);
  const soalMaks = kuota.batas * SOAL_PER_LATIHAN;
  return (
    <div className="flex flex-col gap-4">
      {berjalan.length > 0 ? <LatihanBerjalan berjalan={berjalan} /> : null}
      {perluVerifikasi || ditolakVerifikasi ? <BannerVerifikasi /> : null}
      {batasAkun ? <KartuBatasAkun teks={batasAkun} /> : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6">
        <KelasCardFrame href={hrefGratis} namaKelas="Coba Gratis" index={0} variant="menu">
          {semuaTerbuka ? (
            <p className="text-base font-semibold text-black">Semua subtes sudah terbuka untukmu.</p>
          ) : soalGratis === null ? (
            <p className="text-base font-semibold text-black">{`${kuota.batas} latihan, ${soalMaks} soal`}</p>
          ) : (
            <>
              <p className="text-base font-semibold text-black">
                {`${latihan} dari ${kuota.batas} latihan, ${Math.min(soalGratis, soalMaks)} dari ${soalMaks} soal`}
              </p>
              <div
                role="progressbar"
                aria-label="Jatah latihan gratis terpakai"
                aria-valuemin={0}
                aria-valuemax={kuota.batas}
                aria-valuenow={latihan}
                className="h-2 w-full overflow-hidden rounded-full bg-chip"
              >
                <div className="h-full rounded-full bg-primary" style={{ width: `${kuota.batas > 0 ? (latihan / kuota.batas) * 100 : 0}%` }} />
              </div>
            </>
          )}
          {habis ? (
            <p className="text-sm text-black">Jatah latihan gratismu sudah habis.</p>
          ) : (
            <p className="text-sm text-muted">Dibagi untuk semua subtes, lengkap dengan pembahasan.</p>
          )}
          {habis && akses?.bolehPaket ? (
            // relative z-40: di atas tautan kartu (z-30), jadi menuju halaman paket.
            <Link href="/latihan/paket" className="relative z-40 w-fit text-sm font-semibold text-primary underline">
              Lanjut dengan Akses Penuh
            </Link>
          ) : null}
          {bonus.length > 0 ? (
            <ul className="flex flex-col gap-0.5 text-sm text-black">
              {bonus.slice(0, MAKS_SUBTES_PROGRES).map((b) => (
                <li key={b.nama}>{`Bonus kelas ${b.nama}: ${b.terpakai} dari ${b.kuota} soal`}</li>
              ))}
              {bonus.length > MAKS_SUBTES_PROGRES ? <li className="text-muted">{`+${bonus.length - MAKS_SUBTES_PROGRES} subtes lain`}</li> : null}
            </ul>
          ) : null}
          <span className={buttonClassName({ variant: "secondary", size: "lg", className: "mt-auto w-full" })}>
            {habis ? "Lihat daftar subtes" : "Mulai latihan gratis"}
          </span>
        </KelasCardFrame>
        {akses ? (
          <KelasCardFrame href="/latihan/paket" namaKelas="Akses Penuh" index={4} variant="menu" lencana={milik ? "Akses aktif" : "Paling lengkap"}>
            {milik ? (
              <ul className="flex flex-col gap-0.5 text-sm text-black">
                {milik.subtes.map((x) => (
                  <li key={x.nama}>{`${x.nama}: ${x.dikerjakan} soal dikerjakan`}</li>
                ))}
                {milik.lainnya > 0 ? <li className="text-muted">{`+${milik.lainnya} subtes lain`}</li> : null}
              </ul>
            ) : (
              <>
                <p className="text-base font-semibold text-black">
                  {akses.hargaMulai === null ? "Semua soal per subtes" : `Mulai dari ${formatRupiah(akses.hargaMulai)}`}
                </p>
                <p className="text-sm text-muted">Semua soal per subtes, tanpa kuota. Pilih per subtes atau gabungan.</p>
              </>
            )}
            <span className={buttonClassName({ size: "lg", className: "mt-auto w-full" })}>{milik ? "Lihat aksesmu" : "Lihat Akses Penuh"}</span>
          </KelasCardFrame>
        ) : null}
      </div>
    </div>
  );
}
