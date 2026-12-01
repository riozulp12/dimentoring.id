-- Rollback untuk db/add_token_reset_hash.sql.
--
-- PERINGATAN — baca sebelum menjalankan:
--   * Revert kode token reset berbasis hash SEBELUM rollback.
--   * Token buatan kode baru tidak punya token asli: barisnya dipertahankan sebagai riwayat,
--     diisi token pengganti acak, dan yang belum dipakai dikedaluwarsakan.

-- Latihan dulu: BEGIN ... ROLLBACK; sungguhan: ganti ke COMMIT.
BEGIN;

UPDATE password_reset_tokens
   SET token = 'dibatalkan-' || gen_random_uuid(),
       expired_at = CASE WHEN used_at IS NULL THEN LEAST(expired_at, now()) ELSE expired_at END
 WHERE token IS NULL;
ALTER TABLE password_reset_tokens ALTER COLUMN token SET NOT NULL;
DROP INDEX IF EXISTS idx_password_reset_tokens_satu_aktif;
DROP INDEX IF EXISTS idx_password_reset_tokens_hash;
ALTER TABLE password_reset_tokens DROP COLUMN IF EXISTS token_hash;

-- Harapan: token is_nullable = NO; token_hash tidak ada.
SELECT column_name, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'password_reset_tokens'
 ORDER BY ordinal_position;

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
