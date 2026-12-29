/** Kolom "Posisi bersaing (perkiraan)" di kartu pilihan hasil SNBP. */
import IkonInfo from "@/components/assessment/IkonInfo";
import {
  KALIMAT_PILIHAN_DUA_SANGAT_KETAT,
  KALIMAT_TANPA_KEKETATAN,
  KETERANGAN_POSISI,
  LABEL_POSISI,
  pitaKeketatan,
  type Posisi,
} from "@/lib/assessment/posisiBersaing";

// Sengaja tanpa merah: label rendah bukan vonis.
const WARNA: Record<Posisi, string> = {
  BESAR: "bg-[#E6F8E5] text-[#067A00]",
  SEDANG: "bg-[#FFF5BA] text-[#7A6500]",
  TANTANGAN: "bg-[#EEF0FF] text-[#081EEA]",
  KECIL: "bg-[#F1F1F1] text-[#555555]",
};

/** Baris fakta persaingan; dipakai juga di tampilan staf. */
export function faktaPersaingan(keketatanScore: number): string | null {
  const pita = pitaKeketatan(keketatanScore);
  if (!pita) return null;
  const dari100 = Math.min(100, keketatanScore).toLocaleString("id-ID", { maximumFractionDigits: 1 });
  return `Persaingan: ${pita.toLowerCase()}, kuota sekitar ${dari100} dari 100 peminat tahun lalu.`;
}

export default function KolomPosisiBersaing({
  posisi,
  keketatanScore,
  urutanPilihan,
}: {
  posisi: Posisi | null;
  keketatanScore: number;
  urutanPilihan: number;
}) {
  const fakta = faktaPersaingan(keketatanScore);
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center sm:gap-2">
      <div className="flex items-center justify-center gap-1">
        <p className="text-sm text-[#7E7C7C] sm:text-base">Posisi bersaing (perkiraan)</p>
        <IkonInfo label="Keterangan posisi bersaing" teks={[KETERANGAN_POSISI]} rata="kanan" />
      </div>
      {posisi ? (
        <>
          <span className={`rounded-full px-4 py-1 text-base font-semibold sm:text-lg ${WARNA[posisi]}`}>{LABEL_POSISI[posisi]}</span>
          <p className="text-xs text-[#7E7C7C] sm:text-sm">{fakta}</p>
          {urutanPilihan > 1 && pitaKeketatan(keketatanScore) === "Sangat ketat" ? (
            <p className="text-xs text-[#7E7C7C]">{KALIMAT_PILIHAN_DUA_SANGAT_KETAT}</p>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-[#7E7C7C]">{KALIMAT_TANPA_KEKETATAN}</p>
      )}
    </div>
  );
}
