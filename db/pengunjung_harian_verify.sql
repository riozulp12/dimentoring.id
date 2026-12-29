-- Verifikasi db/pengunjung_harian.sql. HANYA BACA (SELECT saja).
-- JALANKAN SATU PER SATU: SQL Editor Supabase hanya menampilkan hasil pernyataan terakhir.


-- ---- KUERI 1: tabel ada dan RLS aktif. Harapan: 2 baris, rowsecurity = true ----
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename IN ('pengunjung_sidik_sementara', 'pengunjung_harian') ORDER BY 1;


-- ---- KUERI 2: tidak ada policy. Harapan: 0 baris ----
SELECT tablename, policyname, roles, cmd FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('pengunjung_sidik_sementara', 'pengunjung_harian');


-- ---- KUERI 3: hak fungsi. Harapan: 5 baris, anon = false, authenticated = false, service = true ----
SELECT p.proname,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service
FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('pengunjung_catat', 'pengunjung_bersihkan_sementara', 'pengunjung_bulan', 'klik_menu_bulan', 'klik_menu_bersihkan')
ORDER BY 1;


-- ---- KUERI 4: klik_menu_bersihkan tidak menghapus. Harapan: 1 baris, menghapus = false ----
SELECT prosrc ILIKE '%DELETE%' AS menghapus FROM pg_proc WHERE oid = 'public.klik_menu_bersihkan()'::regprocedure;
