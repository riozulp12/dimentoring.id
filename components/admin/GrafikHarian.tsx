import Link from "next/link";
import { namaBulan, type PilihanBulan } from "@/lib/admin/bulanAnalytics";

const tautan = "rounded-full border border-[#E3E3E3] px-3 py-1.5 text-sm text-[#7E7C7C]";

/** Pemilih bulan: sebelumnya / daftar bulan yang punya data / berikutnya. */
export function PemilihBulan({ pilihan, href }: { pilihan: PilihanBulan; href: (bulan: string) => string }) {
  return (
    <nav aria-label="Bulan" className="flex flex-wrap items-center gap-2">
      {pilihan.sebelum ? (
        <Link href={href(pilihan.sebelum)} className={tautan}>
          ← Sebelumnya
        </Link>
      ) : null}
      {pilihan.daftar.map((b) => (
        <Link
          key={b}
          href={href(b)}
          aria-current={b === pilihan.bulan ? "page" : undefined}
          className={b === pilihan.bulan ? "rounded-full border border-[#081EEA] bg-[#081EEA] px-3 py-1.5 text-sm text-white" : tautan}
        >
          {namaBulan(b)}
        </Link>
      ))}
      {pilihan.sesudah ? (
        <Link href={href(pilihan.sesudah)} className={tautan}>
          Berikutnya →
        </Link>
      ) : null}
    </nav>
  );
}

const WARNA = ["bg-[#081EEA]", "bg-[#9AA5F7]"];

/** Grafik batang harian sederhana (CSS); tiap hari satu batang per seri. */
export default function GrafikHarian({
  hari,
  seri,
}: {
  hari: { tanggal: string; nilai: number[] }[];
  seri: string[];
}) {
  const puncak = Math.max(1, ...hari.flatMap((h) => h.nilai));
  return (
    <figure className="flex flex-col gap-2 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white p-4">
      <figcaption className="flex flex-wrap gap-3 text-xs text-[#7E7C7C]">
        {seri.map((s, i) => (
          <span key={s} className="flex items-center gap-1">
            <span aria-hidden="true" className={`size-2.5 rounded-sm ${WARNA[i]}`} />
            {s}
          </span>
        ))}
        <span>Tertinggi: {puncak}</span>
      </figcaption>
      <div className="flex h-40 items-end gap-1 overflow-x-auto">
        {hari.map((h) => (
          <div
            key={h.tanggal}
            title={`${h.tanggal}: ${seri.map((s, i) => `${s} ${h.nilai[i]}`).join(", ")}`}
            className="flex h-full min-w-3 flex-1 flex-col justify-end gap-1"
          >
            <div className="flex h-full items-end gap-px">
              {h.nilai.map((n, i) => (
                <div key={seri[i]} className={`flex-1 rounded-t-sm ${WARNA[i]}`} style={{ height: `${(n / puncak) * 100}%` }} />
              ))}
            </div>
            <span className="text-center text-[10px] text-[#7E7C7C]">{Number(h.tanggal.slice(8))}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}
