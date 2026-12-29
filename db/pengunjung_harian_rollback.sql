-- Pembatalan db/pengunjung_harian.sql. MENGHAPUS seluruh rekap pengunjung (rekap klik tetap).
-- Fungsi klik_menu_bersihkan() dikembalikan ke versi 400 hari dari db/klik_menu.sql.
-- Jalankan di SQL Editor apa adanya (berakhir ROLLBACK = uji coba), lalu ganti baris akhir jadi COMMIT.

BEGIN;

DROP FUNCTION IF EXISTS pengunjung_catat(DATE, TEXT, TEXT);
DROP FUNCTION IF EXISTS pengunjung_bersihkan_sementara();
DROP FUNCTION IF EXISTS pengunjung_bulan();
DROP FUNCTION IF EXISTS klik_menu_bulan();
DROP TABLE IF EXISTS pengunjung_sidik_sementara;
DROP TABLE IF EXISTS pengunjung_harian;

CREATE OR REPLACE FUNCTION klik_menu_bersihkan()
RETURNS INTEGER LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    WITH hapus AS (
        DELETE FROM klik_menu_harian WHERE tanggal < (now() AT TIME ZONE 'Asia/Jakarta')::date - 400 RETURNING 1
    )
    SELECT count(*)::int FROM hapus
$$;

ROLLBACK; -- ganti jadi COMMIT sesudah uji coba bersih
