-- Ganti nama tampilan subtes: "Literasi dalam Bahasa Indonesia" / "Literasi Bahasa Indonesia"
-- menjadi "Literasi Ilmu Pengetahuan". Hanya NAMA; id dan kode tidak berubah. "Literasi dalam Bahasa Inggris" tidak disentuh.
-- payments.item_snapshot, latihan_sesi, dan riwayat tidak disentuh.
--
-- URUTAN: jalankan SETELAH kode ter-deploy ke Production (kode baru mengenali nama lama dan baru; kode lama
-- belum mengenali nama baru, padahal Preview dan Production satu database).
--   1. db/test_rename_subtes_literasi_DRYRUN.sql  (tidak mengubah apa pun)
--   2. file ini: latihan dulu (berakhir ROLLBACK), setelah yakin ganti ke COMMIT
--   3. db/rename_subtes_literasi_verify.sql
-- Idempotent: dijalankan ulang = 0 baris berubah.

BEGIN;

-- 1. Tabel master subtes (id tidak berubah, semua relasi tetap).
UPDATE subtes SET nama = 'Literasi Ilmu Pengetahuan'
 WHERE nama IN ('Literasi dalam Bahasa Indonesia', 'Literasi Bahasa Indonesia');

-- 2. Nama produk Paket Latihan: hanya bagian nama subtesnya. Produk aktif yang tanggal aksesnya sudah lewat
--    dilewati (trigger jaga tanggal menolak update-nya); verify akan menampilkannya.
UPDATE paket_latihan_produk
   SET nama = replace(replace(nama, 'Literasi dalam Bahasa Indonesia', 'Literasi Ilmu Pengetahuan'), 'Literasi Bahasa Indonesia', 'Literasi Ilmu Pengetahuan')
 WHERE (nama LIKE '%Literasi dalam Bahasa Indonesia%' OR nama LIKE '%Literasi Bahasa Indonesia%')
   AND NOT (aktif AND berlaku_sampai IS NOT NULL AND berlaku_sampai < (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date);

-- 3. Nama Kelas (produk kelas).
UPDATE kelas
   SET nama = replace(replace(nama, 'Literasi dalam Bahasa Indonesia', 'Literasi Ilmu Pengetahuan'), 'Literasi Bahasa Indonesia', 'Literasi Ilmu Pengetahuan')
 WHERE nama LIKE '%Literasi dalam Bahasa Indonesia%' OR nama LIKE '%Literasi Bahasa Indonesia%';

-- 4. Nama subtes di konfigurasi Assessment SNBT (kode "lbi" tidak berubah).
UPDATE snbt_konfigurasi
   SET subtes = (
         SELECT jsonb_agg(
                  CASE WHEN x.e->>'kode' = 'lbi' AND x.e->>'nama' IN ('Literasi dalam Bahasa Indonesia', 'Literasi Bahasa Indonesia')
                       THEN jsonb_set(x.e, '{nama}', to_jsonb('Literasi Ilmu Pengetahuan'::text))
                       ELSE x.e END
                  ORDER BY x.urut)
           FROM jsonb_array_elements(snbt_konfigurasi.subtes) WITH ORDINALITY AS x(e, urut))
 WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(snbt_konfigurasi.subtes) y(e)
                WHERE y.e->>'kode' = 'lbi' AND y.e->>'nama' IN ('Literasi dalam Bahasa Indonesia', 'Literasi Bahasa Indonesia'));

ROLLBACK;
