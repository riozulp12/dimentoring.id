import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import PageTitle from "@/components/dashboard/PageTitle";
import PilihSubtes from "@/components/latihan/PilihSubtes";
import RiwayatLatihan from "@/components/latihan/RiwayatLatihan";
import Terhalang from "@/components/latihan/Terhalang";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { muatHalamanDashboard } from "@/lib/latihan/halaman";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

export const metadata: Metadata = { title: "Latihan Soal | Dimentoring.id" };
// Saklar dibaca per permintaan, bukan dibekukan saat build.
export const dynamic = "force-dynamic";

export default async function LatihanSoalPage({ searchParams }: { searchParams: Promise<{ hal?: string }> }) {
  if (!isLatihanSiswaAktif()) notFound();
  const [{ hal }, kuki, kepala] = await Promise.all([searchParams, cookies(), headers()]);
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "student") redirect("/latihan");
  const data = await muatHalamanDashboard(kuki, kepala, hal);

  return (
    <>
      <PageTitle value="Latihan Soal" />
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4 p-4 sm:p-6 lg:p-10">
        {data.status === "ok" ? (
          <PilihSubtes
            subtes={data.subtes}
            kuota={data.kuota}
            siswa={data.siswa}
            perluKlaim={data.perluKlaim}
            berjalan={data.berjalan}
            adaJawaban={data.adaJawaban}
            perluVerifikasi={data.perluVerifikasi}
            perluCaptcha={data.perluCaptcha}
            dashboard={{
              subtesPernah: data.subtesPernah,
              riwayat: data.riwayat ? <RiwayatLatihan {...data.riwayat} /> : null,
            }}
          />
        ) : (
          <Terhalang status={data.status} />
        )}
      </div>
    </>
  );
}
