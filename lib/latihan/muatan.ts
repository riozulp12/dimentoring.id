/**
 * Muatan soal untuk klien — modul MURNI. Prinsipnya daftar-izin: hanya field yang
 * disebut di sini yang keluar. Kunci & pembahasan HANYA ikut lewat `hasil`, yang
 * cuma dibuat untuk soal yang sudah dijawab. Bentuk soal/bacaan/media sengaja sama
 * dengan props TampilanSoal (mode siswa).
 */
import { daftarGambar, mediaDariKonten, penandaGambar, type MediaTampil } from "@/lib/shared/studio-soal/gambar";
import type { BlokStimulus } from "@/lib/shared/studio-soal/tipe";

export interface HasilSoalMuatan {
  jawaban: unknown;
  benar: boolean;
  kunci: unknown;
  pembahasan: string;
}

export interface SoalMuatan {
  soalId: string;
  urutan: number;
  tipe: string;
  redaksi: string;
  konten: Record<string, unknown>;
  bacaan: BlokStimulus[] | null;
  /** media_id -> alamat bertanda tangan, hanya untuk gambar yang boleh dilihat saat ini. */
  media: Record<string, MediaTampil>;
  dijawab: boolean;
  hasil: HasilSoalMuatan | null;
}

type Obj = Record<string, unknown>;
const objek = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const daftar = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(objek) : []);

function kontenAman(tipe: string, konten: unknown, kodeBoleh: Set<string>): Obj {
  const isi = objek(konten);
  const aman: Obj = { v: 1 };
  if (tipe === "pilihan_ganda") aman.opsi = daftar(isi.opsi).map(({ label, teks }) => ({ label, teks }));
  if (tipe === "majemuk_kompleks") {
    aman.label_kolom = Array.isArray(isi.label_kolom) ? isi.label_kolom.map(String) : [];
    aman.pernyataan = daftar(isi.pernyataan).map(({ id, teks }) => ({ id, teks }));
  }
  if (tipe === "isian") aman.rumpang = daftar(isi.rumpang).map(({ id, jenis }) => ({ id, jenis }));
  const gambar = daftarGambar(konten).filter((g) => kodeBoleh.has(g.kode));
  if (gambar.length > 0) aman.gambar = gambar;
  return aman;
}

export interface BahanSoal {
  soalId: string;
  urutan: number;
  tipe: string;
  redaksi: string;
  konten: unknown;
  bacaan: BlokStimulus[] | null;
  hasil: HasilSoalMuatan | null;
}

/**
 * Susun satu soal tanpa alamat gambar. `media` diisi pemanggil dari `mediaPerlu`.
 * Gambar yang penandanya hanya ada di pembahasan ditahan sampai soalnya dijawab.
 */
export function susunSoal(bahan: BahanSoal): { soal: Omit<SoalMuatan, "media">; mediaPerlu: string[] } {
  const { hasil, bacaan } = bahan;
  const kodeBoleh = new Set([...penandaGambar(bahan.redaksi), ...(hasil ? penandaGambar(hasil.pembahasan) : [])]);
  const konten = kontenAman(bahan.tipe, bahan.konten, kodeBoleh);
  return {
    soal: {
      soalId: bahan.soalId,
      urutan: bahan.urutan,
      tipe: bahan.tipe,
      redaksi: bahan.redaksi,
      konten,
      bacaan,
      dijawab: hasil !== null,
      hasil,
    },
    mediaPerlu: [...mediaDariKonten(konten), ...mediaDariKonten({ blok: bacaan })],
  };
}
