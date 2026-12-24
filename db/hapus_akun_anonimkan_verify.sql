-- Verifikasi sesudah db/hapus_akun_anonimkan.sql di-COMMIT. Hanya baca, satu query. Harapan: semua lulus = true.
SELECT 'users.dianonimkan_pada ada dan nullable' AS cek,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users'
                  AND column_name = 'dianonimkan_pada' AND is_nullable = 'YES') AS lulus
UNION ALL
SELECT 'akun_hapus_pratinjau(uuid): SECURITY DEFINER, anon/authenticated dicabut, service_role boleh' AS cek,
       coalesce((SELECT prosecdef AND NOT has_function_privilege('anon', oid, 'EXECUTE')
                        AND NOT has_function_privilege('authenticated', oid, 'EXECUTE')
                        AND has_function_privilege('service_role', oid, 'EXECUTE')
                   FROM pg_proc WHERE oid = to_regprocedure('public.akun_hapus_pratinjau(uuid)')), false) AS lulus
UNION ALL
SELECT 'akun_hapus_eksekusi(uuid,boolean): SECURITY DEFINER, anon/authenticated dicabut, service_role boleh' AS cek,
       coalesce((SELECT prosecdef AND NOT has_function_privilege('anon', oid, 'EXECUTE')
                        AND NOT has_function_privilege('authenticated', oid, 'EXECUTE')
                        AND has_function_privilege('service_role', oid, 'EXECUTE')
                   FROM pg_proc WHERE oid = to_regprocedure('public.akun_hapus_eksekusi(uuid,boolean)')), false) AS lulus
UNION ALL
SELECT 'akun_hapus_log: RLS aktif tanpa policy',
       coalesce((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.akun_hapus_log')), false)
       AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'akun_hapus_log')
UNION ALL
SELECT 'konversi_referral melewati akun anonim',
       coalesce((SELECT position('dianonimkan_pada' IN prosrc) > 0 FROM pg_proc WHERE oid = to_regprocedure('public.konversi_referral(uuid)')), false);
