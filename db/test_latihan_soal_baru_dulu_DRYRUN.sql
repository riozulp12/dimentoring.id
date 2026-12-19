-- Skenario uji DRY-RUN untuk db/fix_latihan_soal_baru_dulu.sql (soal baru didahulukan, latihan_soal_baru).
-- Aman di database berisi data asli: akun, subtes, soal, akses, dan sesi tiruan dibuat di dalam sub-transaksi yang
-- SELALU dibatalkan. Berdiri sendiri (fungsi bantu berawalan sb_).
--
-- Cara (SQL Editor, satu kali eksekusi):
--     BEGIN;
--     <isi db/fix_latihan_soal_baru_dulu.sql TANPA baris BEGIN; dan ROLLBACK;>
--     <isi file ini>
--     ROLLBACK;
-- Harapan: NOTICE "SOAL BARU DRY-RUN B1..B6: LULUS" satu per skenario; yang gagal menghentikan skrip.
-- Tanpa migrasi, B1 harus GAGAL (itulah buktinya skenario ini bermakna).
--
-- Peta: B1 soal baru didahulukan walau komposisi mudah/sedang timpang; soal ulang hanya sesudah SEMUA soal baru habis
--       B2 akses HOTS saja: hanya soal hots, yang baru dulu
--       B3 latihan gratis (semua tingkat), anonim, tanpa kebocoran antar pemilik
--       B4 sesi berjalan dilanjutkan; dua pemanggilan mendapat sesi yang sama; kunci per pemilik terpasang
--       B5 latihan_soal_baru: tanpa peringatan palsu saat stok kecil tetapi belum ada yang pernah muncul; bonus kelas
--       B6 SECURITY DEFINER, EXECUTE hanya service_role, satu versi latihan_mulai
--     Catatan: SQL Editor satu koneksi, jadi dua panggilan benar-benar paralel tidak bisa diuji di sini.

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

DO $$
DECLARE adm UUID; u UUID; s UUID; r JSONB;
BEGIN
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
END $$;

DO $$
DECLARE adm UUID; u UUID; lain UUID; tamu UUID; s UUID; r JSONB; r2 JSONB; v_kunci BIGINT;
BEGIN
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
END $$;

DO $$
DECLARE adm UUID; u UUID; s UUID; v_kelas UUID; v_e UUID; f RECORD;
BEGIN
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
END $$;
