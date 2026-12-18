import Link from "next/link";
import { tanggalRiwayat } from "@/components/latihan/RiwayatLatihan";
import type { RiwayatSingkatData } from "@/lib/latihan/halaman";

/** "Riwayat latihan" di bawah dua kartu langkah 1: beberapa pengerjaan terakhir. Kosong = tidak dirender. */
export default function RiwayatSingkat({ item, adaSelesai }: RiwayatSingkatData) {
  if (item.length === 0) return null;
  return (
    <section aria-labelledby="riwayat-latihan" className="flex flex-col gap-3">
      <h2 id="riwayat-latihan" className="text-lg font-semibold text-black">
        Riwayat latihan
      </h2>
      <ol className="flex flex-col divide-y divide-line rounded-[16px] border border-line bg-white">
        {item.map((x) => (
          <li key={x.sesiId}>
            <Link
              href={x.selesai ? `/latihan-soal/${x.sesiId}` : `/latihan/${x.sesiId}`}
              className="flex min-h-16 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface"
            >
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-semibold break-words text-black">{x.subtesNama}</span>
                <span className="text-xs text-muted">
                  {`${x.waktu ? `${tanggalRiwayat(x.waktu)} · ` : ""}${x.selesai ? "Selesai" : "Berlangsung"}`}
                </span>
              </span>
              <span className="text-sm font-semibold text-primary">
                {x.selesai ? `${x.nilai}/${x.total} benar` : `${x.nilai}/${x.total} soal dijawab · Lanjutkan`}
              </span>
            </Link>
          </li>
        ))}
      </ol>
      {adaSelesai ? (
        <Link href="/latihan-soal/riwayat" className="w-fit py-1 text-sm font-semibold text-primary underline">
          Lihat semua riwayat
        </Link>
      ) : null}
    </section>
  );
}
