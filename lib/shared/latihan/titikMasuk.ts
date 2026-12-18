/**
 * Titik masuk Paket Latihan di aplikasi siswa: aturan tampil/sembunyi, urutan relevansi, dan batas jumlah card.
 * Hanya logika tampilan murni (tanpa akses data); yang ditagih dan hak akses tetap diputuskan server.
 */

import type { KartuRekomendasi } from "../kartuRekomendasi";
import { namaSubtesResmi } from "../mapelSubtesOptions";

/** Bentuk paket yang dibutuhkan penawaran (subset KartuPaket di lib/latihan/katalogPaket.ts). */
export interface PaketRingkas {
  id: string;
  nama: string;
  cakupan: "subtes" | "pilihan" | "semua";
  tingkat: "reguler" | "hots";
  /** Nama subtes yang dicakup; kosong untuk 'semua'. */
  isi: string[];
  harga: number;
  hemat: number;
  dimiliki: boolean;
}

export interface KelasRingkas {
  id: string;
  nama: string;
  /** Nama subtes yang dicakup kelas; kosong bila tidak ada pemetaan. */
  subtes: string[];
}

/** "Latihan Lebih Lengkap": paket yang ditawarkan (kosong = section tidak dirender). */
export interface LatihanLengkap {
  /** Subtes dengan skor terendah di antara yang belum dimiliki; null = belum diketahui. */
  subtesTerlemah: string | null;
  paket: PaketRingkas[];
}

/**
 * Isi penawaran di layar hasil latihan; dihitung di server, dikirim apa adanya ke tampilan.
 * `subtesTerlemah`, `rekomendasiPaket`, `rekomendasiKelas` = blok di bawah rekap; `paket` dan `kelas` = panel.
 */
export interface PenawaranHasil {
  /** Subtes dengan skor terendah (atau subtes latihan ini bila belum ada pembanding). */
  subtesTerlemah: string | null;
  rekomendasiPaket: PaketRingkas[];
  rekomendasiKelas: KartuRekomendasi | null;
  /** Paket untuk panel; tidak mengulang rekomendasiPaket. */
  paket: PaketRingkas[];
  /** Kelas lain untuk panel; tidak mengulang rekomendasiKelas. */
  kelas: KartuRekomendasi[];
}

export const MAKS_PAKET_LATIHAN = 3;
export const MAKS_PAKET_REKOMENDASI = 2;

/** Ajakan BELI paket hanya bila penjualan aktif, atau pengguna admin (untuk uji). Card kelas tidak memakai ini. */
export const bolehTampilPaket = (k: { penjualanAktif: boolean; admin: boolean }): boolean => k.penjualanAktif || k.admin;

/** Pencocokan nama subtes tak peka huruf besar dan spasi tepi; dipakai di semua pembanding. */
const norm = (s: string) => namaSubtesResmi(s).trim().toLowerCase();

type AksesRingkas = { cakupan: "subtes" | "semua"; subtes: string | null; tingkat: "reguler" | "hots"; sumber: "bayar" | "bonus_kelas" | "admin" };

/** Siswa punya akses BERBAYAR (beli/admin) sama sekali. Bonus kelas tidak dihitung: itu bukan pembelian paket. */
export const punyaAksesBerbayar = (akses: readonly Pick<AksesRingkas, "sumber">[]): boolean =>
  akses.some((a) => a.sumber === "bayar" || a.sumber === "admin");

/** Paket tidak perlu ditawarkan: sudah dimiliki, atau seluruh cakupannya (di tingkat yang sama) sudah tertutup akses berbayar. */
export function sudahTercakup(paket: PaketRingkas, akses: readonly AksesRingkas[]): boolean {
  if (paket.dimiliki) return true;
  const berbayar = akses.filter((a) => (a.sumber === "bayar" || a.sumber === "admin") && a.tingkat === paket.tingkat);
  if (berbayar.some((a) => a.cakupan === "semua")) return true;
  if (paket.cakupan === "semua" || paket.isi.length === 0) return false;
  const punyaSubtes = new Set(berbayar.flatMap((a) => (a.subtes ? [norm(a.subtes)] : [])));
  return paket.isi.every((nama) => punyaSubtes.has(norm(nama)));
}

const mencakup = (isi: readonly string[], subtes: string) => isi.some((n) => norm(n) === norm(subtes));

/** 0 = satu subtes itu, 1 = gabungan yang memuatnya, 2 = semua subtes, 3 = tidak mencakup. */
function peringkatPaket(p: PaketRingkas, subtes: string | null): number {
  if (p.cakupan === "semua") return 2;
  if (subtes === null) return p.cakupan === "subtes" ? 0 : 1;
  if (!mencakup(p.isi, subtes)) return 3;
  return p.cakupan === "subtes" ? 0 : 1;
}

/**
 * Paket yang relevan dengan subtes terlemah: yang mencakupnya dulu (satuan, gabungan, semua), lalu termurah.
 * Paket yang sudah dimiliki dibuang; paket yang tidak mencakup subtes itu tidak ikut (kecuali subtes tidak diketahui).
 */
export function urutkanPaketRelevan(paket: readonly PaketRingkas[], subtes: string | null): PaketRingkas[] {
  return paket
    .filter((p) => !p.dimiliki && peringkatPaket(p, subtes) < 3)
    .sort((a, b) => peringkatPaket(a, subtes) - peringkatPaket(b, subtes) || a.harga - b.harga || a.nama.localeCompare(b.nama, "id"));
}

/**
 * Isi "Latihan Lebih Lengkap": sampai 3 paket yang relevan dengan subtes itu, dengan satu tempat untuk paket
 * "semua subtes" bila ada. Subtes tidak diketahui = paket satuan termurah dulu, tetap ditambah paket semua.
 */
export function pilihPaketLengkap(paket: readonly PaketRingkas[], subtes: string | null): PaketRingkas[] {
  const relevan = urutkanPaketRelevan(paket, subtes);
  const semua = relevan.filter((p) => p.cakupan === "semua").slice(0, 1);
  return [...relevan.filter((p) => p.cakupan !== "semua").slice(0, MAKS_PAKET_LATIHAN - semua.length), ...semua];
}

/**
 * Kartu rekomendasi di rekap: paket termurah yang mencakup subtes, lalu paket gabungan/semua yang paling hemat
 * (hanya bila benar-benar lebih hemat dari membeli satuan).
 */
export function pilihRekomendasiPaket(paket: readonly PaketRingkas[], subtes: string | null): PaketRingkas[] {
  const relevan = urutkanPaketRelevan(paket, subtes);
  const termurah = [...relevan].sort((a, b) => a.harga - b.harga || a.nama.localeCompare(b.nama, "id"))[0];
  if (!termurah) return [];
  const terhemat = relevan.filter((p) => p.id !== termurah.id && p.hemat > 0).sort((a, b) => b.hemat - a.hemat || a.harga - b.harga)[0];
  return [termurah, ...(terhemat ? [terhemat] : [])].slice(0, MAKS_PAKET_REKOMENDASI);
}

/** Kelas yang memuat subtes itu dulu; sisanya mengikuti urutan katalog (sort stabil). */
export function urutkanKelasRelevan<T extends Pick<KelasRingkas, "subtes">>(kelas: readonly T[], subtes: string | null): T[] {
  const cocok = (k: T) => (subtes !== null && mencakup(k.subtes, subtes) ? 0 : 1);
  return kelas.map((k, i) => ({ k, i })).sort((a, b) => cocok(a.k) - cocok(b.k) || a.i - b.i).map((x) => x.k);
}

/** Hasil satu latihan selesai (riwayat atau latihan yang baru dikerjakan). */
export interface SkorSubtes {
  subtesNama: string;
  benar: number;
  total: number;
}

/** Subtes dengan persentase benar terendah (hasil digabung per subtes); seri dimenangkan subtes yang lebih dulu muncul. null bila kosong. */
export function subtesTerlemah(skor: readonly SkorSubtes[]): string | null {
  const per = new Map<string, { nama: string; benar: number; total: number }>();
  for (const s of skor) {
    if (s.total <= 0) continue;
    const kunci = norm(s.subtesNama);
    const lama = per.get(kunci) ?? { nama: s.subtesNama, benar: 0, total: 0 };
    per.set(kunci, { nama: lama.nama, benar: lama.benar + s.benar, total: lama.total + s.total });
  }
  let terbaik: { nama: string; rasio: number } | null = null;
  for (const v of per.values()) {
    const rasio = v.benar / v.total;
    if (!terbaik || rasio < terbaik.rasio) terbaik = { nama: v.nama, rasio };
  }
  return terbaik?.nama ?? null;
}

/** Baris kecil di kartu subtes daftar Latihan Soal: hanya bila penjualan aktif, subtes tersedia, dan siswa belum punya akses subtes itu. */
export function tampilBarisPaketKartu(a: { tampilPaket: boolean; tersedia: boolean; punyaAkses: boolean; sisaGratis: number }): boolean {
  return a.tampilPaket && a.tersedia && !a.punyaAkses && a.sisaGratis > 0;
}

export const teksSisaGratis = (n: number) => `${n} latihan gratis tersisa`;

/** Paket termurah (harga, lalu nama) dari daftar yang sedang dijual; null bila kosong atau tanpa harga sah. */
export function paketTermurah<T extends Pick<PaketRingkas, "id" | "nama" | "harga">>(paket: readonly T[]): T | null {
  const sah = paket.filter((p) => Number.isFinite(p.harga) && p.harga > 0);
  return [...sah].sort((a, b) => a.harga - b.harga || a.nama.localeCompare(b.nama, "id"))[0] ?? null;
}

/** Kartu Akses Penuh di langkah 1: boleh ditawarkan, atau sudah dibeli (akses yang dibeli tidak disembunyikan saklar). */
export const tampilKartuAksesPenuh = (a: { bolehPaket: boolean; punyaAksesBeli: boolean }): boolean => a.bolehPaket || a.punyaAksesBeli;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** ?produk=<uuid> di /latihan/paket: hanya dihormati bila UUID sah dan paketnya sedang dijual; selain itu diabaikan. Hanya menyorot. */
export function produkSorot(param: string | string[] | undefined, dijual: readonly { id: string }[]): string | null {
  if (typeof param !== "string" || !UUID.test(param)) return null;
  return dijual.some((p) => p.id === param) ? param : null;
}
