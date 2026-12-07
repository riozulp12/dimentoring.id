-- Pembatalan db/add_referral_anti_curang.sql. Idempotent. Kembalikan juga kodenya.
-- DITOLAK bila sudah ada data perangkat, poin yang ditarik, atau poin yang menunggu tinjauan.
-- Nilai enum 'ditarik' tetap ada (PostgreSQL tidak bisa menghapus nilai enum); tidak berpengaruh.

BEGIN;

DO $cek$
DECLARE
    v_ada BOOLEAN;
BEGIN
    IF to_regclass('public.user_devices') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS (SELECT 1 FROM user_devices)' INTO v_ada;
        IF v_ada THEN
            RAISE EXCEPTION 'Rollback ditolak: tabel user_devices sudah berisi data.';
        END IF;
    END IF;
    IF EXISTS (SELECT 1 FROM referral_rewards WHERE status_pencairan::text = 'ditarik') THEN
        RAISE EXCEPTION 'Rollback ditolak: sudah ada poin referral berstatus ditarik.';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'referrals' AND column_name = 'ditandai_tinjau') THEN
        EXECUTE $q$SELECT EXISTS (SELECT 1 FROM referrals r JOIN referral_rewards rr ON rr.referral_id = r.id
                    WHERE r.ditandai_tinjau AND rr.status_pencairan = 'ditahan')$q$ INTO v_ada;
        IF v_ada THEN
            RAISE EXCEPTION 'Rollback ditolak: masih ada poin referral yang menunggu tinjauan Admin.';
        END IF;
    END IF;
END $cek$;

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
BEGIN
    SELECT * INTO v_bayar FROM payments WHERE id = p_payment_id;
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

    INSERT INTO referral_rewards (referral_id, penerima, jenis_reward, nominal_atau_poin, status_pencairan, sumber)
    VALUES (v_ref.id, 'referrer', 'poin', v_poin_pemberi, 'cair',
            CASE WHEN v_pemberi_mentor THEN 'mentor_bawa_siswa' ELSE 'siswa_diajak' END),
           (v_ref.id, 'referee', 'poin', v_poin_diajak, 'cair', 'diajak');

    INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_ref.referrer_id, v_poin_pemberi)
    ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
    INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_ref.referee_id, v_poin_diajak)
    ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;

    UPDATE referrals SET status = 'terkonversi', tanggal_konversi = now() WHERE id = v_ref.id;

    RETURN jsonb_build_object('status', 'dikonversi', 'referrer_id', v_ref.referrer_id, 'referee_id', v_ref.referee_id,
                              'poin_referrer', v_poin_pemberi, 'poin_referee', v_poin_diajak);
END $$;

REVOKE ALL ON FUNCTION konversi_referral(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION konversi_referral(UUID) TO service_role;

DROP FUNCTION IF EXISTS tarik_poin_refund(UUID);
DROP FUNCTION IF EXISTS putuskan_tinjauan_referral(UUID, TEXT);
DROP FUNCTION IF EXISTS kabari_poin_referral(UUID, TEXT);
ALTER TABLE gamifikasi_profiles DROP CONSTRAINT IF EXISTS gamifikasi_profiles_poin_tidak_minus;
ALTER TABLE referral_rewards DROP COLUMN IF EXISTS payment_id;
ALTER TABLE referral_rewards DROP COLUMN IF EXISTS poin_tak_tertarik;
ALTER TABLE referrals DROP COLUMN IF EXISTS referee_device_hash;
ALTER TABLE referrals DROP COLUMN IF EXISTS referee_ip_hash;
ALTER TABLE referrals DROP COLUMN IF EXISTS ditandai_tinjau;
ALTER TABLE referrals DROP COLUMN IF EXISTS alasan_tinjau;
DROP TABLE IF EXISTS user_devices;
DROP TABLE IF EXISTS user_login_ips;

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
