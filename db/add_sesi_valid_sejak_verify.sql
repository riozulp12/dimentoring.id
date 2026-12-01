-- Verifikasi db/add_sesi_valid_sejak.sql — HANYA BACA (SELECT saja). Jalankan SATU PER SATU.

-- ---- KUERI 1: kolom. Harapan: 1 baris (timestamp with time zone, YES) ----
SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'sesi_valid_sejak';

-- ---- KUERI 2: RLS tetap aktif. Harapan: rowsecurity = true ----
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename = 'users';

-- ---- KUERI 3 (SESUDAH deploy): akun yang sesinya pernah dibatalkan ----
SELECT count(*) AS akun_dengan_batas_sesi FROM users WHERE sesi_valid_sejak IS NOT NULL;
