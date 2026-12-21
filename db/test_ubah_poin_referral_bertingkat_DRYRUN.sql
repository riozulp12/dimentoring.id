-- Skenario uji DRY-RUN untuk db/ubah_poin_referral_bertingkat.sql (poin referral bertingkat).
--
-- CARA: tempel file ini UTUH ke Supabase SQL Editor, jalankan SEKALI. "Success. No rows returned" = LULUS.
--       Galat "DRY-RUN GAGAL: ..." = tidak lulus (tidak ada yang berubah).
--
-- Berdiri sendiri: kolom dan fungsi (salinan persis dari migrasinya), fungsi bantu (pg_temp, berawalan rp_), dan data
-- tiruan dibuat di dalam satu sub-transaksi yang SELALU dibatalkan lewat SIDR2. Boleh dijalankan sebelum atau sesudah
-- migrasi, berulang. Syarat: db/add_referral_anti_curang.sql dan db/add_sesi_pilihan.sql sudah terpasang.

DO $dryrun$
DECLARE
    v_ids UUID[]; v_awal TEXT; s RECORD; t RECORD; r JSONB; f TEXT;
BEGIN
  BEGIN  -- pembungkus: semua di bawah ini dibatalkan
    SELECT array_agg(id) INTO v_ids FROM referral_rewards;
    SELECT md5(coalesce(string_agg(concat_ws('/', id, nominal_atau_poin, status_pencairan, tanggal, sumber), ',' ORDER BY id), ''))
      INTO v_awal FROM referral_rewards;

    -- ============ definisi yang diuji (salinan db/ubah_poin_referral_bertingkat.sql) ============
    EXECUTE $ddl$
ALTER TABLE referral_rewards ADD COLUMN IF NOT EXISTS sesi_dibeli INT;   -- sesi yang dipakai menghitung poin; NULL = baris lama / rekrut mentor
$ddl$;
    EXECUTE $ddl$
CREATE OR REPLACE FUNCTION hitung_poin_referral(p_sesi INT, OUT poin_referrer INT, OUT poin_referee INT)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_sesi IS NULL OR p_sesi < 1 THEN
        RAISE EXCEPTION 'jumlah sesi dibeli tidak valid: %', coalesce(p_sesi::text, 'kosong');
    END IF;
    -- Sama dengan hitungPoinReferral (lib/shared/poinReferral.ts). Kali dulu baru bagi: selalu bulat tepat.
    poin_referrer := 500 * LEAST(p_sesi, 10) / 10;
    poin_referee := 200 * LEAST(p_sesi, 10) / 10;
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
    IF v_alasan <> '' THEN
        v_status := 'ditahan';
    END IF;

    INSERT INTO referral_rewards (referral_id, penerima, jenis_reward, nominal_atau_poin, status_pencairan, sumber, payment_id, sesi_dibeli)
    VALUES (v_ref.id, 'referrer', 'poin', v_poin_pemberi, v_status,
            CASE WHEN v_pemberi_mentor THEN 'mentor_bawa_siswa' ELSE 'siswa_diajak' END, v_bayar.id, v_sesi),
           (v_ref.id, 'referee', 'poin', v_poin_diajak, v_status, 'diajak', v_bayar.id, v_sesi);

    UPDATE referrals
       SET status = 'terkonversi', tanggal_konversi = now(),
           ditandai_tinjau = (v_status = 'ditahan'), alasan_tinjau = NULLIF(v_alasan, '')
     WHERE id = v_ref.id;

    IF v_status = 'ditahan' THEN
        PERFORM kabari_poin_referral(u, 'Poin referral kamu sedang kami periksa. Biasanya selesai dalam beberapa hari.')
           FROM unnest(ARRAY[v_ref.referrer_id, v_ref.referee_id]) AS u;
        RETURN jsonb_build_object('status', 'ditahan', 'referrer_id', v_ref.referrer_id, 'referee_id', v_ref.referee_id);
    END IF;

    INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_ref.referrer_id, v_poin_pemberi)
    ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
    INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_ref.referee_id, v_poin_diajak)
    ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;

    RETURN jsonb_build_object('status', 'dikonversi', 'referrer_id', v_ref.referrer_id, 'referee_id', v_ref.referee_id,
                              'poin_referrer', v_poin_pemberi, 'poin_referee', v_poin_diajak, 'sesi_dibeli', v_sesi);
END $$;
$ddl$;
    EXECUTE $ddl$
REVOKE ALL ON FUNCTION hitung_poin_referral(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hitung_poin_referral(INT) TO service_role;
REVOKE ALL ON FUNCTION konversi_referral(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION konversi_referral(UUID) TO service_role;
$ddl$;

    -- ============ fungsi bantu ============
    EXECUTE $ddl$
CREATE FUNCTION pg_temp.rp_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: % — diharapkan %, dapat %', p_pesan, coalesce(p_harap, '<NULL>'), coalesce(p_dapat, '<NULL>');
    END IF;
END $$;
-- Konfigurasi asli (boleh diubah Admin) tidak boleh ikut menentukan hasil: diisi angka ekstrem, ikut dibatalkan.
CREATE FUNCTION pg_temp.rp_netral() RETURNS VOID LANGUAGE sql AS $$
    UPDATE referral_reward_config
       SET persen_referrer = 99, persen_referee = 99, poin_minimum_referrer = 999, poin_maksimum_referrer = 999,
           poin_minimum_referee = 999, poin_maksimum_referee = 999;
$$;
CREATE FUNCTION pg_temp.rp_akun(p_nama TEXT) RETURNS UUID LANGUAGE sql AS $$
    INSERT INTO users (nama, email)
    VALUES (p_nama, 'dryrun-rp-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid') RETURNING id;
$$;
-- Pengajak, yang diajak, dan satu pembelian kelas lunas. p_dibeli NULL = kelas tanpa sesi pilihan.
CREATE FUNCTION pg_temp.rp_siapkan(p_sesi_kelas INT, p_dibeli INT, p_kembar BOOLEAN DEFAULT false,
                                   OUT a UUID, OUT b UUID, OUT bayar UUID) LANGUAGE plpgsql AS $$
DECLARE v_nama TEXT := 'DRYRUN rp ' || gen_random_uuid(); v_kelas UUID;
BEGIN
    a := pg_temp.rp_akun(v_nama);
    b := pg_temp.rp_akun(CASE WHEN p_kembar THEN v_nama ELSE 'DRYRUN rp ' || gen_random_uuid() END);
    INSERT INTO referrals (referrer_id, referee_id, kode_referral) VALUES (a, b, 'DRYRUNRP');
    INSERT INTO kelas (nama, program_kategori, tingkat_kelas, kapasitas, jumlah_sesi)
    VALUES ('DRYRUN kelas rp', (enum_range(NULL::kelas_program))[1], (enum_range(NULL::tingkat_kelas))[1], 5, p_sesi_kelas)
    RETURNING id INTO v_kelas;
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, tanggal_lunas, jumlah_sesi_dibeli)
    VALUES (b, 'kelas', v_kelas, 5000000, 5000000, 'berhasil', now(), p_dibeli) RETURNING id INTO bayar;
END $$;
CREATE FUNCTION pg_temp.rp_saldo(p UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT coalesce((SELECT total_poin FROM gamifikasi_profiles WHERE user_id = p), 0)::text;
$$;
$ddl$;

    PERFORM pg_temp.rp_netral();

    -- P1: sesi pilihan menentukan poin, batas atas 500 dan 200, sesi tersimpan.
    FOR t IN SELECT * FROM (VALUES (1, 50, 20), (3, 150, 60), (5, 250, 100), (9, 450, 180), (10, 500, 200), (15, 500, 200)) AS v(sesi, x, y) LOOP
        SELECT * INTO s FROM pg_temp.rp_siapkan(10, t.sesi);
        r := konversi_referral(s.bayar);
        PERFORM pg_temp.rp_cek(concat_ws('/', r->>'status', r->>'poin_referrer', r->>'poin_referee'),
            concat_ws('/', 'dikonversi', t.x, t.y), 'P1 ' || t.sesi || ' sesi');
        PERFORM pg_temp.rp_cek(pg_temp.rp_saldo(s.a) || '/' || pg_temp.rp_saldo(s.b), t.x || '/' || t.y, 'P1 saldo');
        PERFORM pg_temp.rp_cek((SELECT string_agg(sesi_dibeli::text, ',') FROM referral_rewards WHERE payment_id = s.bayar),
            t.sesi || ',' || t.sesi, 'P1 sesi tersimpan');
        PERFORM pg_temp.rp_cek(konversi_referral(s.bayar)->>'status', 'tidak_ada', 'P1 dua kali');
    END LOOP;

    -- P2: tanpa sesi pilihan memakai jumlah sesi kelas.
    SELECT * INTO s FROM pg_temp.rp_siapkan(8, NULL);
    r := konversi_referral(s.bayar);
    PERFORM pg_temp.rp_cek(concat_ws('/', r->>'poin_referrer', r->>'poin_referee'), '400/160', 'P2 sesi kelas');

    -- P3: jumlah sesi tidak valid ditolak dan tidak ada yang tertulis.
    SELECT * INTO s FROM pg_temp.rp_siapkan(0, NULL);
    f := 'tidak ditolak';
    BEGIN
        PERFORM konversi_referral(s.bayar);
    EXCEPTION WHEN raise_exception THEN f := SQLERRM;
    END;
    PERFORM pg_temp.rp_cek(f, 'jumlah sesi dibeli tidak valid: 0', 'P3 galat');
    PERFORM pg_temp.rp_cek((SELECT count(*)::text FROM referral_rewards WHERE payment_id = s.bayar), '0', 'P3 tanpa baris');
    PERFORM pg_temp.rp_cek((SELECT status::text FROM referrals WHERE referee_id = s.b), 'terdaftar', 'P3 referral utuh');

    -- P4: poin ditahan (akun mirip) juga bertingkat, lalu disetujui Admin.
    SELECT * INTO s FROM pg_temp.rp_siapkan(10, 3, true);
    PERFORM pg_temp.rp_cek(konversi_referral(s.bayar)->>'status', 'ditahan', 'P4 ditahan');
    PERFORM pg_temp.rp_cek(pg_temp.rp_saldo(s.a), '0', 'P4 belum cair');
    PERFORM putuskan_tinjauan_referral((SELECT id FROM referrals WHERE referee_id = s.b), 'setujui');
    PERFORM pg_temp.rp_cek(pg_temp.rp_saldo(s.a) || '/' || pg_temp.rp_saldo(s.b), '150/60', 'P4 cair');

    -- P5: baris lama tidak berubah; hanya service_role.
    PERFORM pg_temp.rp_cek((SELECT md5(coalesce(string_agg(concat_ws('/', id, nominal_atau_poin, status_pencairan, tanggal, sumber), ',' ORDER BY id), ''))
                             FROM referral_rewards WHERE id = ANY(v_ids)), v_awal, 'P5 baris lama');
    FOREACH f IN ARRAY ARRAY['hitung_poin_referral(int)', 'konversi_referral(uuid)'] LOOP
        PERFORM pg_temp.rp_cek(has_function_privilege('anon', f, 'EXECUTE')::text, 'false', 'P5 anon ' || f);
        PERFORM pg_temp.rp_cek(has_function_privilege('authenticated', f, 'EXECUTE')::text, 'false', 'P5 authenticated ' || f);
        PERFORM pg_temp.rp_cek(has_function_privilege('service_role', f, 'EXECUTE')::text, 'true', 'P5 service_role ' || f);
    END LOOP;

    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $dryrun$;
