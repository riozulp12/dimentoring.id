import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import PageTitle from "@/components/dashboard/PageTitle";
import { RiwayatIcon } from "@/components/dashboard/sidebarIcons";
import LangkahSatu from "@/components/latihan/LangkahSatu";
import Terhalang from "@/components/latihan/Terhalang";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { muatAksesKartu, muatHalamanPilih } from "@/lib/latihan/halaman";
import { muatKartuAksesPenuh } from "@/lib/latihan/titikMasuk";
import { semuaSubtesTerbuka } from "@/lib/shared/latihan/klien";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

export const metadata: Metadata = { title: "Latihan Soal | Dimentoring.id" };
// Saklar dibaca per permintaan, bukan dibekukan saat build.
export const dynamic = "force-dynamic";

export default async function LatihanSoalPage() {
  if (!isLatihanSiswaAktif()) notFound();
  const [kuki, kepala] = await Promise.all([cookies(), headers()]);
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "student") redirect("/latihan");
  const [data, kartuAkses] = await Promise.all([muatHalamanPilih(kuki, kepala), muatKartuAksesPenuh(session)]);
  const akses = data.status === "ok" ? await muatAksesKartu(kuki, data.subtes) : {};

  return (
    <>
      <PageTitle value="Latihan Soal" />
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4 p-4 sm:p-6 lg:p-10">
        {/* Judul halaman ada di bilah Header; tombolnya tepat di bawah, kanan atas. */}
        <div className="flex justify-end">
          <Link href="/latihan-soal/riwayat" className={buttonClassName({ variant: "secondary", className: "gap-2" })}>
            <RiwayatIcon className="size-5" />
            Riwayat
          </Link>
        </div>
        {data.status === "ok" ? (
          <LangkahSatu
            kuota={data.kuota}
            berjalan={data.berjalan}
            perluKlaim={data.perluKlaim}
            perluVerifikasi={data.perluVerifikasi}
            semuaTerbuka={semuaSubtesTerbuka(data.subtes, akses)}
            akses={kartuAkses}
            hrefGratis="/latihan-soal/subtes"
          />
        ) : (
          <Terhalang status={data.status} />
        )}
      </div>
    </>
  );
}
