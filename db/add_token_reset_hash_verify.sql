-- Verifikasi db/add_token_reset_hash.sql — HANYA BACA (SELECT saja). Jalankan SATU PER SATU.

-- ---- KUERI 1: kolom. Harapan: token (text, YES), token_hash (text, YES) ----
SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'password_reset_tokens'
   AND column_name IN ('token', 'token_hash')
 ORDER BY column_name;

-- ---- KUERI 2: indeks. Harapan: 2 baris UNIQUE INDEX (yang satu_aktif punya WHERE) ----
SELECT indexname, indexdef
  FROM pg_indexes
 WHERE schemaname = 'public'
   AND indexname IN ('idx_password_reset_tokens_hash', 'idx_password_reset_tokens_satu_aktif')
 ORDER BY indexname;

-- ---- KUERI 3: RLS tetap aktif. Harapan: rowsecurity = true ----
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename = 'password_reset_tokens';

-- ---- KUERI 4: fungsi batas laju yang dipakai Lupa Password. Harapan: 1 baris ----
-- 0 baris = jalankan db/add_latihan_siswa.sql dulu, kalau tidak Lupa Password membalas galat.
SELECT proname FROM pg_proc WHERE proname = 'latihan_batas_laju';

-- ---- KUERI 5 (SESUDAH deploy): token baru tidak boleh menyimpan token asli. Harapan: 0 ----
SELECT count(*) AS token_asli_dan_hash
  FROM password_reset_tokens WHERE token IS NOT NULL AND token_hash IS NOT NULL;
