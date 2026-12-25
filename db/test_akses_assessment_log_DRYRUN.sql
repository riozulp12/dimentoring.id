-- Skenario uji DRY-RUN untuk db/akses_assessment_log.sql.
--
-- CARA: tempel file ini UTUH ke Supabase SQL Editor, jalankan SEKALI. "Success. No rows returned" = LULUS.
--       Galat "DRY-RUN GAGAL: ..." = tidak lulus (tidak ada yang berubah).
--
-- Semua dibuat di dalam satu sub-transaksi yang SELALU dibatalkan lewat SIDR2; data nyata tidak disentuh.

DO $dryrun$
BEGIN
  BEGIN  -- pembungkus: semua di bawah ini dibatalkan
    -- ============ definisi yang diuji (salinan db/akses_assessment_log.sql) ============
    EXECUTE $ddl$
CREATE TABLE IF NOT EXISTS assessment_akses_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pembuka_user_id UUID NOT NULL,
    pembuka_peran TEXT NOT NULL CHECK (pembuka_peran IN ('admin', 'mentor')),
    siswa_user_id UUID NOT NULL,
    assessment_id UUID,
    jalur TEXT,
    dibuka_pada TIMESTAMPTZ NOT NULL DEFAULT now()
)
$ddl$;
    EXECUTE $ddl$
CREATE INDEX IF NOT EXISTS idx_assessment_akses_log_siswa ON assessment_akses_log (siswa_user_id, dibuka_pada)
$ddl$;
    EXECUTE $ddl$
CREATE INDEX IF NOT EXISTS idx_assessment_akses_log_pembuka ON assessment_akses_log (pembuka_user_id, dibuka_pada)
$ddl$;
    EXECUTE $ddl$
ALTER TABLE assessment_akses_log ENABLE ROW LEVEL SECURITY
$ddl$;
    EXECUTE $ddl$
REVOKE ALL ON TABLE assessment_akses_log FROM PUBLIC, anon, authenticated
$ddl$;
    EXECUTE $ddl$
GRANT SELECT, INSERT ON TABLE assessment_akses_log TO service_role
$ddl$;

    -- ============ skenario ============
    INSERT INTO assessment_akses_log (pembuka_user_id, pembuka_peran, siswa_user_id, assessment_id, jalur)
    VALUES (gen_random_uuid(), 'mentor', gen_random_uuid(), gen_random_uuid(), 'snbp'),
           (gen_random_uuid(), 'admin', gen_random_uuid(), NULL, NULL);
    IF (SELECT count(*) FROM assessment_akses_log WHERE dibuka_pada IS NOT NULL AND dibuka_pada = now()) <> 2 THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: baris log atau waktu bawaan';
    END IF;
    BEGIN
        INSERT INTO assessment_akses_log (pembuka_user_id, pembuka_peran, siswa_user_id)
        VALUES (gen_random_uuid(), 'student', gen_random_uuid());
        RAISE EXCEPTION 'DRY-RUN GAGAL: peran selain admin/mentor diterima';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    IF has_table_privilege('anon', 'assessment_akses_log', 'SELECT, INSERT')
       OR has_table_privilege('authenticated', 'assessment_akses_log', 'SELECT, INSERT')
       OR NOT has_table_privilege('service_role', 'assessment_akses_log', 'INSERT')
       OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'assessment_akses_log'::regclass) THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: hak akses atau RLS';
    END IF;

    RAISE EXCEPTION USING ERRCODE = 'SIDR2', MESSAGE = 'batalkan DRY-RUN';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $dryrun$;
