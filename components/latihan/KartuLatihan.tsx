import Link from "next/link";
import { buttonClassName } from "@/components/ui/buttonClassName";
import type { DataKartuLatihan } from "@/lib/latihan/halaman";

/**
 * Kartu Latihan Soal di Dashboard Siswa. Hanya jatah & hitungan, tanpa isi soal.
 * `tawarkan` (diputuskan server: penjualan aktif atau admin, siswa belum punya akses penuh): kartu ini jadi satu-satunya pintu
 * ke halaman /latihan, tempat siswa membandingkan latihan gratis dan Akses Penuh.
 */
export default function KartuLatihan({
  kuota,
  berjalan,
  tawarkan = false,
  tagihanMenunggu = false,
}: DataKartuLatihan & { tawarkan?: boolean; tagihanMenunggu?: boolean }) {
  const tujuan = berjalan
    ? { href: `/latihan/${berjalan.sesiId}`, teks: "Lanjutkan" }
    : tawarkan
      ? { href: "/latihan", teks: kuota.sisa > 0 ? "Mulai Latihan" : "Lihat Pilihan Lanjut" }
      : kuota.sisa > 0
        ? { href: "/latihan-soal", teks: "Mulai Latihan" }
        : { href: "/latihan/paket", teks: "Lihat Pilihan Lanjut" };
  const keterangan = berjalan
    ? `Latihanmu belum selesai: ${berjalan.subtes.nama}, ${berjalan.dijawab} dari ${berjalan.jumlahSoal} dijawab`
    : kuota.sisa === 0
      ? "Jatah latihan gratismu sudah habis."
      : null;

  return (
    <section
      aria-labelledby="kartu-latihan"
      className="flex flex-col gap-4 rounded-[20px] border-[0.8px] border-line bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:py-5"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h3 id="kartu-latihan" className="text-lg font-semibold tracking-[-0.02em] text-black sm:text-xl">
          {tawarkan ? "Latihan Soal SNBT" : "Latihan Soal"}
        </h3>
        {tawarkan ? <p className="text-sm text-muted">Mulai gratis, atau buka semua soal</p> : null}
        <p className="text-base font-medium text-primary">{`Sisa ${kuota.sisa} dari ${kuota.batas} latihan`}</p>
        {keterangan ? <p className="text-sm text-muted">{keterangan}</p> : null}
        {tagihanMenunggu ? (
          <p className="text-sm text-muted">
            Ada tagihan menunggu pembayaran.{" "}
            <Link href="/pembayaran" className="font-medium text-primary underline">
              Lihat di Pembayaran Saya
            </Link>
          </p>
        ) : null}
      </div>
      <Link href={tujuan.href} className={buttonClassName({ size: "lg", className: "w-full shrink-0 sm:w-auto" })}>
        {tujuan.teks}
      </Link>
    </section>
  );
}
