import Link from "next/link";
import KelasCardFrame from "@/components/program/KelasCardFrame";
import KelasCardMeta from "@/components/program/KelasCardMeta";
import type { SessionRole } from "@/lib/auth/session";
import type { KelasCardPreview } from "@/lib/dashboard/getProgramData";
import { hrefKelasJualan } from "@/lib/shared/kelasHref";

/**
 * "Kelas yang cocok untukmu" di bagian bawah halaman langkah 2. Pemilihan dan urutan diputuskan server
 * (muatKelasCocok); kartunya sama dengan halaman Kelas. Kosong = tidak dirender sama sekali.
 */
export default function KelasCocok({
  items,
  lebih,
  sessionRole,
}: {
  items: KelasCardPreview[];
  /** Ada kelas lain yang cocok di luar yang ditampilkan. */
  lebih: boolean;
  sessionRole: SessionRole | null;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="kelas-cocok" className="flex flex-col gap-4">
      <h2 id="kelas-cocok" className="text-lg font-semibold text-black">
        Kelas yang cocok untukmu
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
        {items.map((item, idx) => (
          <KelasCardFrame
            key={item.id}
            href={hrefKelasJualan(item.id)}
            namaKelas={item.nama}
            index={idx}
            diskonAktif={item.diskonAktif}
            kapasitasInfo={item.kapasitasInfo}
            programKategori={item.programKategori}
            tingkatKelas={item.tingkatKelas}
            subtesNama={item.subtesNama}
          >
            <KelasCardMeta item={item} sessionRole={sessionRole} />
          </KelasCardFrame>
        ))}
      </div>
      {lebih ? (
        <Link href="/program" className="w-fit py-1 text-sm font-semibold text-primary underline">
          Lihat semua kelas
        </Link>
      ) : null}
    </section>
  );
}
