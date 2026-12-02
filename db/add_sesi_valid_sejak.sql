-- Migration: pembatalan sesi setelah password berubah (users.sesi_valid_sejak).
--
-- Isi: satu kolom TIMESTAMPTZ boleh NULL. Sesi yang terbit sebelum nilainya ditolak server
-- (lib/auth/sesiAktif.ts). NULL = tidak ada batas. Tidak ada data yang diubah/dihapus.
--
-- Idempotent. Aman untuk kode lama (Preview dan Production memakai SATU database).
-- URUTAN RILIS: (1) jalankan migrasi ini, (2) db/add_sesi_valid_sejak_verify.sql, (3) deploy kode.
-- Tanpa migrasi, kode baru tetap jalan: hanya kedaluwarsa sesi yang diperiksa, sesi lama TIDAK
-- dibatalkan saat password berubah.
-- Pembatalan: db/add_sesi_valid_sejak_rollback.sql.

BEGIN;

-- ============================== MIGRASI ==============================
ALTER TABLE users ADD COLUMN IF NOT EXISTS sesi_valid_sejak TIMESTAMPTZ;

-- ============================== VERIFIKASI (di sesi yang sama) ==============================
-- Harapan: 1 baris (timestamp with time zone, YES).
SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'sesi_valid_sejak';

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
