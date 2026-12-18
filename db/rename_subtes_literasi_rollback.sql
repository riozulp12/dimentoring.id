-- Pembatalan db/rename_subtes_literasi.sql: kembalikan nama lama. Kode aplikasi tidak perlu dikembalikan
-- (kedua nama tetap dikenali). Keterbatasan: produk/kelas yang dulu memakai "Literasi Bahasa Indonesia"
-- kembali sebagai "Literasi dalam Bahasa Indonesia".
--
-- Latihan dulu: berakhir ROLLBACK. Setelah yakin, ganti ke COMMIT.

BEGIN;

-- 1. Tabel master subtes (id tidak berubah, semua relasi tetap).
UPDATE subtes SET nama = 'Literasi dalam Bahasa Indonesia'
 WHERE nama IN ('Literasi Ilmu Pengetahuan');

-- 2. Nama produk Paket Latihan: hanya bagian nama subtesnya. Produk aktif yang tanggal aksesnya sudah lewat
--    dilewati (trigger jaga tanggal menolak update-nya); verify akan menampilkannya.
UPDATE paket_latihan_produk
   SET nama = replace(nama, 'Literasi Ilmu Pengetahuan', 'Literasi dalam Bahasa Indonesia')
 WHERE (nama LIKE '%Literasi Ilmu Pengetahuan%')
   AND NOT (aktif AND berlaku_sampai IS NOT NULL AND berlaku_sampai < (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date);

-- 3. Nama Kelas (produk kelas).
UPDATE kelas
   SET nama = replace(nama, 'Literasi Ilmu Pengetahuan', 'Literasi dalam Bahasa Indonesia')
 WHERE nama LIKE '%Literasi Ilmu Pengetahuan%';

-- 4. Nama subtes di konfigurasi Assessment SNBT (kode "lbi" tidak berubah).
UPDATE snbt_konfigurasi
   SET subtes = (
         SELECT jsonb_agg(
                  CASE WHEN x.e->>'kode' = 'lbi' AND x.e->>'nama' IN ('Literasi Ilmu Pengetahuan')
                       THEN jsonb_set(x.e, '{nama}', to_jsonb('Literasi Bahasa Indonesia'::text))
                       ELSE x.e END
                  ORDER BY x.urut)
           FROM jsonb_array_elements(snbt_konfigurasi.subtes) WITH ORDINALITY AS x(e, urut))
 WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(snbt_konfigurasi.subtes) y(e)
                WHERE y.e->>'kode' = 'lbi' AND y.e->>'nama' IN ('Literasi Ilmu Pengetahuan'));

ROLLBACK;
