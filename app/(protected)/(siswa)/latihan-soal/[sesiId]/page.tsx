import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import PageTitle from "@/components/dashboard/PageTitle";
import Terhalang from "@/components/latihan/Terhalang";
import TinjauanSoal from "@/components/latihan/TinjauanSoal";
import BackLink from "@/components/ui/BackLink";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { muatRiwayatSesi } from "@/lib/latihan/halaman";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

export const metadata: Metadata = { title: "Riwayat Latihan | Dimentoring.id" };
// Saklar dibaca per permintaan, bukan dibekukan saat build.
export const dynamic = "force-dynamic";

export default async function RiwayatSesiPage({ params }: { params: Promise<{ sesiId: string }> }) {
  if (!isLatihanSiswaAktif()) notFound();
  const [{ sesiId }, kuki, kepala] = await Promise.all([params, cookies(), headers()]);
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "student") redirect("/latihan");
  const data = await muatRiwayatSesi(kuki, kepala, sesiId);
  if (data.status === "tidak_ada") notFound();

  return (
    <>
      <PageTitle value="Latihan Soal" />
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 p-4 sm:p-6 lg:p-10">
        <BackLink href="/latihan-soal/riwayat">Riwayat</BackLink>
        {data.status === "ok" ? (
          <>
            <div className="flex flex-col gap-1">
              <h1 className="text-xl font-bold text-black">{data.subtesNama}</h1>
              <p className="text-sm text-muted">
                {`${data.dijawab.filter((s) => s.hasil?.benar).length} benar dari ${data.jumlahSoal} soal`}
                {data.belumDijawab > 0 ? `, ${data.belumDijawab} belum dijawab` : ""}
              </p>
            </div>
            {data.berjalan ? (
              <Link href={`/latihan/${data.sesiId}`} className={buttonClassName({ size: "lg", className: "w-full sm:w-fit" })}>
                Lanjutkan
              </Link>
            ) : null}
            <TinjauanSoal soal={data.dijawab} />
          </>
        ) : (
          <Terhalang status={data.status} />
        )}
      </div>
    </>
  );
}
