-- Skenario uji DRY-RUN untuk db/add_latihan_akses_selamanya.sql (akses yang DIBELI tanpa batas waktu).
-- Aman di database berisi data asli: akun, subtes, soal, kelas, dan pembayaran tiruan dibuat di dalam sub-transaksi
-- yang SELALU dibatalkan. Berdiri sendiri (fungsi bantu berawalan sl_), tidak bergantung pada file DRYRUN lain.
--
-- Jalankan SESUDAH migrasi baru DAN SESUDAH db/test_latihan_akses_DRYRUN.sql (skenario lama, termasuk serangan
-- A1-A9, harus tetap lulus). Tanpa migrasi baru, S1-S6, S9 harus GAGAL (itulah buktinya skenario ini bermakna).
--
-- Peta skenario:  S1 produk aktif tanpa tanggal tersimpan      S2 akses 'bayar' NULL berlaku sampai dicabut
--                 S3 refund dan pencabutan menghentikannya      S4 tanpa batas + bonus kelas bertumpuk
--                 S5 'bonus_kelas' NULL tetap mengikuti kelas   S6 latihan_mulai pemegang akses tanpa batas
--                 S7 penjaga harga tetap berlaku                S8 EXECUTE anon/authenticated tetap tertutup
--                 S9 produk berlaku_sampai terisi tetap valid (kompatibel mundur)
-- Harapan: satu NOTICE "LATIHAN AKSES SELAMANYA DRY-RUN [v4] <kode>: LULUS" per skenario; yang gagal menghentikan skrip.

CREATE FUNCTION pg_temp.sl_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL [v4]: % — diharapkan %, dapat %',
            p_pesan, coalesce(p_harap, '<NULL>'), coalesce(p_dapat, '<NULL>');
    END IF;
END $$;

CREATE FUNCTION pg_temp.sl_akun(p_peran TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO users (nama, email, password_hash)
    VALUES ('DRYRUN selamanya', 'dryrun-selamanya-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', 'x')
    RETURNING id INTO v;
    EXECUTE format('INSERT INTO user_roles (user_id, role_type, status) VALUES (%L, %L, %L)', v, p_peran, 'active');
    RETURN v;
END $$;

-- Subtes tiruan: p_per_tingkat soal terbit untuk tiap tingkat kesulitan.
CREATE FUNCTION pg_temp.sl_subtes(p_admin UUID, p_nama TEXT, p_per_tingkat INT) RETURNS UUID LANGUAGE plpgsql AS $$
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
    PERFORM pg_temp.sl_cek(r->>'status', 'disimpan', 'siapkan soal ' || p_nama);
    PERFORM studio_soal_terbitkan_admin(p_admin, (SELECT array_agg(id) FROM soal_bank WHERE subtes_id = v_subtes), NULL);
    RETURN v_subtes;
END $$;

-- "mudah/sedang/hots sumber_akses" satu sesi.
CREATE FUNCTION pg_temp.sl_isi(p_sesi TEXT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT format('%s/%s/%s %s', count(*) FILTER (WHERE b.tingkat_kesulitan = 'mudah'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'sedang'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'hots'), min(s.sumber_akses))
    FROM latihan_sesi s JOIN latihan_jawaban j ON j.sesi_id = s.id JOIN soal_bank b ON b.id = j.soal_id
    WHERE s.id = p_sesi::uuid;
$$;

CREATE FUNCTION pg_temp.sl_selesai(p_siswa UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    UPDATE latihan_sesi SET status = 'selesai', selesai_pada = clock_timestamp()
    WHERE pemilik_id = p_siswa AND status = 'berjalan';
END $$;

CREATE FUNCTION pg_temp.sl_enrollment(p_user UUID, p_sesi INT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_kelas UUID; v UUID;
BEGIN
    INSERT INTO kelas (nama, program_kategori, tingkat_kelas, kapasitas, jumlah_sesi)
    VALUES ('DRYRUN kelas', (enum_range(NULL::kelas_program))[1], (enum_range(NULL::tingkat_kelas))[1], 5, p_sesi)
    RETURNING id INTO v_kelas;
    INSERT INTO enrollments (user_id, kelas_id, status_pembayaran)
    VALUES (p_user, v_kelas, 'lunas') RETURNING id INTO v;
    RETURN v;
END $$;

CREATE FUNCTION pg_temp.sl_atur(p_e UUID, p_daftar INT, p_keluar INT DEFAULT NULL, p_alasan TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE sql AS $$
    UPDATE enrollments SET tanggal_daftar = now() - make_interval(days => p_daftar),
        tanggal_keluar = CASE WHEN p_keluar IS NULL THEN NULL ELSE now() - make_interval(days => p_keluar) END,
        alasan_keluar = p_alasan
    WHERE id = p_e;
$$;

-- Pembayaran Paket Latihan ('lainnya') berstatus tertentu; mengembalikan id-nya.
CREATE FUNCTION pg_temp.sl_bayar(p_user UUID, p_status TEXT DEFAULT 'berhasil') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    VALUES (p_user, 'lainnya', gen_random_uuid(), 10000, 10000, p_status::payment_status) RETURNING id INTO v;
    RETURN v;
END $$;

-- Akses 'bayar' TANPA batas waktu (berakhir_pada NULL). p_subtes NULL = semua subtes.
CREATE FUNCTION pg_temp.sl_akses_bayar(p_user UUID, p_subtes UUID, p_pay UUID, p_tingkat TEXT DEFAULT 'reguler') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO latihan_akses (user_id, cakupan, subtes_id, tingkat, sumber, payment_id, berakhir_pada)
    VALUES (p_user, CASE WHEN p_subtes IS NULL THEN 'semua' ELSE 'subtes' END, p_subtes, p_tingkat, 'bayar', p_pay, NULL)
    RETURNING id INTO v;
    RETURN v;
END $$;

-- Data asli (paket aktif, pengaturan yang sudah diubah Admin) tidak boleh ikut menentukan hasil. Dipanggil di AWAL
-- tiap sub-transaksi, jadi ikut dibatalkan. penjualan_aktif sengaja dibiarkan.
CREATE FUNCTION pg_temp.sl_netral() RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE k TEXT;
BEGIN
    UPDATE paket_latihan_produk SET aktif = false WHERE aktif;
    FOR k IN SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'pengaturan_latihan'
               AND column_name NOT IN ('satu', 'penjualan_aktif') AND column_default IS NOT NULL LOOP
        EXECUTE format('UPDATE pengaturan_latihan SET %I = DEFAULT', k);
    END LOOP;
END $$;

-- ======================= S1: produk aktif tanpa tanggal berakhir tersimpan =======================
DO $$
DECLARE adm UUID; s1 UUID; r JSONB; p UUID; v_data JSONB;
BEGIN
  -- skenario: S1 produk aktif tanpa berlaku_sampai tersimpan, hanya butuh harga normal
  BEGIN
    PERFORM pg_temp.sl_netral();
    adm := pg_temp.sl_akun('admin');
    s1 := pg_temp.sl_subtes(adm, 'DRYRUN S1', 3);
    UPDATE paket_latihan_produk SET aktif = false WHERE cakupan = 'semua';
    UPDATE paket_latihan_produk SET aktif = false;
    v_data := jsonb_build_object('nama', 'DRYRUN S1', 'cakupan', 'subtes', 'subtes_id', s1, 'tingkat', 'reguler',
                                 'harga_normal', 15000, 'aktif', true);
    r := latihan_simpan_produk(adm, NULL, v_data);
    PERFORM pg_temp.sl_cek(r->>'status', 'ok', 'produk baru aktif tanpa tanggal tersimpan');
    p := (r->>'produk_id')::uuid;
    PERFORM pg_temp.sl_cek((SELECT format('%s %s %s', harga_normal, aktif, berlaku_sampai IS NULL) FROM paket_latihan_produk WHERE id = p),
        '15000 t t', 'tersimpan aktif dengan berlaku_sampai NULL');
    -- Aktif tetap wajib punya harga normal.
    PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, NULL, v_data || jsonb_build_object('harga_normal', NULL, 'subtes_id', pg_temp.sl_subtes(adm, 'DRYRUN S1b', 1)))->>'status',
        'input_tidak_valid', 'aktif tanpa harga tetap ditolak');
    -- Produk bertanggal dikosongkan lewat simpan (null yang dikirim = kosong) tetap aktif.
    PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, p, '{"berlaku_sampai":"2099-12-31"}')->>'status', 'ok', 'isi tanggal');
    PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, p, '{"berlaku_sampai":null}')->>'status', 'ok', 'kosongkan tanggal sambil aktif');
    PERFORM pg_temp.sl_cek((SELECT format('%s %s', aktif, berlaku_sampai IS NULL) FROM paket_latihan_produk WHERE id = p), 't t', 'aktif tanpa tanggal');
    -- Kunci yang tidak dikirim tidak menyentuh berlaku_sampai yang tersimpan.
    PERFORM latihan_simpan_produk(adm, p, '{"berlaku_sampai":"2099-12-31"}');
    PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, p, '{"harga_normal":16000}')->>'status', 'ok', 'ubah harga saja');
    PERFORM pg_temp.sl_cek((SELECT (berlaku_sampai = DATE '2099-12-31')::text FROM paket_latihan_produk WHERE id = p), 'true', 'tanggal tersimpan tidak terhapus');
    RAISE NOTICE 'LATIHAN AKSES SELAMANYA DRY-RUN [v4] S1: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= S2: akses 'bayar' tanpa berakhir_pada berlaku sampai dicabut =======================
DO $$
DECLARE adm UUID; u UUID; s1 UUID; pay UUID; a UUID; v_ditolak BOOLEAN;
BEGIN
  -- skenario: S2 akses bayar berakhir_pada NULL = tanpa batas waktu; admin NULL tetap ditolak
  BEGIN
    PERFORM pg_temp.sl_netral();
    adm := pg_temp.sl_akun('admin'); u := pg_temp.sl_akun('student');
    s1 := pg_temp.sl_subtes(adm, 'DRYRUN S2', 3);
    pay := pg_temp.sl_bayar(u, 'menunggu');
    a := pg_temp.sl_akses_bayar(u, s1, pay);
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'false', 'belum lunas: belum berlaku');
    UPDATE payments SET status = 'berhasil'::payment_status WHERE id = pay;
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'true', 'lunas tanpa tanggal: berlaku');
    PERFORM pg_temp.sl_cek((SELECT format('%s %s', sumber, berakhir_pada IS NULL) FROM latihan_akses_berlaku(u)), 'bayar t', 'dilaporkan sumber bayar, akhir NULL');
    -- Sudah lama berlalu: tidak kedaluwarsa sendiri.
    UPDATE latihan_akses SET mulai_pada = now() - interval '3000 days', dibuat_pada = now() - interval '3000 days' WHERE id = a;
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'true', '3000 hari kemudian masih berlaku');
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'hots')::text, 'false', 'tingkat lain tidak ikut');
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(pg_temp.sl_akun('student'), s1, 'reguler')::text, 'false', 'siswa lain tidak ikut');
    -- Akses 'admin' tanpa tanggal tetap mustahil.
    BEGIN
        INSERT INTO latihan_akses (user_id, cakupan, tingkat, sumber, berakhir_pada, dibuat_oleh)
        VALUES (u, 'semua', 'reguler', 'admin', NULL, adm);
        v_ditolak := false;
    EXCEPTION WHEN check_violation THEN v_ditolak := true;
    END;
    PERFORM pg_temp.sl_cek(v_ditolak::text, 'true', 'admin tanpa tanggal ditolak CHECK');
    RAISE NOTICE 'LATIHAN AKSES SELAMANYA DRY-RUN [v4] S2: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= S3: refund dan pencabutan menghentikan akses tanpa batas =======================
DO $$
DECLARE adm UUID; u UUID; s1 UUID; pay UUID; pay2 UUID; a UUID; a2 UUID;
BEGIN
  -- skenario: S3 refund, pembayaran gagal, dan pencabutan Admin mengakhiri akses bayar tanpa batas
  BEGIN
    PERFORM pg_temp.sl_netral();
    adm := pg_temp.sl_akun('admin'); u := pg_temp.sl_akun('student');
    s1 := pg_temp.sl_subtes(adm, 'DRYRUN S3', 3);
    pay := pg_temp.sl_bayar(u);
    a := pg_temp.sl_akses_bayar(u, s1, pay);
    UPDATE latihan_akses SET mulai_pada = now() - interval '800 days' WHERE id = a;
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'true', 'berlaku sebelum refund');
    UPDATE payments SET status = 'refunded'::payment_status WHERE id = pay;
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'false', 'refund mencabut akses tanpa batas');
    PERFORM pg_temp.sl_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u)), '0', 'tidak ada akses tersisa');
    PERFORM pg_temp.sl_cek(latihan_mulai('siswa', u, s1, 5, 0, NULL, 'reguler')->>'status', 'tanpa_akses', 'latihan berbayar ditolak sesudah refund');
    UPDATE payments SET status = 'gagal'::payment_status WHERE id = pay;
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'false', 'status gagal tidak berlaku');
    -- Pencabutan Admin.
    pay2 := pg_temp.sl_bayar(u);
    a2 := pg_temp.sl_akses_bayar(u, NULL, pay2);
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'true', 'akses semua tanpa batas berlaku');
    PERFORM pg_temp.sl_cek(latihan_cabut_akses(adm, a2, 'salah orang')->>'status', 'ok', 'cabut akses tanpa batas');
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'false', 'dicabut tidak berlaku');
    PERFORM pg_temp.sl_cek(latihan_cabut_akses(adm, a2, 'salah orang')->>'status', 'sudah_dicabut', 'cabut idempoten');
    RAISE NOTICE 'LATIHAN AKSES SELAMANYA DRY-RUN [v4] S3: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= S4: tanpa batas + bonus kelas bertumpuk =======================
DO $$
DECLARE adm UUID; u UUID; s1 UUID; s2 UUID; e UUID; a UUID;
BEGIN
  -- skenario: S4 akses tanpa batas bertumpuk dengan bonus kelas tetap berlaku setelah bonus habis
  BEGIN
    PERFORM pg_temp.sl_netral();
    adm := pg_temp.sl_akun('admin'); u := pg_temp.sl_akun('student');
    s1 := pg_temp.sl_subtes(adm, 'DRYRUN S4a', 3); s2 := pg_temp.sl_subtes(adm, 'DRYRUN S4b', 3);
    a := pg_temp.sl_akses_bayar(u, s1, pg_temp.sl_bayar(u));
    e := pg_temp.sl_enrollment(u, 10);
    PERFORM pg_temp.sl_cek(latihan_beri_akses_bonus_kelas(e)->>'status', 'ok', 'bonus kelas diberikan');
    PERFORM pg_temp.sl_cek((SELECT string_agg(sumber || ':' || coalesce(to_char(berakhir_pada, 'YYYY'), 'NULL'), ',' ORDER BY sumber)
        FROM latihan_akses_berlaku(u)), 'bayar:NULL,bonus_kelas:NULL', 'keduanya NULL tetapi sumbernya berbeda');
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text || akses_latihan_aktif(u, s2, 'reguler')::text, 'truetrue',
        'bertumpuk: s1 (bayar+bonus) dan s2 (bonus) berlaku');
    -- Kelas selesai lama berselang: bonus habis, akses bayar tanpa batas tetap.
    PERFORM pg_temp.sl_atur(e, 60, 40, 'lainnya');
    PERFORM pg_temp.sl_cek((SELECT string_agg(sumber || ':' || coalesce(to_char(berakhir_pada, 'YYYY'), 'NULL'), ',' ORDER BY sumber)
        FROM latihan_akses_berlaku(u)), 'bayar:NULL', 'bonus habis, bayar tanpa batas tersisa');
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'true', 's1 tetap berlaku sesudah bonus habis');
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s2, 'reguler')::text, 'false', 's2 (hanya bonus) berhenti');
    -- Akses semua subtes tanpa batas juga mengalahkan bonus yang sudah habis.
    PERFORM pg_temp.sl_akses_bayar(u, NULL, pg_temp.sl_bayar(u));
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s2, 'reguler')::text, 'true', 'bayar semua tanpa batas membuka s2');
    -- Tumpang tindih dengan akses Admin bertanggal yang sudah lewat: yang tanpa batas menang.
    PERFORM latihan_beri_akses_admin(adm, u, s2, 'hots', now() + interval '10 days', 'uji S4');
    UPDATE latihan_akses SET berakhir_pada = now() - interval '1 second' WHERE user_id = u AND sumber = 'admin';
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s2, 'hots')::text, 'false', 'admin bertanggal lewat tidak berlaku (hots)');
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s2, 'reguler')::text, 'true', 'reguler tetap karena tanpa batas');
    RAISE NOTICE 'LATIHAN AKSES SELAMANYA DRY-RUN [v4] S4: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= S5: bonus_kelas NULL tetap mengikuti kelas dan batas 120 hari =======================
DO $$
DECLARE adm UUID; u UUID; s1 UUID; s2 UUID; e UUID; a UUID;
BEGIN
  -- skenario: S5 semantik NULL bonus_kelas tidak bocor ke akses bayar tanpa batas
  BEGIN
    PERFORM pg_temp.sl_netral();
    adm := pg_temp.sl_akun('admin'); u := pg_temp.sl_akun('student');
    s1 := pg_temp.sl_subtes(adm, 'DRYRUN S5a', 3); s2 := pg_temp.sl_subtes(adm, 'DRYRUN S5b', 3);
    a := pg_temp.sl_akses_bayar(u, s1, pg_temp.sl_bayar(u));   -- tanpa batas, hanya s1
    e := pg_temp.sl_enrollment(u, 10);
    PERFORM latihan_beri_akses_bonus_kelas(e);
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s2, 'reguler')::text, 'true', 'kelas berjalan: bonus berlaku di s2');
    -- batas keras 120 hari sejak pendaftaran
    PERFORM pg_temp.sl_atur(e, 119);
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s2, 'reguler')::text, 'true', 'hari ke-119 berlaku');
    PERFORM pg_temp.sl_atur(e, 121);
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s2, 'reguler')::text, 'false', 'lewat 120 hari: bonus mati walau kelas berjalan');
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'true', 'akses bayar tanpa batas tidak ikut batas 120 hari');
    -- refund kelas membunuh bonus, bukan akses bayar
    PERFORM pg_temp.sl_atur(e, 5, 0, 'refund');
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s2, 'reguler')::text, 'false', 'refund kelas: bonus mati');
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'true', 'refund kelas tidak menyentuh akses bayar');
    -- bonus yang berhenti mengikuti kelas: sesi terakhir + 30 hari
    PERFORM pg_temp.sl_atur(e, 20);
    DELETE FROM sesi_kelas WHERE enrollment_id = e;
    INSERT INTO sesi_kelas (enrollment_id, nomor_sesi, tanggal_dilaksanakan, dikonfirmasi_mentor)
    SELECT e, n, current_date - 10, true FROM generate_series(1, 10) n;
    PERFORM pg_temp.sl_cek((SELECT (berakhir_pada = ((current_date - 10 + 31)::timestamp AT TIME ZONE 'Asia/Jakarta'))::text
        FROM latihan_akses_berlaku(u) WHERE sumber = 'bonus_kelas'), 'true', 'selesai: sesi terakhir + 30 hari');
    RAISE NOTICE 'LATIHAN AKSES SELAMANYA DRY-RUN [v4] S5: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= S6: latihan_mulai pemegang akses tanpa batas =======================
DO $$
DECLARE adm UUID; u UUID; s1 UUID; s2 UUID; r JSONB; gratis_sebelum INT;
BEGIN
  -- skenario: S6 komposisi reguler, hots tidak bocor, jatah gratis tidak berkurang
  BEGIN
    PERFORM pg_temp.sl_netral();
    adm := pg_temp.sl_akun('admin'); u := pg_temp.sl_akun('student');
    s1 := pg_temp.sl_subtes(adm, 'DRYRUN S6a', 10); s2 := pg_temp.sl_subtes(adm, 'DRYRUN S6b', 10);
    r := latihan_mulai('siswa', u, s2, 5, 3);   -- satu sesi gratis dulu
    PERFORM pg_temp.sl_cek(split_part(pg_temp.sl_isi(r->>'sesi_id'), ' ', 2), 'gratis', 'sesi awal gratis');
    PERFORM pg_temp.sl_selesai(u);
    PERFORM pg_temp.sl_akses_bayar(u, s1, pg_temp.sl_bayar(u));
    SELECT count(*) INTO gratis_sebelum FROM latihan_sesi WHERE pemilik_id = u AND sumber_akses = 'gratis';
    PERFORM pg_temp.sl_cek(gratis_sebelum::text, '1', 'satu sesi gratis terpakai');

    r := latihan_mulai('siswa', u, s1, 5, 1);   -- batas gratis 1 sudah habis: hanya akses yang meloloskan
    PERFORM pg_temp.sl_cek(r->>'status', 'dimulai', 'melewati kuota gratis');
    PERFORM pg_temp.sl_cek(pg_temp.sl_isi(r->>'sesi_id'), '10/10/0 berbayar', 'reguler 20 soal: mudah+sedang, HOTS 0');
    PERFORM pg_temp.sl_cek((SELECT jumlah_soal::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), '20', 'bawaan 20 soal');
    PERFORM pg_temp.sl_cek(r->>'terpakai', '1', 'jatah gratis yang terpakai tidak bertambah');
    PERFORM pg_temp.sl_cek(latihan_mulai('siswa', u, s1, 5, 1)->>'status', 'dilanjutkan', 'lanjutkan sesi berbayar');
    PERFORM pg_temp.sl_selesai(u);
    PERFORM pg_temp.sl_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = u AND sumber_akses = 'gratis'), '1', 'hitungan gratis tetap 1');
    PERFORM pg_temp.sl_cek(latihan_mulai('siswa', u, s1, 5, 1, NULL, 'hots')->>'status', 'tanpa_akses', 'akses reguler tidak membuka hots');
    PERFORM pg_temp.sl_cek((SELECT count(*)::text FROM latihan_sesi s JOIN latihan_jawaban j ON j.sesi_id = s.id JOIN soal_bank b ON b.id = j.soal_id
        WHERE s.pemilik_id = u AND s.sumber_akses = 'berbayar' AND b.tingkat_kesulitan = 'hots'), '0', 'tidak ada soal HOTS di sesi berbayar');
    -- subtes yang tidak tercakup tetap kena kuota gratis.
    PERFORM pg_temp.sl_cek(latihan_mulai('siswa', u, s2, 5, 1)->>'status', 'kuota_habis', 'subtes lain tetap terkunci');
    -- akses semua subtes tanpa batas membukanya, tetap tanpa memakan jatah gratis.
    PERFORM pg_temp.sl_akses_bayar(u, NULL, pg_temp.sl_bayar(u));
    r := latihan_mulai('siswa', u, s2, 5, 1);
    PERFORM pg_temp.sl_cek(pg_temp.sl_isi(r->>'sesi_id'), '10/10/0 berbayar', 'semua subtes: reguler tanpa HOTS');
    PERFORM pg_temp.sl_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = u AND sumber_akses = 'gratis'), '1', 'jatah gratis tidak berkurang');
    RAISE NOTICE 'LATIHAN AKSES SELAMANYA DRY-RUN [v4] S6: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= S7: penjaga harga tetap berlaku (produk tanpa tanggal) =======================
DO $$
DECLARE adm UUID; s1 UUID; s2 UUID; p1 UUID; p2 UUID; r JSONB; v_data JSONB;
    -- Penjaga harga dihapus db/add_latihan_3a.sql: penolakan harga hanya diuji selama penjaganya masih ada (keadaan PR 2).
    v_jaga BOOLEAN := to_regprocedure('public.paket_latihan_jaga_harga()') IS NOT NULL;
BEGIN
  -- skenario: S7 harga semua subtes harus lebih murah dari total per subtes, tanpa tanggal berakhir
  BEGIN
    PERFORM pg_temp.sl_netral();
    adm := pg_temp.sl_akun('admin');
    s1 := pg_temp.sl_subtes(adm, 'DRYRUN S7a', 1); s2 := pg_temp.sl_subtes(adm, 'DRYRUN S7b', 1);
    UPDATE paket_latihan_produk SET aktif = false WHERE cakupan = 'semua';
    UPDATE paket_latihan_produk SET aktif = false;
    v_data := jsonb_build_object('nama', 'DRYRUN S7', 'tingkat', 'reguler', 'harga_normal', 50000, 'aktif', true);
    IF v_jaga THEN
        PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, NULL, v_data || '{"cakupan":"semua"}')->>'status', 'harga_melanggar', 'semua tanpa paket subtes aktif');
    END IF;
    r := latihan_simpan_produk(adm, NULL, v_data || jsonb_build_object('cakupan', 'subtes', 'subtes_id', s1));
    PERFORM pg_temp.sl_cek(r->>'status', 'ok', 'produk subtes 1 tanpa tanggal'); p1 := (r->>'produk_id')::uuid;
    r := latihan_simpan_produk(adm, NULL, v_data || jsonb_build_object('cakupan', 'subtes', 'subtes_id', s2, 'harga_normal', 40000));
    PERFORM pg_temp.sl_cek(r->>'status', 'ok', 'produk subtes 2 tanpa tanggal'); p2 := (r->>'produk_id')::uuid;
    IF v_jaga THEN
        PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, NULL, v_data || '{"cakupan":"semua","harga_normal":90000}')->>'status',
            'harga_melanggar', 'semua = total ditolak');
        PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, NULL, v_data || '{"cakupan":"semua","harga_normal":120000,"harga_diskon":90000}')->>'status',
            'harga_melanggar', 'harga diskon yang dihitung, sama dengan total ditolak');
    END IF;
    r := latihan_simpan_produk(adm, NULL, v_data || '{"cakupan":"semua","harga_normal":100000,"harga_diskon":89000}');
    PERFORM pg_temp.sl_cek(r->>'status', 'ok', 'semua lebih murah dari total: tersimpan tanpa tanggal');
    IF v_jaga THEN
        PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, p1, '{"harga_normal":30000}')->>'status', 'harga_melanggar', 'menurunkan harga subtes sampai total <= semua');
        PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, p2, '{"aktif":false}')->>'status', 'harga_melanggar', 'menonaktifkan subtes juga dijaga');
    END IF;
    PERFORM pg_temp.sl_cek((SELECT harga_normal::text FROM paket_latihan_produk WHERE id = p1), '50000', 'harga lama utuh');
    RAISE NOTICE 'LATIHAN AKSES SELAMANYA DRY-RUN [v4] S7: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= S8: hak eksekusi tetap tertutup =======================
DO $$
DECLARE v_peran TEXT; v_sql TEXT; v_ditolak BOOLEAN; f RECORD;
BEGIN
  -- skenario: S8 anon/authenticated tidak punya EXECUTE pada fungsi yang diganti maupun fungsi akses lain
  BEGIN
    PERFORM pg_temp.sl_netral();
    FOR f IN
        SELECT p.oid, p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN ('paket_latihan_jaga_tanggal', 'paket_latihan_jaga_harga', 'latihan_akhir_akses',
            'latihan_akses_berlaku', 'akses_latihan_aktif', 'latihan_mulai', 'latihan_akhir_bonus', 'latihan_simpan_produk',
            'latihan_beri_akses_admin', 'latihan_cabut_akses', 'latihan_beri_akses_bonus_kelas')
    LOOP
        PERFORM pg_temp.sl_cek(has_function_privilege('anon', f.oid, 'EXECUTE')::text, 'false', 'anon tidak boleh: ' || f.sig::text);
        PERFORM pg_temp.sl_cek(has_function_privilege('authenticated', f.oid, 'EXECUTE')::text, 'false', 'authenticated tidak boleh: ' || f.sig::text);
        PERFORM pg_temp.sl_cek(has_function_privilege('service_role', f.oid, 'EXECUTE')::text, 'true', 'service_role boleh: ' || f.sig::text);
    END LOOP;
    FOREACH v_peran IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        FOREACH v_sql IN ARRAY ARRAY[
            'SELECT 1 FROM latihan_akses', 'SELECT 1 FROM paket_latihan_produk',
            'SELECT latihan_akses_berlaku(gen_random_uuid())',
            'SELECT akses_latihan_aktif(gen_random_uuid(), gen_random_uuid(), ''reguler'')',
            'SELECT latihan_akhir_akses(NULL, NULL, now())'] LOOP
            BEGIN
                EXECUTE format('SET LOCAL ROLE %I', v_peran);
                EXECUTE v_sql;
                RAISE EXCEPTION USING ERRCODE = 'SIDR1';
            EXCEPTION
                WHEN insufficient_privilege THEN v_ditolak := true;
                WHEN SQLSTATE 'SIDR1' THEN v_ditolak := false;
            END;
            PERFORM pg_temp.sl_cek(v_ditolak::text, 'true', v_peran || ' ditolak: ' || v_sql);
        END LOOP;
    END LOOP;
    RAISE NOTICE 'LATIHAN AKSES SELAMANYA DRY-RUN [v4] S8: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= S9: kompatibel mundur (produk/akses bertanggal) =======================
DO $$
DECLARE adm UUID; u UUID; s1 UUID; r JSONB; p UUID; pay UUID; a UUID; v_ditolak BOOLEAN; v_hari_ini DATE := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  -- skenario: S9 berlaku_sampai yang tetap diisi bekerja seperti dulu
  BEGIN
    PERFORM pg_temp.sl_netral();
    adm := pg_temp.sl_akun('admin'); u := pg_temp.sl_akun('student');
    s1 := pg_temp.sl_subtes(adm, 'DRYRUN S9', 3);
    UPDATE paket_latihan_produk SET aktif = false WHERE cakupan = 'semua';
    UPDATE paket_latihan_produk SET aktif = false;
    r := latihan_simpan_produk(adm, NULL, jsonb_build_object('nama', 'DRYRUN S9', 'cakupan', 'subtes', 'subtes_id', s1, 'tingkat', 'reguler',
        'harga_normal', 50000, 'berlaku_sampai', to_char(v_hari_ini + 200, 'YYYY-MM-DD'), 'durasi_minimum_hari', 14, 'aktif', true));
    PERFORM pg_temp.sl_cek(r->>'status', 'ok', 'produk bertanggal + durasi minimum tersimpan'); p := (r->>'produk_id')::uuid;
    PERFORM pg_temp.sl_cek((SELECT format('%s %s', berlaku_sampai = v_hari_ini + 200, durasi_minimum_hari) FROM paket_latihan_produk WHERE id = p),
        't 14', 'nilai tersimpan');
    -- tanggal lampau tetap ditolak saat aktif; hari terakhir boleh; nonaktif bebas.
    PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, p, jsonb_build_object('berlaku_sampai', to_char(v_hari_ini - 1, 'YYYY-MM-DD')))->>'status',
        'tanggal_lampau', 'aktif bertanggal lampau ditolak');
    BEGIN
        UPDATE paket_latihan_produk SET berlaku_sampai = v_hari_ini - 2 WHERE id = p;
        v_ditolak := false;
    EXCEPTION WHEN SQLSTATE 'LP002' THEN v_ditolak := true;
    END;
    PERFORM pg_temp.sl_cek(v_ditolak::text, 'true', 'UPDATE langsung bertanggal lampau ditolak');
    PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, p, jsonb_build_object('berlaku_sampai', to_char(v_hari_ini, 'YYYY-MM-DD')))->>'status',
        'ok', 'hari terakhir masih boleh');
    PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, p, jsonb_build_object('berlaku_sampai', to_char(v_hari_ini - 1, 'YYYY-MM-DD'), 'aktif', false))->>'status',
        'ok', 'nonaktif bertanggal lampau boleh');
    PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, p, '{"aktif":true}')->>'status', 'tanggal_lampau', 'diaktifkan lagi dengan tanggal lampau ditolak');
    PERFORM pg_temp.sl_cek(latihan_simpan_produk(adm, p, '{"berlaku_sampai":"bukan tanggal"}')->>'status', 'input_tidak_valid', 'tanggal ngawur');
    -- Rumus akhir akses bertanggal tidak berubah; tanpa tanggal = NULL walau ada durasi minimum.
    PERFORM pg_temp.sl_cek(latihan_akhir_akses('2027-01-31', 30, '2027-01-25 10:00+07')::text, ('2027-02-24 10:00+07'::timestamptz)::text, 'beli mepet: durasi minimum menang');
    PERFORM pg_temp.sl_cek(latihan_akhir_akses('2027-01-31', 30, '2026-12-01 10:00+07')::text, ('2027-02-01 00:00+07'::timestamptz)::text, 'beli awal: tanggal berakhir menang');
    PERFORM pg_temp.sl_cek(latihan_akhir_akses('2027-01-31', NULL, '2027-03-01 10:00+07')::text, ('2027-02-01 00:00+07'::timestamptz)::text, 'tanpa durasi minimum');
    PERFORM pg_temp.sl_cek((latihan_akhir_akses(NULL, 30, now()) IS NULL)::text, 'true', 'tanpa tanggal: tanpa batas, durasi minimum tidak berlaku');
    PERFORM pg_temp.sl_cek((latihan_akhir_akses(NULL, NULL, now()) IS NULL)::text, 'true', 'tanpa tanggal dan tanpa durasi: tanpa batas');
    -- Akses 'bayar' bertanggal tetap kedaluwarsa; akses admin tetap bertanggal.
    pay := pg_temp.sl_bayar(u);
    INSERT INTO latihan_akses (user_id, cakupan, subtes_id, sumber, payment_id, berakhir_pada)
    VALUES (u, 'subtes', s1, 'bayar', pay, now() + interval '5 days') RETURNING id INTO a;
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'true', 'bayar bertanggal berlaku');
    PERFORM pg_temp.sl_cek((SELECT (berakhir_pada = now() + interval '5 days')::text FROM latihan_akses_berlaku(u)), 'true', 'akhir bertanggal dilaporkan');
    UPDATE latihan_akses SET berakhir_pada = now() - interval '1 second' WHERE id = a;
    PERFORM pg_temp.sl_cek(akses_latihan_aktif(u, s1, 'reguler')::text, 'false', 'bayar bertanggal kedaluwarsa');
    PERFORM pg_temp.sl_cek(latihan_beri_akses_admin(adm, u, s1, 'reguler', now() - interval '1 day', 'x')->>'status', 'berakhir_lampau', 'akses admin tanpa tanggal lampau tetap ditolak');
    RAISE NOTICE 'LATIHAN AKSES SELAMANYA DRY-RUN [v4] S9: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;
