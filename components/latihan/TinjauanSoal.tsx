"use client";

import HasilSoal from "@/components/latihan/HasilSoal";
import TampilanSoal from "@/components/studio-soal/TampilanSoal";
import type { SoalMuatan } from "@/lib/latihan/muatan";

/** Tinjauan hanya-baca soal yang sudah dijawab; yang salah terbuka. Sasaran tautan: #soal-N. */
export default function TinjauanSoal({ soal }: { soal: SoalMuatan[] }) {
  return (
    <ol className="flex flex-col gap-3">
      {soal.map((s) => (
        <li key={s.soalId} id={`soal-${s.urutan}`} className="scroll-mt-24">
          <details className="rounded-[16px] border border-line bg-white" open={!s.hasil?.benar}>
            <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-semibold">
              <span>Soal {s.urutan}</span>
              <span className={s.hasil?.benar ? "text-success" : "text-danger"}>{s.hasil?.benar ? "✓ Benar" : "✗ Salah"}</span>
            </summary>
            <div className="flex flex-col gap-4 border-t border-line p-4">
              <TampilanSoal
                mode="siswa"
                soal={{ tipe: s.tipe, redaksi: s.redaksi, konten: s.konten }}
                stimulus={s.bacaan}
                media={s.media}
                jawaban={s.hasil?.jawaban}
                terkunci
              />
              <HasilSoal soal={s} />
            </div>
          </details>
        </li>
      ))}
    </ol>
  );
}
