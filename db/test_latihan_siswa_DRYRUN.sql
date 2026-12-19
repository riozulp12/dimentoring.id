-- Skenario uji DRY-RUN untuk db/add_latihan_siswa.sql + db/add_latihan_pemilihan.sql. Aman dijalankan di database yang
-- SUDAH berisi data asli (subtes, akun, dan soal tiruan dibuat di sini lalu dibatalkan).
--
-- Database yang sudah memuat KEDUA migrasi: jalankan file ini saja.
-- Sebelum add_latihan_pemilihan.sql di-COMMIT: lihat petunjuk DRY-RUN di file itu.
--
-- Harapan: NOTICE "LATIHAN SISWA DRY-RUN [v1]: SEMUA SKENARIO LULUS". Satu skenario gagal =
-- RAISE EXCEPTION "DRY-RUN GAGAL [v1]: ...". Semua skenario berjalan di sub-transaksi yang
-- SELALU dibatalkan.

CREATE FUNCTION pg_temp.lt_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL [v1]: % — diharapkan %, dapat %',
            p_pesan, coalesce(p_harap, '<NULL>'), coalesce(p_dapat, '<NULL>');
    END IF;
END $$;

CREATE FUNCTION pg_temp.lt_status(p_hasil JSONB, p_harapan TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_hasil->>'status' IS DISTINCT FROM p_harapan THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL [v1]: % — diharapkan status %, dapat %', p_pesan, p_harapan, p_hasil;
    END IF;
END $$;

-- Subtes tiruan berisi p_jumlah soal terbit (lewat RPC Studio Soal, sama seperti jalur asli).
CREATE FUNCTION pg_temp.lt_subtes(p_admin UUID, p_nama TEXT, p_jumlah INT, p_tingkat TEXT[] DEFAULT ARRAY['mudah']) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
    v_subtes UUID;
    r JSONB;
    v_ids UUID[];
BEGIN
    INSERT INTO subtes (nama, kategori) VALUES (p_nama, 'tps') RETURNING id INTO v_subtes;
    IF p_jumlah = 0 THEN RETURN v_subtes; END IF;
    r := studio_soal_impor_admin(p_admin, jsonb_build_object('soal', (
        SELECT jsonb_agg(jsonb_build_object(
            'subtes_id', v_subtes, 'tipe', 'pilihan_ganda', 'redaksi', p_nama || ' nomor ' || n,
            'konten', '{"v":1,"opsi":[{"label":"A","teks":"1"},{"label":"B","teks":"2"},{"label":"C","teks":"3"},{"label":"D","teks":"4"},{"label":"E","teks":"5"}]}'::jsonb,
            'kunci', '{"v":1,"opsi":"C"}'::jsonb, 'pembahasan', 'Dua ditambah satu sama dengan tiga.',
            'sumber_rujukan', 'Buatan sendiri', 'tingkat_kesulitan', p_tingkat[1 + (n - 1) % array_length(p_tingkat, 1)]))
        FROM generate_series(1, p_jumlah) AS n)));
    PERFORM pg_temp.lt_status(r, 'disimpan', 'siapkan soal ' || p_nama);
    SELECT array_agg(id) INTO v_ids FROM soal_bank WHERE subtes_id = v_subtes;
    r := studio_soal_terbitkan_admin(p_admin, v_ids, NULL);
    PERFORM pg_temp.lt_cek((SELECT count(*)::text FROM soal_bank WHERE subtes_id = v_subtes AND status = 'terpublikasi'),
        p_jumlah::text, 'soal terbit ' || p_nama);
    RETURN v_subtes;
END $$;

CREATE FUNCTION pg_temp.lt_mulai(p_tipe TEXT, p_id UUID, p_subtes UUID) RETURNS JSONB LANGUAGE sql AS $$
    SELECT latihan_mulai(p_tipe, p_id, p_subtes, 5, CASE p_tipe WHEN 'anon' THEN 1 ELSE 7 END);
$$;

-- Jawab semua soal yang tersisa di satu sesi.
CREATE FUNCTION pg_temp.lt_selesaikan(p_sesi UUID, p_tipe TEXT, p_id UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    v_soal UUID;
BEGIN
    FOR v_soal IN SELECT soal_id FROM latihan_jawaban WHERE sesi_id = p_sesi AND dijawab_pada IS NULL ORDER BY urutan LOOP
        PERFORM pg_temp.lt_status(latihan_catat_jawaban(p_sesi, p_tipe, p_id, v_soal, '{"opsi":"C"}', true),
            'dicatat', 'selesaikan sesi');
    END LOOP;
END $$;

-- Mulai p_jumlah soal sebagai siswa (kuota dilonggarkan: yang diuji pemilihan soalnya).
CREATE FUNCTION pg_temp.lt_pilih(p_id UUID, p_subtes UUID, p_jumlah INT, p_komposisi JSONB DEFAULT NULL) RETURNS UUID
LANGUAGE plpgsql AS $$
DECLARE
    r JSONB;
BEGIN
    r := latihan_mulai('siswa', p_id, p_subtes, p_jumlah, 100, p_komposisi);
    PERFORM pg_temp.lt_status(r, 'dimulai', 'mulai untuk uji pemilihan');
    RETURN (r->>'sesi_id')::uuid;
END $$;

-- Jawab semua soal sesi; soal di p_salah dijawab salah.
CREATE FUNCTION pg_temp.lt_jawab(p_sesi UUID, p_id UUID, p_salah UUID[] DEFAULT '{}') RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    v_soal UUID;
BEGIN
    FOR v_soal IN SELECT soal_id FROM latihan_jawaban WHERE sesi_id = p_sesi ORDER BY urutan LOOP
        PERFORM pg_temp.lt_status(latihan_catat_jawaban(p_sesi, 'siswa', p_id, v_soal, '{"opsi":"C"}',
            NOT (v_soal = ANY(p_salah))), 'dicatat', 'jawab untuk uji pemilihan');
    END LOOP;
    PERFORM pg_sleep(0.01);   -- sesi berikutnya pasti berwaktu lebih baru
END $$;

CREATE FUNCTION pg_temp.lt_isi(p_sesi UUID) RETURNS UUID[] LANGUAGE sql AS $$
    SELECT array_agg(soal_id ORDER BY soal_id) FROM latihan_jawaban WHERE sesi_id = p_sesi;
$$;

CREATE FUNCTION pg_temp.lt_tingkat(p_sesi UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT format('%s/%s/%s', count(*) FILTER (WHERE b.tingkat_kesulitan = 'mudah'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'sedang'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'hots'))
    FROM latihan_jawaban j JOIN soal_bank b ON b.id = j.soal_id WHERE j.sesi_id = p_sesi;
$$;

DO $$
DECLARE
    adm UUID; siswa UUID := gen_random_uuid(); siswa2 UUID := gen_random_uuid(); siswa3 UUID := gen_random_uuid();
    anon1 UUID := gen_random_uuid(); anon2 UUID := gen_random_uuid(); anon3 UUID := gen_random_uuid(); anon4 UUID := gen_random_uuid();
    sa UUID; sb UUID; sc UUID; sd UUID;
    sp UUID; sk UUID; sr UUID; pemilih UUID; salah UUID; salah2 UUID; sisa UUID; v_revisi UUID; v_admin2 UUID; v_komposisi JSONB;
    r JSONB; s1 UUID; s2 UUID; s3 UUID; s_b UUID; soal1 UUID;
    i INT; v_peran TEXT; v_sql TEXT; v_ditolak BOOLEAN;
    k TEXT := 'dryrun:' || gen_random_uuid()::text; v_hasil TEXT; v_akhir TIMESTAMPTZ;
BEGIN
  BEGIN
    -- ---- Struktur & hak ----
    PERFORM pg_temp.lt_cek((SELECT string_agg(format('%s=%s/%s', t.tablename, t.rowsecurity::text,
                              (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.tablename)),
                              ' ' ORDER BY t.tablename COLLATE "C")
                            FROM pg_tables t WHERE t.schemaname = 'public'
                              AND t.tablename IN ('latihan_sesi', 'latihan_jawaban', 'latihan_laju')),
        'latihan_jawaban=true/0 latihan_laju=true/0 latihan_sesi=true/0', 'RLS aktif tanpa policy');
    PERFORM pg_temp.lt_cek((SELECT string_agg(format('%s=%s/%s/%s', p.proname,
                              has_function_privilege('anon', p.oid, 'EXECUTE')::text,
                              has_function_privilege('authenticated', p.oid, 'EXECUTE')::text,
                              has_function_privilege('service_role', p.oid, 'EXECUTE')::text), ' ' ORDER BY p.proname COLLATE "C")
                            FROM pg_proc p WHERE p.proname IN ('latihan_baca_sesi', 'latihan_batas_laju', 'latihan_catat_jawaban',
                              'latihan_klaim_anon', 'latihan_mulai')),
        'latihan_baca_sesi=false/false/true latihan_batas_laju=false/false/true latihan_catat_jawaban=false/false/true latihan_klaim_anon=false/false/true latihan_mulai=false/false/true',
        'EXECUTE hanya service_role');
    PERFORM pg_temp.lt_cek((SELECT format('%s/%s', count(*),
                              count(*) FILTER (WHERE 'search_path=public, pg_temp' = ANY(coalesce(p.proconfig, '{}'))))
                            FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                            WHERE n.nspname = 'public' AND p.proname IN ('latihan_baca_sesi', 'latihan_batas_laju',
                              'latihan_catat_jawaban', 'latihan_jawaban_terkunci', 'latihan_klaim_anon', 'latihan_mulai')),
        '6/6', 'pg_temp di akhir search_path semua fungsi');
    PERFORM pg_temp.lt_cek((to_regclass('public.idx_lead_rate_limit_created_at') IS NOT NULL)::text, 'true',
        'index created_at lead_rate_limit');

    -- Benar-benar dipanggil sebagai anon / authenticated: harus ditolak.
    FOREACH v_peran IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        FOREACH v_sql IN ARRAY ARRAY[
            'SELECT latihan_mulai(''anon'', gen_random_uuid(), gen_random_uuid(), 5, 1)',
            'SELECT latihan_catat_jawaban(gen_random_uuid(), ''anon'', gen_random_uuid(), gen_random_uuid(), ''{}'', true)',
            'SELECT latihan_klaim_anon(gen_random_uuid(), gen_random_uuid(), 7)',
            'SELECT latihan_baca_sesi(gen_random_uuid(), ''anon'', gen_random_uuid())',
            'SELECT latihan_batas_laju(''dryrun'', 1, 60)',
            'SELECT count(*) FROM latihan_sesi',
            'SELECT count(*) FROM latihan_jawaban',
            'SELECT count(*) FROM latihan_laju'] LOOP
            v_ditolak := false;
            BEGIN
                EXECUTE format('SET LOCAL ROLE %I', v_peran);
                EXECUTE v_sql;
                RAISE EXCEPTION USING ERRCODE = 'SIDR1';        -- lolos: batalkan SET ROLE dulu
            EXCEPTION
                WHEN insufficient_privilege THEN v_ditolak := true;
                WHEN SQLSTATE 'SIDR1' THEN v_ditolak := false;
            END;
            PERFORM pg_temp.lt_cek(v_ditolak::text, 'true', v_peran || ' ditolak: ' || v_sql);
        END LOOP;
    END LOOP;

    -- ---- Batas laju atomik: pemanggilan berurutan dalam satu transaksi ----
    v_hasil := '';
    FOR i IN 1..6 LOOP
        v_hasil := v_hasil || latihan_batas_laju(k, 3, 3600, 0)::text || ' ';
    END LOOP;
    PERFORM pg_temp.lt_cek(v_hasil, 'true true true false false false ', 'tiga diizinkan, selebihnya ditolak');
    PERFORM pg_temp.lt_cek((SELECT format('%s/%s', jumlah, (berakhir_pada = now() + interval '1 hour')::text)
                            FROM latihan_laju WHERE kunci = k), '4/true', 'penghitung berhenti di batas+1, jendela tidak memanjang');
    PERFORM pg_temp.lt_cek(latihan_batas_laju(k || ':lain', 3, 3600, 0)::text, 'true', 'kunci lain terpisah');
    UPDATE latihan_laju SET berakhir_pada = now() + interval '5 minutes' WHERE kunci = k;
    PERFORM latihan_batas_laju(k, 3, 3600, 0);
    SELECT berakhir_pada INTO v_akhir FROM latihan_laju WHERE kunci = k;
    PERFORM pg_temp.lt_cek((v_akhir = now() + interval '5 minutes')::text, 'true', 'panggilan di jendela berjalan tidak menggesernya');
    UPDATE latihan_laju SET berakhir_pada = now() - interval '1 second' WHERE kunci = k;
    PERFORM pg_temp.lt_cek(latihan_batas_laju(k, 3, 3600, 0)::text, 'true', 'jendela lewat: diizinkan lagi');
    PERFORM pg_temp.lt_cek((SELECT format('%s/%s', jumlah, (berakhir_pada > now())::text) FROM latihan_laju WHERE kunci = k),
        '1/true', 'jendela baru mulai dari 1');
    UPDATE latihan_laju SET berakhir_pada = now() - interval '1 second' WHERE kunci = k || ':lain';
    PERFORM latihan_batas_laju(k, 3, 3600, 0);
    PERFORM pg_temp.lt_cek((SELECT count(*)::text FROM latihan_laju WHERE kunci = k || ':lain'), '1', 'tanpa giliran bersih: baris lama tetap');
    PERFORM latihan_batas_laju(k, 3, 3600, 1);
    PERFORM pg_temp.lt_cek((SELECT format('%s/%s', count(*) FILTER (WHERE kunci = k || ':lain'), count(*) FILTER (WHERE kunci = k))
                            FROM latihan_laju), '0/1', 'bersih: baris kedaluwarsa dibuang, yang aktif tetap');
    FOREACH v_sql IN ARRAY ARRAY['SELECT latihan_batas_laju(NULL, 1, 60)', 'SELECT latihan_batas_laju('''', 1, 60)',
                                 'SELECT latihan_batas_laju(''x'', 0, 60)', 'SELECT latihan_batas_laju(''x'', 1, 0)'] LOOP
        v_ditolak := false;
        BEGIN
            EXECUTE v_sql;
        EXCEPTION WHEN raise_exception THEN v_ditolak := true;
        END;
        PERFORM pg_temp.lt_cek(v_ditolak::text, 'true', 'input tidak valid ditolak: ' || v_sql);
    END LOOP;

    -- ---- Data uji ----
    INSERT INTO users (nama, email, no_wa, password_hash)
    VALUES ('DRYRUN admin latihan', 'dryrun-latihan-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', NULL, 'x')
    RETURNING id INTO adm;
    INSERT INTO user_roles (user_id, role_type, status) VALUES (adm, 'admin', 'active');
    sa := pg_temp.lt_subtes(adm, 'DRYRUN Latihan A', 12);
    sb := pg_temp.lt_subtes(adm, 'DRYRUN Latihan B', 10);
    sc := pg_temp.lt_subtes(adm, 'DRYRUN Latihan C', 0);
    sd := pg_temp.lt_subtes(adm, 'DRYRUN Latihan D', 3);

    -- ---- Input & stok kosong ----
    PERFORM pg_temp.lt_status(latihan_mulai('anon', anon1, sa, 5, NULL), 'input_tidak_valid', 'tanpa batas');
    PERFORM pg_temp.lt_status(latihan_mulai('mentor', anon1, sa, 5, 1), 'input_tidak_valid', 'jenis pemilik asing');
    PERFORM pg_temp.lt_status(pg_temp.lt_mulai('anon', anon1, sc), 'soal_belum_tersedia', 'stok 0');
    PERFORM pg_temp.lt_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = anon1), '0', 'stok 0 tidak memakai kuota');

    -- ---- Mulai & lanjutkan ----
    r := pg_temp.lt_mulai('anon', anon1, sa);
    PERFORM pg_temp.lt_status(r, 'dimulai', 'sesi pertama');
    s1 := (r->>'sesi_id')::uuid;
    PERFORM pg_temp.lt_cek(format('%s/%s', r->>'terpakai', r->>'stok_menipis'), '1/false', 'kuota 1, stok cukup');
    PERFORM pg_temp.lt_cek((SELECT format('%s/%s/%s', count(*), count(DISTINCT soal_id), string_agg(urutan::text, ',' ORDER BY urutan))
                            FROM latihan_jawaban WHERE sesi_id = s1), '5/5/1,2,3,4,5', 'lima soal berurutan');
    r := pg_temp.lt_mulai('anon', anon1, sa);
    PERFORM pg_temp.lt_status(r, 'dilanjutkan', 'resume');
    PERFORM pg_temp.lt_cek(format('%s/%s', (r->>'sesi_id' = s1::text)::text, r->>'terpakai'), 'true/1', 'resume tanpa kuota');

    -- ---- Kuota anonim 1, lintas subtes ----
    PERFORM pg_temp.lt_status(pg_temp.lt_mulai('anon', anon1, sb), 'kuota_habis', 'ganti subtes memakai kuota yang sama');
    r := pg_temp.lt_mulai('anon', anon1, sa);
    PERFORM pg_temp.lt_cek(format('%s/%s', r->>'status', (r->>'sesi_id' = s1::text)::text), 'dilanjutkan/true',
        'resume tetap bisa saat kuota habis');

    -- ---- Kepemilikan & jawaban ganda ----
    SELECT soal_id INTO soal1 FROM latihan_jawaban WHERE sesi_id = s1 AND urutan = 1;
    PERFORM pg_temp.lt_status(latihan_baca_sesi(s1, 'anon', anon2), 'tidak_ditemukan', 'baca milik orang lain');
    PERFORM pg_temp.lt_status(latihan_baca_sesi(s1, 'siswa', anon1), 'tidak_ditemukan', 'jenis pemilik beda');
    PERFORM pg_temp.lt_status(latihan_catat_jawaban(s1, 'anon', anon2, soal1, '{"opsi":"A"}', false),
        'tidak_ditemukan', 'jawab milik orang lain');
    PERFORM pg_temp.lt_status(latihan_catat_jawaban(s1, 'anon', anon1, gen_random_uuid(), '{"opsi":"A"}', false),
        'tidak_ditemukan', 'soal di luar sesi');
    PERFORM pg_temp.lt_status(latihan_catat_jawaban(s1, 'anon', anon1, soal1, NULL, false), 'input_tidak_valid', 'jawaban kosong');
    r := latihan_catat_jawaban(s1, 'anon', anon1, soal1, '{"opsi":"A"}', false);
    PERFORM pg_temp.lt_status(r, 'dicatat', 'jawaban pertama');
    PERFORM pg_temp.lt_cek(r->>'selesai', 'false', 'belum selesai');
    PERFORM pg_temp.lt_status(latihan_catat_jawaban(s1, 'anon', anon1, soal1, '{"opsi":"C"}', true),
        'sudah_dijawab', 'jawaban kedua ditolak');
    PERFORM pg_temp.lt_cek((SELECT format('%s/%s', jawaban->>'opsi', benar::text) FROM latihan_jawaban
                            WHERE sesi_id = s1 AND soal_id = soal1), 'A/false', 'jawaban pertama utuh');
    v_ditolak := false;
    BEGIN
        UPDATE latihan_jawaban SET benar = true WHERE sesi_id = s1 AND soal_id = soal1;
    EXCEPTION WHEN raise_exception THEN v_ditolak := true;
    END;
    PERFORM pg_temp.lt_cek(v_ditolak::text, 'true', 'UPDATE langsung ditolak trigger');
    PERFORM pg_temp.lt_selesaikan(s1, 'anon', anon1);
    PERFORM pg_temp.lt_cek((SELECT format('%s/%s', status, (selesai_pada IS NOT NULL)::text) FROM latihan_sesi WHERE id = s1),
        'selesai/true', 'sesi selesai saat semua terisi');
    PERFORM pg_temp.lt_cek(jsonb_array_length(latihan_baca_sesi(s1, 'anon', anon1)->'jawaban')::text, '5', 'baca milik sendiri');

    PERFORM pg_temp.lt_status(pg_temp.lt_mulai('anon', anon1, sa), 'kuota_habis', 'latihan kedua ditolak');
    PERFORM pg_temp.lt_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = anon1), '1', 'anonim berhenti di 1');

    -- ---- Klaim: pindah, kuota anonim tidak kembali ----
    r := latihan_klaim_anon(anon1, siswa, 7);
    PERFORM pg_temp.lt_cek(format('%s/%s/%s/%s', r->>'status', r->>'dipindahkan', r->>'tersisa', r->>'terpakai'),
        'diklaim/1/0/1', 'klaim penuh');
    r := latihan_klaim_anon(anon1, siswa, 7);
    PERFORM pg_temp.lt_cek(format('%s/%s', r->>'dipindahkan', r->>'terpakai'), '0/1', 'klaim idempoten');
    PERFORM pg_temp.lt_status(pg_temp.lt_mulai('anon', anon1, sa), 'kuota_habis', 'klaim tidak mengulang jatah anonim');
    PERFORM pg_temp.lt_status(latihan_baca_sesi(s1, 'anon', anon1), 'tidak_ditemukan', 'sesi terklaim bukan milik anonim lagi');
    PERFORM pg_temp.lt_status(latihan_baca_sesi(s1, 'siswa', siswa), 'ok', 'sesi terklaim milik siswa');

    -- ---- Soal tidak berulang (termasuk dari sesi terklaim), lalu stok menipis ----
    r := pg_temp.lt_mulai('siswa', siswa, sa);
    PERFORM pg_temp.lt_cek(format('%s/%s/%s', r->>'status', r->>'terpakai', r->>'stok_menipis'), 'dimulai/2/false', 'sesi kedua');
    s2 := (r->>'sesi_id')::uuid;
    PERFORM pg_temp.lt_cek((SELECT count(*)::text FROM latihan_jawaban x JOIN latihan_jawaban y USING (soal_id)
                            WHERE x.sesi_id = s1 AND y.sesi_id = s2), '0', 'soal tidak berulang');
    PERFORM pg_temp.lt_selesaikan(s2, 'siswa', siswa);
    r := pg_temp.lt_mulai('siswa', siswa, sa);
    PERFORM pg_temp.lt_cek(format('%s/%s/%s', r->>'status', r->>'terpakai', r->>'stok_menipis'), 'dimulai/3/true', 'stok menipis');
    s3 := (r->>'sesi_id')::uuid;
    PERFORM pg_temp.lt_cek((SELECT format('%s/%s', count(*), count(*) FILTER (WHERE NOT EXISTS (
                                SELECT 1 FROM latihan_jawaban l WHERE l.soal_id = j.soal_id AND l.sesi_id IN (s1, s2))))
                            FROM latihan_jawaban j WHERE j.sesi_id = s3), '5/2', 'dua soal sisa dipakai, tiga berulang');
    PERFORM pg_temp.lt_selesaikan(s3, 'siswa', siswa);

    -- ---- Kuota total 7 (termasuk 1 hasil klaim), lintas subtes ----
    r := pg_temp.lt_mulai('siswa', siswa, sb);
    PERFORM pg_temp.lt_cek(format('%s/%s', r->>'status', r->>'terpakai'), 'dimulai/4', 'ganti subtes memakai kuota yang sama');
    s_b := (r->>'sesi_id')::uuid;                                  -- sengaja tidak diselesaikan
    r := pg_temp.lt_mulai('siswa', siswa, sd);
    PERFORM pg_temp.lt_cek(format('%s/%s/%s', r->>'status', r->>'terpakai', r->>'stok_menipis'), 'dimulai/5/true', 'sesi kelima');
    PERFORM pg_temp.lt_cek((SELECT jumlah_soal::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), '3', 'stok < 5: sesi pendek');
    PERFORM pg_temp.lt_selesaikan((r->>'sesi_id')::uuid, 'siswa', siswa);
    FOR i IN 6..7 LOOP
        r := pg_temp.lt_mulai('siswa', siswa, CASE WHEN i % 2 = 0 THEN sa ELSE sd END);
        PERFORM pg_temp.lt_cek(format('%s/%s', r->>'status', r->>'terpakai'), 'dimulai/' || i, 'siswa sesi ' || i);
        PERFORM pg_temp.lt_selesaikan((r->>'sesi_id')::uuid, 'siswa', siswa);
    END LOOP;
    PERFORM pg_temp.lt_status(pg_temp.lt_mulai('siswa', siswa, sa), 'kuota_habis', 'sesi ke-8 ditolak');
    PERFORM pg_temp.lt_status(pg_temp.lt_mulai('siswa', siswa, sd), 'kuota_habis', 'subtes lain juga habis');
    r := pg_temp.lt_mulai('siswa', siswa, sb);
    PERFORM pg_temp.lt_cek(format('%s/%s', r->>'status', (r->>'sesi_id' = s_b::text)::text), 'dilanjutkan/true',
        'siswa: resume tetap bisa saat kuota habis');
    PERFORM pg_temp.lt_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = siswa), '7', 'siswa berhenti di 7');

    -- ---- Klaim tidak melewati batas total 7 ----
    FOR i IN 1..6 LOOP
        r := pg_temp.lt_mulai('siswa', siswa2, sa);
        PERFORM pg_temp.lt_selesaikan((r->>'sesi_id')::uuid, 'siswa', siswa2);
    END LOOP;
    PERFORM pg_temp.lt_status(pg_temp.lt_mulai('anon', anon2, sa), 'dimulai', 'latihan anonim kedua');
    r := latihan_klaim_anon(anon2, siswa2, 7);
    PERFORM pg_temp.lt_cek(format('%s/%s/%s', r->>'dipindahkan', r->>'tersisa', r->>'terpakai'), '1/0/7', 'klaim mengisi sisa terakhir');
    PERFORM pg_temp.lt_status(pg_temp.lt_mulai('siswa', siswa2, sb), 'kuota_habis', 'klaim ikut dihitung di total');
    -- Akun sudah penuh: tidak ada yang pindah, latihan anonim tetap milik anonim.
    PERFORM pg_temp.lt_status(pg_temp.lt_mulai('anon', anon3, sa), 'dimulai', 'latihan anonim ketiga');
    FOR i IN 1..2 LOOP
        r := latihan_klaim_anon(anon3, siswa2, 7);
        PERFORM pg_temp.lt_cek(format('%s/%s/%s', r->>'dipindahkan', r->>'tersisa', r->>'terpakai'), '0/1/7', 'klaim saat penuh ' || i);
    END LOOP;
    PERFORM pg_temp.lt_status(pg_temp.lt_mulai('anon', anon3, sb), 'kuota_habis', 'sisa anonim tidak membuka jatah baru');
    -- RPC tetap benar bila anonim punya lebih banyak daripada sisa (batas 2 hanya untuk menyiapkan data).
    FOR i IN 1..6 LOOP
        r := pg_temp.lt_mulai('siswa', siswa3, sa);
        PERFORM pg_temp.lt_selesaikan((r->>'sesi_id')::uuid, 'siswa', siswa3);
    END LOOP;
    FOREACH s1 IN ARRAY ARRAY[sa, sb] LOOP
        PERFORM pg_temp.lt_status(latihan_mulai('anon', anon4, s1, 5, 2), 'dimulai', 'dua latihan anonim');
    END LOOP;
    -- Umur dibuat tegas: dua sesi dalam satu transaksi bisa berwaktu sama bila jam database kasar.
    UPDATE latihan_sesi SET dibuat_pada = dibuat_pada - interval '1 hour' WHERE pemilik_id = anon4 AND subtes_id = sa;
    r := latihan_klaim_anon(anon4, siswa3, 7);
    PERFORM pg_temp.lt_cek(format('%s/%s/%s', r->>'dipindahkan', r->>'tersisa', r->>'terpakai'), '1/1/7', 'klaim sebatas sisa');
    PERFORM pg_temp.lt_cek((SELECT string_agg(pemilik_tipe, ',' ORDER BY dibuat_pada) FROM latihan_sesi
                            WHERE pemilik_id = anon4 OR asal_anon_id = anon4), 'siswa,anon', 'tertua dipindah dulu');
    r := latihan_klaim_anon(gen_random_uuid(), gen_random_uuid(), 7);
    PERFORM pg_temp.lt_cek(r->>'dipindahkan', '0', 'anonim tanpa sesi');

    -- ---- Prioritas: belum pernah -> jawaban terakhir salah -> pernah benar ----
    sp := pg_temp.lt_subtes(adm, 'DRYRUN Latihan Prioritas', 4);
    pemilih := gen_random_uuid();
    s1 := pg_temp.lt_pilih(pemilih, sp, 3);
    salah := (pg_temp.lt_isi(s1))[1];
    SELECT id INTO sisa FROM soal_bank WHERE subtes_id = sp AND NOT (id = ANY(pg_temp.lt_isi(s1)));
    PERFORM pg_temp.lt_jawab(s1, pemilih, ARRAY[salah]);
    s2 := pg_temp.lt_pilih(pemilih, sp, 1);
    PERFORM pg_temp.lt_cek((pg_temp.lt_isi(s2))[1]::text, sisa::text, 'belum pernah muncul mengalahkan yang salah');
    PERFORM pg_temp.lt_jawab(s2, pemilih);
    s3 := pg_temp.lt_pilih(pemilih, sp, 1);
    PERFORM pg_temp.lt_cek((pg_temp.lt_isi(s3))[1]::text, salah::text, 'yang salah mengalahkan yang benar');
    PERFORM pg_temp.lt_jawab(s3, pemilih);                          -- kini benar
    s1 := pg_temp.lt_pilih(pemilih, sp, 4);
    SELECT id INTO salah2 FROM soal_bank WHERE subtes_id = sp AND id NOT IN (salah, sisa) LIMIT 1;
    PERFORM pg_temp.lt_jawab(s1, pemilih, ARRAY[salah2]);           -- dulu benar, terakhir salah
    s2 := pg_temp.lt_pilih(pemilih, sp, 1);
    PERFORM pg_temp.lt_cek((pg_temp.lt_isi(s2))[1]::text, salah2::text, 'yang dihitung jawaban TERAKHIR');

    -- ---- Revisi soal bukan soal baru ----
    sr := pg_temp.lt_subtes(adm, 'DRYRUN Latihan Revisi', 2);
    -- Revisi hanya bisa dibuat penulisnya yang juga mentor bertugas di subtes itu.
    INSERT INTO user_roles (user_id, role_type, status) VALUES (adm, 'mentor', 'active');
    INSERT INTO studio_soal_penugasan (mentor_id, subtes_id, ditugaskan_oleh) VALUES (adm, sr, adm);
    pemilih := gen_random_uuid();
    s1 := pg_temp.lt_pilih(pemilih, sr, 1);
    soal1 := (pg_temp.lt_isi(s1))[1];
    SELECT id INTO sisa FROM soal_bank WHERE subtes_id = sr AND id <> soal1;
    PERFORM pg_temp.lt_jawab(s1, pemilih);
    r := studio_soal_buat_versi_soal(soal1, adm);
    PERFORM pg_temp.lt_status(r, 'versi_dibuat', 'buat revisi');
    v_revisi := (r->>'soal_id')::uuid;
    PERFORM pg_temp.lt_status(studio_soal_ajukan_soal(v_revisi, adm), 'diajukan', 'ajukan revisi');
    -- Penulis tidak boleh menerbitkan soalnya sendiri: pakai Admin kedua.
    INSERT INTO users (nama, email, password_hash)
    VALUES ('DRYRUN admin kedua', 'dryrun-latihan-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', 'x')
    RETURNING id INTO v_admin2;
    INSERT INTO user_roles (user_id, role_type, status) VALUES (v_admin2, 'admin', 'active');
    PERFORM pg_temp.lt_status(studio_soal_publikasi_admin('soal', v_revisi, v_admin2, 'uji coba: belum ada peninjau lain'),
        'terpublikasi', 'terbitkan revisi');
    PERFORM pg_temp.lt_cek((SELECT string_agg(status, ',' ORDER BY versi) FROM soal_bank
                            WHERE keluarga_id = (SELECT keluarga_id FROM soal_bank WHERE id = soal1)),
        'digantikan,terpublikasi', 'revisi terbit');
    s2 := pg_temp.lt_pilih(pemilih, sr, 1);
    PERFORM pg_temp.lt_cek((pg_temp.lt_isi(s2))[1]::text, sisa::text, 'revisi tidak mengalahkan soal baru');
    PERFORM pg_temp.lt_jawab(s2, pemilih, ARRAY[sisa]);
    s3 := pg_temp.lt_pilih(pemilih, sr, 1);
    PERFORM pg_temp.lt_cek((pg_temp.lt_isi(s3))[1]::text, sisa::text, 'revisi soal yang benar tetap kelompok benar');

    -- ---- Komposisi kesulitan: 6 mudah, 6 sedang, 2 hots ----
    sk := pg_temp.lt_subtes(adm, 'DRYRUN Latihan Komposisi', 14, ARRAY['mudah','sedang','mudah','sedang','mudah','sedang',
        'mudah','sedang','mudah','sedang','mudah','sedang','hots','hots']);
    PERFORM pg_temp.lt_cek(pg_temp.lt_tingkat(pg_temp.lt_pilih(gen_random_uuid(), sk, 5, '{"mudah":1,"sedang":2,"hots":2}')),
        '1/2/2', 'komposisi dipenuhi');
    s1 := pg_temp.lt_pilih(gen_random_uuid(), sk, 5, '{"mudah":0,"sedang":0,"hots":5}');
    PERFORM pg_temp.lt_cek(format('%s/%s', array_length(pg_temp.lt_isi(s1), 1), split_part(pg_temp.lt_tingkat(s1), '/', 3)),
        '5/2', 'tingkat kurang diisi dari tingkat lain');
    pemilih := gen_random_uuid();
    s1 := pg_temp.lt_pilih(pemilih, sk, 2, '{"hots":2}');
    PERFORM pg_temp.lt_jawab(s1, pemilih);
    s2 := pg_temp.lt_pilih(pemilih, sk, 5, '{"hots":1}');
    -- Sejak db/fix_latihan_soal_baru_dulu.sql soal baru mengalahkan jatah tingkat (0 hots); sebelumnya jatah dipenuhi (1 hots).
    PERFORM pg_temp.lt_cek(split_part(pg_temp.lt_tingkat(s2), '/', 3),
        CASE WHEN EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'latihan_mulai'
                          AND position('ORDER BY (t.kelompok = 0) DESC' IN prosrc) > 0) THEN '0' ELSE '1' END,
        'jatah tingkat vs soal baru');
    FOREACH v_komposisi IN ARRAY ARRAY['{"susah":1}', '{"mudah":-1}', '{"mudah":"2"}', '{"mudah":1.5}',
                                       '{"mudah":3,"hots":3}', '[1]']::jsonb[] LOOP
        PERFORM pg_temp.lt_status(latihan_mulai('siswa', gen_random_uuid(), sk, 5, 7, v_komposisi),
            'input_tidak_valid', 'komposisi ' || v_komposisi::text);
    END LOOP;

    -- ---- Tanpa komposisi: pemanggil lama (parameter bernama, tanpa p_komposisi) dan NULL tegas ----
    r := latihan_mulai(p_pemilik_tipe => 'siswa', p_pemilik_id => gen_random_uuid(), p_subtes_id => sk,
                       p_jumlah => 14, p_batas_total => 7);
    PERFORM pg_temp.lt_cek(pg_temp.lt_tingkat((r->>'sesi_id')::uuid), '6/6/2', 'pemanggil lama: tanpa filter kesulitan');
    PERFORM pg_temp.lt_cek(pg_temp.lt_tingkat(pg_temp.lt_pilih(gen_random_uuid(), sk, 14, NULL)), '6/6/2', 'NULL tegas');

    RAISE EXCEPTION USING ERRCODE = 'SIDR0', MESSAGE = 'dry-run selesai, batalkan semua perubahan';
  EXCEPTION WHEN SQLSTATE 'SIDR0' THEN
    RAISE NOTICE 'LATIHAN SISWA DRY-RUN [v1]: SEMUA SKENARIO LULUS';
  END;

  IF EXISTS (SELECT 1 FROM subtes WHERE nama LIKE 'DRYRUN Latihan %') THEN
    RAISE EXCEPTION 'DRY-RUN GAGAL [v1]: subtes tiruan masih tersisa setelah sub-transaksi dibatalkan';
  END IF;
END $$;
