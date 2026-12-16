/**
 * Logika murni penagihan Paket Latihan (PR 3b-2): pemetaan status SQL ke pesan Indonesia, pemilihan metode bayar, nama pelanggan.
 * Tanpa akses database/jaringan supaya mudah diuji. Jumlah tagihan TIDAK pernah dihitung di sini: hanya SQL (latihan_siapkan_tagihan).
 */

/**
 * Metode bayar yang diizinkan untuk tagihan kecil (QRIS + e-wallet) agar biaya kanal tidak memakan harga.
 * CATATAN: nilai persis yang diterima Mayar BELUM diverifikasi dengan pembelian kecil sungguhan. Karena itu pembatasan
 * mati secara bawaan (pengaturan_latihan.batasi_metode_murah = false); bila Mayar menolak nilai ini, tagihan digagalkan
 * dengan pesan jelas dan TIDAK diulang tanpa pembatasan.
 */
export const METODE_BAYAR_MURAH: readonly string[] = ["QRIS", "GOPAY", "OVO", "DANA", "SHOPEEPAY", "LINKAJA"];

/**
 * Daftar metode yang dikirim ke Mayar, atau undefined (= tanpa field paymentMethod). Hanya bila pembatasan dinyalakan Admin
 * DAN jumlah di bawah ambang. SQL sudah menghitung hal yang sama (metode_dibatasi); fungsi ini dipakai uji dan sebagai pagar kedua.
 */
export function pilihMetodeBayar(input: { jumlah: number; ambang: number; batasi: boolean }): readonly string[] | undefined {
  if (!input.batasi) return undefined;
  if (!Number.isFinite(input.jumlah) || !Number.isFinite(input.ambang)) return undefined;
  return input.jumlah < input.ambang ? METODE_BAYAR_MURAH : undefined;
}

/** Nama untuk "Kepada" di halaman Mayar: nama akun; kosong -> bagian lokal email; tetap kosong -> "Siswa Dimentoring". */
export function namaPelangganMayar(nama: unknown, email: unknown): string {
  const bersih = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  const n = bersih(nama);
  if (n) return n.slice(0, 100);
  const e = bersih(email);
  const lokal = e.includes("@") ? e.split("@")[0] : e;
  return (lokal || "Siswa Dimentoring").slice(0, 100);
}

export function deskripsiTagihanPaket(namaPaket: string, orderId: string): string {
  return `Paket Latihan Dimentoring: ${namaPaket} (${orderId})`.slice(0, 250);
}

export const PESAN_KODE_GENERIK = "Kode tidak bisa dipakai.";
export const PESAN_PERSETUJUAN_DIPERLUKAN =
  "Centang persetujuan ketentuan Paket Latihan dulu (produk digital dan ketentuan pengembalian dana) sebelum membayar.";

const PESAN: Record<string, [string, number]> = {
  input_tidak_valid: ["Permintaan tidak valid.", 400],
  akun_tidak_ditemukan: ["Akun tidak ditemukan. Silakan masuk lagi.", 401],
  penjualan_nonaktif: ["Paket Latihan belum dibuka untuk dibeli. Segera hadir.", 403],
  produk_tidak_ditemukan: ["Paket tidak ditemukan.", 404],
  produk_tidak_aktif: ["Paket ini sedang tidak dijual.", 409],
  harga_belum_diisi: ["Paket ini belum bisa dibeli.", 409],
  di_luar_jendela_jual: ["Paket ini sedang tidak dalam masa penjualan.", 409],
  produk_tidak_valid: ["Paket ini belum bisa dibeli. Hubungi admin.", 409],
  sudah_punya: ["Kamu sudah memiliki akses ke seluruh isi paket ini.", 409],
  tagihan_menunggu: ["Kamu masih punya tagihan untuk paket ini yang belum dibayar.", 409],
  terlalu_banyak_tagihan: ["Kamu punya terlalu banyak tagihan yang belum dibayar. Selesaikan atau tunggu kedaluwarsa (24 jam).", 429],
  persetujuan_diperlukan: [PESAN_PERSETUJUAN_DIPERLUKAN, 400],
  // Semua sebab kode tidak bisa dipakai dijadikan SATU pesan, supaya tidak bisa dipakai menebak kode yang ada. Rinciannya hanya di log server.
  kode_tidak_valid: [PESAN_KODE_GENERIK, 400],
  kode_tidak_aktif: [PESAN_KODE_GENERIK, 400],
  kode_belum_berlaku: [PESAN_KODE_GENERIK, 400],
  kode_kedaluwarsa: [PESAN_KODE_GENERIK, 400],
  kode_kuota_habis: [PESAN_KODE_GENERIK, 400],
  kode_tidak_berlaku_paket: [PESAN_KODE_GENERIK, 400],
  harga_di_bawah_minimum: ["Harga setelah diskon di bawah batas minimum pembayaran. Coba tanpa kode promo atau hubungi admin.", 400],
};

const PESAN_UMUM: [string, number] = ["Gagal menyiapkan tagihan. Coba lagi nanti.", 500];

/** Status `kode_*` (kode promo tidak bisa dipakai, apa pun sebabnya). */
export const adalahStatusKode = (status: unknown): boolean => typeof status === "string" && status.startsWith("kode_");

/** Status yang boleh dikirim ke klien: semua sebab kode gagal disamarkan jadi satu nilai. */
export function statusUntukKlien(status: unknown): string {
  if (adalahStatusKode(status)) return "kode_tidak_bisa_dipakai";
  return typeof status === "string" ? status : "gagal";
}

/** Status SQL (latihan_siapkan_tagihan / latihan_hitung_harga) -> [pesan Indonesia, kode HTTP]. Status tak dikenal -> pesan umum 500. */
export function pesanStatusTagihan(status: unknown): { pesan: string; http: number } {
  const [pesan, http] = (typeof status === "string" && Object.hasOwn(PESAN, status) ? PESAN[status] : PESAN_UMUM) as [string, number];
  return { pesan, http };
}

export const PESAN_GAGAL_MAYAR = "Gagal membuat tagihan pembayaran. Coba lagi nanti.";
export const PESAN_MAYAR_TERLALU_CEPAT = "Permintaan pembayaran terlalu cepat. Tunggu 1 menit lalu coba lagi.";
export const PESAN_METODE_DITOLAK =
  "Pembatasan metode pembayaran ditolak oleh penyedia pembayaran. Tagihan dibatalkan; hubungi admin.";
export const PESAN_TAGIHAN_SEDANG_DIBUAT = "Tagihan untuk paket ini sedang dibuat. Coba lagi sebentar lagi.";
