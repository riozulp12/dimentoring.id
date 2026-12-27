/**
 * Nilai mapel pendukung (P_i) per pilihan prodi, Kepmendikdasmen 102/M/2025. Fungsi murni.
 * Tanpa isian / tanpa kelompok: P_i = R (perilaku rumus v2).
 */
import sumber from "@/scripts/data/mapel_pendukung_snbp_kepmen102_2025.json";
import { bulatkanNilai, getNilaiAkhirLabel, hitungNilaiAkhirV4, RUMUS_NILAI_AKHIR } from "@/lib/assessment/calculatePeluang";

export const DAFTAR_MAPEL: readonly string[] = sumber.meta.mapel_unik;
const MAPEL_DIKENAL: ReadonlySet<string> = new Set(DAFTAR_MAPEL);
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

export interface SelMapel {
  grup: string[][];
  maks: number;
  /** Mapel apa saja boleh (tidak ada daftar calon). */
  bebas: boolean;
}

/** Sel Kepmen yang berlaku untuk satu pilihan; null = tidak ada kelompok / kurikulum belum lengkap. */
export function selMapel(
  kelompok: KelompokMapel | null | undefined,
  kurikulum: MasukanMapel["kurikulum"],
  peminatanK13: MasukanMapel["peminatanK13"],
): SelMapel | null {
  if (!kelompok || !kurikulum) return null;
  if (kurikulum === "k13" && !peminatanK13) return null;
  const kolom =
    kurikulum === "merdeka"
      ? "mapel_grup_merdeka"
      : (`mapel_grup_k13_${peminatanK13!.toLowerCase()}` as "mapel_grup_k13_ipa");
  const grup = kelompok[kolom];
  if (!grup) return null;
  return { grup, maks: kelompok.maks_mapel, bebas: grup.length === 0 && kelompok.bebas };
}

/** Pesan bila isian melanggar batas sel; null = sah. Sel bebas tidak pernah melanggar (diambil yang tertinggi). */
export function pelanggaranBatas(terisi: ReadonlySet<string>, sel: SelMapel): string | null {
  if (sel.bebas) return null;
  let jumlah = 0;
  for (const g of sel.grup) {
    const isi = g.filter((m) => terisi.has(m));
    if (isi.length > 1) return `Pilih salah satu saja dari ${g.join(" atau ")}.`;
    jumlah += isi.length;
  }
  return jumlah > sel.maks ? `Isi paling banyak ${sel.maks} mata pelajaran.` : null;
}

const rata = (a: number[]) => a.reduce((s, n) => s + n, 0) / a.length;

/**
 * P_i satu pilihan. `kelompok` null = prodi belum dipetakan / tanpa kelompok. Pelanggaran batas ditolak
 * lebih dulu lewat pelanggaranBatas; pemilihan nilai tertinggi di sini hanya berpengaruh pada sel bebas.
 */
export function nilaiPendukung(r: number, masukan: MasukanMapel, kelompok: KelompokMapel | null): NilaiPendukung {
  const asumsi: NilaiPendukung = { p: r, pSumber: "asumsi_sama_dengan_rapor", pMapel: [] };
  // SMK: sama untuk semua pilihan (diktum KETIGA), tidak bergantung kelompok prodi.
  if (masukan.jenisSekolah === "smk") {
    return masukan.smk.length ? { p: rata(masukan.smk), pSumber: "smk", pMapel: [] } : asumsi;
  }
  const sel = masukan.jenisSekolah === "sma" ? selMapel(kelompok, masukan.kurikulum, masukan.peminatanK13) : null;
  if (!sel) return asumsi;
  const grup = sel.bebas ? [...masukan.nilaiMapel.keys()].map((m) => [m]) : sel.grup;

  const terbaik = grup.flatMap((g) => {
    const isi = g.flatMap((mapel) => {
      const nilai = masukan.nilaiMapel.get(mapel);
      return nilai === undefined ? [] : [{ mapel, nilai }];
    });
    return isi.sort((a, b) => b.nilai - a.nilai).slice(0, 1);
  });
  const pMapel = terbaik.sort((a, b) => b.nilai - a.nilai).slice(0, sel.maks);
  return pMapel.length ? { p: rata(pMapel.map((m) => m.nilai)), pSumber: "mapel_pendukung", pMapel } : asumsi;
}

/** N_i dan N_i_w70 satu pilihan, plus kolom yang disimpan di assessment_pilihan. */
export function hitungPilihan(
  r: number,
  bonus: number,
  masukan: MasukanMapel,
  kelompok: KelompokMapel | null,
) {
  const { p, pSumber, pMapel } = nilaiPendukung(r, masukan, kelompok);
  const nilaiAkhir = hitungNilaiAkhirV4(r, bonus, { w: RUMUS_NILAI_AKHIR.w, p });
  const nilaiW70 = hitungNilaiAkhirV4(r, bonus, { w: RUMUS_NILAI_AKHIR.wAtas, p });
  return { nilaiAkhir, nilaiW70, label: getNilaiAkhirLabel(nilaiAkhir), pNilai: bulatkanNilai(p), pSumber, pMapel };
}
