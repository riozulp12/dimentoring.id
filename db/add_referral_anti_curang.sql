-- Migration: referral — akun ganda, tinjauan Admin, dan penarikan poin saat refund.
--
-- Isi:
--   1. Tabel user_devices & user_login_ips (hanya HMAC), kolom jejak/tinjauan di referrals
--   2. referral_rewards.payment_id (diisi surut) & poin_tak_tertarik; status pencairan 'ditarik'
--   3. konversi_referral diganti: nama/HP/jaringan mirip -> poin 'ditahan' (rumus poin TIDAK berubah)
--   4. putuskan_tinjauan_referral(referral, 'setujui'|'tolak') dan tarik_poin_refund(payment)
--   5. CHECK total_poin >= 0 — hanya bila tidak ada baris minus (bila ada: NOTICE, CHECK dilewati)
-- Idempotent. Tidak menghapus data.
--
-- URUTAN RILIS: (1) migrasi ini, (2) db/add_referral_anti_curang_verify.sql, (3) deploy kode.
-- Kode baru tanpa migrasi: pendaftaran berkode referral gagal mencatat referral.
-- REFUND: belum ada jalur refund di aplikasi. Setelah payments.status menjadi 'refunded', jalankan
--   SELECT tarik_poin_refund('<payment_id>');
-- Pembatalan: db/add_referral_anti_curang_rollback.sql.

BEGIN;

DO $cek$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'referrals' AND column_name = 'jenis') THEN
        RAISE EXCEPTION 'Jalankan db/add_referral_poin_mentor.sql dulu.';
    END IF;
END $cek$;

-- Nilai enum baru belum boleh DIPAKAI di transaksi ini (hanya di dalam badan fungsi).
ALTER TYPE reward_pencairan_status ADD VALUE IF NOT EXISTS 'ditarik';

CREATE TABLE IF NOT EXISTS user_devices (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_hash TEXT NOT NULL,           -- HMAC dari cookie dm_dev; nilai mentah tidak disimpan
    pertama_terlihat TIMESTAMPTZ NOT NULL DEFAULT now(),
    terakhir_terlihat TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, device_hash)
);
CREATE TABLE IF NOT EXISTS user_login_ips (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ip_hash TEXT NOT NULL,               -- HMAC IP (hashIp); IP mentah tidak disimpan
    pertama_terlihat TIMESTAMPTZ NOT NULL DEFAULT now(),
    terakhir_terlihat TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, ip_hash)
);
ALTER TABLE user_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_login_ips ENABLE ROW LEVEL SECURITY;

ALTER TABLE referrals ADD COLUMN IF NOT EXISTS referee_device_hash TEXT;
ALTER TABLE referrals ADD COLUMN IF NOT EXISTS referee_ip_hash TEXT;
ALTER TABLE referrals ADD COLUMN IF NOT EXISTS ditandai_tinjau BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE referrals ADD COLUMN IF NOT EXISTS alasan_tinjau TEXT;
ALTER TABLE referral_rewards ADD COLUMN IF NOT EXISTS payment_id UUID REFERENCES payments(id) ON DELETE SET NULL;
ALTER TABLE referral_rewards ADD COLUMN IF NOT EXISTS poin_tak_tertarik INT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_referral_rewards_payment ON referral_rewards(payment_id);

-- Reward siswa lama: pembayaran pemicunya = pembelian kelas lunas paling awal sebelum konversi.
UPDATE referral_rewards rr
   SET payment_id = (
           SELECT p.id FROM payments p
            WHERE p.user_id = r.referee_id AND p.item_type = 'kelas' AND p.status IN ('berhasil', 'refunded')
              AND COALESCE(p.tanggal_lunas, p.dibuat_pada) <= r.tanggal_konversi
            ORDER BY COALESCE(p.tanggal_lunas, p.dibuat_pada), p.id
            LIMIT 1)
  FROM referrals r
 WHERE r.id = rr.referral_id AND rr.payment_id IS NULL AND r.jenis = 'siswa' AND r.tanggal_konversi IS NOT NULL;

DO $poin$
BEGIN
    IF EXISTS (SELECT 1 FROM gamifikasi_profiles WHERE total_poin < 0) THEN
        RAISE NOTICE 'ADA SALDO MINUS: CHECK total_poin >= 0 TIDAK ditambahkan. Lihat verify KUERI 1.';
    ELSIF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gamifikasi_profiles_poin_tidak_minus') THEN
        ALTER TABLE gamifikasi_profiles ADD CONSTRAINT gamifikasi_profiles_poin_tidak_minus CHECK (total_poin >= 0);
    END IF;
END $poin$;

-- Satu pintu notifikasi poin referral; dipanggil dari fungsi di bawah (satu transaksi, satu kali per kejadian).
CREATE OR REPLACE FUNCTION kabari_poin_referral(p_user_id UUID, p_pesan TEXT) RETURNS VOID
LANGUAGE sql
SET search_path = public, pg_temp
AS $$
    INSERT INTO notifikasi (user_id, tipe, judul, pesan, link_tujuan)
    VALUES (p_user_id, 'sistem', 'Poin referral', p_pesan,
            CASE WHEN EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_user_id AND role_type = 'mentor' AND status = 'active')
                 THEN '/honor' ELSE '/referral' END);
$$;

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

-- Keputusan Admin atas poin yang ditahan.
-- Hasil: {status: ok | sudah_diputuskan | sudah_dikembalikan, referrer_id, referee_id}
CREATE OR REPLACE FUNCTION putuskan_tinjauan_referral(p_referral_id UUID, p_keputusan TEXT) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ref referrals%ROWTYPE;
    v_reward RECORD;
    v_pesan TEXT;
BEGIN
    IF p_keputusan IS NULL OR p_keputusan NOT IN ('setujui', 'tolak') THEN
        RAISE EXCEPTION 'keputusan tinjauan tidak valid: %', p_keputusan;
    END IF;
    SELECT * INTO v_ref FROM referrals WHERE id = p_referral_id FOR UPDATE;
    IF v_ref.id IS NULL OR NOT v_ref.ditandai_tinjau THEN
        RETURN jsonb_build_object('status', 'sudah_diputuskan');
    END IF;
    PERFORM 1 FROM payments p JOIN referral_rewards rr ON rr.payment_id = p.id
      WHERE rr.referral_id = v_ref.id FOR SHARE OF p;
    IF NOT EXISTS (SELECT 1 FROM referral_rewards WHERE referral_id = v_ref.id AND status_pencairan = 'ditahan') THEN
        RETURN jsonb_build_object('status', 'sudah_diputuskan');
    END IF;

    IF p_keputusan = 'setujui' THEN
        IF EXISTS (SELECT 1 FROM referral_rewards rr JOIN payments p ON p.id = rr.payment_id
                    WHERE rr.referral_id = v_ref.id AND p.status = 'refunded') THEN
            RETURN jsonb_build_object('status', 'sudah_dikembalikan');
        END IF;
        FOR v_reward IN
            UPDATE referral_rewards SET status_pencairan = 'cair', tanggal = now()
             WHERE referral_id = v_ref.id AND status_pencairan = 'ditahan'
            RETURNING penerima, nominal_atau_poin::INT AS poin
        LOOP
            INSERT INTO gamifikasi_profiles (user_id, total_poin)
            VALUES (CASE WHEN v_reward.penerima = 'referee' THEN v_ref.referee_id ELSE v_ref.referrer_id END, v_reward.poin)
            ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
        END LOOP;
        v_pesan := 'Poin referral kamu sudah aktif.';
    ELSE
        DELETE FROM referral_rewards WHERE referral_id = v_ref.id AND status_pencairan = 'ditahan';
        UPDATE referrals SET status = 'tidak_valid', tanggal_konversi = NULL WHERE id = v_ref.id;
        v_pesan := 'Poin referral ini tidak bisa kami berikan.';
    END IF;

    PERFORM kabari_poin_referral(u, v_pesan) FROM unnest(ARRAY[v_ref.referrer_id, v_ref.referee_id]) AS u;
    RETURN jsonb_build_object('status', 'ok', 'referrer_id', v_ref.referrer_id, 'referee_id', v_ref.referee_id);
END $$;

-- Tarik poin referral dari satu pembayaran yang SUDAH berstatus refunded. Saldo tidak pernah di bawah 0;
-- sisa yang tidak bisa ditarik dicatat di poin_tak_tertarik. Aman dipanggil ulang.
-- Hasil: {status: ok | tidak_ada | bukan_refund, user_ids}
CREATE OR REPLACE FUNCTION tarik_poin_refund(p_payment_id UUID) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_bayar payments%ROWTYPE;
    v_kelas TEXT;
    v_reward RECORD;
    v_saldo INT;
    v_sisa INT;
    v_users UUID[] := '{}';
BEGIN
    SELECT * INTO v_bayar FROM payments WHERE id = p_payment_id FOR UPDATE;
    IF v_bayar.id IS NULL OR v_bayar.status <> 'refunded' THEN
        RETURN jsonb_build_object('status', 'bukan_refund');
    END IF;
    SELECT nama INTO v_kelas FROM kelas WHERE id = v_bayar.item_id;

    -- Urut per pengguna supaya dua refund serentak mengunci profil poin dengan urutan yang sama.
    FOR v_reward IN
        SELECT rr.id, rr.status_pencairan AS status_lama, rr.nominal_atau_poin::INT AS poin,
               CASE WHEN rr.penerima = 'referee' THEN r.referee_id ELSE r.referrer_id END AS user_id
          FROM referral_rewards rr JOIN referrals r ON r.id = rr.referral_id
         WHERE rr.payment_id = v_bayar.id AND rr.status_pencairan <> 'ditarik'
         ORDER BY 4
           FOR UPDATE OF rr
    LOOP
        v_sisa := 0;
        IF v_reward.status_lama = 'cair' THEN
            v_saldo := NULL;
            SELECT total_poin INTO v_saldo FROM gamifikasi_profiles WHERE user_id = v_reward.user_id FOR UPDATE;
            v_sisa := v_reward.poin - LEAST(GREATEST(COALESCE(v_saldo, 0), 0), v_reward.poin);
            UPDATE gamifikasi_profiles SET total_poin = GREATEST(total_poin - v_reward.poin, 0)
             WHERE user_id = v_reward.user_id;
            -- Level turunan dari total_poin (sama dengan lib/gamifikasi/hitungLevel.ts).
            UPDATE gamifikasi_profiles g
               SET level = COALESCE((SELECT t.nama_level FROM gamifikasi_level_tier t
                                      WHERE t.poin_minimum <= g.total_poin ORDER BY t.poin_minimum DESC LIMIT 1), g.level)
             WHERE g.user_id = v_reward.user_id;
        END IF;
        UPDATE referral_rewards SET status_pencairan = 'ditarik', poin_tak_tertarik = v_sisa WHERE id = v_reward.id;
        PERFORM kabari_poin_referral(v_reward.user_id,
            'Pembelian ' || COALESCE(v_kelas, 'kelas') || ' dikembalikan, jadi poin referral dari pembelian itu ikut ditarik.'
            || CASE WHEN v_sisa > 0
                    THEN ' Sebagian poinnya sudah kamu pakai, jadi yang ditarik hanya sisa poin yang ada. Saldo poinmu sekarang 0.'
                    ELSE '' END);
        v_users := v_users || v_reward.user_id;
    END LOOP;

    IF cardinality(v_users) = 0 THEN
        RETURN jsonb_build_object('status', 'tidak_ada');
    END IF;
    RETURN jsonb_build_object('status', 'ok', 'user_ids', to_jsonb(v_users));
END $$;

REVOKE ALL ON FUNCTION kabari_poin_referral(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION kabari_poin_referral(UUID, TEXT) TO service_role;
REVOKE ALL ON FUNCTION konversi_referral(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION konversi_referral(UUID) TO service_role;
REVOKE ALL ON FUNCTION putuskan_tinjauan_referral(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION putuskan_tinjauan_referral(UUID, TEXT) TO service_role;
REVOKE ALL ON FUNCTION tarik_poin_refund(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tarik_poin_refund(UUID) TO service_role;

-- Verifikasi di sesi yang sama. Harapan: 4 baris, anon = false, service_role = true.
SELECT proname, prosecdef AS security_definer,
       has_function_privilege('anon', oid, 'EXECUTE') AS anon,
       has_function_privilege('service_role', oid, 'EXECUTE') AS service_role
  FROM pg_proc
 WHERE proname IN ('kabari_poin_referral', 'konversi_referral', 'putuskan_tinjauan_referral', 'tarik_poin_refund')
 ORDER BY proname;

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
