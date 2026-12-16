import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { aksesSiswa, daftarSubtesLatihan } from "@/lib/latihan/server";
import type { Produk } from "@/lib/shared/latihan/paket";

export const KOLOM_PRODUK =
  "id, nama, cakupan, subtes_id, tingkat, harga_normal, harga_diskon, berlaku_sampai, dijual_mulai, dijual_sampai, durasi_minimum_hari, aktif";

export interface BarisProduk {
  id: string;
  nama: string;
  cakupan: Produk["cakupan"];
  subtes_id: string | null;
  tingkat: Produk["tingkat"];
  harga_normal: number | null;
  harga_diskon: number | null;
  berlaku_sampai: string | null;
  dijual_mulai: string | null;
  dijual_sampai: string | null;
  durasi_minimum_hari: number | null;
  aktif: boolean;
}

/** `subtesIds`: himpunan subtes paket 'pilihan' (tabel paket_latihan_produk_subtes); kosong untuk cakupan lain. */
export const keProduk = (b: BarisProduk, subtesIds: string[] = []): Produk => ({
  id: b.id,
  nama: b.nama,
  cakupan: b.cakupan,
  subtesId: b.subtes_id,
  subtesIds,
  tingkat: b.tingkat,
  hargaNormal: b.harga_normal,
  hargaDiskon: b.harga_diskon,
  berlakuSampai: b.berlaku_sampai,
  dijualMulai: b.dijual_mulai,
  dijualSampai: b.dijual_sampai,
  durasiMinimumHari: b.durasi_minimum_hari,
  aktif: b.aktif,
});

/** Semua paket yang tampil di daftar (tidak diarsipkan) dengan himpunan subtesnya; null = gagal dibaca. */
export async function bacaProduk(): Promise<Produk[] | null> {
  const [produk, himpunan] = await Promise.all([
    supabaseServer.from("paket_latihan_produk").select(KOLOM_PRODUK).is("diarsipkan_pada", null),
    supabaseServer.from("paket_latihan_produk_subtes").select("produk_id, subtes_id"),
  ]);
  if (produk.error || himpunan.error) {
    console.error("[bacaProduk] gagal:", produk.error ?? himpunan.error);
    return null;
  }
  const perProduk = new Map<string, string[]>();
  for (const h of (himpunan.data ?? []) as { produk_id: string; subtes_id: string }[]) {
    perProduk.set(h.produk_id, [...(perProduk.get(h.produk_id) ?? []), h.subtes_id]);
  }
  return ((produk.data ?? []) as unknown as BarisProduk[]).map((b) => keProduk(b, perProduk.get(b.id) ?? []));
}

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
  /** Satu subtes, "Semua subtes", atau "Gabungan: A, B, C" (satu entri untuk satu grup akses paket gabungan). */
  cakupan: string;
  /** Nama subtes dalam entri ini (satu untuk akses tunggal, beberapa untuk grup). */
  subtesNama: string[];
  tingkat: string;
  sumber: string;
  /** null: sumber bayar = tanpa batas waktu; bonus_kelas = mengikuti kelas. Tampilkan lewat keteranganAkhirAkses. */
  berakhirPada: string | null;
  status: "aktif" | "berakhir" | "dicabut" | "tidak_berlaku";
  alasanCabut: string | null;
}

/** Pengaturan pembayaran Paket Latihan (db/add_latihan_3b2.sql); bawaan dipakai bila kolom belum ada (migrasi belum jalan). */
export interface PengaturanBayar {
  hargaBayarMinimum: number;
  ambangMetodeMurah: number;
  batasiMetodeMurah: boolean;
  maksTagihanMenunggu: number;
}

export const PENGATURAN_BAYAR_BAWAAN: PengaturanBayar = {
  hargaBayarMinimum: 10000,
  ambangMetodeMurah: 50000,
  batasiMetodeMurah: false,
  maksTagihanMenunggu: 3,
};

function bacaPengaturanBayar(baris: Record<string, unknown> | null): PengaturanBayar {
  const angka = (v: unknown, bawaan: number) => (typeof v === "number" && Number.isFinite(v) ? v : bawaan);
  return {
    hargaBayarMinimum: angka(baris?.harga_bayar_minimum, PENGATURAN_BAYAR_BAWAAN.hargaBayarMinimum),
    ambangMetodeMurah: angka(baris?.ambang_metode_murah, PENGATURAN_BAYAR_BAWAAN.ambangMetodeMurah),
    batasiMetodeMurah: baris?.batasi_metode_murah === true,
    maksTagihanMenunggu: angka(baris?.maks_tagihan_menunggu, PENGATURAN_BAYAR_BAWAAN.maksTagihanMenunggu),
  };
}

export interface DataPaketLatihan {
  produk: Produk[];
  penjualanAktif: boolean;
  pengaturanBayar: PengaturanBayar;
  subtes: SubtesPaket[];
  /** 200 entri akses terbaru (baris bergrup digabung jadi satu entri). */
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
  grup_id: string | null;
}

const TINGKAT_KESULITAN = ["mudah", "sedang", "hots"] as const;

/** null = gagal dibaca (jangan ditampilkan sebagai "kosong"). */
export async function getPaketLatihanData(): Promise<DataPaketLatihan | null> {
  const gagal = (galat: unknown) => {
    console.error("[getPaketLatihanData] gagal:", galat);
    return null;
  };
  const [produk, pengaturan, jumlah, akses, daftar] = await Promise.all([
    bacaProduk(),
    supabaseServer.from("pengaturan_latihan").select("*").limit(1).maybeSingle(),
    supabaseServer.from("pengaturan_latihan_subtes").select("subtes_id, jumlah_soal_paket"),
    supabaseServer
      .from("latihan_akses")
      .select("id, user_id, cakupan, subtes_id, tingkat, sumber, berakhir_pada, dicabut_pada, dicabut_alasan, grup_id")
      .order("dibuat_pada", { ascending: false })
      .limit(500),
    daftarSubtesLatihan(),
  ]);
  const galat = pengaturan.error ?? jumlah.error ?? akses.error;
  if (galat || produk === null || daftar === "gagal") return gagal(galat ?? "produk atau subtes");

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

  // Baris yang diberikan bersama (grup_id sama, paket gabungan) tampil sebagai SATU entri berisi subtes-subtesnya.
  const entri: { induk: BarisAksesAdmin; anggota: BarisAksesAdmin[] }[] = [];
  const grup = new Map<string, { induk: BarisAksesAdmin; anggota: BarisAksesAdmin[] }>();
  for (const a of baris) {
    const ada = a.grup_id ? grup.get(a.grup_id) : undefined;
    if (ada) ada.anggota.push(a);
    else {
      const baru = { induk: a, anggota: [a] };
      entri.push(baru);
      if (a.grup_id) grup.set(a.grup_id, baru);
    }
  }
  const namaCakupan = (a: BarisAksesAdmin) => (a.cakupan === "semua" ? "Semua subtes" : (namaSubtes.get(a.subtes_id ?? "") ?? "Subtes"));
  const statusGrup = (anggota: BarisAksesAdmin[]): PemegangAkses["status"] => {
    const semua = anggota.map(status);
    if (semua.every((x) => x === "dicabut")) return "dicabut";
    return semua.find((x) => x === "aktif") ?? semua.find((x) => x !== "dicabut") ?? "tidak_berlaku";
  };

  return {
    penjualanAktif: (pengaturan.data as { penjualan_aktif?: boolean } | null)?.penjualan_aktif === true,
    pengaturanBayar: bacaPengaturanBayar(pengaturan.data as Record<string, unknown> | null),
    // Per subtes dulu (urutan SNBT), gabungan, lalu "semua" terakhir.
    produk: [...produk].sort((a, b) => {
      const kunci = (p: Produk) => (p.cakupan === "subtes" ? (urutan.get(p.subtesId ?? "") ?? 98) : p.cakupan === "pilihan" ? 99 : 100);
      return kunci(a) - kunci(b);
    }),
    subtes: daftar.map((s, i) => ({
      id: s.id,
      nama: s.nama,
      jumlahSoalPaket: isian.get(s.id) ?? null,
      terbit: { mudah: hitung[i * 3].count ?? 0, sedang: hitung[i * 3 + 1].count ?? 0, hots: hitung[i * 3 + 2].count ?? 0 },
    })),
    akses: entri.slice(0, 200).map(({ induk: a, anggota }) => {
      const nama = anggota.map(namaCakupan);
      return {
        id: a.id,
        nama: orang.get(a.user_id)?.nama ?? "-",
        email: orang.get(a.user_id)?.email ?? "-",
        cakupan: anggota.length > 1 ? `Gabungan: ${nama.join(", ")}` : nama[0],
        subtesNama: nama,
        tingkat: a.tingkat,
        sumber: a.sumber,
        berakhirPada: a.berakhir_pada,
        status: anggota.length > 1 ? statusGrup(anggota) : status(a),
        alasanCabut: a.dicabut_alasan,
      };
    }),
  };
}
