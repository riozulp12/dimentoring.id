-- Verifikasi db/impor_tolak_kembar.sql — HANYA BACA. Satu kueri; semua baris harus ok = true.
SELECT 'kolom baru nullable' AS cek, count(*) = 2 AS ok
FROM information_schema.columns
WHERE table_schema = 'public' AND is_nullable = 'YES'
  AND ((table_name = 'soal_impor_batch' AND column_name = 'sidik_berkas')
    OR (table_name = 'soal_bank' AND column_name = 'sidik_impor'))
UNION ALL
SELECT 'indeks hash berkas, tidak unik', count(*) = 1
FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_soal_impor_batch_sidik_berkas'
  AND indexdef NOT ILIKE 'CREATE UNIQUE%'
UNION ALL
SELECT 'fungsi SECURITY DEFINER, hanya service_role', count(*) = 1
FROM pg_proc p
WHERE p.oid = to_regprocedure('public.studio_soal_impor_unik(uuid,jsonb)') AND p.prosecdef
  AND has_function_privilege('service_role', p.oid, 'EXECUTE')
  AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
  AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE');
