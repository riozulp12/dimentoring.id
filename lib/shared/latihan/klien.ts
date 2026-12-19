/**
 * Logika layar latihan di browser — modul MURNI (fetch disuntikkan). Tidak ada
 * penilaian di sini: benar/salah, kunci, dan kuota selalu dari server.
 */

import { tanggalAkhirAkses } from "@/lib/shared/latihan/paket";

export type JawabanSiswa = { opsi: string } | { per_baris: Record<string, number> } | { rumpang: Record<string, string> };

export const PESAN_STOK_KOSONG = "Soal subtes ini belum tersedia, coba subtes lain.";
/** Sisa soal baru satu subtes, ditampilkan sebelum latihan dimulai (hanya bila latihan berikutnya akan mengulang). */
export const teksSoalBaru = (baru: number): string =>
  baru <= 0
    ? "Kamu sudah mengerjakan semua soal di subtes ini. Latihan berikutnya akan mengulang soal."
    : `Soal baru di subtes ini tinggal ${baru}. Latihan berikutnya akan memuat beberapa soal yang pernah kamu kerjakan.`;
export const PESAN_BONUS_HABIS = "Kuota bonus subtes ini sudah terpakai.";
export const PESAN_PUTUS = "Tidak bisa terhubung. Cek internetmu lalu coba lagi.";
const PESAN_GAGAL = "Ada gangguan. Coba lagi sebentar, ya.";
const PESAN_KLAIM_GAGAL = "Latihanmu sebelumnya belum tersimpan ke akun. Coba lagi, ya.";

export interface SubtesPilihan {
  id: string;
  nama: string;
  /** true = minimal 1 soal terpublikasi. Jumlah soal tidak pernah dikirim ke browser. */
  tersedia: boolean;
}

/** Latihan yang belum selesai milik pemanggil; hanya hitungan, tanpa isi soal. */
export interface SesiBerjalan {
  sesiId: string;
  subtes: { id: string; nama: string };
  dijawab: number;
  jumlahSoal: number;
}

export type AksiMulai =
  | { aksi: "buka"; sesiId: string }
  | { aksi: "masuk" }
  | { aksi: "paket" }
  | { aksi: "bonus_habis"; teks: string; paket: boolean }
  | { aksi: "batas_akun"; teks: string }
  | { aksi: "verifikasi"; teks: string }
  | { aksi: "captcha"; teks: string }
  | { aksi: "pesan"; teks: string };

type Obj = Record<string, unknown>;
const objek = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const daftar = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(objek) : []);

/** Terjemahkan respons POST /api/latihan/mulai menjadi langkah berikutnya. */
export function tafsirMulai(status: number, body: unknown): AksiMulai {
  const b = objek(body);
  if (status === 200 && typeof b.sesiId === "string") {
    return { aksi: "buka", sesiId: b.sesiId };
  }
  if (b.kode === "kuota_bonus_habis") return { aksi: "bonus_habis", teks: PESAN_BONUS_HABIS, paket: b.tawarkanPaket === true };
  if (b.kode === "kuota_habis") return { aksi: b.perluLogin === true ? "masuk" : "paket" };
  if (b.kode === "batas_pengunjung_baru") return { aksi: "masuk" };
  if (b.kode === "batas_akun_baru" && typeof b.error === "string") return { aksi: "batas_akun", teks: b.error };
  if (b.kode === "email_belum_terverifikasi" && typeof b.error === "string") return { aksi: "verifikasi", teks: b.error };
  if (b.kode === "captcha" && typeof b.error === "string") return { aksi: "captcha", teks: b.error };
  if (b.kode === "soal_belum_tersedia") return { aksi: "pesan", teks: PESAN_STOK_KOSONG };
  return { aksi: "pesan", teks: typeof b.error === "string" ? b.error : PESAN_GAGAL };
}

export type Ambil = (url: string, init?: RequestInit) => Promise<Response>;

/** POST JSON; null = jaringan putus. Content-Type wajib (penjaga CSRF server). */
export async function kirimJson(ambil: Ambil, url: string, isi: unknown): Promise<{ status: number; body: unknown } | null> {
  try {
    const r = await ambil(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(isi) });
    return { status: r.status, body: await r.json().catch(() => null) };
  } catch {
    return null;
  }
}

/**
 * Sesudah login, latihan anonim harus pindah ke akun SEBELUM latihan baru dimulai.
 * klaim() berbagi satu permintaan; bila gagal, pemanggilan berikutnya mencoba lagi.
 * Hasilnya true, atau langkah yang harus ditampilkan sebagai ganti memulai latihan.
 */
export function buatAlurLatihan({ ambil, perluKlaim }: { ambil: Ambil; perluKlaim: boolean }) {
  let berjalan: Promise<true | AksiMulai> | null = null;
  function klaim(): Promise<true | AksiMulai> {
    if (!perluKlaim) return Promise.resolve(true);
    berjalan ??= kirimJson(ambil, "/api/latihan/klaim", {}).then((r): true | AksiMulai => {
      if (r?.status === 200) return true;
      berjalan = null;
      const aksi = r ? tafsirMulai(r.status, r.body) : null;
      const khusus = aksi?.aksi === "batas_akun" || aksi?.aksi === "verifikasi";
      return khusus ? aksi : { aksi: "pesan", teks: PESAN_KLAIM_GAGAL };
    });
    return berjalan;
  }
  async function mulai(subtesId: string, captchaToken?: string): Promise<AksiMulai> {
    const diklaim = await klaim();
    if (diklaim !== true) return diklaim;
    const r = await kirimJson(ambil, "/api/latihan/mulai", captchaToken ? { subtesId, captchaToken } : { subtesId });
    return r ? tafsirMulai(r.status, r.body) : { aksi: "pesan", teks: PESAN_PUTUS };
  }
  /** Satu ketukan pada kartu subtes. Lanjutan dan "belum tersedia" diputuskan sebelum jatah diperiksa. */
  async function pilih(
    subtes: SubtesPilihan,
    berjalan: SesiBerjalan[],
    captchaToken?: string,
  ): Promise<AksiMulai | { aksi: "kosong"; teks: string }> {
    const lanjutan = berjalan.find((s) => s.subtes.id === subtes.id);
    if (lanjutan) return { aksi: "buka", sesiId: lanjutan.sesiId };
    if (!subtes.tersedia) return { aksi: "kosong", teks: `Soal ${subtes.nama} belum tersedia. Coba subtes lain.` };
    const r = await mulai(subtes.id, captchaToken);
    // Jatah terpakai latihan yang masih jalan: bukan saatnya mengajak masuk.
    if (r.aksi === "masuk" && berjalan.length > 0) {
      return { aksi: "pesan", teks: `Selesaikan dulu latihan ${berjalan[0].subtes.nama} yang belum selesai, ya.` };
    }
    return r;
  }
  return { klaim, mulai, pilih };
}

/** true = semua bagian soal sudah diisi (server tetap memvalidasi sendiri). */
export function jawabanLengkap(tipe: string, konten: unknown, jawaban: JawabanSiswa | null): boolean {
  const j = objek(jawaban);
  const isi = objek(konten);
  if (tipe === "pilihan_ganda") return typeof j.opsi === "string";
  if (tipe === "majemuk_kompleks") {
    const pilih = objek(j.per_baris);
    return daftar(isi.pernyataan).every((p) => typeof pilih[p.id as string] === "number");
  }
  const terisi = objek(j.rumpang);
  return daftar(isi.rumpang).every((r) => String(terisi[r.id as string] ?? "").trim() !== "");
}

export interface BarisIsi {
  /** Kosong untuk pilihan ganda (satu baris saja). */
  label: string;
  teks: string;
  /** true = teks dari soal (boleh memuat rumus/gambar); false = ketikan siswa, tampil apa adanya. */
  kaya: boolean;
}

/** Jawaban siswa ATAU kunci (bentuknya sama kecuali isian: kunci berisi `diterima`). */
export function barisIsi(tipe: string, konten: unknown, sumber: unknown): BarisIsi[] {
  const isi = objek(konten);
  const s = objek(sumber);
  if (tipe === "pilihan_ganda") {
    const opsi = daftar(isi.opsi).find((o) => o.label === s.opsi);
    return [{ label: "", teks: opsi ? `${opsi.label}. ${opsi.teks}` : "(kosong)", kaya: true }];
  }
  if (tipe === "majemuk_kompleks") {
    const kolom = Array.isArray(isi.label_kolom) ? isi.label_kolom.map(String) : [];
    return daftar(isi.pernyataan).map((p, i) => {
      const k = objek(s.per_baris)[p.id as string];
      return { label: `Pernyataan ${i + 1}`, teks: k === 0 || k === 1 ? kolom[k] || `Kolom ${k + 1}` : "(kosong)", kaya: false };
    });
  }
  return daftar(isi.rumpang).map((r, i) => {
    const v = objek(s.rumpang)[r.id as string];
    const diterima = objek(v).diterima;
    const teks = Array.isArray(diterima) ? diterima.filter((d) => String(d).trim() !== "").join(" atau ") : String(v ?? "");
    return { label: `Kotak ${i + 1}`, teks: teks || "(kosong)", kaya: false };
  });
}

export type KondisiKartu =
  | "lanjutkan"
  | "belum_tersedia"
  | "sudah_beli"
  | "bonus_habis"
  | "jatah_gratis"
  | "habis"
  | "sisa_kuota"
  | "belum_pernah";

/**
 * Akses Paket Latihan per id subtes. `tanpaBatas` = ada akses yang DIBELI tanpa batas waktu (mengalahkan yang lain).
 * Selain itu `sampai` = tanggal paling lambat; null = hanya bonus yang mengikuti kelas.
 */
export type AksesKartu = Record<
  string,
  {
    sampai: string | null;
    tanpaBatas: boolean;
    /**
     * Hanya bila akses reguler subtes ini SEMATA-MATA bonus kelas (pembeli/admin tidak dibatasi).
     * `aksesLain` = siswa juga punya akses bayar/admin pada tingkat lain (mis. HOTS): kuota bonus hanya soal reguler.
     */
    bonus?: { sisa: number; kuota: number; aksesLain?: boolean };
  }
>;

/** Teks kuota bonus pada kartu subtes. */
export const teksBonus = (b: { sisa: number; kuota: number; aksesLain?: boolean }): string =>
  b.sisa <= 0
    ? b.aksesLain
      ? "Kuota bonus soal reguler sudah terpakai"
      : "Kuota bonus subtes ini sudah terpakai"
    : `Bonus kelas: sisa ${b.sisa} dari ${b.kuota} soal`;

/** Semua subtes yang bisa dikerjakan sudah terbuka lewat akses: jatah gratis tidak relevan lagi. */
export const semuaSubtesTerbuka = (subtes: readonly SubtesPilihan[], akses: AksesKartu): boolean =>
  Object.keys(akses).length > 0 && subtes.every((s) => !s.tersedia || akses[s.id]);

export const labelAkses = (sampai: string | null, tanpaBatas = false): string =>
  tanpaBatas
    ? "Akses tanpa batas waktu"
    : sampai === null
      ? "Akses selama kelasmu berjalan (maksimal 120 hari sejak daftar)"
      : `Akses sampai ${tanggalAkhirAkses(sampai)}`;

/** Kondisi kartu subtes di dashboard. `sudahBeli` = punya akses Paket Latihan. */
export function kondisiKartu(k: {
  tersedia: boolean;
  berjalan: boolean;
  pernah: boolean;
  /** Sisa jatah latihan GRATIS. */
  sisa: number;
  sudahBeli?: boolean;
  bonusHabis?: boolean;
  /** Ada akses bayar/admin pada tingkat lain: kuota bonus reguler yang habis tidak menutup kartu. */
  aksesLain?: boolean;
}): KondisiKartu {
  if (k.berjalan) return "lanjutkan";
  if (!k.tersedia) return "belum_tersedia";
  // Bonus reguler habis tanpa akses bayar/admin: jatah gratis (bila masih ada) tetap bisa dipakai; selain itu tawarkan paket.
  if (k.sudahBeli && k.bonusHabis && !k.aksesLain) return k.sisa > 0 ? "jatah_gratis" : "bonus_habis";
  if (k.sudahBeli) return "sudah_beli";
  if (k.sisa <= 0) return "habis";
  return k.pernah ? "sisa_kuota" : "belum_pernah";
}
