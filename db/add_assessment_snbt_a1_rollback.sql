-- Rollback untuk db/add_assessment_snbt_a1.sql.
--
-- PERINGATAN: SEMUA hasil Assessment SNBT dihapus permanen. Rollback SENGAJA GAGAL
-- (membatalkan semuanya) bila sudah ada lead bersumber 'assessment_snbt': putuskan
-- dulu nasib lead itu. Revert kode lebih dulu atau bersamaan.

-- Latihan dulu: BEGIN ... ROLLBACK; sungguhan: ganti ke COMMIT.
BEGIN;

ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_sumber_valid;
ALTER TABLE leads ADD CONSTRAINT leads_sumber_valid CHECK (sumber IN ('assessment_snbp'));

DELETE FROM assessments WHERE id IN (SELECT assessment_id FROM assessment_snbt);
DROP FUNCTION IF EXISTS simpan_assessment_snbt(JSONB, JSONB, JSONB, JSONB);
DROP TABLE IF EXISTS assessment_snbt_skor, assessment_snbt_pilihan, assessment_snbt, snbt_konfigurasi;
NOTIFY pgrst, 'reload schema';

-- Harapan: 0 baris.
SELECT tablename FROM pg_tables
 WHERE schemaname = 'public' AND tablename IN ('snbt_konfigurasi', 'assessment_snbt', 'assessment_snbt_pilihan', 'assessment_snbt_skor');

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
