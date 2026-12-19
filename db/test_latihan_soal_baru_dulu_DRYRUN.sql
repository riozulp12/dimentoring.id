-- Skenario uji DRY-RUN untuk db/fix_latihan_soal_baru_dulu.sql (soal baru didahulukan, latihan_soal_baru).
--
-- CARA: tempel file ini UTUH ke Supabase SQL Editor, jalankan SEKALI. "Success. No rows returned" = LULUS.
--       Galat "DRY-RUN GAGAL: ..." = tidak lulus (tidak ada yang berubah).
--
-- Berdiri sendiri: definisi kedua fungsi (salinan persis dari migrasinya), fungsi bantu (pg_temp, berawalan sb_), dan
-- akun/subtes/soal/akses/sesi tiruan semuanya dibuat di dalam satu sub-transaksi yang SELALU dibatalkan lewat SIDR2.
-- Tidak ada perubahan permanen, boleh dijalankan berulang, sebelum maupun sesudah migrasi. Syarat: db/add_latihan_3a.sql
-- sudah terpasang. Yang diuji adalah definisi di file ini; status fungsi terpasang dicek dengan file _verify.sql.
--
-- Peta: B1 soal baru didahulukan walau komposisi mudah/sedang timpang; soal ulang hanya sesudah SEMUA soal baru habis
--       B2 akses HOTS saja: hanya soal hots, yang baru dulu
--       B3 latihan gratis (semua tingkat), anonim, tanpa kebocoran antar pemilik
--       B4 sesi berjalan dilanjutkan; dua pemanggilan mendapat sesi yang sama; kunci per pemilik terpasang
--       B5 latihan_soal_baru: tanpa peringatan palsu saat stok kecil tetapi belum ada yang pernah muncul; bonus kelas
--       B6 SECURITY DEFINER, EXECUTE hanya service_role, satu versi latihan_mulai
--     Catatan: SQL Editor satu koneksi, jadi dua panggilan benar-benar paralel tidak bisa diuji di sini.

DO $dryrun$
DECLARE
    adm UUID; u UUID; lain UUID; tamu UUID; s UUID; r JSONB; r2 JSONB;
    v_kunci BIGINT; v_kelas UUID; v_e UUID; f RECORD;
BEGIN
  BEGIN  -- pembungkus: semua di bawah ini dibatalkan
    IF to_regprocedure('public.latihan_bonus_terpakai_sejak(uuid,uuid,timestamptz)') IS NULL THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_3a.sql dulu.';
    END IF;

    -- ============ definisi yang diuji (salinan db/fix_latihan_soal_baru_dulu.sql) ============
    EXECUTE $ddl$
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
$ddl$;
    EXECUTE $ddl$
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
$ddl$;
    EXECUTE $ddl$
REVOKE ALL ON FUNCTION latihan_mulai(TEXT, UUID, UUID, INT, INT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION latihan_mulai(TEXT, UUID, UUID, INT, INT, JSONB, TEXT) TO service_role;
REVOKE ALL ON FUNCTION latihan_soal_baru(TEXT, UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION latihan_soal_baru(TEXT, UUID, INT) TO service_role;
$ddl$;

    -- ============ fungsi bantu ============
    EXECUTE $ddl$
CREATE FUNCTION pg_temp.sb_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: % — diharapkan %, dapat %',
            p_pesan, coalesce(p_harap, '<NULL>'), coalesce(p_dapat, '<NULL>');
    END IF;
END $$;

CREATE FUNCTION pg_temp.sb_akun(p_peran TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO users (nama, email, password_hash)
    VALUES ('DRYRUN sb', 'dryrun-sb-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', 'x')
    RETURNING id INTO v;
    EXECUTE format('INSERT INTO user_roles (user_id, role_type, status) VALUES (%L, %L, %L)', v, p_peran, 'active');
    RETURN v;
END $$;

-- Subtes tiruan dengan soal terbit: p_mudah, p_sedang, p_hots.
CREATE FUNCTION pg_temp.sb_subtes(p_admin UUID, p_nama TEXT, p_mudah INT, p_sedang INT, p_hots INT)
RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
    v_subtes UUID;
    r JSONB;
BEGIN
    EXECUTE format('INSERT INTO subtes (nama, kategori) VALUES (%L, %L) RETURNING id', p_nama, 'tps') INTO v_subtes;
    r := studio_soal_impor_admin(p_admin, jsonb_build_object('soal', (
        SELECT jsonb_agg(jsonb_build_object(
            'subtes_id', v_subtes, 'tipe', 'pilihan_ganda', 'redaksi', p_nama || ' nomor ' || n,
            'konten', '{"v":1,"opsi":[{"label":"A","teks":"1"},{"label":"B","teks":"2"},{"label":"C","teks":"3"},{"label":"D","teks":"4"},{"label":"E","teks":"5"}]}'::jsonb,
            'kunci', '{"v":1,"opsi":"C"}'::jsonb, 'pembahasan', 'Dua ditambah satu sama dengan tiga.',
            'sumber_rujukan', 'Buatan sendiri', 'tingkat_kesulitan',
            CASE WHEN n <= p_mudah THEN 'mudah' WHEN n <= p_mudah + p_sedang THEN 'sedang' ELSE 'hots' END))
        FROM generate_series(1, p_mudah + p_sedang + p_hots) AS n)));
    PERFORM pg_temp.sb_cek(r->>'status', 'disimpan', 'siapkan soal ' || p_nama);
    PERFORM studio_soal_terbitkan_admin(p_admin, (SELECT array_agg(id) FROM soal_bank WHERE subtes_id = v_subtes), NULL);
    RETURN v_subtes;
END $$;

-- Riwayat tiruan: p_n soal tingkat p_tingkat sudah pernah muncul (tidak memakai jatah gratis).
CREATE FUNCTION pg_temp.sb_pernah(p_tipe TEXT, p_pemilik UUID, p_subtes UUID, p_tingkat TEXT, p_n INT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal, sumber_akses, status, selesai_pada)
    VALUES (p_tipe, p_pemilik, p_subtes, p_n, 'berbayar', 'selesai', clock_timestamp())
    RETURNING id INTO v;
    INSERT INTO latihan_jawaban (sesi_id, soal_id, urutan)
    SELECT v, x.id, row_number() OVER ()
    FROM (SELECT id FROM soal_bank WHERE subtes_id = p_subtes AND tingkat_kesulitan = p_tingkat ORDER BY id LIMIT p_n) x;
END $$;

-- "mudah/sedang/hots baru=N": isi satu sesi; N = soal yang belum pernah muncul di sesi pemilik sebelum sesi ini.
CREATE FUNCTION pg_temp.sb_isi(p_sesi TEXT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT format('%s/%s/%s baru=%s',
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'mudah'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'sedang'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'hots'),
                  count(*) FILTER (WHERE NOT EXISTS (
                      SELECT 1 FROM latihan_sesi l JOIN latihan_jawaban k ON k.sesi_id = l.id
                      WHERE l.pemilik_id = s.pemilik_id AND l.id <> s.id AND l.dibuat_pada < s.dibuat_pada
                        AND k.soal_id = j.soal_id)))
    FROM latihan_sesi s JOIN latihan_jawaban j ON j.sesi_id = s.id JOIN soal_bank b ON b.id = j.soal_id
    WHERE s.id = p_sesi::uuid;
$$;

CREATE FUNCTION pg_temp.sb_selesai(p_pemilik UUID) RETURNS VOID LANGUAGE sql AS $$
    UPDATE latihan_sesi SET status = 'selesai', selesai_pada = clock_timestamp() WHERE pemilik_id = p_pemilik AND status = 'berjalan';
$$;

-- Peringatan untuk satu subtes; NULL = tidak ada peringatan.
CREATE FUNCTION pg_temp.sb_n(p_tipe TEXT, p_pemilik UUID, p_subtes UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT baru::text FROM latihan_soal_baru(p_tipe, p_pemilik, 5) WHERE subtes_id = p_subtes;
$$;

CREATE FUNCTION pg_temp.sb_beri(p_admin UUID, p_siswa UUID, p_subtes UUID, p_tingkat TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_temp.sb_cek(latihan_beri_akses_admin(p_admin, p_siswa, p_subtes, p_tingkat, now() + interval '1 day', 'dryrun')->>'status',
                           'ok', 'beri akses ' || p_tingkat);
END $$;
$ddl$;

    -- ============ skenario ============
  BEGIN
    adm := pg_temp.sb_akun('admin');
    u := pg_temp.sb_akun('student');
    s := pg_temp.sb_subtes(adm, 'DRYRUN B1', 30, 10, 0);
    PERFORM pg_temp.sb_beri(adm, u, s, 'reguler');
    PERFORM pg_temp.sb_pernah('siswa', u, s, 'sedang', 10);
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('siswa', u, s), NULL, 'B1: 30 soal baru, 20 per sesi: tanpa peringatan');
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.sb_cek(pg_temp.sb_isi(r->>'sesi_id'), '20/0/0 baru=20', 'B1: semua sedang sudah pernah -> 20 mudah baru');
    PERFORM pg_temp.sb_selesai(u);
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('siswa', u, s), '10', 'B1: tinggal 10 soal baru');
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.sb_cek(split_part(pg_temp.sb_isi(r->>'sesi_id'), ' ', 2), 'baru=10', 'B1: 10 soal baru terakhir ikut semua');
    PERFORM pg_temp.sb_cek(r->>'stok_menipis', 'true', 'B1: stok_menipis tetap dikembalikan');
    PERFORM pg_temp.sb_selesai(u);
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('siswa', u, s), '0', 'B1: semua sudah pernah');
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.sb_cek(pg_temp.sb_isi(r->>'sesi_id'), '10/10/0 baru=0', 'B1: baru sesudah habis mengulang, komposisi kembali');
    RAISE NOTICE 'SOAL BARU DRY-RUN B1: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;

  BEGIN
    adm := pg_temp.sb_akun('admin');
    u := pg_temp.sb_akun('student');
    s := pg_temp.sb_subtes(adm, 'DRYRUN B2', 5, 5, 25);
    PERFORM pg_temp.sb_beri(adm, u, s, 'hots');
    PERFORM pg_temp.sb_pernah('siswa', u, s, 'hots', 15);
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('siswa', u, s), '10', 'B2: hitungan hanya soal hots');
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.sb_cek(pg_temp.sb_isi(r->>'sesi_id'), '0/0/20 baru=10', 'B2: hots saja, yang baru semua ikut');
    RAISE NOTICE 'SOAL BARU DRY-RUN B2: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;

  BEGIN
    adm := pg_temp.sb_akun('admin');
    u := pg_temp.sb_akun('student');
    lain := pg_temp.sb_akun('student');
    tamu := gen_random_uuid();
    s := pg_temp.sb_subtes(adm, 'DRYRUN B3', 3, 3, 3);
    PERFORM pg_temp.sb_pernah('siswa', u, s, 'mudah', 3);
    PERFORM pg_temp.sb_pernah('siswa', u, s, 'sedang', 3);
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('siswa', u, s), '3', 'B3: gratis, tinggal 3 soal baru');
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('siswa', lain, s), NULL, 'B3: riwayat tidak bocor ke siswa lain');
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('anon', tamu, s), NULL, 'B3: riwayat tidak bocor ke pengunjung');
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.sb_cek(pg_temp.sb_isi(r->>'sesi_id'), split_part(pg_temp.sb_isi(r->>'sesi_id'), ' ', 1) || ' baru=3',
                           'B3: gratis memuat semua soal baru dulu');
    PERFORM pg_temp.sb_cek((SELECT jumlah_soal::text || ' ' || sumber_akses FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid),
                           '5 gratis', 'B3: tetap 5 soal gratis');
    PERFORM pg_temp.sb_pernah('anon', tamu, s, 'mudah', 3);
    PERFORM pg_temp.sb_pernah('anon', tamu, s, 'sedang', 2);
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('anon', tamu, s), '4', 'B3: hitungan anonim memakai riwayatnya sendiri');
    RAISE NOTICE 'SOAL BARU DRY-RUN B3: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;

  BEGIN
    adm := pg_temp.sb_akun('admin');
    u := pg_temp.sb_akun('student');
    s := pg_temp.sb_subtes(adm, 'DRYRUN B4', 5, 5, 5);
    r := latihan_mulai('siswa', u, s, 5, 7);
    r2 := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.sb_cek(r->>'status', 'dimulai', 'B4: panggilan pertama');
    PERFORM pg_temp.sb_cek(r2->>'status', 'dilanjutkan', 'B4: panggilan kedua melanjutkan');
    PERFORM pg_temp.sb_cek(r2->>'sesi_id', r->>'sesi_id', 'B4: sesi yang sama');
    v_kunci := hashtextextended('latihan:siswa:' || u::text, 0);
    PERFORM pg_temp.sb_cek((SELECT (count(*) > 0)::text FROM pg_locks
                            WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND objsubid = 1
                              AND ((classid::bigint << 32) | objid::bigint) = v_kunci),
                           'true', 'B4: kunci advisory per pemilik dipegang sampai transaksi selesai');
    RAISE NOTICE 'SOAL BARU DRY-RUN B4: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;

  BEGIN
    adm := pg_temp.sb_akun('admin');
    u := pg_temp.sb_akun('student');
    s := pg_temp.sb_subtes(adm, 'DRYRUN B5', 4, 4, 4);
    PERFORM pg_temp.sb_beri(adm, u, s, 'reguler');
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('siswa', u, s), NULL, 'B5: stok 8 < 20 tetapi belum ada yang pernah: tidak akan mengulang');
    PERFORM pg_temp.sb_pernah('siswa', u, s, 'mudah', 2);
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('siswa', u, s), '6', 'B5: sudah ada yang pernah: peringatan 6');

    -- Bonus kelas: besar sesi = sisa kuota bonus, bukan 20.
    u := pg_temp.sb_akun('student');
    s := pg_temp.sb_subtes(adm, 'DRYRUN B5 bonus', 30, 10, 0);
    INSERT INTO kelas (nama, program_kategori, tingkat_kelas, kapasitas, jumlah_sesi)
    VALUES ('DRYRUN kelas sb', (enum_range(NULL::kelas_program))[1], (enum_range(NULL::tingkat_kelas))[1], 5, 10)
    RETURNING id INTO v_kelas;
    INSERT INTO enrollments (user_id, kelas_id, status_pembayaran) VALUES (u, v_kelas, 'lunas') RETURNING id INTO v_e;
    PERFORM pg_temp.sb_cek(latihan_beri_akses_bonus_kelas(v_e)->>'status', 'ok', 'B5: bonus kelas tercatat');
    PERFORM pg_temp.sb_pernah('siswa', u, s, 'mudah', 25);
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('siswa', u, s), '15', 'B5: 15 baru < 20 per sesi bonus');
    PERFORM pg_temp.sb_pernah('siswa', u, s, 'mudah', 5);
    PERFORM pg_temp.sb_cek(pg_temp.sb_n('siswa', u, s), '15', 'B5: soal yang sama tidak dihitung dua kali');
    RAISE NOTICE 'SOAL BARU DRY-RUN B5: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;

  FOR f IN SELECT p.oid::regprocedure AS sig, p.prosecdef FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname IN ('latihan_mulai', 'latihan_soal_baru') LOOP
      PERFORM pg_temp.sb_cek(f.prosecdef::text, 'true', 'B6: SECURITY DEFINER ' || f.sig);
      PERFORM pg_temp.sb_cek(concat_ws('/', has_function_privilege('anon', f.sig, 'EXECUTE')::text,
                             has_function_privilege('authenticated', f.sig, 'EXECUTE')::text,
                             has_function_privilege('service_role', f.sig, 'EXECUTE')::text),
                             'false/false/true', 'B6: hak eksekusi ' || f.sig);
  END LOOP;
  PERFORM pg_temp.sb_cek((SELECT count(*)::text FROM pg_proc WHERE proname = 'latihan_mulai'), '1', 'B6: satu versi latihan_mulai');
  RAISE NOTICE 'SOAL BARU DRY-RUN B6: LULUS';

    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $dryrun$;
