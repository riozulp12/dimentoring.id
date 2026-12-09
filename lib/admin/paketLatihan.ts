import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { aksesSiswa, daftarSubtesLatihan } from "@/lib/latihan/server";
import type { Produk } from "@/lib/shared/latihan/paket";

export const KOLOM_PRODUK =
  "id, nama, cakupan, subtes_id, tingkat, harga_normal, harga_diskon, berlaku_sampai, dijual_sampai, durasi_minimum_hari, aktif";

export interface BarisProduk {
  id: string;
  nama: string;
  cakupan: Produk["cakupan"];
  subtes_id: string | null;
  tingkat: Produk["tingkat"];
  harga_normal: number | null;
  harga_diskon: number | null;
  berlaku_sampai: string | null;
  dijual_sampai: string | null;
  durasi_minimum_hari: number | null;
  aktif: boolean;
}

export const keProduk = (b: BarisProduk): Produk => ({
  id: b.id,
  nama: b.nama,
  cakupan: b.cakupan,
  subtesId: b.subtes_id,
  tingkat: b.tingkat,
  hargaNormal: b.harga_normal,
  hargaDiskon: b.harga_diskon,
  berlakuSampai: b.berlaku_sampai,
  dijualSampai: b.dijual_sampai,
  durasiMinimumHari: b.durasi_minimum_hari,
  aktif: b.aktif,
});

export interface SubtesPaket {
  id: string;
  nama: string;
  /** null = memakai bawaan. */
  jumlahSoalPaket: number | null;
  terbit: { mudah: number; sedang: number; hots: number };
}

export interface PemegangAkses {
  id: string;
  nama: string;
  email: string;
  cakupan: string;
  tingkat: string;
  sumber: string;
  /** null: sumber bayar = tanpa batas waktu; bonus_kelas = mengikuti kelas. Tampilkan lewat keteranganAkhirAkses. */
  berakhirPada: string | null;
  status: "aktif" | "berakhir" | "dicabut" | "tidak_berlaku";
  alasanCabut: string | null;
}

export interface DataPaketLatihan {
  produk: Produk[];
  penjualanAktif: boolean;
  subtes: SubtesPaket[];
  /** 200 akses terbaru. */
  akses: PemegangAkses[];
}

interface BarisAksesAdmin {
  id: string;
  user_id: string;
  cakupan: string;
  subtes_id: string | null;
  tingkat: string;
  sumber: string;
  berakhir_pada: string | null;
  dicabut_pada: string | null;
  dicabut_alasan: string | null;
}

const TINGKAT_KESULITAN = ["mudah", "sedang", "hots"] as const;

/** null = gagal dibaca (jangan ditampilkan sebagai "kosong"). */
export async function getPaketLatihanData(): Promise<DataPaketLatihan | null> {
  const gagal = (galat: unknown) => {
    console.error("[getPaketLatihanData] gagal:", galat);
    return null;
  };
  const [produk, pengaturan, jumlah, akses, daftar] = await Promise.all([
    supabaseServer.from("paket_latihan_produk").select(KOLOM_PRODUK),
    supabaseServer.from("pengaturan_latihan").select("penjualan_aktif").maybeSingle(),
    supabaseServer.from("pengaturan_latihan_subtes").select("subtes_id, jumlah_soal_paket"),
    supabaseServer
      .from("latihan_akses")
      .select("id, user_id, cakupan, subtes_id, tingkat, sumber, berakhir_pada, dicabut_pada, dicabut_alasan")
      .order("dibuat_pada", { ascending: false })
      .limit(200),
    daftarSubtesLatihan(),
  ]);
  const galat = produk.error ?? pengaturan.error ?? jumlah.error ?? akses.error;
  if (galat || daftar === "gagal") return gagal(galat ?? "subtes");

  const hitung = await Promise.all(
    daftar.flatMap((s) =>
      TINGKAT_KESULITAN.map((t) =>
        supabaseServer
          .from("soal_bank")
          .select("id", { count: "exact", head: true })
          .eq("subtes_id", s.id)
          .eq("status", "terpublikasi")
          .eq("tingkat_kesulitan", t),
      ),
    ),
  );
  const rusak = hitung.find((h) => h.error);
  if (rusak) return gagal(rusak.error);

  const baris = (akses.data ?? []) as unknown as BarisAksesAdmin[];
  const pemilik = [...new Set(baris.map((a) => a.user_id))];
  const [pengguna, berlaku] = await Promise.all([
    supabaseServer.from("users").select("id, nama, email").in("id", pemilik),
    // Sah/tidaknya (termasuk pembayaran & kelas) dihitung database, per siswa.
    Promise.all(pemilik.map(aksesSiswa)),
  ]);
  if (pengguna.error || berlaku.includes("gagal")) return gagal(pengguna.error ?? "akses");
  const sah = new Set(berlaku.flatMap((b) => (b === "gagal" ? [] : b.map((x) => x.akses_id))));
  const orang = new Map(((pengguna.data ?? []) as { id: string; nama: string; email: string }[]).map((u) => [u.id, u]));
  const urutan = new Map(daftar.map((s, i) => [s.id, i]));
  const namaSubtes = new Map(daftar.map((s) => [s.id, s.nama]));
  const isian = new Map(
    ((jumlah.data ?? []) as { subtes_id: string; jumlah_soal_paket: number }[]).map((x) => [x.subtes_id, x.jumlah_soal_paket]),
  );
  const status = (a: BarisAksesAdmin): PemegangAkses["status"] => {
    if (a.dicabut_pada) return "dicabut";
    if (sah.has(a.id)) return "aktif";
    return a.berakhir_pada && Date.parse(a.berakhir_pada) <= Date.now() ? "berakhir" : "tidak_berlaku";
  };

  return {
    penjualanAktif: (pengaturan.data as { penjualan_aktif?: boolean } | null)?.penjualan_aktif === true,
    // Per subtes dulu (urutan SNBT), "semua" terakhir.
    produk: ((produk.data ?? []) as unknown as BarisProduk[])
      .map(keProduk)
      .sort((a, b) => (urutan.get(a.subtesId ?? "") ?? 99) - (urutan.get(b.subtesId ?? "") ?? 99)),
    subtes: daftar.map((s, i) => ({
      id: s.id,
      nama: s.nama,
      jumlahSoalPaket: isian.get(s.id) ?? null,
      terbit: { mudah: hitung[i * 3].count ?? 0, sedang: hitung[i * 3 + 1].count ?? 0, hots: hitung[i * 3 + 2].count ?? 0 },
    })),
    akses: baris.map((a) => ({
      id: a.id,
      nama: orang.get(a.user_id)?.nama ?? "-",
      email: orang.get(a.user_id)?.email ?? "-",
      cakupan: a.cakupan === "semua" ? "Semua subtes" : (namaSubtes.get(a.subtes_id ?? "") ?? "Subtes"),
      tingkat: a.tingkat,
      sumber: a.sumber,
      berakhirPada: a.berakhir_pada,
      status: status(a),
      alasanCabut: a.dicabut_alasan,
    })),
  };
}
