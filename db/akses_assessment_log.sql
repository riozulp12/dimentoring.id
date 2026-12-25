-- Migration: log pembukaan hasil Assessment siswa oleh Admin/Mentor (hanya metadata, TANPA isi Assessment).
-- Aditif dan idempoten: satu tabel dan dua index. Kode yang sedang tayang tidak terdampak.
-- Tanpa foreign key: catatan akses tetap ada walau akun atau assessment dihapus, dan tidak menghalangi penghapusan.
--
-- PEMASANGAN (sebelum deploy kodenya: tanpa tabel ini pembukaan hasil DITOLAK):
--   (1) db/test_akses_assessment_log_DRYRUN.sql, (2) file ini (ganti ROLLBACK jadi COMMIT),
--   (3) db/akses_assessment_log_verify.sql.
-- Pembatalan: db/akses_assessment_log_rollback.sql

BEGIN;

CREATE TABLE IF NOT EXISTS assessment_akses_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pembuka_user_id UUID NOT NULL,
    pembuka_peran TEXT NOT NULL CHECK (pembuka_peran IN ('admin', 'mentor')),
    siswa_user_id UUID NOT NULL,
    assessment_id UUID,              -- NULL: siswa belum punya Assessment saat dibuka
    jalur TEXT,
    dibuka_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_assessment_akses_log_siswa ON assessment_akses_log (siswa_user_id, dibuka_pada);
CREATE INDEX IF NOT EXISTS idx_assessment_akses_log_pembuka ON assessment_akses_log (pembuka_user_id, dibuka_pada);
ALTER TABLE assessment_akses_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE assessment_akses_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE assessment_akses_log TO service_role;

ROLLBACK;  -- ganti menjadi COMMIT; setelah DRY-RUN lulus.
