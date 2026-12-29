-- Verifikasi sesudah db/leads_crm.sql di-COMMIT. Hanya baca, satu query. Harapan: semua true, templat awal = 3.
WITH t(nama) AS (VALUES ('kontak_lead'), ('kontak_lead_log'), ('templat_wa')),
f(sig) AS (VALUES ('kontak_lead_ubah(uuid,text,uuid,uuid,text,text)'), ('templat_wa_simpan(uuid,text,text,text,boolean,integer)'))
SELECT 'RLS aktif di 3 tabel' AS cek, (count(*) = 3)::text AS hasil
  FROM pg_class c JOIN t ON c.oid = to_regclass('public.' || t.nama) WHERE c.relrowsecurity
UNION ALL SELECT 'tanpa policy', (NOT EXISTS (SELECT 1 FROM pg_policies p JOIN t ON p.tablename = t.nama))::text
UNION ALL SELECT 'anon/authenticated tanpa hak tabel', bool_and(NOT has_table_privilege(r, 'public.' || t.nama, 'SELECT, INSERT, UPDATE, DELETE'))::text
  FROM t, (VALUES ('anon'), ('authenticated')) x(r)
UNION ALL SELECT 'service_role hanya baca tabel', bool_and(has_table_privilege('service_role', 'public.' || t.nama, 'SELECT')
    AND NOT has_table_privilege('service_role', 'public.' || t.nama, 'INSERT, UPDATE, DELETE'))::text FROM t
UNION ALL SELECT 'fungsi hanya service_role', bool_and(has_function_privilege('service_role', f.sig, 'EXECUTE')
    AND NOT has_function_privilege('anon', f.sig, 'EXECUTE') AND NOT has_function_privilege('authenticated', f.sig, 'EXECUTE'))::text FROM f
UNION ALL SELECT 'trigger anonimisasi terpasang', (count(*) = 2)::text FROM pg_trigger WHERE tgname LIKE 'kontak_lead_anonim_%'
UNION ALL SELECT 'templat awal', count(*)::text FROM templat_wa WHERE kode IN ('setelah_asesmen', 'belum_bayar', 'belum_lengkap');
