-- Pembatalan db/harga_coret_kelas.sql. MENGHAPUS isian harga coret. Jalankan sesudah kode lama tayang.
-- Jalankan apa adanya (ROLLBACK = uji coba), lalu ganti baris akhir jadi COMMIT.

BEGIN;

ALTER TABLE kelas DROP CONSTRAINT IF EXISTS kelas_harga_coret_positif;
ALTER TABLE kelas DROP COLUMN IF EXISTS harga_coret;

ROLLBACK; -- ganti jadi COMMIT sesudah uji coba bersih
