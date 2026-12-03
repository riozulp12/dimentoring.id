/** Body formulir SNBT -> baris yang disimpan (RPC simpan_assessment_snbt). Modul murni. */
import { diBawahKemenag, penandaPortofolio, validasiKomposisi } from "./aturan";
import { VERSI_MODEL, type KonfigurasiSnbt, type PenandaPortofolio } from "./konfigurasi";
import { kategoriPersaingan, type Kategori } from "./persaingan";
import { validasiSkor, type BarisSkor } from "./skor";

export const STATUS_PESERTA = ["siswa_akhir", "lulusan_3_tahun", "di_luar"] as const;
export type StatusPeserta = (typeof STATUS_PESERTA)[number];

export const LABEL_STATUS_PESERTA: Record<StatusPeserta, string> = {
  siswa_akhir: "Siswa tahun terakhir",
  lulusan_3_tahun: "Lulusan, paling lama 3 tahun terakhir",
  di_luar: "Lulus lebih lama dari itu",
};

/** Baris ptn_jurusan jalur snbt yang dipakai. */
export interface ProdiRow {
  id: string;
  nama_universitas: string;
  nama_jurusan: string;
  jenjang: string;
  rumpun: string | null;
  kuota_tahun_berjalan: number | null;
  jumlah_peminat_tahun_lalu: number | null;
  tahun_data: number;
  rata_rata_nilai_diterima: number | string | null;
}

export interface BarisPilihanSnbt {
  urutan: number;
  ptn_jurusan_id: string;
  nama_universitas: string;
  nama_jurusan: string;
  jenjang: string;
  terindikasi_kemenag: boolean;
  penanda_portofolio: PenandaPortofolio | null;
  rumpun: string | null;
  peminat: number | null;
  daya_tampung: number | null;
  tahun_peminat: number;
  tahun_daya_tampung: number;
  rasio: number | null;
  kategori: Kategori | null;
  /** true = kolom skor diterima kosong di data; nilainya sendiri tidak pernah disalin atau diperkirakan. */
  skor_diterima_kosong: boolean;
}

export interface BarisSnbt {
  konfigurasi_id: string;
  versi_konfigurasi: number;
  versi_model: string;
  tahun_seleksi: number;
  status_peserta: StatusPeserta;
  pernah_snbp: boolean;
  sedang_snbp: boolean;
  daftar_kip: boolean;
  /** Baris snbt_konfigurasi persis saat disubmit, supaya hasil lama tampil apa adanya. */
  konfigurasi_snapshot: Record<string, unknown>;
}

export interface DataPengajuan {
  inputData: Record<string, unknown>;
  snbt: BarisSnbt;
  pilihan: BarisPilihanSnbt[];
  skor: BarisSkor[];
}

export function konfigurasiKeBaris(cfg: KonfigurasiSnbt): Record<string, unknown> {
  return {
    id: cfg.id,
    tahun_seleksi: cfg.tahunSeleksi,
    versi: cfg.versi,
    status_kebijakan: cfg.statusKebijakan,
    diverifikasi_pada: cfg.diverifikasiPada,
    aturan_dari_tahun: cfg.aturanDariTahun,
    jadwal: cfg.jadwal,
    maks_pilihan: cfg.maksPilihan,
    komposisi: cfg.komposisi,
    subtes: cfg.subtes,
    skor_min: cfg.skorMin,
    skor_maks: cfg.skorMaks,
    aturan: cfg.aturan,
    disclaimer: cfg.disclaimer,
    snapshot_data: cfg.snapshotData,
    ambang: cfg.ambang,
  };
}

/** id prodi dari body; null bila bentuknya salah. */
export function idPilihan(body: unknown): string[] | null {
  const pilihan = (body as { pilihan?: unknown } | null)?.pilihan;
  if (!Array.isArray(pilihan) || pilihan.length < 1 || pilihan.length > 4) return null;
  const ids = pilihan.map((p) => (p as { ptnJurusanId?: unknown } | null)?.ptnJurusanId);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return ids.every((id) => typeof id === "string" && UUID.test(id)) ? (ids as string[]) : null;
}

const positif = (v: number | null) => (typeof v === "number" && v > 0 ? v : null);

export function susunPengajuan(
  body: unknown,
  cfg: KonfigurasiSnbt,
  prodi: ProdiRow[],
): { ok: true; data: DataPengajuan } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!(STATUS_PESERTA as readonly unknown[]).includes(b.statusPeserta)) return { ok: false, error: "Pilih status peserta dulu." };
  if (typeof b.pernahSnbp !== "boolean" || typeof b.sedangSnbp !== "boolean") return { ok: false, error: "Jawab pertanyaan soal SNBP dulu." };
  if (typeof b.daftarKip !== "boolean") return { ok: false, error: "Jawab pertanyaan soal KIP Kuliah dulu." };

  const ids = idPilihan(b);
  if (!ids) return { ok: false, error: `Pilih 1 sampai ${cfg.maksPilihan} program studi.` };
  const perId = new Map(prodi.map((p) => [p.id, p]));
  const terpilih = ids.map((id) => perId.get(id));
  if (terpilih.some((p) => !p)) return { ok: false, error: "Salah satu pilihan program studi tidak ditemukan di data SNBT." };
  const urut = terpilih as ProdiRow[];

  const komposisi = validasiKomposisi(
    urut.map((p) => ({ id: p.id, jenjang: p.jenjang, namaUniversitas: p.nama_universitas, namaJurusan: p.nama_jurusan })),
    cfg,
  );
  if (komposisi.galat.length > 0) return { ok: false, error: komposisi.galat.join(" ") };

  const skor = validasiSkor(b.skor, cfg);
  if (!skor.ok) return skor;

  const pilihan = urut.map((p, i): BarisPilihanSnbt => {
    const peminat = positif(p.jumlah_peminat_tahun_lalu);
    const daya = positif(p.kuota_tahun_berjalan);
    return {
      urutan: i + 1,
      ptn_jurusan_id: p.id,
      nama_universitas: p.nama_universitas,
      nama_jurusan: p.nama_jurusan,
      jenjang: p.jenjang,
      terindikasi_kemenag: diBawahKemenag(p.nama_universitas, cfg),
      penanda_portofolio: penandaPortofolio(p.nama_jurusan, cfg),
      rumpun: p.rumpun,
      peminat,
      daya_tampung: daya,
      tahun_peminat: p.tahun_data - 1,
      tahun_daya_tampung: p.tahun_data,
      ...kategoriPersaingan(peminat, daya, cfg.ambang),
      skor_diterima_kosong: p.rata_rata_nilai_diterima === null || p.rata_rata_nilai_diterima === undefined,
    };
  });

  const snbt: BarisSnbt = {
    konfigurasi_id: cfg.id,
    versi_konfigurasi: cfg.versi,
    versi_model: VERSI_MODEL,
    tahun_seleksi: cfg.tahunSeleksi,
    status_peserta: b.statusPeserta as StatusPeserta,
    pernah_snbp: b.pernahSnbp,
    sedang_snbp: b.sedangSnbp,
    daftar_kip: b.daftarKip,
    konfigurasi_snapshot: konfigurasiKeBaris(cfg),
  };

  return {
    ok: true,
    data: {
      inputData: {
        statusPeserta: snbt.status_peserta,
        pernahSnbp: snbt.pernah_snbp,
        sedangSnbp: snbt.sedang_snbp,
        daftarKip: snbt.daftar_kip,
        pilihan: ids,
        skor: skor.skor,
      },
      snbt,
      pilihan,
      skor: skor.skor,
    },
  };
}
