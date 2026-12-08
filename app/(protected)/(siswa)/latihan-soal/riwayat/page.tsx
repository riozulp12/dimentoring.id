import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import PageTitle from "@/components/dashboard/PageTitle";
import RiwayatLatihan from "@/components/latihan/RiwayatLatihan";
import Terhalang from "@/components/latihan/Terhalang";
import BackLink from "@/components/ui/BackLink";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { muatHalamanRiwayat } from "@/lib/latihan/halaman";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

export const metadata: Metadata = { title: "Riwayat Latihan | Dimentoring.id" };
// Saklar dibaca per permintaan, bukan dibekukan saat build.
export const dynamic = "force-dynamic";

export default async function RiwayatPage({ searchParams }: { searchParams: Promise<{ hal?: string }> }) {
  if (!isLatihanSiswaAktif()) notFound();
  const [{ hal }, kuki, kepala] = await Promise.all([searchParams, cookies(), headers()]);
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "student") redirect("/latihan");
  const data = await muatHalamanRiwayat(kuki, kepala, hal);
  if (data.status === "tidak_ada") notFound();

  return (
    <>
      <PageTitle value="Riwayat" />
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 p-4 sm:p-6 lg:p-10">
        <BackLink href="/latihan-soal">Latihan Soal</BackLink>
        {data.status === "ok" ? <RiwayatLatihan {...data} /> : <Terhalang status={data.status} />}
      </div>
    </>
  );
}
