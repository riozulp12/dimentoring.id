import LatihanLebihLengkap from "@/components/latihan/LatihanLebihLengkap";
import RekomendasiKelas from "@/components/program/RekomendasiKelas";
import type { PenawaranHasil } from "@/lib/shared/latihan/titikMasuk";

/**
 * Panel layar hasil latihan: kanan atas layar lebar (menempel saat digulir), di bawah hasil pada HP.
 * Urutan: "Latihan Lebih Lengkap" lalu kelas ("Lanjut Belajar"). Murni tampilan; isi diputuskan server.
 */
export function PanelPenawaran({ penawaran }: { penawaran: PenawaranHasil }) {
  if (penawaran.paket.length === 0 && penawaran.kelas.length === 0) return null;
  return (
    // Bisa digulir sendiri di layar lebar: panel yang lebih tinggi dari layar tetap terjangkau.
    <aside aria-label="Rekomendasi" className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto">
      <LatihanLebihLengkap paket={penawaran.paket} subtesTerlemah={penawaran.subtesTerlemah} satuKolom />
      {penawaran.kelas.length > 0 ? (
        <section aria-labelledby="panel-lanjut-belajar" className="flex min-w-0 flex-col gap-3">
          <h2 id="panel-lanjut-belajar" className="text-lg font-semibold text-black">
            Lanjut Belajar
          </h2>
          <RekomendasiKelas kelas={penawaran.kelas} satuKolom />
        </section>
      ) : null}
    </aside>
  );
}
