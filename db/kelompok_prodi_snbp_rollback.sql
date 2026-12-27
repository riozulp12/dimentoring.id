-- Membatalkan db/kelompok_prodi_snbp.sql. PERHATIAN: pemetaan dan tanda verifikasi buatan Admin ikut terhapus.
BEGIN;
DROP TABLE IF EXISTS pemetaan_prodi_kelompok;
DROP TABLE IF EXISTS ref_kelompok_prodi;
ROLLBACK;  -- ganti menjadi COMMIT; untuk menjalankan.
