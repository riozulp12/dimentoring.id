-- Migration: referral — penukaran poin dan konversi referral atomik.
--
-- Isi:
--   1. Indeks unik referral_rewards(referral_id, penerima) — satu reward per sisi per referral
--   2. tukar_poin(user, reward)   — kunci saldo & stok, potong, catat reward_redemptions
--   3. konversi_referral(payment) — hitung poin dari referral_reward_config, catat, tambah saldo,
--                                   tandai referrals terkonversi. Idempoten; aman dipanggil ulang.
--   4. putuskan_penukaran(id, status) — keputusan Admin; 'gagal' mengembalikan poin atomik, sekali saja
-- Tidak ada data yang diubah/dihapus. Idempotent.
--
-- URUTAN RILIS: (1) db/add_referral_penguatan_verify.sql KUERI 1 (harus 0 baris), (2) migrasi ini,
-- (3) verify KUERI 2 dst, (4) deploy kode. Tanpa migrasi, kode baru: penukaran poin membalas galat dan
-- konversi referral hanya tercatat di log (pembayaran tetap jalan; ulangi lewat verify KUERI 4).
-- Jangan dijalankan ulang SETELAH db/add_referral_poin_mentor.sql (ditolak sendiri di bawah).
-- Pembatalan: db/add_referral_penguatan_rollback.sql.

BEGIN;

-- ============================== MIGRASI ==============================
DO $cek$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'referrals' AND column_name = 'jenis') THEN
        RAISE EXCEPTION 'db/add_referral_poin_mentor.sql sudah terpasang: patch ini akan mengembalikan konversi_referral versi lama.';
    END IF;
END $cek$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_referral_rewards_satu_per_penerima ON referral_rewards(referral_id, penerima);

-- Hasil: {status: ok | reward_tidak_ada | stok_habis | poin_kurang, nama_reward}
CREATE OR REPLACE FUNCTION tukar_poin(p_user_id UUID, p_reward_id UUID) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_saldo INT;
    v_reward reward_catalog%ROWTYPE;
BEGIN
    -- Urutan kunci tetap: profil poin dulu, lalu reward.
    SELECT total_poin INTO v_saldo FROM gamifikasi_profiles WHERE user_id = p_user_id FOR UPDATE;
    SELECT * INTO v_reward FROM reward_catalog WHERE id = p_reward_id FOR UPDATE;
    IF v_reward.id IS NULL THEN
        RETURN jsonb_build_object('status', 'reward_tidak_ada');
    END IF;
    IF v_reward.stok_atau_anggaran_tersisa <= 0 THEN
        RETURN jsonb_build_object('status', 'stok_habis');
    END IF;
    IF v_saldo IS NULL OR v_reward.biaya_poin <= 0 OR v_saldo < v_reward.biaya_poin THEN
        RETURN jsonb_build_object('status', 'poin_kurang');
    END IF;

    UPDATE gamifikasi_profiles SET total_poin = total_poin - v_reward.biaya_poin WHERE user_id = p_user_id;
    UPDATE reward_catalog SET stok_atau_anggaran_tersisa = stok_atau_anggaran_tersisa - 1 WHERE id = p_reward_id;
    INSERT INTO reward_redemptions (user_id, reward_catalog_id, poin_terpakai, status)
    VALUES (p_user_id, p_reward_id, v_reward.biaya_poin, 'diproses');

    RETURN jsonb_build_object('status', 'ok', 'nama_reward', v_reward.nama_reward);
END $$;

-- Keputusan Admin atas penukaran; 'gagal' mengembalikan poin dalam transaksi yang sama, sekali saja.
-- Hasil: {status: ok | sudah_diproses, user_id}
CREATE OR REPLACE FUNCTION putuskan_penukaran(p_redemption_id UUID, p_status TEXT) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tukar reward_redemptions%ROWTYPE;
BEGIN
    IF p_status IS NULL OR p_status NOT IN ('selesai', 'gagal') THEN
        RAISE EXCEPTION 'status penukaran tidak valid: %', p_status;
    END IF;
    SELECT * INTO v_tukar FROM reward_redemptions WHERE id = p_redemption_id FOR UPDATE;
    IF v_tukar.id IS NULL OR v_tukar.status <> 'diproses' THEN
        RETURN jsonb_build_object('status', 'sudah_diproses');
    END IF;

    UPDATE reward_redemptions SET status = p_status::redemption_status WHERE id = v_tukar.id;
    IF p_status = 'gagal' THEN
        -- Penambahan relatif pada baris yang dikunci upsert: tidak menimpa perubahan saldo lain.
        INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_tukar.user_id, v_tukar.poin_terpakai)
        ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
    END IF;

    RETURN jsonb_build_object('status', 'ok', 'user_id', v_tukar.user_id);
END $$;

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

REVOKE ALL ON FUNCTION tukar_poin(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tukar_poin(UUID, UUID) TO service_role;
REVOKE ALL ON FUNCTION konversi_referral(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION konversi_referral(UUID) TO service_role;
REVOKE ALL ON FUNCTION putuskan_penukaran(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION putuskan_penukaran(UUID, TEXT) TO service_role;

-- ============================== VERIFIKASI (di sesi yang sama) ==============================
-- Harapan: 3 baris, security_definer = true, anon = false, service_role = true.
SELECT proname, prosecdef AS security_definer,
       has_function_privilege('anon', oid, 'EXECUTE') AS anon,
       has_function_privilege('service_role', oid, 'EXECUTE') AS service_role
  FROM pg_proc WHERE proname IN ('tukar_poin', 'konversi_referral', 'putuskan_penukaran') ORDER BY proname;

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
