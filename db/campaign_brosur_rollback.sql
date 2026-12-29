-- Pembatalan db/campaign_brosur.sql. Jalankan SESUDAH kode lama kembali terpasang.
-- Kolom link_tujuan sudah ada sebelum migrasi, jadi TIDAK dihapus.
-- Bucket campaign-brosur TIDAK dihapus di sini: kosongkan lalu hapus lewat Dashboard > Storage.
-- Jalankan di SQL Editor apa adanya (berakhir ROLLBACK = uji coba), lalu ganti baris akhir jadi COMMIT.

BEGIN;

ALTER TABLE landing_campaign DROP COLUMN IF EXISTS brosur_path;
ALTER TABLE landing_campaign DROP COLUMN IF EXISTS brosur_alt;

ROLLBACK; -- ganti jadi COMMIT sesudah uji coba bersih
