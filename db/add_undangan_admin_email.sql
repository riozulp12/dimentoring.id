-- Migration: undangan Admin terikat email & token disimpan sebagai hash (admin_invitations).
--
-- Isi:
--   1. Kolom email_target TEXT  — satu-satunya email yang boleh memakai undangan (trim + lowercase)
--   2. Kolom token_hash TEXT    — SHA-256 token; kode baru tidak lagi menyimpan token asli
--   3. token boleh NULL         — kode baru tidak mengisinya; kolom lama TIDAK dihapus
--   4. Indeks unik token_hash
-- Tidak ada data yang diubah/dihapus (tabel kosong saat migrasi ini ditulis; undangan lama tanpa
-- email_target/token_hash ditolak kode baru — buat undangan baru).
--
-- Idempotent. Aman untuk kode lama (Preview dan Production memakai SATU database).
-- URUTAN RILIS: (1) jalankan migrasi ini, (2) db/add_undangan_admin_email_verify.sql, (3) deploy kode.
-- Tanpa migrasi, kode baru MENOLAK membuat maupun memakai undangan (tidak meloloskan).
-- Pembatalan: db/add_undangan_admin_email_rollback.sql.

BEGIN;

-- ============================== MIGRASI ==============================
ALTER TABLE admin_invitations ADD COLUMN IF NOT EXISTS email_target TEXT;
ALTER TABLE admin_invitations ADD COLUMN IF NOT EXISTS token_hash TEXT;
ALTER TABLE admin_invitations ALTER COLUMN token DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_invitations_token_hash ON admin_invitations(token_hash);

-- ============================== VERIFIKASI (di sesi yang sama) ==============================
-- Harapan: email_target & token_hash ada (text, YES); token menjadi is_nullable = YES.
SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'admin_invitations'
 ORDER BY ordinal_position;

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
