-- Migration: Akses Paket Latihan yang DIBELI boleh TANPA BATAS WAKTU (keputusan 9 Des 2026).
--
-- Tambahan atas db/add_latihan_akses.sql (yang SUDAH di Production, tidak diubah). Aditif dan idempoten:
--   1. paket_latihan_produk: berlaku_sampai OPSIONAL. Produk aktif cukup punya harga normal. Bila berlaku_sampai
--      diisi, aturan lama tetap (produk aktif tidak boleh bertanggal akhir lampau, WIB). Penjaga harga TIDAK berubah.
--   2. latihan_akhir_akses: berlaku_sampai NULL -> NULL (tanpa batas; jaminan durasi minimum tidak berlaku).
--      Kolom durasi_minimum_hari tetap ada di database, hanya tidak diisi dari UI.
--   3. latihan_akses: SEMANTIK NULL pada berakhir_pada menurut SUMBER:
--        'bayar'       NULL = tanpa batas waktu (sampai dicabut Admin atau pembayarannya di-refund)
--        'bonus_kelas' NULL = mengikuti kelas (TIDAK berubah; tetap dibatasi 120 hari oleh latihan_akhir_bonus)
--        'admin'       wajib bertanggal (tidak berubah)
--      latihan_akses_berlaku dibuat eksplisit per sumber: NULL pada sumber 'admin' tidak pernah berlaku.
--      Akses tanpa batas + akses bertanggal/bonus yang bertumpuk: akses_latihan_aktif memakai EXISTS, jadi akses
--      tanpa batas tetap berlaku sesudah yang bertanggal/bonus habis. Refund dan pencabutan tetap menghentikannya.
-- Kompatibel mundur: produk/akses yang sudah ada (berlaku_sampai terisi) bekerja persis sama.
-- Prasyarat: db/add_latihan_akses.sql.
--
-- URUTAN RILIS: (1) jalankan migrasi SQL ini DULU di Production (hanya melonggarkan aturan, aman untuk kode lama),
-- (2) baru push kode UI/aplikasi yang tidak lagi meminta tanggal berakhir.
--
-- DRY-RUN sebelum COMMIT (SQL Editor, satu kali eksekusi):
--     BEGIN;
--     <isi file ini TANPA baris BEGIN; dan ROLLBACK;>
--     <isi db/test_latihan_akses_DRYRUN.sql>            -- skenario lama harus tetap lulus
--     <isi db/test_latihan_akses_selamanya_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "LATIHAN AKSES DRY-RUN [v1]: SEMUA SKENARIO LULUS", "[v2] F1..A7c: LULUS",
--   lalu "LATIHAN AKSES SELAMANYA DRY-RUN [v3] S1..S10: LULUS".
-- Lalu jalankan file ini apa adanya (berakhir ROLLBACK = latihan), dan setelah yakin ganti baris terakhir ke COMMIT.
-- Verifikasi sesudah COMMIT: db/add_latihan_akses_selamanya_verify.sql.
-- Pembatalan: db/add_latihan_akses_selamanya_rollback.sql.

BEGIN;

DO $cek$
BEGIN
    IF to_regprocedure('public.latihan_akhir_akses(date,integer,timestamp with time zone)') IS NULL
       OR to_regprocedure('public.latihan_akses_berlaku(uuid)') IS NULL THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_akses.sql dulu.';
    END IF;
END $cek$;

-- ---------------------------------------------------------------- 1. berlaku_sampai opsional
ALTER TABLE paket_latihan_produk DROP CONSTRAINT IF EXISTS paket_latihan_produk_isi_valid;
ALTER TABLE paket_latihan_produk ADD CONSTRAINT paket_latihan_produk_isi_valid CHECK (
    cakupan IN ('subtes', 'semua')
    AND (cakupan = 'subtes') = (subtes_id IS NOT NULL)
    AND tingkat IN ('reguler', 'hots')
    AND (harga_normal IS NULL OR harga_normal > 0)
    AND (harga_diskon IS NULL OR (harga_normal IS NOT NULL AND harga_diskon > 0 AND harga_diskon < harga_normal))
    AND (durasi_minimum_hari IS NULL OR durasi_minimum_hari BETWEEN 1 AND 3650)
    AND (NOT aktif OR harga_normal IS NOT NULL)
);
COMMENT ON COLUMN paket_latihan_produk.berlaku_sampai IS
    'Opsional. NULL = akses yang dibeli tanpa batas waktu. Terisi = akses berakhir di akhir tanggal ini (WIB).';

-- Produk aktif dengan tanggal akhir yang SUDAH lewat ditolak (WIB). Tanpa tanggal = tidak ada yang dicek.
CREATE OR REPLACE FUNCTION paket_latihan_jaga_tanggal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.aktif AND NEW.berlaku_sampai IS NOT NULL
       AND NEW.berlaku_sampai < (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date THEN
        RAISE EXCEPTION 'Tanggal berakhir akses sudah lewat. Ganti tanggalnya, kosongkan, atau simpan produk ini dalam keadaan nonaktif.'
            USING ERRCODE = 'LP002';
    END IF;
    RETURN NEW;
END $$;

-- ---------------------------------------------------------------- 2. akhir akses pembelian
-- NULL = tanpa batas waktu. greatest() mengabaikan NULL: berlaku_sampai NULL dipisah eksplisit, sedangkan durasi
-- minimum NULL tetap diabaikan seperti semula (perilaku produk bertanggal tidak berubah).
CREATE OR REPLACE FUNCTION latihan_akhir_akses(p_berlaku_sampai DATE, p_durasi_minimum_hari INT, p_dibeli_pada TIMESTAMPTZ)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
    SELECT CASE
        WHEN p_berlaku_sampai IS NULL THEN NULL
        ELSE greatest((p_berlaku_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta',
                      p_dibeli_pada + make_interval(days => p_durasi_minimum_hari))
    END;
$$;

-- ---------------------------------------------------------------- 3. semantik NULL per sumber
ALTER TABLE latihan_akses DROP CONSTRAINT IF EXISTS latihan_akses_isi_valid;
ALTER TABLE latihan_akses ADD CONSTRAINT latihan_akses_isi_valid CHECK (
    cakupan IN ('subtes', 'semua')
    AND (cakupan = 'subtes') = (subtes_id IS NOT NULL)
    AND tingkat IN ('reguler', 'hots')
    AND sumber IN ('bayar', 'bonus_kelas', 'admin')
    AND (sumber = 'bayar') = (payment_id IS NOT NULL)
    AND (sumber = 'bonus_kelas') = (enrollment_id IS NOT NULL)
    AND (sumber IN ('bayar', 'bonus_kelas') OR berakhir_pada IS NOT NULL)
    AND (dicabut_pada IS NULL) = (dicabut_alasan IS NULL)
);
COMMENT ON COLUMN latihan_akses.berakhir_pada IS
    'NULL: sumber bayar = tanpa batas waktu; bonus_kelas = mengikuti kelas; admin tidak boleh NULL.';

-- Semua akses yang SAH saat ini milik satu siswa. Per sumber, berakhir_pada NULL berarti:
--   bayar = tanpa batas waktu (berlaku selama pembayarannya berhasil dan belum dicabut)
--   bonus_kelas = mengikuti kelas (akhir dihitung latihan_akhir_bonus; NULL = kelas masih berjalan)
--   admin = tidak pernah berlaku (CHECK mencegahnya ada)
CREATE OR REPLACE FUNCTION latihan_akses_berlaku(p_user_id UUID)
RETURNS TABLE (akses_id UUID, cakupan TEXT, subtes_id UUID, tingkat TEXT, sumber TEXT, berakhir_pada TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT a.id, a.cakupan, a.subtes_id, a.tingkat, a.sumber, h.akhir
    FROM latihan_akses a
    CROSS JOIN LATERAL (
        SELECT CASE WHEN a.sumber = 'bonus_kelas' THEN latihan_akhir_bonus(a.enrollment_id) ELSE a.berakhir_pada END AS akhir
    ) h
    WHERE a.user_id = p_user_id AND a.dicabut_pada IS NULL AND a.mulai_pada <= clock_timestamp()
      AND ((h.akhir IS NULL AND a.sumber IN ('bayar', 'bonus_kelas')) OR h.akhir > clock_timestamp())
      -- bonus_kelas: refund/batal sudah tercermin di latihan_akhir_bonus (-infinity).
      AND (a.sumber <> 'bayar' OR EXISTS (
            SELECT 1 FROM payments p WHERE p.id = a.payment_id AND p.user_id = a.user_id AND p.status = 'berhasil'))
      AND (a.sumber <> 'bonus_kelas' OR EXISTS (
            SELECT 1 FROM enrollments e WHERE e.id = a.enrollment_id AND e.user_id = a.user_id));
$$;

-- ---------------------------------------------------------------- hak eksekusi (tetap tertutup untuk anon/authenticated)
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('paket_latihan_jaga_tanggal', 'latihan_akhir_akses', 'latihan_akses_berlaku')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- Harapan: produk_aktif_tanpa_tanggal boleh >= 0; yang lama (bertanggal) tidak berubah.
SELECT (SELECT count(*) FROM paket_latihan_produk WHERE aktif AND berlaku_sampai IS NULL) AS produk_aktif_tanpa_tanggal,
       (SELECT count(*) FROM latihan_akses WHERE sumber = 'bayar' AND berakhir_pada IS NULL) AS akses_bayar_tanpa_batas;

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah hasilnya sesuai, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
