-- Verifikasi db/klik_menu.sql. HANYA BACA (SELECT saja).
-- JALANKAN SATU PER SATU: SQL Editor Supabase hanya menampilkan hasil pernyataan terakhir.


-- ---- KUERI 1: tabel ada dan RLS aktif. Harapan: 1 baris, rowsecurity = true ----
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename = 'klik_menu_harian';


-- ---- KUERI 2: tidak ada policy. Harapan: 0 baris ----
SELECT policyname, roles, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'klik_menu_harian';


-- ---- KUERI 3: hak fungsi. Harapan: 3 baris, anon = false, authenticated = false, service = true ----
SELECT p.proname,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service
FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('klik_menu_tambah', 'klik_menu_rekap', 'klik_menu_bersihkan') ORDER BY 1;
