import "server-only";
import { cacheSingkat } from "@/lib/cache/cacheSingkat";
import { getKelasByKategori, type KelasCardPreview } from "@/lib/dashboard/getProgramData";
import { SESSION_COOKIE_NAME, type Sesi } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getKatalogPaket, produkDimilikiSiswa } from "@/lib/latihan/katalogPaket";
import { bacaPenjualanAktif } from "@/lib/latihan/penjualan";
import { pemilikDariKuki, type Kuki, type Pemilik } from "@/lib/latihan/identitas";
import { aksesSiswa, daftarSubtesLatihan, riwayatLatihan, type AksesBerlaku, type RingkasanSesi } from "@/lib/latihan/server";
import { supabaseServer } from "@/lib/supabase/server";
import { gabungAkses, type BarisAkses, type KartuAksesSaya } from "@/lib/shared/latihan/aksesSaya";
import {
  bolehTampilPaket,
  paketTermurah,
  pilihRekomendasiPaket,
  punyaAksesBerbayar,
  subtesTerlemah,
  sudahTercakup,
  tampilKartuAksesPenuh,
  susunPanel,
  urutkanKelasRelevan,
  type KelasRingkas,
  type PaketRingkas,
  type PenawaranHasil,
  type SkorSubtes,
} from "@/lib/shared/latihan/titikMasuk";
import { isLatihanSiswaAktif } from "@/lib/shared/latihanSiswaFlag";

/**
 * Data titik masuk Paket Latihan. Semua dibaca di server; tampilan hanya merender hasilnya.
 * Data yang sama untuk semua siswa (bendera, katalog, kelas, daftar subtes) di-cache singkat (60 detik, per proses);
 * data per siswa (akses, kepemilikan, riwayat) selalu dibaca langsung.
 */

/** Ajakan beli paket boleh tampil untuk peran ini: fitur Latihan menyala, lalu penjualan aktif atau admin. */
export async function bolehTampilPaketUntuk(role: Sesi["role"] | null | undefined): Promise<boolean> {
  if (!isLatihanSiswaAktif()) return false;
  return bolehTampilPaket({ penjualanAktif: await bacaPenjualanAktif(), admin: role === "admin" });
}

/** Kelas katalog SNBT yang masih bisa dibeli, beserta subtes yang dicakup (kelas_subtes). Sama untuk semua siswa. */
function muatKelasSnbt(): Promise<{ kelas: KelasRingkas[]; kartu: KelasCardPreview[] }> {
  type Hasil = { kelas: KelasRingkas[]; kartu: KelasCardPreview[]; utuh: boolean };
  return cacheSingkat<Hasil>("latihan:kelas-snbt", async () => {
    const kelas = (await getKelasByKategori("snbt")).filter((k) => !k.kapasitasInfo.penuh && !k.kapasitasInfo.ditutup);
    if (kelas.length === 0) return { kelas: [], kartu: [], utuh: false };
    const { data, error } = await supabaseServer
      .from("kelas_subtes")
      .select("kelas_id, subtes:subtes_id(nama)")
      .in("kelas_id", kelas.map((k) => k.id));
    if (error) console.error("[titikMasuk] baca kelas_subtes gagal (kode " + (error.code ?? "?") + ").");
    const peta = new Map<string, string[]>();
    for (const r of (error ? [] : (data ?? [])) as unknown as { kelas_id: string; subtes: { nama: string } | { nama: string }[] | null }[]) {
      const s = Array.isArray(r.subtes) ? r.subtes[0] : r.subtes;
      if (s?.nama) peta.set(r.kelas_id, [...(peta.get(r.kelas_id) ?? []), s.nama]);
    }
    return {
      kelas: kelas.map((k) => ({
        id: k.id,
        nama: k.nama,
        harga: k.hargaSetelahDiskon,
        subtes: peta.get(k.id) ?? (k.subtesNama ? [k.subtesNama] : []),
      })),
      kartu: kelas,
      utuh: !error,
    };
  }, { bolehSimpan: (h) => h.utuh });
}

/** id subtes -> nama (sama untuk semua siswa). null = gagal baca. */
async function namaSubtesLatihan(): Promise<Map<string, string> | null> {
  const daftar = await cacheSingkat("latihan:subtes", () => daftarSubtesLatihan(), { bolehSimpan: (d) => d !== "gagal" });
  return daftar === "gagal" ? null : new Map(daftar.map((s) => [s.id, s.nama]));
}

/**
 * Akses siswa dengan nama subtes (bukan id) supaya cocok dengan nama di kartu paket. null = gagal baca:
 * pemanggil WAJIB menyembunyikan ajakan beli paket (jangan dianggap tidak punya akses).
 */
async function bacaAksesRingkas(userId: string) {
  const [akses, nama] = await Promise.all([aksesSiswa(userId), namaSubtesLatihan()]);
  if (akses === "gagal" || nama === null) return null;
  return akses.map((a) => ({
    cakupan: a.cakupan,
    subtes: a.subtes_id ? (nama.get(a.subtes_id) ?? null) : null,
    tingkat: a.tingkat,
    sumber: a.sumber,
  }));
}

/** Katalog umum yang sedang dijual (sama untuk semua siswa; kepemilikan dibaca terpisah per siswa). */
const katalogUmum = () => cacheSingkat("latihan:katalog-paket", () => getKatalogPaket(null), { bolehSimpan: (k) => k !== "gagal" });

/**
 * Tawaran di halaman daftar subtes: boleh tampil (penjualan aktif atau admin) dan harga paket termurah dari data.
 * Gagal baca katalog atau tidak ada paket = harga null = kolom Akses Penuh tidak muncul.
 */
export async function muatTawaranDaftar(role: Sesi["role"] | null | undefined): Promise<TawaranDaftar> {
  if (!(await bolehTampilPaketUntuk(role))) return { tampilPaket: false, hargaMulai: null };
  const katalog = await katalogUmum();
  const termurah = katalog === "gagal" ? null : paketTermurah([...katalog.reguler, ...katalog.hots]);
  return { tampilPaket: termurah !== null, hargaMulai: termurah ? termurah.harga : null };
}

export interface TawaranDaftar {
  tampilPaket: boolean;
  /** Harga paket termurah dari data (rupiah). */
  hargaMulai: number | null;
}

/** Paket yang masih layak ditawarkan ke siswa ini. null = ada data yang gagal dibaca (sembunyikan paket). */
async function paketUntukSiswa(userId: string): Promise<PaketRingkas[] | null> {
  const [katalog, akses, miliki] = await Promise.all([
    katalogUmum(),
    bacaAksesRingkas(userId),
    produkDimilikiSiswa(userId),
  ]);
  if (katalog === "gagal" || akses === null || miliki === "gagal") return null;
  return [...katalog.reguler, ...katalog.hots]
    .map((p): PaketRingkas => ({ ...p, dimiliki: miliki.has(p.id) }))
    .filter((p) => !sudahTercakup(p, akses));
}

/**
 * Blok penawaran di layar hasil latihan. null = tidak ditampilkan (bukan siswa/admin, fitur mati, atau tidak ada isi).
 * `pemilik` dan `sesi` sudah diverifikasi kepemilikannya oleh pemanggil (route). Subtes terlemah = skor terendah dari
 * latihan selesai terakhir, termasuk latihan ini.
 */
export async function muatPenawaranHasil(kuki: Kuki, pemilik: Pemilik, sesi: RingkasanSesi): Promise<PenawaranHasil | null> {
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  if (!session || (session.role !== "student" && session.role !== "admin")) return null;

  const [bolehPaket, { kelas }, riwayat] = await Promise.all([bolehTampilPaketUntuk(session.role), muatKelasSnbt(), riwayatLatihan(pemilik, 1)]);

  const skor: SkorSubtes[] = [{ subtesNama: sesi.subtes.nama, benar: sesi.benar, total: sesi.total }];
  if (riwayat !== "gagal") {
    for (const r of riwayat.item) if (r.sesiId !== sesi.sesiId) skor.push({ subtesNama: r.subtesNama, benar: r.benar, total: r.total });
  }
  const terlemah = subtesTerlemah(skor) ?? sesi.subtes.nama;

  // Gagal baca akses/kepemilikan: semua ajakan beli paket disembunyikan; kelas tetap tampil.
  const paket = bolehPaket ? ((await paketUntukSiswa(session.userId)) ?? []) : [];
  const tampilPaket = paket.length > 0;

  const rekomendasiPaket = pilihRekomendasiPaket(paket, terlemah);
  const panel = susunPanel({ paket, kelas, subtes: terlemah, tampilPaket });
  const rekomendasiKelas = urutkanKelasRelevan(kelas, terlemah)[0] ?? null;
  if (rekomendasiPaket.length === 0 && !rekomendasiKelas && panel.length === 0) return null;
  return { subtesTerlemah: terlemah, tampilPaket, rekomendasiPaket, rekomendasiKelas, panel };
}

/** Card "Paket Latihan" di Dashboard Siswa: ajakan boleh tampil dan siswa belum punya akses berbayar. Gagal baca akses = sembunyikan. */
export async function muatKartuPaketDashboard(kuki: Kuki): Promise<boolean> {
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  if (session?.role !== "student") return false;
  if (!(await muatTawaranDaftar(session.role)).tampilPaket) return false;
  const akses: AksesBerlaku[] | "gagal" = await aksesSiswa(session.userId);
  return akses !== "gagal" && !punyaAksesBerbayar(akses);
}

/** Kartu Akses Penuh di langkah 1. null = tidak dirender. Akses per siswa, tidak di-cache. */
export async function muatKartuAksesPenuh(session: Pick<Sesi, "userId" | "role"> | null): Promise<{
  bolehPaket: boolean;
  hargaMulai: number | null;
  /** Akses beli aktif (bayar/admin); null = belum punya. */
  milik: { semua: boolean; subtesIds: string[] } | null;
} | null> {
  const [bolehPaket, akses] = await Promise.all([
    bolehTampilPaketUntuk(session?.role),
    session ? aksesSiswa(session.userId) : Promise.resolve([] as AksesBerlaku[]),
  ]);
  // Gagal baca akses: diperlakukan belum punya; saklar penjualan yang menentukan.
  const beli = akses === "gagal" ? [] : akses.filter((a) => a.sumber !== "bonus_kelas");
  if (!tampilKartuAksesPenuh({ bolehPaket, punyaAksesBeli: beli.length > 0 })) return null;
  if (beli.length === 0) return { bolehPaket, hargaMulai: (await muatTawaranDaftar(session?.role)).hargaMulai, milik: null };
  const subtesIds = [...new Set(beli.flatMap((a) => (a.subtes_id ? [a.subtes_id] : [])))];
  return { bolehPaket, hargaMulai: null, milik: { semua: beli.some((a) => a.cakupan === "semua"), subtesIds } };
}

/** "Akses Latihanmu": akses yang sedang berlaku milik satu siswa (termasuk bonus kelas), satu kartu per paket. */
export async function muatAksesSaya(userId: string): Promise<KartuAksesSaya[] | "gagal"> {
  if (!isLatihanSiswaAktif()) return [];
  const akses = await aksesSiswa(userId);
  if (akses === "gagal") return "gagal";
  if (akses.length === 0) return [];
  // latihan_akses_berlaku tidak memuat grup, produk, dan tanggal mulai: dibaca dari barisnya, selalu difilter pemilik.
  const [rinci, namaSubtes] = await Promise.all([
    supabaseServer
      .from("latihan_akses")
      .select("id, produk_id, grup_id, mulai_pada")
      .eq("user_id", userId)
      .is("dicabut_pada", null)
      .in("id", akses.map((a) => a.akses_id)),
    namaSubtesLatihan(),
  ]);
  if (rinci.error || namaSubtes === null) {
    console.error("[titikMasuk] baca rincian akses gagal (kode " + (rinci.error?.code ?? "?") + ").");
    return "gagal";
  }
  type Rinci = { id: string; produk_id: string | null; grup_id: string | null; mulai_pada: string };
  const per = new Map(((rinci.data ?? []) as Rinci[]).map((r) => [r.id, r]));
  const baris: BarisAkses[] = akses.flatMap((a) => {
    const r = per.get(a.akses_id);
    return r ? [{ ...a, grup_id: r.grup_id ?? null, produk_id: r.produk_id, mulai_pada: r.mulai_pada }] : [];
  });
  const idProduk = [...new Set(baris.flatMap((b) => (b.produk_id ? [b.produk_id] : [])))];
  const produk =
    idProduk.length > 0
      ? await supabaseServer.from("paket_latihan_produk").select("id, nama").in("id", idProduk)
      : { data: [], error: null };
  // Gagal baca nama produk: kartu tetap tampil memakai nama subtes.
  if (produk.error) console.error("[titikMasuk] baca nama produk gagal (kode " + (produk.error.code ?? "?") + ").");
  const namaProduk = new Map(((produk.data ?? []) as { id: string; nama: string }[]).map((p) => [p.id, p.nama]));
  return gabungAkses(baris, namaSubtes, namaProduk);
}

export const MAKS_KELAS_COCOK = 6;

/**
 * "Kelas yang cocok untukmu" (halaman langkah 2). Aturan sama dengan panel "Lanjut Belajar": kelas SNBT yang masih bisa
 * dibeli, yang memuat subtes terlemah didahulukan. Kelas yang sudah diikuti dibuang (seperti rekomendasi di Kelas Saya).
 * Tidak bergantung pada saklar penjualan Paket Latihan.
 */
export async function muatKelasCocok(kuki: Kuki): Promise<{ items: KelasCardPreview[]; lebih: boolean }> {
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  const pemilik = await pemilikDariKuki(kuki);
  const [{ kelas, kartu }, riwayat, diikuti] = await Promise.all([
    muatKelasSnbt(),
    pemilik && pemilik !== "gagal" ? riwayatLatihan(pemilik, 1) : Promise.resolve("gagal" as const),
    session ? supabaseServer.from("enrollments").select("kelas_id").eq("user_id", session.userId) : Promise.resolve({ data: [], error: null }),
  ]);
  // Gagal baca kelas yang diikuti: jangan sampai menawarkan ulang kelas yang sudah dimiliki.
  if (diikuti.error) {
    console.error("[titikMasuk] baca enrollments gagal (kode " + (diikuti.error.code ?? "?") + ").");
    return { items: [], lebih: false };
  }
  const sudah = new Set(((diikuti.data ?? []) as { kelas_id: string }[]).map((r) => r.kelas_id));
  const terlemah = riwayat === "gagal" ? null : subtesTerlemah(riwayat.item);
  const perId = new Map(kartu.map((k) => [k.id, k]));
  const cocok = urutkanKelasRelevan(kelas, terlemah).filter((k) => !sudah.has(k.id));
  return { items: cocok.slice(0, MAKS_KELAS_COCOK).flatMap((k) => perId.get(k.id) ?? []), lebih: cocok.length > MAKS_KELAS_COCOK };
}
