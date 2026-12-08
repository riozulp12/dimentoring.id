"use client";

import { useId, useState } from "react";
import type { SoalMuatan } from "@/lib/latihan/muatan";

const GAYA = {
  benar: { kelas: "border-success-line bg-success-soft text-success", tanda: "✓", teks: "benar" },
  salah: { kelas: "border-danger-line bg-danger-soft text-danger", tanda: "✗", teks: "salah" },
  belum: { kelas: "border-line bg-white text-black", tanda: "", teks: "belum dikerjakan" },
};

type Props = { soal: SoalMuatan[]; posisi: number; onPilih: (ke: number) => void; terkunci: boolean };

/** Kisi nomor soal; di layar lebar 5 nomor per baris dan bisa digulir sendiri. */
export function KisiNomor({ soal, posisi, onPilih, terkunci }: Props) {
  return (
    <ol className="flex flex-wrap gap-2 p-3 lg:grid lg:grid-cols-5 lg:max-h-[min(20rem,calc(100dvh-14rem))] lg:overflow-y-auto">
      {soal.map((s, i) => {
        const g = GAYA[!s.dijawab ? "belum" : s.hasil?.benar ? "benar" : "salah"];
        return (
          <li key={s.soalId}>
            <button
              type="button"
              onClick={() => onPilih(i)}
              disabled={terkunci}
              aria-label={`Soal ${i + 1}, ${g.teks}`}
              aria-current={i === posisi ? "step" : undefined}
              className={`flex h-11 min-w-11 items-center justify-center gap-0.5 rounded-[12px] border px-2 text-sm font-semibold aria-[current=step]:ring-2 aria-[current=step]:ring-primary aria-[current=step]:ring-offset-1 lg:w-full lg:min-w-0 lg:px-0 ${g.kelas}`}
            >
              {i + 1}
              <span aria-hidden="true">{g.tanda}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** "Daftar soal": di bawah lg terlipat di atas soal, di lg menempel di kolom kanan. Ketuk nomor untuk loncat. */
export default function PanelNomor(props: Props) {
  const [buka, setBuka] = useState(false);
  const idIsi = useId();
  const judul = `Daftar soal (${props.soal.filter((s) => s.dijawab).length} dari ${props.soal.length} dijawab)`;
  return (
    <nav
      aria-label="Daftar soal"
      className="rounded-[16px] border border-line bg-white lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:w-[300px] lg:self-start"
    >
      <button
        type="button"
        onClick={() => setBuka(!buka)}
        aria-expanded={buka}
        aria-controls={idIsi}
        className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-4 text-left text-sm font-semibold text-black lg:hidden"
      >
        {judul}
        <span aria-hidden="true">{buka ? "▲" : "▼"}</span>
      </button>
      <p className="hidden px-4 py-3 text-sm font-semibold text-black lg:block">{judul}</p>
      <div id={idIsi} className={`${buka ? "block" : "hidden"} border-t border-line lg:block`}>
        <KisiNomor {...props} />
        <ul aria-label="Keterangan warna" className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-4 py-3 text-xs text-muted">
          {Object.values(GAYA).map((g) => (
            <li key={g.teks} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={`flex size-4 items-center justify-center rounded border text-[10px] ${g.kelas}`}>
                {g.tanda}
              </span>
              {g.teks[0].toUpperCase() + g.teks.slice(1)}
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
