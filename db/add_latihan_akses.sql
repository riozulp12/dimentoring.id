-- Migration: Akses Paket Latihan (produk, hak akses, pengaturan, log) + latihan berbayar di latihan_mulai.
--
-- Isi:
--   1. Tabel paket_latihan_produk, latihan_akses, pengaturan_latihan, pengaturan_latihan_subtes,
--      log_paket_latihan (RLS aktif tanpa policy; anon/authenticated tidak punya hak).
--   2. latihan_sesi.sumber_akses ('gratis' bawaan); kuota gratis hanya menghitung sesi 'gratis'.
--   3. latihan_mulai (parameter baru p_tingkat TEXT DEFAULT NULL; versi 6 parameter DIHAPUS) dan
--      latihan_klaim_anon diganti.
--   4. Penjaga harga (trigger) dan RPC admin; semua perubahan tercatat di log_paket_latihan.
--   5. Seed produk reguler (per subtes + semua) dalam keadaan NONAKTIF tanpa harga.
-- Bonus kelas terikat pada RANGKAIAN kelas (pendaftaran pemicu + penerusnya; penerus sah hanya bila kelas lama keluar
-- karena pindah_kelas/pindah_mode dan pendaftaran baru dibuat paling lambat 30 hari sesudah tanggal_keluar-nya).
-- Kelas yang dibeli terpisah = rangkaian sendiri; refund kelas MANA PUN di dalam rangkaian mencabut bonusnya; batas
-- 120 hari dihitung dari pendaftaran pertama rangkaian; satu rangkaian = satu baris bonus. Baris pengaturan_latihan
-- yang hilang jatuh ke nilai bawaan 7 sesi / 30 hari (tetap dibatasi 120 hari), bukan bonus tanpa batas.
-- Kompatibel mundur: kode lama (tanpa p_tingkat) tetap jalan, dan tanpa akses perilakunya sama persis.
-- Prasyarat: db/add_latihan_siswa.sql lalu db/add_latihan_pemilihan.sql. Idempotent.
--
-- DRY-RUN sebelum COMMIT (SQL Editor, satu kali eksekusi):
--     BEGIN;
--     <isi file ini TANPA baris BEGIN; dan ROLLBACK;>
--     <isi db/test_latihan_siswa_DRYRUN.sql>
--     <isi db/test_latihan_akses_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "LATIHAN SISWA DRY-RUN [v1]: SEMUA SKENARIO LULUS" dan
--   "LATIHAN AKSES DRY-RUN [v1]: SEMUA SKENARIO LULUS".
--   Lalu satu NOTICE "LATIHAN AKSES DRY-RUN [v2] <kode>: LULUS" per skenario bonus kelas (F1-F7, A1-A9).
-- Verifikasi sesudah COMMIT: db/add_latihan_akses_verify.sql.
-- Pembatalan: db/add_latihan_akses_rollback.sql.

BEGIN;

-- ============================== MIGRASI ==============================
DO $cek$
BEGIN
    IF to_regprocedure('public.latihan_mulai(text,uuid,uuid,integer,integer,jsonb)') IS NULL
       AND to_regprocedure('public.latihan_mulai(text,uuid,uuid,integer,integer,jsonb,text)') IS NULL THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_pemilihan.sql dulu.';
    END IF;
END $cek$;

-- ---------------------------------------------------------------- tabel
CREATE TABLE IF NOT EXISTS paket_latihan_produk (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama TEXT NOT NULL,
    cakupan TEXT NOT NULL,                        -- 'subtes' | 'semua'
    subtes_id UUID REFERENCES subtes(id),
    tingkat TEXT NOT NULL DEFAULT 'reguler',      -- 'reguler' | 'hots'
    harga_normal INTEGER,                         -- rupiah; NULL = belum diisi
    harga_diskon INTEGER,
    berlaku_sampai DATE,                          -- akses berakhir di akhir tanggal ini (WIB)
    dijual_sampai DATE,
    durasi_minimum_hari INTEGER,                  -- jaminan minimal N hari sejak beli
    aktif BOOLEAN NOT NULL DEFAULT false,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    diubah_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT paket_latihan_produk_isi_valid CHECK (
        cakupan IN ('subtes', 'semua')
        AND (cakupan = 'subtes') = (subtes_id IS NOT NULL)
        AND tingkat IN ('reguler', 'hots')
        AND (harga_normal IS NULL OR harga_normal > 0)
        AND (harga_diskon IS NULL OR (harga_normal IS NOT NULL AND harga_diskon > 0 AND harga_diskon < harga_normal))
        AND (durasi_minimum_hari IS NULL OR durasi_minimum_hari BETWEEN 1 AND 3650)
        AND (NOT aktif OR (harga_normal IS NOT NULL AND berlaku_sampai IS NOT NULL))
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_paket_latihan_aktif_subtes
    ON paket_latihan_produk (subtes_id, tingkat) WHERE aktif AND cakupan = 'subtes';
CREATE UNIQUE INDEX IF NOT EXISTS uq_paket_latihan_aktif_semua
    ON paket_latihan_produk (tingkat) WHERE aktif AND cakupan = 'semua';

CREATE TABLE IF NOT EXISTS latihan_akses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    produk_id UUID REFERENCES paket_latihan_produk(id),
    cakupan TEXT NOT NULL,
    subtes_id UUID REFERENCES subtes(id),         -- NULL = semua subtes
    tingkat TEXT NOT NULL DEFAULT 'reguler',
    sumber TEXT NOT NULL,                         -- 'bayar' | 'bonus_kelas' | 'admin'
    payment_id UUID UNIQUE REFERENCES payments(id),
    enrollment_id UUID REFERENCES enrollments(id) ON DELETE CASCADE,
    mulai_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    berakhir_pada TIMESTAMPTZ,                    -- NULL hanya untuk bonus kelas (mengikuti kelasnya)
    dicabut_pada TIMESTAMPTZ,
    dicabut_alasan TEXT,
    dibuat_oleh UUID REFERENCES users(id) ON DELETE SET NULL,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT latihan_akses_isi_valid CHECK (
        cakupan IN ('subtes', 'semua')
        AND (cakupan = 'subtes') = (subtes_id IS NOT NULL)
        AND tingkat IN ('reguler', 'hots')
        AND sumber IN ('bayar', 'bonus_kelas', 'admin')
        AND (sumber = 'bayar') = (payment_id IS NOT NULL)
        AND (sumber = 'bonus_kelas') = (enrollment_id IS NOT NULL)
        AND (sumber = 'bonus_kelas' OR berakhir_pada IS NOT NULL)
        AND (dicabut_pada IS NULL) = (dicabut_alasan IS NULL)
    )
);
CREATE INDEX IF NOT EXISTS idx_latihan_akses_user ON latihan_akses(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_latihan_akses_bonus
    ON latihan_akses (enrollment_id) WHERE sumber = 'bonus_kelas';

CREATE TABLE IF NOT EXISTS pengaturan_latihan (
    satu BOOLEAN PRIMARY KEY DEFAULT true CHECK (satu),
    penjualan_aktif BOOLEAN NOT NULL DEFAULT false,
    ambang_sesi_bonus INT NOT NULL DEFAULT 7 CHECK (ambang_sesi_bonus >= 1),
    bonus_hari_setelah_kelas INT NOT NULL DEFAULT 30 CHECK (bonus_hari_setelah_kelas >= 0)
);
INSERT INTO pengaturan_latihan (satu) VALUES (true) ON CONFLICT (satu) DO NOTHING;

CREATE TABLE IF NOT EXISTS pengaturan_latihan_subtes (
    subtes_id UUID PRIMARY KEY REFERENCES subtes(id) ON DELETE CASCADE,
    jumlah_soal_paket INT NOT NULL CHECK (jumlah_soal_paket BETWEEN 1 AND 50)
);

CREATE TABLE IF NOT EXISTS log_paket_latihan (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    oleh UUID REFERENCES users(id) ON DELETE SET NULL,   -- NULL = sistem (bonus kelas)
    pada TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    aksi TEXT NOT NULL,
    nilai_lama JSONB,
    nilai_baru JSONB
);

ALTER TABLE paket_latihan_produk ENABLE ROW LEVEL SECURITY;
ALTER TABLE latihan_akses ENABLE ROW LEVEL SECURITY;
ALTER TABLE pengaturan_latihan ENABLE ROW LEVEL SECURITY;
ALTER TABLE pengaturan_latihan_subtes ENABLE ROW LEVEL SECURITY;
ALTER TABLE log_paket_latihan ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON paket_latihan_produk, latihan_akses, pengaturan_latihan, pengaturan_latihan_subtes, log_paket_latihan
    FROM PUBLIC, anon, authenticated;
GRANT SELECT ON paket_latihan_produk, latihan_akses, pengaturan_latihan, pengaturan_latihan_subtes, log_paket_latihan
    TO service_role;

ALTER TABLE latihan_sesi ADD COLUMN IF NOT EXISTS sumber_akses TEXT NOT NULL DEFAULT 'gratis';
ALTER TABLE latihan_sesi DROP CONSTRAINT IF EXISTS latihan_sesi_sumber_valid;
ALTER TABLE latihan_sesi ADD CONSTRAINT latihan_sesi_sumber_valid CHECK (sumber_akses IN ('gratis', 'berbayar'));

-- ---------------------------------------------------------------- penjaga harga
CREATE OR REPLACE FUNCTION paket_latihan_jaga_harga()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('paket_latihan_harga', 0));
    IF EXISTS (
        SELECT 1 FROM paket_latihan_produk s
        WHERE s.aktif AND s.cakupan = 'semua'
          AND coalesce(s.harga_diskon, s.harga_normal) >= (
              SELECT coalesce(sum(coalesce(p.harga_diskon, p.harga_normal)), 0) FROM paket_latihan_produk p
              WHERE p.aktif AND p.cakupan = 'subtes' AND p.tingkat = s.tingkat)
    ) THEN
        RAISE EXCEPTION 'Harga paket semua subtes harus lebih murah daripada total harga paket per subtes yang aktif.'
            USING ERRCODE = 'LP001';
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_harga ON paket_latihan_produk;
CREATE TRIGGER trg_paket_latihan_jaga_harga
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_harga();

-- Produk aktif tidak boleh bertanggal akhir lampau (WIB). Produk nonaktif bebas.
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

DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_tanggal ON paket_latihan_produk;
CREATE TRIGGER trg_paket_latihan_jaga_tanggal
    BEFORE INSERT OR UPDATE ON paket_latihan_produk
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_tanggal();

-- ---------------------------------------------------------------- hak akses
-- Akhir akses pembelian: yang lebih lambat dari akhir tanggal produk (WIB) dan beli + durasi minimum.
CREATE OR REPLACE FUNCTION latihan_akhir_akses(p_berlaku_sampai DATE, p_durasi_minimum_hari INT, p_dibeli_pada TIMESTAMPTZ)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
    SELECT greatest((p_berlaku_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta',
                    p_dibeli_pada + make_interval(days => p_durasi_minimum_hari));
$$;

-- Batas keras bonus kelas (konstanta): tidak pernah lewat sekian hari sejak pendaftaran pertama
-- pemicunya, walau sesinya tidak pernah ditandai mentor.
CREATE OR REPLACE FUNCTION latihan_bonus_maks_hari()
RETURNS INT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT 120 $$;

-- Refund menurut pendaftaran atau pembayaran KELAS-nya. Hanya item_type 'kelas' yang dihitung:
-- pembayaran lain (mis. Paket Latihan) tidak bisa menjadi dasar maupun menutupi refund.
CREATE OR REPLACE FUNCTION latihan_enrollment_direfund(p_enrollment_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM enrollments e
        WHERE e.id = p_enrollment_id
          AND (e.alasan_keluar IS NOT DISTINCT FROM 'refund'
               OR (EXISTS (SELECT 1 FROM payments p WHERE p.user_id = e.user_id AND p.item_type = 'kelas'
                             AND p.item_id = e.kelas_id AND p.status = 'refunded')
                   AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.user_id = e.user_id AND p.item_type = 'kelas'
                             AND p.item_id = e.kelas_id AND p.status = 'berhasil')))
    );
$$;

-- Dasar bonus kelas: pendaftaran lunas yang tidak di-refund.
CREATE OR REPLACE FUNCTION latihan_enrollment_sah(p_enrollment_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (SELECT 1 FROM enrollments e WHERE e.id = p_enrollment_id AND e.status_pembayaran = 'lunas')
       AND NOT latihan_enrollment_direfund(p_enrollment_id);
$$;

-- Aturan bonus kelas (konstanta bisnis bila baris pengaturan_latihan hilang: 7 sesi, 30 hari — tetap
-- dibatasi 120 hari, jadi baris yang terhapus TIDAK pernah membuat bonus tak berujung).
CREATE OR REPLACE FUNCTION latihan_ambang_sesi()
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT coalesce((SELECT g.ambang_sesi_bonus FROM pengaturan_latihan g LIMIT 1), 7) $$;

CREATE OR REPLACE FUNCTION latihan_bonus_hari()
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT coalesce((SELECT g.bonus_hari_setelah_kelas FROM pengaturan_latihan g LIMIT 1), 30) $$;

-- Pendaftaran yang tersambung: pendaftaran lama keluar dengan alasan pindah_kelas/pindah_mode, dan pendaftaran
-- baru siswa yang sama dibuat paling lambat bonus_hari sesudah tanggal_keluar-nya. Satu-satunya sumber aturan penerus.
CREATE OR REPLACE FUNCTION latihan_sambungan(p_user_id UUID)
RETURNS TABLE (lama UUID, baru UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT l.id, b.id
    FROM enrollments l
    JOIN enrollments b ON b.user_id = l.user_id AND b.id <> l.id AND b.tanggal_daftar >= l.tanggal_daftar
    WHERE l.user_id = p_user_id
      AND l.alasan_keluar IN ('pindah_kelas', 'pindah_mode') AND l.tanggal_keluar IS NOT NULL
      AND b.tanggal_daftar <= l.tanggal_keluar + make_interval(days => latihan_bonus_hari());
$$;

-- Rangkaian = semua pendaftaran yang tersambung (ke arah mana pun) dengan p_enrollment_id, termasuk dirinya.
CREATE OR REPLACE FUNCTION latihan_rangkaian(p_enrollment_id UUID)
RETURNS TABLE (enrollment_id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH RECURSIVE r AS (
        SELECT e.id FROM enrollments e WHERE e.id = p_enrollment_id
        UNION
        SELECT CASE WHEN n.lama = r.id THEN n.baru ELSE n.lama END
        FROM r
        JOIN latihan_sambungan((SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)) n
          ON r.id IN (n.lama, n.baru)
    )
    SELECT r.id FROM r;
$$;

-- Akhir bonus (eksklusif) untuk RANGKAIAN kelas yang memuat p_enrollment_id:
--   NULL      = masih ada kelas berjalan di rangkaian itu (dan belum lewat batas keras)
--   -infinity = tidak ada dasar (rangkaian tidak layak, ada refund/batal di mana pun dalam rangkaian)
--   selainnya = bonus_hari kelas terakhir berakhir, paling lambat 120 hari dari pendaftaran PERTAMA rangkaian.
-- Rangkaian = pendaftaran pemicu + penerusnya. Penerus sah hanya bila pendaftaran lama keluar dengan alasan
-- pindah_kelas/pindah_mode DAN pendaftaran baru dibuat paling lambat bonus_hari sesudah tanggal_keluar-nya.
-- Kelas yang dibeli terpisah = rangkaian sendiri (ambang, batas 120 hari, dan refund-nya tidak bercampur).
CREATE OR REPLACE FUNCTION latihan_akhir_bonus(p_enrollment_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH milik AS (
        SELECT e.id, e.tanggal_daftar, e.tanggal_keluar, e.status_pembayaran,
               coalesce(e.jumlah_sesi_total, k.jumlah_sesi) AS total,
               latihan_enrollment_direfund(e.id) AS direfund
        FROM enrollments e
        JOIN kelas k ON k.id = e.kelas_id
        WHERE e.user_id = (SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)
    ), sambungan AS (
        SELECT s.lama, s.baru FROM latihan_sambungan((SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)) s
    ), rangkaian AS (
        SELECT r.enrollment_id AS id FROM latihan_rangkaian(p_enrollment_id) r
    ), anggota AS (
        SELECT m.* FROM milik m JOIN rangkaian r ON r.id = m.id
    ), seri AS (
        SELECT min(a.tanggal_daftar) AS mulai,
               bool_or(a.total >= latihan_ambang_sesi()) AS layak,
               bool_or(a.direfund) AS direfund
        FROM anggota a
    ), dasar AS (
        SELECT CASE
                   WHEN m.tanggal_keluar IS NOT NULL THEN m.tanggal_keluar + make_interval(days => latihan_bonus_hari())
                   WHEN t.terlaksana >= m.total THEN
                       (coalesce(t.terakhir, (m.tanggal_daftar AT TIME ZONE 'Asia/Jakarta')::date) + latihan_bonus_hari() + 1)
                           ::timestamp AT TIME ZONE 'Asia/Jakarta'
               END AS akhir
        FROM anggota m
        CROSS JOIN LATERAL (
            SELECT count(*) AS terlaksana,
                   max(coalesce(x.tanggal_dilaksanakan, (x.dikonfirmasi_mentor_pada AT TIME ZONE 'Asia/Jakarta')::date)) AS terakhir
            FROM sesi_kelas x
            WHERE x.enrollment_id = m.id AND x.dikonfirmasi_mentor AND x.status_siswa <> 'disangkal'
        ) t
        WHERE m.status_pembayaran = 'lunas'
          AND NOT EXISTS (SELECT 1 FROM sambungan n JOIN milik b ON b.id = n.baru
                          WHERE n.lama = m.id AND b.status_pembayaran = 'lunas')
    )
    SELECT CASE
               WHEN s.mulai IS NULL OR NOT s.layak OR s.direfund OR NOT EXISTS (SELECT 1 FROM dasar) THEN '-infinity'::timestamptz
               WHEN EXISTS (SELECT 1 FROM dasar d WHERE d.akhir IS NULL) THEN
                   CASE WHEN b.pada > clock_timestamp() THEN NULL ELSE b.pada END
               ELSE least((SELECT max(d.akhir) FROM dasar d), b.pada)
           END
    FROM seri s
    CROSS JOIN LATERAL (SELECT s.mulai + make_interval(days => latihan_bonus_maks_hari()) AS pada) b;
$$;

-- Semua akses yang SAH saat ini milik satu siswa. berakhir_pada NULL = selama kelas berjalan.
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

-- true = siswa ini boleh latihan berbayar di subtes (kategori latihan) pada tingkat itu.
CREATE OR REPLACE FUNCTION akses_latihan_aktif(p_user_id UUID, p_subtes_id UUID, p_tingkat TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (SELECT 1 FROM subtes s WHERE s.id = p_subtes_id AND s.kategori::text IN ('tps', 'literasi'))
       AND EXISTS (SELECT 1 FROM latihan_akses_berlaku(p_user_id) a
                   WHERE a.tingkat = p_tingkat AND (a.cakupan = 'semua' OR a.subtes_id = p_subtes_id));
$$;

-- ---------------------------------------------------------------- latihan
DROP FUNCTION IF EXISTS latihan_mulai(TEXT, UUID, UUID, INT, INT, JSONB);

-- Mulai (atau lanjutkan) latihan. Status: dimulai | dilanjutkan | kuota_habis |
-- soal_belum_tersedia | tanpa_akses | input_tidak_valid. Satu transaksi, dikunci per pemilik.
CREATE OR REPLACE FUNCTION latihan_mulai(
    p_pemilik_tipe TEXT,
    p_pemilik_id UUID,
    p_subtes_id UUID,
    p_jumlah INT DEFAULT 5,
    p_batas_total INT DEFAULT NULL,
    -- {"mudah": a, "sedang": b, "hots": c}; jumlahnya <= p_jumlah. NULL = tanpa aturan kesulitan.
    p_komposisi JSONB DEFAULT NULL,
    -- 'reguler' | 'hots' = wajib punya akses berbayar tingkat itu. NULL = pakai akses bila ada, selain itu gratis.
    p_tingkat TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_terpakai INT;
    v_sesi_id UUID;
    v_soal UUID[];
    v_baru INT;
    v_akses TEXT;                      -- tingkat akses berbayar yang dipakai; NULL = gratis
    v_jumlah INT := p_jumlah;
    v_komposisi JSONB := p_komposisi;
BEGIN
    IF p_pemilik_tipe IS NULL OR p_pemilik_tipe NOT IN ('anon', 'siswa') OR p_pemilik_id IS NULL
       OR p_subtes_id IS NULL OR p_jumlah IS NULL OR p_jumlah NOT BETWEEN 1 AND 50
       OR p_batas_total IS NULL OR p_batas_total < 0
       OR (p_tingkat IS NOT NULL AND p_tingkat NOT IN ('reguler', 'hots')) THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF p_komposisi IS NOT NULL THEN
        IF jsonb_typeof(p_komposisi) <> 'object' THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
        IF EXISTS (SELECT 1 FROM jsonb_each(p_komposisi) k
                   WHERE k.key NOT IN ('mudah', 'sedang', 'hots') OR jsonb_typeof(k.value) <> 'number'
                      OR (k.value #>> '{}') !~ '^[0-9]{1,2}$') THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
        IF (SELECT coalesce(sum(k.value::int), 0) FROM jsonb_each_text(p_komposisi) k) > p_jumlah THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:' || p_pemilik_tipe || ':' || p_pemilik_id::text, 0));

    -- Kuota GRATIS per pemilik, lintas semua subtes (termasuk yang tidak diselesaikan).
    SELECT count(*) INTO v_terpakai FROM latihan_sesi s
    WHERE s.sumber_akses = 'gratis'
      AND ((s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
        OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id));

    -- (a) lanjutkan sesi berjalan di subtes yang sama: tidak memakai kuota.
    SELECT s.id INTO v_sesi_id FROM latihan_sesi s
    WHERE s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id
      AND s.subtes_id = p_subtes_id AND s.status = 'berjalan'
    ORDER BY s.dibuat_pada DESC, s.id
    LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('status', 'dilanjutkan', 'sesi_id', v_sesi_id,
                                  'stok_menipis', false, 'terpakai', v_terpakai);
    END IF;

    -- (b) akses berbayar melewati kuota; tanpa akses, kuota gratis.
    IF p_pemilik_tipe = 'siswa' THEN
        SELECT t.tingkat INTO v_akses
        FROM (VALUES ('reguler', 1), ('hots', 2)) AS t(tingkat, urut)
        WHERE (p_tingkat IS NULL OR t.tingkat = p_tingkat)
          AND akses_latihan_aktif(p_pemilik_id, p_subtes_id, t.tingkat)
        ORDER BY t.urut
        LIMIT 1;
    END IF;
    IF v_akses IS NOT NULL THEN
        v_jumlah := coalesce((SELECT g.jumlah_soal_paket FROM pengaturan_latihan_subtes g
                              WHERE g.subtes_id = p_subtes_id), 20);
        v_komposisi := CASE v_akses
            WHEN 'reguler' THEN jsonb_build_object('mudah', (v_jumlah + 1) / 2, 'sedang', v_jumlah / 2)
        END;
    ELSIF p_tingkat IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'tanpa_akses', 'terpakai', v_terpakai);
    ELSIF v_terpakai >= p_batas_total THEN
        RETURN jsonb_build_object('status', 'kuota_habis', 'terpakai', v_terpakai);
    END IF;

    -- (c) soal terbit; prioritas: belum pernah muncul -> jawaban TERAKHIR salah (atau muncul tanpa
    --     dijawab) -> pernah dijawab benar; acak di tiap kelompok. Per keluarga: revisi soal = soal yang sama.
    --     Akses reguler hanya soal mudah+sedang, akses hots hanya soal hots.
    WITH riwayat AS (
        SELECT b.keluarga_id,
               (array_agg(j.benar ORDER BY j.dijawab_pada DESC, s.dibuat_pada DESC)
                    FILTER (WHERE j.dijawab_pada IS NOT NULL))[1] AS benar_terakhir
        FROM latihan_sesi s
        JOIN latihan_jawaban j ON j.sesi_id = s.id
        JOIN soal_bank b ON b.id = j.soal_id
        WHERE (s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
           OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id)
        GROUP BY b.keluarga_id
    ), kandidat AS (
        SELECT b.id, b.tingkat_kesulitan, random() AS acak,
               CASE WHEN r.keluarga_id IS NULL THEN 0 WHEN r.benar_terakhir THEN 2 ELSE 1 END AS kelompok
        FROM soal_bank b
        LEFT JOIN riwayat r ON r.keluarga_id = b.keluarga_id
        WHERE b.subtes_id = p_subtes_id AND b.status = 'terpublikasi'
          AND (v_akses IS NULL OR (b.tingkat_kesulitan = 'hots') = (v_akses = 'hots'))
    ), bertingkat AS (
        SELECT k.*, row_number() OVER (PARTITION BY k.tingkat_kesulitan ORDER BY k.kelompok, k.acak) AS ke
        FROM kandidat k
    ), pilih AS (
        -- Jatah komposisi tiap tingkat diisi dulu; sisanya (termasuk kekurangan satu tingkat) dari
        -- tingkat mana pun menurut prioritas. Komposisi NULL: kunci pertama sama untuk semua soal.
        SELECT t.id, t.kelompok FROM bertingkat t
        ORDER BY coalesce(t.ke <= (v_komposisi->>t.tingkat_kesulitan)::int, false) DESC, t.kelompok, t.acak
        LIMIT v_jumlah
    )
    SELECT array_agg(p.id ORDER BY random()), count(*) FILTER (WHERE p.kelompok = 0)
    INTO v_soal, v_baru
    FROM pilih p;

    IF v_soal IS NULL THEN
        RETURN jsonb_build_object('status', 'soal_belum_tersedia', 'terpakai', v_terpakai);
    END IF;

    -- (d) sesi + baris jawaban.
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal, sumber_akses)
    VALUES (p_pemilik_tipe, p_pemilik_id, p_subtes_id, array_length(v_soal, 1),
            CASE WHEN v_akses IS NULL THEN 'gratis' ELSE 'berbayar' END)
    RETURNING id INTO v_sesi_id;

    INSERT INTO latihan_jawaban (sesi_id, soal_id, urutan)
    SELECT v_sesi_id, u.soal_id, u.urutan FROM unnest(v_soal) WITH ORDINALITY AS u(soal_id, urutan);

    RETURN jsonb_build_object('status', 'dimulai', 'sesi_id', v_sesi_id,
                              'stok_menipis', v_baru < v_jumlah,
                              'terpakai', v_terpakai + CASE WHEN v_akses IS NULL THEN 1 ELSE 0 END);
END $$;

-- Pindahkan sesi anonim ke akun siswa tanpa melewati p_batas_total (tertua dulu; sisanya
-- tetap milik anonim). Idempotent. Pemanggil (server) sudah memastikan p_user_id siswa aktif.
CREATE OR REPLACE FUNCTION latihan_klaim_anon(p_anon_id UUID, p_user_id UUID, p_batas_total INT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_punya INT;
    v_dipindah INT;
    v_tersisa INT;
BEGIN
    IF p_anon_id IS NULL OR p_user_id IS NULL OR p_batas_total IS NULL OR p_batas_total < 0 THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;

    -- Urutan kunci selalu anon lalu siswa (latihan_mulai hanya mengambil satu kunci).
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:anon:' || p_anon_id::text, 0));
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:siswa:' || p_user_id::text, 0));

    SELECT count(*) INTO v_punya FROM latihan_sesi
    WHERE pemilik_tipe = 'siswa' AND pemilik_id = p_user_id AND sumber_akses = 'gratis';

    UPDATE latihan_sesi
    SET pemilik_tipe = 'siswa', pemilik_id = p_user_id, asal_anon_id = p_anon_id
    WHERE id IN (
        SELECT id FROM latihan_sesi
        WHERE pemilik_tipe = 'anon' AND pemilik_id = p_anon_id
        ORDER BY dibuat_pada, id
        LIMIT greatest(p_batas_total - v_punya, 0)
    );
    GET DIAGNOSTICS v_dipindah = ROW_COUNT;

    SELECT count(*) INTO v_tersisa FROM latihan_sesi WHERE pemilik_tipe = 'anon' AND pemilik_id = p_anon_id;

    RETURN jsonb_build_object('status', 'diklaim', 'dipindahkan', v_dipindah,
                              'tersisa', v_tersisa, 'terpakai', v_punya + v_dipindah);
END $$;

-- ---------------------------------------------------------------- RPC admin
CREATE OR REPLACE FUNCTION latihan_admin_sah(p_admin_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (SELECT 1 FROM user_roles r
                   WHERE r.user_id = p_admin_id AND r.role_type::text = 'admin' AND r.status::text = 'active');
$$;

-- p_produk_id NULL = produk baru. Untuk produk yang ada, cakupan/subtes/tingkat tidak bisa diubah.
-- Produk yang ada: hanya kunci yang ada di p_data yang diubah. Produk baru: yang tidak ada = kosong.
CREATE OR REPLACE FUNCTION latihan_simpan_produk(p_admin_id UUID, p_produk_id UUID, p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama paket_latihan_produk;
    v_baru paket_latihan_produk;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('paket_latihan_harga', 0));
    BEGIN
        IF p_produk_id IS NULL THEN
            v_baru.nama := nullif(btrim(p_data->>'nama'), '');
            INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, harga_diskon,
                                              berlaku_sampai, dijual_sampai, durasi_minimum_hari, aktif)
            VALUES (v_baru.nama, p_data->>'cakupan', (p_data->>'subtes_id')::uuid, coalesce(p_data->>'tingkat', 'reguler'),
                    (p_data->>'harga_normal')::int, (p_data->>'harga_diskon')::int,
                    (p_data->>'berlaku_sampai')::date, (p_data->>'dijual_sampai')::date,
                    (p_data->>'durasi_minimum_hari')::int, coalesce((p_data->>'aktif')::boolean, false))
            RETURNING * INTO v_baru;
        ELSE
            SELECT * INTO v_lama FROM paket_latihan_produk WHERE id = p_produk_id FOR UPDATE;
            IF NOT FOUND THEN
                RETURN jsonb_build_object('status', 'tidak_ditemukan');
            END IF;
            v_baru := v_lama;
            v_baru.nama := coalesce(nullif(btrim(p_data->>'nama'), ''), v_lama.nama);
            -- Kunci yang tidak dikirim = tetap; null yang dikirim = dikosongkan.
            IF p_data ? 'harga_normal' THEN v_baru.harga_normal := (p_data->>'harga_normal')::int; END IF;
            IF p_data ? 'harga_diskon' THEN v_baru.harga_diskon := (p_data->>'harga_diskon')::int; END IF;
            IF p_data ? 'berlaku_sampai' THEN v_baru.berlaku_sampai := (p_data->>'berlaku_sampai')::date; END IF;
            IF p_data ? 'dijual_sampai' THEN v_baru.dijual_sampai := (p_data->>'dijual_sampai')::date; END IF;
            IF p_data ? 'durasi_minimum_hari' THEN v_baru.durasi_minimum_hari := (p_data->>'durasi_minimum_hari')::int; END IF;
            IF p_data ? 'aktif' THEN v_baru.aktif := coalesce((p_data->>'aktif')::boolean, false); END IF;
            IF to_jsonb(v_baru) = to_jsonb(v_lama) THEN
                RETURN jsonb_build_object('status', 'tidak_berubah', 'produk_id', v_lama.id);
            END IF;
            UPDATE paket_latihan_produk SET
                nama = v_baru.nama, harga_normal = v_baru.harga_normal, harga_diskon = v_baru.harga_diskon,
                berlaku_sampai = v_baru.berlaku_sampai, dijual_sampai = v_baru.dijual_sampai,
                durasi_minimum_hari = v_baru.durasi_minimum_hari, aktif = v_baru.aktif, diubah_pada = clock_timestamp()
            WHERE id = p_produk_id
            RETURNING * INTO v_baru;
        END IF;
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
        VALUES (p_admin_id, 'simpan_produk', CASE WHEN p_produk_id IS NULL THEN NULL ELSE to_jsonb(v_lama) END, to_jsonb(v_baru));
    EXCEPTION
        WHEN SQLSTATE 'LP001' THEN
            RETURN jsonb_build_object('status', 'harga_melanggar');
        WHEN SQLSTATE 'LP002' THEN
            RETURN jsonb_build_object('status', 'tanggal_lampau');
        WHEN unique_violation THEN
            RETURN jsonb_build_object('status', 'bentrok');
        WHEN check_violation OR not_null_violation OR foreign_key_violation OR data_exception THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
    END;
    RETURN jsonb_build_object('status', 'ok', 'produk_id', v_baru.id);
END $$;

-- p_subtes_id NULL = semua subtes.
CREATE OR REPLACE FUNCTION latihan_beri_akses_admin(
    p_admin_id UUID, p_user_id UUID, p_subtes_id UUID, p_tingkat TEXT, p_berakhir_pada TIMESTAMPTZ,
    p_alasan TEXT, p_produk_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_akses latihan_akses;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF coalesce(btrim(p_alasan), '') = '' THEN
        RETURN jsonb_build_object('status', 'alasan_wajib');
    END IF;
    IF p_tingkat IS NULL OR p_tingkat NOT IN ('reguler', 'hots') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF p_berakhir_pada IS NULL OR p_berakhir_pada <= clock_timestamp() THEN
        RETURN jsonb_build_object('status', 'berakhir_lampau');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM user_roles r
                   WHERE r.user_id = p_user_id AND r.role_type::text = 'student' AND r.status::text = 'active') THEN
        RETURN jsonb_build_object('status', 'bukan_siswa');
    END IF;
    IF p_subtes_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM subtes s WHERE s.id = p_subtes_id AND s.kategori::text IN ('tps', 'literasi')) THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || p_user_id::text, 0));
    SELECT * INTO v_akses FROM latihan_akses a
    WHERE a.user_id = p_user_id AND a.sumber = 'admin' AND a.subtes_id IS NOT DISTINCT FROM p_subtes_id
      AND a.tingkat = p_tingkat AND a.berakhir_pada = p_berakhir_pada AND a.dicabut_pada IS NULL;
    IF FOUND THEN
        RETURN jsonb_build_object('status', 'sudah_ada', 'akses_id', v_akses.id);
    END IF;

    INSERT INTO latihan_akses (user_id, produk_id, cakupan, subtes_id, tingkat, sumber, berakhir_pada, dibuat_oleh)
    VALUES (p_user_id, p_produk_id, CASE WHEN p_subtes_id IS NULL THEN 'semua' ELSE 'subtes' END,
            p_subtes_id, p_tingkat, 'admin', p_berakhir_pada, p_admin_id)
    RETURNING * INTO v_akses;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (p_admin_id, 'beri_akses', to_jsonb(v_akses) || jsonb_build_object('alasan', btrim(p_alasan)));
    RETURN jsonb_build_object('status', 'ok', 'akses_id', v_akses.id);
END $$;

CREATE OR REPLACE FUNCTION latihan_cabut_akses(p_admin_id UUID, p_akses_id UUID, p_alasan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama latihan_akses;
    v_baru latihan_akses;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF coalesce(btrim(p_alasan), '') = '' THEN
        RETURN jsonb_build_object('status', 'alasan_wajib');
    END IF;
    SELECT * INTO v_lama FROM latihan_akses WHERE id = p_akses_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_lama.dicabut_pada IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'sudah_dicabut');
    END IF;
    UPDATE latihan_akses SET dicabut_pada = clock_timestamp(), dicabut_alasan = btrim(p_alasan)
    WHERE id = p_akses_id
    RETURNING * INTO v_baru;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
    VALUES (p_admin_id, 'cabut_akses', to_jsonb(v_lama), to_jsonb(v_baru));
    RETURN jsonb_build_object('status', 'ok', 'akses_id', p_akses_id);
END $$;

-- Dipanggil jalur pembayaran kelas (PR 3). Akses semua subtes reguler; akhirnya mengikuti kelas.
CREATE OR REPLACE FUNCTION latihan_beri_akses_bonus_kelas(p_enrollment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID;
    v_sesi INT;
    v_akses latihan_akses;
BEGIN
    SELECT e.user_id, coalesce(e.jumlah_sesi_total, k.jumlah_sesi) INTO v_user, v_sesi
    FROM enrollments e JOIN kelas k ON k.id = e.kelas_id
    WHERE e.id = p_enrollment_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF NOT latihan_enrollment_sah(p_enrollment_id)
       OR v_sesi < latihan_ambang_sesi() THEN
        RETURN jsonb_build_object('status', 'tidak_memenuhi');
    END IF;

    -- Satu rangkaian = satu baris bonus (juga yang sudah dicabut Admin): penerus tidak membuat baris kedua.
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || v_user::text, 0));
    IF EXISTS (SELECT 1 FROM latihan_akses a
               WHERE a.sumber = 'bonus_kelas' AND a.enrollment_id <> p_enrollment_id
                 AND a.enrollment_id IN (SELECT r.enrollment_id FROM latihan_rangkaian(p_enrollment_id) r)) THEN
        RETURN jsonb_build_object('status', 'sudah_ada');
    END IF;

    INSERT INTO latihan_akses (user_id, cakupan, tingkat, sumber, enrollment_id)
    VALUES (v_user, 'semua', 'reguler', 'bonus_kelas', p_enrollment_id)
    ON CONFLICT (enrollment_id) WHERE sumber = 'bonus_kelas' DO NOTHING
    RETURNING * INTO v_akses;
    IF v_akses.id IS NULL THEN
        RETURN jsonb_build_object('status', 'sudah_ada');
    END IF;
    INSERT INTO log_paket_latihan (aksi, nilai_baru) VALUES ('bonus_kelas', to_jsonb(v_akses));
    RETURN jsonb_build_object('status', 'ok', 'akses_id', v_akses.id);
END $$;

CREATE OR REPLACE FUNCTION latihan_simpan_penjualan(p_admin_id UUID, p_aktif BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama BOOLEAN;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_aktif IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    SELECT g.penjualan_aktif INTO v_lama FROM pengaturan_latihan g FOR UPDATE;
    IF v_lama = p_aktif THEN
        RETURN jsonb_build_object('status', 'tidak_berubah');
    END IF;
    UPDATE pengaturan_latihan SET penjualan_aktif = p_aktif WHERE satu;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
    VALUES (p_admin_id, 'penjualan_aktif', to_jsonb(v_lama), to_jsonb(p_aktif));
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- p_jumlah NULL = kembali ke bawaan (20).
CREATE OR REPLACE FUNCTION latihan_simpan_jumlah_soal(p_admin_id UUID, p_subtes_id UUID, p_jumlah INT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama INT;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF (p_jumlah IS NOT NULL AND p_jumlah NOT BETWEEN 1 AND 50) OR NOT EXISTS (
        SELECT 1 FROM subtes s WHERE s.id = p_subtes_id AND s.kategori::text IN ('tps', 'literasi')) THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:jumlah:' || p_subtes_id::text, 0));
    SELECT g.jumlah_soal_paket INTO v_lama FROM pengaturan_latihan_subtes g WHERE g.subtes_id = p_subtes_id;
    IF v_lama IS NOT DISTINCT FROM p_jumlah THEN
        RETURN jsonb_build_object('status', 'tidak_berubah');
    END IF;
    IF p_jumlah IS NULL THEN
        DELETE FROM pengaturan_latihan_subtes WHERE subtes_id = p_subtes_id;
    ELSE
        INSERT INTO pengaturan_latihan_subtes (subtes_id, jumlah_soal_paket) VALUES (p_subtes_id, p_jumlah)
        ON CONFLICT (subtes_id) DO UPDATE SET jumlah_soal_paket = EXCLUDED.jumlah_soal_paket;
    END IF;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
    VALUES (p_admin_id, 'jumlah_soal',
            jsonb_build_object('subtes_id', p_subtes_id, 'jumlah_soal_paket', v_lama),
            jsonb_build_object('subtes_id', p_subtes_id, 'jumlah_soal_paket', p_jumlah));
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- ---------------------------------------------------------------- hak eksekusi
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'paket_latihan_jaga_harga', 'paket_latihan_jaga_tanggal', 'latihan_akhir_akses',
            'latihan_bonus_maks_hari', 'latihan_ambang_sesi', 'latihan_bonus_hari', 'latihan_sambungan', 'latihan_rangkaian', 'latihan_enrollment_direfund', 'latihan_enrollment_sah', 'latihan_akhir_bonus',
            'latihan_akses_berlaku', 'akses_latihan_aktif', 'latihan_mulai', 'latihan_klaim_anon',
            'latihan_admin_sah', 'latihan_simpan_produk', 'latihan_beri_akses_admin', 'latihan_cabut_akses',
            'latihan_beri_akses_bonus_kelas', 'latihan_simpan_penjualan', 'latihan_simpan_jumlah_soal')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- ---------------------------------------------------------------- seed (nonaktif, tanpa harga)
INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat)
SELECT 'Latihan ' || s.nama, 'subtes', s.id, 'reguler' FROM subtes s
WHERE s.kategori::text IN ('tps', 'literasi')
  AND NOT EXISTS (SELECT 1 FROM paket_latihan_produk p
                  WHERE p.cakupan = 'subtes' AND p.subtes_id = s.id AND p.tingkat = 'reguler');
INSERT INTO paket_latihan_produk (nama, cakupan, tingkat)
SELECT 'Latihan Semua Subtes', 'semua', 'reguler'
WHERE NOT EXISTS (SELECT 1 FROM paket_latihan_produk p WHERE p.cakupan = 'semua' AND p.tingkat = 'reguler');

-- Harapan: produk_subtes = 7, produk_semua = 1, penjualan_aktif = false, versi_latihan_mulai = 1.
SELECT (SELECT count(*) FROM paket_latihan_produk WHERE cakupan = 'subtes') AS produk_subtes,
       (SELECT count(*) FROM paket_latihan_produk WHERE cakupan = 'semua')  AS produk_semua,
       (SELECT penjualan_aktif FROM pengaturan_latihan)                     AS penjualan_aktif,
       (SELECT count(*) FROM pg_proc WHERE proname = 'latihan_mulai')       AS versi_latihan_mulai;

NOTIFY pgrst, 'reload schema';

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah hasilnya sesuai, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
