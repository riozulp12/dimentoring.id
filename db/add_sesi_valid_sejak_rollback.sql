-- Rollback untuk db/add_sesi_valid_sejak.sql.
--
-- PERINGATAN: sesi yang sudah dibatalkan (dan belum kedaluwarsa) menjadi sah lagi.
-- Kode baru tetap jalan tanpa kolom ini, jadi revert kode tidak wajib.

-- Latihan dulu: BEGIN ... ROLLBACK; sungguhan: ganti ke COMMIT.
BEGIN;

ALTER TABLE users DROP COLUMN IF EXISTS sesi_valid_sejak;

-- Harapan: 0 baris.
SELECT column_name
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'sesi_valid_sejak';

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
