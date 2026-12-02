-- Migration: kosongkan kolom token (plaintext lama) pada password_reset_tokens.
--
-- Latar: sejak db/add_token_reset_hash.sql kode hanya memakai token_hash; token asli hanya ada
-- di tautan email. Baris dari sebelum perubahan itu masih menyimpan token asli di kolom `token`.
-- Umurnya 30 menit sehingga semuanya sudah kedaluwarsa, tapi tidak ada alasan menyimpannya.
--
-- Isi: UPDATE ... SET token = NULL untuk baris yang masih berisi. Tidak ada baris yang dihapus,
-- tidak ada kolom yang dihapus; token_hash, used_at, expired_at, user_id tidak disentuh.
--
-- Prasyarat: db/add_token_reset_hash.sql sudah dijalankan (kolom `token` boleh NULL). Tanpa itu
-- UPDATE ini gagal dengan "null value in column token violates not-null constraint" dan tidak
-- mengubah apa pun.
-- Idempoten: dijalankan ulang tidak mengubah apa pun (0 baris).
-- Aman untuk kode yang berjalan: tidak ada kode yang membaca kolom `token`.
-- PERHATIAN: nilai lama TIDAK bisa dipulihkan (lihat db/kosongkan_token_reset_lama_rollback.sql).
-- Verifikasi: db/kosongkan_token_reset_lama_verify.sql

BEGIN;

-- ============================== MIGRASI ==============================
UPDATE password_reset_tokens
   SET token = NULL
 WHERE token IS NOT NULL;

-- ============================== VERIFIKASI (di sesi yang sama) ==============================
-- Harapan: 0
SELECT count(*) AS token_asli_tersisa FROM password_reset_tokens WHERE token IS NOT NULL;

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
