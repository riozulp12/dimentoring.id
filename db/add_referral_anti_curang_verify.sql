-- Verifikasi db/add_referral_anti_curang.sql — HANYA BACA (SELECT saja). Jalankan SATU PER SATU.

-- ---- KUERI 1: saldo minus. Harapan: 0 baris (bila ada, CHECK sengaja tidak dipasang) ----
SELECT user_id, total_poin FROM gamifikasi_profiles WHERE total_poin < 0;

-- ---- KUERI 2: CHECK terpasang. Harapan: 1 baris ----
SELECT conname FROM pg_constraint WHERE conname = 'gamifikasi_profiles_poin_tidak_minus';

-- ---- KUERI 3: fungsi & hak. Harapan: 4 baris, anon false, authenticated false, service_role true ----
SELECT proname, prosecdef AS security_definer,
       has_function_privilege('anon', oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', oid, 'EXECUTE') AS service_role
  FROM pg_proc
 WHERE proname IN ('kabari_poin_referral', 'konversi_referral', 'putuskan_tinjauan_referral', 'tarik_poin_refund')
 ORDER BY proname;

-- ---- KUERI 4: RLS tabel baru. Harapan: 2 baris, true ----
SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('user_devices', 'user_login_ips');

-- ---- KUERI 5: status 'ditarik' ada. Harapan: tertunda, cair, ditahan, ditarik ----
SELECT enumlabel FROM pg_enum WHERE enumtypid = 'reward_pencairan_status'::regtype ORDER BY enumsortorder;

-- ---- KUERI 6: reward siswa lama tanpa pembayaran pemicu (tidak bisa ditarik otomatis). Harapan: 0 baris ----
SELECT rr.id, rr.referral_id, rr.status_pencairan
  FROM referral_rewards rr JOIN referrals r ON r.id = rr.referral_id
 WHERE rr.payment_id IS NULL AND r.jenis = 'siswa';

-- ---- KUERI 7: pembayaran refunded yang poinnya belum ditarik. Jalankan SELECT tarik_poin_refund(id) untuk tiap baris ----
SELECT DISTINCT p.id FROM payments p JOIN referral_rewards rr ON rr.payment_id = p.id
 WHERE p.status = 'refunded' AND rr.status_pencairan::text <> 'ditarik';
