import BarisKlik from "@/components/dashboard/BarisKlik";
import type { HasilSnbtTerakhir } from "@/lib/dashboard/getSiswaDashboardData";

/** Jalan kembali ke hasil Assessment SNBT terakhir milik siswa; tampil hanya bila ada. */
export default function KartuHasilSnbt({ href, pilihanUtama, tanggal }: HasilSnbtTerakhir) {
  return (
    <section className="rounded-[24px] border-[0.6px] border-[#E3E3E3] bg-white p-5 shadow-[1px_2px_4px_rgba(0,0,0,0.1)] sm:p-6">
      <BarisKlik href={href} className="-mx-2 flex flex-col gap-1 px-2 py-1">
        <p className="text-base text-[#7E7C7C]">Hasil assessment SNBT terakhir</p>
        {pilihanUtama ? <p className="text-xl font-medium tracking-[-0.02em] text-black">{pilihanUtama}</p> : null}
        <p className="text-sm text-[#7E7C7C]">{tanggal}</p>
        <p className="text-base font-medium text-[#081EEA]">Lihat hasil</p>
      </BarisKlik>
    </section>
  );
}
