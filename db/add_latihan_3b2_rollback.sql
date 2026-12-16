-- Pembatalan db/add_latihan_3b2.sql. Membuang fungsi penagihan, kolom pengaturan baru, dan payments.tautan_bayar.
-- TIDAK menyentuh db/add_latihan_3b1*.sql (fulfillment, refund, anomali tetap ada) dan tidak mengubah payments yang sudah dibuat.
-- AMAN: menolak berjalan bila masih ada tagihan paket_latihan berstatus 'menunggu' (uang yang sedang berjalan). Tunggu sampai lunas/gagal
-- (atau gagalkan lewat latihan_gagalkan_tagihan) dulu. Tagihan lama yang sudah lunas tetap utuh: snapshot-nya di payments.item_snapshot.

BEGIN;

DO $cek$
BEGIN
    IF EXISTS (SELECT 1 FROM payments WHERE item_type::text = 'paket_latihan' AND status::text = 'menunggu') THEN
        RAISE EXCEPTION 'Ada tagihan paket_latihan berstatus menunggu. Selesaikan/gagalkan dulu sebelum pembatalan.';
    END IF;
END $cek$;

DROP TRIGGER IF EXISTS trg_kode_promo_paket_jaga_cakupan ON kode_promo_paket_produk;
DROP FUNCTION IF EXISTS kode_promo_paket_jaga_cakupan();
DROP FUNCTION IF EXISTS latihan_atur_promo_paket(uuid, uuid, boolean, uuid[]);
DROP FUNCTION IF EXISTS latihan_simpan_pengaturan_bayar(uuid, jsonb);
DROP FUNCTION IF EXISTS latihan_gagalkan_tagihan(uuid, text);
DROP FUNCTION IF EXISTS latihan_catat_tagihan_gateway(uuid, text, text);
DROP FUNCTION IF EXISTS latihan_siapkan_tagihan(uuid, uuid, text, boolean, text);
DROP FUNCTION IF EXISTS latihan_siapkan_tagihan(uuid, uuid, text, boolean);
DROP FUNCTION IF EXISTS latihan_hitung_harga(uuid, text);
DROP FUNCTION IF EXISTS latihan_produk_dimiliki(uuid);
DROP FUNCTION IF EXISTS latihan_sudah_punya(uuid, uuid);

ALTER TABLE payments DROP COLUMN IF EXISTS tautan_bayar;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_maks_tagihan_menunggu_check;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_ambang_metode_murah_check;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_harga_bayar_minimum_check;
ALTER TABLE pengaturan_latihan DROP COLUMN IF EXISTS maks_tagihan_menunggu;
ALTER TABLE pengaturan_latihan DROP COLUMN IF EXISTS batasi_metode_murah;
ALTER TABLE pengaturan_latihan DROP COLUMN IF EXISTS ambang_metode_murah;
ALTER TABLE pengaturan_latihan DROP COLUMN IF EXISTS harga_bayar_minimum;

NOTIFY pgrst, 'reload schema';

ROLLBACK;  -- ganti ke COMMIT setelah yakin
