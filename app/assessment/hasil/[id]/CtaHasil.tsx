/** CTA bersama halaman hasil Assessment (SNBP & SNBT). */
import Link from "next/link";
import Button from "@/components/ui/Button";
import Mascot from "@/components/ui/Mascot";
import type { KelasRekomendasiData } from "./AssessmentHasilAccordions";

function formatRupiah(value: number): string {
  return value === 0 ? "Gratis" : `Rp${value.toLocaleString("id-ID")}`;
}

export function DaftarKelas({ kelas: daftar, personal, isGuest }: { kelas: KelasRekomendasiData[]; personal: boolean; isGuest: boolean }) {
  return (
    <>
        {daftar.length > 0 ? (
          <>
            <p className="text-sm text-[#7E7C7C] sm:text-base">
              {personal
                ? "Dipilih dari mapel yang menurutmu paling sulit."
                : isGuest
                  ? "Kelas persiapan masuk PTN yang bisa kamu lihat dulu. Masuk untuk dapat saran yang lebih pas buatmu."
                  : "Kelas persiapan masuk PTN yang bisa kamu lihat dulu."}
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-6">
              {daftar.map((kelas) => (
                <div
                  key={kelas.id}
                  className="flex flex-col gap-4 rounded-[20px] border border-[#CAC9C9] bg-white px-5 py-4 sm:px-6 sm:py-5"
                >
                  <div className="flex flex-col gap-2">
                    {kelas.status ? (
                      <span
                        className={`w-fit rounded-full px-3 py-1 text-xs font-medium sm:text-sm ${
                          kelas.status === "Sudah kamu ikuti" ? "bg-[#E7FBE5] text-[#0CBA00]" : "bg-[#FFF5BA] text-[#988101]"
                        }`}
                      >
                        {kelas.status}
                      </span>
                    ) : null}
                    <p className="text-lg font-medium tracking-[-0.02em] text-black sm:text-xl">{kelas.nama}</p>
                  </div>
                  {kelas.status === "Sudah kamu ikuti" ? null : (
                    <p className="text-lg font-semibold tracking-[-0.02em] text-[#081EEA] sm:text-xl">
                      {formatRupiah(kelas.harga)}
                    </p>
                  )}
                  <Link href={kelas.href} className="self-start">
                    <Button size="sm">{kelas.labelAksi}</Button>
                  </Link>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="text-base text-[#7E7C7C] sm:text-lg">Belum ada kelas yang bisa disarankan saat ini.</p>
        )}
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
            className="w-full shrink-0 sm:w-auto"
          >
            <Button size="lg" className="w-full">
              Daftar Sekarang
            </Button>
          </Link>
        </div>
  );
}
