-- Verifikasi db/add_referral_poin_mentor.sql — HANYA BACA (SELECT saja). Jalankan SATU PER SATU.

-- ---- KUERI 1 (SEBELUM migrasi): referral lama antar-mentor yang akan menjadi rekrutan (berlaku surut) ----
SELECT r.id, r.referrer_id, r.referee_id, r.tanggal_daftar
  FROM referrals r
  JOIN user_roles a ON a.user_id = r.referrer_id AND a.role_type = 'mentor' AND a.status = 'active'
  JOIN user_roles b ON b.user_id = r.referee_id AND b.role_type = 'mentor' AND b.status IN ('pending', 'active')
 WHERE r.status = 'terdaftar';

-- ---- KUERI 2: konfigurasi. Harapan: poin_rekrut_mentor 500, sesi_minimum 10; maksimum referrer 500, referee 200 ----
SELECT * FROM referral_reward_config WHERE id = 1;

-- ---- KUERI 3: fungsi & hak. Harapan: 2 baris, security_definer true, anon false, service_role true ----
SELECT proname, prosecdef AS security_definer,
       has_function_privilege('anon', oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', oid, 'EXECUTE') AS service_role
  FROM pg_proc WHERE proname IN ('konversi_referral', 'proses_rekrut_mentor') ORDER BY proname;

-- ---- KUERI 4: reward tanpa sumber. Harapan: 0 ----
SELECT count(*) AS tanpa_sumber FROM referral_rewards WHERE sumber IS NULL;

-- ---- KUERI 5: poin rekrutan yang masih tertunda beserta jumlah sesi confirmed ----
-- Yang sudah mencapai minimum bisa dicairkan dengan: SELECT proses_rekrut_mentor('<referee_id>');
SELECT r.referrer_id, r.referee_id, rr.nominal_atau_poin,
       (SELECT count(*) FROM sesi_kelas s
         WHERE s.mentor_id = r.referee_id AND s.dikonfirmasi_mentor
           AND (s.status_siswa = 'dikonfirmasi'
                OR (s.status_siswa = 'belum' AND s.dikonfirmasi_mentor_pada <= now() - interval '24 hours'))) AS sesi_confirmed
  FROM referral_rewards rr JOIN referrals r ON r.id = rr.referral_id
 WHERE rr.sumber = 'mentor_direkrut' AND rr.status_pencairan = 'tertunda';
