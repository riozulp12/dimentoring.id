import { KALIMAT_ASUMSI_NILAI, KALIMAT_MAPEL_PENDUKUNG, type NilaiPilihan } from "@/lib/assessment/calculatePeluang";

const angka = (n: number) => n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Nilai akhir satu pilihan prodi (dipakai halaman hasil siswa dan tampilan staf). */
export default function NilaiProdi({ nilai }: { nilai: NilaiPilihan }) {
  const { rinci } = nilai;
  if (!rinci || nilai.nilaiAkhir === null) return null;
  const dasar =
    rinci.pSumber === "mapel_pendukung"
      ? `Mapel pendukung: ${rinci.pMapel.map((m) => `${m.mapel} ${angka(m.nilai)}`).join(", ")}`
      : rinci.pSumber === "smk"
        ? `Rata-rata nilai SMK: ${angka(rinci.pNilai)}`
        : "Memakai nilai rapor sebagai pendekatan";
  return (
    <div className="flex w-full flex-col items-center gap-1 text-center">
      <p className="text-sm font-semibold text-[#081EEA] sm:text-base">
        Nilai akhir untuk prodi ini: {angka(nilai.nilaiAkhir)}
        {nilai.label ? ` (${nilai.label})` : ""}
      </p>
      {nilai.rentang ? (
        <p className="text-sm text-black">
          Rentang {angka(nilai.rentang[0])} sampai {angka(nilai.rentang[1])}
        </p>
      ) : null}
      <p className="text-sm text-black">{dasar}</p>
      <p className="max-w-xl text-xs leading-snug text-[#7E7C7C]">
        {rinci.pSumber === "asumsi_sama_dengan_rapor" ? KALIMAT_ASUMSI_NILAI : KALIMAT_MAPEL_PENDUKUNG}
      </p>
    </div>
  );
}
