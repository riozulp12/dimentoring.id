-- READ-ONLY. Tabel/kolom yang dirujuk db/hapus_akun_anonimkan.sql tetapi TIDAK ada di database ini.
-- Tempel utuh ke Supabase SQL Editor lalu Run. Hanya nama tabel dan kolom, tanpa data.
-- Aman bila TIDAK ada baris berstatus 'HILANG'. Status 'opsional' = boleh tidak ada: fungsi melewatinya.
-- Tidak diperiksa karena dibuat oleh migrasinya sendiri: users.dianonimkan_pada dan tabel akun_hapus_log.
WITH opsional(tabel, kolom) AS (VALUES   -- kolom NULL = seluruh tabel boleh tidak ada
    ('mentor_agensoal_mapping', NULL), ('notifikasi_wa_log', NULL), ('sso_token_eksternal', NULL),
    ('users', 'avatar_transparent_url')
),
dirujuk(tabel, kolom) AS (VALUES
    ('users', 'id'), ('users', 'email'), ('users', 'nama'), ('users', 'no_wa'), ('users', 'password_hash'), ('users', 'sub_status'), ('users', 'tingkat_kelas'), ('users', 'nama_sekolah'), ('users', 'kota_id'), ('users', 'provinsi_id'), ('users', 'nama_panggilan'), ('users', 'kode_referral'), ('users', 'avatar_url'), ('users', 'avatar_transparent_url'), ('users', 'consent_leaderboard_lokasi'), ('users', 'opt_out_leaderboard'), ('users', 'notif_email'), ('users', 'notif_wa'), ('users', 'alasan_hapus_akun'), ('users', 'sesi_valid_sejak'),
    ('admin_invitations', 'email_target'), ('admin_invitations', 'used_by_id'),
    ('ai_mentor_logs', 'user_id'),
    ('assessments', 'id'), ('assessments', 'user_id'),
    ('enrollment_manual_log', 'alasan'), ('enrollment_manual_log', 'siswa_id'),
    ('enrollment_subtes', 'enrollment_id'), ('enrollment_subtes', 'mentor_id'),
    ('enrollments', 'id'), ('enrollments', 'user_id'), ('enrollments', 'kelas_id'), ('enrollments', 'status_pembayaran'), ('enrollments', 'tanggal_keluar'), ('enrollments', 'jumlah_sesi_total'), ('enrollments', 'mentor_offline_id'), ('enrollments', 'lokasi_siswa_lat'), ('enrollments', 'lokasi_siswa_lng'),
    ('gamifikasi_profiles', 'user_id'), ('gamifikasi_profiles', 'total_poin'),
    ('kelas', 'id'), ('kelas', 'mentor_id'), ('kelas', 'tampil_di_katalog'), ('kelas', 'jumlah_sesi'),
    ('kelas_mentor', 'kelas_id'), ('kelas_mentor', 'mentor_id'),
    ('kelas_subtes_mentor', 'kelas_id'), ('kelas_subtes_mentor', 'mentor_id'),
    ('konten_info_interactions', 'user_id'),
    ('latihan_akses', 'user_id'),
    ('leads', 'id'), ('leads', 'user_id'), ('leads', 'assessment_id'), ('leads', 'nama'), ('leads', 'no_wa'), ('leads', 'catatan'), ('leads', 'fbclid'), ('leads', 'anonymous_trial_id'), ('leads', 'updated_at'),
    ('mentor_agensoal_mapping', 'user_id'),
    ('mentor_profiles', 'id'), ('mentor_profiles', 'user_id'), ('mentor_profiles', 'asal_ptn'), ('mentor_profiles', 'jurusan'), ('mentor_profiles', 'semester'), ('mentor_profiles', 'foto_landing_url'), ('mentor_profiles', 'tampil_di_landing'), ('mentor_profiles', 'bisa_offline'), ('mentor_profiles', 'lokasi_lat'), ('mentor_profiles', 'lokasi_lng'),
    ('mentor_subtes_diampu', 'mentor_profile_id'),
    ('notifikasi', 'user_id'),
    ('notifikasi_wa_log', 'user_id'),
    ('password_reset_tokens', 'user_id'),
    ('payments', 'id'), ('payments', 'user_id'), ('payments', 'mentor_offline_id'), ('payments', 'status'), ('payments', 'item_type'), ('payments', 'item_id'), ('payments', 'jumlah_sesi_dibeli'), ('payments', 'tanggal_lunas'), ('payments', 'dibuat_pada'), ('payments', 'lokasi_siswa_lat'), ('payments', 'lokasi_siswa_lng'),
    ('permintaan_refund', 'user_id'), ('permintaan_refund', 'status'),
    ('referral_rewards', 'referral_id'), ('referral_rewards', 'penerima'), ('referral_rewards', 'jenis_reward'), ('referral_rewards', 'nominal_atau_poin'), ('referral_rewards', 'status_pencairan'), ('referral_rewards', 'sumber'), ('referral_rewards', 'payment_id'), ('referral_rewards', 'sesi_dibeli'),
    ('referrals', 'id'), ('referrals', 'referrer_id'), ('referrals', 'referee_id'), ('referrals', 'status'), ('referrals', 'jenis'), ('referrals', 'tanggal_konversi'), ('referrals', 'ditandai_tinjau'), ('referrals', 'alasan_tinjau'), ('referrals', 'referee_device_hash'), ('referrals', 'referee_ip_hash'),
    ('reward_redemptions', 'user_id'), ('reward_redemptions', 'status'),
    ('sesi_kelas', 'enrollment_id'), ('sesi_kelas', 'mentor_id'), ('sesi_kelas', 'dikonfirmasi_mentor'), ('sesi_kelas', 'status_siswa'), ('sesi_kelas', 'dibayar_pada'),
    ('sso_token_eksternal', 'user_id'),
    ('user_devices', 'user_id'),
    ('user_login_ips', 'user_id'), ('user_login_ips', 'ip_hash'),
    ('user_mapel_tersulit', 'user_id'),
    ('user_roles', 'user_id'), ('user_roles', 'role_type'), ('user_roles', 'status'), ('user_roles', 'alasan_tolak'),
    ('verification_tokens', 'user_id')
)
SELECT DISTINCT d.tabel,
       CASE WHEN to_regclass('public.' || d.tabel) IS NULL THEN '(tabel tidak ada)' ELSE d.kolom END AS kolom,
       CASE WHEN EXISTS (SELECT 1 FROM opsional o WHERE o.tabel = d.tabel
                          AND ((o.kolom IS NULL AND to_regclass('public.' || d.tabel) IS NULL) OR o.kolom = d.kolom))
            THEN 'opsional' ELSE 'HILANG' END AS status
  FROM dirujuk d
 WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c
                    WHERE c.table_schema = 'public' AND c.table_name = d.tabel AND c.column_name = d.kolom)
 ORDER BY 3, 1, 2;
