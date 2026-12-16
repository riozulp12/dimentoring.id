import "server-only";
import { cacheSingkat } from "@/lib/cache/cacheSingkat";
import { getKelasByKategori } from "@/lib/dashboard/getProgramData";
import { SESSION_COOKIE_NAME, type Sesi } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getKatalogPaket, produkDimilikiSiswa } from "@/lib/latihan/katalogPaket";
import type { Kuki, Pemilik } from "@/lib/latihan/identitas";
import { aksesSiswa, daftarSubtesLatihan, riwayatLatihan, type AksesBerlaku, type RingkasanSesi } from "@/lib/latihan/server";
import { supabaseServer } from "@/lib/supabase/server";
import {
  bolehTampilPaket,
  hargaTermurah,
  pilihRekomendasiPaket,
  punyaAksesBerbayar,
  subtesTerlemah,
  sudahTercakup,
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

/** Saklar "Penjualan aktif" (pengaturan_latihan), cache singkat. Gagal baca = anggap mati dan tidak disimpan. */
export async function bacaPenjualanAktif(): Promise<boolean> {
  const hasil = await cacheSingkat<boolean | "gagal">("latihan:penjualan-aktif", async () => {
    const { data, error } = await supabaseServer.from("pengaturan_latihan").select("penjualan_aktif").limit(1).maybeSingle();
    if (error) {
      console.error("[titikMasuk] baca pengaturan gagal (kode " + (error.code ?? "?") + ").");
      return "gagal";
    }
    return data?.penjualan_aktif === true;
  }, { bolehSimpan: (v) => v !== "gagal" });
  return hasil === true;
}

/** Ajakan beli paket boleh tampil untuk peran ini: fitur Latihan menyala, lalu penjualan aktif atau admin. */
export async function bolehTampilPaketUntuk(role: Sesi["role"] | null | undefined): Promise<boolean> {
  if (!isLatihanSiswaAktif()) return false;
  return bolehTampilPaket({ penjualanAktif: await bacaPenjualanAktif(), admin: role === "admin" });
}

/** Kelas katalog SNBT yang masih bisa dibeli, beserta subtes yang dicakup (kelas_subtes). Sama untuk semua siswa. */
function muatKelasRingkas(): Promise<KelasRingkas[]> {
  type Hasil = { kelas: KelasRingkas[]; utuh: boolean };
  return cacheSingkat<Hasil>("latihan:kelas-snbt", async () => {
    const kelas = (await getKelasByKategori("snbt")).filter((k) => !k.kapasitasInfo.penuh && !k.kapasitasInfo.ditutup);
    if (kelas.length === 0) return { kelas: [], utuh: false };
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
      utuh: !error,
    };
  }, { bolehSimpan: (h) => h.utuh }).then((h) => h.kelas);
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
export async function muatTawaranDaftar(role: Sesi["role"] | null | undefined): Promise<{ tampilPaket: boolean; hargaMulai: number | null }> {
  if (!(await bolehTampilPaketUntuk(role))) return { tampilPaket: false, hargaMulai: null };
  const katalog = await katalogUmum();
  const hargaMulai = katalog === "gagal" ? null : hargaTermurah([...katalog.reguler, ...katalog.hots]);
  return { tampilPaket: hargaMulai !== null, hargaMulai };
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

  const [bolehPaket, kelas, riwayat] = await Promise.all([bolehTampilPaketUntuk(session.role), muatKelasRingkas(), riwayatLatihan(pemilik, 1)]);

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
