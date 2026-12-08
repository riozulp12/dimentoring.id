-- Verifikasi db/add_latihan_pemilihan.sql — HANYA BACA (SELECT saja). Jalankan SATU PER SATU.

-- ---- KUERI 1: fungsi & hak. Harapan: TEPAT 1 baris, argumen memuat "p_komposisi jsonb", security_definer true,
--      search_path = {"search_path=public, pg_temp"}, anon false, authenticated false, service_role true ----
SELECT pg_get_function_arguments(p.oid)                          AS argumen,
       p.prosecdef                                               AS security_definer,
       p.proconfig                                               AS search_path,
       has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  AS service_role
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname = 'latihan_mulai';

-- ---- KUERI 2: isi fungsi sudah versi baru. Harapan: true ----
SELECT bool_and(p.prosrc LIKE '%benar_terakhir%') AS versi_baru
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname = 'latihan_mulai';

-- ---- KUERI 3 (bahan menentukan komposisi): stok soal terbit per subtes dan tingkat ----
SELECT s.nama, b.tingkat_kesulitan, count(b.id) AS jumlah
  FROM subtes s LEFT JOIN soal_bank b ON b.subtes_id = s.id AND b.status = 'terpublikasi'
 WHERE s.kategori IN ('tps', 'literasi')
 GROUP BY s.id, s.nama, b.tingkat_kesulitan
 ORDER BY 1, 2;
