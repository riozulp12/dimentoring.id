/** Logika isian mapel pendukung di formulir SNBP (murni, dipakai client dan tes). */
import {
  pelanggaranBatas,
  selMapel,
  type KelompokMapel,
  type MasukanMapel,
  type SelMapel,
} from "@/lib/assessment/nilaiMapelPendukung";

export interface IsianMapel {
  jenisSekolah: "" | "sma" | "smk";
  kurikulum: "merdeka" | "k13";
  peminatanK13: "" | "IPA" | "IPS" | "BAHASA";
  /** Satu isian per nama mapel, dipakai bersama oleh semua pilihan. */
  nilai: Record<string, string>;
  /** Mapel yang dipilih di blok prodi bebas, per indeks pilihan. */
  bebas: Record<number, string>;
  smkDasar: string;
  smkProduk: string;
}

export const ISIAN_KOSONG: IsianMapel = {
  jenisSekolah: "",
  kurikulum: "merdeka",
  peminatanK13: "",
  nilai: {},
  bebas: {},
  smkDasar: "",
  smkProduk: "",
};

export interface BlokMapel {
  namaProdi: string;
  kelompok: KelompokMapel | null;
}

export const selBlok = (isian: IsianMapel, blok: BlokMapel): SelMapel | null =>
  selMapel(blok.kelompok, isian.kurikulum, isian.peminatanK13 || null);

/** Mapel terisi yang masih tampil di blok mana pun (isian prodi yang sudah diganti diabaikan). */
export function mapelTerisi(isian: IsianMapel, blok: BlokMapel[]): Set<string> {
  const tampil = blok.flatMap((b, i) => {
    const sel = selBlok(isian, b);
    if (!sel) return [];
    return sel.bebas ? [isian.bebas[i] ?? ""] : sel.grup.flat();
  });
  return new Set(tampil.filter((m) => (isian.nilai[m] ?? "") !== ""));
}

/** false = mengisi mapel ini akan melanggar batas salah satu pilihan. Isian yang sudah ada tetap bisa diubah. */
export function bolehDiisi(isian: IsianMapel, blok: BlokMapel[], mapel: string): boolean {
  if ((isian.nilai[mapel] ?? "") !== "") return true;
  const sesudah = new Set([...mapelTerisi(isian, blok), mapel]);
  return blok.every((b) => {
    const sel = selBlok(isian, b);
    return !sel || !sel.grup.flat().includes(mapel) || pelanggaranBatas(sesudah, sel) === null;
  });
}

const sah = (teks: string) => teks === "" || (Number.isFinite(Number(teks)) && Number(teks) <= 100 && Number(teks) >= 0);

export function isianSah(isian: IsianMapel, blok: BlokMapel[]): boolean {
  if (isian.jenisSekolah === "smk") return sah(isian.smkDasar) && sah(isian.smkProduk);
  if (isian.jenisSekolah !== "sma") return true;
  const terisi = mapelTerisi(isian, blok);
  return (
    [...terisi].every((m) => sah(isian.nilai[m])) &&
    blok.every((b) => {
      const sel = selBlok(isian, b);
      return !sel || pelanggaranBatas(terisi, sel) === null;
    })
  );
}

/** Field tambahan untuk body API; {} bila jenis sekolah belum dipilih. */
export function payloadMapel(isian: IsianMapel, blok: BlokMapel[]) {
  if (isian.jenisSekolah === "smk") {
    return {
      jenisSekolah: "smk" as const,
      smk: {
        ...(isian.smkDasar !== "" && { dasarProgramKeahlian: Number(isian.smkDasar) }),
        ...(isian.smkProduk !== "" && { produkKreatif: Number(isian.smkProduk) }),
      },
    };
  }
  if (isian.jenisSekolah !== "sma") return {};
  return {
    jenisSekolah: "sma" as const,
    kurikulum: isian.kurikulum as MasukanMapel["kurikulum"],
    ...(isian.kurikulum === "k13" && isian.peminatanK13 !== "" && { peminatanK13: isian.peminatanK13 }),
    nilaiMapel: Object.fromEntries([...mapelTerisi(isian, blok)].map((m) => [m, Number(isian.nilai[m])])),
  };
}
