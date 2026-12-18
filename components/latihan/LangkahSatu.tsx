"use client";

import { useState } from "react";
import BannerVerifikasi from "@/components/latihan/BannerVerifikasi";
import { ChipKuota, LatihanBerjalan, useKlaim } from "@/components/latihan/Bersama";
import KartuBatasAkun from "@/components/latihan/KartuBatasAkun";
import KelasCardFrame from "@/components/program/KelasCardFrame";
import { buttonClassName } from "@/components/ui/buttonClassName";
import type { SisaKuota } from "@/lib/latihan/server";
import { formatRupiah } from "@/lib/shared/kelasDiskon";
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
  semuaTerbuka = false,
  akses,
  hrefGratis,
}: {
  kuota: SisaKuota;
  berjalan: SesiBerjalan[];
  perluKlaim: boolean;
  perluVerifikasi: boolean;
  /** Semua subtes sudah terbuka: jatah gratis tidak relevan lagi. */
  semuaTerbuka?: boolean;
  /** null = kartu Akses Penuh tidak dirender. aksesSubtes terisi = sudah dibeli; hargaMulai null = harga tidak ditulis. */
  akses: { aksesSubtes: number | null; hargaMulai: number | null } | null;
  hrefGratis: string;
}) {
  const [alur] = useState(() => buatAlurLatihan({ ambil: (url, init) => fetch(url, init), perluKlaim }));
  const { ditolakVerifikasi, batasAkun } = useKlaim(alur, perluKlaim);
  const milik = akses !== null && akses.aksesSubtes !== null;
  return (
    <div className="flex flex-col gap-4">
      {berjalan.length > 0 ? <LatihanBerjalan berjalan={berjalan} /> : null}
      {semuaTerbuka ? null : <ChipKuota sisa={kuota.sisa} batas={kuota.batas} berjalan={berjalan.length} />}
      {perluVerifikasi || ditolakVerifikasi ? <BannerVerifikasi /> : null}
      {batasAkun ? <KartuBatasAkun teks={batasAkun} /> : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6">
        <KelasCardFrame href={hrefGratis} namaKelas="Coba Gratis" index={0} variant="menu">
          <p className="text-base font-semibold text-black">{`${kuota.batas} latihan, ${kuota.batas * SOAL_PER_LATIHAN} soal`}</p>
          <p className="text-sm text-muted">
            {kuota.sisa <= 0 ? "Jatah latihan gratismu sudah habis." : "Dibagi untuk semua subtes, lengkap dengan pembahasan."}
          </p>
          <span className={buttonClassName({ variant: "secondary", size: "lg", className: "mt-auto w-full" })}>
            {kuota.sisa <= 0 ? "Lihat daftar subtes" : "Mulai latihan gratis"}
          </span>
        </KelasCardFrame>
        {akses ? (
          <KelasCardFrame href="/latihan/paket" namaKelas="Akses Penuh" index={4} variant="menu" lencana={milik ? "Akses aktif" : "Paling lengkap"}>
            <p className="text-base font-semibold text-black">
              {milik
                ? `${akses.aksesSubtes} subtes`
                : akses.hargaMulai === null
                  ? "Semua soal per subtes"
                  : `Mulai dari ${formatRupiah(akses.hargaMulai)}`}
            </p>
            <p className="text-sm text-muted">
              {milik ? "Lihat akses latihanmu dan pilihan lainnya." : "Semua soal per subtes, tanpa kuota. Pilih per subtes atau gabungan."}
            </p>
            <span className={buttonClassName({ size: "lg", className: "mt-auto w-full" })}>{milik ? "Lihat aksesmu" : "Lihat Akses Penuh"}</span>
          </KelasCardFrame>
        ) : null}
      </div>
    </div>
  );
}
