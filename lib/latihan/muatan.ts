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

/**
 * Kunci yang boleh sampai ke klien SESUDAH soal dijawab: hanya bidang yang dikenal per tipe
 * (bentuk di lib/shared/studio-soal/tipe.ts), dengan tipe nilai dipaksa. Bidang lain di JSON
 * kunci (catatan internal, penulis, dsb.) dibuang; tipe yang tidak dikenal = tanpa isi.
 */
export function kunciAman(tipe: string, kunci: unknown): Obj {
  const isi = objek(kunci);
  const aman: Obj = { v: 1 };
  if (tipe === "pilihan_ganda") {
    if (typeof isi.opsi === "string") aman.opsi = isi.opsi;
  } else if (tipe === "majemuk_kompleks") {
    const baris = objek(isi.per_baris);
    aman.per_baris = Object.fromEntries(Object.entries(baris).filter(([, v]) => v === 0 || v === 1));
  } else if (tipe === "isian") {
    aman.rumpang = Object.fromEntries(
      Object.entries(objek(isi.rumpang)).map(([id, r]) => {
        const k = objek(r);
        const rumpang: Obj = { diterima: Array.isArray(k.diterima) ? k.diterima.filter((d) => typeof d === "string") : [] };
        if (typeof k.toleransi === "string" || typeof k.toleransi === "number") rumpang.toleransi = k.toleransi;
        return [id, rumpang];
      }),
    );
  }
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
  const { bacaan } = bahan;
  const hasil = bahan.hasil ? { ...bahan.hasil, kunci: kunciAman(bahan.tipe, bahan.hasil.kunci) } : null;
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
