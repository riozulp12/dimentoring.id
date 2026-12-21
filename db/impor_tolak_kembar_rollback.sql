-- Rollback db/impor_tolak_kembar.sql. Tarik/revert kode impor yang memakainya DULU (kalau tidak, impor error).
-- Yang hilang hanya hash berkas & sidik impor; soal dan batch tidak disentuh. Aman dijalankan dua kali.
-- Tanpa BEGIN/COMMIT.
DROP FUNCTION IF EXISTS studio_soal_impor_unik(UUID, JSONB);
DROP INDEX IF EXISTS idx_soal_impor_batch_sidik_berkas;
ALTER TABLE soal_impor_batch DROP COLUMN IF EXISTS sidik_berkas;
ALTER TABLE soal_bank DROP COLUMN IF EXISTS sidik_impor;
