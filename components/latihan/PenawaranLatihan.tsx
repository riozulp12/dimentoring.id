import Link from "next/link";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { formatRupiah } from "@/lib/shared/kelasDiskon";
import type { KelasRingkas, PaketRingkas, PenawaranHasil } from "@/lib/shared/latihan/titikMasuk";

/**
 * Penawaran Paket Latihan dan kelas di layar hasil latihan. Murni tampilan: isi dan aturan tampil/sembunyi
 * sudah diputuskan server (lib/latihan/titikMasuk.ts). Paket tidak punya tombol beli di sini; semua menuju /latihan/paket.
 */

const KARTU = "flex flex-col gap-2 rounded-[16px] border border-line bg-white p-4";
const LABEL_CAKUPAN: Record<PaketRingkas["cakupan"], string> = {
  subtes: "Satu subtes",
  pilihan: "Gabungan subtes pilihan",
  semua: "Semua subtes",
};

/** Tautan ke katalog dengan paket ini disorot; tidak membeli apa pun. */
const hrefPaket = (id: string) => `/latihan/paket?produk=${id}`;

function KartuPaketMini({ paket }: { paket: PaketRingkas }) {
  return (
    <li className={KARTU}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-base font-semibold text-black">{paket.nama}</p>
        {paket.hemat > 0 ? (
          <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-medium text-success">{`Hemat ${formatRupiah(paket.hemat)}`}</span>
        ) : null}
      </div>
      <p className="text-sm text-muted">{`${LABEL_CAKUPAN[paket.cakupan]} · akses semua soal, tanpa kuota`}</p>
      {paket.isi.length > 0 ? <p className="text-sm text-black">{paket.isi.join(", ")}</p> : null}
      <div className="flex items-center justify-between gap-3">
        <p className="text-lg font-semibold text-black">{formatRupiah(paket.harga)}</p>
        <Link href={hrefPaket(paket.id)} className="text-sm font-medium text-primary">
          Lihat →
        </Link>
      </div>
    </li>
  );
}

function KartuKelasMini({ kelas }: { kelas: KelasRingkas }) {
  return (
    <li className={KARTU}>
      <p className="text-base font-semibold text-black">{kelas.nama}</p>
      {kelas.subtes.length > 0 ? <p className="text-sm text-muted">{kelas.subtes.join(", ")}</p> : null}
      <div className="flex items-center justify-between gap-3">
        <p className="text-base font-semibold text-black">{formatRupiah(kelas.harga)}</p>
        <Link href={`/program/kelas/${kelas.id}`} className="text-sm font-medium text-primary">
          Lihat kelas →
        </Link>
      </div>
    </li>
  );
}

/** A) Rekomendasi di bawah rekap: subtes terlemah, paket subtes itu, dan satu kelas yang relevan. */
export function RekomendasiHasil({ penawaran }: { penawaran: PenawaranHasil }) {
  const { subtesTerlemah, tampilPaket, rekomendasiPaket, rekomendasiKelas } = penawaran;
  const adaPaket = tampilPaket && rekomendasiPaket.length > 0;
  if (!adaPaket && !rekomendasiKelas) return null;
  return (
    <section aria-labelledby="rekomendasi-lanjut" className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-4 sm:p-5">
      <div className="flex flex-col gap-1">
        <h2 id="rekomendasi-lanjut" className="text-lg font-semibold text-black">
          Lanjut perkuat subtes terlemahmu
        </h2>
        {subtesTerlemah ? <p className="text-sm text-black">{`Dari latihanmu, ${subtesTerlemah} paling perlu diasah.`}</p> : null}
      </div>
      <ul className="flex flex-col gap-3">
        {adaPaket ? rekomendasiPaket.map((p) => <KartuPaketMini key={p.id} paket={p} />) : null}
        {rekomendasiKelas ? <KartuKelasMini kelas={rekomendasiKelas} /> : null}
      </ul>
      {adaPaket ? (
        <Link href={hrefPaket(rekomendasiPaket[0].id)} className={buttonClassName({ size: "lg", className: "w-full" })}>
          Lihat Akses Penuh
        </Link>
      ) : (
        <Link href="/program" className={buttonClassName({ size: "lg", className: "w-full" })}>
          Lihat kelas
        </Link>
      )}
    </section>
  );
}

/** B) Panel samping: kanan atas layar lebar (menempel saat digulir), di bawah hasil pada HP. */
export function PanelPenawaran({ penawaran }: { penawaran: PenawaranHasil }) {
  if (penawaran.panel.length === 0) return null;
  return (
    <aside aria-labelledby="panel-lanjut-belajar" className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-6">
      <h2 id="panel-lanjut-belajar" className="text-lg font-semibold text-black">
        Lanjut Belajar
      </h2>
      <ul className="flex flex-col gap-3">
        {penawaran.panel.map((item) =>
          item.jenis === "paket" ? <KartuPaketMini key={`p-${item.paket.id}`} paket={item.paket} /> : <KartuKelasMini key={`k-${item.kelas.id}`} kelas={item.kelas} />,
        )}
      </ul>
      <div className="flex flex-col gap-1 text-sm">
        {penawaran.tampilPaket ? (
          <Link href="/latihan/paket" className="py-1 font-semibold text-primary underline">
            Lihat Akses Penuh
          </Link>
        ) : null}
        <Link href="/program" className="py-1 font-semibold text-primary underline">
          Lihat semua kelas
        </Link>
      </div>
    </aside>
  );
}
