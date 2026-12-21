/**
 * Cegah soal kembar saat impor (modul MURNI kecuali node:crypto; dipakai server saja).
 *
 * Sidik soal = SHA-256 dari (tipe, redaksi, teks bacaan, pilihan/pernyataan berurutan, label dua kolom),
 * dirapikan HANYA spasinya (rapikanSpasi): beda kapital atau tanda baca = soal berbeda. Kunci dan
 * pembahasan tidak ikut. Gambar di redaksi/bacaan diwakili ciri berkasnya (ukuran, dimensi, tipe),
 * karena media_id selalu baru tiap unggah.
 */
import { createHash } from "node:crypto";
import type { HasilImpor } from "@/lib/shared/studio-soal/impor";
import { LABEL_STATUS_SOAL, type StatusSoal } from "@/lib/shared/studio-soal/studioMentor";
import { rapikanSpasi } from "@/lib/shared/studio-soal/teks";

const sha256 = (isi: Buffer | string) => createHash("sha256").update(isi).digest("hex");

/** Kunci "berkas ini sudah diimpor": isi berkas, bukan namanya. Jalur CSV ikut menghitung bacaan.csv. */
export function sidikBerkas(utama: Buffer | string, bacaan?: string | null): string {
  return bacaan == null ? sha256(utama) : sha256(sha256(utama) + sha256(bacaan));
}

/** media_id -> ciri isi gambar. */
export type CiriGambar = (mediaId: string) => string | undefined;

export interface IsiSoal {
  tipe: string;
  redaksi: string;
  konten: unknown;
}

type Objek = Record<string, unknown>;
const objek = (v: unknown): Objek => (typeof v === "object" && v !== null ? (v as Objek) : {});
const daftar = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const rapi = (v: unknown) => rapikanSpasi(typeof v === "string" ? v : "");

/** Teks bacaan berurutan; blok teks yang bersebelahan digabung supaya pemecahan paragraf tidak berpengaruh. */
function isiBacaan(konten: unknown, ciri: CiriGambar): unknown[] {
  const hasil: unknown[] = [];
  let teks: string[] = [];
  const tutup = () => {
    if (teks.length > 0) hasil.push(rapi(teks.join(" ")));
    teks = [];
  };
  for (const b of daftar(objek(konten).blok).map(objek)) {
    if (b.jenis === "teks") {
      teks.push(String(b.teks ?? ""));
      continue;
    }
    tutup();
    if (b.jenis === "gambar") hasil.push(["gambar", ciri(String(b.media_id)) ?? b.media_id]);
    else hasil.push(["tabel", rapi(b.judul), daftar(b.kepala).map(rapi), daftar(b.baris).map((r) => daftar(r).map(rapi))]);
  }
  tutup();
  return hasil;
}

export function sidikSoal(soal: IsiSoal, bacaan: unknown, ciri: CiriGambar = () => undefined): string {
  const konten = objek(soal.konten);
  const gambar = new Map(daftar(konten.gambar).map((g) => [objek(g).kode, String(objek(g).media_id)]));
  const redaksi = soal.redaksi.replace(/\{\{([^{}]*)\}\}/g, (penanda, kode: string) => {
    const id = gambar.get(kode);
    return id === undefined ? penanda : `{{gambar ${ciri(id) ?? id}}}`;
  });
  const majemuk = soal.tipe === "majemuk_kompleks";
  return sha256(
    JSON.stringify([
      soal.tipe,
      rapi(redaksi),
      bacaan == null ? null : isiBacaan(bacaan, ciri),
      daftar(majemuk ? konten.pernyataan : konten.opsi).map((o) => rapi(objek(o).teks)),
      majemuk ? daftar(konten.label_kolom).map(rapi) : null,
    ]),
  );
}

export interface SoalBank extends IsiSoal {
  id: string;
  status: string;
  penulis_id: string;
  /** konten bacaan, null bila soal mandiri. */
  bacaan: unknown;
}

/**
 * Buang dari hasil susunImpor butir yang kembar dengan soal di bank atau dengan butir sebelumnya di
 * berkas yang sama. Butir dibuang dicatat di `kembar` + peringatan (bukan galat), dan tiap butir yang
 * tersisa diberi `sidik`.
 */
export function saringKembar(
  hasil: HasilImpor,
  bank: SoalBank[],
  opsi: { ciri?: CiriGambar; namaPenulis?: ReadonlyMap<string, string> } = {},
): HasilImpor {
  const lama = new Map<string, SoalBank>();
  for (const s of bank) {
    const sidik = sidikSoal(s, s.bacaan, opsi.ciri);
    if (!lama.has(sidik)) lama.set(sidik, s);
  }
  const bacaanBaru = new Map(hasil.stimulus.map((s) => [s.kode, s.konten]));
  // soal[i] berasal dari baris pratinjau ke-i yang tidak galat (urutan susunImpor).
  const barisLolos = hasil.pratinjau.filter((p) => p.status !== "galat").map((p) => p.baris);
  const diBerkas = new Map<string, number>();
  const kembar: { baris: number; pesan: string }[] = [];

  const soal = hasil.soal.flatMap((s, i) => {
    const baris = barisLolos[i];
    const sidik = sidikSoal(s, s.stimulus_kode ? bacaanBaru.get(s.stimulus_kode) : null, opsi.ciri);
    const ada = lama.get(sidik);
    const sebelumnya = diBerkas.get(sidik);
    if (!ada && sebelumnya === undefined) {
      diBerkas.set(sidik, baris);
      return [{ ...s, sidik }];
    }
    const asal = ada
      ? `soal ${ada.id.slice(0, 8)} (status ${LABEL_STATUS_SOAL[ada.status as StatusSoal] ?? ada.status}, penulis ${opsi.namaPenulis?.get(ada.penulis_id) ?? "tidak diketahui"})`
      : `soal ke-${(sebelumnya as number) - 1} di berkas ini`;
    kembar.push({ baris, pesan: `Soal ke-${baris - 1} sama persis dengan ${asal}. Dilewati.` });
    return [];
  });

  const stimulus = hasil.stimulus.filter((s) => soal.some((x) => x.stimulus_kode === s.kode));
  const dilewati = new Set(kembar.map((k) => k.baris));
  const pratinjau = hasil.pratinjau.map((p) => (dilewati.has(p.baris) ? { ...p, status: "kembar" as const } : p));
  const peringatan = [
    ...hasil.peringatan,
    ...kembar.map((k) => ({ berkas: "soal" as const, baris: k.baris, kolom: "", pesan: k.pesan, tingkat: "peringatan" as const })),
  ];
  return {
    ...hasil,
    soal,
    stimulus,
    pratinjau,
    peringatan,
    kembar: kembar.map((k) => k.pesan),
    ringkasan: {
      ...hasil.ringkasan,
      jumlahOk: soal.length,
      jumlahKembar: kembar.length,
      jumlahPeringatan: pratinjau.filter((p) => p.status === "peringatan").length,
      jumlahBacaan: stimulus.length,
      jumlahBacaanDilewati: hasil.ringkasan.jumlahBacaanDilewati + hasil.stimulus.length - stimulus.length,
    },
  };
}
