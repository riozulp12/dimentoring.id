-- Rollback db/mapel_pendukung_pilihan.sql. Matikan SNBP_MAPEL_PENDUKUNG_AKTIF lebih dulu.
-- PERHATIAN: nilai per pilihan yang sudah tersimpan dan suntingan grup mapel hilang permanen.

BEGIN;

ALTER TABLE assessment_pilihan
    DROP COLUMN IF EXISTS nilai_akhir,
    DROP COLUMN IF EXISTS nilai_akhir_w70,
    DROP COLUMN IF EXISTS p_nilai,
    DROP COLUMN IF EXISTS p_sumber,
    DROP COLUMN IF EXISTS p_mapel;

ALTER TABLE ref_kelompok_prodi
    DROP COLUMN IF EXISTS mapel_grup_merdeka,
    DROP COLUMN IF EXISTS mapel_grup_k13_ipa,
    DROP COLUMN IF EXISTS mapel_grup_k13_ips,
    DROP COLUMN IF EXISTS mapel_grup_k13_bahasa;

ROLLBACK;  -- ganti menjadi COMMIT; bila benar-benar ingin membatalkan.
