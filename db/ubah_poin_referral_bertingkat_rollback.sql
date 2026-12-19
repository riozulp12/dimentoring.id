-- Pembatalan db/ubah_poin_referral_bertingkat.sql: konversi_referral kembali ke rumus persentase
-- (db/add_referral_anti_curang.sql). Kolom referral_rewards.sesi_dibeli dan isinya dibiarkan; baris reward tidak diubah.

BEGIN;

CREATE OR REPLACE FUNCTION konversi_referral(p_payment_id UUID) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_bayar payments%ROWTYPE;
    v_ref referrals%ROWTYPE;
    v_cfg referral_reward_config%ROWTYPE;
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

    SELECT * INTO v_cfg FROM referral_reward_config WHERE id = 1;
    IF v_cfg.id IS NULL THEN
        RAISE EXCEPTION 'referral_reward_config kosong';
    END IF;
    v_poin_pemberi := LEAST(GREATEST(
        round(v_bayar.jumlah * (v_cfg.persen_referrer / 100) / (v_cfg.rupiah_per_100_poin / 100)),
        v_cfg.poin_minimum_referrer), v_cfg.poin_maksimum_referrer);
    v_poin_diajak := LEAST(GREATEST(
        round(v_bayar.jumlah * (v_cfg.persen_referee / 100) / (v_cfg.rupiah_per_100_poin / 100)),
        v_cfg.poin_minimum_referee), v_cfg.poin_maksimum_referee);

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

    INSERT INTO referral_rewards (referral_id, penerima, jenis_reward, nominal_atau_poin, status_pencairan, sumber, payment_id)
    VALUES (v_ref.id, 'referrer', 'poin', v_poin_pemberi, v_status,
            CASE WHEN v_pemberi_mentor THEN 'mentor_bawa_siswa' ELSE 'siswa_diajak' END, v_bayar.id),
           (v_ref.id, 'referee', 'poin', v_poin_diajak, v_status, 'diajak', v_bayar.id);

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
                              'poin_referrer', v_poin_pemberi, 'poin_referee', v_poin_diajak);
END $$;

DROP FUNCTION IF EXISTS hitung_poin_referral(INT);

REVOKE ALL ON FUNCTION konversi_referral(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION konversi_referral(UUID) TO service_role;

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
