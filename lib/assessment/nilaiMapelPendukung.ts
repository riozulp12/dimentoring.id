/**
 * Nilai mapel pendukung (P_i) per pilihan prodi, Kepmendikdasmen 102/M/2025. Fungsi murni.
 * Tanpa isian / tanpa kelompok: P_i = R (perilaku rumus v2).
 */
import sumber from "@/scripts/data/mapel_pendukung_snbp_kepmen102_2025.json";
import { bulatkanNilai, calculateNilaiAkhir } from "@/lib/assessment/calculatePeluang";

const MAPEL_DIKENAL: ReadonlySet<string> = new Set(sumber.meta.mapel_unik);
const PEMINATAN = ["IPA", "IPS", "BAHASA"] as const;
const KUNCI_SMK = ["dasarProgramKeahlian", "produkKreatif"] as const;

/** Saklar fitur, dibaca di server. Default mati. */
export const mapelPendukungAktif = () => process.env.SNBP_MAPEL_PENDUKUNG_AKTIF === "true";

export interface MasukanMapel {
  jenisSekolah: "sma" | "smk" | null;
  kurikulum: "merdeka" | "k13" | null;
  peminatanK13: (typeof PEMINATAN)[number] | null;
  nilaiMapel: Map<string, number>;
  smk: number[];
}

export interface KelompokMapel {
  maks_mapel: number;
  bebas: boolean;
  mapel_grup_merdeka: string[][] | null;
  mapel_grup_k13_ipa: string[][] | null;
  mapel_grup_k13_ips: string[][] | null;
  mapel_grup_k13_bahasa: string[][] | null;
}

export interface NilaiPendukung {
  p: number;
  pSumber: "mapel_pendukung" | "smk" | "asumsi_sama_dengan_rapor";
  pMapel: { mapel: string; nilai: number }[];
}

const objek = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nilaiSah = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 100;

/** Validasi field opsional body API. Kunci di luar daftar (termasuk __proto__, toString) ditolak. */
export function uraiMasukanMapel(
  body: Record<string, unknown>,
): { ok: true; data: MasukanMapel } | { ok: false; error: string } {
  const gagal = (error: string) => ({ ok: false as const, error });
  const data: MasukanMapel = { jenisSekolah: null, kurikulum: null, peminatanK13: null, nilaiMapel: new Map(), smk: [] };
  const { jenisSekolah, kurikulum, peminatanK13, nilaiMapel, smk } = body;

  if (jenisSekolah != null) {
    if (jenisSekolah !== "sma" && jenisSekolah !== "smk") return gagal("Jenis sekolah tidak valid.");
    data.jenisSekolah = jenisSekolah;
  }
  if (kurikulum != null) {
    if (kurikulum !== "merdeka" && kurikulum !== "k13") return gagal("Kurikulum tidak valid.");
    data.kurikulum = kurikulum;
  }
  if (peminatanK13 != null) {
    if (!PEMINATAN.includes(peminatanK13 as never)) return gagal("Peminatan tidak valid.");
    data.peminatanK13 = peminatanK13 as MasukanMapel["peminatanK13"];
  }
  if (nilaiMapel != null) {
    if (!objek(nilaiMapel)) return gagal("Nilai mapel tidak valid.");
    for (const [nama, nilai] of Object.entries(nilaiMapel)) {
      if (!MAPEL_DIKENAL.has(nama)) return gagal("Ada mata pelajaran yang tidak dikenal.");
      if (nilai == null) continue;
      if (!nilaiSah(nilai)) return gagal(`Nilai ${nama} harus angka 0-100.`);
      data.nilaiMapel.set(nama, nilai);
    }
  }
  if (smk != null) {
    if (!objek(smk) || Object.keys(smk).some((k) => !KUNCI_SMK.includes(k as never))) {
      return gagal("Nilai SMK tidak valid.");
    }
    for (const kunci of KUNCI_SMK) {
      const nilai = Object.hasOwn(smk, kunci) ? smk[kunci] : null;
      if (nilai == null) continue;
      if (!nilaiSah(nilai)) return gagal("Nilai SMK harus angka 0-100.");
      data.smk.push(nilai);
    }
  }
  if (data.jenisSekolah === "sma" && data.nilaiMapel.size > 0) {
    if (!data.kurikulum) return gagal("Pilih kurikulum untuk mengisi nilai mapel.");
    if (data.kurikulum === "k13" && !data.peminatanK13) return gagal("Pilih peminatan untuk kurikulum 2013.");
  }
  return { ok: true, data };
}

const rata = (a: number[]) => a.reduce((s, n) => s + n, 0) / a.length;

/**
 * P_i satu pilihan. `kelompok` null = prodi belum dipetakan / tanpa kelompok. Bila isian melebihi
 * batas (satu isian bisa dipakai dua pilihan), yang dipakai nilai tertinggi per grup lalu maks_mapel teratas.
 */
export function nilaiPendukung(r: number, masukan: MasukanMapel, kelompok: KelompokMapel | null): NilaiPendukung {
  const asumsi: NilaiPendukung = { p: r, pSumber: "asumsi_sama_dengan_rapor", pMapel: [] };
  // SMK: sama untuk semua pilihan (diktum KETIGA), tidak bergantung kelompok prodi.
  if (masukan.jenisSekolah === "smk") {
    return masukan.smk.length ? { p: rata(masukan.smk), pSumber: "smk", pMapel: [] } : asumsi;
  }
  const { jenisSekolah, kurikulum, peminatanK13 } = masukan;
  if (jenisSekolah !== "sma" || !kurikulum || !kelompok) return asumsi;
  if (kurikulum === "k13" && !peminatanK13) return asumsi;

  const kolom =
    kurikulum === "merdeka"
      ? "mapel_grup_merdeka"
      : (`mapel_grup_k13_${peminatanK13!.toLowerCase()}` as "mapel_grup_k13_ipa");
  let grup = kelompok[kolom];
  if (!grup) return asumsi;
  // Sel bebas penuh: mapel apa saja boleh.
  if (grup.length === 0 && kelompok.bebas) grup = [...masukan.nilaiMapel.keys()].map((m) => [m]);

  const terbaik = grup.flatMap((g) => {
    const isi = g.flatMap((mapel) => {
      const nilai = masukan.nilaiMapel.get(mapel);
      return nilai === undefined ? [] : [{ mapel, nilai }];
    });
    return isi.sort((a, b) => b.nilai - a.nilai).slice(0, 1);
  });
  const pMapel = terbaik.sort((a, b) => b.nilai - a.nilai).slice(0, kelompok.maks_mapel);
  return pMapel.length ? { p: rata(pMapel.map((m) => m.nilai)), pSumber: "mapel_pendukung", pMapel } : asumsi;
}

/** N_i dan N_i_w70 satu pilihan, plus kolom yang disimpan di assessment_pilihan. */
export function hitungPilihan(
  r: number,
  prestasi: number | null,
  masukan: MasukanMapel,
  kelompok: KelompokMapel | null,
) {
  const { p, pSumber, pMapel } = nilaiPendukung(r, masukan, kelompok);
  const { nilaiAkhir, nilaiW70, label } = calculateNilaiAkhir(r, prestasi, p);
  return { nilaiAkhir, nilaiW70, label, pNilai: bulatkanNilai(p), pSumber, pMapel };
}
