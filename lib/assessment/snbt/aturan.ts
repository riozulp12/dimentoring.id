/** Aturan komposisi pilihan dan atribut prodi SNBT, semuanya dibaca dari konfigurasi. Modul murni. */
import type { AturanSnbt, KonfigurasiSnbt, PenandaPortofolio } from "./konfigurasi";

const cocok = (pola: string, teks: string) => new RegExp(pola, "i").test(teks);

/** Dari NAMA PTN: hanya dipakai untuk info KIP Kuliah. */
export function diBawahKemenag(namaUniversitas: string, cfg: Pick<KonfigurasiSnbt, "aturan">): boolean {
  return cocok(cfg.aturan.pola_uin, namaUniversitas.trim());
}

/** Penanda dari NAMA prodi: petunjuk untuk dicek ulang, bukan data resmi. */
export function penandaPortofolio(namaJurusan: string, cfg: { aturan: Pick<AturanSnbt, "pola_portofolio"> }): PenandaPortofolio | null {
  if (cocok(cfg.aturan.pola_portofolio.olahraga, namaJurusan)) return "olahraga";
  return cocok(cfg.aturan.pola_portofolio.seni, namaJurusan) ? "seni" : null;
}

export interface PilihanDiperiksa {
  id: string;
  jenjang: string;
}

export interface HasilKomposisi {
  /** Pelanggaran pasti: memblokir. */
  galat: string[];
  /** Komposisi di luar tabel konfigurasi: hanya diberitahukan. */
  peringatan: string[];
}

export function validasiKomposisi(
  pilihan: PilihanDiperiksa[],
  cfg: Pick<KonfigurasiSnbt, "maksPilihan" | "komposisi" | "aturanDariTahun"> & { aturan: Pick<AturanSnbt, "maks_sarjana"> },
): HasilKomposisi {
  const galat: string[] = [];
  const peringatan: string[] = [];
  const n = pilihan.length;
  if (n < 1 || n > cfg.maksPilihan) {
    return { galat: [`Pilih 1 sampai ${cfg.maksPilihan} program studi.`], peringatan };
  }
  if (new Set(pilihan.map((p) => p.id)).size !== n) galat.push("Program studi yang sama tidak boleh dipilih dua kali.");

  const sarjana = pilihan.filter((p) => p.jenjang === "S1").length;
  const d3 = pilihan.filter((p) => p.jenjang === "D3").length;
  const vokasi = n - sarjana;
  const sesuaiTabel = cfg.komposisi.some(
    (a) => a.jumlah === n && (a.bebas === true || (a.sarjana === sarjana && a.vokasi === vokasi && d3 >= (a.min_d3 ?? 0))),
  );
  if (sarjana > cfg.aturan.maks_sarjana) {
    galat.push(`Paling banyak ${cfg.aturan.maks_sarjana} pilihan Sarjana (S1) dalam satu pendaftaran.`);
  } else if (!sesuaiTabel) {
    const sah = cfg.komposisi
      .filter((a) => a.jumlah === n)
      .map((a) => `${a.sarjana} Sarjana + ${a.vokasi} vokasi${a.min_d3 ? ` (minimal ${a.min_d3} D3)` : ""}`);
    peringatan.push(`Komposisi ${n} pilihanmu tidak termasuk komposisi sah aturan ${cfg.aturanDariTahun}. Yang sah: ${sah.join("; ")}.`);
  }
  return { galat, peringatan };
}

/** Status komposisi untuk halaman hasil; null bila jumlah pilihan itu memang bebas. */
export function infoKomposisi(pilihan: PilihanDiperiksa[], cfg: Parameters<typeof validasiKomposisi>[1]): string | null {
  const n = pilihan.length;
  if (!cfg.komposisi.some((a) => a.jumlah === n && !a.bebas)) return null;
  const { galat, peringatan } = validasiKomposisi(pilihan, cfg);
  return peringatan[0] ?? galat[0] ?? `Komposisi ${n} pilihanmu sah menurut aturan ${cfg.aturanDariTahun}.`;
}
