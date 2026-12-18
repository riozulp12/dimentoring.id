-- Verifikasi (hanya baca) sesudah db/rename_subtes_literasi.sql di-COMMIT. Jalankan per blok.

-- 1. Harapan: tepat dua baris, "Literasi dalam Bahasa Inggris" dan "Literasi Ilmu Pengetahuan".
SELECT id, nama, kategori, mapel_dasar FROM subtes WHERE nama ILIKE 'Literasi%' ORDER BY nama;

-- 2. Harapan: 0 baris. Produk Paket Latihan yang namanya masih memuat varian nama lama.
SELECT id, nama, aktif, berlaku_sampai FROM paket_latihan_produk WHERE nama ~* 'literasi[^,+&/]*indonesia' ORDER BY nama;

-- 3. Harapan: 0 baris. Kelas yang namanya masih memuat varian nama lama.
SELECT id, nama FROM kelas WHERE nama ~* 'literasi[^,+&/]*indonesia' ORDER BY nama;

-- 4. Harapan: setiap baris bernama "Literasi Ilmu Pengetahuan".
SELECT k.tahun_seleksi, k.versi, k.aktif, x.e->>'nama' AS nama_lbi
  FROM snbt_konfigurasi k, jsonb_array_elements(k.subtes) x(e)
 WHERE x.e->>'kode' = 'lbi'
 ORDER BY 1, 2;

-- 5. Informasi (teks bebas, tidak diubah otomatis): deskripsi Kelas yang masih menyebut nama lama.
SELECT id, nama FROM kelas WHERE deskripsi ~* 'literasi[^,+&/]*indonesia' ORDER BY nama;
