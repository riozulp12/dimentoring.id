import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import AksesSaya from "@/components/latihan/AksesSaya";
import { JARAK_HALAMAN_NAVBAR } from "@/components/latihan/jarakHalaman";
import KelasCocok from "@/components/latihan/KelasCocok";
import KatalogPaketView, { type PeranKatalog } from "@/components/latihan/KatalogPaket";
import Footer from "@/components/sections/Footer";
import BackLink from "@/components/ui/BackLink";
import { buttonClassName } from "@/components/ui/buttonClassName";
import Navbar from "@/components/ui/Navbar";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getNavbarProps } from "@/lib/dashboard/getNavbarProps";
import { TAUTAN_WA } from "@/lib/email/layoutEmail";
import { getKatalogPaket } from "@/lib/latihan/katalogPaket";
import { muatAksesSaya, muatKelasCocok } from "@/lib/latihan/titikMasuk";
import { getTagihanMenunggu } from "@/lib/payment/tagihanSiswa";
import { produkSorot } from "@/lib/shared/latihan/titikMasuk";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

export const metadata: Metadata = { title: "Lanjut Belajar | Dimentoring.id" };
// Saklar dibaca per permintaan, bukan dibekukan saat build.
export const dynamic = "force-dynamic";

// Tanpa tabel minat khusus (/api/leads terikat hasil Assessment): minat dicatat lewat WhatsApp.
const TAUTAN_MINAT = `${TAUTAN_WA}?text=${encodeURIComponent(
  "Halo Dimentoring, saya berminat dengan Akses Penuh Latihan Soal. Kabari saya kalau sudah ada, ya.",
)}`;

export default async function LatihanPaketPage({ searchParams }: { searchParams: Promise<{ produk?: string | string[] }> }) {
  if (!isLatihanSiswaAktif()) notFound();
  const { produk } = await searchParams;
  const kuki = await cookies();
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  const [navbarProps, cocok, katalog, tagihan, akses] = await Promise.all([
    getNavbarProps(session),
    muatKelasCocok(kuki),
    getKatalogPaket(session?.userId ?? null),
    // Per siswa, tidak lewat cache bersama. Galat baca = tanpa tagihan (kartu tampil seperti biasa).
    session && (session.role === "student" || session.role === "admin") ? getTagihanMenunggu(session.userId) : Promise.resolve(null),
    session ? muatAksesSaya(session.userId) : Promise.resolve([]),
  ]);
  const peran: PeranKatalog = !session ? "tamu" : session.role === "student" ? "siswa" : session.role === "admin" ? "admin" : "lain";
  const adaPaket = katalog !== "gagal" && katalog.reguler.length + katalog.hots.length > 0;
  // ?produk=<uuid>: hanya menyorot kartu; tidak membuka dialog dan tidak memproses pembelian.
  const sorot = produkSorot(produk, katalog === "gagal" ? [] : [...katalog.reguler, ...katalog.hots]);

  return (
    <div className="flex w-full flex-col">
      <Navbar {...navbarProps} />
      <main className={`mx-auto flex min-h-[60vh] w-full max-w-[1100px] flex-col gap-8 px-4 sm:px-6 ${JARAK_HALAMAN_NAVBAR}`}>
        <div className="flex flex-col">
          <BackLink href={session?.role === "student" ? "/latihan-soal" : "/latihan"}>Latihan Soal</BackLink>
          <h1 className="text-2xl font-bold text-black">Lanjut belajar bareng Dimentoring</h1>
          <p className="text-base text-muted">Pilih akses penuh untuk membuka semua soal per subtes, tanpa kuota.</p>
        </div>

        {akses === "gagal" ? (
          <p role="alert" className="text-sm text-danger">
            Gagal memuat aksesmu. Coba muat ulang halaman ini.
          </p>
        ) : (
          <AksesSaya akses={akses} hrefSubtes={session?.role === "student" ? "/latihan-soal/subtes" : "/latihan/subtes"} />
        )}

        {adaPaket ? (
          <KatalogPaketView katalog={katalog} peran={peran} sorot={sorot} tagihan={(tagihan ?? []).filter((t) => !t.kedaluwarsa)} />
        ) : akses !== "gagal" && akses.length > 0 ? null : (
          <section className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-5">
            <h2 className="text-lg font-semibold text-black">Akses Penuh Latihan Soal segera hadir</h2>
            <p className="text-sm text-black">Tertarik? Kirim pesan ke kami supaya kamu dikabari lebih dulu.</p>
            <a
              href={TAUTAN_MINAT}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClassName({ size: "lg", className: "w-full sm:w-fit" })}
            >
              Saya berminat
            </a>
          </section>
        )}

        <KelasCocok {...cocok} sessionRole={session?.role ?? null} />
      </main>
      <Footer />
    </div>
  );
}
