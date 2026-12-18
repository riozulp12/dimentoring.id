"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { buttonClassName } from "@/components/ui/buttonClassName";
import type { buatAlurLatihan, SesiBerjalan } from "@/lib/shared/latihan/klien";

/** Dipakai kedua langkah halaman Latihan Soal: klaim latihan anonim dan banner latihan yang belum selesai. */

/** Baru masuk: pindahkan latihan anonim ke akun, lalu minta server mengirim jatah & latihan terbaru. */
export function useKlaim(alur: ReturnType<typeof buatAlurLatihan>, perluKlaim: boolean) {
  const router = useRouter();
  const [ditolakVerifikasi, setDitolakVerifikasi] = useState(false);
  const [batasAkun, setBatasAkun] = useState<string | null>(null);
  useEffect(() => {
    if (!perluKlaim) return;
    let batal = false;
    alur.klaim().then((hasil) => {
      if (batal) return;
      if (hasil === true) router.refresh();
      else if (hasil.aksi === "batas_akun") setBatasAkun(hasil.teks);
      else if (hasil.aksi === "verifikasi") setDitolakVerifikasi(true);
    });
    return () => {
      batal = true;
    };
  }, [alur, perluKlaim, router]);
  return { ditolakVerifikasi, setDitolakVerifikasi, batasAkun, setBatasAkun };
}

export function LatihanBerjalan({ berjalan }: { berjalan: SesiBerjalan[] }) {
  return (
    <>
      {berjalan.map((s) => (
        <section
          key={s.sesiId}
          className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
        >
          <p className="text-sm font-medium text-black">
            {`Latihanmu belum selesai: ${s.subtes.nama}, ${s.dijawab} dari ${s.jumlahSoal} soal dijawab`}
          </p>
          <Link href={`/latihan/${s.sesiId}`} className={buttonClassName({ size: "lg", className: "w-full shrink-0 sm:w-auto" })}>
            Lanjutkan
          </Link>
        </section>
      ))}
    </>
  );
}

export function ChipKuota({ sisa, batas, berjalan }: { sisa: number; batas: number; berjalan: number }) {
  return (
    <p className="w-fit rounded-full bg-primary-soft px-4 py-2 text-sm font-semibold text-primary" aria-live="polite">
      {`Sisa ${sisa} dari ${batas} latihan${berjalan > 0 ? `, ${berjalan} sedang berjalan` : ""}`}
    </p>
  );
}
