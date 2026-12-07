-- Pembatalan db/add_referral_penguatan.sql. Idempotent.
-- Bila db/add_referral_poin_mentor.sql terpasang, batalkan ITU DULU (ditolak sendiri di bawah).
-- Kembalikan juga kodenya ke versi lama: kode baru butuh ketiga fungsi ini.
-- Data (referral_rewards, saldo, reward_redemptions) tidak disentuh.

BEGIN;

DO $cek$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'referrals' AND column_name = 'jenis') THEN
        RAISE EXCEPTION 'Patch poin mentor masih terpasang: jalankan db/add_referral_poin_mentor_rollback.sql dahulu, baru rollback penguatan ini.';
    END IF;
END $cek$;

DROP FUNCTION IF EXISTS tukar_poin(UUID, UUID);
DROP FUNCTION IF EXISTS konversi_referral(UUID);
DROP FUNCTION IF EXISTS putuskan_penukaran(UUID, TEXT);
DROP INDEX IF EXISTS idx_referral_rewards_satu_per_penerima;

-- Harapan: 0 baris.
SELECT proname FROM pg_proc WHERE proname IN ('tukar_poin', 'konversi_referral', 'putuskan_penukaran');

-- Latihan: ROLLBACK. Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
