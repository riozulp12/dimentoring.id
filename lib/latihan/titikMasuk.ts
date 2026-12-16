import "server-only";
import { getKelasByKategori } from "@/lib/dashboard/getProgramData";
import { SESSION_COOKIE_NAME, type Sesi } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { getKatalogPaket } from "@/lib/latihan/katalogPaket";
import { pemilikDariKuki, type Kuki } from "@/lib/latihan/identitas";
import { aksesSiswa, daftarSubtesLatihan, riwayatLatihan, type SesiMuatan } from "@/lib/latihan/server";
import { supabaseServer } from "@/lib/supabase/server";
import {
  bolehTampilPaket,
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

/** Data titik masuk Paket Latihan. Semua dibaca di server; tampilan hanya merender hasilnya. */

/** Saklar "Penjualan aktif" (pengaturan_latihan). Gagal baca = anggap mati, jadi ajakan beli tidak muncul. */
export async function bacaPenjualanAktif(): Promise<boolean> {
  const { data, error } = await supabaseServer.from("pengaturan_latihan").select("penjualan_aktif").limit(1).maybeSingle();
  if (error) {
    console.error("[titikMasuk] baca pengaturan gagal (kode " + (error.code ?? "?") + ").");
    return false;
  }
  return data?.penjualan_aktif === true;
}

/** Ajakan beli paket boleh tampil untuk sesi ini: fitur Latihan menyala, lalu penjualan aktif atau admin. */
export async function bolehTampilPaketUntuk(role: Sesi["role"] | null | undefined): Promise<boolean> {
  if (!isLatihanSiswaAktif()) return false;
  return bolehTampilPaket({ penjualanAktif: await bacaPenjualanAktif(), admin: role === "admin" });
}

/** Kelas katalog SNBT yang masih bisa dibeli, beserta subtes yang dicakup (kelas_subtes). */
async function muatKelasRingkas(): Promise<KelasRingkas[]> {
  const kelas = (await getKelasByKategori("snbt")).filter((k) => !k.kapasitasInfo.penuh && !k.kapasitasInfo.ditutup);
  if (kelas.length === 0) return [];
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
  return kelas.map((k) => ({
    id: k.id,
    nama: k.nama,
    harga: k.hargaSetelahDiskon,
    subtes: peta.get(k.id) ?? (k.subtesNama ? [k.subtesNama] : []),
  }));
}

/**
 * Blok penawaran di layar hasil latihan. null = tidak ditampilkan (bukan siswa/admin, fitur mati, atau tidak ada isi).
 * Subtes terlemah = skor terendah dari latihan selesai terakhir, termasuk latihan ini.
 */
export async function muatPenawaranHasil(kuki: Kuki, sesi: SesiMuatan): Promise<PenawaranHasil | null> {
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  if (!session || (session.role !== "student" && session.role !== "admin")) return null;

  const [tampilPaket, kelas, pemilik] = await Promise.all([bolehTampilPaketUntuk(session.role), muatKelasRingkas(), pemilikDariKuki(kuki)]);

  const skor: SkorSubtes[] = [
    { subtesNama: sesi.subtes.nama, benar: sesi.soal.filter((s) => s.hasil?.benar).length, total: sesi.soal.length },
  ];
  if (pemilik && pemilik !== "gagal") {
    const riwayat = await riwayatLatihan(pemilik, 1);
    if (riwayat !== "gagal") {
      for (const r of riwayat.item) if (r.sesiId !== sesi.sesiId) skor.push({ subtesNama: r.subtesNama, benar: r.benar, total: r.total });
    }
  }
  const terlemah = subtesTerlemah(skor) ?? sesi.subtes.nama;

  let paket: PaketRingkas[] = [];
  if (tampilPaket) {
    const katalog = await getKatalogPaket(session.userId);
    if (katalog !== "gagal") {
      const akses = await bacaAksesRingkas(session.userId);
      paket = [...katalog.reguler, ...katalog.hots].filter((p) => !sudahTercakup(p, akses));
    }
  }

  const rekomendasiPaket = pilihRekomendasiPaket(paket, terlemah);
  const panel = susunPanel({ paket, kelas, subtes: terlemah, tampilPaket: tampilPaket && paket.length > 0 });
  const rekomendasiKelas = urutkanKelasRelevan(kelas, terlemah)[0] ?? null;
  if (rekomendasiPaket.length === 0 && !rekomendasiKelas && panel.length === 0) return null;
  return { subtesTerlemah: terlemah, tampilPaket: tampilPaket && paket.length > 0, rekomendasiPaket, rekomendasiKelas, panel };
}

/** Akses siswa dengan nama subtes (bukan id) supaya cocok dengan nama di kartu paket. */
async function bacaAksesRingkas(userId: string) {
  const [akses, subtes] = await Promise.all([aksesSiswa(userId), daftarSubtesLatihan()]);
  if (akses === "gagal" || subtes === "gagal") return [];
  const nama = new Map(subtes.map((s) => [s.id, s.nama]));
  return akses.map((a) => ({
    cakupan: a.cakupan,
    subtes: a.subtes_id ? (nama.get(a.subtes_id) ?? null) : null,
    tingkat: a.tingkat,
    sumber: a.sumber,
  }));
}

/** Card "Paket Latihan" di Dashboard Siswa: ajakan boleh tampil dan siswa belum punya akses berbayar sama sekali. */
export async function muatKartuPaketDashboard(kuki: Kuki): Promise<boolean> {
  const session = await bacaSesi(kuki.get(SESSION_COOKIE_NAME)?.value);
  if (session?.role !== "student") return false;
  if (!(await bolehTampilPaketUntuk(session.role))) return false;
  const akses = await bacaAksesRingkas(session.userId);
  return !punyaAksesBerbayar(akses);
}
