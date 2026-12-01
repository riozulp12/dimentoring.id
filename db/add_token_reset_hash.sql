-- Migration: token reset password disimpan sebagai hash (password_reset_tokens).
--
-- Isi:
--   1. Kolom token_hash TEXT — SHA-256 token; token asli hanya ada di tautan email
--   2. token boleh NULL      — kode baru tidak mengisinya; kolom lama TIDAK dihapus
--   3. Indeks unik token_hash
--   4. Indeks unik parsial: satu token baru yang belum dipakai per akun (dua permintaan bersamaan)
-- Tidak ada data yang diubah/dihapus. Token lama (tanpa hash) tidak berlaku untuk kode baru;
-- umurnya hanya 30 menit, pengguna cukup minta link baru.
--
-- Idempotent. Aman untuk kode lama (Preview dan Production memakai SATU database).
-- URUTAN RILIS: (1) jalankan migrasi ini, (2) db/add_token_reset_hash_verify.sql, (3) deploy kode.
-- Tanpa migrasi, kode baru MENOLAK membuat maupun memakai token reset (Lupa Password mati).
-- Pembatalan: db/add_token_reset_hash_rollback.sql.

BEGIN;

-- ============================== MIGRASI ==============================
ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS token_hash TEXT;
ALTER TABLE password_reset_tokens ALTER COLUMN token DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_password_reset_tokens_hash ON password_reset_tokens(token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS idx_password_reset_tokens_satu_aktif
    ON password_reset_tokens(user_id) WHERE used_at IS NULL AND token_hash IS NOT NULL;

-- ============================== VERIFIKASI (di sesi yang sama) ==============================
-- Harapan: token_hash ada (text, YES); token menjadi is_nullable = YES.
SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'password_reset_tokens'
 ORDER BY ordinal_position;

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
