-- Rollback untuk db/add_undangan_admin_email.sql.
--
-- PERINGATAN — baca sebelum menjalankan:
--   * Revert kode undangan terikat email SEBELUM rollback.
--   * Sesudah rollback, undangan tidak lagi terikat email (celah lama terbuka kembali).
--   * Kolom email_target & token_hash dihapus. Undangan yang dibuat kode baru tidak punya token asli:
--     barisnya dipertahankan sebagai riwayat, diisi token pengganti acak, dan yang belum dipakai
--     dikedaluwarsakan.
--
-- ---- KUERI 1 (pra-cek): berapa baris terdampak ----
SELECT count(*) AS tanpa_token_asli,
       count(*) FILTER (WHERE used_at IS NULL AND expired_at > now()) AS masih_menunggu
  FROM admin_invitations WHERE token IS NULL;

-- ---- ROLLBACK (latihan dulu: BEGIN ... ROLLBACK; sungguhan: ganti ke COMMIT) ----
BEGIN;

UPDATE admin_invitations
   SET token = 'dibatalkan-' || gen_random_uuid(),
       expired_at = CASE WHEN used_at IS NULL THEN LEAST(expired_at, now()) ELSE expired_at END
 WHERE token IS NULL;
ALTER TABLE admin_invitations ALTER COLUMN token SET NOT NULL;
DROP INDEX IF EXISTS idx_admin_invitations_token_hash;
ALTER TABLE admin_invitations DROP COLUMN IF EXISTS token_hash;
ALTER TABLE admin_invitations DROP COLUMN IF EXISTS email_target;

-- Harapan: token is_nullable = NO; email_target & token_hash tidak ada.
SELECT column_name, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'admin_invitations'
 ORDER BY ordinal_position;

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
