-- Verifikasi db/kelompok_prodi_snbp.sql (hanya baca). Harapan: semua kolom `lulus` = true.
SELECT '1 ref 59 baris, id 1..59' AS cek,
       (SELECT count(*) = 59 AND min(id) = 1 AND max(id) = 59 FROM ref_kelompok_prodi) AS lulus
UNION ALL
SELECT '2 RLS aktif', (SELECT count(*) = 2 FROM pg_class
    WHERE oid IN ('public.ref_kelompok_prodi'::regclass, 'public.pemetaan_prodi_kelompok'::regclass) AND relrowsecurity)
UNION ALL
SELECT '3 tanpa policy', NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename IN ('ref_kelompok_prodi', 'pemetaan_prodi_kelompok'))
UNION ALL
SELECT '4 anon/authenticated tanpa hak', NOT EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE table_name IN ('ref_kelompok_prodi', 'pemetaan_prodi_kelompok') AND grantee IN ('anon', 'authenticated', 'PUBLIC'))
UNION ALL
SELECT '5 maks_mapel 1..2', NOT EXISTS (SELECT 1 FROM ref_kelompok_prodi WHERE maks_mapel NOT BETWEEN 1 AND 2)
UNION ALL
SELECT '6 baris perlu_tinjau terhitung: ' || (SELECT count(*) FROM ref_kelompok_prodi WHERE perlu_tinjau),
       (SELECT count(*) FROM ref_kelompok_prodi WHERE perlu_tinjau) BETWEEN 0 AND 59;
