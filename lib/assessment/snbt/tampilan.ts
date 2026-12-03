/** Baris tersimpan -> data halaman hasil SNBT. Modul murni. */
import { infoKomposisi } from "./aturan";
import { bacaKonfigurasi, bannerKebijakan, type SnapshotData } from "./konfigurasi";
import type { BarisPilihanSnbt, BarisSnbt } from "./pengajuan";
import { keketatanSnbt, ringkasanPortofolio, type RingkasanPortofolio } from "./persaingan";
import { JENIS_SUMBER, LABEL_SUMBER, type BarisSkor, type JenisSumber } from "./skor";

export type PilihanTampil = BarisPilihanSnbt & { keketatan: { score: number; label: string } | null };

export interface TampilanHasilSnbt {
  tahunSeleksi: number;
  banner: string | null;
  /** Fakta singkat dari aturan konfigurasi. */
  info: string[];
  pilihan: PilihanTampil[];
  portofolio: RingkasanPortofolio;
  skor: { jenisSumber: JenisSumber; label: string; butir: { subtes: string; skor: number }[] }[];
  snapshotData: SnapshotData;
}

export function susunTampilanHasil(snbt: BarisSnbt, pilihan: BarisPilihanSnbt[], skor: BarisSkor[]): TampilanHasilSnbt | null {
  const cfg = bacaKonfigurasi(snbt.konfigurasi_snapshot);
  if (!cfg) return null;
  // numeric dari database datang sebagai string.
  const urut = [...pilihan]
    .sort((a, b) => a.urutan - b.urutan)
    // Label dihitung saat tampil; kategori yang tersimpan di hasil lama tidak dipakai.
    .map((p) => ({ ...p, rasio: p.rasio === null ? null : Number(p.rasio), keketatan: keketatanSnbt(p.peminat, p.daya_tampung) }));

  const komposisi = infoKomposisi(urut.map((p) => ({ id: p.ptn_jurusan_id, jenjang: p.jenjang })), cfg);
  const terdampak = urut.filter((p) => p.terindikasi_kemenag).map((p) => `Pilihan ${p.urutan}`);
  const info = [
    ...(komposisi ? [komposisi] : []),
    cfg.aturan.penjelasan_snbp,
    terdampak.length > 0 ? `${cfg.aturan.kip.pesan} Terdampak: ${terdampak.join(", ")}.` : cfg.aturan.kip.pesan,
  ];

  const namaSubtes = new Map(cfg.subtes.map((s) => [s.kode, s]));
  return {
    tahunSeleksi: cfg.tahunSeleksi,
    banner: bannerKebijakan(cfg),
    info,
    pilihan: urut,
    portofolio: ringkasanPortofolio(
      urut.map((p) => ({ urutan: p.urutan, label: `${p.jenjang} ${p.nama_jurusan}, ${p.nama_universitas}`, rasio: p.rasio, tingkat: p.keketatan?.label ?? null })),
    ),
    skor: JENIS_SUMBER.map((jenisSumber) => ({
      jenisSumber,
      label: LABEL_SUMBER[jenisSumber],
      butir: skor
        .filter((s) => s.jenis_sumber === jenisSumber)
        .sort((a, b) => (namaSubtes.get(a.subtes)?.urutan ?? 99) - (namaSubtes.get(b.subtes)?.urutan ?? 99))
        .map((s) => ({ subtes: namaSubtes.get(s.subtes)?.nama ?? s.subtes, skor: Number(s.skor) })),
    })).filter((g) => g.butir.length > 0),
    snapshotData: cfg.snapshotData,
  };
}
