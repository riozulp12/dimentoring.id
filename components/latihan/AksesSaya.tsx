import Link from "next/link";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { LABEL_SUMBER_AKSES, LABEL_TINGKAT_AKSES, teksMasaAkses, type KartuAksesSaya } from "@/lib/shared/latihan/aksesSaya";

/** "Akses Latihanmu" di puncak halaman paket. Hanya akses yang sedang berlaku; kosong = tidak dirender. */

const tanggalWib = (iso: string) =>
  new Date(iso).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "long", year: "numeric" });

export default function AksesSaya({
  akses,
  hrefSubtes,
}: {
  akses: KartuAksesSaya[];
  /** Halaman daftar subtes (langkah 2 Coba Gratis). */
  hrefSubtes: string;
}) {
  if (akses.length === 0) return null;
  return (
    <section aria-labelledby="akses-saya" className="flex flex-col gap-3">
      <h2 id="akses-saya" className="text-lg font-semibold text-black">
        Akses Latihanmu
      </h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {akses.map((a) => (
          <li key={a.kunci} className="flex flex-col gap-2 rounded-[20px] border border-primary-line bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold break-words text-black">{a.nama}</h3>
              <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-primary">{LABEL_SUMBER_AKSES[a.sumber]}</span>
            </div>
            <p className="text-sm text-black">{a.semua ? "Semua subtes" : a.isi.join(", ")}</p>
            <p className="text-sm text-muted">{`Tingkat ${LABEL_TINGKAT_AKSES[a.tingkat]} · Mulai ${tanggalWib(a.mulaiPada)}`}</p>
            <p className="text-sm text-muted">{teksMasaAkses(a)}</p>
            <Link
              href={a.subtesId ? `${hrefSubtes}#subtes-${a.subtesId}` : hrefSubtes}
              className={buttonClassName({ size: "lg", className: "mt-auto w-full sm:w-fit" })}
            >
              Mulai latihan
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
