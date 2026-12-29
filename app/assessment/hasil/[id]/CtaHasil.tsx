/** CTA bersama halaman hasil Assessment (SNBP & SNBT). */
import { AKSI } from "@/lib/analytics/kunciMenu";
import Link from "next/link";
import Button from "@/components/ui/Button";
import Mascot from "@/components/ui/Mascot";
import RekomendasiKelas from "@/components/program/RekomendasiKelas";
import type { KartuRekomendasi } from "@/lib/shared/kartuRekomendasi";

export function DaftarKelas({ kelas, personal, isGuest }: { kelas: KartuRekomendasi[]; personal: boolean; isGuest: boolean }) {
  if (kelas.length === 0) {
    return <p className="text-base text-[#7E7C7C] sm:text-lg">Belum ada kelas yang bisa disarankan saat ini.</p>;
  }
  return (
    <>
      <p className="text-sm text-[#7E7C7C] sm:text-base">
        {personal
          ? "Dipilih dari mapel yang menurutmu paling sulit."
          : isGuest
            ? "Kelas persiapan masuk PTN yang bisa kamu lihat dulu. Masuk untuk dapat saran yang lebih pas buatmu."
            : "Kelas persiapan masuk PTN yang bisa kamu lihat dulu."}
      </p>
      <RekomendasiKelas kelas={kelas} />
    </>
  );
}

export function CtaDaftar({ assessmentId }: { assessmentId: string }) {
  return (
    <div className="flex w-full flex-col items-center gap-5 rounded-[24px] border border-[#E3E3E3] bg-[#F9FAFF] px-5 py-6 sm:flex-row sm:justify-between sm:gap-6 sm:rounded-[32px] sm:px-8">
          <div className="flex items-center gap-4">
            <Mascot variant="Happy1" alt="" className="h-14 w-auto shrink-0 sm:h-16" />
            <p className="text-base leading-[1.5] tracking-[-0.02em] text-black sm:text-xl">
              Suka sama hasilnya? Daftar sekarang biar hasil ini tersimpan dan dapat rekomendasi kelas + tryout
              yang lebih personal
            </p>
          </div>
          {/* pending_assessment: hasil anonim ke-1/ke-2 ikut tertaut ke akun baru (PRD 7.4.1b). */}
          <Link
            href={`/daftar?pending_assessment=${encodeURIComponent(assessmentId)}`}
            data-menu-key={AKSI.daftarAkun}
            className="w-full shrink-0 sm:w-auto"
          >
            <Button size="lg" className="w-full">
              Daftar Sekarang
            </Button>
          </Link>
        </div>
  );
}
