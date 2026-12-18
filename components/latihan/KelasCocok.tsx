import KepalaRekomendasi from "@/components/program/KepalaRekomendasi";
import RekomendasiKelas from "@/components/program/RekomendasiKelas";
import type { KartuRekomendasi } from "@/lib/shared/kartuRekomendasi";

/**
 * "Kelas yang cocok untukmu" di bagian bawah halaman langkah 2. Pemilihan dan urutan diputuskan server
 * (muatKelasCocok). Kosong = tidak dirender sama sekali.
 */
export default function KelasCocok({ items }: { items: KartuRekomendasi[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="kelas-cocok" className="flex flex-col gap-4">
      <KepalaRekomendasi href="/program">
        <h2 id="kelas-cocok" className="text-lg font-semibold text-black">
          Kelas yang cocok untukmu
        </h2>
      </KepalaRekomendasi>
      <RekomendasiKelas kelas={items} />
    </section>
  );
}
