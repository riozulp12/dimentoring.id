-- Pembatalan db/add_referral_poin_mentor.sql. Idempotent. Kembalikan juga kodenya ke commit penguatan.
-- konversi_referral kembali ke versi db/add_referral_penguatan.sql.
-- DATA: poin mentor yang masih TERTUNDA dihapus (referral-nya tetap 'dalam_proses', jadi tercatat lagi bila
-- migrasi dipasang ulang). Poin yang sudah cair dan saldo TIDAK ditarik.

BEGIN;

DO $hapus$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'referrals' AND column_name = 'ditandai_tinjau') THEN
        RAISE EXCEPTION 'db/add_referral_anti_curang.sql sudah terpasang: batalkan dulu db/add_referral_anti_curang_rollback.sql.';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'referral_rewards' AND column_name = 'sumber') THEN
        EXECUTE $q$DELETE FROM referral_rewards WHERE sumber = 'mentor_direkrut' AND status_pencairan = 'tertunda'$q$;
    END IF;
END $hapus$;

DROP FUNCTION IF EXISTS proses_rekrut_mentor(UUID);

-- Hasil: {status: dikonversi | bukan_lunas | bukan_pertama | tidak_ada, referrer_id, referee_id, ...}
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
BEGIN
    SELECT * INTO v_bayar FROM payments WHERE id = p_payment_id;
    IF v_bayar.id IS NULL OR v_bayar.status <> 'berhasil' THEN
        RETURN jsonb_build_object('status', 'bukan_lunas');
    END IF;

    -- Kunci baris referral: pemanggil kedua menunggu, lalu tidak lagi menemukan 'terdaftar'.
    SELECT * INTO v_ref FROM referrals WHERE referee_id = v_bayar.user_id AND status = 'terdaftar' FOR UPDATE;
    IF v_ref.id IS NULL THEN
        RETURN jsonb_build_object('status', 'tidak_ada');
    END IF;

    -- "Pertama" = tidak ada pembayaran sukses yang lebih awal, jadi pengulangan belakangan tetap sah.
    IF EXISTS (
        SELECT 1 FROM payments p
         WHERE p.user_id = v_bayar.user_id AND p.status = 'berhasil' AND p.id <> v_bayar.id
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

    INSERT INTO referral_rewards (referral_id, penerima, jenis_reward, nominal_atau_poin, status_pencairan)
    VALUES (v_ref.id, 'referrer', 'poin', v_poin_pemberi, 'cair'),
           (v_ref.id, 'referee', 'poin', v_poin_diajak, 'cair');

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

DROP INDEX IF EXISTS idx_sesi_kelas_mentor;
ALTER TABLE referral_rewards DROP CONSTRAINT IF EXISTS referral_rewards_sumber_valid;
ALTER TABLE referral_rewards DROP COLUMN IF EXISTS sumber;
ALTER TABLE referrals DROP CONSTRAINT IF EXISTS referrals_jenis_valid;
ALTER TABLE referrals DROP COLUMN IF EXISTS jenis;
ALTER TABLE referral_reward_config DROP COLUMN IF EXISTS poin_rekrut_mentor;
ALTER TABLE referral_reward_config DROP COLUMN IF EXISTS sesi_minimum_rekrut_mentor;

-- Harapan: 1 baris (konversi_referral saja).
SELECT proname FROM pg_proc WHERE proname IN ('konversi_referral', 'proses_rekrut_mentor');

-- Latihan: ROLLBACK. Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
