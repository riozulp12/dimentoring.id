import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import LatihanSesi from "@/components/latihan/LatihanSesi";
import Terhalang from "@/components/latihan/Terhalang";
import BackLink from "@/components/ui/BackLink";
import { TAUTAN_WA } from "@/lib/email/layoutEmail";
import { muatHalamanSesi } from "@/lib/latihan/halaman";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

export const metadata: Metadata = { title: "Latihan Soal | Dimentoring.id", robots: { index: false } };
// Saklar dibaca per permintaan, bukan dibekukan saat build.
export const dynamic = "force-dynamic";

export default async function LatihanSesiPage({
  params,
  searchParams,
}: {
  params: Promise<{ sesiId: string }>;
  /** `stok=menipis` hanya memunculkan pesan di rekap; tidak memengaruhi soal maupun jatah. */
  searchParams: Promise<{ stok?: string }>;
}) {
  if (!isLatihanSiswaAktif()) notFound();
  const [{ sesiId }, { stok }, kuki, kepala] = await Promise.all([params, searchParams, cookies(), headers()]);
  const data = await muatHalamanSesi(kuki, kepala, sesiId);
  if (data.status === "tidak_ada") notFound();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col px-4 py-10 sm:px-6 sm:py-12 lg:py-16">
      <BackLink href="/latihan">Pilih subtes</BackLink>
      {data.status === "ok" ? (
        <LatihanSesi
          key={data.sesi.sesiId}
          sesi={data.sesi}
          stokMenipis={stok === "menipis"}
          tautanKonsultasi={`${TAUTAN_WA}?text=${encodeURIComponent(
            `Halo Dimentoring, saya habis latihan ${data.sesi.subtes.nama} dan mau konsultasi.`,
          )}`}
        />
      ) : (
        <Terhalang status={data.status} />
      )}
    </main>
  );
}
