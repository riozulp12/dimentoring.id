/**
 * Konfigurasi Assessment SNBT per tahun seleksi (tabel snbt_konfigurasi,
 * db/add_assessment_snbt_a1.sql). Aturan, jadwal, dan teks aturan TIDAK ditanam
 * di kode: modul ini hanya membaca dan memeriksa bentuk barisnya. Modul murni.
 */

/** Naikkan saat cara menghitung/menyusun hasil berubah; tersimpan di setiap hasil. */
export const VERSI_MODEL = "snbt-persaingan-a1.2";

/** Label keketatan mengikuti SNBP, jadi disclaimernya di kode; kolom disclaimer tidak ditampilkan. */
export const DISCLAIMER_SNBT =
  "Label dan ambang keketatan sama dengan Assessment SNBP, dihitung dari peminat tahun lalu dibanding daya tampung, dan bukan jaminan seleksi.";

export type StatusKebijakan = "resmi" | "dugaan" | "belum_diumumkan";
export type PenandaPortofolio = "seni" | "olahraga";

export interface AturanKomposisi {
  jumlah: number;
  bebas?: boolean;
  sarjana?: number;
  vokasi?: number;
  min_d3?: number;
}

export interface AturanSnbt {
  info_pendaftaran: string;
  penjelasan_snbp: string;
  syarat_peserta: string;
  kip: { pesan: string };
  /** Pola nama PTN di bawah Kementerian Agama; hanya untuk peringatan KIP Kuliah. */
  pola_uin: string;
  /** Lebih dari ini diblokir; komposisi lain di luar tabel cuma diperingatkan. */
  maks_sarjana: number;
  pola_portofolio: { seni: string; olahraga: string };
}

export interface SnapshotData {
  tahun_daya_tampung: number;
  tahun_peminat: number;
  definisi_peminat: string;
  sumber: string;
  tanggal_ambil: string;
  catatan_daya_tampung?: string;
}

export interface SubtesSnbt {
  kode: string;
  nama: string;
  urutan: number;
}

export interface KonfigurasiSnbt {
  id: string;
  tahunSeleksi: number;
  versi: number;
  statusKebijakan: StatusKebijakan;
  diverifikasiPada: string | null;
  /** Tahun asal aturan yang dipakai (beda dari tahunSeleksi bila belum diumumkan). */
  aturanDariTahun: number;
  jadwal: Record<string, string | null>;
  maksPilihan: number;
  komposisi: AturanKomposisi[];
  subtes: SubtesSnbt[];
  skorMin: number;
  skorMaks: number;
  aturan: AturanSnbt;
  disclaimer: string;
  snapshotData: SnapshotData;
}

/** Satu-satunya bagian konfigurasi yang dikirim ke browser: hanya yang dipakai formulir. */
export type KonfigurasiForm = Pick<
  KonfigurasiSnbt,
  "tahunSeleksi" | "statusKebijakan" | "aturanDariTahun" | "jadwal" | "maksPilihan" | "komposisi"
> & {
  aturan: Pick<AturanSnbt, "info_pendaftaran" | "maks_sarjana" | "pola_portofolio">;
  snapshotData: Pick<SnapshotData, "tahun_peminat" | "tahun_daya_tampung">;
};

/** Disalin field per field, supaya catatan internal (termasuk kunci tambahan di JSONB) tidak ikut. */
export function konfigurasiUntukForm(cfg: KonfigurasiSnbt): KonfigurasiForm {
  const { aturan, snapshotData } = cfg;
  return {
    tahunSeleksi: cfg.tahunSeleksi,
    statusKebijakan: cfg.statusKebijakan,
    aturanDariTahun: cfg.aturanDariTahun,
    jadwal: cfg.jadwal,
    maksPilihan: cfg.maksPilihan,
    komposisi: cfg.komposisi.map(({ jumlah, bebas, sarjana, vokasi, min_d3 }) => ({ jumlah, bebas, sarjana, vokasi, min_d3 })),
    aturan: {
      info_pendaftaran: aturan.info_pendaftaran,
      maks_sarjana: aturan.maks_sarjana,
      pola_portofolio: { seni: aturan.pola_portofolio.seni, olahraga: aturan.pola_portofolio.olahraga },
    },
    snapshotData: { tahun_peminat: snapshotData.tahun_peminat, tahun_daya_tampung: snapshotData.tahun_daya_tampung },
  };
}

const objek = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Baris mentah snbt_konfigurasi -> konfigurasi; null bila bentuknya tidak bisa dipakai. */
export function bacaKonfigurasi(baris: unknown): KonfigurasiSnbt | null {
  if (!objek(baris)) return null;
  const { komposisi, subtes, aturan, snapshot_data: snapshot } = baris;
  if (!Array.isArray(komposisi) || !Array.isArray(subtes)) return null;
  if (!objek(aturan) || !objek(aturan.kip) || !objek(aturan.pola_portofolio)) return null;
  if (typeof aturan.pola_uin !== "string" || !Number.isInteger(aturan.maks_sarjana)) return null;
  if (!objek(snapshot)) return null;
  // Tahun data menentukan baris ptn_jurusan yang dipakai dan tahun yang ditampilkan.
  if (!Number.isInteger(snapshot.tahun_daya_tampung) || !Number.isInteger(snapshot.tahun_peminat)) return null;
  const skorMin = Number(baris.skor_min);
  const skorMaks = Number(baris.skor_maks);
  const maksPilihan = Number(baris.maks_pilihan);
  if (!Number.isFinite(skorMin) || !Number.isFinite(skorMaks) || !(maksPilihan >= 1 && maksPilihan <= 4)) return null;

  return {
    id: String(baris.id),
    tahunSeleksi: Number(baris.tahun_seleksi),
    versi: Number(baris.versi),
    statusKebijakan: baris.status_kebijakan as StatusKebijakan,
    diverifikasiPada: (baris.diverifikasi_pada as string | null) ?? null,
    aturanDariTahun: Number(baris.aturan_dari_tahun),
    jadwal: objek(baris.jadwal) ? (baris.jadwal as Record<string, string | null>) : {},
    maksPilihan,
    komposisi: komposisi as AturanKomposisi[],
    subtes: [...(subtes as SubtesSnbt[])].sort((a, b) => a.urutan - b.urutan),
    skorMin,
    skorMaks,
    aturan: aturan as unknown as AturanSnbt,
    disclaimer: String(baris.disclaimer ?? ""),
    snapshotData: snapshot as unknown as SnapshotData,
  };
}

export function bannerKebijakan(cfg: Pick<KonfigurasiSnbt, "statusKebijakan" | "aturanDariTahun" | "tahunSeleksi">): string | null {
  if (cfg.statusKebijakan !== "belum_diumumkan") return null;
  return `Berdasarkan aturan ${cfg.aturanDariTahun}; aturan ${cfg.tahunSeleksi} belum diumumkan.`;
}
