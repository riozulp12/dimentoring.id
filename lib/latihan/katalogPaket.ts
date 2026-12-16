import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { hitungHemat, type ProdukHarga } from "@/lib/shared/latihan/hemat";

/** Data katalog /latihan/paket: produk yang sedang dijual (jendela jual WIB), harga efektif, lencana hemat, dan kepemilikan siswa. */

export interface KartuPaket {
  id: string;
  nama: string;
  cakupan: "subtes" | "pilihan" | "semua";
  tingkat: "reguler" | "hots";
  /** Nama subtes yang dicakup; kosong untuk 'semua'. */
  isi: string[];
  hargaNormal: number;
  /** Harga yang ditagih sebelum promo (harga_diskon bila ada). */
  harga: number;
  hemat: number;
  dimiliki: boolean;
}

export interface KatalogPaket {
  penjualanAktif: boolean;
  reguler: KartuPaket[];
  hots: KartuPaket[];
}

type BarisProduk = {
  id: string;
  nama: string;
  cakupan: KartuPaket["cakupan"];
  subtes_id: string | null;
  tingkat: KartuPaket["tingkat"];
  harga_normal: number | null;
  harga_diskon: number | null;
};

export async function getKatalogPaket(userId: string | null): Promise<KatalogPaket | "gagal"> {
  const [jualRes, setRes] = await Promise.all([
    supabaseServer.rpc("latihan_produk_dijual"),
    supabaseServer.from("pengaturan_latihan").select("penjualan_aktif").limit(1).maybeSingle(),
  ]);
  if (jualRes.error || setRes.error) {
    console.error("[katalogPaket] baca produk/pengaturan gagal (kode " + (jualRes.error?.code ?? setRes.error?.code ?? "?") + ").");
    return "gagal";
  }
  const ids = ((jualRes.data ?? []) as { produk_id: string }[]).map((r) => r.produk_id);
  const penjualanAktif = setRes.data?.penjualan_aktif === true;
  if (ids.length === 0) return { penjualanAktif, reguler: [], hots: [] };

  const [produkRes, isiRes, miliki] = await Promise.all([
    supabaseServer.from("paket_latihan_produk").select("id, nama, cakupan, subtes_id, tingkat, harga_normal, harga_diskon").in("id", ids),
    supabaseServer.from("paket_latihan_produk_subtes").select("produk_id, subtes_id").in("produk_id", ids),
    userId ? supabaseServer.rpc("latihan_produk_dimiliki", { p_user_id: userId }) : Promise.resolve({ data: [], error: null }),
  ]);
  if (produkRes.error || isiRes.error || miliki.error) {
    console.error("[katalogPaket] baca detail produk gagal.");
    return "gagal";
  }

  const produk = ((produkRes.data ?? []) as BarisProduk[]).filter((p) => p.harga_normal !== null);
  const subtesPilihan = new Map<string, string[]>();
  for (const r of (isiRes.data ?? []) as { produk_id: string; subtes_id: string }[]) {
    subtesPilihan.set(r.produk_id, [...(subtesPilihan.get(r.produk_id) ?? []), r.subtes_id]);
  }
  const idSubtes = (p: BarisProduk): string[] =>
    p.cakupan === "subtes" ? (p.subtes_id ? [p.subtes_id] : []) : p.cakupan === "pilihan" ? (subtesPilihan.get(p.id) ?? []) : [];

  const semuaSubtes = [...new Set(produk.flatMap(idSubtes))];
  const namaSubtes = new Map<string, string>();
  if (semuaSubtes.length > 0) {
    const { data, error } = await supabaseServer.from("subtes").select("id, nama").in("id", semuaSubtes);
    if (error) {
      console.error("[katalogPaket] baca nama subtes gagal.");
      return "gagal";
    }
    for (const s of (data ?? []) as { id: string; nama: string }[]) namaSubtes.set(s.id, s.nama);
  }

  const dimiliki = new Set(((miliki.data ?? []) as { produk_id: string }[]).map((r) => r.produk_id));
  const harga = (p: BarisProduk) => p.harga_diskon ?? (p.harga_normal as number);
  const daftarHarga: ProdukHarga[] = produk.map((p) => ({ id: p.id, cakupan: p.cakupan, tingkat: p.tingkat, subtesIds: idSubtes(p), harga: harga(p) }));

  const kartu: KartuPaket[] = produk.map((p, i) => ({
    id: p.id,
    nama: p.nama,
    cakupan: p.cakupan,
    tingkat: p.tingkat,
    isi: idSubtes(p).map((id) => namaSubtes.get(id) ?? "Subtes").sort((a, b) => a.localeCompare(b, "id")),
    hargaNormal: p.harga_normal as number,
    harga: harga(p),
    hemat: hitungHemat(daftarHarga[i], daftarHarga),
    dimiliki: dimiliki.has(p.id),
  }));
  const urut = (a: KartuPaket, b: KartuPaket) => a.harga - b.harga || a.nama.localeCompare(b.nama, "id");
  return {
    penjualanAktif,
    reguler: kartu.filter((k) => k.tingkat === "reguler").sort(urut),
    hots: kartu.filter((k) => k.tingkat === "hots").sort(urut),
  };
}

/** Id produk yang dimiliki siswa (per siswa, tidak di-cache). "gagal" = tidak diketahui, jangan dianggap tidak punya. */
export async function produkDimilikiSiswa(userId: string): Promise<Set<string> | "gagal"> {
  const { data, error } = await supabaseServer.rpc("latihan_produk_dimiliki", { p_user_id: userId });
  if (error) {
    console.error("[katalogPaket] baca produk dimiliki gagal (kode " + (error.code ?? "?") + ").");
    return "gagal";
  }
  return new Set(((data ?? []) as { produk_id: string }[]).map((r) => r.produk_id));
}
