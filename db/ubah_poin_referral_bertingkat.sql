-- Migration: poin referral siswa bertingkat menurut jumlah sesi yang dibeli yang diajak.
--   pengajak = 500 x min(sesi, 10) / 10, yang diajak = 200 x min(sesi, 10) / 10 (menggantikan persentase nilai bayar).
-- Kolom referral_reward_config persen_* dan poin_minimum/maksimum_* tidak lagi dipakai konversi_referral.
-- Aditif dan idempotent: satu kolom nullable + CREATE OR REPLACE. Baris reward lama TIDAK diubah.
-- Tanda tangan konversi_referral tetap, jadi kode yang sedang tayang (Preview & Production, satu database) tetap jalan.
-- Berlaku begitu di-COMMIT. Jangan jalankan ulang db/add_referral_anti_curang.sql sesudah ini (mengembalikan rumus lama).
--
-- URUTAN: (1) db/test_ubah_poin_referral_bertingkat_DRYRUN.sql, (2) file ini, (3) _verify.sql, (4) deploy kode.
-- Pembatalan: db/ubah_poin_referral_bertingkat_rollback.sql.

BEGIN;

DO $cek$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'referral_rewards' AND column_name = 'payment_id') THEN
        RAISE EXCEPTION 'Jalankan db/add_referral_anti_curang.sql dulu.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'jumlah_sesi_dibeli') THEN
        RAISE EXCEPTION 'Jalankan db/add_sesi_pilihan.sql dulu.';
    END IF;
END $cek$;

ALTER TABLE referral_rewards ADD COLUMN IF NOT EXISTS sesi_dibeli INT;   -- sesi yang dipakai menghitung poin; NULL = baris lama / rekrut mentor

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

REVOKE ALL ON FUNCTION hitung_poin_referral(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hitung_poin_referral(INT) TO service_role;
REVOKE ALL ON FUNCTION konversi_referral(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION konversi_referral(UUID) TO service_role;

-- Harapan: 2 baris, anon = false, service_role = true.
SELECT proname, has_function_privilege('anon', oid, 'EXECUTE') AS anon,
       has_function_privilege('service_role', oid, 'EXECUTE') AS service_role
  FROM pg_proc
 WHERE proname IN ('hitung_poin_referral', 'konversi_referral')
 ORDER BY proname;

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
