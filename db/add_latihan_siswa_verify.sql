-- Verifikasi db/add_latihan_siswa.sql — HANYA BACA (SELECT saja).
-- JALANKAN SATU PER SATU: SQL Editor Supabase hanya menampilkan hasil pernyataan TERAKHIR.


-- ---- KUERI 1: tabel. Harapan: 3 baris, rowsecurity = true, policy = 0 ----
SELECT t.tablename, t.rowsecurity,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.tablename) AS policy
FROM pg_tables t WHERE t.schemaname = 'public' AND t.tablename IN ('latihan_sesi', 'latihan_jawaban', 'latihan_laju')
ORDER BY t.tablename;


-- ---- KUERI 2: hak tabel. Harapan: 6 baris, semua kolom false ----
SELECT t.tabel, r.peran,
       has_table_privilege(r.peran, t.tabel, 'SELECT') AS baca,
       has_table_privilege(r.peran, t.tabel, 'INSERT, UPDATE, DELETE') AS tulis
FROM (VALUES ('public.latihan_sesi'), ('public.latihan_jawaban'), ('public.latihan_laju')) AS t(tabel)
CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(peran)
ORDER BY 1, 2;


-- ---- KUERI 3: fungsi + hak EXECUTE. Harapan: 6 baris, anon = false, authenticated = false, service_role = true,
--      search_path = {"search_path=public, pg_temp"};
--      security_definer = true untuk semua KECUALI latihan_jawaban_terkunci (fungsi trigger) ----
SELECT p.proname,
       p.prosecdef                                               AS security_definer,
       p.proconfig                                               AS search_path,
       has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  AS service_role
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname LIKE 'latihan\_%'
ORDER BY p.proname;


-- ---- KUERI 4: constraint. Harapan: latihan_jawaban_sesi_soal_unik (p), latihan_jawaban_sesi_urutan_unik (u),
--      latihan_jawaban_isi_valid (c), latihan_sesi_isi_valid (c), plus PK & foreign key ----
SELECT conrelid::regclass AS tabel, conname, contype
FROM pg_constraint WHERE conrelid IN ('public.latihan_sesi'::regclass, 'public.latihan_jawaban'::regclass)
ORDER BY 1, 2;


-- ---- KUERI 5: trigger pengunci jawaban. Harapan: 1 baris, tgenabled = O ----
SELECT tgname, tgrelid::regclass AS tabel, tgenabled
FROM pg_trigger WHERE tgname = 'trg_latihan_jawaban_terkunci';


-- ---- KUERI 6: data. Harapan sesudah instalasi pertama: sesi, jawaban, laju = 0 ----
SELECT (SELECT count(*) FROM latihan_sesi) AS sesi, (SELECT count(*) FROM latihan_jawaban) AS jawaban,
       (SELECT count(*) FROM latihan_laju) AS laju;


-- ---- KUERI 7: stok soal terbit per subtes SNBT (informasi sebelum menyalakan flag).
--      Subtes dengan stok 0 akan menjawab 'soal_belum_tersedia'; stok < 5 = latihan lebih pendek ----
SELECT s.kategori, s.nama, count(b.id) AS soal_terbit
FROM subtes s LEFT JOIN soal_bank b ON b.subtes_id = s.id AND b.status = 'terpublikasi'
WHERE s.kategori IN ('tps', 'literasi')
GROUP BY s.kategori, s.nama ORDER BY s.kategori, s.nama;


-- ---- KUERI 8: indeks tambahan. Harapan: 2 baris (idx_latihan_laju_berakhir, idx_lead_rate_limit_created_at) ----
SELECT indexname, tablename FROM pg_indexes
WHERE schemaname = 'public' AND indexname IN ('idx_latihan_laju_berakhir', 'idx_lead_rate_limit_created_at')
ORDER BY indexname;
