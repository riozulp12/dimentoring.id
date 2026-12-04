-- Pembatalan db/add_referral_penguatan.sql. Idempotent.
-- Bila db/add_referral_poin_mentor.sql terpasang, batalkan ITU DULU.
-- Kembalikan juga kodenya ke versi lama: kode baru butuh kedua fungsi ini.
-- Data (referral_rewards, saldo, reward_redemptions) tidak disentuh.

BEGIN;

DROP FUNCTION IF EXISTS tukar_poin(UUID, UUID);
DROP FUNCTION IF EXISTS konversi_referral(UUID);
DROP INDEX IF EXISTS idx_referral_rewards_satu_per_penerima;

-- Harapan: 0 baris.
SELECT proname FROM pg_proc WHERE proname IN ('tukar_poin', 'konversi_referral');

-- Latihan: ROLLBACK. Setelah verifikasi OK, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
