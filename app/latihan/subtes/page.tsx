import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { JARAK_HALAMAN_NAVBAR } from "@/components/latihan/jarakHalaman";
import KelasCocok from "@/components/latihan/KelasCocok";
import PilihSubtes from "@/components/latihan/PilihSubtes";
import Terhalang from "@/components/latihan/Terhalang";
import Footer from "@/components/sections/Footer";
import BackLink from "@/components/ui/BackLink";
import Navbar from "@/components/ui/Navbar";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getNavbarProps } from "@/lib/dashboard/getNavbarProps";
import { muatHalamanPilih, muatSoalBaru } from "@/lib/latihan/halaman";
import { muatKelasCocok } from "@/lib/latihan/titikMasuk";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

export const metadata: Metadata = { title: "Coba Gratis | Dimentoring.id" };
// Saklar dibaca per permintaan, bukan dibekukan saat build.
export const dynamic = "force-dynamic";

export default async function LatihanSubtesPage() {
  if (!isLatihanSiswaAktif()) notFound();
  const [kuki, kepala] = await Promise.all([cookies(), headers()]);
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  // Halaman ini untuk tamu (dan mentor/admin); siswa login memakai versi bersidebar.
  if (session?.role === "student") redirect("/latihan-soal/subtes");
  const [navbarProps, data, cocok] = await Promise.all([getNavbarProps(session), muatHalamanPilih(kuki, kepala), muatKelasCocok(kuki)]);
  const soalBaru = data.status === "ok" ? await muatSoalBaru(kuki) : {};

  return (
    <div className="flex w-full flex-col">
      <Navbar {...navbarProps} />
      <main className={`mx-auto flex min-h-[60vh] w-full max-w-[1100px] flex-col gap-8 px-4 sm:px-6 ${JARAK_HALAMAN_NAVBAR}`}>
        <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
          <div className="flex flex-col gap-1">
            <BackLink href="/latihan">Latihan Soal</BackLink>
            <h1 className="text-2xl font-bold text-black">Coba Gratis</h1>
            <p className="text-base text-muted">Pilih satu subtes. Tiap latihan berisi 5 soal, lengkap dengan pembahasan.</p>
          </div>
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
              soalBaru={soalBaru}
            />
          ) : (
            <Terhalang status={data.status} />
          )}
        </div>
        <KelasCocok {...cocok} />
      </main>
      <Footer />
    </div>
  );
}
