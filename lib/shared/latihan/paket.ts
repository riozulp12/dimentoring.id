/** Aturan Paket Latihan yang dipakai form Admin DAN API. Database (add_latihan_akses.sql) tetap penentu akhir. */
import { formatRupiah } from "@/lib/shared/paymentLabels";

/** Jumlah soal satu latihan berbayar bila Admin belum mengisi (sama dengan bawaan di latihan_mulai). */
export const JUMLAH_SOAL_BAWAAN = 20;

export type Cakupan = "subtes" | "pilihan" | "semua";
/** Label jenis cakupan di daftar Admin. */
export const LABEL_CAKUPAN: Record<Cakupan, string> = { subtes: "Satu subtes", pilihan: "Gabungan", semua: "Semua subtes" };
export const MIN_GABUNGAN = 2;
export const MAKS_GABUNGAN = 6;

export interface IsianProduk {
  nama: string;
  hargaNormal: number | null;
  hargaDiskon: number | null;
  /** yyyy-mm-dd */
  berlakuSampai: string | null;
  /** Jendela jual = [dijualMulai, dijualSampai] inklusif (WIB); null = terbuka di sisi itu. */
  dijualMulai: string | null;
  dijualSampai: string | null;
  durasiMinimumHari: number | null;
  aktif: boolean;
}

export interface Produk extends IsianProduk {
  id: string;
  cakupan: Cakupan;
  /** Hanya untuk cakupan 'subtes'. */
  subtesId: string | null;
  /** Himpunan subtes paket 'pilihan' (2..6); kosong untuk cakupan lain. */
  subtesIds: string[];
  tingkat: "reguler" | "hots";
}

const hargaEfektif = (p: { hargaDiskon: number | null; hargaNormal: number | null }) => p.hargaDiskon ?? p.hargaNormal ?? 0;

/** Jendela jual dua paket beririsan (inklusif; kosong = terbuka). Sama dengan pemeriksaan di database. */
export function jendelaBeririsan(a: Pick<IsianProduk, "dijualMulai" | "dijualSampai">, b: Pick<IsianProduk, "dijualMulai" | "dijualSampai">): boolean {
  return (a.dijualMulai ?? "0000-01-01") <= (b.dijualSampai ?? "9999-12-31") && (b.dijualMulai ?? "0000-01-01") <= (a.dijualSampai ?? "9999-12-31");
}

/** Kunci cakupan: cakupan + himpunan subtes + tingkat. null = paket gabungan yang belum punya himpunan. */
export function kunciCakupan(p: Produk): string | null {
  if (p.cakupan === "subtes") return `subtes:${p.tingkat}:${p.subtesId}`;
  if (p.cakupan === "semua") return `semua:${p.tingkat}`;
  return p.subtesIds.length === 0 ? null : `pilihan:${p.tingkat}:${[...p.subtesIds].sort().join(",")}`;
}

/** null = lolos. Dua paket AKTIF berkunci sama tidak boleh punya jendela jual yang tumpang tindih. */
export function cekBentrok(produk: Produk[]): string | null {
  const aktif = produk.filter((p) => p.aktif && kunciCakupan(p) !== null);
  for (let i = 0; i < aktif.length; i += 1) {
    for (let j = i + 1; j < aktif.length; j += 1) {
      if (kunciCakupan(aktif[i]) === kunciCakupan(aktif[j]) && jendelaBeririsan(aktif[i], aktif[j])) {
        return `Paket "${aktif[i].nama}" bentrok dengan paket "${aktif[j].nama}": keduanya aktif untuk cakupan dan tingkat yang sama dan jendela penjualannya tumpang tindih. Ubah tanggal penjualan salah satunya atau nonaktifkan salah satunya.`;
      }
    }
  }
  return null;
}

/** Peringatan (bukan penolakan) bila harga gabungan/semua subtes tidak lebih murah daripada membeli satuan. */
export const PESAN_LEBIH_MAHAL = "Lebih mahal atau sama dengan membeli satuan.";
/** HOTS dibuka menunggu stok: stok HOTS terbit per subtes sebaiknya minimal sekian kali jumlah soal per latihan. */
export const FAKTOR_STOK_HOTS = 2;

/**
 * Saran harga untuk paket gabungan / semua subtes: jumlah harga efektif (diskon bila ada, jika tidak normal) paket satuan
 * dengan tingkat yang sama yang SEDANG dijual (aktif dan hari ini di dalam jendela jual) untuk tiap subtes di himpunan.
 * Hanya saran: Admin mengisi harganya sendiri. `total` null = tidak ada satu pun harga satuan. Per subtes dipakai yang
 * termurah bila ada beberapa. `subtesTanpaHarga` = id subtes di himpunan yang belum punya paket satuan yang sedang dijual
 * (total hanya menjumlahkan yang punya harga).
 */
export interface SaranHarga {
  total: number | null;
  subtesTanpaHarga: string[];
}

export function hitungSaranHarga(
  produk: Produk[],
  tingkat: Produk["tingkat"],
  himpunan: string[],
  hariIni: string = hariIniWib(),
): SaranHarga {
  const sedangDijual = (p: Produk) =>
    p.aktif && p.cakupan === "subtes" && p.tingkat === tingkat && p.hargaNormal !== null && (p.dijualMulai ?? "0000-01-01") <= hariIni && hariIni <= (p.dijualSampai ?? "9999-12-31");
  const harga = [...new Set(himpunan)].map((id) => {
    const h = produk.filter((p) => sedangDijual(p) && p.subtesId === id).map(hargaEfektif);
    return { id, harga: h.length === 0 ? null : Math.min(...h) };
  });
  const ada = harga.filter((h) => h.harga !== null);
  return {
    total: ada.length === 0 ? null : ada.reduce((n, h) => n + (h.harga as number), 0),
    subtesTanpaHarga: harga.filter((h) => h.harga === null).map((h) => h.id),
  };
}

/** "Saran harga: Rp X" dan, bila ada, "belum ada harga satuan untuk: A, B". Kosong bila himpunan kosong. */
export function teksSaranHarga(saran: SaranHarga, namaSubtes: (id: string) => string): string[] {
  const baris: string[] = [];
  if (saran.total !== null) baris.push(`Saran harga: ${formatRupiah(saran.total)}`);
  if (saran.subtesTanpaHarga.length > 0) {
    baris.push(`belum ada harga satuan untuk: ${saran.subtesTanpaHarga.map(namaSubtes).join(", ")}`);
  }
  return baris;
}

/**
 * Peringatan non-blokir: harga efektif yang diisi >= saran. Tidak ada peringatan bila ada subtes tanpa harga satuan
 * (saran belum lengkap, jadi tidak bisa dibandingkan) atau harga belum diisi.
 */
export function peringatanHarga(isian: { hargaNormal: number | null; hargaDiskon: number | null }, saran: SaranHarga): string | null {
  const harga = isian.hargaDiskon ?? isian.hargaNormal;
  if (harga === null || saran.total === null || saran.subtesTanpaHarga.length > 0) return null;
  return harga >= saran.total ? PESAN_LEBIH_MAHAL : null;
}

/** Stok HOTS terbit satu subtes dibandingkan FAKTOR_STOK_HOTS x jumlah soal per latihan. */
export interface StokSubtes {
  id: string;
  nama: string;
  /** null = bawaan (JUMLAH_SOAL_BAWAAN). */
  jumlahSoalPaket: number | null;
  terbit: { hots: number };
}

/** Peringatan non-blokir per subtes di himpunan: "Stok HOTS subtes X baru N, sebaiknya minimal M". */
export function peringatanStokHots(himpunan: string[], subtes: StokSubtes[]): string[] {
  const unik = new Set(himpunan);
  return subtes
    .filter((s) => unik.has(s.id))
    .flatMap((s) => {
      const minimal = FAKTOR_STOK_HOTS * (s.jumlahSoalPaket ?? JUMLAH_SOAL_BAWAAN);
      return s.terbit.hots < minimal ? [`Stok HOTS subtes ${s.nama} baru ${s.terbit.hots}, sebaiknya minimal ${minimal}.`] : [];
    });
}

const bulatAntara = (v: unknown, min: number, maks: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= maks;

export function tanggalSah(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(v);
}

export const PESAN_TANGGAL_LAMPAU =
  "Tanggal berakhir akses yang tersimpan sudah lewat. Jadikan produk ini tanpa batas waktu, atau simpan dalam keadaan nonaktif.";

const hariIniWib = (): string => new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

const ISIAN_KOSONG = {
  nama: "",
  hargaNormal: null,
  hargaDiskon: null,
  berlakuSampai: null,
  dijualMulai: null,
  dijualSampai: null,
  durasiMinimumHari: null,
};

export const MAKS_NAMA = 100;
const PESAN_NAMA = "Nama paket wajib diisi (maksimal 100 huruf).";
const namaSah = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.trim().length <= MAKS_NAMA;

/** Isian yang tidak dikirim memakai nilai `tersimpan`; null yang dikirim berarti dikosongkan. */
export function periksaIsian(v: unknown, tersimpan?: Partial<IsianProduk>): { data: IsianProduk } | { pesan: string } {
  const kiriman = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  const i: Record<string, unknown> = { ...ISIAN_KOSONG, ...tersimpan, ...kiriman };
  const { nama, hargaNormal, hargaDiskon, berlakuSampai, dijualMulai, dijualSampai, durasiMinimumHari, aktif } = i;
  // Nama hanya diperiksa bila dikirim atau sudah tersimpan (produk baru memeriksanya di periksaPaketBaru).
  if (kiriman.nama !== undefined && !namaSah(nama)) return { pesan: PESAN_NAMA };
  if (hargaNormal !== null && !bulatAntara(hargaNormal, 1, 100_000_000)) return { pesan: "Harga normal harus angka rupiah tanpa koma." };
  if (hargaDiskon !== null && (!bulatAntara(hargaDiskon, 1, 100_000_000) || hargaNormal === null || (hargaDiskon as number) >= (hargaNormal as number))) {
    return { pesan: "Harga setelah diskon harus lebih kecil daripada harga normal." };
  }
  if (berlakuSampai !== null && !tanggalSah(berlakuSampai)) return { pesan: "Tanggal berakhir akses tidak valid." };
  if (dijualMulai !== null && !tanggalSah(dijualMulai)) return { pesan: "Tanggal penjualan dibuka tidak valid." };
  if (dijualSampai !== null && !tanggalSah(dijualSampai)) return { pesan: "Tanggal penjualan ditutup tidak valid." };
  if (dijualMulai !== null && dijualSampai !== null && (dijualMulai as string) > (dijualSampai as string)) {
    return { pesan: "Penjualan dibuka harus sebelum atau sama dengan penjualan ditutup." };
  }
  if (durasiMinimumHari !== null && !bulatAntara(durasiMinimumHari, 1, 3650)) return { pesan: "Durasi minimum diisi 1 sampai 3650 hari." };
  if (typeof aktif !== "boolean") return { pesan: "Status aktif tidak valid." };
  // Tanggal berakhir akses OPSIONAL: tanpa tanggal = akses yang dibeli tanpa batas waktu. Aktif hanya butuh harga normal.
  if (aktif && hargaNormal === null) return { pesan: "Produk aktif wajib punya harga normal." };
  if (aktif && berlakuSampai !== null && (berlakuSampai as string) < hariIniWib()) return { pesan: PESAN_TANGGAL_LAMPAU };
  return {
    data: { nama: typeof nama === "string" ? nama.trim() : "", hargaNormal, hargaDiskon, berlakuSampai, dijualMulai, dijualSampai, durasiMinimumHari, aktif } as IsianProduk,
  };
}

export interface PaketBaru extends IsianProduk {
  cakupan: Cakupan;
  subtesId: string | null;
  subtesIds: string[];
  tingkat: "reguler" | "hots";
}

/** Paket baru: nama, cakupan, himpunan subtes, tingkat, lalu isian yang sama dengan periksaIsian (aktif bawaan false). */
export function periksaPaketBaru(v: unknown, subtesSah?: ReadonlySet<string>): { data: PaketBaru } | { pesan: string } {
  const k = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  if (!namaSah(k.nama)) return { pesan: PESAN_NAMA };
  if (k.cakupan !== "subtes" && k.cakupan !== "pilihan" && k.cakupan !== "semua") return { pesan: "Pilih jenis cakupan paket." };
  if (k.tingkat !== "reguler" && k.tingkat !== "hots") return { pesan: "Pilih tingkat paket (reguler atau HOTS)." };
  const sah = (id: unknown): id is string => typeof id === "string" && (subtesSah === undefined || subtesSah.has(id));
  let subtesId: string | null = null;
  let subtesIds: string[] = [];
  if (k.cakupan === "subtes") {
    if (!sah(k.subtesId)) return { pesan: "Pilih subtesnya." };
    subtesId = k.subtesId;
  } else if (k.cakupan === "pilihan") {
    const daftar = Array.isArray(k.subtesIds) ? k.subtesIds : [];
    if (!daftar.every(sah)) return { pesan: "Ada subtes yang tidak dikenal." };
    if (new Set(daftar).size !== daftar.length) return { pesan: "Subtes tidak boleh dipilih dua kali." };
    if (daftar.length < MIN_GABUNGAN || daftar.length > MAKS_GABUNGAN) {
      return { pesan: `Paket gabungan berisi ${MIN_GABUNGAN} sampai ${MAKS_GABUNGAN} subtes.` };
    }
    subtesIds = daftar as string[];
  }
  const isian = periksaIsian({ aktif: false, ...k, nama: k.nama });
  if ("pesan" in isian) return isian;
  return { data: { ...isian.data, cakupan: k.cakupan, subtesId, subtesIds, tingkat: k.tingkat } };
}

/**
 * Isian form paket di UI Admin: angka dan tanggal disimpan sebagai teks input. Tanggal berakhir akses dan durasi
 * minimum SENGAJA tidak ada di sini (dihapus dari UI): kunci itu tidak pernah dikirim, jadi nilai tersimpan tetap.
 */
export interface IsianKartu {
  nama: string;
  hargaNormal: string;
  hargaDiskon: string;
  dijualMulai: string;
  dijualSampai: string;
  aktif: boolean;
}

const teksKartu = (v: number | string | null) => (v === null ? "" : String(v));
const angkaKartu = (v: string) => (v === "" ? null : Number(v));

export const muatIsianKartu = (p: Partial<IsianProduk>): IsianKartu => ({
  nama: p.nama ?? "",
  hargaNormal: teksKartu(p.hargaNormal ?? null),
  hargaDiskon: teksKartu(p.hargaDiskon ?? null),
  dijualMulai: teksKartu(p.dijualMulai ?? null),
  dijualSampai: teksKartu(p.dijualSampai ?? null),
  aktif: p.aktif ?? false,
});

export type IsianDiedit = Pick<IsianProduk, "nama" | "hargaNormal" | "hargaDiskon" | "dijualMulai" | "dijualSampai" | "aktif">;

export const nilaiDariKartu = (i: IsianKartu): IsianDiedit => ({
  nama: i.nama.trim(),
  hargaNormal: angkaKartu(i.hargaNormal),
  hargaDiskon: angkaKartu(i.hargaDiskon),
  dijualMulai: i.dijualMulai || null,
  dijualSampai: i.dijualSampai || null,
  aktif: i.aktif,
});

/**
 * Hanya isian yang BERBEDA dari nilai yang dimuat kartu. Isian yang tidak dikirim dipertahankan database,
 * jadi kartu yang sudah usang tidak menimpa perubahan Admin lain pada kolom yang tidak ia ubah.
 */
export function isianBerubah(dimuat: Partial<IsianProduk>, sekarang: Partial<IsianProduk>): Partial<IsianProduk> {
  const beda: Partial<Record<keyof IsianProduk, IsianProduk[keyof IsianProduk]>> = {};
  // Hanya kunci yang ADA di `sekarang` yang dibandingkan: kunci yang tidak disentuh form tidak pernah ikut terkirim.
  for (const kunci of Object.keys(sekarang) as (keyof IsianProduk)[]) {
    if (sekarang[kunci] !== dimuat[kunci]) beda[kunci] = sekarang[kunci] as IsianProduk[keyof IsianProduk];
  }
  return beda as Partial<IsianProduk>;
}

/** Jumlah soal per latihan berbayar: kosong (null) = bawaan, selain itu bilangan bulat 1-50 (sama dengan API). */
export function periksaJumlahSoal(n: number | null): string | null {
  return n === null || bulatAntara(n, 1, 50) ? null : "Jumlah soal diisi 1 sampai 50.";
}

/**
 * Sesudah data dimuat ulang: isian yang belum disentuh (masih sama dengan nilai lama yang dimuat) mengikuti data baru;
 * isian yang sedang diedit dan berbeda dari keduanya dipertahankan (mis. simpan sebagian gagal).
 */
export function selaraskanIsian<T extends Record<string, string | boolean>>(isi: T, lama: T, baru: T): T {
  const hasil = { ...isi };
  for (const k of Object.keys(baru) as (keyof T)[]) if (isi[k] === lama[k]) hasil[k] = baru[k];
  return hasil;
}

export interface HasilLangkah {
  nama: string;
  galat: string | null;
}

/** Satu pesan jujur untuk satu atau beberapa langkah simpan: mana yang tersimpan, mana yang gagal. */
export function susunPesanSimpan(hasil: HasilLangkah[]): { teks: string; gagal: boolean } {
  if (hasil.length === 1) return { teks: hasil[0].galat ?? "Tersimpan.", gagal: hasil[0].galat !== null };
  const gagal = hasil.filter((h) => h.galat !== null);
  if (gagal.length === 0) return { teks: "Tersimpan.", gagal: false };
  const baik = hasil.filter((h) => h.galat === null).map((h) => `${h.nama} tersimpan.`);
  return { teks: [...baik, ...gagal.map((h) => `${h.nama} GAGAL: ${h.galat}`)].join(" "), gagal: true };
}

/** Langkah simpan satu kartu: hanya yang BERUBAH; isian produk dulu (simpan_produk), lalu jumlah soal (jumlah_soal). */
export function langkahSimpanKartu(a: {
  produkId: string;
  subtesId: string | null;
  dimuat: Partial<IsianProduk>;
  sekarang: Partial<IsianProduk>;
  /** false untuk kartu semua subtes: tidak punya isian jumlah soal. */
  punyaJumlah: boolean;
  jumlahDimuat: number | null;
  jumlahBaru: number | null;
}): { nama: string; isi: Record<string, unknown> }[] {
  const berubah = isianBerubah(a.dimuat, a.sekarang);
  return [
    ...(Object.keys(berubah).length > 0
      ? [{ nama: "Isian produk", isi: { aksi: "simpan_produk", produkId: a.produkId, ...berubah } }]
      : []),
    ...(a.punyaJumlah && a.jumlahBaru !== a.jumlahDimuat
      ? [{ nama: "Jumlah soal", isi: { aksi: "jumlah_soal", subtesId: a.subtesId, jumlah: a.jumlahBaru } }]
      : []),
  ];
}

/** Langkah simpan paket BARU: paket dulu, lalu jumlah soal subtes (hanya bila berbeda dari yang tersimpan). */
export function langkahBuatPaket(a: {
  paket: PaketBaru;
  /** true bila cakupan 'subtes' (satu-satunya yang punya isian jumlah soal). */
  punyaJumlah: boolean;
  jumlahDimuat: number | null;
  jumlahBaru: number | null;
}): { nama: string; isi: Record<string, unknown> }[] {
  const { cakupan, subtesId, subtesIds, tingkat, nama, hargaNormal, hargaDiskon, dijualMulai, dijualSampai, aktif } = a.paket;
  return [
    {
      nama: "Paket baru",
      isi: {
        aksi: "buat_produk",
        nama,
        cakupan,
        tingkat,
        ...(cakupan === "subtes" ? { subtesId } : {}),
        ...(cakupan === "pilihan" ? { subtesIds } : {}),
        hargaNormal,
        hargaDiskon,
        dijualMulai,
        dijualSampai,
        aktif,
      },
    },
    ...(a.punyaJumlah && a.jumlahBaru !== a.jumlahDimuat
      ? [{ nama: "Jumlah soal", isi: { aksi: "jumlah_soal", subtesId, jumlah: a.jumlahBaru } }]
      : []),
  ];
}

/** Jalankan langkah satu per satu (semua dicoba, urutan tetap); `kirim` mengembalikan teks galat atau null. */
export async function jalankanLangkah(
  langkah: { nama: string; isi: Record<string, unknown> }[],
  kirim: (isi: Record<string, unknown>) => Promise<string | null>,
  /** true: berhenti di langkah pertama yang gagal (langkah berikutnya bergantung padanya, mis. paket baru dulu). */
  berhentiBilaGagal = false,
): Promise<HasilLangkah[]> {
  const hasil: HasilLangkah[] = [];
  for (const l of langkah) {
    hasil.push({ nama: l.nama, galat: await kirim(l.isi) });
    if (berhentiBilaGagal && hasil[hasil.length - 1].galat !== null) break;
  }
  return hasil;
}

export const tanggalPendek = (iso: string): string =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const hariIniWibLokal = (): string => hariIniWib();
const BULAN_PENDEK = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const tanggalAngka = (iso: string) => ({ t: Number(iso.slice(0, 4)), b: Number(iso.slice(5, 7)), h: Number(iso.slice(8, 10)) });

/** "1-15 Jan", "28 Jan - 5 Feb", "mulai 1 Jan", "sampai 15 Jan"; tahun hanya bila bukan tahun ini (WIB). Kosong = null. */
export function jendelaJualTeks(p: Pick<IsianProduk, "dijualMulai" | "dijualSampai">, hariIni: string = hariIniWibLokal()): string | null {
  const tahunIni = Number(hariIni.slice(0, 4));
  const tgl = (iso: string, denganBulan = true, denganTahun = true) => {
    const { t, b, h } = tanggalAngka(iso);
    return `${h}${denganBulan ? ` ${BULAN_PENDEK[b - 1]}` : ""}${denganTahun && t !== tahunIni ? ` ${t}` : ""}`;
  };
  const { dijualMulai: m, dijualSampai: s } = p;
  if (m === null && s === null) return null;
  if (m !== null && s === null) return `mulai ${tgl(m)}`;
  if (m === null && s !== null) return `sampai ${tgl(s)}`;
  const a = tanggalAngka(m as string);
  const z = tanggalAngka(s as string);
  if (a.t === z.t && a.b === z.b) return a.h === z.h ? tgl(m as string) : `${a.h}-${tgl(s as string)}`;
  return `${tgl(m as string, true, a.t !== z.t)} - ${tgl(s as string)}`;
}

/** Ringkasan satu baris paket, mis. "Rp15.000 | dijual 1-15 Jan | tanpa batas waktu | 20 soal". */
export function ringkasanProduk(p: Produk, jumlahSoal: number | null, hariIni: string = hariIniWibLokal()): string {
  const harga = p.hargaDiskon ?? p.hargaNormal;
  const jendela = jendelaJualTeks(p, hariIni);
  if (harga === null && p.berlakuSampai === null && jendela === null) return "Belum diatur";
  const bagian = [
    harga === null ? null : formatRupiah(harga),
    jendela === null ? null : `dijual ${jendela}`,
    p.berlakuSampai === null ? "tanpa batas waktu" : `akses s.d. ${tanggalPendek(p.berlakuSampai)}`,
    p.cakupan === "subtes" ? `${jumlahSoal ?? JUMLAH_SOAL_BAWAAN} soal` : null,
    p.cakupan === "pilihan" ? `${p.subtesIds.length} subtes` : null,
  ];
  return bagian.filter(Boolean).join(" | ");
}

/** Paket yang SEDANG dijual: aktif dan hari ini (WIB) di dalam jendela jual (inklusif). Sama dengan latihan_produk_dijual(). */
export function sedangDijual(p: Pick<Produk, "aktif" | "hargaNormal" | "dijualMulai" | "dijualSampai">, hariIni: string = hariIniWibLokal()): boolean {
  return p.aktif && p.hargaNormal !== null && (p.dijualMulai ?? "0000-01-01") <= hariIni && hariIni <= (p.dijualSampai ?? "9999-12-31");
}

/** Tanggal terakhir akses masih bisa dipakai (WIB) dari batas akhir yang eksklusif. */
export const tanggalAkhirAkses = (iso: string): string =>
  new Date(Date.parse(iso) - 1000).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });

/**
 * Keterangan akhir satu baris akses (daftar Admin). NULL berarti lain menurut SUMBER (lihat add_latihan_akses_selamanya.sql):
 * bayar = tanpa batas waktu, bonus_kelas = mengikuti kelas, admin = selalu bertanggal.
 */
export function keteranganAkhirAkses(sumber: string, berakhirPada: string | null): string {
  if (berakhirPada) return `sampai ${tanggalAkhirAkses(berakhirPada)}`;
  if (sumber === "bayar") return "tanpa batas waktu";
  if (sumber === "bonus_kelas") return "mengikuti kelas";
  return "tanggal tidak diketahui";
}

/** Akhir hari tanggal itu menurut WIB (batas eksklusif, sama dengan latihan_akhir_akses). */
export const akhirTanggalWib = (tanggal: string): string =>
  new Date(Date.parse(`${tanggal}T00:00:00+07:00`) + 24 * 60 * 60 * 1000).toISOString();
