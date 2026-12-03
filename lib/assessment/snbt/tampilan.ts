/** Baris tersimpan -> data halaman hasil SNBT. Modul murni. */
import { validasiKomposisi } from "./aturan";
import { bacaKonfigurasi, bannerKebijakan, type SnapshotData } from "./konfigurasi";
import type { BarisPilihanSnbt, BarisSnbt } from "./pengajuan";
import { ringkasanPortofolio, type RingkasanPortofolio } from "./persaingan";
import { JENIS_SUMBER, LABEL_SUMBER, type BarisSkor, type JenisSumber } from "./skor";

export interface TampilanHasilSnbt {
  tahunSeleksi: number;
  banner: string | null;
  disclaimer: string;
  infoPendaftaran: string;
  klasifikasiAktif: boolean;
  peringatan: string[];
  pilihan: BarisPilihanSnbt[];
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
    .map((p) => ({ ...p, rasio: p.rasio === null ? null : Number(p.rasio) }));

  const peringatan: string[] = [];
  if (snbt.pernah_snbp) peringatan.push(cfg.aturan.penjelasan_snbp);
  if (snbt.status_peserta === "di_luar") peringatan.push(`${cfg.aturan.syarat_peserta} Kamu tetap bisa melihat informasi di halaman ini.`);
  if (snbt.daftar_kip) {
    const dilarang = urut.filter((p) => cfg.aturan.kip.jenis_ptn_dilarang.includes(p.jenis_ptn));
    peringatan.push(
      dilarang.length > 0
        ? `${cfg.aturan.kip.pesan} Pilihan yang terdampak: ${dilarang.map((p) => `${p.nama_jurusan} (${p.nama_universitas})`).join(", ")}.`
        : cfg.aturan.kip.pesan,
    );
  }
  peringatan.push(
    ...validasiKomposisi(
      urut.map((p) => ({ id: p.ptn_jurusan_id, jenjang: p.jenjang, namaUniversitas: p.nama_universitas, namaJurusan: p.nama_jurusan })),
      cfg,
    ).peringatan,
  );

  const namaSubtes = new Map(cfg.subtes.map((s) => [s.kode, s]));
  return {
    tahunSeleksi: cfg.tahunSeleksi,
    banner: bannerKebijakan(cfg),
    disclaimer: cfg.disclaimer,
    infoPendaftaran: cfg.aturan.info_pendaftaran,
    klasifikasiAktif: cfg.ambang.disetujui,
    peringatan,
    pilihan: urut,
    portofolio: ringkasanPortofolio(
      urut.map((p) => ({ urutan: p.urutan, label: `${p.jenjang} ${p.nama_jurusan}, ${p.nama_universitas}`, rasio: p.rasio, kategori: p.kategori })),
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
