import Link from "next/link";
import type { ReactNode } from "react";
import PilihanLatihan from "@/components/latihan/PilihanLatihan";
import Button from "@/components/ui/Button";
import { buttonClassName } from "@/components/ui/buttonClassName";
import LencanaSegera from "@/components/ui/LencanaSegera";
import { fiturTerbuka } from "@/lib/shared/fiturSegera";
import { KUOTA_LATIHAN } from "@/lib/shared/latihan/kuota";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

/**
 * Section ajakan Try Out — PRD Bagian 4.3. CTA mengarah ke /tryout (route
 * internal, lihat app/tryout/page.tsx) BUKAN langsung ke domain partner
 * manapun — copy publik sengaja tidak menyebut nama partner Agensoal.
 * app/tryout/page.tsx meneruskan ke /api/agensoal/sso-redirect (SSO); link di
 * sini tidak perlu diubah walau target akhirnya sudah pindah domain.
 *
 * Saklar Latihan Siswa nyala = dua kartu (latihan + try out); mati = section
 * Try Out saja, persis seperti sebelum ada latihan.
 *
 * Kartu latihan memuat dua pilihan (Coba Gratis, Akses Penuh). Kolom Akses Penuh hanya dirender bila `tawaran` ada:
 * diputuskan server (Penjualan aktif menyala dan ada paket dijual; lihat muatTawaranDaftar), jadi tidak ada di HTML saat mati.
 */
export interface TawaranLanding {
  /** Id paket termurah (tujuan ?produk=) dan harganya dari data. */
  produkId: string;
  hargaMulai: number;
}

export default function TryoutCTA({ tawaran = null, masuk = false }: { tawaran?: TawaranLanding | null; masuk?: boolean }) {
  if (isLatihanSiswaAktif()) return <LatihanDanTryout tawaran={tawaran} masuk={masuk} />;
  return (
    <section className="flex w-full flex-col items-center gap-6 bg-[#F9FAFF] px-5 py-10 text-center sm:gap-8 sm:px-8 sm:py-12 md:px-12 lg:px-[120px] lg:py-16">
      <div className="flex w-[643px] max-w-full flex-col items-center gap-3 sm:gap-5">
        <h2 className="text-lg leading-[1.5] font-semibold tracking-[-0.36px] text-black sm:text-xl">
          Uji Kesiapanmu Lewat <span className="text-[#081EEA]">Try Out</span>
        </h2>
        <p className="text-base leading-[1.5] tracking-[-0.36px] text-[#7E7C7C]">
          Latihan soal dan simulasi ujian sungguhan biar kamu makin percaya diri menghadapi hari-H
        </p>
      </div>

      <div className="flex flex-col items-center gap-3">
        {fiturTerbuka("tryout") ? null : <LencanaSegera />}
        <TombolTryout />
      </div>
    </section>
  );
}

function TombolTryout() {
  return (
    <Link href="/tryout">
      <Button variant="primary" size="lg">
        Mulai Try Out
      </Button>
    </Link>
  );
}

/** Tamu: daftar/login dulu lalu kembali ke paket terpilih; yang sudah login langsung ke sana. */
const hrefAksesPenuh = (produkId: string, masuk: boolean): string => {
  const tujuan = `/latihan/paket?produk=${produkId}`;
  return masuk ? tujuan : `/daftar?returnTo=${encodeURIComponent(tujuan)}`;
};

function LatihanDanTryout({ tawaran, masuk }: { tawaran: TawaranLanding | null; masuk: boolean }) {
  return (
    <section className="flex w-full flex-col items-center gap-6 bg-[#F9FAFF] px-5 py-10 text-center sm:gap-8 sm:px-8 sm:py-12 md:px-12 lg:px-[120px] lg:py-16">
      <div className="flex w-[643px] max-w-full flex-col items-center gap-3 sm:gap-5">
        <h2 className="text-lg leading-[1.5] font-semibold tracking-[-0.36px] text-black sm:text-xl">
          Asah Kemampuanmu Lewat <span className="text-[#081EEA]">Latihan dan Try Out</span>
        </h2>
        <p className="text-base leading-[1.5] tracking-[-0.36px] text-[#7E7C7C]">
          Mulai dari latihan soal gratis, lalu uji kesiapanmu lewat try out.
        </p>
      </div>

      <div
        className={`grid w-full grid-cols-1 gap-4 sm:gap-6 ${
          tawaran ? "max-w-[960px] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "max-w-[760px] sm:grid-cols-2"
        }`}
      >
        {tawaran ? (
          <KartuLatihanSnbt tawaran={tawaran} masuk={masuk} />
        ) : (
          <Kartu
            judul="Latihan Soal SNBT"
            gradasi="linear-gradient(135deg, #0D9488, #38BDF8)"
            lencana={null}
            teks="5 soal per latihan, langsung ada pembahasan. Pilih subtes yang kamu mau."
            tombol={
              <Link href="/latihan/subtes" className={buttonClassName({ size: "lg" })}>
                Coba Latihan
              </Link>
            }
          />
        )}
        <Kartu
          judul="Try Out"
          gradasi="linear-gradient(135deg, #4F46E5, #7C3AED)"
          lencana={fiturTerbuka("tryout") ? null : <LencanaSegera />}
          teks="Simulasi ujian sungguhan biar kamu makin percaya diri menghadapi hari-H."
          tombol={<TombolTryout />}
        />
      </div>
    </section>
  );
}

/** Kartu latihan dengan dua pilihan berdampingan. Bingkai dan banner sama dengan Kartu lain. */
function KartuLatihanSnbt({ tawaran, masuk }: { tawaran: TawaranLanding; masuk: boolean }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white shadow-[1px_2px_4px_0px_rgba(0,0,0,0.1)]">
      <div className="flex min-h-32 flex-col items-start justify-between gap-4 p-4 text-left" style={{ backgroundImage: "linear-gradient(135deg, #0D9488, #38BDF8)" }}>
        <div className="min-h-5" />
        <h3 className="text-xl font-bold text-white sm:text-2xl">Latihan Soal SNBT</h3>
      </div>
      <div className="flex flex-1 flex-col gap-4 p-4 pb-5">
        <p className="text-left text-sm leading-[1.5] text-[#7E7C7C]">5 soal per latihan, langsung ada pembahasan. Pilih subtes yang kamu mau.</p>
        <PilihanLatihan
          batas={KUOTA_LATIHAN.TOTAL}
          gratis={{
            href: "/latihan/subtes",
            catatan: masuk ? null : `${KUOTA_LATIHAN.ANON} latihan bisa dicoba tanpa akun`,
          }}
          akses={{ href: hrefAksesPenuh(tawaran.produkId, masuk), hargaMulai: tawaran.hargaMulai, denganKetentuan: true }}
        />
      </div>
    </article>
  );
}

/** Bentuknya mengikuti kartu program (/program): banner gradasi penuh di atas, isi putih di bawah. */
function Kartu({
  judul,
  gradasi,
  lencana,
  teks,
  tombol,
}: {
  judul: string;
  gradasi: string;
  lencana: ReactNode;
  teks: string;
  tombol: ReactNode;
}) {
  return (
    <article className="flex flex-col overflow-hidden rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white shadow-[1px_2px_4px_0px_rgba(0,0,0,0.1)]">
      <div className="flex min-h-32 flex-col items-start justify-between gap-4 p-4 text-left" style={{ backgroundImage: gradasi }}>
        <div className="min-h-5">{lencana}</div>
        <h3 className="text-xl font-bold text-white sm:text-2xl">{judul}</h3>
      </div>
      <div className="flex flex-1 flex-col items-center justify-between gap-4 p-4 pb-5">
        <p className="text-sm leading-[1.5] text-[#7E7C7C]">{teks}</p>
        {tombol}
      </div>
    </article>
  );
}
