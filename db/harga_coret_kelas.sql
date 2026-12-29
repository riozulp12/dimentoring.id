-- Harga coret kelas (tampilan pemasaran saja; tidak dipakai pembayaran atau honor).
-- Aditif dan idempoten. Jalankan SEBELUM kode baru tayang (kode membaca kolom ini).
-- Jalankan di SQL Editor apa adanya (berakhir ROLLBACK = uji coba), lalu ganti baris akhir jadi COMMIT.
-- Verifikasi: db/harga_coret_kelas_verify.sql. Pembatalan: db/harga_coret_kelas_rollback.sql.

BEGIN;

ALTER TABLE kelas ADD COLUMN IF NOT EXISTS harga_coret INTEGER;
DO $$ BEGIN
    ALTER TABLE kelas ADD CONSTRAINT kelas_harga_coret_positif CHECK (harga_coret IS NULL OR harga_coret > 0);
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

ROLLBACK; -- ganti jadi COMMIT sesudah uji coba bersih
