"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import LencanaSegera from "@/components/ui/LencanaSegera";
import { CtaDaftar, DaftarKelas } from "./CtaHasil";
import LatihanLebihLengkap from "@/components/latihan/LatihanLebihLengkap";
import { TautanLihatSemua } from "@/components/program/KepalaRekomendasi";
import type { KartuRekomendasi } from "@/lib/shared/kartuRekomendasi";
import type { LatihanLengkap } from "@/lib/shared/latihan/titikMasuk";
import { BingkaiHasil, BingkaiPilihan, labelColorClass } from "./KartuHasil";
import LeadCaptureCard from "./LeadCaptureCard";
import { KALIMAT_ASUMSI_NILAI, type Rumus } from "@/lib/assessment/calculatePeluang";
import KeteranganNilai from "@/components/assessment/KeteranganNilai";

export interface PilihanCardData {
  urutanPilihan: number;
  jenjang: string;
  namaJurusan: string;
  namaUniversitas: string;
  keketatanScore: number;
  keketatanLabel: string;
  peluangScore: number;
  peluangLabel: string;
  kuotaTahunBerjalan: number;
  jumlahPeminatTahunLalu: number;
}

/** Satu grup per pilihan siswa (1 atau 2) — `rekomendasi: null` berarti
 * pilihan itu tidak dapat kandidat serumpun yang lebih longgar (bukan berarti
 * seluruh accordion kosong; grup pilihan lain bisa tetap punya rekomendasi). */
export interface RekomendasiJurusanGroup {
  pilihanAsalUrutan: number;
  rekomendasi: PilihanCardData | null;
  /** Kalimat pendek: alasan saran, atau penjelasan jujur kenapa kosong. */
  keterangan: string;
}

export interface AssessmentHasilData {
  rataRataRapor: number | null;
  nilaiPrestasi: number | null;
  nilaiAkhir: number | null;
  nilaiAkhirLabel: string | null;
  /** null = hasil rumus lama (v1); lihat bacaRumus. */
  rumus?: Rumus | null;
  /** Isi popover ikon info (v3/v4); null = tampilan lama. */
  keterangan?: string[] | null;
  /** Sudah disaring (rapikanCatatan) dan sudah diganti teks cadangan kalau kosong. */
  noteAi: string;
  hasilPrediksi: PilihanCardData[];
  rekomendasiJurusan: RekomendasiJurusanGroup[];
  /** "Latihan Lebih Lengkap"; kosong/tidak ada = tidak dirender. */
  latihan?: LatihanLengkap;
  kelasRekomendasi: KartuRekomendasi[];
  /** true = dipilih dari mapel tersulit; false = kelas umum persiapan PTN. */
  kelasPersonal: boolean;
  tryoutAksi: { href: string; label: string; segera?: boolean };
  /** Pengunjung halaman belum login. */
  isGuest: boolean;
  showDaftarCta: boolean;
  /** Dipakai CTA Daftar (pending_assessment) & Lead Capture. */
  assessmentId: string;
  /** PRD 7.4.6: tamu, atau user login yang belum punya no_wa. */
  showLeadCapture: boolean;
  leadSudahTerkirim: boolean;
}

// Catatan kecil pelengkap di bawah tiap angka Peluang — TERPISAH dari
// disclaimer besar di atas halaman (BR-4, tidak diganti/dihapus). Diringkas
// dari draf awal supaya muat rapi di kolom sempit (card Keketatan|Peluang
// berdampingan) tanpa mendominasi visual, tapi tetap menyampaikan dua inti:
// bukan ramalan pasti + tetap butuh usaha sendiri.
const PELUANG_MICRO_NOTE =
  "Perkiraan kasar dari nilaimu dan keketatan prodi. Bukan ramalan pasti, lolos atau nggak tetap tergantung usahamu.";

// Keterangan di bawah angka Keketatan — menegaskan metrik ini publik (sama
// untuk semua pendaftar), beda dari Peluang yang personal.
const KEKETATAN_KETERANGAN = "Seberapa ramai peminat prodi ini, sama untuk semua pendaftar.";

function formatNilai(value: number | null): string {
  if (value === null) return "-";
  return value.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatCount(value: number): string {
  return value.toLocaleString("id-ID");
}

function AccordionSection({
  title,
  subtitle,
  open,
  onToggle,
  lihatSemua,
  rapat = false,
  children,
}: {
  title: ReactNode;
  subtitle?: string;
  open: boolean;
  onToggle: () => void;
  /** Tujuan "Lihat semua" di kiri chevron; kosong = tanpa tautan. */
  lihatSemua?: string | null;
  /** Isi diawali paragraf keterangan: jarak judul ke paragraf diperkecil. */
  rapat?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="w-full rounded-[32px] border-[0.6px] border-[#E3E3E3] bg-white shadow-[1px_2px_4px_rgba(0,0,0,0.1)]">
      <div
        className={`relative flex w-full items-center gap-3 px-5 sm:gap-4 sm:px-10 lg:px-16 ${open && rapat ? "pt-5 pb-2 sm:pt-8" : "py-5 sm:py-8"}`}
      >
        {/* Judul dan tautan turun baris bila sempit; chevron tetap di kanan. */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            // after:inset-0 = seluruh kepala bisa diketuk; tautan di atasnya (z-10) tetap bisa diklik sendiri.
            className="min-w-0 text-left text-lg font-semibold leading-[1.5] tracking-[-0.02em] text-[#081EEA] after:absolute after:inset-0 sm:text-xl"
          >
            {title}
            {subtitle ? (
              <span className="ml-2 text-sm font-normal text-[#7E7C7C] sm:text-base">{subtitle}</span>
            ) : null}
          </button>
          {lihatSemua ? (
            <span className="relative z-10 ml-auto">
              <TautanLihatSemua href={lihatSemua} />
            </span>
          ) : null}
        </div>
        <Image
          src="/icons/assessment-accordion-chevron.svg"
          width={24}
          height={24}
          alt=""
          className={`pointer-events-none shrink-0 transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
        />
      </div>
      {open ? (
        <div className="flex flex-col gap-6 px-5 pb-8 sm:gap-8 sm:px-10 sm:pb-10 lg:px-16 lg:pb-16">{children}</div>
      ) : null}
    </div>
  );
}

/** Bagian yang bisa ditutup, awalnya terbuka; untuk halaman yang dirender server. */
export function AccordionTerbuka({
  title,
  lihatSemua,
  rapat,
  children,
}: {
  title: string;
  lihatSemua?: string | null;
  rapat?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <AccordionSection title={title} open={open} onToggle={() => setOpen((v) => !v)} lihatSemua={lihatSemua} rapat={rapat}>
      {children}
    </AccordionSection>
  );
}

function PilihanCard({ pilihan, label, keterangan }: { pilihan: PilihanCardData; label: string; keterangan?: string }) {
  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <div className="flex flex-col gap-1">
        <span className="text-base font-medium tracking-[-0.02em] text-black sm:text-lg">{label}</span>
        {keterangan ? <p className="text-sm text-[#7E7C7C] sm:text-base">{keterangan}</p> : null}
      </div>
      <div className="flex w-full flex-col gap-5 rounded-[20px] border border-[#CAC9C9] bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-8 sm:py-5">
        <div className="flex flex-col gap-2 sm:gap-3">
          <p className="text-base font-medium tracking-[-0.02em] text-black sm:text-lg">
            {pilihan.jenjang} {pilihan.namaJurusan}
          </p>
          <p className="text-lg font-semibold tracking-[-0.02em] text-[#081EEA] sm:text-xl">
            {pilihan.namaUniversitas}
          </p>
        </div>
        <div className="flex items-start gap-6 sm:gap-10 lg:gap-16">
          <div className="flex flex-col items-center gap-2 sm:gap-4">
            <p className="text-sm text-[#7E7C7C] sm:text-base">Keketatan</p>
            <p className={`text-center text-base font-semibold tracking-[-0.02em] sm:text-lg ${labelColorClass(pilihan.keketatanLabel)}`}>
              {formatNilai(pilihan.keketatanScore)}% - {pilihan.keketatanLabel}
            </p>
            <p className="max-w-[8.5rem] text-center text-[10px] leading-snug text-[#7E7C7C] sm:max-w-[11rem] sm:text-[11px]">
              {KEKETATAN_KETERANGAN}
            </p>
          </div>
          <div className="flex flex-col items-center gap-2 sm:gap-4">
            <p className="text-sm text-[#7E7C7C] sm:text-base">Peluang</p>
            <p className={`text-center text-base font-semibold tracking-[-0.02em] sm:text-lg ${labelColorClass(pilihan.peluangLabel)}`}>
              {formatNilai(pilihan.peluangScore)}% - {pilihan.peluangLabel}
            </p>
            <p className="max-w-[8.5rem] text-center text-[10px] leading-snug text-[#7E7C7C] sm:max-w-[11rem] sm:text-[11px]">
              {PELUANG_MICRO_NOTE}
            </p>
          </div>
        </div>
      </div>
      <div className="flex gap-6 text-sm text-[#7E7C7C] sm:gap-10 sm:text-base">
        <p>
          Kuota Tahun Berjalan: <span className="font-medium text-black">{formatCount(pilihan.kuotaTahunBerjalan)}</span>
        </p>
        <p>
          Peminat Tahun Lalu: <span className="font-medium text-black">{formatCount(pilihan.jumlahPeminatTahunLalu)}</span>
        </p>
      </div>
    </div>
  );
}

function MainPilihanCard({ pilihan, label }: { pilihan: PilihanCardData; label: string }) {
  return (
    <BingkaiPilihan label={label} jenjang={pilihan.jenjang} namaJurusan={pilihan.namaJurusan} namaUniversitas={pilihan.namaUniversitas}>
      <div className="mt-2 flex w-full items-start justify-center gap-10 sm:gap-16">
        <div className="flex flex-col items-center gap-1 sm:gap-2">
          <p className="text-sm text-[#7E7C7C] sm:text-base">Keketatan</p>
          <p
            className={`text-center text-base font-semibold tracking-[-0.02em] sm:text-lg ${labelColorClass(pilihan.keketatanLabel)}`}
          >
            {formatNilai(pilihan.keketatanScore)}% - {pilihan.keketatanLabel}
          </p>
          <p className="max-w-[8.5rem] text-center text-[10px] leading-snug text-[#7E7C7C] sm:max-w-[11rem] sm:text-[11px]">
            {KEKETATAN_KETERANGAN}
          </p>
        </div>
        <div className="flex flex-col items-center gap-1 sm:gap-2">
          <p className="text-sm text-[#7E7C7C] sm:text-base">Peluang</p>
          <p
            className={`text-center text-base font-semibold tracking-[-0.02em] sm:text-lg ${labelColorClass(pilihan.peluangLabel)}`}
          >
            {formatNilai(pilihan.peluangScore)}% - {pilihan.peluangLabel}
          </p>
          <p className="max-w-[8.5rem] text-center text-[10px] leading-snug text-[#7E7C7C] sm:max-w-[11rem] sm:text-[11px]">
            {PELUANG_MICRO_NOTE}
          </p>
        </div>
      </div>
      <div className="mt-1 flex w-full items-start justify-center gap-6 text-center text-sm text-[#7E7C7C] sm:gap-10">
        <p>
          Kuota Tahun Berjalan: <span className="font-medium text-black">{formatCount(pilihan.kuotaTahunBerjalan)}</span>
        </p>
        <p>
          Peminat Tahun Lalu: <span className="font-medium text-black">{formatCount(pilihan.jumlahPeminatTahunLalu)}</span>
        </p>
      </div>
    </BingkaiPilihan>
  );
}

function MainResultCard({ data }: { data: AssessmentHasilData }) {
  return (
    <BingkaiHasil
      jumlah={data.hasilPrediksi.length}
      pengantar={
        <div className="flex flex-col items-center gap-2">
          <p className="text-sm font-medium text-[#7E7C7C] sm:text-lg">
            Berdasarkan perhitungan, berikut hasil untuk nilai kamu
          </p>
          <div className="flex flex-col items-center gap-1">
            <p className="text-base font-medium text-black sm:text-xl">Nilai Akhir</p>
            <div className="flex items-center justify-center gap-1">
              <p className="text-3xl font-semibold tracking-[-0.02em] text-[#081EEA] sm:text-4xl">
                {formatNilai(data.nilaiAkhir)}
                {data.nilaiAkhirLabel ? (
                  <span className="ml-2 font-normal">({data.nilaiAkhirLabel})</span>
                ) : null}
              </p>
              {data.keterangan ? <KeteranganNilai baris={data.keterangan} /> : null}
            </div>
            {!data.keterangan && data.rumus?.rentang ? (
              <p className="text-sm text-black sm:text-base">
                Rentang {formatNilai(data.rumus.rentang[0])} sampai {formatNilai(data.rumus.rentang[1])}
              </p>
            ) : null}
            {!data.keterangan && data.rumus ? (
              <p className="max-w-xl text-center text-xs leading-snug text-[#7E7C7C] sm:text-sm">{KALIMAT_ASUMSI_NILAI}</p>
            ) : null}
          </div>
        </div>
      }
    >
      {data.hasilPrediksi.map((pilihan) => (
        <MainPilihanCard
          key={pilihan.urutanPilihan}
          pilihan={pilihan}
          label={`Pilihan ${pilihan.urutanPilihan}`}
        />
      ))}
    </BingkaiHasil>
  );
}

export default function AssessmentHasilAccordions({ data }: { data: AssessmentHasilData }) {
  // Default TERBUKA semua (revisi Oktober 2026) — hasil assessment adalah
  // tujuan utama halaman ini, jadi tidak ada yang perlu disembunyikan di balik
  // klik. User tetap bisa menutup tiap section manual.
  const [openSections, setOpenSections] = useState({
    rekomendasiJurusan: true,
    rekomendasiKelas: true,
    rekomendasiTryout: true,
    note: true,
  });

  function toggle(key: keyof typeof openSections) {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className="flex flex-col gap-6 sm:gap-10">
      <MainResultCard data={data} />

      <AccordionSection
        title="Rekomendasi Jurusan"
        open={openSections.rekomendasiJurusan}
        onToggle={() => toggle("rekomendasiJurusan")}
      >
        {data.rekomendasiJurusan.length > 0 ? (
          data.rekomendasiJurusan.map((group) =>
            group.rekomendasi ? (
              <PilihanCard
                key={group.pilihanAsalUrutan}
                pilihan={group.rekomendasi}
                label={`Saran untuk Pilihan ${group.pilihanAsalUrutan}`}
                keterangan={group.keterangan}
              />
            ) : (
              <div key={group.pilihanAsalUrutan} className="flex flex-col gap-3 sm:gap-4">
                <span className="text-base font-medium tracking-[-0.02em] text-black sm:text-lg">
                  Saran untuk Pilihan {group.pilihanAsalUrutan}
                </span>
                <p className="text-base text-[#7E7C7C] sm:text-lg">{group.keterangan}</p>
              </div>
            ),
          )
        ) : (
          <p className="text-base text-[#7E7C7C] sm:text-lg">Belum ada saran untuk saat ini.</p>
        )}
      </AccordionSection>

      {data.latihan && data.latihan.paket.length > 0 ? (
        <AccordionTerbuka title="Latihan Lebih Lengkap" lihatSemua="/latihan/paket" rapat>
          <LatihanLebihLengkap {...data.latihan} tanpaJudul />
        </AccordionTerbuka>
      ) : null}

      <AccordionSection
        title="Rekomendasi Kelas"
        lihatSemua={data.kelasRekomendasi.length > 0 ? "/program" : null}
        rapat
        open={openSections.rekomendasiKelas}
        onToggle={() => toggle("rekomendasiKelas")}
      >
        <DaftarKelas kelas={data.kelasRekomendasi} personal={data.kelasPersonal} isGuest={data.isGuest} />
      </AccordionSection>

      <AccordionSection
        title="Rekomendasi Try Out"
        open={openSections.rekomendasiTryout}
        onToggle={() => toggle("rekomendasiTryout")}
      >
        <div className="flex flex-col gap-3 rounded-[20px] border border-[#CAC9C9] bg-white px-5 py-4 sm:max-w-xl sm:px-6 sm:py-5">
          <p className="text-lg font-medium tracking-[-0.02em] text-black sm:text-xl">Try Out SNBT dan TKA</p>
          <p className="text-sm text-[#7E7C7C] sm:text-base">
            Simulasi ujian biar kamu tahu posisimu sekarang dan bagian mana yang perlu dikejar.
            {data.isGuest && !data.tryoutAksi.segera ? " Masuk dulu, nanti kamu langsung diarahkan ke halaman Try Out." : ""}
          </p>
          {data.tryoutAksi.segera ? <LencanaSegera /> : null}
          <Link href={data.tryoutAksi.href} className="self-start">
            <Button size="sm">{data.tryoutAksi.label}</Button>
          </Link>
        </div>
        {/* Latihan soal untuk siswa belum ada (Studio Soal masih sisi mentor),
            jadi cukup info teks tanpa tautan atau tombol. */}
        <p className="text-sm text-[#7E7C7C] sm:text-base">Latihan soal sedang kami siapkan.</p>
      </AccordionSection>

      <AccordionSection title="Note" open={openSections.note} onToggle={() => toggle("note")}>
        <div className="flex flex-col gap-2">
          <p className="text-base leading-[1.5] tracking-[-0.02em] text-black sm:text-xl">
            {data.noteAi}
          </p>
          <p className="text-xs text-[#7E7C7C] sm:text-sm">Catatan dibuat otomatis</p>
        </div>
      </AccordionSection>

      {data.showLeadCapture ? (
        <LeadCaptureCard assessmentId={data.assessmentId} sudahTerkirim={data.leadSudahTerkirim} />
      ) : null}

      {data.showDaftarCta ? <CtaDaftar assessmentId={data.assessmentId} /> : null}
    </div>
  );
}
