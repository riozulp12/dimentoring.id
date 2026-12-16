import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { HREF_KEBIJAKAN_PAKET_LATIHAN } from "@/lib/shared/kebijakan";
import { formatRupiah } from "@/lib/shared/kelasDiskon";
import { KUOTA_LATIHAN, SOAL_PER_LATIHAN } from "@/lib/shared/latihan/kuota";

/**
 * Dua pilihan berdampingan: Coba Gratis dan Akses Penuh. Dipakai di daftar subtes (/latihan) dan di landing page.
 * Hanya perbedaan yang ada di kode: jatah gratis (KUOTA_LATIHAN, SOAL_PER_LATIHAN) dan akses semua soal tanpa kuota
 * (pemegang akses tidak memakai jatah gratis). Kolom Akses Penuh TIDAK dirender (bukan disembunyikan CSS) bila `akses` null.
 */
export default function PilihanLatihan({
  batas = KUOTA_LATIHAN.TOTAL,
  gratis,
  akses,
  className = "",
}: {
  /** Jumlah latihan gratis yang ditampilkan; bawaan = jatah siswa login. */
  batas?: number;
  gratis: { href: string; habis?: boolean; catatan?: ReactNode };
  /** null = tidak ada tawaran (penjualan mati, tidak ada paket, atau semua subtes sudah dimiliki). */
  akses: { href: string; hargaMulai: number; denganKetentuan?: boolean } | null;
  className?: string;
}) {
  return (
    <div className={`grid gap-3 text-left ${akses ? "sm:grid-cols-2" : ""} ${className}`}>
      <div className="flex flex-col gap-3 rounded-[20px] border border-line bg-white p-4 sm:p-5">
        <h3 className="text-base font-semibold text-black">Coba Gratis</h3>
        <ul className="flex flex-col gap-1 text-sm text-black">
          <li>{`${batas} latihan, ${batas * SOAL_PER_LATIHAN} soal`}</li>
          <li>Dibagi untuk semua subtes</li>
          {gratis.catatan ? <li>{gratis.catatan}</li> : null}
        </ul>
        {gratis.habis ? (
          <p className="mt-auto text-sm text-muted">Jatah latihan gratismu sudah habis.</p>
        ) : (
          <Link href={gratis.href} className={buttonClassName({ variant: "secondary", size: "lg", className: "mt-auto w-full" })}>
            Mulai latihan gratis
          </Link>
        )}
      </div>
      {akses ? (
        <div className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-black">Akses Penuh</h3>
            <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-white">Paling lengkap</span>
          </div>
          <ul className="flex flex-col gap-1 text-sm text-black">
            <li>Semua soal per subtes, tanpa kuota</li>
            <li>Pilih per subtes atau gabungan</li>
            <li className="font-semibold">{`Mulai dari ${formatRupiah(akses.hargaMulai)}`}</li>
          </ul>
          <Link href={akses.href} className={buttonClassName({ size: "lg", className: "mt-auto w-full" })}>
            Lihat Akses Penuh
          </Link>
          {akses.denganKetentuan ? (
            <Link href={HREF_KEBIJAKAN_PAKET_LATIHAN} className="text-center text-xs text-muted underline">
              Ketentuan pengembalian dana
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
