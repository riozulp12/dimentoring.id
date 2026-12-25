-- Pembatalan db/akses_assessment_log.sql. PERHATIAN: seluruh catatan akses ikut terhapus.
-- Sesudah ini pembukaan hasil Assessment oleh Admin/Mentor ditolak (log wajib tertulis dulu).

BEGIN;

DROP TABLE IF EXISTS assessment_akses_log;

ROLLBACK;  -- ganti menjadi COMMIT; untuk menerapkan.
