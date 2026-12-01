-- Verifikasi db/add_undangan_admin_email.sql — HANYA BACA (SELECT saja). Jalankan SATU PER SATU.

-- ---- KUERI 1: kolom. Harapan: email_target (text, YES), token (text, YES), token_hash (text, YES) ----
SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'admin_invitations'
   AND column_name IN ('email_target', 'token', 'token_hash')
 ORDER BY column_name;

-- ---- KUERI 2: indeks. Harapan: 1 baris, berisi "UNIQUE INDEX ... (token_hash)" ----
SELECT indexname, indexdef
  FROM pg_indexes
 WHERE schemaname = 'public' AND indexname = 'idx_admin_invitations_token_hash';

-- ---- KUERI 3: RLS tetap aktif. Harapan: rowsecurity = true ----
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename = 'admin_invitations';

-- ---- KUERI 4: isi tabel (SESUDAH COMMIT). Sebelum ada undangan baru: semua 0 ----
-- "ditolak_kode_baru" > 0 = ada undangan menunggu tanpa email/hash (dibuat kode lama): batalkan & buat ulang.
SELECT count(*) AS total,
       count(*) FILTER (WHERE used_at IS NULL AND expired_at > now()
                          AND (email_target IS NULL OR token_hash IS NULL)) AS ditolak_kode_baru,
       count(*) FILTER (WHERE token IS NOT NULL AND token_hash IS NOT NULL) AS token_asli_dan_hash
  FROM admin_invitations;
