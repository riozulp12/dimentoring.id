import type { SoalMuatan } from "@/lib/latihan/muatan";

const GAYA = {
  benar: { kelas: "border-success-line bg-success-soft text-success", tanda: "✓", teks: "benar" },
  salah: { kelas: "border-danger-line bg-danger-soft text-danger", tanda: "✗", teks: "salah" },
  belum: { kelas: "border-line bg-white text-black", tanda: "", teks: "belum dikerjakan" },
};

/** Kisi nomor soal yang bisa dilipat; ketuk nomor untuk loncat. */
export default function PanelNomor({
  soal,
  posisi,
  onPilih,
  terkunci,
}: {
  soal: SoalMuatan[];
  posisi: number;
  onPilih: (ke: number) => void;
  terkunci: boolean;
}) {
  return (
    <details open className="rounded-[16px] border border-line bg-white">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-black">
        {`Daftar soal (${soal.filter((s) => s.dijawab).length} dari ${soal.length} dijawab)`}
      </summary>
      <ol className="flex flex-wrap gap-2 border-t border-line p-3">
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
                className={`flex h-11 min-w-11 items-center justify-center gap-0.5 rounded-[12px] border px-2 text-sm font-semibold aria-[current=step]:ring-2 aria-[current=step]:ring-primary aria-[current=step]:ring-offset-1 ${g.kelas}`}
              >
                {i + 1}
                <span aria-hidden="true">{g.tanda}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </details>
  );
}
