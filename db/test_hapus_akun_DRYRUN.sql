-- Skenario uji DRY-RUN untuk db/hapus_akun_anonimkan.sql (anonimisasi akun).
--
-- CARA: tempel file ini UTUH ke Supabase SQL Editor, jalankan SEKALI. "Success. No rows returned" = LULUS.
--       Galat "DRY-RUN GAGAL: ..." = tidak lulus (tidak ada yang berubah).
--
-- Kolom, tabel, fungsi (salinan persis dari migrasinya), dan akun uji dibuat di dalam satu sub-transaksi yang SELALU
-- dibatalkan lewat SIDR2; data nyata tidak disentuh. Syarat: db/ubah_poin_referral_bertingkat.sql dan db/add_latihan_3a.sql.

DO $dryrun$
DECLARE
    a UUID; b UUID; c UUID; d UUID; ref_ab UUID; ref_dc UUID; bayar_b UUID; bayar_c UUID; tagihan UUID;
    asesmen UUID; lead_c UUID; hadiah UUID; kls UUID; daftar UUID; r JSONB; s TEXT;
BEGIN
  BEGIN  -- pembungkus: semua di bawah ini dibatalkan
    -- ============ definisi yang diuji (salinan db/hapus_akun_anonimkan.sql) ============
    EXECUTE $ddl$
ALTER TABLE users ADD COLUMN IF NOT EXISTS dianonimkan_pada TIMESTAMPTZ
$ddl$;
    EXECUTE $ddl$
CREATE TABLE IF NOT EXISTS akun_hapus_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id UUID NOT NULL,
    waktu TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    ringkasan JSONB NOT NULL          -- jumlah baris per tabel, TANPA data pribadi
)
$ddl$;
    EXECUTE $ddl$
ALTER TABLE akun_hapus_log ENABLE ROW LEVEL SECURITY
$ddl$;
    EXECUTE $ddl$
REVOKE ALL ON TABLE akun_hapus_log FROM anon, authenticated
$ddl$;
    EXECUTE $ddl$
CREATE OR REPLACE FUNCTION akun_hapus_pratinjau(p_user UUID) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user users%ROWTYPE;
    v_halang JSONB := '[]'::jsonb;
    v_n BIGINT;
    v_saldo INT;
BEGIN
    SELECT * INTO v_user FROM users WHERE id = p_user;
    IF v_user.id IS NULL THEN
        RAISE EXCEPTION 'Akun % tidak ditemukan.', p_user;
    END IF;
    IF v_user.dianonimkan_pada IS NOT NULL THEN
        RETURN jsonb_build_object('sudah_dianonimkan', true, 'penghalang', '[]'::jsonb, 'baris', '{}'::jsonb);
    END IF;

    -- Kelas aktif: kelas yang masih dipegang (tampil di katalog) atau siswa lunas yang sesinya belum habis.
    SELECT count(DISTINCT k.id) INTO v_n
      FROM kelas k
      LEFT JOIN enrollments e ON e.kelas_id = k.id AND e.status_pembayaran = 'lunas' AND e.tanggal_keluar IS NULL
           AND (SELECT count(*) FROM sesi_kelas s WHERE s.enrollment_id = e.id AND s.dikonfirmasi_mentor AND s.status_siswa <> 'disangkal')
               < coalesce(e.jumlah_sesi_total, k.jumlah_sesi)
     WHERE ((k.mentor_id = p_user
             OR EXISTS (SELECT 1 FROM kelas_mentor m WHERE m.kelas_id = k.id AND m.mentor_id = p_user)
             OR EXISTS (SELECT 1 FROM kelas_subtes_mentor m WHERE m.kelas_id = k.id AND m.mentor_id = p_user))
            AND (k.tampil_di_katalog OR e.id IS NOT NULL))
        OR (e.id IS NOT NULL
            AND (e.mentor_offline_id = p_user
                 OR EXISTS (SELECT 1 FROM enrollment_subtes es WHERE es.enrollment_id = e.id AND to_jsonb(es)->>'mentor_id' = p_user::text)));
    IF v_n > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'kelas_aktif',
            'alasan', format('Masih memegang %s kelas aktif. Alihkan atau tutup kelasnya dulu.', v_n));
    END IF;

    SELECT count(*) INTO v_n FROM sesi_kelas
     WHERE mentor_id = p_user AND dikonfirmasi_mentor AND dibayar_pada IS NULL AND status_siswa <> 'disangkal';
    IF v_n > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'honor_belum_dibayar',
            'alasan', format('%s sesi mengajar belum ditandai dibayar (sesi_kelas.dibayar_pada).', v_n));
    END IF;

    SELECT count(*) INTO v_n FROM payments WHERE (user_id = p_user OR mentor_offline_id = p_user) AND status = 'menunggu';
    IF v_n > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'tagihan_menunggu',
            'alasan', format('%s tagihan masih menunggu pembayaran.', v_n));
    END IF;

    SELECT count(*) INTO v_n FROM permintaan_refund WHERE user_id = p_user AND status IN ('diajukan', 'disetujui');
    IF v_n > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'refund_berjalan',
            'alasan', format('%s permintaan refund belum selesai.', v_n));
    END IF;

    SELECT count(*) INTO v_n FROM reward_redemptions WHERE user_id = p_user AND status = 'diproses';
    IF v_n > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'penukaran_berjalan',
            'alasan', format('%s penukaran poin masih diproses.', v_n));
    END IF;

    IF EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_user AND role_type = 'admin' AND status = 'active')
       AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id <> p_user AND role_type = 'admin' AND status = 'active') THEN
        v_halang := v_halang || jsonb_build_object('kode', 'admin_terakhir', 'alasan', 'Satu-satunya Admin aktif.');
    END IF;

    SELECT coalesce(max(total_poin), 0) INTO v_saldo FROM gamifikasi_profiles WHERE user_id = p_user;
    IF v_saldo > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'saldo_poin',
            'alasan', format('Masih punya %s poin. Jalankan dengan p_poin_hangus := true bila pemiliknya setuju hangus.', v_saldo));
    END IF;

    RETURN jsonb_build_object(
        'sudah_dianonimkan', false,
        'email', v_user.email,
        'berkas_foto', to_jsonb(array_remove(ARRAY[to_jsonb(v_user)->>'avatar_url', to_jsonb(v_user)->>'avatar_transparent_url',
                          (SELECT to_jsonb(m)->>'foto_landing_url' FROM mentor_profiles m WHERE m.user_id = p_user)], NULL)),
        'saldo_poin', v_saldo,
        'penghalang', v_halang,
        'baris', jsonb_build_object(
            'dihapus', jsonb_build_object(
                'assessments', (SELECT count(*) FROM assessments WHERE user_id = p_user),
                'gamifikasi_profiles', (SELECT count(*) FROM gamifikasi_profiles WHERE user_id = p_user),
                'notifikasi', (SELECT count(*) FROM notifikasi WHERE user_id = p_user),
                'user_devices', (SELECT count(*) FROM user_devices WHERE user_id = p_user),
                'user_login_ips', (SELECT count(*) FROM user_login_ips WHERE user_id = p_user)),
            'dipertahankan', jsonb_build_object(
                'payments', (SELECT count(*) FROM payments WHERE user_id = p_user),
                'permintaan_refund', (SELECT count(*) FROM permintaan_refund WHERE user_id = p_user),
                'enrollments', (SELECT count(*) FROM enrollments WHERE user_id = p_user),
                'latihan_akses', (SELECT count(*) FROM latihan_akses WHERE user_id = p_user),
                'reward_redemptions', (SELECT count(*) FROM reward_redemptions WHERE user_id = p_user),
                'referrals', (SELECT count(*) FROM referrals WHERE referrer_id = p_user OR referee_id = p_user))));
END $$;
$ddl$;
    EXECUTE $ddl$
CREATE OR REPLACE FUNCTION akun_hapus_eksekusi(p_user UUID, p_poin_hangus BOOLEAN DEFAULT false) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user users%ROWTYPE;
    v_alasan TEXT;
    v_email TEXT;
    v_ringkas JSONB := '{"leads_dikosongkan": 0}'::jsonb;
    v_ubah RECORD;
    v_leads TEXT;
    v_milik TEXT;
    v_n BIGINT;
    v_tabel TEXT;
BEGIN
    -- FOR UPDATE menahan baris baru yang menunjuk akun ini (FK) sampai transaksi selesai.
    SELECT * INTO v_user FROM users WHERE id = p_user FOR UPDATE;
    IF v_user.id IS NULL THEN
        RAISE EXCEPTION 'Akun % tidak ditemukan.', p_user;
    END IF;
    IF v_user.dianonimkan_pada IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'sudah_dianonimkan', 'dianonimkan_pada', v_user.dianonimkan_pada);
    END IF;
    PERFORM 1 FROM gamifikasi_profiles WHERE user_id = p_user FOR UPDATE;

    SELECT string_agg(h->>'alasan', ' | ') INTO v_alasan
      FROM jsonb_array_elements(akun_hapus_pratinjau(p_user)->'penghalang') h
     WHERE NOT (coalesce(p_poin_hangus, false) AND h->>'kode' = 'saldo_poin');
    IF v_alasan IS NOT NULL THEN
        RAISE EXCEPTION 'Penghapusan akun ditolak: %', v_alasan;
    END IF;

    v_email := 'dihapus+' || p_user::text || '@anonim.invalid';

    v_milik := format('user_id = %L', p_user);
    v_leads := format('user_id = %L OR assessment_id IN (SELECT id FROM assessments WHERE user_id = %L) OR no_wa = %L',
        p_user, p_user, regexp_replace(regexp_replace(coalesce(v_user.no_wa, ''), '[^0-9]', '', 'g'), '^0', '62'));

    -- UPDATE anonimisasi disusun dari information_schema: kolom yang tidak ada di database dilewati (tidak ada datanya).
    -- Harus sebelum assessments dihapus (tautan leads menjadi NULL).
    -- Leads: kontak dikosongkan, sumber/UTM tetap. no_wa wajib dan unik, jadi diganti nomor palsu (awalan 628000 tidak dipakai operator).
    -- 'Akun dihapus' = NAMA_AKUN_DIHAPUS (lib/shared/akunDihapus.ts).
    FOR v_ubah IN
        SELECT d.tabel, d.syarat, string_agg(format('%I = %s', d.kolom, d.nilai), ', ') AS isi
          FROM (VALUES
              ('leads', 'nama', quote_literal('Akun dihapus'), v_leads),
              ('leads', 'no_wa', $e$'628000' || lpad((('x' || substr(md5(id::text), 1, 8))::bit(32)::bigint % 1000000000)::text, 9, '0')$e$, v_leads),
              ('leads', 'catatan', 'NULL', v_leads),
              ('leads', 'fbclid', 'NULL', v_leads),
              ('leads', 'anonymous_trial_id', 'NULL', v_leads),
              ('leads', 'updated_at', 'now()', v_leads),
              ('referrals', 'referee_device_hash', 'NULL', format('referee_id = %L', p_user)),
              ('referrals', 'referee_ip_hash', 'NULL', format('referee_id = %L', p_user)),
              ('payments', 'lokasi_siswa_lat', 'NULL', v_milik),
              ('payments', 'lokasi_siswa_lng', 'NULL', v_milik),
              ('enrollments', 'lokasi_siswa_lat', 'NULL', v_milik),
              ('enrollments', 'lokasi_siswa_lng', 'NULL', v_milik),
              ('enrollment_manual_log', 'alasan', quote_literal('[dianonimkan]'), format('siswa_id = %L', p_user)),
              ('admin_invitations', 'email_target', quote_literal(v_email),
                  format('used_by_id = %L OR lower(email_target) = lower(%L)', p_user, v_user.email)),
              ('mentor_profiles', 'asal_ptn', quote_literal('-'), v_milik),
              ('mentor_profiles', 'jurusan', quote_literal('-'), v_milik),
              ('mentor_profiles', 'semester', '0', v_milik),
              ('mentor_profiles', 'foto_landing_url', 'NULL', v_milik),
              ('mentor_profiles', 'tampil_di_landing', 'false', v_milik),
              ('mentor_profiles', 'bisa_offline', 'false', v_milik),
              ('mentor_profiles', 'lokasi_lat', 'NULL', v_milik),
              ('mentor_profiles', 'lokasi_lng', 'NULL', v_milik),
              ('user_roles', 'status', quote_literal('rejected'), v_milik || $e$ AND role_type IN ('mentor', 'admin')$e$),
              ('user_roles', 'alasan_tolak', quote_literal('Akun dihapus'), v_milik || $e$ AND role_type IN ('mentor', 'admin')$e$),
              ('users', 'nama', quote_literal('Akun dihapus'), format('id = %L', p_user)),
              ('users', 'email', quote_literal(v_email), format('id = %L', p_user)),
              ('users', 'no_wa', 'NULL', format('id = %L', p_user)),
              ('users', 'password_hash', 'NULL', format('id = %L', p_user)),
              ('users', 'sub_status', 'NULL', format('id = %L', p_user)),
              ('users', 'tingkat_kelas', 'NULL', format('id = %L', p_user)),
              ('users', 'nama_sekolah', 'NULL', format('id = %L', p_user)),
              ('users', 'kota_id', 'NULL', format('id = %L', p_user)),
              ('users', 'provinsi_id', 'NULL', format('id = %L', p_user)),
              ('users', 'nama_panggilan', 'NULL', format('id = %L', p_user)),
              ('users', 'kode_referral', 'NULL', format('id = %L', p_user)),
              ('users', 'avatar_url', 'NULL', format('id = %L', p_user)),
              ('users', 'avatar_transparent_url', 'NULL', format('id = %L', p_user)),
              ('users', 'consent_leaderboard_lokasi', 'false', format('id = %L', p_user)),
              ('users', 'opt_out_leaderboard', 'true', format('id = %L', p_user)),
              ('users', 'notif_email', 'false', format('id = %L', p_user)),
              ('users', 'notif_wa', 'false', format('id = %L', p_user)),
              ('users', 'alasan_hapus_akun', 'NULL', format('id = %L', p_user)),
              ('users', 'sesi_valid_sejak', 'now()', format('id = %L', p_user)),
              ('users', 'dianonimkan_pada', 'now()', format('id = %L', p_user))
          ) AS d(tabel, kolom, nilai, syarat)
          JOIN information_schema.columns c
            ON c.table_schema = 'public' AND c.table_name = d.tabel AND c.column_name = d.kolom
         GROUP BY d.tabel, d.syarat
    LOOP
        EXECUTE format('UPDATE %I SET %s WHERE %s', v_ubah.tabel, v_ubah.isi, v_ubah.syarat);
        IF v_ubah.tabel = 'leads' THEN
            GET DIAGNOSTICS v_n = ROW_COUNT;
            v_ringkas := v_ringkas || jsonb_build_object('leads_dikosongkan', v_n);
        END IF;
    END LOOP;

    v_ringkas := v_ringkas || jsonb_build_object('latihan_sesi_dianonimkan', latihan_anonimkan_akun(p_user));

    FOREACH v_tabel IN ARRAY ARRAY[
        'assessments', 'gamifikasi_profiles', 'notifikasi', 'notifikasi_wa_log', 'user_devices', 'user_login_ips',
        'verification_tokens', 'password_reset_tokens', 'sso_token_eksternal', 'ai_mentor_logs', 'user_mapel_tersulit',
        'konten_info_interactions', 'mentor_agensoal_mapping'
    ] LOOP
        CONTINUE WHEN to_regclass('public.' || v_tabel) IS NULL;   -- mis. log WA yang belum dipasang
        EXECUTE format('DELETE FROM %I WHERE user_id = $1', v_tabel) USING p_user;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_ringkas := v_ringkas || jsonb_build_object(v_tabel, v_n);
    END LOOP;

    -- Poin akun ini yang belum cair hangus. Baris milik pihak lain tidak disentuh.
    UPDATE referral_rewards w
       SET status_pencairan = 'ditarik'
      FROM referrals r
     WHERE r.id = w.referral_id AND w.status_pencairan IN ('tertunda', 'ditahan')
       AND CASE WHEN w.penerima = 'referee' THEN r.referee_id ELSE r.referrer_id END = p_user;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_ringkas := v_ringkas || jsonb_build_object('referral_rewards_hangus', v_n);
    UPDATE referrals r SET ditandai_tinjau = false
     WHERE (r.referrer_id = p_user OR r.referee_id = p_user) AND r.ditandai_tinjau
       AND NOT EXISTS (SELECT 1 FROM referral_rewards w WHERE w.referral_id = r.id AND w.status_pencairan = 'ditahan');

    IF to_regclass('public.mentor_subtes_diampu') IS NOT NULL THEN
        DELETE FROM mentor_subtes_diampu WHERE mentor_profile_id IN (SELECT id FROM mentor_profiles WHERE user_id = p_user);
    END IF;

    INSERT INTO akun_hapus_log (user_id, ringkasan)
    VALUES (p_user, v_ringkas || jsonb_build_object('poin_hangus', coalesce(p_poin_hangus, false)));

    RETURN jsonb_build_object('status', 'dianonimkan', 'ringkasan', v_ringkas);
END $$;
$ddl$;
    EXECUTE $ddl$
CREATE OR REPLACE FUNCTION konversi_referral(p_payment_id UUID) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_bayar payments%ROWTYPE;
    v_ref referrals%ROWTYPE;
    v_sesi INT;
    v_poin_pemberi INT;
    v_poin_diajak INT;
    v_pemberi_mentor BOOLEAN;
    v_pemberi_hapus BOOLEAN;
    v_diajak_hapus BOOLEAN;
    v_alasan TEXT;
    v_status reward_pencairan_status := 'cair';
BEGIN
    -- FOR SHARE: perubahan status (refund) atas pembayaran ini tidak bisa menyalip konversi.
    SELECT * INTO v_bayar FROM payments WHERE id = p_payment_id FOR SHARE;
    IF v_bayar.id IS NULL OR v_bayar.status <> 'berhasil' THEN
        RETURN jsonb_build_object('status', 'bukan_lunas');
    END IF;
    IF v_bayar.item_type <> 'kelas' THEN
        RETURN jsonb_build_object('status', 'bukan_kelas');
    END IF;

    -- Kunci baris referral: pemanggil kedua menunggu, lalu tidak lagi menemukan 'terdaftar'.
    SELECT * INTO v_ref FROM referrals
     WHERE referee_id = v_bayar.user_id AND status = 'terdaftar' AND jenis = 'siswa' FOR UPDATE;
    IF v_ref.id IS NULL THEN
        RETURN jsonb_build_object('status', 'tidak_ada');
    END IF;

    v_pemberi_hapus := EXISTS (SELECT 1 FROM users WHERE id = v_ref.referrer_id AND dianonimkan_pada IS NOT NULL);
    v_diajak_hapus := EXISTS (SELECT 1 FROM users WHERE id = v_ref.referee_id AND dianonimkan_pada IS NOT NULL);

    v_pemberi_mentor := EXISTS (SELECT 1 FROM user_roles WHERE user_id = v_ref.referrer_id AND role_type = 'mentor' AND status = 'active');
    -- Rekrutan mentor yang belum sempat ditandai: bukan "siswa yang diajak".
    IF v_pemberi_mentor AND EXISTS (
        SELECT 1 FROM user_roles WHERE user_id = v_ref.referee_id AND role_type = 'mentor' AND status IN ('pending', 'active')
    ) THEN
        RETURN jsonb_build_object('status', 'rekrut_mentor');
    END IF;

    -- "Pertama" = tidak ada pembelian kelas sukses yang lebih awal, jadi pengulangan belakangan tetap sah.
    IF EXISTS (
        SELECT 1 FROM payments p
         WHERE p.user_id = v_bayar.user_id AND p.status = 'berhasil' AND p.item_type = 'kelas' AND p.id <> v_bayar.id
           AND (COALESCE(p.tanggal_lunas, p.dibuat_pada), p.id) < (COALESCE(v_bayar.tanggal_lunas, v_bayar.dibuat_pada), v_bayar.id)
    ) THEN
        RETURN jsonb_build_object('status', 'bukan_pertama');
    END IF;

    -- Sesi yang DIBELI: pilihan siswa (private online) tercatat di pembayaran; kelas tanpa sesi pilihan memakai
    -- jumlah sesi kelasnya. Nilai tidak valid ditolak hitung_poin_referral: tidak ada yang tertulis.
    v_sesi := COALESCE(v_bayar.jumlah_sesi_dibeli, (SELECT jumlah_sesi FROM kelas WHERE id = v_bayar.item_id));
    SELECT h.poin_referrer, h.poin_referee INTO v_poin_pemberi, v_poin_diajak FROM hitung_poin_referral(v_sesi) h;

    -- Data pengajak mirip dengan yang diajak: poin ditahan sampai diputuskan Admin.
    SELECT concat_ws(', ',
               CASE WHEN lower(btrim(regexp_replace(a.nama, '\s+', ' ', 'g')))
                       = lower(btrim(regexp_replace(b.nama, '\s+', ' ', 'g'))) THEN 'nama sama' END,
               -- HP: hanya angka, awalan 0 -> 62, lalu 620 -> 62.
               CASE WHEN NULLIF(regexp_replace(regexp_replace(regexp_replace(a.no_wa, '[^0-9]', '', 'g'), '^0', '62'), '^620', '62'), '')
                       = regexp_replace(regexp_replace(regexp_replace(b.no_wa, '[^0-9]', '', 'g'), '^0', '62'), '^620', '62') THEN 'nomor HP sama' END,
               CASE WHEN EXISTS (SELECT 1 FROM user_login_ips i
                                  WHERE i.user_id = a.id AND i.ip_hash = v_ref.referee_ip_hash) THEN 'jaringan internet sama' END)
      INTO v_alasan
      FROM users a, users b
     WHERE a.id = v_ref.referrer_id AND b.id = v_ref.referee_id;
    IF v_alasan <> '' AND NOT v_pemberi_hapus AND NOT v_diajak_hapus THEN
        v_status := 'ditahan';
    END IF;

    INSERT INTO referral_rewards (referral_id, penerima, jenis_reward, nominal_atau_poin, status_pencairan, sumber, payment_id, sesi_dibeli)
    SELECT v_ref.id, x.penerima, 'poin', x.poin, v_status, x.sumber, v_bayar.id, v_sesi
      FROM (VALUES
              ('referrer', v_poin_pemberi, CASE WHEN v_pemberi_mentor THEN 'mentor_bawa_siswa' ELSE 'siswa_diajak' END, v_pemberi_hapus),
              ('referee', v_poin_diajak, 'diajak', v_diajak_hapus)
           ) AS x(penerima, poin, sumber, hapus)
     WHERE NOT x.hapus;

    UPDATE referrals
       SET status = 'terkonversi', tanggal_konversi = now(),
           ditandai_tinjau = (v_status = 'ditahan'), alasan_tinjau = CASE WHEN v_status = 'ditahan' THEN v_alasan END
     WHERE id = v_ref.id;

    IF v_status = 'ditahan' THEN
        PERFORM kabari_poin_referral(u, 'Poin referral kamu sedang kami periksa. Biasanya selesai dalam beberapa hari.')
           FROM unnest(ARRAY[v_ref.referrer_id, v_ref.referee_id]) AS u;
        RETURN jsonb_build_object('status', 'ditahan', 'referrer_id', v_ref.referrer_id, 'referee_id', v_ref.referee_id);
    END IF;

    IF NOT v_pemberi_hapus THEN
        INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_ref.referrer_id, v_poin_pemberi)
        ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
    END IF;
    IF NOT v_diajak_hapus THEN
        INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_ref.referee_id, v_poin_diajak)
        ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
    END IF;

    -- id yang dianonimkan dikirim NULL supaya aplikasi tidak memperbarui level atau memberi tahu akun itu.
    RETURN jsonb_build_object('status', 'dikonversi',
                              'referrer_id', CASE WHEN NOT v_pemberi_hapus THEN v_ref.referrer_id END,
                              'referee_id', CASE WHEN NOT v_diajak_hapus THEN v_ref.referee_id END,
                              'poin_referrer', CASE WHEN v_pemberi_hapus THEN 0 ELSE v_poin_pemberi END,
                              'poin_referee', CASE WHEN v_diajak_hapus THEN 0 ELSE v_poin_diajak END, 'sesi_dibeli', v_sesi);
END $$;
$ddl$;
    EXECUTE $ddl$
REVOKE ALL ON FUNCTION akun_hapus_pratinjau(UUID) FROM PUBLIC, anon, authenticated
$ddl$;
    EXECUTE $ddl$
GRANT EXECUTE ON FUNCTION akun_hapus_pratinjau(UUID) TO service_role
$ddl$;
    EXECUTE $ddl$
REVOKE ALL ON FUNCTION akun_hapus_eksekusi(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated
$ddl$;
    EXECUTE $ddl$
GRANT EXECUTE ON FUNCTION akun_hapus_eksekusi(UUID, BOOLEAN) TO service_role
$ddl$;
    EXECUTE $ddl$
REVOKE ALL ON FUNCTION konversi_referral(UUID) FROM PUBLIC, anon, authenticated
$ddl$;
    EXECUTE $ddl$
GRANT EXECUTE ON FUNCTION konversi_referral(UUID) TO service_role
$ddl$;

    -- ============ akun uji buatan sendiri ============
    INSERT INTO users (nama, email, no_wa, password_hash, nama_sekolah, kode_referral, avatar_url)
    VALUES ('Uji Pengajak', 'uji-hapus-a@contoh.invalid', '6280009990001', 'x', 'SMA Uji', 'UJIHAPUSA', 'https://contoh.invalid/a.png') RETURNING id INTO a;
    INSERT INTO users (nama, email) VALUES ('Uji Diajak', 'uji-hapus-b@contoh.invalid') RETURNING id INTO b;
    INSERT INTO users (nama, email, no_wa, password_hash) VALUES ('Uji Siswa', 'uji-hapus-c@contoh.invalid', '6280009990003', 'x') RETURNING id INTO c;
    INSERT INTO users (nama, email) VALUES ('Uji Pengajak Dua', 'uji-hapus-d@contoh.invalid') RETURNING id INTO d;

    INSERT INTO referrals (referrer_id, referee_id, kode_referral) VALUES (a, b, 'UJIHAPUSA') RETURNING id INTO ref_ab;
    INSERT INTO referrals (referrer_id, referee_id, kode_referral, referee_device_hash, referee_ip_hash)
    VALUES (d, c, 'UJIHAPUSD', 'perangkat', 'jaringan') RETURNING id INTO ref_dc;
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, tanggal_lunas, jumlah_sesi_dibeli)
    VALUES (c, 'kelas', gen_random_uuid(), 600000, 600000, 'berhasil', now(), 10) RETURNING id INTO bayar_c;
    PERFORM konversi_referral(bayar_c);
    INSERT INTO assessments (user_id, jalur, input_data) VALUES (c, (enum_range(NULL::jalur_seleksi))[1], '{}') RETURNING id INTO asesmen;
    INSERT INTO leads (no_wa, nama, sumber, consent_wa, consent_versi, consent_at, user_id, assessment_id, utm_source)
    VALUES ('6280009990003', 'Uji Siswa', 'assessment_snbp', true, 'uji', now(), c, asesmen, 'ig') RETURNING id INTO lead_c;
    INSERT INTO user_devices (user_id, device_hash) VALUES (c, 'uji-perangkat');
    INSERT INTO notifikasi (user_id, tipe, judul, pesan) VALUES (c, 'sistem', 'Uji', 'Uji');

    -- ============ penghalang ============
    -- saldo poin tanpa persetujuan hangus
    BEGIN
        PERFORM akun_hapus_eksekusi(c);
        RAISE EXCEPTION 'DRY-RUN GAGAL: saldo poin tidak menghalangi';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE '%ditolak%poin%' THEN RAISE; END IF;
    END;

    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    VALUES (c, 'kelas', gen_random_uuid(), 1000, 1000, 'menunggu') RETURNING id INTO tagihan;
    INSERT INTO permintaan_refund (payment_id, user_id, item_type, alasan_siswa) VALUES (bayar_c, c, 'kelas', 'alasan uji');
    INSERT INTO reward_catalog (nama_reward, biaya_poin, stok_atau_anggaran_tersisa, dikelola_oleh_admin_id)
    VALUES ('Uji', 1, 1, d) RETURNING id INTO hadiah;
    INSERT INTO reward_redemptions (user_id, reward_catalog_id, poin_terpakai) VALUES (c, hadiah, 1);
    INSERT INTO kelas (nama, program_kategori, tingkat_kelas, kapasitas, mentor_id)
    VALUES ('Kelas Uji', (enum_range(NULL::kelas_program))[1], 'kelas_12', 5, c) RETURNING id INTO kls;
    INSERT INTO enrollments (user_id, kelas_id, status_pembayaran) VALUES (b, kls, 'lunas') RETURNING id INTO daftar;
    INSERT INTO sesi_kelas (enrollment_id, nomor_sesi, mentor_id, dikonfirmasi_mentor) VALUES (daftar, 1, c, true);

    r := akun_hapus_pratinjau(c);
    SELECT string_agg(h->>'kode', ',' ORDER BY h->>'kode') INTO s FROM jsonb_array_elements(r->'penghalang') h;
    IF s IS DISTINCT FROM 'honor_belum_dibayar,kelas_aktif,penukaran_berjalan,refund_berjalan,saldo_poin,tagihan_menunggu' THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: daftar penghalang %', s;
    END IF;
    BEGIN
        PERFORM akun_hapus_eksekusi(c, true);
        RAISE EXCEPTION 'DRY-RUN GAGAL: penghalang tidak menolak';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE '%ditolak%' THEN RAISE; END IF;
    END;
    IF (SELECT email FROM users WHERE id = c) <> 'uji-hapus-c@contoh.invalid' THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: penolakan mengubah data';
    END IF;

    UPDATE payments SET status = 'gagal' WHERE id = tagihan;
    UPDATE permintaan_refund SET status = 'ditolak' WHERE user_id = c;
    UPDATE reward_redemptions SET status = 'selesai' WHERE user_id = c;
    UPDATE kelas SET mentor_id = d, tampil_di_katalog = false WHERE id = kls;
    UPDATE sesi_kelas SET dibayar_pada = now() WHERE enrollment_id = daftar;

    -- ============ eksekusi ============
    SELECT concat_ws('/', user_id, jumlah, status, tanggal_lunas) INTO s FROM payments WHERE id = bayar_c;
    r := akun_hapus_eksekusi(c, true);
    IF r->>'status' <> 'dianonimkan' THEN RAISE EXCEPTION 'DRY-RUN GAGAL: status %', r; END IF;
    IF NOT EXISTS (SELECT 1 FROM users WHERE id = c AND nama = 'Akun dihapus' AND email = 'dihapus+' || c || '@anonim.invalid'
                      AND no_wa IS NULL AND password_hash IS NULL AND dianonimkan_pada IS NOT NULL) THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: users belum dianonimkan';
    END IF;
    IF EXISTS (SELECT 1 FROM assessments WHERE id = asesmen) OR EXISTS (SELECT 1 FROM gamifikasi_profiles WHERE user_id = c)
       OR EXISTS (SELECT 1 FROM user_devices WHERE user_id = c) OR EXISTS (SELECT 1 FROM notifikasi WHERE user_id = c) THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: data pribadi masih ada';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM leads WHERE id = lead_c AND nama = 'Akun dihapus' AND no_wa LIKE '628000%'
                      AND no_wa <> '6280009990003' AND sumber = 'assessment_snbp' AND utm_source = 'ig') THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: lead';
    END IF;
    IF EXISTS (SELECT 1 FROM referrals WHERE id = ref_dc AND (referee_device_hash IS NOT NULL OR referee_ip_hash IS NOT NULL)) THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: penanda perangkat masih ada';
    END IF;
    IF s IS DISTINCT FROM (SELECT concat_ws('/', user_id, jumlah, status, tanggal_lunas) FROM payments WHERE id = bayar_c)
       OR NOT EXISTS (SELECT 1 FROM permintaan_refund WHERE user_id = c)
       OR NOT EXISTS (SELECT 1 FROM reward_redemptions WHERE user_id = c AND poin_terpakai = 1)
       OR (SELECT count(*) FROM referral_rewards WHERE referral_id = ref_dc) <> 2 THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: catatan uang atau poin berubah';
    END IF;
    IF (SELECT total_poin FROM gamifikasi_profiles WHERE user_id = d) IS DISTINCT FROM 500 THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: saldo pengajak berubah';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM akun_hapus_log WHERE user_id = c) OR EXISTS (SELECT 1 FROM akun_hapus_log
                    WHERE user_id = c AND (ringkasan::text ILIKE '%uji%' OR ringkasan::text LIKE '%6280009990003%')) THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: log hilang atau memuat data pribadi';
    END IF;

    -- ============ ulang: tidak galat, tidak mengubah apa pun ============
    SELECT md5(u::text) INTO s FROM users u WHERE id = c;
    IF akun_hapus_eksekusi(c)->>'status' <> 'sudah_dianonimkan' OR akun_hapus_pratinjau(c)->>'sudah_dianonimkan' <> 'true'
       OR s <> (SELECT md5(u::text) FROM users u WHERE id = c)
       OR (SELECT count(*) FROM akun_hapus_log WHERE user_id = c) <> 1 THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: eksekusi ulang tidak aman';
    END IF;

    -- ============ pengajak dihapus, yang diajak tetap dapat poin ============
    PERFORM akun_hapus_eksekusi(a);
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, tanggal_lunas, jumlah_sesi_dibeli)
    VALUES (b, 'kelas', gen_random_uuid(), 600000, 600000, 'berhasil', now(), 10) RETURNING id INTO bayar_b;
    r := konversi_referral(bayar_b);
    IF r->>'status' <> 'dikonversi' OR r->>'referrer_id' IS NOT NULL
       OR (SELECT total_poin FROM gamifikasi_profiles WHERE user_id = b) IS DISTINCT FROM 200
       OR EXISTS (SELECT 1 FROM gamifikasi_profiles WHERE user_id = a)
       OR (SELECT string_agg(penerima, ',') FROM referral_rewards WHERE referral_id = ref_ab) IS DISTINCT FROM 'referee' THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: konversi sesudah pengajak dihapus %', r;
    END IF;

    RAISE EXCEPTION USING ERRCODE = 'SIDR2', MESSAGE = 'batalkan DRY-RUN';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $dryrun$;
