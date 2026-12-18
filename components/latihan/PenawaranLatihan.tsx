import Link from "next/link";
import LatihanLebihLengkap from "@/components/latihan/LatihanLebihLengkap";
import { HargaRingkas } from "@/components/program/HargaMulaiDari";
import KepalaRekomendasi from "@/components/program/KepalaRekomendasi";
import RekomendasiKelas from "@/components/program/RekomendasiKelas";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { formatRupiah } from "@/lib/shared/kelasDiskon";
import type { PaketRingkas, PenawaranHasil } from "@/lib/shared/latihan/titikMasuk";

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
        <HargaRingkas angka={formatRupiah(paket.harga)} />
        <Link href={hrefPaket(paket.id)} className="text-sm font-medium text-primary">
          Lihat →
        </Link>
      </div>
    </li>
  );
}

/** A) Rekomendasi di bawah rekap: subtes terlemah, paket subtes itu, dan satu kelas yang relevan. */
export function RekomendasiHasil({ penawaran }: { penawaran: PenawaranHasil }) {
  const { subtesTerlemah, rekomendasiPaket, rekomendasiKelas } = penawaran;
  const adaPaket = rekomendasiPaket.length > 0;
  if (!adaPaket && !rekomendasiKelas) return null;
  return (
    <section aria-labelledby="rekomendasi-lanjut" className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-4 sm:p-5">
      <div className="flex flex-col gap-1">
        <KepalaRekomendasi href={rekomendasiKelas ? "/program" : null}>
          <h2 id="rekomendasi-lanjut" className="text-lg font-semibold text-black">
            Lanjut perkuat subtes terlemahmu
          </h2>
        </KepalaRekomendasi>
        {subtesTerlemah ? <p className="text-sm text-black">{`Dari latihanmu, ${subtesTerlemah} paling perlu diasah.`}</p> : null}
      </div>
      {adaPaket ? (
        <ul className="flex flex-col gap-3">
          {rekomendasiPaket.map((p) => (
            <KartuPaketMini key={p.id} paket={p} />
          ))}
        </ul>
      ) : null}
      {rekomendasiKelas ? <RekomendasiKelas kelas={[rekomendasiKelas]} satuKolom /> : null}
      {adaPaket ? (
        <Link href={hrefPaket(rekomendasiPaket[0].id)} className={buttonClassName({ size: "lg", className: "w-full" })}>
          Lihat Akses Penuh
        </Link>
      ) : null}
    </section>
  );
}

/**
 * B) Panel layar hasil latihan: kanan atas layar lebar (menempel saat digulir), di bawah hasil pada HP.
 * Urutan: "Latihan Lebih Lengkap" lalu kelas ("Lanjut Belajar"). Murni tampilan; isi diputuskan server.
 */
export function PanelPenawaran({ penawaran }: { penawaran: PenawaranHasil }) {
  if (penawaran.paket.length === 0 && penawaran.kelas.length === 0) return null;
  return (
    // Bisa digulir sendiri di layar lebar: panel yang lebih tinggi dari layar tetap terjangkau.
    <aside aria-label="Rekomendasi" className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto">
      <LatihanLebihLengkap paket={penawaran.paket} subtesTerlemah={null} satuKolom />
      {penawaran.kelas.length > 0 ? (
        <section aria-labelledby="panel-lanjut-belajar" className="flex min-w-0 flex-col gap-3">
          <KepalaRekomendasi href="/program">
            <h2 id="panel-lanjut-belajar" className="text-lg font-semibold text-black">
              Lanjut Belajar
            </h2>
          </KepalaRekomendasi>
          <RekomendasiKelas kelas={penawaran.kelas} satuKolom />
        </section>
      ) : null}
    </aside>
  );
}
