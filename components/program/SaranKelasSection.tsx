import KepalaRekomendasi from "@/components/program/KepalaRekomendasi";
import RekomendasiKelas from "@/components/program/RekomendasiKelas";
import type { KelasCardPreview } from "@/lib/dashboard/getProgramData";
import { kartuRekomendasi } from "@/lib/shared/kartuRekomendasi";

/** "Kelas lain di program ini" di detail kelas publik: kartu rekomendasi yang sama dengan tempat lain.
 * Tanpa item = tidak ada yang dirender (tanpa judul kosong). Server component; tidak menyentuh pembayaran. */
export default function SaranKelasSection({ items }: { items: KelasCardPreview[] }) {
  const kartu = kartuRekomendasi(items);
  if (kartu.length === 0) return null;
  return (
    <section className="mt-4 flex flex-col gap-4 sm:mt-6 sm:gap-5" aria-labelledby="kelas-lain-program">
      <KepalaRekomendasi href="/program">
        <h2 id="kelas-lain-program" className="text-lg leading-[1.5] font-semibold tracking-[-0.36px] text-black sm:text-xl">
          Kelas lain di program ini
        </h2>
      </KepalaRekomendasi>
      <RekomendasiKelas kelas={kartu} />
    </section>
  );
}
