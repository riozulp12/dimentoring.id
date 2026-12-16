import Link from "next/link";
import { buttonClassName } from "@/components/ui/buttonClassName";

/**
 * Ajakan Paket Latihan di Dashboard Siswa. Murni tampilan: server yang memutuskan tampil atau tidak
 * (penjualan aktif, belum punya akses berbayar; lihat muatKartuPaketDashboard).
 */
export default function KartuPaketLatihan() {
  return (
    <section
      aria-labelledby="kartu-paket-latihan"
      className="flex flex-col gap-4 rounded-[20px] border-[0.8px] border-line bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:py-5"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h3 id="kartu-paket-latihan" className="text-lg font-semibold tracking-[-0.02em] text-black sm:text-xl">
          Paket Latihan
        </h3>
        <p className="text-sm text-muted">Buka akses semua soal tanpa kuota, per subtes atau gabungan, lengkap dengan pembahasan.</p>
      </div>
      <Link href="/latihan/paket" className={buttonClassName({ size: "lg", className: "w-full shrink-0 sm:w-auto" })}>
        Lihat Paket Latihan
      </Link>
    </section>
  );
}
