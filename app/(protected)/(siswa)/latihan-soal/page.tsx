import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import PageTitle from "@/components/dashboard/PageTitle";
import LangkahSatu from "@/components/latihan/LangkahSatu";
import RiwayatSingkat from "@/components/latihan/RiwayatSingkat";
import Terhalang from "@/components/latihan/Terhalang";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { muatAksesKartu, muatHalamanPilih, muatRiwayatSingkat } from "@/lib/latihan/halaman";
import { muatKartuAksesPenuh } from "@/lib/latihan/titikMasuk";
import { progresAksesBeli } from "@/lib/shared/latihan/aksesSaya";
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
  const riwayat = data.status === "ok" ? await muatRiwayatSingkat(kuki, data.berjalan, data.mulaiBerjalan) : { item: [], adaSelesai: false };

  return (
    <>
      <PageTitle value="Latihan Soal" />
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4 p-4 sm:p-6 lg:p-10">
        {data.status === "ok" ? (
          <>
            <LangkahSatu
              kuota={data.kuota}
              berjalan={data.berjalan}
              perluKlaim={data.perluKlaim}
              perluVerifikasi={data.perluVerifikasi}
              soalGratis={data.soalGratis}
              bonus={data.subtes.flatMap((x) => {
                const b = akses[x.id]?.bonus;
                return b ? [{ nama: x.nama, terpakai: b.kuota - b.sisa, kuota: b.kuota }] : [];
              })}
              semuaTerbuka={semuaSubtesTerbuka(data.subtes, akses)}
              akses={
                kartuAkses && {
                  bolehPaket: kartuAkses.bolehPaket,
                  hargaMulai: kartuAkses.hargaMulai,
                  progres: kartuAkses.milik && progresAksesBeli(data.subtes, kartuAkses.milik, data.dikerjakan),
                }
              }
              hrefGratis="/latihan-soal/subtes"
            />
            <RiwayatSingkat {...riwayat} />
          </>
        ) : (
          <Terhalang status={data.status} />
        )}
      </div>
    </>
  );
}
