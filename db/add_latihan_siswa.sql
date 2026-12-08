-- Migration: Latihan Siswa (B1) — latihan soal acak dari soal TERPUBLIKASI, untuk
-- siswa anonim atau login. Additive: 3 tabel baru, 1 trigger, 5 RPC, 1 indeks.
--
-- Isi:
--   1. Tabel latihan_sesi, latihan_jawaban, latihan_laju (RLS aktif, tanpa policy; hak anon/authenticated
--      dicabut) + indeks lead_rate_limit(created_at)
--   2. Trigger latihan_jawaban_terkunci: jawaban yang sudah terisi tidak bisa diubah
--   3. RPC latihan_mulai, latihan_catat_jawaban, latihan_klaim_anon, latihan_baca_sesi,
--      latihan_batas_laju
--   4. Hak EXECUTE (hanya service_role)
--
-- Penilaian TIDAK dilakukan di database: server menilai dengan nilaiJawaban
-- (lib/shared/studio-soal/nilaiJawaban.ts) lalu mengirim hasilnya ke latihan_catat_jawaban.
-- Angka kuota (anonim 1, total 7; 1 latihan = 5 soal) TIDAK ditanam di sini: dikirim server dari
-- lib/shared/latihan/kuota.ts.
--
-- Urutan: jalankan SETELAH add_soal_media.sql (butuh soal_bank & subtes) dan add_leads.sql
-- (butuh lead_rate_limit untuk indeksnya).
-- Idempotent: IF NOT EXISTS, DROP ... IF EXISTS, CREATE OR REPLACE.
-- TIDAK menyentuh webhook/pembayaran.
--
-- DRY-RUN (SQL Editor Supabase, satu kali eksekusi):
--     BEGIN;
--     <isi file ini>
--     <isi file ini SEKALI LAGI>                    -- bukti idempotent
--     <isi db/test_latihan_siswa_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "LATIHAN SISWA DRY-RUN [v1]: SEMUA SKENARIO LULUS".
-- Verifikasi sesudah jalan sungguhan: db/add_latihan_siswa_verify.sql.
-- Pembatalan: db/add_latihan_siswa_rollback.sql.

-- Dijalankan ulang di atas add_latihan_pemilihan.sql akan membuat latihan_mulai ganda: tolak.
DO $cek$
BEGIN
    IF to_regprocedure('public.latihan_mulai(text,uuid,uuid,integer,integer,jsonb,text)') IS NOT NULL THEN
        RAISE EXCEPTION 'db/add_latihan_akses.sql sudah terpasang: file ini akan membuat latihan_mulai versi ganda.';
    END IF;
    IF to_regprocedure('public.latihan_mulai(text,uuid,uuid,integer,integer,jsonb)') IS NOT NULL THEN
        RAISE EXCEPTION 'db/add_latihan_pemilihan.sql sudah terpasang: file ini akan membuat latihan_mulai versi ganda.';
    END IF;
END $cek$;

-- ============================================================================
-- 1. TABEL
-- ============================================================================
CREATE TABLE IF NOT EXISTS latihan_sesi (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pemilik_tipe TEXT NOT NULL,                   -- 'anon' | 'siswa'
    pemilik_id UUID NOT NULL,                     -- id anonim (cookie) atau users.id; tanpa FK (dua jenis)
    -- Terisi saat sesi anonim diklaim ke akun. Sesi itu TETAP dihitung pada kuota anonim
    -- asalnya, supaya klaim tidak mengembalikan jatah anonim browser yang sama.
    asal_anon_id UUID,
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    status TEXT NOT NULL DEFAULT 'berjalan',
    jumlah_soal SMALLINT NOT NULL,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    selesai_pada TIMESTAMPTZ
);

ALTER TABLE latihan_sesi DROP CONSTRAINT IF EXISTS latihan_sesi_isi_valid;
ALTER TABLE latihan_sesi ADD CONSTRAINT latihan_sesi_isi_valid CHECK (
    pemilik_tipe IN ('anon', 'siswa')
    AND status IN ('berjalan', 'selesai')
    AND jumlah_soal BETWEEN 1 AND 50
    AND (status = 'selesai') = (selesai_pada IS NOT NULL)
    AND (asal_anon_id IS NULL OR pemilik_tipe = 'siswa')
);

CREATE INDEX IF NOT EXISTS idx_latihan_sesi_pemilik ON latihan_sesi(pemilik_tipe, pemilik_id);
CREATE INDEX IF NOT EXISTS idx_latihan_sesi_asal_anon ON latihan_sesi(asal_anon_id) WHERE asal_anon_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS latihan_jawaban (
    sesi_id UUID NOT NULL REFERENCES latihan_sesi(id) ON DELETE CASCADE,
    soal_id UUID NOT NULL REFERENCES soal_bank(id) ON DELETE RESTRICT,   -- VERSI persis yang ditampilkan
    urutan SMALLINT NOT NULL,
    jawaban JSONB,
    benar BOOLEAN,
    dijawab_pada TIMESTAMPTZ,
    CONSTRAINT latihan_jawaban_sesi_soal_unik PRIMARY KEY (sesi_id, soal_id),
    CONSTRAINT latihan_jawaban_sesi_urutan_unik UNIQUE (sesi_id, urutan)
);

ALTER TABLE latihan_jawaban DROP CONSTRAINT IF EXISTS latihan_jawaban_isi_valid;
ALTER TABLE latihan_jawaban ADD CONSTRAINT latihan_jawaban_isi_valid CHECK (
    urutan >= 1
    AND (jawaban IS NULL) = (dijawab_pada IS NULL)
    AND (benar IS NULL) = (dijawab_pada IS NULL)
);

CREATE INDEX IF NOT EXISTS idx_latihan_jawaban_soal ON latihan_jawaban(soal_id);

-- Penghitung batas laju /api/latihan/* (satu baris per kunci, jendela waktu tetap).
CREATE TABLE IF NOT EXISTS latihan_laju (
    kunci TEXT PRIMARY KEY,                       -- awalan latihan-*; IP hanya sebagai HMAC
    jumlah INT NOT NULL,
    berakhir_pada TIMESTAMPTZ NOT NULL            -- akhir jendela berjalan
);

CREATE INDEX IF NOT EXISTS idx_latihan_laju_berakhir ON latihan_laju(berakhir_pada);

-- Untuk pembersihan POST /api/leads (hapus berdasarkan created_at). Aditif.
CREATE INDEX IF NOT EXISTS idx_lead_rate_limit_created_at ON lead_rate_limit(created_at);

ALTER TABLE latihan_sesi ENABLE ROW LEVEL SECURITY;
ALTER TABLE latihan_jawaban ENABLE ROW LEVEL SECURITY;
ALTER TABLE latihan_laju ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON latihan_sesi, latihan_jawaban, latihan_laju FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 2. TRIGGER: jawaban terkunci
-- ============================================================================
CREATE OR REPLACE FUNCTION latihan_jawaban_terkunci()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.dijawab_pada IS NOT NULL
       OR NEW.sesi_id IS DISTINCT FROM OLD.sesi_id
       OR NEW.soal_id IS DISTINCT FROM OLD.soal_id
       OR NEW.urutan IS DISTINCT FROM OLD.urutan THEN
        RAISE EXCEPTION 'latihan_jawaban: jawaban yang sudah terisi dan susunan soal tidak boleh diubah';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_latihan_jawaban_terkunci ON latihan_jawaban;
CREATE TRIGGER trg_latihan_jawaban_terkunci
    BEFORE UPDATE ON latihan_jawaban
    FOR EACH ROW EXECUTE FUNCTION latihan_jawaban_terkunci();

-- ============================================================================
-- 3. RPC
-- ============================================================================

-- Mulai (atau lanjutkan) latihan. Status: dimulai | dilanjutkan | kuota_habis |
-- soal_belum_tersedia | input_tidak_valid. Satu transaksi, dikunci per pemilik.
CREATE OR REPLACE FUNCTION latihan_mulai(
    p_pemilik_tipe TEXT,
    p_pemilik_id UUID,
    p_subtes_id UUID,
    p_jumlah INT DEFAULT 5,
    p_batas_total INT DEFAULT NULL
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
BEGIN
    IF p_pemilik_tipe IS NULL OR p_pemilik_tipe NOT IN ('anon', 'siswa') OR p_pemilik_id IS NULL
       OR p_subtes_id IS NULL OR p_jumlah IS NULL OR p_jumlah NOT BETWEEN 1 AND 50
       OR p_batas_total IS NULL OR p_batas_total < 0 THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:' || p_pemilik_tipe || ':' || p_pemilik_id::text, 0));

    -- Kuota per pemilik, lintas semua subtes (termasuk yang tidak diselesaikan).
    SELECT count(*) INTO v_terpakai FROM latihan_sesi s
    WHERE (s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
       OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id);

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

    -- (b) kuota.
    IF v_terpakai >= p_batas_total THEN
        RETURN jsonb_build_object('status', 'kuota_habis', 'terpakai', v_terpakai);
    END IF;

    -- (c) soal terbit acak; yang belum pernah muncul (per keluarga: revisi soal yang sama
    --     dianggap sudah pernah) didahulukan, sisanya baru diisi dari yang pernah muncul.
    WITH dilihat AS (
        SELECT DISTINCT b.keluarga_id
        FROM latihan_sesi s
        JOIN latihan_jawaban j ON j.sesi_id = s.id
        JOIN soal_bank b ON b.id = j.soal_id
        WHERE (s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
           OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id)
    ), pilih AS (
        SELECT b.id, (d.keluarga_id IS NOT NULL) AS pernah
        FROM soal_bank b
        LEFT JOIN dilihat d ON d.keluarga_id = b.keluarga_id
        WHERE b.subtes_id = p_subtes_id AND b.status = 'terpublikasi'
        ORDER BY (d.keluarga_id IS NOT NULL), random()
        LIMIT p_jumlah
    )
    SELECT array_agg(p.id ORDER BY random()), count(*) FILTER (WHERE NOT p.pernah)
    INTO v_soal, v_baru
    FROM pilih p;

    IF v_soal IS NULL THEN
        RETURN jsonb_build_object('status', 'soal_belum_tersedia', 'terpakai', v_terpakai);
    END IF;

    -- (d) sesi + baris jawaban.
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal)
    VALUES (p_pemilik_tipe, p_pemilik_id, p_subtes_id, array_length(v_soal, 1))
    RETURNING id INTO v_sesi_id;

    INSERT INTO latihan_jawaban (sesi_id, soal_id, urutan)
    SELECT v_sesi_id, u.soal_id, u.urutan FROM unnest(v_soal) WITH ORDINALITY AS u(soal_id, urutan);

    RETURN jsonb_build_object('status', 'dimulai', 'sesi_id', v_sesi_id,
                              'stok_menipis', v_baru < p_jumlah, 'terpakai', v_terpakai + 1);
END $$;

-- Simpan satu jawaban yang SUDAH dinilai server. Status: dicatat | sudah_dijawab |
-- tidak_ditemukan (sesi bukan milik pemanggil / soal bukan bagian sesi) | input_tidak_valid.
CREATE OR REPLACE FUNCTION latihan_catat_jawaban(
    p_sesi_id UUID,
    p_pemilik_tipe TEXT,
    p_pemilik_id UUID,
    p_soal_id UUID,
    p_jawaban JSONB,
    p_benar BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_dijawab TIMESTAMPTZ;
    v_selesai BOOLEAN;
BEGIN
    IF p_sesi_id IS NULL OR p_pemilik_tipe IS NULL OR p_pemilik_id IS NULL OR p_soal_id IS NULL
       OR p_benar IS NULL OR coalesce(jsonb_typeof(p_jawaban), '') <> 'object' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;

    -- Kunci baris sesi: dua jawaban bersamaan diproses bergantian, sehingga sesi pasti ditandai selesai.
    PERFORM 1 FROM latihan_sesi
    WHERE id = p_sesi_id AND pemilik_tipe = p_pemilik_tipe AND pemilik_id = p_pemilik_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;

    SELECT dijawab_pada INTO v_dijawab FROM latihan_jawaban WHERE sesi_id = p_sesi_id AND soal_id = p_soal_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_dijawab IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'sudah_dijawab');
    END IF;

    UPDATE latihan_jawaban
    SET jawaban = p_jawaban, benar = p_benar, dijawab_pada = clock_timestamp()
    WHERE sesi_id = p_sesi_id AND soal_id = p_soal_id;

    v_selesai := NOT EXISTS (SELECT 1 FROM latihan_jawaban WHERE sesi_id = p_sesi_id AND dijawab_pada IS NULL);
    IF v_selesai THEN
        UPDATE latihan_sesi SET status = 'selesai', selesai_pada = clock_timestamp() WHERE id = p_sesi_id;
    END IF;

    RETURN jsonb_build_object('status', 'dicatat', 'selesai', v_selesai);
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

    SELECT count(*) INTO v_punya FROM latihan_sesi WHERE pemilik_tipe = 'siswa' AND pemilik_id = p_user_id;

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

-- Baca sesi MILIK pemanggil (tanpa isi soal/kunci). Status: ok | tidak_ditemukan.
CREATE OR REPLACE FUNCTION latihan_baca_sesi(p_sesi_id UUID, p_pemilik_tipe TEXT, p_pemilik_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_hasil JSONB;
BEGIN
    SELECT jsonb_build_object(
        'status', 'ok',
        'sesi', jsonb_build_object('id', s.id, 'subtes_id', s.subtes_id, 'subtes_nama', t.nama,
                                   'status', s.status, 'jumlah_soal', s.jumlah_soal),
        'jawaban', (SELECT jsonb_agg(jsonb_build_object('soal_id', j.soal_id, 'urutan', j.urutan,
                                      'jawaban', j.jawaban, 'benar', j.benar,
                                      'dijawab', j.dijawab_pada IS NOT NULL) ORDER BY j.urutan)
                    FROM latihan_jawaban j WHERE j.sesi_id = s.id))
    INTO v_hasil
    FROM latihan_sesi s
    JOIN subtes t ON t.id = s.subtes_id
    WHERE s.id = p_sesi_id AND s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id;

    RETURN coalesce(v_hasil, jsonb_build_object('status', 'tidak_ditemukan'));
END $$;

-- Catat satu percobaan dan jawab boleh/tidak. ATOMIK: hitung & catat dalam satu
-- INSERT ... ON CONFLICT DO UPDATE (baris kunci terkunci, permintaan serentak antre).
-- Jendela tetap: mulai pada percobaan pertama, tidak memanjang; penghitung berhenti di batas+1.
CREATE OR REPLACE FUNCTION latihan_batas_laju(
    p_kunci TEXT,
    p_batas INT,
    p_jendela_detik INT,
    p_peluang_bersih DOUBLE PRECISION DEFAULT 0.01
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_jumlah INT;
BEGIN
    IF p_kunci IS NULL OR length(p_kunci) NOT BETWEEN 1 AND 200 OR p_batas IS NULL OR p_batas < 1
       OR p_jendela_detik IS NULL OR p_jendela_detik < 1 THEN
        RAISE EXCEPTION 'latihan_batas_laju: input tidak valid';
    END IF;

    INSERT INTO latihan_laju AS l (kunci, jumlah, berakhir_pada)
    VALUES (p_kunci, 1, now() + make_interval(secs => p_jendela_detik))
    ON CONFLICT (kunci) DO UPDATE
    SET jumlah = CASE WHEN l.berakhir_pada <= now() THEN 1 ELSE least(l.jumlah, p_batas) + 1 END,
        berakhir_pada = CASE WHEN l.berakhir_pada <= now() THEN excluded.berakhir_pada ELSE l.berakhir_pada END
    RETURNING l.jumlah INTO v_jumlah;

    -- Sesekali buang baris kedaluwarsa. SKIP LOCKED: tidak menunggu (dan tidak deadlock).
    IF random() < p_peluang_bersih THEN
        DELETE FROM latihan_laju WHERE kunci IN (
            SELECT kunci FROM latihan_laju WHERE berakhir_pada <= now() LIMIT 500 FOR UPDATE SKIP LOCKED
        );
    END IF;

    RETURN v_jumlah <= p_batas;
END $$;

-- ============================================================================
-- 4. HAK EXECUTE: hanya service_role
-- ============================================================================
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('latihan_mulai', 'latihan_catat_jawaban', 'latihan_klaim_anon', 'latihan_baca_sesi',
                            'latihan_batas_laju', 'latihan_jawaban_terkunci')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;
