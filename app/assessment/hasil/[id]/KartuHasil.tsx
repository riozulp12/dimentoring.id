/** Tata letak halaman hasil Assessment, dipakai SNBP dan SNBT. */
import type { ReactNode } from "react";
import Mascot from "@/components/ui/Mascot";

export const KELAS_MAIN_HASIL =
  "mx-auto flex w-full max-w-[1760px] flex-col gap-8 px-5 py-8 sm:gap-10 sm:px-8 sm:py-12 md:px-12 lg:gap-12 lg:px-20 lg:py-16 min-[1440px]:gap-14";

/** Warna label kualitatif Keketatan/Peluang — PRD Bagian 7.4.3: merah=ketat/kecil, hijau=sedang, biru=longgar/besar. */
export function labelColorClass(label: string): string {
  if (label.includes("Ketat") || label.includes("Kecil")) return "text-[#E70A0A]";
  if (label.includes("Sedang")) return "text-[#0CBA00]";
  if (label.includes("Longgar") || label.includes("Besar")) return "text-[#006ABD]";
  return "text-black";
}

/** Kalimat disclaimer estimasi (BR-4), satu sumber untuk SNBP dan SNBT. */
export function DisclaimerEstimasi({ tahunData }: { tahunData: number | string }) {
  return (
    <>
      Hasil ini adalah estimasi berbasis data keketatan historis (tahun data: {tahunData}), bukan jaminan kelulusan. Kebijakan
      kampus & jumlah peminat tahun berjalan bisa berubah.
    </>
  );
}

/** Disclaimer SNBT, dengan tahun data dari konfigurasi. */
export function DisclaimerSnbt({ tahunPeminat, tahunDayaTampung }: { tahunPeminat: number; tahunDayaTampung: number }) {
  return <>{`Estimasi dari data keketatan historis (peminat ${tahunPeminat}, daya tampung ${tahunDayaTampung}), bukan jaminan kelulusan.`}</>;
}

const WARNA_PESAN = {
  kuning: { kartu: "border-[#FDD803] bg-[#FFF5BA]", teks: "text-[#988101]" },
  biru: { kartu: "border-[#081EEA] bg-[#EEF0FF]", teks: "text-[#081EEA]" },
};

function KartuPesan({ label, warna, maskot, children }: { label: string; warna: keyof typeof WARNA_PESAN; maskot?: boolean; children: ReactNode }) {
  return (
    <div className={`flex w-full items-center gap-4 rounded-[24px] border px-5 py-4 sm:gap-6 sm:rounded-[32px] sm:px-8 ${WARNA_PESAN[warna].kartu}`}>
      <p className={`min-w-0 flex-1 text-sm leading-[1.5] tracking-[-0.02em] sm:text-base ${WARNA_PESAN[warna].teks}`}>
        <span className="font-semibold">{`${label}: `}</span>
        {children}
      </p>
      {maskot ? <Mascot variant="Guidance" alt="" className="hidden h-14 w-auto shrink-0 sm:block lg:h-16" /> : null}
    </div>
  );
}

export function KotakDisclaimer({ children }: { children: ReactNode }) {
  return (
    <KartuPesan label="Disclaimer" warna="kuning" maskot>
      {children}
    </KartuPesan>
  );
}

export function KotakNote({ children }: { children: ReactNode }) {
  return (
    <KartuPesan label="Note" warna="biru">
      {children}
    </KartuPesan>
  );
}

export function KepalaHasil({ judul, subjudul, disclaimer, catatan }: { judul: string; subjudul: string; disclaimer: ReactNode; catatan?: string }) {
  return (
    <header className="flex flex-col gap-4 sm:gap-5">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold leading-[1.5] tracking-[-0.02em] text-[#081EEA] sm:text-3xl">{judul}</h1>
        <p className="text-base text-[#7E7C7C] sm:text-lg">{subjudul}</p>
      </div>
      <KotakDisclaimer>{disclaimer}</KotakDisclaimer>
      {catatan ? <KotakNote>{catatan}</KotakNote> : null}
    </header>
  );
}

/** Kartu besar berisi kartu-kartu pilihan prodi. */
export function BingkaiHasil({ jumlah, pengantar, children, catatan }: { jumlah: number; pengantar: ReactNode; children: ReactNode; catatan?: ReactNode }) {
  return (
    <div className="relative w-full rounded-[32px] border-[0.6px] border-[#E3E3E3] bg-white px-5 py-8 shadow-[1px_2px_4px_rgba(0,0,0,0.1)] sm:px-10 sm:py-10 lg:px-16">
      <div className="flex flex-col items-center gap-6 text-center sm:gap-8">
        {pengantar}
        <div className={`grid w-full grid-cols-1 gap-6 sm:gap-8 ${jumlah > 1 ? "sm:grid-cols-2" : "sm:max-w-xl"}`}>{children}</div>
        {catatan}
      </div>

      <Mascot
        variant="Guidance"
        alt=""
        className="pointer-events-none absolute -right-3 -bottom-4 hidden h-28 w-auto select-none sm:block sm:h-32 lg:h-36"
      />
    </div>
  );
}

export function BingkaiPilihan({
  label,
  jenjang,
  namaJurusan,
  namaUniversitas,
  children,
}: {
  label: string;
  jenjang: string;
  namaJurusan: string;
  namaUniversitas: string;
  children: ReactNode;
}) {
  return (
    <div className="relative flex flex-col items-center gap-3 rounded-[20px] border border-[#CAC9C9] bg-white py-6 pl-8 pr-6 sm:gap-4 sm:py-8 sm:pl-10 sm:pr-8">
      {/* Pemotongan hanya untuk garis kiri: overflow-hidden di kartu akan memotong popover ikon info. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[20px]">
        <div className="absolute inset-y-0 left-0 w-[6px] bg-[#081EEA]" />
      </div>
      <span className="text-lg font-semibold tracking-[-0.02em] text-black sm:text-xl">{label}</span>
      <p className="text-center text-base tracking-[-0.02em] text-black sm:text-lg">
        {jenjang} {namaJurusan}
      </p>
      <p className="text-center text-xl font-semibold tracking-[-0.02em] text-[#081EEA] sm:text-2xl">{namaUniversitas}</p>
      {children}
    </div>
  );
}
