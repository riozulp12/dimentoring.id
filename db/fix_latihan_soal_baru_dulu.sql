-- Migration: soal yang belum pernah muncul SELALU didahulukan di latihan_mulai + hitungan soal baru untuk kartu subtes.
-- Dasar: latihan_mulai di db/add_latihan_3a.sql (tanda tangan, SECURITY DEFINER, dan hak eksekusi sama). Yang berubah
-- HANYA urutan di CTE pilih. Sebelumnya jatah komposisi didahulukan, sehingga soal bisa berulang padahal tingkat lain
-- masih punya soal baru.
-- Isi: (1) latihan_mulai (diganti); (2) latihan_soal_baru (baru, hanya baca).
-- Tidak ada perubahan tabel/kolom. Idempoten. Aman untuk kode lama (respons latihan_mulai sama) dan kode baru aman
-- sebelum file ini dijalankan (pesan stok saja yang tidak tampil). Preview dan Production satu database.
--
-- DRY-RUN sebelum COMMIT (SQL Editor, satu kali eksekusi):
--     BEGIN;
--     <isi file ini TANPA baris BEGIN; dan ROLLBACK;>
--     <isi db/test_latihan_soal_baru_dulu_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "SOAL BARU DRY-RUN B1..B6: LULUS".
-- Lalu jalankan file ini apa adanya (berakhir ROLLBACK = latihan), dan setelah yakin ganti baris terakhir ke COMMIT.
-- Verifikasi sesudah COMMIT: db/fix_latihan_soal_baru_dulu_verify.sql. Pembatalan: ..._rollback.sql.
-- Bila db/add_latihan_3a.sql dijalankan ulang, jalankan file ini lagi sesudahnya.

BEGIN;

DO $cek$
BEGIN
    IF to_regprocedure('public.latihan_bonus_terpakai_sejak(uuid,uuid,timestamptz)') IS NULL THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_3a.sql dulu.';
    END IF;
END $cek$;

-- ---------------------------------------------------------------- 1. latihan_mulai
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
    v_bonus BOOLEAN := false;          -- sesi ini memakai kuota bonus kelas
    v_bonus_ada BOOLEAN := false;      -- punya bonus sah (walau kuotanya habis)
    v_sisa INT;
    v_masa TIMESTAMPTZ;                -- awal masa bonus, dihitung SEKALI per panggilan (v_masa_ada = sudah dihitung)
    v_masa_ada BOOLEAN := false;
    v_sumber TEXT;
    v_tingkat RECORD;
    v_sesi_bonus BOOLEAN;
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

    -- (a) lanjutkan sesi berjalan di subtes yang sama: tidak memakai kuota (gratis maupun bonus).
    SELECT s.id, s.memakai_bonus_kelas INTO v_sesi_id, v_sesi_bonus FROM latihan_sesi s
    WHERE s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id
      AND s.subtes_id = p_subtes_id AND s.status = 'berjalan'
    ORDER BY s.dibuat_pada DESC, s.id
    LIMIT 1;
    IF FOUND THEN
        IF v_sesi_bonus THEN
            v_masa := latihan_masa_bonus(p_pemilik_id);
            v_masa_ada := true;
        END IF;
        RETURN jsonb_build_object('status', 'dilanjutkan', 'sesi_id', v_sesi_id,
                                  'stok_menipis', false, 'terpakai', v_terpakai)
               || CASE WHEN v_sesi_bonus THEN jsonb_build_object(
                          'bonus_kuota', latihan_bonus_kuota(),
                          'bonus_sisa', CASE WHEN v_masa IS NULL THEN 0
                                             ELSE greatest(latihan_bonus_kuota()
                                                           - latihan_bonus_terpakai_sejak(p_pemilik_id, p_subtes_id, v_masa), 0) END)
                       ELSE '{}'::jsonb END;
    END IF;

    -- (b) akses berbayar/admin melewati kuota; bonus kelas dibatasi kuota soal berbeda; tanpa akses, kuota gratis.
    --     Urutan: reguler berbayar, reguler bonus (bila sisa > 0), hots berbayar.
    IF p_pemilik_tipe = 'siswa' THEN
        FOR v_tingkat IN
            SELECT t.tingkat FROM (VALUES ('reguler', 1), ('hots', 2)) AS t(tingkat, urut)
            WHERE (p_tingkat IS NULL OR t.tingkat = p_tingkat)
            ORDER BY t.urut
        LOOP
            v_sumber := latihan_sumber_akses(p_pemilik_id, p_subtes_id, v_tingkat.tingkat);
            IF v_sumber = 'berbayar' THEN
                v_akses := v_tingkat.tingkat;
                EXIT;
            ELSIF v_sumber = 'bonus_kelas' THEN
                v_bonus_ada := true;
                IF NOT v_masa_ada THEN
                    v_masa := latihan_masa_bonus(p_pemilik_id);
                    v_masa_ada := true;
                END IF;
                -- Sama dengan latihan_bonus_sisa(), tetapi memakai masa bonus yang sudah dihitung (NULL = tanpa bonus sah).
                v_sisa := CASE WHEN v_masa IS NULL THEN NULL
                               ELSE greatest(latihan_bonus_kuota()
                                             - latihan_bonus_terpakai_sejak(p_pemilik_id, p_subtes_id, v_masa), 0) END;
                IF v_sisa > 0 THEN
                    v_akses := v_tingkat.tingkat;
                    v_bonus := true;
                    EXIT;
                END IF;
            END IF;
        END LOOP;
    END IF;
    IF v_akses IS NOT NULL THEN
        v_jumlah := coalesce((SELECT g.jumlah_soal_paket FROM pengaturan_latihan_subtes g
                              WHERE g.subtes_id = p_subtes_id), 20);
        IF v_bonus THEN
            v_jumlah := least(v_jumlah, v_sisa);
        END IF;
        v_komposisi := CASE v_akses
            WHEN 'reguler' THEN jsonb_build_object('mudah', (v_jumlah + 1) / 2, 'sedang', v_jumlah / 2)
        END;
    ELSIF v_bonus_ada AND (p_tingkat IS NOT NULL OR v_terpakai >= p_batas_total) THEN
        -- Bonus kelas habis, tanpa akses bayar/admin: tingkat diminta eksplisit atau jatah gratis habis = kuota_bonus_habis.
        -- Selain itu (jatah gratis 7 latihan masih ada) jatuh ke latihan gratis seperti siswa tanpa kelas.
        RETURN jsonb_build_object('status', 'kuota_bonus_habis', 'terpakai', v_terpakai,
                                  'bonus_kuota', latihan_bonus_kuota(), 'bonus_sisa', 0);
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
        -- Soal yang belum pernah muncul (kelompok 0) SELALU didahulukan, baru jatah komposisi tiap tingkat; sisanya dari
        -- tingkat mana pun menurut prioritas. Komposisi bergeser bila soal baru satu tingkat habis.
        SELECT t.id, t.kelompok FROM bertingkat t
        ORDER BY (t.kelompok = 0) DESC, coalesce(t.ke <= (v_komposisi->>t.tingkat_kesulitan)::int, false) DESC, t.kelompok, t.acak
        LIMIT v_jumlah
    )
    SELECT array_agg(p.id ORDER BY random()), count(*) FILTER (WHERE p.kelompok = 0)
    INTO v_soal, v_baru
    FROM pilih p;

    IF v_soal IS NULL THEN
        RETURN jsonb_build_object('status', 'soal_belum_tersedia', 'terpakai', v_terpakai);
    END IF;

    -- (d) sesi + baris jawaban. Sesi bonus ditandai (sumber_akses tetap 'berbayar': tidak memakan jatah gratis).
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal, sumber_akses, memakai_bonus_kelas)
    VALUES (p_pemilik_tipe, p_pemilik_id, p_subtes_id, array_length(v_soal, 1),
            CASE WHEN v_akses IS NULL THEN 'gratis' ELSE 'berbayar' END, v_bonus)
    RETURNING id INTO v_sesi_id;

    INSERT INTO latihan_jawaban (sesi_id, soal_id, urutan)
    SELECT v_sesi_id, u.soal_id, u.urutan FROM unnest(v_soal) WITH ORDINALITY AS u(soal_id, urutan);

    RETURN jsonb_build_object('status', 'dimulai', 'sesi_id', v_sesi_id,
                              'stok_menipis', v_baru < v_jumlah,
                              'terpakai', v_terpakai + CASE WHEN v_akses IS NULL THEN 1 ELSE 0 END)
           || CASE WHEN v_bonus THEN jsonb_build_object(
                      'bonus_kuota', latihan_bonus_kuota(),
                      'bonus_sisa', CASE WHEN v_masa IS NULL THEN 0
                                         ELSE greatest(latihan_bonus_kuota()
                                                       - latihan_bonus_terpakai_sejak(p_pemilik_id, p_subtes_id, v_masa), 0) END)
                   ELSE '{}'::jsonb END;
END $$;

-- ---------------------------------------------------------------- 2. latihan_soal_baru (hanya baca)
-- Untuk SATU pemilik: subtes yang latihan BERIKUTNYA akan memuat soal ulang, beserta sisa soal barunya. Baris hanya ada
-- bila soal baru (per keluarga_id) < jumlah soal per latihan DAN ada soal yang sudah pernah muncul di kumpulan itu.
-- Sumber akses mengikuti latihan_mulai tanpa p_tingkat: reguler (bayar/admin, lalu bonus bila sisa > 0), hots, gratis.
-- Kuota gratis tidak diperiksa di sini (kartu yang jatahnya habis tidak menampilkan pesan).
CREATE OR REPLACE FUNCTION latihan_soal_baru(p_pemilik_tipe TEXT, p_pemilik_id UUID, p_jumlah_gratis INT DEFAULT 5)
RETURNS TABLE (subtes_id UUID, baru INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH akses AS MATERIALIZED (
        SELECT a.tingkat, a.cakupan, a.subtes_id, a.sumber
        FROM latihan_akses_berlaku(p_pemilik_id) a
        WHERE p_pemilik_tipe = 'siswa'
    ), masa AS MATERIALIZED (
        SELECT latihan_masa_bonus(p_pemilik_id) AS awal
        WHERE EXISTS (SELECT 1 FROM akses a WHERE a.sumber = 'bonus_kelas')
    ), pernah AS MATERIALIZED (
        SELECT DISTINCT b.keluarga_id
        FROM latihan_sesi s
        JOIN latihan_jawaban j ON j.sesi_id = s.id
        JOIN soal_bank b ON b.id = j.soal_id
        WHERE (s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
           OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id)
    ), rencana AS (
        SELECT s.id AS subtes_id, p.tingkat, p.sisa
        FROM subtes s
        LEFT JOIN LATERAL (
            SELECT t.tingkat, k.sisa
            FROM (VALUES ('reguler', 1), ('hots', 2)) AS t(tingkat, urut)
            CROSS JOIN LATERAL (
                SELECT coalesce(bool_or(a.sumber IN ('bayar', 'admin')), false) AS bayar,
                       coalesce(bool_or(a.sumber = 'bonus_kelas'), false) AS bonus
                FROM akses a
                WHERE a.tingkat = t.tingkat AND (a.cakupan = 'semua' OR a.subtes_id = s.id)
            ) x
            CROSS JOIN LATERAL (
                SELECT CASE WHEN x.bonus AND NOT x.bayar THEN
                           (SELECT greatest(latihan_bonus_kuota()
                                            - latihan_bonus_terpakai_sejak(p_pemilik_id, s.id, m.awal), 0)
                            FROM masa m WHERE m.awal IS NOT NULL)
                       END AS sisa
            ) k
            WHERE x.bayar OR k.sisa > 0
            ORDER BY t.urut
            LIMIT 1
        ) p ON true
        WHERE s.kategori::text IN ('tps', 'literasi')
    ), hitung AS (
        SELECT r.subtes_id,
               -- least() mengabaikan NULL: sisa hanya terisi untuk bonus kelas.
               CASE WHEN r.tingkat IS NULL THEN p_jumlah_gratis
                    ELSE least(coalesce((SELECT g.jumlah_soal_paket FROM pengaturan_latihan_subtes g
                                         WHERE g.subtes_id = r.subtes_id), 20), r.sisa)
               END AS per_sesi,
               count(*) FILTER (WHERE p.keluarga_id IS NULL)::int AS baru,
               count(*)::int AS stok
        FROM rencana r
        JOIN soal_bank b ON b.subtes_id = r.subtes_id AND b.status = 'terpublikasi'
             AND (r.tingkat IS NULL OR (b.tingkat_kesulitan = 'hots') = (r.tingkat = 'hots'))
        LEFT JOIN pernah p ON p.keluarga_id = b.keluarga_id
        GROUP BY r.subtes_id, r.tingkat, r.sisa
    )
    SELECT h.subtes_id, h.baru FROM hitung h WHERE h.baru < h.per_sesi AND h.baru < h.stok;
$$;

-- ---------------------------------------------------------------- hak eksekusi (hanya service_role)
REVOKE ALL ON FUNCTION latihan_mulai(TEXT, UUID, UUID, INT, INT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION latihan_mulai(TEXT, UUID, UUID, INT, INT, JSONB, TEXT) TO service_role;
REVOKE ALL ON FUNCTION latihan_soal_baru(TEXT, UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION latihan_soal_baru(TEXT, UUID, INT) TO service_role;

NOTIFY pgrst, 'reload schema';

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
