-- Skenario uji DRY-RUN untuk db/add_latihan_akses.sql. Aman di database berisi data asli: akun, subtes,
-- soal, kelas, dan pembayaran tiruan dibuat di dalam sub-transaksi yang SELALU dibatalkan.
--
-- Database yang sudah memuat migrasinya: jalankan file ini saja.
-- Sebelum COMMIT: lihat petunjuk DRY-RUN di db/add_latihan_akses.sql.
--
-- Harapan: NOTICE "LATIHAN AKSES DRY-RUN [v3]: SEMUA SKENARIO LULUS", lalu satu NOTICE "[v3] <kode>: LULUS" per skenario
-- bonus kelas (F1-F7 aturan rangkaian, A1-A9 serangan); skenario yang gagal menghentikan skrip.

CREATE FUNCTION pg_temp.la_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL [v3]: % — diharapkan %, dapat %',
            p_pesan, coalesce(p_harap, '<NULL>'), coalesce(p_dapat, '<NULL>');
    END IF;
END $$;

CREATE FUNCTION pg_temp.la_akun(p_peran TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO users (nama, email, password_hash)
    VALUES ('DRYRUN akses', 'dryrun-akses-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', 'x')
    RETURNING id INTO v;
    EXECUTE format('INSERT INTO user_roles (user_id, role_type, status) VALUES (%L, %L, %L)', v, p_peran, 'active');
    RETURN v;
END $$;

-- Subtes tiruan: p_per_tingkat soal terbit untuk tiap tingkat kesulitan.
CREATE FUNCTION pg_temp.la_subtes(p_admin UUID, p_nama TEXT, p_per_tingkat INT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
    v_subtes UUID;
    r JSONB;
BEGIN
    INSERT INTO subtes (nama, kategori) VALUES (p_nama, 'tps') RETURNING id INTO v_subtes;
    r := studio_soal_impor_admin(p_admin, jsonb_build_object('soal', (
        SELECT jsonb_agg(jsonb_build_object(
            'subtes_id', v_subtes, 'tipe', 'pilihan_ganda', 'redaksi', p_nama || ' nomor ' || n,
            'konten', '{"v":1,"opsi":[{"label":"A","teks":"1"},{"label":"B","teks":"2"},{"label":"C","teks":"3"},{"label":"D","teks":"4"},{"label":"E","teks":"5"}]}'::jsonb,
            'kunci', '{"v":1,"opsi":"C"}'::jsonb, 'pembahasan', 'Dua ditambah satu sama dengan tiga.',
            'sumber_rujukan', 'Buatan sendiri', 'tingkat_kesulitan', (ARRAY['mudah','sedang','hots'])[1 + (n - 1) % 3]))
        FROM generate_series(1, p_per_tingkat * 3) AS n)));
    PERFORM pg_temp.la_cek(r->>'status', 'disimpan', 'siapkan soal ' || p_nama);
    PERFORM studio_soal_terbitkan_admin(p_admin, (SELECT array_agg(id) FROM soal_bank WHERE subtes_id = v_subtes), NULL);
    RETURN v_subtes;
END $$;

-- "mudah/sedang/hots sumber_akses" satu sesi.
CREATE FUNCTION pg_temp.la_isi(p_sesi TEXT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT format('%s/%s/%s %s', count(*) FILTER (WHERE b.tingkat_kesulitan = 'mudah'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'sedang'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'hots'), min(s.sumber_akses))
    FROM latihan_sesi s JOIN latihan_jawaban j ON j.sesi_id = s.id JOIN soal_bank b ON b.id = j.soal_id
    WHERE s.id = p_sesi::uuid;
$$;

CREATE FUNCTION pg_temp.la_selesai(p_siswa UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    UPDATE latihan_sesi SET status = 'selesai', selesai_pada = clock_timestamp()
    WHERE pemilik_id = p_siswa AND status = 'berjalan';
END $$;

CREATE FUNCTION pg_temp.la_enrollment(p_user UUID, p_sesi INT, p_status TEXT DEFAULT 'lunas') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_kelas UUID; v UUID;
BEGIN
    INSERT INTO kelas (nama, program_kategori, tingkat_kelas, kapasitas, jumlah_sesi)
    VALUES ('DRYRUN kelas', (enum_range(NULL::kelas_program))[1], (enum_range(NULL::tingkat_kelas))[1], 5, p_sesi)
    RETURNING id INTO v_kelas;
    INSERT INTO enrollments (user_id, kelas_id, status_pembayaran)
    VALUES (p_user, v_kelas, p_status::status_pembayaran_enrollment) RETURNING id INTO v;
    RETURN v;
END $$;

-- Data asli (paket aktif, pengaturan yang sudah diubah Admin) tidak boleh ikut menentukan hasil. Dipanggil di AWAL
-- tiap sub-transaksi, jadi ikut dibatalkan. penjualan_aktif sengaja dibiarkan.
CREATE FUNCTION pg_temp.la_netral() RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE k TEXT;
BEGIN
    UPDATE paket_latihan_produk SET aktif = false WHERE aktif;
    FOR k IN SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'pengaturan_latihan'
               AND column_name NOT IN ('satu', 'penjualan_aktif') AND column_default IS NOT NULL LOOP
        EXECUTE format('UPDATE pengaturan_latihan SET %I = DEFAULT', k);
    END LOOP;
END $$;

DO $$
DECLARE
    adm UUID; a UUID; b UUID; c UUID; d UUID;
    s1 UUID; s2 UUID; sx UUID;
    r JSONB; v_akses UUID; v_semua UUID; v_bayar UUID; e1 UUID; e2 UUID; v_anon UUID := gen_random_uuid();
    m1 UUID; m2 UUID; m3 UUID;
    p1 UUID; p2 UUID; ps UUID; v_data JSONB;
    besok TIMESTAMPTZ := now() + interval '30 days';
    v_peran TEXT; v_sql TEXT; v_ditolak BOOLEAN; v_log INT;
    -- Penjaga harga dihapus db/add_latihan_3a.sql: penolakan harga hanya diuji selama penjaganya masih ada (keadaan PR 2).
    v_jaga BOOLEAN := to_regprocedure('public.paket_latihan_jaga_harga()') IS NOT NULL;
BEGIN
  BEGIN
    PERFORM pg_temp.la_netral();
    -- ---- Struktur & hak ----
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM pg_tables t WHERE t.schemaname = 'public' AND t.rowsecurity
        AND t.tablename IN ('paket_latihan_produk', 'latihan_akses', 'pengaturan_latihan', 'pengaturan_latihan_subtes', 'log_paket_latihan')
        AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.tablename)),
        '5', 'lima tabel ber-RLS tanpa policy');
    FOREACH v_peran IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        FOREACH v_sql IN ARRAY ARRAY[
            'SELECT 1 FROM latihan_akses', 'SELECT 1 FROM paket_latihan_produk', 'SELECT 1 FROM log_paket_latihan',
            'SELECT latihan_akses_berlaku(gen_random_uuid())',
            'SELECT akses_latihan_aktif(gen_random_uuid(), gen_random_uuid(), ''reguler'')',
            'SELECT latihan_cabut_akses(gen_random_uuid(), gen_random_uuid(), ''x'')',
            'SELECT latihan_beri_akses_bonus_kelas(gen_random_uuid())'] LOOP
            BEGIN
                EXECUTE format('SET LOCAL ROLE %I', v_peran);
                EXECUTE v_sql;
                RAISE EXCEPTION USING ERRCODE = 'SIDR1';
            EXCEPTION
                WHEN insufficient_privilege THEN v_ditolak := true;
                WHEN SQLSTATE 'SIDR1' THEN v_ditolak := false;
            END;
            PERFORM pg_temp.la_cek(v_ditolak::text, 'true', v_peran || ' ditolak: ' || v_sql);
        END LOOP;
    END LOOP;
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM pg_proc WHERE proname = 'latihan_mulai'), '1', 'satu versi latihan_mulai');

    adm := pg_temp.la_akun('admin');
    a := pg_temp.la_akun('student'); b := pg_temp.la_akun('student');
    c := pg_temp.la_akun('student'); d := pg_temp.la_akun('student');
    s1 := pg_temp.la_subtes(adm, 'DRYRUN Akses A', 10);
    s2 := pg_temp.la_subtes(adm, 'DRYRUN Akses B', 10);

    -- ---- Tanpa akses: gratis seperti biasa ----
    r := latihan_mulai('siswa', a, s1, 5, 1);
    PERFORM pg_temp.la_cek(r->>'status', 'dimulai', 'gratis dimulai');
    PERFORM pg_temp.la_cek(split_part(pg_temp.la_isi(r->>'sesi_id'), ' ', 2), 'gratis', 'bertanda gratis');
    PERFORM pg_temp.la_cek((SELECT jumlah_soal::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), '5', 'gratis 5 soal');
    PERFORM pg_temp.la_selesai(a);
    PERFORM pg_temp.la_cek(latihan_mulai('siswa', a, s1, 5, 1)->>'status', 'kuota_habis', 'kuota gratis tetap berlaku');

    -- ---- Akses pemberian Admin ----
    PERFORM pg_temp.la_cek(latihan_beri_akses_admin(a, a, s1, 'reguler', besok, 'x')->>'status', 'bukan_admin', 'siswa bukan admin');
    PERFORM pg_temp.la_cek(latihan_beri_akses_admin(adm, a, s1, 'reguler', besok, '  ')->>'status', 'alasan_wajib', 'alasan wajib');
    PERFORM pg_temp.la_cek(latihan_beri_akses_admin(adm, a, s1, 'reguler', now() - interval '1 day', 'x')->>'status', 'berakhir_lampau', 'tanggal lampau');
    PERFORM pg_temp.la_cek(latihan_beri_akses_admin(adm, adm, s1, 'reguler', besok, 'x')->>'status', 'bukan_siswa', 'penerima harus siswa');
    r := latihan_beri_akses_admin(adm, a, s1, 'reguler', besok, 'uji coba');
    PERFORM pg_temp.la_cek(r->>'status', 'ok', 'beri akses');
    v_akses := (r->>'akses_id')::uuid;
    PERFORM pg_temp.la_cek(latihan_beri_akses_admin(adm, a, s1, 'reguler', besok, 'uji coba')->>'status', 'sudah_ada', 'beri akses idempoten');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM log_paket_latihan WHERE oleh = adm AND aksi = 'beri_akses'), '1', 'tercatat sekali');

    PERFORM pg_temp.la_cek(latihan_simpan_jumlah_soal(adm, s1, 8)->>'status', 'ok', 'jumlah soal paket');
    PERFORM pg_temp.la_cek(latihan_simpan_jumlah_soal(adm, s1, 8)->>'status', 'tidak_berubah', 'jumlah soal idempoten');
    r := latihan_mulai('siswa', a, s1, 5, 1);
    PERFORM pg_temp.la_cek(r->>'status', 'dimulai', 'akses melewati kuota');
    PERFORM pg_temp.la_cek(pg_temp.la_isi(r->>'sesi_id'), '4/4/0 berbayar', 'reguler: mudah+sedang, tanpa hots');
    PERFORM pg_temp.la_cek(r->>'terpakai', '1', 'sesi berbayar tidak memakan jatah gratis');
    PERFORM pg_temp.la_cek(latihan_mulai('siswa', a, s1, 5, 1)->>'status', 'dilanjutkan', 'lanjutkan sesi berbayar');
    PERFORM pg_temp.la_selesai(a);
    PERFORM pg_temp.la_cek(latihan_mulai('siswa', a, s1, 5, 7)->>'terpakai', '1', 'hitungan gratis hanya sesi gratis');
    PERFORM pg_temp.la_selesai(a);
    PERFORM pg_temp.la_cek(latihan_mulai('siswa', a, s2, 5, 1)->>'status', 'kuota_habis', 'subtes lain tetap terkunci');
    PERFORM pg_temp.la_cek(latihan_mulai('siswa', a, s1, 5, 7, NULL, 'hots')->>'status', 'tanpa_akses', 'akses reguler tidak membuka hots');
    PERFORM pg_temp.la_cek(akses_latihan_aktif(a, s1, 'hots')::text, 'false', 'hots tertutup');
    PERFORM pg_temp.la_cek(akses_latihan_aktif(b, s1, 'reguler')::text, 'false', 'siswa lain tidak ikut');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_akses_berlaku(b)), '0', 'daftar akses siswa lain kosong');

    -- Akses semua subtes: membuka semuanya, termasuk yang sudah dibeli per subtes.
    r := latihan_beri_akses_admin(adm, a, NULL, 'reguler', besok, 'naik ke semua');
    v_semua := (r->>'akses_id')::uuid;
    r := latihan_mulai('siswa', a, s2, 5, 1);
    PERFORM pg_temp.la_cek(r->>'status', 'dimulai', 'semua membuka subtes lain');
    PERFORM pg_temp.la_cek((SELECT jumlah_soal::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), '20', 'bawaan 20 soal');
    PERFORM pg_temp.la_cek(akses_latihan_aktif(a, s1, 'reguler')::text, 'true', 'semua tetap membuka subtes lama');
    PERFORM pg_temp.la_cek(latihan_mulai('siswa', a, '00000000-0000-0000-0000-000000000000', 5, 0)->>'status',
        'kuota_habis', 'cek sisa kuota tetap jalan untuk pemegang akses semua');

    -- Dicabut dan kedaluwarsa.
    PERFORM pg_temp.la_cek(latihan_cabut_akses(adm, v_semua, '')->>'status', 'alasan_wajib', 'cabut wajib alasan');
    PERFORM pg_temp.la_cek(latihan_cabut_akses(adm, v_semua, 'salah orang')->>'status', 'ok', 'cabut');
    PERFORM pg_temp.la_cek(latihan_cabut_akses(adm, v_semua, 'salah orang')->>'status', 'sudah_dicabut', 'cabut idempoten');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM log_paket_latihan WHERE oleh = adm AND aksi = 'cabut_akses'), '1', 'cabut tercatat');
    PERFORM pg_temp.la_cek(akses_latihan_aktif(a, s2, 'reguler')::text, 'false', 'dicabut tidak berlaku');
    UPDATE latihan_akses SET berakhir_pada = now() - interval '1 second' WHERE id = v_akses;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(a, s1, 'reguler')::text, 'false', 'kedaluwarsa tidak berlaku');

    -- Akses HOTS: hanya hots, tidak membuka reguler.
    PERFORM latihan_beri_akses_admin(adm, d, s1, 'hots', besok, 'uji hots');
    PERFORM pg_temp.la_cek(akses_latihan_aktif(d, s1, 'reguler')::text, 'false', 'hots tidak membuka reguler');
    r := latihan_mulai('siswa', d, s1, 5, 0);
    PERFORM pg_temp.la_cek(pg_temp.la_isi(r->>'sesi_id'), '0/0/8 berbayar', 'hots saja');

    -- ---- Akses dari pembayaran ----
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    VALUES (b, 'lainnya', gen_random_uuid(), 10000, 10000, 'menunggu') RETURNING id INTO v_bayar;
    INSERT INTO latihan_akses (user_id, cakupan, subtes_id, sumber, payment_id, berakhir_pada)
    VALUES (b, 'subtes', s1, 'bayar', v_bayar, besok);
    PERFORM pg_temp.la_cek(akses_latihan_aktif(b, s1, 'reguler')::text, 'false', 'belum lunas');
    UPDATE payments SET status = 'berhasil' WHERE id = v_bayar;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(b, s1, 'reguler')::text, 'true', 'lunas');
    UPDATE payments SET status = 'refunded' WHERE id = v_bayar;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(b, s1, 'reguler')::text, 'false', 'refund mencabut');
    UPDATE payments SET status = 'gagal' WHERE id = v_bayar;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(b, s1, 'reguler')::text, 'false', 'gagal');

    -- Durasi minimum.
    PERFORM pg_temp.la_cek(latihan_akhir_akses('2027-01-31', 30, '2027-01-25 10:00+07')::text,
        ('2027-02-24 10:00+07'::timestamptz)::text, 'beli mepet: durasi minimum menang');
    PERFORM pg_temp.la_cek(latihan_akhir_akses('2027-01-31', 30, '2026-12-01 10:00+07')::text,
        ('2027-02-01 00:00+07'::timestamptz)::text, 'beli awal: tanggal berakhir menang');
    PERFORM pg_temp.la_cek(latihan_akhir_akses('2027-01-31', NULL, '2027-03-01 10:00+07')::text,
        ('2027-02-01 00:00+07'::timestamptz)::text, 'tanpa durasi minimum');

    -- ---- Bonus kelas ----
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(pg_temp.la_enrollment(c, 6))->>'status', 'tidak_memenuhi', 'di bawah 7 sesi');
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(pg_temp.la_enrollment(c, 8, 'menunggu'))->>'status', 'tidak_memenuhi', 'belum lunas');
    e1 := pg_temp.la_enrollment(c, 7);
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(e1)->>'status', 'ok', 'bonus diberikan');
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(e1)->>'status', 'sudah_ada', 'bonus idempoten');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_akses WHERE enrollment_id = e1), '1', 'satu baris bonus');
    PERFORM pg_temp.la_cek((SELECT format('%s %s', akses_latihan_aktif(c, s2, 'reguler'), count(*) FILTER (WHERE berakhir_pada IS NULL))
        FROM latihan_akses_berlaku(c)), 't 1', 'kelas berjalan: tanpa tanggal akhir');
    DELETE FROM sesi_kelas WHERE enrollment_id = e1;
    INSERT INTO sesi_kelas (enrollment_id, nomor_sesi, tanggal_dilaksanakan, dikonfirmasi_mentor)
    SELECT e1, n, current_date - 10, true FROM generate_series(1, 7) n;
    PERFORM pg_temp.la_cek((SELECT (berakhir_pada = ((current_date - 10 + 31)::timestamp AT TIME ZONE 'Asia/Jakarta'))::text
        FROM latihan_akses_berlaku(c)), 'true', 'selesai: sesi terakhir + 30 hari');
    UPDATE sesi_kelas SET tanggal_dilaksanakan = current_date - 40 WHERE enrollment_id = e1;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(c, s2, 'reguler')::text, 'false', 'lewat 30 hari');
    UPDATE sesi_kelas SET tanggal_dilaksanakan = current_date WHERE enrollment_id = e1;
    UPDATE enrollments SET tanggal_keluar = now(), alasan_keluar = 'refund' WHERE id = e1;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(c, s2, 'reguler')::text, 'false', 'refund kelas mencabut bonus');

    -- (1) Pindah kelas = kelanjutan, bukan akhir.
    m1 := pg_temp.la_akun('student');
    e1 := pg_temp.la_enrollment(m1, 10);
    PERFORM latihan_beri_akses_bonus_kelas(e1);
    UPDATE enrollments SET tanggal_daftar = now() - interval '60 days', tanggal_keluar = now() - interval '40 days',
        alasan_keluar = 'pindah_kelas' WHERE id = e1;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(m1, s2, 'reguler')::text, 'false', 'keluar tanpa kelas penerus: +30 hari saja');
    e2 := pg_temp.la_enrollment(m1, 4);   -- sisa sesi di kelas baru boleh di bawah 7
    UPDATE enrollments SET tanggal_daftar = now() - interval '40 days' WHERE id = e2;
    PERFORM pg_temp.la_cek((SELECT format('%s %s', akses_latihan_aktif(m1, s2, 'reguler'), count(*) FILTER (WHERE berakhir_pada IS NULL))
        FROM latihan_akses_berlaku(m1)), 't 1', 'pindah kelas tetap dapat bonus');
    INSERT INTO sesi_kelas (enrollment_id, nomor_sesi, tanggal_dilaksanakan, dikonfirmasi_mentor)
    SELECT e2, n, current_date - 5, true FROM generate_series(1, 4) n
    ON CONFLICT (enrollment_id, nomor_sesi) DO UPDATE SET tanggal_dilaksanakan = current_date - 5, dikonfirmasi_mentor = true;
    PERFORM pg_temp.la_cek((SELECT (berakhir_pada = ((current_date - 5 + 31)::timestamp AT TIME ZONE 'Asia/Jakarta'))::text
        FROM latihan_akses_berlaku(m1)), 'true', 'akhir mengikuti kelas penerus + 30 hari');

    -- (5) Refund tetap mencabut, juga sesudah pindah kelas.
    UPDATE enrollments SET tanggal_keluar = now(), alasan_keluar = 'refund' WHERE id = e2;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(m1, s2, 'reguler')::text, 'false', 'kelas penerus direfund: bonus dicabut');
    UPDATE enrollments SET tanggal_keluar = NULL, alasan_keluar = NULL WHERE id = e2;
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    SELECT m1, 'kelas', kelas_id, 10000, 10000, 'refunded' FROM enrollments WHERE id = e1;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(m1, s2, 'reguler')::text, 'false', 'pembayaran kelas asal direfund: bonus dicabut');

    -- (2) Pembayaran Paket Latihan ('lainnya') bukan dasar bonus.
    m2 := pg_temp.la_akun('student');
    e1 := pg_temp.la_enrollment(m2, 10, 'menunggu');
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    SELECT m2, 'lainnya', kelas_id, 10000, 10000, 'berhasil' FROM enrollments WHERE id = e1;
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(e1)->>'status', 'tidak_memenuhi', 'bayar paket latihan tidak memicu bonus');
    UPDATE enrollments SET status_pembayaran = 'lunas' WHERE id = e1;
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    SELECT m2, 'kelas', kelas_id, 10000, 10000, 'refunded' FROM enrollments WHERE id = e1;
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(e1)->>'status', 'tidak_memenuhi', 'bayar lain tidak menutupi refund kelas');

    -- (3) Batas keras 120 hari sejak pendaftaran pertama, walau sesi tidak pernah ditandai.
    PERFORM pg_temp.la_cek(latihan_bonus_maks_hari()::text, '120', 'konstanta batas bonus');
    m3 := pg_temp.la_akun('student');
    e1 := pg_temp.la_enrollment(m3, 10);
    PERFORM latihan_beri_akses_bonus_kelas(e1);
    UPDATE enrollments SET tanggal_daftar = now() - interval '119 days' WHERE id = e1;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(m3, s2, 'reguler')::text, 'true', 'hari ke-119 masih berlaku');
    UPDATE enrollments SET tanggal_daftar = now() - interval '121 days' WHERE id = e1;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(m3, s2, 'reguler')::text, 'false', 'bonus tidak lewat 120 hari');
    UPDATE enrollments SET tanggal_daftar = now() - interval '100 days' WHERE id = e1;
    INSERT INTO sesi_kelas (enrollment_id, nomor_sesi, tanggal_dilaksanakan, dikonfirmasi_mentor)
    SELECT e1, n, current_date, true FROM generate_series(1, 10) n
    ON CONFLICT (enrollment_id, nomor_sesi) DO UPDATE SET tanggal_dilaksanakan = current_date, dikonfirmasi_mentor = true;
    PERFORM pg_temp.la_cek((SELECT (berakhir_pada = now() + interval '20 days')::text FROM latihan_akses_berlaku(m3)),
        'true', 'tambahan 30 hari dipotong di batas');
    -- Pindah kelas tidak mengulang hitungan 120 hari.
    UPDATE enrollments SET tanggal_daftar = now() - interval '121 days', tanggal_keluar = now() - interval '10 days',
        alasan_keluar = 'pindah_mode' WHERE id = e1;
    e2 := pg_temp.la_enrollment(m3, 10);
    UPDATE enrollments SET tanggal_daftar = now() - interval '10 days' WHERE id = e2;
    PERFORM latihan_beri_akses_bonus_kelas(e2);
    PERFORM pg_temp.la_cek(akses_latihan_aktif(m3, s2, 'reguler')::text, 'false', 'batas dihitung dari kelas asal');

    -- ---- Sesi berbayar tidak mengurangi jatah klaim anonim ----
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal) VALUES ('anon', v_anon, s2, 5);
    PERFORM pg_temp.la_cek(latihan_klaim_anon(v_anon, d, 1)->>'dipindahkan', '1', 'klaim mengabaikan sesi berbayar');

    -- ---- Produk & penjaga harga (produk asli dinonaktifkan di dalam sub-transaksi ini) ----
    UPDATE paket_latihan_produk SET aktif = false WHERE cakupan = 'semua';
    UPDATE paket_latihan_produk SET aktif = false;
    v_data := jsonb_build_object('nama', 'DRYRUN', 'tingkat', 'reguler', 'harga_normal', 50000,
        'berlaku_sampai', to_char(current_date + 200, 'YYYY-MM-DD'), 'aktif', true);
    PERFORM pg_temp.la_cek(latihan_simpan_produk(a, NULL, v_data)->>'status', 'bukan_admin', 'produk hanya admin');
    -- Produk 'semua' seed (bila ada) memakai slot tingkat reguler hanya saat aktif, jadi tidak bentrok.
    IF v_jaga THEN
        PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, NULL, v_data || '{"cakupan":"semua"}')->>'status',
            'harga_melanggar', 'semua tanpa paket subtes aktif');
    END IF;
    r := latihan_simpan_produk(adm, NULL, v_data || jsonb_build_object('cakupan', 'subtes', 'subtes_id', s1));
    PERFORM pg_temp.la_cek(r->>'status', 'ok', 'produk subtes 1');
    p1 := (r->>'produk_id')::uuid;
    r := latihan_simpan_produk(adm, NULL, v_data || jsonb_build_object('cakupan', 'subtes', 'subtes_id', s2, 'harga_normal', 40000));
    p2 := (r->>'produk_id')::uuid;
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, NULL, v_data || jsonb_build_object('cakupan', 'subtes', 'subtes_id', s2))->>'status',
        'bentrok', 'satu produk aktif per subtes & tingkat');
    IF v_jaga THEN
        PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, NULL, v_data || '{"cakupan":"semua","harga_normal":90000}')->>'status',
            'harga_melanggar', 'semua = total ditolak');
    END IF;
    r := latihan_simpan_produk(adm, NULL, v_data || '{"cakupan":"semua","harga_normal":100000,"harga_diskon":89000}');
    PERFORM pg_temp.la_cek(r->>'status', 'ok', 'harga diskon yang dihitung');
    ps := (r->>'produk_id')::uuid;
    SELECT count(*) INTO v_log FROM log_paket_latihan WHERE oleh = adm AND aksi = 'simpan_produk';
    PERFORM pg_temp.la_cek(v_log::text, '3', 'hanya simpan yang berhasil tercatat');
    IF v_jaga THEN
        PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p1, v_data || '{"harga_normal":30000}')->>'status',
            'harga_melanggar', 'menurunkan harga subtes sampai total <= semua ditolak');
        PERFORM pg_temp.la_cek((SELECT harga_normal::text FROM paket_latihan_produk WHERE id = p1), '50000', 'harga lama utuh');
        PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p2, v_data || '{"harga_normal":40000,"aktif":false}')->>'status',
            'harga_melanggar', 'menonaktifkan subtes juga dijaga');
        BEGIN
            UPDATE paket_latihan_produk SET harga_diskon = 95000 WHERE id = ps;
            v_ditolak := false;
        EXCEPTION WHEN SQLSTATE 'LP001' THEN v_ditolak := true;
        END;
        PERFORM pg_temp.la_cek(v_ditolak::text, 'true', 'UPDATE langsung juga ditolak');
    END IF;
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p1, v_data || '{"nama":"DRYRUN"}')->>'status', 'tidak_berubah', 'simpan idempoten');
    -- Sejak db/add_latihan_akses_selamanya.sql tanggal berakhir opsional (sebelumnya 'input_tidak_valid').
    -- Hasil diterima salah satunya; tanggal dipulihkan langsung supaya pemeriksaan berikutnya tidak terpengaruh.
    PERFORM pg_temp.la_cek((latihan_simpan_produk(adm, p1, v_data || '{"berlaku_sampai":null}')->>'status') IN ('input_tidak_valid', 'ok')::text,
        'true', 'aktif tanpa tanggal: ditolak (aturan lama) atau diterima (aturan selamanya)');
    UPDATE paket_latihan_produk SET berlaku_sampai = current_date + 200 WHERE id = p1;
    -- Kunci yang tidak dikirim tidak menghapus nilai tersimpan.
    PERFORM latihan_simpan_produk(adm, p1, '{"durasi_minimum_hari":14}');
    PERFORM pg_temp.la_cek((SELECT format('%s %s %s %s', harga_normal, berlaku_sampai = current_date + 200, durasi_minimum_hari, aktif)
        FROM paket_latihan_produk WHERE id = p1), '50000 t 14 t', 'isian yang tidak dikirim tetap');
    -- (4) Produk aktif dengan tanggal berakhir lampau ditolak (WIB); nonaktif boleh.
    v_data := jsonb_build_object('berlaku_sampai', to_char((now() AT TIME ZONE 'Asia/Jakarta')::date - 1, 'YYYY-MM-DD'));
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p1, v_data)->>'status', 'tanggal_lampau', 'aktif bertanggal lampau ditolak');
    BEGIN
        UPDATE paket_latihan_produk SET berlaku_sampai = current_date - 2 WHERE id = p1;
        v_ditolak := false;
    EXCEPTION WHEN SQLSTATE 'LP002' THEN v_ditolak := true;
    END;
    PERFORM pg_temp.la_cek(v_ditolak::text, 'true', 'UPDATE langsung bertanggal lampau ditolak');
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p1,
        jsonb_build_object('berlaku_sampai', to_char((now() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD')))->>'status',
        'ok', 'hari terakhir masih boleh');
    PERFORM latihan_simpan_produk(adm, ps, '{"aktif":false}');
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p1, v_data || '{"aktif":false}')->>'status', 'ok', 'nonaktif bertanggal lampau boleh');
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p1, '{"aktif":true}')->>'status', 'tanggal_lampau', 'diaktifkan lagi ditolak');
    v_data := jsonb_build_object('nama', 'DRYRUN', 'tingkat', 'reguler', 'harga_normal', 50000,
        'berlaku_sampai', to_char(current_date + 200, 'YYYY-MM-DD'), 'aktif', true);
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p1, v_data || '{"harga_diskon":60000}')->>'status',
        'input_tidak_valid', 'diskon harus lebih kecil');
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p1, v_data || '{"berlaku_sampai":"bukan tanggal"}')->>'status',
        'input_tidak_valid', 'tanggal ngawur');

    PERFORM pg_temp.la_cek(latihan_simpan_penjualan(a, true)->>'status', 'bukan_admin', 'saklar hanya admin');
    PERFORM latihan_simpan_penjualan(adm, false);
    PERFORM pg_temp.la_cek(latihan_simpan_penjualan(adm, true)->>'status', 'ok', 'saklar penjualan');
    PERFORM pg_temp.la_cek((SELECT string_agg(DISTINCT aksi, ' ' ORDER BY aksi) FROM log_paket_latihan WHERE oleh = adm),
        'beri_akses cabut_akses jumlah_soal penjualan_aktif simpan_produk', 'semua perubahan tercatat');

    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3]: SEMUA SKENARIO LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Bonus kelas per RANGKAIAN (skenario fase 1) =======================
-- Tiap skenario satu blok sendiri, sub-transaksinya selalu dibatalkan.
CREATE FUNCTION pg_temp.la_atur(p_e UUID, p_daftar INT, p_keluar INT DEFAULT NULL, p_alasan TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE sql AS $$
    UPDATE enrollments SET tanggal_daftar = now() - make_interval(days => p_daftar),
        tanggal_keluar = CASE WHEN p_keluar IS NULL THEN NULL ELSE now() - make_interval(days => p_keluar) END,
        alasan_keluar = p_alasan
    WHERE id = p_e;
$$;

-- Jumlah baris akses yang SAH untuk baris bonus milik pendaftaran itu (0 atau 1).
CREATE FUNCTION pg_temp.la_hidup(p_e UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT count(*)::text FROM latihan_akses_berlaku((SELECT x.user_id FROM enrollments x WHERE x.id = p_e)) a
    JOIN latihan_akses k ON k.id = a.akses_id WHERE k.enrollment_id = p_e;
$$;

DO $$
DECLARE u UUID; ea UUID; eb UUID;
BEGIN
  -- skenario: F1 kelas A berjalan 130 hari lalu B >=7 sesi direfund: bonus B tidak hidup lewat A
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student');
    ea := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ea, 130);
    eb := pg_temp.la_enrollment(u, 8);  PERFORM pg_temp.la_atur(eb, 2);
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(ea)->>'status', 'ok', 'bonus A tercatat');
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(eb)->>'status', 'ok', 'bonus B tercatat');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(eb), '1', 'B berjalan: bonus hidup');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'A lewat 120 hari: bonus mati');
    PERFORM pg_temp.la_atur(eb, 2, 0, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(eb), '0', 'B direfund: bonus B tidak hidup lewat A yang berjalan');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u)), '0', 'tidak ada akses tersisa');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] F1: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE u UUID; ex UUID; ey UUID;
BEGIN
  -- skenario: F2 kelas dibeli terpisah dengan 2 sesi tidak layak bonus
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student');
    ex := pg_temp.la_enrollment(u, 10);
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(ex)->>'status', 'ok', 'X layak');
    ey := pg_temp.la_enrollment(u, 2);
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(ey)->>'status', 'tidak_memenuhi', 'Y 2 sesi ditolak');
    -- Baris bonus Y yang terlanjur ada (salah panggil) tidak boleh hidup menumpang X.
    INSERT INTO latihan_akses (user_id, cakupan, tingkat, sumber, enrollment_id) VALUES (u, 'semua', 'reguler', 'bonus_kelas', ey);
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ey), '0', 'Y tidak hidup lewat X yang berjalan');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ex), '1', 'X tetap hidup');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] F2: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE u UUID; ea UUID; eb UUID; ec UUID;
BEGIN
  -- skenario: F3 kelas terpisah tidak mewarisi batas 120 hari dan refund kelas lama tidak mencabut bonusnya
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student');
    ea := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ea, 130);                     -- lewat 120 hari
    eb := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(eb, 100, 60, 'dikeluarkan_admin'); -- bonus habis 30 hari lalu
    ec := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ec, 5);                       -- baru, berjalan
    PERFORM latihan_beri_akses_bonus_kelas(ea); PERFORM latihan_beri_akses_bonus_kelas(eb); PERFORM latihan_beri_akses_bonus_kelas(ec);
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ec), '1', 'C baru: hidup, tidak ikut batas A');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(eb), '0', 'B sudah lewat masa +30 hari: tidak diperpanjang kelas lain');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'A lewat 120 hari tetap mati walau C berjalan');
    PERFORM pg_temp.la_atur(ea, 130, 0, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ec), '1', 'refund A tidak mencabut bonus C');
    -- Kelas lama yang masih dalam masa +30 hari tidak ikut tercabut oleh refund kelas terpisah.
    PERFORM pg_temp.la_atur(eb, 100, 10, 'dikeluarkan_admin');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(eb), '1', 'B masih dalam +30 hari');
    PERFORM pg_temp.la_atur(ec, 5, 0, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(eb), '1', 'refund C tidak mencabut bonus B');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] F3: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE u UUID; ea UUID; eb UUID;
BEGIN
  -- skenario: F4 penerus 29 hari sesudah keluar sah, 31 hari tidak sah
  BEGIN
    PERFORM pg_temp.la_netral();
    -- 29 hari: penerus sah, mewarisi batas 120 hari dari kelas pertama (A mulai 125 hari lalu) -> mati.
    u := pg_temp.la_akun('student');
    ea := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ea, 125, 40, 'pindah_kelas');
    eb := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(eb, 11);
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(ea)->>'status', 'ok', 'bonus rangkaian');
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(eb)->>'status', 'sudah_ada', '29 hari: penerus sah, satu rangkaian');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', '29 hari: penerus sah, batas 120 hari dari A');
    -- 31 hari: bukan penerus, rangkaian sendiri (hitungan 120 hari sendiri) -> hidup.
    PERFORM pg_temp.la_atur(eb, 9);
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(eb)->>'status', 'ok', '31 hari: rangkaian sendiri, baris bonus sendiri');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(eb), '1', '31 hari: bukan penerus');
    -- Penerus sah (29 hari) direfund: seluruh rangkaian tercabut, termasuk A yang masih dalam +30 hari.
    PERFORM pg_temp.la_atur(ea, 60, 29, 'pindah_kelas'); PERFORM pg_temp.la_atur(eb, 0);
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '1', 'A dalam +30 hari, penerus berjalan');
    PERFORM pg_temp.la_atur(eb, 0, 0, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'refund penerus sah mencabut A juga');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] F4: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE u UUID; ea UUID; eb UUID;
BEGIN
  -- skenario: F5 kelas lama keluar bukan karena pindah lalu daftar kelas lain: bukan penerus
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student');
    -- Keluar biasa 'lainnya' 45 hari lalu (bonus habis 15 hari lalu), kelas B didaftar 3 hari lalu.
    ea := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ea, 60, 45, 'lainnya');
    eb := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(eb, 3);
    PERFORM latihan_beri_akses_bonus_kelas(ea); PERFORM latihan_beri_akses_bonus_kelas(eb);
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'A habis masa +30 hari; B tidak memperpanjangnya');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(eb), '1', 'B rangkaian sendiri');
    -- A keluar karena refund, B kelas lain: refund A tidak menyentuh B, refund B tidak menyentuh A.
    PERFORM pg_temp.la_atur(ea, 60, 5, 'lainnya');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '1', 'A keluar biasa 5 hari lalu: masih +30 hari');
    PERFORM pg_temp.la_atur(eb, 3, 0, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '1', 'refund B tidak mencabut A (bukan penerus)');
    PERFORM pg_temp.la_atur(eb, 3);
    PERFORM pg_temp.la_atur(ea, 60, 5, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'A direfund: mati');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(eb), '1', 'refund A tidak mencabut B (bukan penerus)');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] F5: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE u UUID; ea UUID; eb UUID;
BEGIN
  -- skenario: F6 pengaturan_latihan dihapus: bonus tidak membuka akses diam-diam
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student');
    ea := pg_temp.la_enrollment(u, 10);
    PERFORM latihan_beri_akses_bonus_kelas(ea);
    DELETE FROM pengaturan_latihan;
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM pengaturan_latihan), '0', 'baris pengaturan terhapus');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '1', 'kelas berjalan: bonus bawaan 7 sesi / 30 hari');
    PERFORM pg_temp.la_atur(ea, 130);
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'batas 120 hari tetap berlaku');
    PERFORM pg_temp.la_atur(ea, 60, 40, 'lainnya');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'keluar 40 hari lalu: bonus tidak abadi');
    PERFORM pg_temp.la_atur(ea, 60, 10, 'lainnya');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '1', 'keluar 10 hari lalu: masih +30 hari');
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(pg_temp.la_enrollment(u, 6))->>'status', 'tidak_memenuhi',
        '6 sesi tetap ditolak tanpa baris pengaturan');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] F6: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE u UUID; ea UUID; eb UUID;
BEGIN
  -- skenario: F7 skenario lama: pindah kelas dapat bonus, refund mencabut, batas 120 hari
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student');
    ea := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ea, 60, 40, 'pindah_kelas');
    PERFORM latihan_beri_akses_bonus_kelas(ea);
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'keluar tanpa penerus: +30 hari saja');
    eb := pg_temp.la_enrollment(u, 4); PERFORM pg_temp.la_atur(eb, 40);
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '1', 'pindah kelas tetap dapat bonus');
    PERFORM pg_temp.la_atur(eb, 40, 0, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'refund penerus mencabut');
    PERFORM pg_temp.la_atur(eb, 40);
    PERFORM pg_temp.la_atur(ea, 121, 40, 'pindah_kelas');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'batas 120 hari dari kelas asal');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] F7: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Verifikasi serang (fase 2) =======================
CREATE FUNCTION pg_temp.la_subtes_kosong(p_nama TEXT) RETURNS UUID LANGUAGE sql AS $$
    INSERT INTO subtes (nama, kategori) VALUES (p_nama, 'tps') RETURNING id;
$$;

DO $$
DECLARE u UUID; e1 UUID; e2 UUID; e3 UUID; e4 UUID;
BEGIN
  -- skenario: A1 pindah kelas berulang 3 kali: batas 120 hari tetap dari kelas pertama
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student');
    e1 := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(e1, 125, 80, 'pindah_kelas');
    e2 := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(e2, 80, 50, 'pindah_mode');
    e3 := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(e3, 50, 20, 'pindah_kelas');
    e4 := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(e4, 20);
    PERFORM latihan_beri_akses_bonus_kelas(e4);
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(e4), '0', 'rantai 4 kelas, awal 125 hari lalu: mati');
    PERFORM pg_temp.la_atur(e1, 100, 80, 'pindah_kelas');
    PERFORM pg_temp.la_atur(e2, 80, 50, 'pindah_mode');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(e4), '1', 'rantai mulai 100 hari lalu: hidup');
    PERFORM pg_temp.la_cek((SELECT (berakhir_pada IS NULL)::text FROM latihan_akses_berlaku(u)), 'true', 'berjalan: tanpa tanggal akhir');
    INSERT INTO sesi_kelas (enrollment_id, nomor_sesi, tanggal_dilaksanakan, dikonfirmasi_mentor)
    SELECT e4, n, current_date, true FROM generate_series(1, 10) n;
    PERFORM pg_temp.la_cek((SELECT (berakhir_pada = now() + interval '20 days')::text FROM latihan_akses_berlaku(u)),
        'true', 'selesai: akhir dipotong 120 hari dari kelas PERTAMA');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A1: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE adm UUID; u UUID; e1 UUID; s UUID; r JSONB;
BEGIN
  -- skenario: A2 beli kelas >=7 sesi lalu refund: bonus dicabut, akses reguler sumber lain tetap
  BEGIN
    PERFORM pg_temp.la_netral();
    adm := pg_temp.la_akun('admin'); u := pg_temp.la_akun('student'); s := pg_temp.la_subtes_kosong('DRYRUN A2');
    r := latihan_beri_akses_admin(adm, u, NULL, 'reguler', now() + interval '30 days', 'akses admin');
    e1 := pg_temp.la_enrollment(u, 7);
    PERFORM latihan_beri_akses_bonus_kelas(e1);
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u)), '2', 'admin + bonus');
    -- refund lewat pembayaran kelas (tanpa mengisi alasan_keluar)
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    SELECT u, 'kelas', kelas_id, 1000, 1000, 'refunded' FROM enrollments WHERE id = e1;
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(e1), '0', 'bonus dicabut oleh refund pembayaran kelas');
    PERFORM pg_temp.la_cek((SELECT string_agg(sumber, ',') FROM latihan_akses_berlaku(u)), 'admin', 'akses admin tidak ikut tercabut');
    PERFORM pg_temp.la_cek(akses_latihan_aktif(u, s, 'reguler')::text, 'true', 'subtes tetap terbuka lewat akses admin');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A2: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE u UUID; ea UUID; eb UUID;
BEGIN
  -- skenario: A3 dua kelas berjalan bersamaan, satu direfund: bonus rangkaian lain tetap
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student');
    ea := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ea, 20);
    eb := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(eb, 10);
    PERFORM latihan_beri_akses_bonus_kelas(ea); PERFORM latihan_beri_akses_bonus_kelas(eb);
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea) || pg_temp.la_hidup(eb), '11', 'keduanya hidup');
    PERFORM pg_temp.la_atur(ea, 20, 0, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea) || pg_temp.la_hidup(eb), '01', 'A tercabut, B tetap');
    PERFORM pg_temp.la_atur(ea, 20); PERFORM pg_temp.la_atur(eb, 10, 0, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea) || pg_temp.la_hidup(eb), '10', 'sebaliknya: B tercabut, A tetap');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A3: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE u UUID; e1 UUID; k UUID;
BEGIN
  -- skenario: A4 enrollment manual Admin tanpa pembayaran: bonus tetap diberikan
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student');
    e1 := pg_temp.la_enrollment(u, 10);          -- lunas, tanpa baris payments (cara Admin mendaftarkan manual)
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM payments WHERE user_id = u), '0', 'tanpa pembayaran');
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(e1)->>'status', 'ok', 'bonus diberikan');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(e1), '1', 'bonus hidup');
    -- Pembayaran non-kelas ber-item_id sama tidak bisa dipakai menutupi/menyulut refund.
    SELECT kelas_id INTO k FROM enrollments WHERE id = e1;
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    VALUES (u, 'lainnya', k, 1000, 1000, 'refunded');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(e1), '1', 'refund pembayaran non-kelas tidak mencabut');
    PERFORM pg_temp.la_atur(e1, 5, 0, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(e1), '0', 'refund manual Admin (alasan_keluar) tetap mencabut');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A4: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE adm UUID; u UUID; e1 UUID; s UUID; v_bayar UUID; ra JSONB;
BEGIN
  -- skenario: A5 akses bonus + akses bayar tumpang tindih: akhir masing-masing benar, pencabutan satu tidak mematikan lain
  BEGIN
    PERFORM pg_temp.la_netral();
    adm := pg_temp.la_akun('admin'); u := pg_temp.la_akun('student'); s := pg_temp.la_subtes_kosong('DRYRUN A5');
    e1 := pg_temp.la_enrollment(u, 10); PERFORM latihan_beri_akses_bonus_kelas(e1);
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    VALUES (u, 'lainnya', gen_random_uuid(), 10000, 10000, 'berhasil') RETURNING id INTO v_bayar;
    INSERT INTO latihan_akses (user_id, cakupan, subtes_id, sumber, payment_id, berakhir_pada)
    VALUES (u, 'subtes', s, 'bayar', v_bayar, now() + interval '10 days');
    PERFORM pg_temp.la_cek((SELECT string_agg(sumber || ':' || coalesce(to_char(berakhir_pada, 'YYYY-MM-DD'), 'NULL'), ',' ORDER BY sumber)
        FROM latihan_akses_berlaku(u)), 'bayar:' || to_char(now() + interval '10 days', 'YYYY-MM-DD') || ',bonus_kelas:NULL',
        'dua baris, akhir masing-masing sendiri');
    PERFORM pg_temp.la_cek(akses_latihan_aktif(u, s, 'reguler')::text, 'true', 'tumpang tindih: terbuka');
    -- bayar direfund -> bonus tetap
    UPDATE payments SET status = 'refunded' WHERE id = v_bayar;
    PERFORM pg_temp.la_cek((SELECT string_agg(sumber, ',') FROM latihan_akses_berlaku(u)), 'bonus_kelas', 'refund bayar tidak mematikan bonus');
    PERFORM pg_temp.la_cek(akses_latihan_aktif(u, s, 'reguler')::text, 'true', 'masih terbuka lewat bonus');
    -- bayar pulih, bonus dicabut Admin -> bayar tetap
    UPDATE payments SET status = 'berhasil' WHERE id = v_bayar;
    ra := latihan_cabut_akses(adm, (SELECT id FROM latihan_akses WHERE enrollment_id = e1), 'uji pencabutan');
    PERFORM pg_temp.la_cek(ra->>'status', 'ok', 'cabut bonus');
    PERFORM pg_temp.la_cek((SELECT string_agg(sumber, ',') FROM latihan_akses_berlaku(u)), 'bayar', 'pencabutan bonus tidak mematikan bayar');
    PERFORM pg_temp.la_cek(akses_latihan_aktif(u, s, 'reguler')::text, 'true', 'terbuka lewat bayar');
    UPDATE payments SET status = 'refunded' WHERE id = v_bayar;
    PERFORM pg_temp.la_cek(akses_latihan_aktif(u, s, 'reguler')::text, 'false', 'keduanya habis: tertutup');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A5: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE u UUID; e1 UUID; v_peran TEXT; v_sql TEXT; v_ditolak BOOLEAN; v_terbuka TEXT;
BEGIN
  -- skenario: A6 siswa (authenticated/anon) memanggil RPC bonus/akses: ditolak
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student'); e1 := pg_temp.la_enrollment(u, 10);
    FOREACH v_peran IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        FOREACH v_sql IN ARRAY ARRAY[
            format('SELECT latihan_beri_akses_bonus_kelas(%L)', e1),
            format('SELECT latihan_akses_berlaku(%L)', u),
            format('SELECT akses_latihan_aktif(%L, gen_random_uuid(), ''reguler'')', u),
            format('SELECT latihan_akhir_bonus(%L)', e1),
            format('SELECT latihan_enrollment_sah(%L)', e1),
            format('SELECT latihan_enrollment_direfund(%L)', e1),
            'SELECT latihan_ambang_sesi()', 'SELECT latihan_bonus_hari()', 'SELECT latihan_bonus_maks_hari()',
            format('SELECT latihan_beri_akses_admin(%L, %L, NULL, ''reguler'', now() + interval ''1 day'', ''x'')', u, u),
            format('SELECT latihan_cabut_akses(%L, gen_random_uuid(), ''x'')', u),
            format('SELECT latihan_mulai(''siswa'', %L, gen_random_uuid(), 5, 1)', u),
            format('SELECT latihan_klaim_anon(gen_random_uuid(), %L, 1)', u),
            format('SELECT latihan_simpan_penjualan(%L, true)', u),
            format('SELECT latihan_simpan_jumlah_soal(%L, gen_random_uuid(), 5)', u),
            'INSERT INTO latihan_akses (user_id, cakupan, tingkat, sumber, berakhir_pada) SELECT id, ''semua'', ''reguler'', ''admin'', now() + interval ''1 day'' FROM users LIMIT 1',
            'UPDATE pengaturan_latihan SET ambang_sesi_bonus = 1',
            'DELETE FROM pengaturan_latihan'] LOOP
            BEGIN
                EXECUTE format('SET LOCAL ROLE %I', v_peran);
                EXECUTE v_sql;
                RAISE EXCEPTION USING ERRCODE = 'SIDR1';
            EXCEPTION
                WHEN insufficient_privilege THEN v_ditolak := true;
                WHEN SQLSTATE 'SIDR1' THEN v_ditolak := false;
            END;
            RESET ROLE;
            PERFORM pg_temp.la_cek(v_ditolak::text, 'true', v_peran || ' ditolak: ' || left(v_sql, 60));
        END LOOP;
    END LOOP;
    -- Setelah semua percobaan: tidak ada akses, bonus belum tercatat.
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u), '0', 'tidak ada baris akses tercipta');
    -- Setiap fungsi latihan di skema public: anon/authenticated tidak punya EXECUTE.
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND (p.proname LIKE 'latihan\_%' OR p.proname IN ('akses_latihan_aktif', 'paket_latihan_jaga_harga', 'paket_latihan_jaga_tanggal'))
          AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
          AND p.proname NOT LIKE 'latihan\_siswa\_%'), '0', 'tidak ada fungsi latihan baru yang terbuka');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A6: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE adm UUID; u UUID; s UUID; e1 UUID; r JSONB;
BEGIN
  -- skenario: A7 latihan_mulai pemegang bonus: komposisi reguler, HOTS tidak bocor, jatah gratis utuh
  BEGIN
    PERFORM pg_temp.la_netral();
    adm := pg_temp.la_akun('admin'); u := pg_temp.la_akun('student');
    s := pg_temp.la_subtes(adm, 'DRYRUN A7', 10);
    e1 := pg_temp.la_enrollment(u, 10); PERFORM latihan_beri_akses_bonus_kelas(e1);
    r := latihan_mulai('siswa', u, s, 5, 1);
    PERFORM pg_temp.la_cek(r->>'status', 'dimulai', 'bonus: latihan dimulai');
    PERFORM pg_temp.la_cek(pg_temp.la_isi(r->>'sesi_id'), '10/10/0 berbayar', 'reguler: mudah+sedang, tanpa hots, bertanda berbayar');
    PERFORM pg_temp.la_cek(r->>'terpakai', '0', 'jatah gratis tidak berkurang');
    PERFORM pg_temp.la_selesai(u);
    PERFORM pg_temp.la_cek(latihan_mulai('siswa', u, s, 5, 1, NULL, 'hots')->>'status', 'tanpa_akses', 'bonus tidak membuka hots');
    -- Bonus habis: jatah gratis masih utuh.
    PERFORM pg_temp.la_atur(e1, 60, 40, 'lainnya');
    r := latihan_mulai('siswa', u, s, 5, 1);
    PERFORM pg_temp.la_cek(r->>'status', 'dimulai', 'sesudah bonus habis: gratis jalan');
    PERFORM pg_temp.la_cek(split_part(pg_temp.la_isi(r->>'sesi_id'), ' ', 2), 'gratis', 'bertanda gratis');
    PERFORM pg_temp.la_cek(r->>'terpakai', '1', 'baru sesi gratis pertama terhitung');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A7: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE adm UUID; u UUID; ea UUID; eb UUID; ec UUID; v_akses UUID;
BEGIN
  -- skenario: A8 satu rangkaian dua kelas >=7 sesi: satu baris bonus, pencabutan Admin tuntas
  BEGIN
    PERFORM pg_temp.la_netral();
    adm := pg_temp.la_akun('admin'); u := pg_temp.la_akun('student');
    ea := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ea, 60, 40, 'pindah_kelas');
    eb := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(eb, 40);
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(ea)->>'status', 'ok', 'bonus rangkaian tercatat sekali');
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(eb)->>'status', 'sudah_ada', 'penerus satu rangkaian tidak membuat baris kedua');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u AND sumber = 'bonus_kelas'), '1', 'satu baris bonus');
    SELECT id INTO v_akses FROM latihan_akses WHERE user_id = u AND sumber = 'bonus_kelas';
    PERFORM pg_temp.la_cek(latihan_cabut_akses(adm, v_akses, 'uji')->>'status', 'ok', 'Admin mencabut bonus');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u)), '0', 'pencabutan tuntas');
    -- Kelas lanjutan berikutnya di rangkaian yang sama tidak menghidupkan lagi bonus yang dicabut.
    PERFORM pg_temp.la_atur(eb, 40, 5, 'pindah_mode');
    ec := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ec, 3);
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(ec)->>'status', 'sudah_ada', 'kelas lanjutan tidak menghidupkan bonus yang dicabut');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u)), '0', 'tetap tertutup');
    -- Kelas terpisah (bukan penerus) tetap berhak atas bonusnya sendiri.
    ec := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ec, 1);
    PERFORM pg_temp.la_atur(eb, 40, 0, 'lainnya');
    PERFORM pg_temp.la_atur(eb, 100, 90, 'lainnya');
    PERFORM pg_temp.la_cek(latihan_beri_akses_bonus_kelas(ec)->>'status', 'ok', 'kelas terpisah mendapat bonus sendiri');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A8: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE u UUID; ea UUID; eb UUID; ec UUID;
BEGIN
  -- skenario: A9 rantai A>B>C, kelas TENGAH direfund: seluruh rangkaian tercabut
  BEGIN
    PERFORM pg_temp.la_netral();
    u := pg_temp.la_akun('student');
    ea := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ea, 70, 50, 'pindah_kelas');
    eb := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(eb, 50, 20, 'pindah_mode');
    ec := pg_temp.la_enrollment(u, 10); PERFORM pg_temp.la_atur(ec, 20);
    PERFORM latihan_beri_akses_bonus_kelas(ea);
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '1', 'rantai berjalan: hidup');
    PERFORM pg_temp.la_atur(eb, 50, 0, 'refund');
    PERFORM pg_temp.la_cek(pg_temp.la_hidup(ea), '0', 'kelas tengah direfund: rangkaian tercabut');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A9: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- Subtes tiruan dengan stok terbit per tingkat yang diatur (mudah / sedang / hots).
CREATE FUNCTION pg_temp.la_subtes_stok(p_admin UUID, p_nama TEXT, p_mudah INT, p_sedang INT, p_hots INT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
    v_subtes UUID;
    r JSONB;
BEGIN
    INSERT INTO subtes (nama, kategori) VALUES (p_nama, 'tps') RETURNING id INTO v_subtes;
    r := studio_soal_impor_admin(p_admin, jsonb_build_object('soal', (
        SELECT jsonb_agg(jsonb_build_object(
            'subtes_id', v_subtes, 'tipe', 'pilihan_ganda', 'redaksi', p_nama || ' ' || v.tk || ' ' || n,
            'konten', '{"v":1,"opsi":[{"label":"A","teks":"1"},{"label":"B","teks":"2"},{"label":"C","teks":"3"},{"label":"D","teks":"4"},{"label":"E","teks":"5"}]}'::jsonb,
            'kunci', '{"v":1,"opsi":"C"}'::jsonb, 'pembahasan', 'Dua ditambah satu sama dengan tiga.',
            'sumber_rujukan', 'Buatan sendiri', 'tingkat_kesulitan', v.tk))
        FROM (VALUES ('mudah', p_mudah), ('sedang', p_sedang), ('hots', p_hots)) v(tk, c), generate_series(1, v.c) n)));
    PERFORM pg_temp.la_cek(r->>'status', 'disimpan', 'siapkan soal ' || p_nama);
    PERFORM studio_soal_terbitkan_admin(p_admin, (SELECT array_agg(id) FROM soal_bank WHERE subtes_id = v_subtes), NULL);
    RETURN v_subtes;
END $$;

DO $$
DECLARE adm UUID; ub UUID; ua UUID; uh UUID; s UUID; t UUID; z UUID; e1 UUID; r JSONB;
BEGIN
  -- skenario: A7b stok kurang: ditambal dari SEDANG, tanpa HOTS; reguler+hots menurut p_tingkat
  BEGIN
    PERFORM pg_temp.la_netral();
    adm := pg_temp.la_akun('admin');
    ub := pg_temp.la_akun('student'); ua := pg_temp.la_akun('student'); uh := pg_temp.la_akun('student');
    s := pg_temp.la_subtes_stok(adm, 'DRYRUN A7b S', 5, 15, 30);   -- mudah kurang dari 10, reguler total 20 cukup
    t := pg_temp.la_subtes_stok(adm, 'DRYRUN A7b T', 3, 4, 30);    -- reguler total 7 < 20
    z := pg_temp.la_subtes_stok(adm, 'DRYRUN A7b Z', 0, 0, 10);    -- tanpa soal reguler sama sekali
    e1 := pg_temp.la_enrollment(ub, 10); PERFORM latihan_beri_akses_bonus_kelas(e1);
    PERFORM latihan_beri_akses_admin(adm, ua, NULL, 'reguler', now() + interval '30 days', 'uji A7b');

    -- bonus kelas dan akses admin: mudah 5 + sedang 15, jumlah 20, hots 0.
    r := latihan_mulai('siswa', ub, s, 5, 1);
    PERFORM pg_temp.la_cek(r->>'status', 'dimulai', 'bonus: dimulai');
    PERFORM pg_temp.la_cek(pg_temp.la_isi(r->>'sesi_id'), '5/15/0 berbayar', 'bonus: kekurangan mudah ditambal sedang, hots 0');
    PERFORM pg_temp.la_cek((SELECT jumlah_soal::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), '20', 'bonus: jumlah_soal sesi 20');
    RAISE NOTICE 'A7b bonus S: % jumlah_soal=%', pg_temp.la_isi(r->>'sesi_id'), (SELECT jumlah_soal FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid);
    r := latihan_mulai('siswa', ua, s, 5, 1);
    PERFORM pg_temp.la_cek(pg_temp.la_isi(r->>'sesi_id'), '5/15/0 berbayar', 'admin: kekurangan mudah ditambal sedang, hots 0');
    PERFORM pg_temp.la_cek((SELECT jumlah_soal::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), '20', 'admin: jumlah_soal sesi 20');

    -- stok reguler TOTAL kurang: tetap dimulai dengan soal reguler yang ada, tanpa HOTS.
    PERFORM pg_temp.la_selesai(ub);
    r := latihan_mulai('siswa', ub, t, 5, 1);
    PERFORM pg_temp.la_cek(r->>'status', 'dimulai', 'stok total kurang: tetap dimulai');
    PERFORM pg_temp.la_cek(pg_temp.la_isi(r->>'sesi_id'), '3/4/0 berbayar', 'stok total kurang: hanya reguler yang ada, hots 0');
    PERFORM pg_temp.la_cek((SELECT jumlah_soal::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), '7', 'jumlah_soal sesi = soal yang ada');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_jawaban WHERE sesi_id = (r->>'sesi_id')::uuid), '7', 'baris jawaban = 7');
    PERFORM pg_temp.la_cek(r->>'stok_menipis', 'true', 'stok_menipis menyala');
    RAISE NOTICE 'A7b stok total kurang T: % jumlah_soal=%', pg_temp.la_isi(r->>'sesi_id'), (SELECT jumlah_soal FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid);

    -- tanpa satu pun soal reguler (hanya hots ada): ditolak, tidak ada sesi, hots tidak dipakai menambal.
    PERFORM pg_temp.la_selesai(ub);
    r := latihan_mulai('siswa', ub, z, 5, 1);
    PERFORM pg_temp.la_cek(r->>'status', 'soal_belum_tersedia', 'tanpa soal reguler: status stok jelas');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = ub AND subtes_id = z), '0', 'tidak ada sesi dibuat');
    RAISE NOTICE 'A7b tanpa reguler Z: status=% sesi=%', r->>'status', (SELECT count(*) FROM latihan_sesi WHERE pemilik_id = ub AND subtes_id = z);

    -- pemegang reguler + hots: komposisi mengikuti p_tingkat; NULL memakai reguler dulu.
    PERFORM latihan_beri_akses_admin(adm, uh, NULL, 'reguler', now() + interval '30 days', 'uji A7b');
    PERFORM latihan_beri_akses_admin(adm, uh, NULL, 'hots', now() + interval '30 days', 'uji A7b');
    r := latihan_mulai('siswa', uh, s, 5, 1);
    PERFORM pg_temp.la_cek(pg_temp.la_isi(r->>'sesi_id'), '5/15/0 berbayar', 'reguler+hots, p_tingkat NULL: reguler');
    PERFORM pg_temp.la_selesai(uh);
    r := latihan_mulai('siswa', uh, s, 5, 1, NULL, 'hots');
    PERFORM pg_temp.la_cek(pg_temp.la_isi(r->>'sesi_id'), '0/0/20 berbayar', 'p_tingkat hots: hanya hots, 20 soal');
    PERFORM pg_temp.la_selesai(uh);
    r := latihan_mulai('siswa', uh, s, 5, 1, NULL, 'reguler');
    PERFORM pg_temp.la_cek(pg_temp.la_isi(r->>'sesi_id'), '5/15/0 berbayar', 'p_tingkat reguler: tanpa hots');
    RAISE NOTICE 'A7b reguler+hots: NULL/hots/reguler sesuai';
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A7b: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

DO $$
DECLARE adm UUID; u UUID; s UUID; e1 UUID; r JSONB; sebelum INT; sesudah INT; v_berbayar INT;
BEGIN
  -- skenario: A7c hitung langsung latihan_sesi: sesi berbayar tidak menambah jatah gratis, sesi gratis menambah tepat 1
  BEGIN
    PERFORM pg_temp.la_netral();
    adm := pg_temp.la_akun('admin'); u := pg_temp.la_akun('student');
    s := pg_temp.la_subtes(adm, 'DRYRUN A7c', 10);
    -- satu sesi gratis sebelum punya akses
    r := latihan_mulai('siswa', u, s, 5, 3);
    PERFORM pg_temp.la_cek(split_part(pg_temp.la_isi(r->>'sesi_id'), ' ', 2), 'gratis', 'sesi awal gratis');
    PERFORM pg_temp.la_selesai(u);
    e1 := pg_temp.la_enrollment(u, 10); PERFORM latihan_beri_akses_bonus_kelas(e1);
    SELECT count(*) INTO sebelum FROM latihan_sesi WHERE pemilik_id = u AND sumber_akses = 'gratis';
    r := latihan_mulai('siswa', u, s, 5, 3);
    PERFORM pg_temp.la_cek(split_part(pg_temp.la_isi(r->>'sesi_id'), ' ', 2), 'berbayar', 'sesi bonus berbayar');
    SELECT count(*) INTO sesudah FROM latihan_sesi WHERE pemilik_id = u AND sumber_akses = 'gratis';
    SELECT count(*) INTO v_berbayar FROM latihan_sesi WHERE pemilik_id = u AND sumber_akses = 'berbayar';
    RAISE NOTICE 'A7c gratis sebelum=% sesudah=% berbayar=%', sebelum, sesudah, v_berbayar;
    PERFORM pg_temp.la_cek(sebelum::text, '1', 'gratis sebelum = 1');
    PERFORM pg_temp.la_cek(sesudah::text, sebelum::text, 'sesi berbayar tidak mengubah hitungan gratis');
    PERFORM pg_temp.la_cek(v_berbayar::text, '1', 'tepat satu sesi berbayar');
    -- melanjutkan sesi berbayar juga tidak mengubah apa pun
    PERFORM pg_temp.la_cek(latihan_mulai('siswa', u, s, 5, 3)->>'status', 'dilanjutkan', 'lanjutkan sesi berbayar');
    PERFORM pg_temp.la_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = u), '2', 'tidak ada sesi baru saat dilanjutkan');
    PERFORM pg_temp.la_selesai(u);
    -- bonus habis -> latihan gratis dimulai, hitungan gratis naik tepat 1
    PERFORM pg_temp.la_atur(e1, 60, 40, 'lainnya');
    PERFORM pg_temp.la_cek(akses_latihan_aktif(u, s, 'reguler')::text, 'false', 'bonus habis');
    SELECT count(*) INTO sebelum FROM latihan_sesi WHERE pemilik_id = u AND sumber_akses = 'gratis';
    r := latihan_mulai('siswa', u, s, 5, 3);
    PERFORM pg_temp.la_cek(r->>'status', 'dimulai', 'gratis dimulai sesudah bonus habis');
    SELECT count(*) INTO sesudah FROM latihan_sesi WHERE pemilik_id = u AND sumber_akses = 'gratis';
    RAISE NOTICE 'A7c setelah bonus habis: gratis sebelum=% sesudah=% (selisih %)', sebelum, sesudah, sesudah - sebelum;
    PERFORM pg_temp.la_cek((sesudah - sebelum)::text, '1', 'gratis bertambah tepat 1');
    PERFORM pg_temp.la_cek(sesudah::text, '2', 'total gratis = 2');
    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v3] A7c: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;
