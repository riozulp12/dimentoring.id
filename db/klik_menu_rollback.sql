-- Pembatalan db/klik_menu.sql. MENGHAPUS seluruh hitungan klik.
-- Jalankan di SQL Editor apa adanya (berakhir ROLLBACK = uji coba), lalu ganti baris akhir jadi COMMIT.

BEGIN;

DROP FUNCTION IF EXISTS klik_menu_tambah(TEXT, JSONB);
DROP FUNCTION IF EXISTS klik_menu_rekap(INT);
DROP FUNCTION IF EXISTS klik_menu_bersihkan();
DROP TABLE IF EXISTS klik_menu_harian;

ROLLBACK; -- ganti jadi COMMIT sesudah uji coba bersih
