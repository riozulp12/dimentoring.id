import Link from "next/link";
import type { ReactNode, SVGProps } from "react";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getNavbarProps } from "@/lib/dashboard/getNavbarProps";
import {
  getKelasDetailPublic,
  getKelasLainDiProgram,
  idKelasDiikuti,
  getMateriPublicByKelasId,
  type KelasMentorInfo,
  type MateriPublicItem,
} from "@/lib/dashboard/getProgramData";
import { PROGRAM_KATEGORI_SLUG } from "@/lib/shared/kelasLabels";
import PopupCampaign from "@/components/landing/PopupCampaign";
import Navbar from "@/components/ui/Navbar";
import Footer from "@/components/sections/Footer";
import KelasDaftarButton from "@/components/program/KelasDaftarButton";
import SaranKelasSection from "@/components/program/SaranKelasSection";
import BackLink from "@/components/ui/BackLink";
import { buttonClassName } from "@/components/ui/buttonClassName";
import { getKelasSubtesOptions, isKelasSudahLunas } from "@/lib/payment/getKelasForCheckout";
import { hrefKelasDimiliki } from "@/lib/shared/kelasHref";
import { hrefLoginKembali } from "@/lib/shared/saranProdukAssessment";
import Avatar from "@/components/ui/Avatar";
import KelasCardVisual from "@/components/ui/KelasCardVisual";
import DetailKelasHeader from "@/components/program/DetailKelasHeader";
import BadgeKapasitas from "@/components/ui/BadgeKapasitas";
import HargaMulaiDari, { DenganCoret } from "@/components/program/HargaMulaiDari";
import { ringkasanHargaKartu } from "@/lib/shared/kartuHargaMulai";
import { sesiPilihanAktif } from "@/lib/shared/sesiPilihanFlag";
import PetaMateri, { silabusCocok } from "@/components/program/PetaMateri";
import HargaCoret from "@/components/ui/HargaCoret";
import { hargaCoretTampil } from "@/lib/shared/hargaCoret";
import { namaSubtesKelas, namaSubtesPetaMateri } from "@/lib/silabus/subtesPaket";

/** Detail publik 1 kelas (PRD 7.5.4) — TIGA card independen (masing-masing
 * border+shadow+padding sendiri, dipisah gap yang jelas, bukan satu card besar
 * dibagi kolom): Card 1 banner (KelasCardVisual full-bleed), Card 2 info kelas
 * (kiri, lebih lebar) + Card 3 sidebar Materi (kanan, lebih sempit) berdampingan
 * di desktop dan bertumpuk di mobile, lalu tombol "Daftar Sekarang" full-width
 * TERPISAH di luar ketiga card. Tujuan tombol ditentukan components/program/
 * KelasDaftarButton.tsx (aturan di lib/shared/kelasDaftarTarget.ts, SAMA dengan
 * card /program). List Mentor & Materi dibatasi gradient
 * putih untuk visitor belum login (teaser), tampil penuh begitu sudah login
 * (role apa pun). */

function formatRupiah(value: number): string {
  return `Rp${Math.round(value).toLocaleString("id-ID")}`;
}

function DocumentIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <path d="M14 3v4h4" />
      <line x1="8.5" y1="12" x2="15.5" y2="12" />
      <line x1="8.5" y1="15.5" x2="15.5" y2="15.5" />
    </svg>
  );
}

/** Teaser gated: batasi tinggi + tutup pakai rectangle gradient putih
 * (100% -> 0%) buat visitor belum login, ajak login untuk lihat semua. */
function GatedTeaser({ isGated, loginHref, children }: { isGated: boolean; loginHref: string; children: ReactNode }) {
  if (!isGated) return <>{children}</>;
  return (
    <div className="relative max-h-[210px] overflow-hidden">
      {children}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-white to-white/0" />
      <div className="absolute inset-x-0 bottom-0 flex justify-center pb-1">
        <Link href={loginHref} className="pointer-events-auto text-sm font-medium text-[#081EEA] hover:underline">
          Login untuk lihat semua
        </Link>
      </div>
    </div>
  );
}

function MentorListItem({ mentor }: { mentor: KelasMentorInfo }) {
  return (
    <div className="flex items-center gap-3">
      <Avatar avatarUrl={mentor.avatarUrl} nama={mentor.nama} size="md" />
      <div className="flex min-w-0 flex-col">
        <p className="truncate text-sm font-medium text-black">{mentor.nama}</p>
        {mentor.asalPtn ? <p className="truncate text-xs text-[#7E7C7C]">{mentor.asalPtn}</p> : null}
      </div>
    </div>
  );
}

const LABEL_JENIS_MATERI: Record<MateriPublicItem["tipe"], string> = { video: "Video", dokumen: "Dokumen", rangkuman_teks: "Rangkuman" };

function MateriListItem({ item }: { item: MateriPublicItem }) {
  return (
    <div className="flex items-start gap-3 rounded-[14px] border-[0.8px] border-[#E3E3E3] bg-white px-3 py-2.5">
      <DocumentIcon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-[#081EEA]" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="line-clamp-1 text-sm font-medium text-black">{item.judul}</p>
        <p className="text-xs text-[#7E7C7C]">{LABEL_JENIS_MATERI[item.tipe]}</p>
      </div>
    </div>
  );
}

export default async function KelasDetailPublicPage({ params }: { params: Promise<{ kelasId: string }> }) {
  const { kelasId } = await params;
  // Saran "Kelas lain di program ini" ikut satu gelombang dengan data halaman (tidak menambah kedalaman kueri).
  const [kelas, materi, kelasLain] = await Promise.all([
    getKelasDetailPublic(kelasId),
    getMateriPublicByKelasId(kelasId),
    getKelasLainDiProgram(kelasId),
  ]);
  // Kelas yang disembunyikan dari katalog (kelas.tampil_di_katalog = false)
  // tidak punya halaman publik — siswa terdaftar tetap mengaksesnya lewat
  // /kelas/[id] (app/(protected)/(siswa)/kelas/[kelasId]/page.tsx).
  if (!kelas || !kelas.tampilDiKatalog) notFound();

  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  // Kelas yang sudah diikuti pengunjung tidak disarankan; gagal baca = tanpa saran.
  const diikuti = session && kelasLain.length > 0 ? await idKelasDiikuti(session.userId) : new Set<string>();
  const saran = diikuti ? kelasLain.filter((k) => !diikuti.has(k.id)) : [];
  const navbarProps = await getNavbarProps(session);
  const isLoggedIn = Boolean(session);
  // Tamu yang login dari teaser kembali ke halaman ini (returnTo divalidasi
  // safeInternalPath di hrefLoginKembali & di halaman login).
  const loginHref = hrefLoginKembali(`/program/kelas/${kelas.id}`);
  // Siswa yang sudah lunas tidak ditawari membeli ulang: tombol diganti
  // "Buka Kelas" ke halaman kelas siswa.
  const sudahLunas = session?.role === "student" ? await isKelasSudahLunas(session.userId, kelas.id) : false;
  // Harga "Mulai dari" (private online, saklar hidup) — helper & komponen yang SAMA dengan kartu kelas.
  const mulaiDari = ringkasanHargaKartu({
    aktif: sesiPilihanAktif(),
    tipeKelas: kelas.tipeKelas,
    modeKelas: kelas.modePembelajaran,
    harga: kelas.harga,
    hargaSetelahDiskon: kelas.hargaSetelahDiskon,
    jumlahSesi: kelas.jumlahSesi,
    hargaCoret: kelas.hargaCoret,
  });
  const coret = hargaCoretTampil({
    hargaCoret: kelas.hargaCoret,
    mulaiDari: false,
    tipeKelas: kelas.tipeKelas,
    modeKelas: kelas.modePembelajaran,
    harga: kelas.harga,
    hargaSetelahDiskon: kelas.hargaSetelahDiskon,
    jumlahSesi: kelas.jumlahSesi,
  });

  // Peta Materi (silabus SNBT, saklar SILABUS_SNBT_AKTIF) mengisi kotak "Materi" bila ada subtes yang cocok.
  // Semua subtes kelas (sumber & urutan SAMA dengan "Pilih Subtes" di checkout): dipakai chip header dan Peta Materi.
  const pool = await getKelasSubtesOptions(kelas.id);
  const chipSubtes = namaSubtesKelas(pool, kelas.subtesNama);
  const namaSubtesPeta = namaSubtesPetaMateri({
    modePembelajaran: kelas.modePembelajaran,
    subtesNama: kelas.subtesNama,
    pool,
  });
  const adaPetaMateri = silabusCocok(namaSubtesPeta, kelas.programKategori).length > 0;

  return (
    <div className="flex w-full flex-col">
      <Navbar {...navbarProps} activeItem="program" />
      <PopupCampaign />
      <main className="mx-auto w-full max-w-[1040px] flex-1 px-5 py-10 sm:px-8 sm:py-12 md:px-12 lg:px-0 lg:py-16">
        <BackLink href={`/program/${PROGRAM_KATEGORI_SLUG[kelas.programKategori]}`}>{kelas.programKategoriLabel}</BackLink>

        <div className="flex flex-col gap-5 sm:gap-6">
          {/* CARD 1 — Banner, full-bleed, tanpa padding tambahan */}
          <div className="overflow-hidden rounded-[20px] border-[0.8px] border-[#E3E3E3] shadow-[1px_2px_8px_0px_rgba(0,0,0,0.1)]">
            <KelasCardVisual
              namaKelas={kelas.nama}
              index={0}
              diskonAktif={kelas.diskonAktif}
              kapasitasInfo={kelas.kapasitasInfo}
              programKategori={kelas.programKategori}
              tingkatKelas={kelas.tingkatKelas}
              subtesNama={kelas.subtesNama}
              size="banner"
            />
          </div>

          <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-[2fr_1fr]">
            {/* CARD 2 — Info Kelas */}
            <div className="flex flex-col gap-5 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white p-5 shadow-[1px_2px_8px_0px_rgba(0,0,0,0.1)] sm:p-8">
              {/* Harga setelah diskon jadi fokus utama (bold, besar) kalau kelas.diskon_persen > 0; harga asli dicoret di
                  atasnya. Tanpa diskon: tampilan lama. Private online + saklar hidup: HargaMulaiDari (sama dengan kartu). */}
              <DetailKelasHeader
                nama={kelas.nama}
                modePembelajaran={kelas.modePembelajaran}
                tipeKelasLabel={kelas.tipeKelasLabel}
                subtesNama={chipSubtes}
                tingkatKelasLabel={kelas.tingkatKelasLabel}
                hargaSlot={
                  mulaiDari ? (
                  <HargaMulaiDari ringkasan={mulaiDari} harga={kelas.harga} diskonAktif={kelas.diskonPersen > 0} varian="detail" />
                ) : kelas.diskonPersen > 0 ? (
                  <div className="flex shrink-0 flex-col sm:items-end">
                    <HargaCoret teks={formatRupiah(coret ?? kelas.harga)} />
                    <span className="text-2xl font-bold whitespace-nowrap text-[#DC2626] sm:text-3xl">
                      {formatRupiah(kelas.hargaSetelahDiskon)}
                    </span>
                  </div>
                ) : (
                  <DenganCoret coret={coret === null ? null : formatRupiah(coret)}>
                    <p className="text-xl font-semibold whitespace-nowrap text-[#081EEA] sm:text-2xl">
                      {formatRupiah(kelas.harga)}
                    </p>
                  </DenganCoret>
                )
                }
              />

              {kelas.deskripsi ? (
                <div className="flex flex-col gap-1.5 border-t border-[#E3E3E3] pt-5">
                  <p className="text-sm text-[#7E7C7C]">Deskripsi</p>
                  <p className="whitespace-pre-wrap text-base text-black">{kelas.deskripsi}</p>
                </div>
              ) : null}

              {kelas.mentors.length > 0 ? (
                <div className="flex flex-col gap-3 border-t border-[#E3E3E3] pt-5">
                  <p className="text-sm text-[#7E7C7C]">Mentor Kelas Ini</p>
                  <GatedTeaser isGated={!isLoggedIn} loginHref={loginHref}>
                    <div className="flex flex-col gap-3">
                      {kelas.mentors.map((mentor) => (
                        <MentorListItem key={mentor.nama} mentor={mentor} />
                      ))}
                    </div>
                  </GatedTeaser>
                </div>
              ) : null}
            </div>

            {/* CARD 3 — Materi */}
            <div className="flex flex-col gap-3 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white p-5 shadow-[1px_2px_8px_0px_rgba(0,0,0,0.1)] sm:p-8">
              <p className="text-sm text-[#7E7C7C]">Materi</p>
              {adaPetaMateri ? (
                <PetaMateri
                  subtesNama={namaSubtesPeta}
                  programKategori={kelas.programKategori}
                  tipeKelas={kelas.tipeKelas}
                  modePembelajaran={kelas.modePembelajaran}
                  dalamKotakMateri
                />
              ) : null}
              {materi.length === 0 ? (
                adaPetaMateri ? null : <p className="text-sm text-[#7E7C7C]">Materi untuk kelas ini akan segera tersedia.</p>
              ) : (
                <GatedTeaser isGated={!isLoggedIn} loginHref={loginHref}>
                  <div className="flex flex-col gap-2">
                    {materi.map((item) => (
                      <MateriListItem key={item.id} item={item} />
                    ))}
                  </div>
                </GatedTeaser>
              )}
            </div>
          </div>

          {/* Tombol Daftar Sekarang — full-width, terpisah dari ketiga card */}
          <div className="flex flex-col gap-2">
            {/* Aturan tujuan tombol (penuh / link pendaftaran / login / checkout /
                role lain / pengaman NEXT_PUBLIC_CHECKOUT_INTERNAL_READY) SAMA PERSIS
                dengan card /program — lihat lib/shared/kelasDaftarTarget.ts. */}
            {sudahLunas ? (
              <>
                <Link href={hrefKelasDimiliki(kelas.id)} className={buttonClassName({ variant: "primary", size: "lg", className: "w-full" })}>
                  Buka Kelas
                </Link>
                <p className="text-center text-sm text-[#7E7C7C]">Kamu sudah terdaftar di kelas ini.</p>
              </>
            ) : (
              <>
                <BadgeKapasitas info={kelas.kapasitasInfo} className="self-center" />
                <KelasDaftarButton
                  kelasId={kelas.id}
                  penuh={kelas.kapasitasInfo.penuh}
                  ditutup={kelas.kapasitasInfo.ditutup === true}
                  sessionRole={session?.role ?? null}
                  linkLynkid={kelas.linkLynkid}
                  variant="detail"
                  judulTanyaAdmin={kelas.nama}
                />
              </>
            )}
          </div>

          {/* Kelas lain di program yang sama (hanya katalog, bukan kelas ini); kosong = tidak dirender */}
          <SaranKelasSection items={saran} />
        </div>
      </main>
      <Footer />
    </div>
  );
}
