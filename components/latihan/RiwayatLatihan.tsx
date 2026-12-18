import Link from "next/link";
import { buttonClassName } from "@/components/ui/buttonClassName";
import type { RiwayatLatihan as Riwayat } from "@/lib/latihan/server";

export const tanggalRiwayat = (iso: string) =>
  new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

const keHalaman = (n: number, teks: string) => (
  <Link href={`/latihan-soal/riwayat?hal=${n}`} className={buttonClassName({ variant: "secondary" })}>
    {teks}
  </Link>
);

/** Daftar latihan selesai, terbaru dulu. */
export default function RiwayatLatihan({ item, halaman, jumlahHalaman }: Riwayat) {
  if (item.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-[16px] border border-line bg-white p-6 text-center">
        <p className="text-sm text-black">Belum ada riwayat. Kerjakan latihan pertamamu.</p>
        <Link href="/latihan-soal/subtes" className={buttonClassName({ size: "lg" })}>
          Mulai latihan
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col divide-y divide-line rounded-[16px] border border-line bg-white">
        {item.map((x) => (
          <li key={x.sesiId}>
            <Link href={`/latihan-soal/${x.sesiId}`} className="flex min-h-16 items-center justify-between gap-3 px-4 py-3 hover:bg-surface">
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-semibold text-black">{x.subtesNama}</span>
                <span className="text-xs text-muted">{tanggalRiwayat(x.selesaiPada)}</span>
              </span>
              <span className="shrink-0 text-sm font-semibold text-primary">{`${x.benar}/${x.total} benar`}</span>
            </Link>
          </li>
        ))}
      </ol>
      {jumlahHalaman > 1 ? (
        <nav aria-label="Halaman riwayat" className="flex flex-wrap items-center justify-between gap-2">
          <span>{halaman > 1 ? keHalaman(halaman - 1, "Lebih baru") : null}</span>
          <span className="text-sm text-muted">{`Halaman ${halaman} dari ${jumlahHalaman}`}</span>
          <span>{halaman < jumlahHalaman ? keHalaman(halaman + 1, "Lebih lama") : null}</span>
        </nav>
      ) : null}
    </div>
  );
}
