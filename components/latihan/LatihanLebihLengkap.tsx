import Link from "next/link";
import { HargaRingkas } from "@/components/program/HargaMulaiDari";
import KepalaRekomendasi from "@/components/program/KepalaRekomendasi";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { formatRupiah } from "@/lib/shared/kelasDiskon";
import type { LatihanLengkap, PaketRingkas } from "@/lib/shared/latihan/titikMasuk";

/**
 * "Latihan Lebih Lengkap": 1-3 kartu paket di layar hasil latihan dan hasil Assessment. Paket, saklar, dan kepemilikan
 * diputuskan server (lib/latihan/titikMasuk.ts); tidak ada tombol beli di sini. Tanpa paket = tidak dirender.
 */

const LABEL_CAKUPAN: Record<PaketRingkas["cakupan"], string> = {
  subtes: "Satu subtes",
  pilihan: "Gabungan subtes pilihan",
  semua: "Semua subtes",
};

export default function LatihanLebihLengkap({
  paket,
  subtesTerlemah,
  satuKolom = false,
  tanpaJudul = false,
}: LatihanLengkap & {
  satuKolom?: boolean;
  /** Judul sudah dipasang pembungkusnya (accordion hasil Assessment). */
  tanpaJudul?: boolean;
}) {
  if (paket.length === 0) return null;
  return (
    <section aria-label="Latihan Lebih Lengkap" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1">
        {tanpaJudul ? null : (
          <KepalaRekomendasi href="/latihan/paket">
            <h2 className="text-lg font-semibold text-black">Latihan Lebih Lengkap</h2>
          </KepalaRekomendasi>
        )}
        <p className="text-sm text-muted">Buka semua soal per subtes, tanpa kuota.</p>
        {subtesTerlemah ? <p className="text-sm text-black">{`${subtesTerlemah} paling perlu diasah.`}</p> : null}
      </div>
      <ul className={satuKolom ? "flex flex-col gap-3" : "grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3"}>
        {paket.map((p) => (
          <li key={p.id} className="flex min-w-0 flex-col gap-2 rounded-[16px] border border-primary-line bg-primary-soft p-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-base font-semibold break-words text-black">{p.nama}</p>
              {p.hemat > 0 ? (
                <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-medium text-success">{`Hemat ${formatRupiah(p.hemat)}`}</span>
              ) : null}
            </div>
            <p className="text-sm text-muted">{[LABEL_CAKUPAN[p.cakupan], p.isi.join(", ")].filter(Boolean).join(" · ")}</p>
            <HargaRingkas angka={formatRupiah(p.harga)} />
            <Link href={`/latihan/paket?produk=${p.id}`} className={buttonClassName({ size: "lg", className: "mt-auto w-full" })}>
              Lihat paket
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
