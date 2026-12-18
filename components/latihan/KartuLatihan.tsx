import Link from "next/link";
import { buttonClassName } from "@/components/ui/buttonClassName";
import DaftarTagihanMenunggu from "@/components/siswa/TagihanMenunggu";
import type { DataKartuLatihan } from "@/lib/latihan/halaman";
import type { TagihanMenunggu } from "@/lib/shared/tagihanMenunggu";

/**
 * Kartu Latihan Soal di Dashboard Siswa. Hanya jatah & hitungan, tanpa isi soal.
 * `tawarkan` (diputuskan server: penjualan aktif atau admin, siswa belum punya akses penuh): tombol menuju langkah 1
 * (/latihan-soal), tempat siswa membandingkan Coba Gratis dan Akses Penuh.
 */
export default function KartuLatihan({
  kuota,
  berjalan,
  tawarkan = false,
  tagihanMenunggu = [],
  aksesAktif = [],
}: DataKartuLatihan & {
  tawarkan?: boolean;
  tagihanMenunggu?: TagihanMenunggu[];
  /** Nama akses latihan yang sedang berlaku (termasuk bonus kelas). */
  aksesAktif?: string[];
}) {
  const tujuan = berjalan
    ? { href: `/latihan/${berjalan.sesiId}`, teks: "Lanjutkan" }
    : tawarkan
      ? kuota.sisa > 0
        ? { href: "/latihan-soal", teks: "Mulai Latihan" }
        : { href: "/latihan/paket", teks: "Lihat Pilihan Lanjut" }
      : kuota.sisa > 0 || aksesAktif.length > 0
        ? { href: "/latihan-soal/subtes", teks: "Mulai Latihan" }
        : { href: "/latihan/paket", teks: "Lihat Pilihan Lanjut" };
  const keterangan = berjalan
    ? `Latihanmu belum selesai: ${berjalan.subtes.nama}, ${berjalan.dijawab} dari ${berjalan.jumlahSoal} dijawab`
    : kuota.sisa === 0
      ? "Jatah latihan gratismu sudah habis."
      : null;

  return (
    <section
      aria-labelledby="kartu-latihan"
      className="flex flex-col gap-4 rounded-[20px] border-[0.8px] border-line bg-white px-5 py-4 sm:px-8 sm:py-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h3
            id="kartu-latihan"
            className="text-lg font-semibold tracking-[-0.02em] text-black sm:text-xl"
          >
            {tawarkan ? "Latihan Soal SNBT" : "Latihan Soal"}
          </h3>
          {tawarkan ? (
            <p className="text-sm text-muted">
              <Link href="/latihan-soal/subtes" className="underline">
                Mulai gratis
              </Link>
              , atau{" "}
              <Link href="/latihan/paket" className="underline">
                buka semua soal
              </Link>
            </p>
          ) : null}
          <p className="text-base font-medium text-primary">{`Sisa ${kuota.sisa} dari ${kuota.batas} latihan`}</p>
          {keterangan ? (
            <p className="text-sm text-muted">{keterangan}</p>
          ) : null}
          {aksesAktif.length > 0 ? (
            <p className="text-sm text-black">
              {`Akses aktif: ${aksesAktif.join(", ")} · `}
              <Link href="/latihan/paket" className="font-semibold text-primary underline">
                Lihat paket
              </Link>
            </p>
          ) : null}
        </div>
        <Link
          href={tujuan.href}
          className={buttonClassName({
            size: "lg",
            className: "w-full shrink-0 sm:w-auto",
          })}
        >
          {tujuan.teks}
        </Link>
      </div>
      <DaftarTagihanMenunggu tagihan={tagihanMenunggu} />
    </section>
  );
}
