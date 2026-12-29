-- Klik menu (Analytics): penghitung harian agregat. TANPA user id, IP, user agent, atau isi jawaban.
-- Aditif dan idempoten: database Preview dan Production SATU, aman dijalankan sebelum kode baru.
-- Tidak memakai tabel sementara. Baris tua dibuang MANUAL: SELECT klik_menu_bersihkan();
-- Jalankan di SQL Editor apa adanya (berakhir ROLLBACK = uji coba), lalu ganti baris akhir jadi COMMIT.
-- Verifikasi: db/klik_menu_verify.sql. Pembatalan: db/klik_menu_rollback.sql.

BEGIN;

CREATE TABLE IF NOT EXISTS klik_menu_harian (
    tanggal  DATE    NOT NULL,   -- hari WIB
    menu_key TEXT    NOT NULL CHECK (menu_key ~ '^[a-z0-9_.-]{1,80}$'),
    peran    TEXT    NOT NULL CHECK (peran IN ('siswa', 'pengunjung')),
    jumlah   INTEGER NOT NULL CHECK (jumlah > 0),
    PRIMARY KEY (tanggal, menu_key, peran)
);
-- RLS aktif TANPA policy: hanya service_role (lewat fungsi di bawah) yang menyentuh tabel.
ALTER TABLE klik_menu_harian ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON klik_menu_harian FROM PUBLIC, anon, authenticated;

-- p_klik: {"<menu_key>": <jumlah 1..5>, ...}; daftar putih kunci ada di aplikasi.
CREATE OR REPLACE FUNCTION klik_menu_tambah(p_peran TEXT, p_klik JSONB)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    INSERT INTO klik_menu_harian AS k (tanggal, menu_key, peran, jumlah)
    SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date, e.key, p_peran, LEAST(e.value::int, 5)
    FROM jsonb_each_text(p_klik) AS e
    WHERE e.key ~ '^[a-z0-9_.-]{1,80}$' AND e.value ~ '^[1-9][0-9]{0,3}$'
    ORDER BY e.key
    LIMIT 30
    ON CONFLICT (tanggal, menu_key, peran) DO UPDATE SET jumlah = k.jumlah + EXCLUDED.jumlah
$$;

-- Jumlah per kunci dan peran untuk p_hari hari terakhir (termasuk hari ini).
CREATE OR REPLACE FUNCTION klik_menu_rekap(p_hari INT)
RETURNS TABLE (menu_key TEXT, peran TEXT, jumlah BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT k.menu_key, k.peran, sum(k.jumlah)::bigint
    FROM klik_menu_harian k
    WHERE k.tanggal > (now() AT TIME ZONE 'Asia/Jakarta')::date - p_hari
    GROUP BY k.menu_key, k.peran
$$;

-- Retensi 400 hari. Tidak dijadwalkan; jalankan manual atau lewat cron nanti.
CREATE OR REPLACE FUNCTION klik_menu_bersihkan()
RETURNS INTEGER LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    WITH hapus AS (
        DELETE FROM klik_menu_harian WHERE tanggal < (now() AT TIME ZONE 'Asia/Jakarta')::date - 400 RETURNING 1
    )
    SELECT count(*)::int FROM hapus
$$;

REVOKE ALL ON FUNCTION klik_menu_tambah(TEXT, JSONB), klik_menu_rekap(INT), klik_menu_bersihkan() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION klik_menu_tambah(TEXT, JSONB), klik_menu_rekap(INT), klik_menu_bersihkan() TO service_role;

ROLLBACK; -- ganti jadi COMMIT sesudah uji coba bersih
