/**
 * Lencana "Hemat Rp X" di katalog Paket Latihan: selisih antara membeli satuan (subtes per subtes, tingkat yang sama) dan membeli
 * paket gabungan/semua. Dihitung dari harga di database, tanpa angka tetap. Hanya untuk tampilan; yang ditagih tetap dari SQL.
 */

export interface ProdukHarga {
  id: string;
  cakupan: "subtes" | "pilihan" | "semua";
  tingkat: "reguler" | "hots";
  /** Subtes yang dicakup ('subtes' = satu, 'pilihan' = daftar); kosong untuk 'semua'. */
  subtesIds: string[];
  /** harga_diskon bila ada, jika tidak harga_normal (rupiah). */
  harga: number;
}

/** Rupiah hemat (bilangan bulat >= 0). 0 = tidak lebih murah / tidak bisa dibandingkan, jadi lencana tidak tampil. */
export function hitungHemat(produk: ProdukHarga, semua: readonly ProdukHarga[]): number {
  if (produk.cakupan === "subtes") return 0;
  const termurahPerSubtes = new Map<string, number>();
  for (const p of semua) {
    if (p.cakupan !== "subtes" || p.tingkat !== produk.tingkat || p.subtesIds.length !== 1) continue;
    const id = p.subtesIds[0];
    const lama = termurahPerSubtes.get(id);
    if (lama === undefined || p.harga < lama) termurahPerSubtes.set(id, p.harga);
  }
  let jumlahSatuan = 0;
  if (produk.cakupan === "pilihan") {
    if (produk.subtesIds.length === 0) return 0;
    for (const id of produk.subtesIds) {
      const harga = termurahPerSubtes.get(id);
      if (harga === undefined) return 0; // ada subtes tanpa produk satuan: tidak bisa dibandingkan jujur
      jumlahSatuan += harga;
    }
  } else {
    if (termurahPerSubtes.size === 0) return 0;
    for (const harga of termurahPerSubtes.values()) jumlahSatuan += harga;
  }
  return Math.max(0, Math.round(jumlahSatuan - produk.harga));
}
