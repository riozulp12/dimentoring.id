-- Verifikasi db/kosongkan_token_reset_lama.sql (hanya SELECT; aman dijalankan kapan saja).

-- ---- KUERI 1: token asli yang masih tersimpan. Harapan: 0 ----
SELECT count(*) AS token_asli_tersisa FROM password_reset_tokens WHERE token IS NOT NULL;

-- ---- KUERI 2: token baru tetap utuh. Harapan: jumlah baris dengan token_hash tidak berkurang ----
SELECT count(*) AS baris_ber_hash FROM password_reset_tokens WHERE token_hash IS NOT NULL;

-- ---- KUERI 3: kolom token boleh NULL (prasyarat). Harapan: is_nullable = YES ----
SELECT column_name, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'password_reset_tokens' AND column_name IN ('token', 'token_hash');

-- ---- KUERI 4: RLS tetap aktif. Harapan: rowsecurity = true ----
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename = 'password_reset_tokens';
