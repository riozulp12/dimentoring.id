-- Verifikasi db/ruang_mentor.sql (hanya baca). Harapan: semua kolom `lulus` = true.
SELECT '1 tabel ada' AS cek, to_regclass('public.materi_subtes') IS NOT NULL AND to_regclass('public.ruang_mentor_log') IS NOT NULL AS lulus
UNION ALL
SELECT '2 RLS aktif', (SELECT count(*) = 2 FROM pg_class WHERE oid IN ('public.materi_subtes'::regclass, 'public.ruang_mentor_log'::regclass) AND relrowsecurity)
UNION ALL
SELECT '3 tanpa policy', NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename IN ('materi_subtes', 'ruang_mentor_log'))
UNION ALL
SELECT '4 anon/authenticated tanpa hak', NOT EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE table_name IN ('materi_subtes', 'ruang_mentor_log') AND grantee IN ('anon', 'authenticated', 'PUBLIC'))
UNION ALL
SELECT '5 bucket privat', EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'materi-subtes' AND public = false);
