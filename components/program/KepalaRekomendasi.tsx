import Link from "next/link";
import type { ReactNode } from "react";

/** "Lihat semua" di kanan atas section rekomendasi: tautan teks, bukan tombol. */
export function TautanLihatSemua({ href }: { href: string }) {
  return (
    <Link href={href} className="py-1 text-sm font-semibold whitespace-nowrap text-primary underline">
      Lihat semua →
    </Link>
  );
}

/**
 * Baris judul section rekomendasi: judul (children) di kiri, "Lihat semua" di ujung kanan. Tidak muat satu baris
 * (HP 320px) = tautan turun ke bawah judul, tetap rata kanan. `href` null = tanpa tautan.
 */
export default function KepalaRekomendasi({ href, children }: { href: string | null; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3">
      {children}
      {href ? (
        <span className="ml-auto">
          <TautanLihatSemua href={href} />
        </span>
      ) : null}
    </div>
  );
}
