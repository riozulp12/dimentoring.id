import Link from "next/link";
import GrafikHarian, { PemilihBulan } from "@/components/admin/GrafikHarian";
import { PERAN_TAMPIL, type PeranTampil, type PilihanBulan } from "@/lib/admin/bulanAnalytics";
import { rataKunjungan, type susunPengunjung } from "@/lib/admin/pengunjung";

const LABEL: Record<PeranTampil, string> = { semua: "Siswa + pengunjung", siswa: "Siswa", pengunjung: "Pengunjung" };

/** Tab "Pengunjung" di Analytics. */
export default function PengunjungTab({
  data,
  pilihan,
  peran,
}: {
  data: ReturnType<typeof susunPengunjung> | null;
  pilihan: PilihanBulan;
  peran: PeranTampil;
}) {
  const href = (bulan: string, p: PeranTampil = peran) => `/analytics?tab=pengunjung&bulan=${bulan}&peran=${p}`;
  return (
    <section className="flex flex-col gap-4">
      <p className="text-sm text-[#7E7C7C]">
        Pengunjung unik dihitung per hari; orang yang sama di hari berbeda dihitung lagi (pengunjung-hari). Tidak menyimpan identitas.
      </p>
      <PemilihBulan pilihan={pilihan} href={(b) => href(b)} />
      <nav aria-label="Peran" className="flex flex-wrap gap-3 text-sm">
        {PERAN_TAMPIL.map((p) => (
          <Link
            key={p}
            href={href(pilihan.bulan, p)}
            aria-current={p === peran ? "page" : undefined}
            className={p === peran ? "font-semibold text-[#081EEA]" : "text-[#7E7C7C]"}
          >
            {LABEL[p]}
          </Link>
        ))}
      </nav>
      {!data ? (
        <p className="rounded-[20px] border border-line bg-white p-5 text-center text-muted">
          Gagal memuat data. Pastikan db/pengunjung_harian.sql sudah dijalankan, lalu muat ulang.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            {[
              ["Pengunjung-hari", data.unik],
              ["Total kunjungan", data.kunjungan],
              ["Rata-rata kunjungan", data.rata],
            ].map(([judul, nilai]) => (
              <div key={judul} className="rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-4 py-3">
                <p className="text-sm text-[#7E7C7C]">{judul}</p>
                <p className="text-xl font-semibold text-black">{nilai}</p>
              </div>
            ))}
          </div>
          <GrafikHarian seri={["Pengunjung unik", "Total kunjungan"]} hari={data.hari.map((h) => ({ tanggal: h.tanggal, nilai: [h.unik, h.kunjungan] }))} />
          <div className="overflow-x-auto rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#E3E3E3] text-[#7E7C7C]">
                  {["Tanggal", "Unik", "Kunjungan", "Rata-rata", "1x", "2x", "3x", "4x+"].map((j) => (
                    <th key={j} className="px-4 py-3 font-medium">
                      {j}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.hari.map((h) => (
                  <tr key={h.tanggal} className="border-b border-[#E3E3E3] text-black last:border-0">
                    {[h.tanggal, h.unik, h.kunjungan, rataKunjungan(h.kunjungan, h.unik), ...h.sebaran].map((n, i) => (
                      <td key={i} className="whitespace-nowrap px-4 py-2">
                        {n}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
