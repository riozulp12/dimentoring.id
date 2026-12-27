/** Isi popover ikon info di samping Nilai Akhir (murni). Satu item = satu baris. */
import {
  KALIMAT_ASUMSI_NILAI,
  KALIMAT_MAPEL_PENDUKUNG,
  type NilaiPilihan,
  type Rumus,
} from "@/lib/assessment/calculatePeluang";

export const KALIMAT_BONUS =
  "Prestasi dihitung sebagai bonus kecil (maksimal +3 poin) dan tidak pernah menurunkan nilai.";

const angka = (n: number) => n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const poin = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 });

/** null = hasil v1/v2: tampil seperti dulu tanpa popover. `staf` menambahkan nilai per pilihan. */
export function susunKeterangan(
  rumus: Rumus | null,
  pilihan: { urutan: number; nilai: NilaiPilihan }[],
  { staf = false }: { staf?: boolean } = {},
): string[] | null {
  if (!rumus || rumus.versi === "v2") return null;
  const sumber = (p: (typeof pilihan)[number]) => p.nilai.rinci?.pSumber ?? "asumsi_sama_dengan_rapor";
  const semuaAsumsi = pilihan.every((p) => sumber(p) === "asumsi_sama_dengan_rapor");
  const baris: string[] = [];

  if (pilihan.length > 1 && pilihan[0] && sumber(pilihan[0]) !== "asumsi_sama_dengan_rapor") {
    baris.push(
      "Nilai ini dihitung dengan mapel pendukung prodi Pilihan 1. Peluang tiap prodi memakai mapel pendukung prodi itu.",
    );
  }
  if (rumus.rentang) baris.push(`Rentang: ${angka(rumus.rentang[0])} sampai ${angka(rumus.rentang[1])}`);

  for (const p of pilihan) {
    const rinci = p.nilai.rinci;
    const isi =
      rinci?.pSumber === "mapel_pendukung"
        ? rinci.pMapel.map((m) => `${m.mapel} ${poin(m.nilai)}`).join(", ")
        : rinci?.pSumber === "smk"
          ? `Nilai dasar program keahlian / projek kreatif: ${angka(rinci.pNilai)}`
          : "Memakai nilai rapor sebagai pendekatan";
    const nilai = staf && p.nilai.nilaiAkhir !== null ? ` (nilai akhir ${angka(p.nilai.nilaiAkhir)})` : "";
    baris.push(`Pilihan ${p.urutan}: ${isi}${nilai}`);
  }

  if (rumus.bonus > 0) baris.push(`Bonus prestasi: +${poin(rumus.bonus)}`);
  const dasar = semuaAsumsi ? KALIMAT_ASUMSI_NILAI : KALIMAT_MAPEL_PENDUKUNG;
  baris.push(rumus.bonus > 0 ? `${dasar} ${KALIMAT_BONUS}` : dasar);
  return baris;
}
