-- Pengunjung unik harian (Analytics). Perlu db/klik_menu.sql lebih dulu.
-- Aditif dan idempoten: database Preview dan Production SATU, aman dijalankan sebelum kode baru.
-- Bila db/klik_menu.sql dijalankan ULANG, jalankan berkas ini lagi (klik_menu_bersihkan versi lama menghapus).
-- Jalankan di SQL Editor apa adanya (berakhir ROLLBACK = uji coba), lalu ganti baris akhir jadi COMMIT.
-- Verifikasi: db/pengunjung_harian_verify.sql. Pembatalan: db/pengunjung_harian_rollback.sql.

BEGIN;

-- SEMENTARA: sidik harian, dibuang sesudah 1-2 hari. PERMANEN: hanya angka agregat.
CREATE TABLE IF NOT EXISTS pengunjung_sidik_sementara (
    tanggal   DATE    NOT NULL,   -- hari WIB, sama dengan klik_menu_harian
    sidik     TEXT    NOT NULL CHECK (sidik ~ '^[0-9a-f]{64}$'),
    peran     TEXT    NOT NULL CHECK (peran IN ('siswa', 'pengunjung')),
    kunjungan INTEGER NOT NULL CHECK (kunjungan > 0),
    PRIMARY KEY (tanggal, sidik)
);
CREATE TABLE IF NOT EXISTS pengunjung_harian (
    tanggal         DATE    NOT NULL,
    peran           TEXT    NOT NULL CHECK (peran IN ('siswa', 'pengunjung')),
    pengunjung_unik INTEGER NOT NULL DEFAULT 0 CHECK (pengunjung_unik >= 0),
    total_kunjungan INTEGER NOT NULL DEFAULT 0 CHECK (total_kunjungan >= 0),
    kunjungan_1     INTEGER NOT NULL DEFAULT 0 CHECK (kunjungan_1 >= 0),
    kunjungan_2     INTEGER NOT NULL DEFAULT 0 CHECK (kunjungan_2 >= 0),
    kunjungan_3     INTEGER NOT NULL DEFAULT 0 CHECK (kunjungan_3 >= 0),
    kunjungan_4plus INTEGER NOT NULL DEFAULT 0 CHECK (kunjungan_4plus >= 0),
    PRIMARY KEY (tanggal, peran)
);
-- RLS aktif TANPA policy: hanya service_role yang menyentuh tabel.
ALTER TABLE pengunjung_sidik_sementara ENABLE ROW LEVEL SECURITY;
ALTER TABLE pengunjung_harian ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pengunjung_sidik_sementara, pengunjung_harian FROM PUBLIC, anon, authenticated;
GRANT SELECT ON pengunjung_harian, klik_menu_harian TO service_role;

CREATE OR REPLACE FUNCTION pengunjung_bersihkan_sementara()
RETURNS INTEGER LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    WITH hapus AS (
        DELETE FROM pengunjung_sidik_sementara WHERE tanggal < (now() AT TIME ZONE 'Asia/Jakarta')::date - 1 RETURNING 1
    )
    SELECT count(*)::int FROM hapus
$$;

-- Atomik: upsert sidik mengunci barisnya, jadi kiriman bersamaan mendapat urutan 1, 2, 3, ...
-- Peran mengikuti kunjungan pertama sidik itu pada hari tersebut.
CREATE OR REPLACE FUNCTION pengunjung_catat(p_tanggal DATE, p_sidik TEXT, p_peran TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    n INTEGER;
    r TEXT;
    hari_baru INTEGER;
BEGIN
    INSERT INTO pengunjung_sidik_sementara AS s (tanggal, sidik, peran, kunjungan)
    VALUES (p_tanggal, p_sidik, p_peran, 1)
    ON CONFLICT (tanggal, sidik) DO UPDATE SET kunjungan = s.kunjungan + 1
    RETURNING s.kunjungan, s.peran INTO n, r;

    INSERT INTO pengunjung_harian (tanggal, peran) VALUES (p_tanggal, r) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS hari_baru = ROW_COUNT;

    UPDATE pengunjung_harian SET
        pengunjung_unik = pengunjung_unik + (n = 1)::int,
        total_kunjungan = total_kunjungan + 1,
        kunjungan_1     = kunjungan_1 + (n = 1)::int - (n = 2)::int,
        kunjungan_2     = kunjungan_2 + (n = 2)::int - (n = 3)::int,
        kunjungan_3     = kunjungan_3 + (n = 3)::int - (n = 4)::int,
        kunjungan_4plus = kunjungan_4plus + (n = 4)::int
    WHERE tanggal = p_tanggal AND peran = r;

    -- Sekali per hari per peran (saat baris harian baru dibuat): buang sidik lama, tanpa cron.
    IF hari_baru = 1 THEN
        PERFORM pengunjung_bersihkan_sementara();
    END IF;
END $$;

CREATE OR REPLACE FUNCTION pengunjung_bulan()
RETURNS TABLE (bulan TEXT) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT DISTINCT to_char(tanggal, 'YYYY-MM') FROM pengunjung_harian
$$;

CREATE OR REPLACE FUNCTION klik_menu_bulan()
RETURNS TABLE (bulan TEXT) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT DISTINCT to_char(tanggal, 'YYYY-MM') FROM klik_menu_harian
$$;

REVOKE ALL ON FUNCTION pengunjung_bersihkan_sementara(), pengunjung_catat(DATE, TEXT, TEXT), pengunjung_bulan(), klik_menu_bulan() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pengunjung_bersihkan_sementara(), pengunjung_catat(DATE, TEXT, TEXT), pengunjung_bulan(), klik_menu_bulan() TO service_role;

-- Rekap harian klik disimpan PERMANEN atas keputusan Rio: fungsi ini tidak menghapus apa pun.
CREATE OR REPLACE FUNCTION klik_menu_bersihkan()
RETURNS INTEGER LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT 0
$$;

ROLLBACK; -- ganti jadi COMMIT sesudah uji coba bersih
