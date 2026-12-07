-- Migration: referral — sumber poin dan mentor merekrut mentor.
--
-- Isi:
--   1. referral_reward_config: poin_rekrut_mentor (500), sesi_minimum_rekrut_mentor (10)
--   2. referrals.jenis ('siswa' | 'rekrut_mentor'); referral_rewards.sumber
--   3. Indeks sesi_kelas(mentor_id)
--   4. konversi_referral diganti: hanya pembelian KELAS pertama; mencatat sumber; rumus poin TIDAK berubah
--   5. proses_rekrut_mentor(mentor) — catat poin tertunda; cairkan sekali setelah cukup PERTEMUAN confirmed
--      (unik per kelas+tanggal; sesi_minimum_rekrut_mentor = jumlah pertemuan); ditolak Admin = dibatalkan
-- DATA: referral_rewards lama diisi kolom sumbernya (nominal & saldo tidak diubah).
-- BERLAKU SURUT: referral lama antar-mentor yang masih 'terdaftar' ikut menjadi rekrutan, dan pertemuan
-- confirmed lamanya ikut dihitung (lihat verify KUERI 1). Sesi lama tanpa mentor_id/tanggal tidak terhitung.
-- Idempotent. Prasyarat: db/add_referral_penguatan.sql.
--
-- URUTAN RILIS: (1) verify KUERI 1, (2) migrasi ini, (3) verify KUERI 2 dst, (4) deploy kode.
-- Pembatalan: db/add_referral_poin_mentor_rollback.sql.

BEGIN;

-- ============================== MIGRASI ==============================
DO $cek$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_referral_rewards_satu_per_penerima') THEN
        RAISE EXCEPTION 'Jalankan db/add_referral_penguatan.sql dulu.';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'referrals' AND column_name = 'ditandai_tinjau') THEN
        RAISE EXCEPTION 'db/add_referral_anti_curang.sql sudah terpasang: patch ini akan mengembalikan konversi_referral versi lama.';
    END IF;
END $cek$;

ALTER TABLE referral_reward_config ADD COLUMN IF NOT EXISTS poin_rekrut_mentor INT NOT NULL DEFAULT 500;
ALTER TABLE referral_reward_config ADD COLUMN IF NOT EXISTS sesi_minimum_rekrut_mentor INT NOT NULL DEFAULT 10;
ALTER TABLE referrals ADD COLUMN IF NOT EXISTS jenis TEXT NOT NULL DEFAULT 'siswa';
ALTER TABLE referrals DROP CONSTRAINT IF EXISTS referrals_jenis_valid;
ALTER TABLE referrals ADD CONSTRAINT referrals_jenis_valid CHECK (jenis IN ('siswa', 'rekrut_mentor'));
ALTER TABLE referral_rewards ADD COLUMN IF NOT EXISTS sumber TEXT;
ALTER TABLE referral_rewards DROP CONSTRAINT IF EXISTS referral_rewards_sumber_valid;
ALTER TABLE referral_rewards ADD CONSTRAINT referral_rewards_sumber_valid
    CHECK (sumber IS NULL OR sumber IN ('siswa_diajak', 'mentor_bawa_siswa', 'mentor_direkrut', 'diajak'));
CREATE INDEX IF NOT EXISTS idx_sesi_kelas_mentor ON sesi_kelas(mentor_id);

UPDATE referral_rewards rr
   SET sumber = CASE
           WHEN rr.penerima = 'referee' THEN 'diajak'
           WHEN EXISTS (SELECT 1 FROM user_roles u WHERE u.user_id = r.referrer_id AND u.role_type = 'mentor' AND u.status = 'active')
               THEN 'mentor_bawa_siswa'
           ELSE 'siswa_diajak'
       END
  FROM referrals r
 WHERE r.id = rr.referral_id AND rr.sumber IS NULL;

-- Pengganti versi penguatan: hanya pembelian KELAS pertama, rekrutan mentor dilewati, sumber poin dicatat.
-- Rumus poin tidak berubah (persen & batas dari referral_reward_config).
-- Hasil: {status: dikonversi | bukan_lunas | bukan_kelas | bukan_pertama | rekrut_mentor | tidak_ada, ...}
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

-- Hasil: {status: cair | tertunda | dibatalkan | bukan_rekrut | perekrut_sama | ditahan | tidak_ada, ...}
-- "Sesi confirmed" = dikonfirmasi siswa, atau ditandai mentor dan 24 jam tanpa jawaban (lib/shared/statusSesi.ts).
CREATE OR REPLACE FUNCTION proses_rekrut_mentor(p_mentor_user_id UUID) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ref referrals%ROWTYPE;
    v_cfg referral_reward_config%ROWTYPE;
    v_pertemuan INT;
    v_poin INT;
BEGIN
    SELECT * INTO v_ref FROM referrals
     WHERE referee_id = p_mentor_user_id AND status IN ('terdaftar', 'dalam_proses') FOR UPDATE;
    IF v_ref.id IS NULL THEN
        RETURN jsonb_build_object('status', 'tidak_ada');
    END IF;
    IF v_ref.referrer_id = v_ref.referee_id THEN
        RETURN jsonb_build_object('status', 'perekrut_sama');
    END IF;
    -- Ditolak Admin: poin tertunda dibuang, referral kembali menjadi referral siswa biasa.
    IF v_ref.jenis = 'rekrut_mentor'
       AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = v_ref.referee_id AND role_type = 'mentor' AND status IN ('pending', 'active'))
       AND NOT EXISTS (SELECT 1 FROM referral_rewards WHERE referral_id = v_ref.id AND status_pencairan <> 'tertunda') THEN
        DELETE FROM referral_rewards WHERE referral_id = v_ref.id AND status_pencairan = 'tertunda';
        UPDATE referrals SET jenis = 'siswa', status = 'terdaftar' WHERE id = v_ref.id;
        RETURN jsonb_build_object('status', 'dibatalkan');
    END IF;
    SELECT * INTO v_cfg FROM referral_reward_config WHERE id = 1;
    IF v_cfg.id IS NULL THEN
        RAISE EXCEPTION 'referral_reward_config kosong';
    END IF;

    IF v_ref.jenis <> 'rekrut_mentor' THEN
        IF NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = v_ref.referee_id AND role_type = 'mentor' AND status IN ('pending', 'active'))
           OR NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = v_ref.referrer_id AND role_type = 'mentor' AND status = 'active') THEN
            RETURN jsonb_build_object('status', 'bukan_rekrut');
        END IF;
        UPDATE referrals SET jenis = 'rekrut_mentor', status = 'dalam_proses' WHERE id = v_ref.id;
    END IF;

    INSERT INTO referral_rewards (referral_id, penerima, jenis_reward, nominal_atau_poin, status_pencairan, sumber)
    VALUES (v_ref.id, 'referrer', 'poin', v_cfg.poin_rekrut_mentor, 'tertunda', 'mentor_direkrut')
    ON CONFLICT (referral_id, penerima) DO NOTHING;

    -- Pertemuan unik (kelas, tanggal) mentor ini, bukan baris: satu pertemuan grup punya satu baris per siswa.
    SELECT count(DISTINCT (e.kelas_id, s.tanggal_dilaksanakan)) INTO v_pertemuan
      FROM sesi_kelas s JOIN enrollments e ON e.id = s.enrollment_id
     WHERE s.mentor_id = p_mentor_user_id AND s.dikonfirmasi_mentor AND s.tanggal_dilaksanakan IS NOT NULL
       AND (s.status_siswa = 'dikonfirmasi'
            OR (s.status_siswa = 'belum' AND s.dikonfirmasi_mentor_pada <= now() - interval '24 hours'));
    IF v_pertemuan < v_cfg.sesi_minimum_rekrut_mentor
       OR NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_mentor_user_id AND role_type = 'mentor' AND status = 'active') THEN
        RETURN jsonb_build_object('status', 'tertunda', 'pertemuan', v_pertemuan, 'minimum', v_cfg.sesi_minimum_rekrut_mentor);
    END IF;

    UPDATE referral_rewards SET status_pencairan = 'cair', tanggal = now()
     WHERE referral_id = v_ref.id AND penerima = 'referrer' AND status_pencairan = 'tertunda'
    RETURNING nominal_atau_poin INTO v_poin;
    IF v_poin IS NULL THEN
        RETURN jsonb_build_object('status', 'ditahan');
    END IF;
    INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_ref.referrer_id, v_poin)
    ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
    UPDATE referrals SET status = 'terkonversi', tanggal_konversi = now() WHERE id = v_ref.id;

    RETURN jsonb_build_object('status', 'cair', 'referrer_id', v_ref.referrer_id, 'poin', v_poin);
END $$;

REVOKE ALL ON FUNCTION konversi_referral(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION konversi_referral(UUID) TO service_role;
REVOKE ALL ON FUNCTION proses_rekrut_mentor(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION proses_rekrut_mentor(UUID) TO service_role;

-- ============================== VERIFIKASI (di sesi yang sama) ==============================
-- Harapan: 500, 10, persen 5.00 / 2.00, maksimum 500 / 200.
SELECT poin_rekrut_mentor, sesi_minimum_rekrut_mentor, persen_referrer, poin_maksimum_referrer, persen_referee, poin_maksimum_referee
  FROM referral_reward_config WHERE id = 1;

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
