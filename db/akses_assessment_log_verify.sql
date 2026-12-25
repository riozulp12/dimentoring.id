-- Verifikasi sesudah db/akses_assessment_log.sql di-COMMIT. Hanya baca, satu query. Harapan: semua lulus = true.
SELECT 'assessment_akses_log: 7 kolom' AS cek,
       (SELECT count(*) FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'assessment_akses_log') = 7 AS lulus
UNION ALL
SELECT 'RLS aktif tanpa policy',
       coalesce((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.assessment_akses_log')), false)
       AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'assessment_akses_log')
UNION ALL
SELECT 'anon/authenticated tanpa hak; service_role boleh baca dan tulis',
       coalesce((SELECT NOT has_table_privilege('anon', oid, 'SELECT, INSERT, UPDATE, DELETE')
                        AND NOT has_table_privilege('authenticated', oid, 'SELECT, INSERT, UPDATE, DELETE')
                        AND has_table_privilege('service_role', oid, 'SELECT')
                        AND has_table_privilege('service_role', oid, 'INSERT')
                   FROM pg_class WHERE oid = to_regclass('public.assessment_akses_log')), false)
UNION ALL
SELECT 'dua index ada',
       to_regclass('public.idx_assessment_akses_log_siswa') IS NOT NULL
       AND to_regclass('public.idx_assessment_akses_log_pembuka') IS NOT NULL;
