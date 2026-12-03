/** Aturan komposisi pilihan dan atribut prodi SNBT, semuanya dibaca dari konfigurasi. Modul murni. */
import type { JenisPtn, KonfigurasiSnbt, PenandaPortofolio } from "./konfigurasi";

const cocok = (pola: string, teks: string) => new RegExp(pola, "i").test(teks);

export function jenisPtn(namaUniversitas: string, cfg: KonfigurasiSnbt): JenisPtn {
  const nama = namaUniversitas.trim();
  if (cocok(cfg.aturan.pola_jenis_ptn.PTKIN, nama)) return "PTKIN";
  return cocok(cfg.aturan.pola_jenis_ptn.Vokasi, nama) ? "Vokasi" : "Akademik";
}

/** Penanda dari NAMA prodi: petunjuk untuk dicek ulang, bukan data resmi. */
export function penandaPortofolio(namaJurusan: string, cfg: KonfigurasiSnbt): PenandaPortofolio | null {
  if (cocok(cfg.aturan.pola_portofolio.olahraga, namaJurusan)) return "olahraga";
  return cocok(cfg.aturan.pola_portofolio.seni, namaJurusan) ? "seni" : null;
}

export interface PilihanDiperiksa {
  id: string;
  jenjang: string;
  namaUniversitas: string;
  namaJurusan: string;
}

export interface HasilKomposisi {
  /** Pelanggaran pasti: memblokir. */
  galat: string[];
  /** Hal yang belum terverifikasi: hanya diberitahukan. */
  peringatan: string[];
}

export function validasiKomposisi(pilihan: PilihanDiperiksa[], cfg: KonfigurasiSnbt): HasilKomposisi {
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
  const sah = cfg.komposisi.some(
    (a) => a.jumlah === n && (a.bebas === true || (a.sarjana === sarjana && a.vokasi === vokasi && d3 >= (a.min_d3 ?? 0))),
  );
  if (!sah) {
    const daftar = cfg.komposisi
      .filter((a) => a.jumlah === n)
      .map((a) => `${a.sarjana} Sarjana + ${a.vokasi} vokasi${a.min_d3 ? ` (minimal ${a.min_d3} D3)` : ""}`);
    galat.push(
      daftar.length > 0
        ? `Komposisi ${n} pilihan belum sesuai. Yang diperbolehkan: ${daftar.join("; ")}.`
        : `Komposisi ${n} pilihan tidak diperbolehkan.`,
    );
  }

  const ptn = pilihan.map((p) => p.namaUniversitas.trim().toLowerCase());
  if (new Set(ptn).size !== ptn.length) {
    peringatan.push("Ada dua program studi di PTN yang sama. Aturan soal ini belum kami verifikasi, cek lagi di laman resmi SNPMB.");
  }
  return { galat, peringatan };
}
