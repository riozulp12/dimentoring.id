-- Verifikasi db/add_referral_penguatan.sql — HANYA BACA (SELECT saja). Jalankan SATU PER SATU.

-- ---- KUERI 1 (SEBELUM migrasi): reward ganda. Harapan: 0 baris (bila ada, indeks unik gagal dibuat) ----
SELECT referral_id, penerima, count(*) FROM referral_rewards GROUP BY referral_id, penerima HAVING count(*) > 1;

-- ---- KUERI 2: fungsi & hak. Harapan: 3 baris, security_definer true, anon false, service_role true ----
SELECT proname, prosecdef AS security_definer,
       has_function_privilege('anon', oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', oid, 'EXECUTE') AS service_role
  FROM pg_proc WHERE proname IN ('tukar_poin', 'konversi_referral', 'putuskan_penukaran') ORDER BY proname;

-- ---- KUERI 3: indeks. Harapan: 1 baris UNIQUE INDEX ----
SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_referral_rewards_satu_per_penerima';

-- ---- KUERI 4: konversi yang tertinggal (referral masih 'terdaftar' padahal sudah ada pembelian kelas sukses) ----
-- payment_id = pembelian kelas sukses paling awal; ulangi dengan: SELECT konversi_referral('<payment_id>');
SELECT DISTINCT ON (r.id) r.id AS referral_id, p.id AS payment_id, p.item_type, p.jumlah, p.tanggal_lunas
  FROM referrals r JOIN payments p ON p.user_id = r.referee_id AND p.status = 'berhasil' AND p.item_type = 'kelas'
 WHERE r.status = 'terdaftar'
 ORDER BY r.id, COALESCE(p.tanggal_lunas, p.dibuat_pada), p.id;
