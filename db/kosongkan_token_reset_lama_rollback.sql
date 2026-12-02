-- Rollback untuk db/kosongkan_token_reset_lama.sql.
--
-- Tidak ada yang perlu (dan tidak ada yang bisa) dikembalikan: nilai `token` lama adalah
-- token reset plaintext yang sudah kedaluwarsa dan tidak dipakai kode mana pun; menyimpannya
-- kembali justru memulihkan risiko yang ingin dihilangkan. Struktur tabel tidak berubah.
--
-- Bila ingin kembali ke keadaan sebelum migrasi, pulihkan dari cadangan (backup/PITR) SEBELUM
-- migrasi dijalankan. File ini hanya memeriksa bahwa kolom masih ada dan boleh NULL.

BEGIN;

-- Harapan: token is_nullable = YES (kode tidak mengisinya lagi).
SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'password_reset_tokens' AND column_name = 'token';

ROLLBACK;
