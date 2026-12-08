-- Skenario uji DRY-RUN untuk db/add_latihan_akses.sql. Aman di database berisi data asli: akun, subtes,
-- soal, kelas, dan pembayaran tiruan dibuat di dalam sub-transaksi yang SELALU dibatalkan.
--
-- Database yang sudah memuat migrasinya: jalankan file ini saja.
-- Sebelum COMMIT: lihat petunjuk DRY-RUN di db/add_latihan_akses.sql.
--
-- Harapan: NOTICE "LATIHAN AKSES DRY-RUN [v1]: SEMUA SKENARIO LULUS".

CREATE FUNCTION pg_temp.la_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL [v1]: % — diharapkan %, dapat %',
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

DO $$
DECLARE
    adm UUID; a UUID; b UUID; c UUID; d UUID;
    s1 UUID; s2 UUID; sx UUID;
    r JSONB; v_akses UUID; v_semua UUID; v_bayar UUID; e1 UUID; e2 UUID; v_anon UUID := gen_random_uuid();
    m1 UUID; m2 UUID; m3 UUID;
    p1 UUID; p2 UUID; ps UUID; v_data JSONB;
    besok TIMESTAMPTZ := now() + interval '30 days';
    v_peran TEXT; v_sql TEXT; v_ditolak BOOLEAN; v_log INT;
BEGIN
  BEGIN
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
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, NULL, v_data || '{"cakupan":"semua"}')->>'status',
        'harga_melanggar', 'semua tanpa paket subtes aktif');
    r := latihan_simpan_produk(adm, NULL, v_data || jsonb_build_object('cakupan', 'subtes', 'subtes_id', s1));
    PERFORM pg_temp.la_cek(r->>'status', 'ok', 'produk subtes 1');
    p1 := (r->>'produk_id')::uuid;
    r := latihan_simpan_produk(adm, NULL, v_data || jsonb_build_object('cakupan', 'subtes', 'subtes_id', s2, 'harga_normal', 40000));
    p2 := (r->>'produk_id')::uuid;
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, NULL, v_data || jsonb_build_object('cakupan', 'subtes', 'subtes_id', s2))->>'status',
        'bentrok', 'satu produk aktif per subtes & tingkat');
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, NULL, v_data || '{"cakupan":"semua","harga_normal":90000}')->>'status',
        'harga_melanggar', 'semua = total ditolak');
    r := latihan_simpan_produk(adm, NULL, v_data || '{"cakupan":"semua","harga_normal":100000,"harga_diskon":89000}');
    PERFORM pg_temp.la_cek(r->>'status', 'ok', 'harga diskon yang dihitung');
    ps := (r->>'produk_id')::uuid;
    SELECT count(*) INTO v_log FROM log_paket_latihan WHERE oleh = adm AND aksi = 'simpan_produk';
    PERFORM pg_temp.la_cek(v_log::text, '3', 'hanya simpan yang berhasil tercatat');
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
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p1, v_data || '{"nama":"DRYRUN"}')->>'status', 'tidak_berubah', 'simpan idempoten');
    PERFORM pg_temp.la_cek(latihan_simpan_produk(adm, p1, v_data || '{"berlaku_sampai":null}')->>'status',
        'input_tidak_valid', 'aktif wajib punya tanggal berakhir');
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

    RAISE NOTICE 'LATIHAN AKSES DRY-RUN [v1]: SEMUA SKENARIO LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;
