-- Migration: Latihan Siswa — prioritas soal yang dulu salah + komposisi tingkat kesulitan.
--
-- Isi: latihan_mulai diganti (parameter baru p_komposisi JSONB DEFAULT NULL). Tanpa tabel/kolom baru.
--   * Prioritas: belum pernah muncul -> jawaban terakhir salah -> pernah benar; acak di tiap kelompok.
--   * p_komposisi NULL = tanpa aturan kesulitan.
-- Fungsi lama (5 parameter) DIHAPUS supaya tidak ada dua versi; pemanggil lama (tanpa p_komposisi) tetap
-- jalan lewat nilai bawaan, jadi SQL ini boleh dijalankan SEBELUM kode baru dideploy.
-- Prasyarat: db/add_latihan_siswa.sql. Idempotent.
--
-- DRY-RUN sebelum COMMIT (SQL Editor, satu kali eksekusi):
--     BEGIN;
--     <isi file ini TANPA baris BEGIN; dan ROLLBACK;>
--     <isi db/test_latihan_siswa_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "LATIHAN SISWA DRY-RUN [v1]: SEMUA SKENARIO LULUS".
-- Verifikasi sesudah COMMIT: db/add_latihan_pemilihan_verify.sql.
-- Pembatalan: db/add_latihan_pemilihan_rollback.sql.

BEGIN;

DO $cek$
BEGIN
    IF to_regprocedure('public.latihan_mulai(text,uuid,uuid,integer,integer,jsonb,text)') IS NOT NULL THEN
        RAISE EXCEPTION 'db/add_latihan_akses.sql sudah terpasang: file ini akan membuat latihan_mulai versi ganda.';
    END IF;
END $cek$;

-- ============================== MIGRASI ==============================
DROP FUNCTION IF EXISTS latihan_mulai(TEXT, UUID, UUID, INT, INT);

-- Mulai (atau lanjutkan) latihan. Status: dimulai | dilanjutkan | kuota_habis |
-- soal_belum_tersedia | input_tidak_valid. Satu transaksi, dikunci per pemilik.
CREATE OR REPLACE FUNCTION latihan_mulai(
    p_pemilik_tipe TEXT,
    p_pemilik_id UUID,
    p_subtes_id UUID,
    p_jumlah INT DEFAULT 5,
    p_batas_total INT DEFAULT NULL,
    -- {"mudah": a, "sedang": b, "hots": c}; jumlahnya <= p_jumlah. NULL = tanpa aturan kesulitan.
    p_komposisi JSONB DEFAULT NULL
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

    -- (c) soal terbit; prioritas: belum pernah muncul -> jawaban TERAKHIR salah (atau muncul tanpa
    --     dijawab) -> pernah dijawab benar; acak di tiap kelompok. Per keluarga: revisi soal = soal yang sama.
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
    ), bertingkat AS (
        SELECT k.*, row_number() OVER (PARTITION BY k.tingkat_kesulitan ORDER BY k.kelompok, k.acak) AS ke
        FROM kandidat k
    ), pilih AS (
        -- Jatah komposisi tiap tingkat diisi dulu; sisanya (termasuk kekurangan satu tingkat) dari
        -- tingkat mana pun menurut prioritas. p_komposisi NULL: kunci pertama sama untuk semua soal.
        SELECT t.id, t.kelompok FROM bertingkat t
        ORDER BY coalesce(t.ke <= (p_komposisi->>t.tingkat_kesulitan)::int, false) DESC, t.kelompok, t.acak
        LIMIT p_jumlah
    )
    SELECT array_agg(p.id ORDER BY random()), count(*) FILTER (WHERE p.kelompok = 0)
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

REVOKE ALL ON FUNCTION latihan_mulai(TEXT, UUID, UUID, INT, INT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION latihan_mulai(TEXT, UUID, UUID, INT, INT, JSONB) TO service_role;

-- Harapan: 1 baris; anon = false, authenticated = false, service_role = true.
SELECT p.oid::regprocedure AS fungsi,
       has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  AS service_role
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname = 'latihan_mulai';

NOTIFY pgrst, 'reload schema';

-- Latihan: ROLLBACK (tidak ada yang tersimpan). Setelah hasilnya sesuai, ganti ke COMMIT dan jalankan ulang.
ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
