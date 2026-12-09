-- Pembatalan db/add_latihan_akses_selamanya.sql: kembalikan aturan lama (produk aktif WAJIB bertanggal akhir;
-- akses 'bayar' WAJIB bertanggal akhir). Tidak menghapus data. Kembalikan kode aplikasi lebih dulu.
--
-- Pembatalan DITOLAK (galat) bila masih ada data yang melanggar aturan lama: produk aktif tanpa berlaku_sampai
-- atau akses 'bayar' tanpa berakhir_pada. Beri tanggal pada baris itu (atau nonaktifkan/cabut) lalu ulangi.
--
-- Latihan dulu: berakhir ROLLBACK. Setelah yakin, ganti ke COMMIT.

BEGIN;

DO $cek$
BEGIN
    IF EXISTS (SELECT 1 FROM paket_latihan_produk WHERE aktif AND berlaku_sampai IS NULL) THEN
        RAISE EXCEPTION 'Masih ada produk AKTIF tanpa berlaku_sampai. Isi tanggalnya atau nonaktifkan dulu.';
    END IF;
    IF EXISTS (SELECT 1 FROM latihan_akses WHERE sumber = 'bayar' AND berakhir_pada IS NULL) THEN
        RAISE EXCEPTION 'Masih ada akses bayar tanpa batas waktu (berakhir_pada NULL). Beri tanggal berakhir atau cabut dulu.';
    END IF;
END $cek$;

ALTER TABLE paket_latihan_produk DROP CONSTRAINT IF EXISTS paket_latihan_produk_isi_valid;
ALTER TABLE paket_latihan_produk ADD CONSTRAINT paket_latihan_produk_isi_valid CHECK (
    cakupan IN ('subtes', 'semua')
    AND (cakupan = 'subtes') = (subtes_id IS NOT NULL)
    AND tingkat IN ('reguler', 'hots')
    AND (harga_normal IS NULL OR harga_normal > 0)
    AND (harga_diskon IS NULL OR (harga_normal IS NOT NULL AND harga_diskon > 0 AND harga_diskon < harga_normal))
    AND (durasi_minimum_hari IS NULL OR durasi_minimum_hari BETWEEN 1 AND 3650)
    AND (NOT aktif OR (harga_normal IS NOT NULL AND berlaku_sampai IS NOT NULL))
);
COMMENT ON COLUMN paket_latihan_produk.berlaku_sampai IS NULL;

ALTER TABLE latihan_akses DROP CONSTRAINT IF EXISTS latihan_akses_isi_valid;
ALTER TABLE latihan_akses ADD CONSTRAINT latihan_akses_isi_valid CHECK (
    cakupan IN ('subtes', 'semua')
    AND (cakupan = 'subtes') = (subtes_id IS NOT NULL)
    AND tingkat IN ('reguler', 'hots')
    AND sumber IN ('bayar', 'bonus_kelas', 'admin')
    AND (sumber = 'bayar') = (payment_id IS NOT NULL)
    AND (sumber = 'bonus_kelas') = (enrollment_id IS NOT NULL)
    AND (sumber = 'bonus_kelas' OR berakhir_pada IS NOT NULL)
    AND (dicabut_pada IS NULL) = (dicabut_alasan IS NULL)
);
COMMENT ON COLUMN latihan_akses.berakhir_pada IS NULL;

CREATE OR REPLACE FUNCTION paket_latihan_jaga_tanggal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.aktif AND NEW.berlaku_sampai < (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date THEN
        RAISE EXCEPTION 'Tanggal berakhir akses sudah lewat. Ganti tanggalnya, atau simpan produk ini dalam keadaan nonaktif.'
            USING ERRCODE = 'LP002';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION latihan_akhir_akses(p_berlaku_sampai DATE, p_durasi_minimum_hari INT, p_dibeli_pada TIMESTAMPTZ)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
    SELECT greatest((p_berlaku_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta',
                    p_dibeli_pada + make_interval(days => p_durasi_minimum_hari));
$$;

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
      AND (h.akhir IS NULL OR h.akhir > clock_timestamp())
      -- bonus_kelas: refund/batal sudah tercermin di latihan_akhir_bonus (-infinity).
      AND (a.sumber <> 'bayar' OR EXISTS (
            SELECT 1 FROM payments p WHERE p.id = a.payment_id AND p.user_id = a.user_id AND p.status = 'berhasil'))
      AND (a.sumber <> 'bonus_kelas' OR EXISTS (
            SELECT 1 FROM enrollments e WHERE e.id = a.enrollment_id AND e.user_id = a.user_id));
$$;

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

ROLLBACK;
