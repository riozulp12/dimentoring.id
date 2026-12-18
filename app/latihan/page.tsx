import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { JARAK_HALAMAN_NAVBAR } from "@/components/latihan/jarakHalaman";
import LangkahSatu from "@/components/latihan/LangkahSatu";
import Terhalang from "@/components/latihan/Terhalang";
import Footer from "@/components/sections/Footer";
import Navbar from "@/components/ui/Navbar";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getNavbarProps } from "@/lib/dashboard/getNavbarProps";
import { muatHalamanPilih } from "@/lib/latihan/halaman";
import { muatKartuAksesPenuh } from "@/lib/latihan/titikMasuk";
import { progresAksesBeli } from "@/lib/shared/latihan/aksesSaya";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

export const metadata: Metadata = { title: "Latihan Soal | Dimentoring.id" };
// Saklar dibaca per permintaan, bukan dibekukan saat build.
export const dynamic = "force-dynamic";

export default async function LatihanPage() {
  if (!isLatihanSiswaAktif()) notFound();
  const [kuki, kepala] = await Promise.all([cookies(), headers()]);
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  // Halaman ini untuk tamu (dan mentor/admin); siswa login memakai versi bersidebar.
  if (session?.role === "student") redirect("/latihan-soal");
  const [navbarProps, data, akses] = await Promise.all([getNavbarProps(session), muatHalamanPilih(kuki, kepala), muatKartuAksesPenuh(session)]);

  return (
    <div className="flex w-full flex-col">
      <Navbar {...navbarProps} />
      <main className={`mx-auto flex min-h-[60vh] w-full max-w-[720px] flex-col gap-4 px-4 sm:px-6 ${JARAK_HALAMAN_NAVBAR}`}>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-black">Latihan Soal</h1>
          <p className="text-base text-muted">Pilih cara latihanmu.</p>
        </div>
        {data.status === "ok" ? (
          <LangkahSatu
            kuota={data.kuota}
            berjalan={data.berjalan}
            perluKlaim={data.perluKlaim}
            perluVerifikasi={data.perluVerifikasi}
            // Tamu (belum masuk): tanpa progres.
            soalGratis={session ? data.soalGratis : null}
            akses={
              akses && {
                bolehPaket: akses.bolehPaket,
                hargaMulai: akses.hargaMulai,
                progres: akses.milik && progresAksesBeli(data.subtes, akses.milik, data.dikerjakan),
              }
            }
            hrefGratis="/latihan/subtes"
          />
        ) : (
          <Terhalang status={data.status} />
        )}
      </main>
      <Footer />
    </div>
  );
}
