import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { JARAK_HALAMAN_NAVBAR } from "@/components/latihan/jarakHalaman";
import PilihSubtes from "@/components/latihan/PilihSubtes";
import Terhalang from "@/components/latihan/Terhalang";
import Footer from "@/components/sections/Footer";
import Navbar from "@/components/ui/Navbar";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getNavbarProps } from "@/lib/dashboard/getNavbarProps";
import { muatHalamanPilih } from "@/lib/latihan/halaman";
import { muatTawaranDaftar } from "@/lib/latihan/titikMasuk";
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
  // Tawaran Akses Penuh hanya untuk admin di halaman ini (siswa memakai versi bersidebar); tamu tidak melihatnya.
  const [navbarProps, data, tawaran] = await Promise.all([
    getNavbarProps(session),
    muatHalamanPilih(kuki, kepala),
    session?.role === "admin" ? muatTawaranDaftar("admin") : Promise.resolve({ tampilPaket: false, hargaMulai: null }),
  ]);

  return (
    <div className="flex w-full flex-col">
      <Navbar {...navbarProps} />
      <main className={`mx-auto flex min-h-[60vh] w-full max-w-[720px] flex-col gap-4 px-4 sm:px-6 ${JARAK_HALAMAN_NAVBAR}`}>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-black">Latihan Soal</h1>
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
            tampilPaket={tawaran.tampilPaket}
            hargaMulai={tawaran.hargaMulai}
          />
        ) : (
          <Terhalang status={data.status} />
        )}
      </main>
      <Footer />
    </div>
  );
}
