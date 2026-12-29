import Link from "next/link";
import GrafikHarian, { PemilihBulan } from "@/components/admin/GrafikHarian";
import { type PilihanBulan } from "@/lib/admin/bulanAnalytics";
import { RENTANG_HARI, type BarisKlikMenu, type HariKlik, type RentangHari } from "@/lib/admin/klikMenu";

/** Tab "Klik menu" di Analytics. */
export default function KlikMenuTab({
  baris,
  hari,
  pilihan,
  menu,
  harian,
}: {
  baris: BarisKlikMenu[] | null;
  hari: RentangHari;
  pilihan: PilihanBulan;
  /** Menu yang grafik hariannya ditampilkan. */
  menu: string;
  harian: HariKlik[] | null;
}) {
  const href = (bulan: string, kunci = menu) => `/analytics?tab=klik&hari=${hari}&bulan=${bulan}&menu=${kunci}`;
  const puncak = Math.max(1, ...(baris ?? []).map((b) => b.total));
  return (
    <section className="flex flex-col gap-4">
      <p className="text-sm text-[#7E7C7C]">Menghitung jumlah klik, bukan jumlah orang; tidak menyimpan identitas.</p>
      <nav aria-label="Rentang" className="flex gap-2">
        {RENTANG_HARI.map((h) => (
          <Link
            key={h}
            href={`/analytics?tab=klik&hari=${h}&bulan=${pilihan.bulan}&menu=${menu}`}
            aria-current={h === hari ? "page" : undefined}
            className={`rounded-full border px-3 py-1.5 text-sm ${h === hari ? "border-[#081EEA] bg-[#081EEA] text-white" : "border-[#E3E3E3] text-[#7E7C7C]"}`}
          >
            {h} hari
          </Link>
        ))}
      </nav>
      {!baris ? (
        <p className="rounded-[20px] border border-line bg-white p-5 text-center text-muted">
          Gagal memuat data. Pastikan db/klik_menu.sql sudah dijalankan, lalu muat ulang.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#E3E3E3] text-[#7E7C7C]">
                {["Menu", "Siswa", "Pengunjung", "Total", ""].map((j, i) => (
                  <th key={i} className="px-4 py-3 font-medium">
                    {j}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {baris.map((b) => (
                <tr key={b.kunci} className="border-b border-[#E3E3E3] text-black last:border-0">
                  <td className="px-4 py-2.5">
                    <Link href={href(pilihan.bulan, b.kunci)} className="text-[#081EEA]">
                      {b.label}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5">{b.siswa}</td>
                  <td className="px-4 py-2.5">{b.pengunjung}</td>
                  <td className="px-4 py-2.5 font-semibold">{b.total}</td>
                  <td className="w-1/3 px-4 py-2.5" aria-hidden="true">
                    <div className="h-2 rounded-full bg-[#081EEA]" style={{ width: `${(b.total / puncak) * 100}%` }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3 className="text-base font-semibold text-black">
        Harian: {baris?.find((b) => b.kunci === menu)?.label ?? menu} (pilih menu di tabel)
      </h3>
      <PemilihBulan pilihan={pilihan} href={(b) => href(b)} />
      {harian ? (
        <GrafikHarian seri={["Siswa", "Pengunjung"]} hari={harian.map((h) => ({ tanggal: h.tanggal, nilai: [h.siswa, h.pengunjung] }))} />
      ) : (
        <p className="text-sm text-muted">Gagal memuat grafik harian. Pastikan db/pengunjung_harian.sql sudah dijalankan.</p>
      )}
    </section>
  );
}
