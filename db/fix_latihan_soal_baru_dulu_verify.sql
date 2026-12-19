-- Verifikasi db/fix_latihan_soal_baru_dulu.sql sesudah COMMIT. Hanya baca; jalankan satu per satu (satu hasil per kueri).

-- 1. Urutan baru terpasang. Harapan: true.
SELECT position('ORDER BY (t.kelompok = 0) DESC' IN prosrc) > 0 AS soal_baru_dulu
FROM pg_proc WHERE oid = 'public.latihan_mulai(text,uuid,uuid,integer,integer,jsonb,text)'::regprocedure;

-- 2. Satu versi per fungsi. Harapan: dua baris.
SELECT p.oid::regprocedure AS fungsi FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('latihan_mulai', 'latihan_soal_baru') ORDER BY 1;

-- 3. SECURITY DEFINER dan hak eksekusi. Harapan tiap baris: true, false, false, true.
SELECT p.oid::regprocedure AS fungsi, p.prosecdef AS security_definer,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('latihan_mulai', 'latihan_soal_baru') ORDER BY 1;
