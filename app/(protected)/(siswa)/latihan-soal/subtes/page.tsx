import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import PageTitle from "@/components/dashboard/PageTitle";
import KelasCocok from "@/components/latihan/KelasCocok";
import PilihSubtes from "@/components/latihan/PilihSubtes";
import Terhalang from "@/components/latihan/Terhalang";
import BackLink from "@/components/ui/BackLink";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { muatAksesKartu, muatHalamanPilih, muatSoalBaru } from "@/lib/latihan/halaman";
import { muatKelasCocok, muatTawaranDaftar } from "@/lib/latihan/titikMasuk";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

export const metadata: Metadata = { title: "Coba Gratis | Dimentoring.id" };
// Saklar dibaca per permintaan, bukan dibekukan saat build.
export const dynamic = "force-dynamic";

export default async function LatihanSoalSubtesPage() {
  if (!isLatihanSiswaAktif()) notFound();
  const [kuki, kepala] = await Promise.all([cookies(), headers()]);
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "student") redirect("/latihan/subtes");
  const [data, tawaran, cocok] = await Promise.all([
    muatHalamanPilih(kuki, kepala),
    muatTawaranDaftar(session.role),
    muatKelasCocok(kuki),
  ]);
  const [akses, soalBaru] = data.status === "ok" ? await Promise.all([muatAksesKartu(kuki, data.subtes), muatSoalBaru(kuki)]) : [{}, {}];

  return (
    <>
      <PageTitle value="Latihan Soal" />
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-8 p-4 sm:p-6 lg:p-10">
        <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4">
          <BackLink href="/latihan-soal">Latihan Soal</BackLink>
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
              dashboard={{ subtesPernah: data.subtesPernah, akses }}
              tampilPaket={tawaran.tampilPaket}
              soalBaru={soalBaru}
            />
          ) : (
            <Terhalang status={data.status} />
          )}
        </div>
        <KelasCocok {...cocok} />
      </div>
    </>
  );
}
