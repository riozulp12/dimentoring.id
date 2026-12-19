-- Skenario uji DRY-RUN untuk db/add_latihan_3a.sql (saran harga bukan aturan, kuota bonus kelas 30 soal, privasi log).
-- Aman di database berisi data asli: akun, subtes, soal, kelas, produk, dan pembayaran tiruan dibuat di dalam
-- sub-transaksi yang SELALU dibatalkan. Berdiri sendiri (fungsi bantu berawalan tg_). Tanggal uji paket memakai 2099.
--
-- Jalankan SESUDAH migrasi baru, DAN SESUDAH db/test_latihan_akses_DRYRUN.sql, db/test_latihan_akses_selamanya_DRYRUN.sql,
-- db/test_latihan_paket_daftar_DRYRUN.sql (semuanya harus tetap lulus). Tanpa migrasi baru, SETIAP skenario H1-H10 yang
-- menyangkut perilaku baru harus GAGAL (itulah buktinya skenario ini bermakna).
--
-- Peta skenario:  H1 (a) harga bebas: gabungan/semua >= jumlah satuan boleh disimpan dan diaktifkan; penjaga lain tetap
--                 H2 (b) kuota bonus: 30 soal berbeda per subtes; sesi ke-2 diberi sisa; sisa 0 -> kuota_bonus_habis;
--                        soal ulang tidak menambah; sesi ditinggalkan tetap memakai kuota; melanjutkan gratis; per subtes
--                 H3 (c) pemegang akses bayar/admin di subtes yang sama tidak dibatasi
--                 H4 (d) bonus baru sesudah bonus lama berakhir = kuota baru
--                 H5 (e) refund kelas tetap mencabut bonus
--                 H6 (f) latihan gratis / anonim / klaim identik; HOTS tidak bocor; komposisi benar
--                 H7 (g) EXECUTE anon/authenticated false untuk fungsi baru/berubah
--                 H8 (h) hapus akun menganonimkan user_id dan alasan di log; log administratif lain utuh
--                 H9 (i) MASA BONUS: (a) kelas B dibeli bersamaan lalu refund A = sisa tetap; (b) A berakhir, B berjalan = sisa tetap;
--                        (c) jeda lalu kelas C = kuota baru; (d) satu bonus tanpa riwayat; (e) refund tunggal mencabut bonus;
--                        (f) per subtes terpisah; pencabutan Admin tidak menghidupkan kembali
--                 H10 (j) bonus habis dan tanpa akses bayar: jatah gratis dipakai; jatah gratis habis / tingkat eksplisit =
--                        kuota_bonus_habis; akses bayar menang; siswa tanpa kelas identik
--                 H11 (k) refund TIDAK memperpendek masa: alasan_keluar+tanggal_keluar, payments.refunded, batal, alasan tanpa tanggal ->
--                        sisa tetap 0 sesudah 31+ hari dan kelas B; keluar wajar (bukan refund) tetap kuota baru
-- Harapan: satu NOTICE "PAKET 3A DRY-RUN [v6] <kode>: LULUS" per skenario; yang gagal menghentikan skrip.

CREATE FUNCTION pg_temp.tg_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL [v6]: % — diharapkan %, dapat %',
            p_pesan, coalesce(p_harap, '<NULL>'), coalesce(p_dapat, '<NULL>');
    END IF;
END $$;

CREATE FUNCTION pg_temp.tg_akun(p_peran TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO users (nama, email, password_hash)
    VALUES ('DRYRUN 3a', 'dryrun-3a-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', 'x')
    RETURNING id INTO v;
    EXECUTE format('INSERT INTO user_roles (user_id, role_type, status) VALUES (%L, %L, %L)', v, p_peran, 'active');
    RETURN v;
END $$;

-- Subtes tiruan tanpa soal.
CREATE FUNCTION pg_temp.tg_s(p_nama TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    EXECUTE format('INSERT INTO subtes (nama, kategori) VALUES (%L, %L) RETURNING id', p_nama, 'tps') INTO v;
    RETURN v;
END $$;

-- Subtes tiruan dengan p_per_tingkat soal terbit untuk tiap tingkat kesulitan (mudah, sedang, hots).
CREATE FUNCTION pg_temp.tg_ss(p_admin UUID, p_nama TEXT, p_per_tingkat INT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
    v_subtes UUID;
    r JSONB;
BEGIN
    v_subtes := pg_temp.tg_s(p_nama);
    r := studio_soal_impor_admin(p_admin, jsonb_build_object('soal', (
        SELECT jsonb_agg(jsonb_build_object(
            'subtes_id', v_subtes, 'tipe', 'pilihan_ganda', 'redaksi', p_nama || ' nomor ' || n,
            'konten', '{"v":1,"opsi":[{"label":"A","teks":"1"},{"label":"B","teks":"2"},{"label":"C","teks":"3"},{"label":"D","teks":"4"},{"label":"E","teks":"5"}]}'::jsonb,
            'kunci', '{"v":1,"opsi":"C"}'::jsonb, 'pembahasan', 'Dua ditambah satu sama dengan tiga.',
            'sumber_rujukan', 'Buatan sendiri', 'tingkat_kesulitan', (ARRAY['mudah','sedang','hots'])[1 + (n - 1) % 3]))
        FROM generate_series(1, p_per_tingkat * 3) AS n)));
    PERFORM pg_temp.tg_cek(r->>'status', 'disimpan', 'siapkan soal ' || p_nama);
    PERFORM studio_soal_terbitkan_admin(p_admin, (SELECT array_agg(id) FROM soal_bank WHERE subtes_id = v_subtes), NULL);
    RETURN v_subtes;
END $$;

-- Isian produk untuk latihan_simpan_produk. p_mulai/p_sampai teks yyyy-mm-dd atau NULL; p_ids hanya untuk 'pilihan'.
CREATE FUNCTION pg_temp.tg_p(p_nama TEXT, p_cakupan TEXT, p_subtes UUID, p_tingkat TEXT, p_harga INT,
                             p_mulai TEXT, p_sampai TEXT, p_aktif BOOLEAN, p_ids UUID[] DEFAULT NULL, p_diskon INT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql AS $$
    SELECT jsonb_build_object('nama', p_nama, 'cakupan', p_cakupan, 'subtes_id', p_subtes, 'tingkat', p_tingkat,
                              'harga_normal', p_harga, 'harga_diskon', p_diskon, 'dijual_mulai', p_mulai,
                              'dijual_sampai', p_sampai, 'aktif', p_aktif, 'subtes_ids', to_jsonb(p_ids));
$$;

CREATE FUNCTION pg_temp.tg_enrollment(p_user UUID, p_sesi INT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_kelas UUID; v UUID;
BEGIN
    INSERT INTO kelas (nama, program_kategori, tingkat_kelas, kapasitas, jumlah_sesi)
    VALUES ('DRYRUN kelas 3a', (enum_range(NULL::kelas_program))[1], (enum_range(NULL::tingkat_kelas))[1], 5, p_sesi)
    RETURNING id INTO v_kelas;
    INSERT INTO enrollments (user_id, kelas_id, status_pembayaran)
    VALUES (p_user, v_kelas, 'lunas') RETURNING id INTO v;
    RETURN v;
END $$;

CREATE FUNCTION pg_temp.tg_atur(p_e UUID, p_daftar INT, p_keluar INT DEFAULT NULL, p_alasan TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE sql AS $$
    UPDATE enrollments SET tanggal_daftar = now() - make_interval(days => p_daftar),
        tanggal_keluar = CASE WHEN p_keluar IS NULL THEN NULL ELSE now() - make_interval(days => p_keluar) END,
        alasan_keluar = p_alasan
    WHERE id = p_e;
$$;

-- Siswa baru dengan bonus kelas sah (kelas 10 sesi, berjalan).
CREATE FUNCTION pg_temp.tg_siswa_bonus(OUT p_user UUID, OUT p_enrollment UUID) LANGUAGE plpgsql AS $$
BEGIN
    p_user := pg_temp.tg_akun('student');
    p_enrollment := pg_temp.tg_enrollment(p_user, 10);
    PERFORM pg_temp.tg_cek(latihan_beri_akses_bonus_kelas(p_enrollment)->>'status', 'ok', 'bonus kelas tercatat');
END $$;

CREATE FUNCTION pg_temp.tg_selesai(p_pemilik UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    UPDATE latihan_sesi SET status = 'selesai', selesai_pada = clock_timestamp() WHERE pemilik_id = p_pemilik AND status = 'berjalan';
END $$;

-- "mudah/sedang/hots sumber_akses" satu sesi.
CREATE FUNCTION pg_temp.tg_isi(p_sesi TEXT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT format('%s/%s/%s %s', count(*) FILTER (WHERE b.tingkat_kesulitan = 'mudah'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'sedang'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'hots'), min(s.sumber_akses))
    FROM latihan_sesi s JOIN latihan_jawaban j ON j.sesi_id = s.id JOIN soal_bank b ON b.id = j.soal_id
    WHERE s.id = p_sesi::uuid;
$$;

CREATE FUNCTION pg_temp.tg_bayar(p_user UUID) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    VALUES (p_user, 'lainnya', gen_random_uuid(), 10000, 10000, 'berhasil') RETURNING id INTO v;
    RETURN v;
END $$;

-- Data asli (paket aktif, pengaturan yang sudah diubah Admin) tidak boleh ikut menentukan hasil. Dipanggil di AWAL
-- tiap sub-transaksi, jadi ikut dibatalkan. penjualan_aktif sengaja dibiarkan.
CREATE FUNCTION pg_temp.tg_netral() RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE k TEXT;
BEGIN
    UPDATE paket_latihan_produk SET aktif = false WHERE aktif;
    FOR k IN SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'pengaturan_latihan'
               AND column_name NOT IN ('satu', 'penjualan_aktif') AND column_default IS NOT NULL LOOP
        EXECUTE format('UPDATE pengaturan_latihan SET %I = DEFAULT', k);
    END LOOP;
END $$;

-- ======================= H1 (a): harga bebas, penjaga lain tetap =======================
DO $$
DECLARE adm UUID; sa UUID; sb UUID; sc UUID; sd UUID; r JSONB; a UUID; b UUID; g1 UUID; v_ok BOOLEAN;
BEGIN
  -- skenario: H1 gabungan/semua boleh >= jumlah satuan, aktif tanpa satuan boleh; tumpang tindih/himpunan/tanggal/CHECK tetap
  BEGIN
    PERFORM pg_temp.tg_netral();
    adm := pg_temp.tg_akun('admin');
    sa := pg_temp.tg_s('DRYRUN H1a'); sb := pg_temp.tg_s('DRYRUN H1b'); sc := pg_temp.tg_s('DRYRUN H1c'); sd := pg_temp.tg_s('DRYRUN H1d');
    UPDATE paket_latihan_produk SET aktif = false;
    a := (latihan_simpan_produk(adm, NULL, pg_temp.tg_p('A', 'subtes', sa, 'reguler', 20000, NULL, NULL, true))->>'produk_id')::uuid;
    b := (latihan_simpan_produk(adm, NULL, pg_temp.tg_p('B', 'subtes', sb, 'reguler', 30000, NULL, NULL, true))->>'produk_id')::uuid;

    -- Gabungan: sama dengan jumlah satuan (50000), lebih mahal (60000), dan diskon yang sama dengan jumlah: semuanya boleh.
    r := latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Gab sama', 'pilihan', NULL, 'reguler', 50000, '2099-01-01', '2099-01-31', true, ARRAY[sa, sb]));
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'gabungan sama dengan jumlah satuan: boleh diaktifkan');
    r := latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Gab mahal', 'pilihan', NULL, 'reguler', 60000, '2099-02-01', '2099-02-28', true, ARRAY[sa, sb]));
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'gabungan lebih mahal dari jumlah satuan: boleh diaktifkan');
    g1 := (r->>'produk_id')::uuid;
    PERFORM pg_temp.tg_cek((SELECT harga_normal::text FROM paket_latihan_produk WHERE id = g1), '60000', 'harga tersimpan apa adanya');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Gab diskon', 'pilihan', NULL, 'reguler', 80000, '2099-03-01', '2099-03-31', true, ARRAY[sa, sb], 50000))->>'status',
        'ok', 'diskon yang sama dengan jumlah satuan: boleh');
    -- Gabungan aktif tanpa paket satuan (sd tidak punya satuan), dan di tingkat HOTS yang tidak punya satuan sama sekali.
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Gab tanpa satuan', 'pilihan', NULL, 'reguler', 1000, '2099-04-01', '2099-04-30', true, ARRAY[sa, sd]))->>'status',
        'ok', 'gabungan aktif tanpa paket satuan: boleh');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Gab HOTS', 'pilihan', NULL, 'hots', 1000, NULL, NULL, true, ARRAY[sa, sb]))->>'status',
        'ok', 'gabungan HOTS tanpa satuan HOTS: boleh');
    -- Semua subtes: tanpa satuan aktif, sama dengan total, lebih mahal dari total.
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Semua mahal', 'semua', NULL, 'reguler', 90000, '2099-05-01', '2099-05-31', true))->>'status',
        'ok', 'semua subtes lebih mahal dari jumlah satuan (50000): boleh');
    -- Mengubah/menonaktifkan/menghapus paket satuan tidak lagi ditolak oleh gabungan.
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, a, '{"harga_normal":5000}')->>'status', 'ok', 'satuan jadi lebih murah: boleh');
    BEGIN
        UPDATE paket_latihan_produk SET harga_normal = 4000 WHERE id = a;
        v_ok := true;
    EXCEPTION WHEN SQLSTATE 'LP001' THEN v_ok := false;
    END;
    PERFORM pg_temp.tg_cek(v_ok::text, 'true', 'UPDATE langsung harga tidak ditolak database');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, b, '{"aktif":false}')->>'status', 'ok', 'menonaktifkan satuan: boleh');
    PERFORM pg_temp.tg_cek(latihan_hapus_produk(adm, b)->>'status', 'ok', 'menghapus satuan: boleh');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, g1, '{"harga_normal":900000}')->>'status', 'ok', 'gabungan naik berapa pun: boleh');

    -- Penjaga yang TETAP berlaku.
    r := latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Gab tumpang', 'pilihan', NULL, 'reguler', 1000, '2099-02-15', '2099-02-20', true, ARRAY[sa, sb]));
    PERFORM pg_temp.tg_cek(r->>'status', 'bentrok', 'jendela jual beririsan tetap ditolak');
    PERFORM pg_temp.tg_cek((r->>'pesan' LIKE '%Gab mahal%')::text, 'true', 'pesan menyebut paket yang bentrok');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Semua tumpang', 'semua', NULL, 'reguler', 1000, '2099-05-15', '2099-06-15', true))->>'status',
        'bentrok', 'paket semua beririsan tetap ditolak');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Gab satu', 'pilihan', NULL, 'reguler', 1000, NULL, NULL, false, ARRAY[sa]))->>'status',
        'input_tidak_valid', 'himpunan 1 subtes ditolak');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Gab dobel', 'pilihan', NULL, 'reguler', 1000, NULL, NULL, false, ARRAY[sa, sa]))->>'status',
        'input_tidak_valid', 'himpunan dobel ditolak');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Gab 7', 'pilihan', NULL, 'reguler', 1000, NULL, NULL, false,
        ARRAY[sa, sb, sc, sd, pg_temp.tg_s('DRYRUN H1e'), pg_temp.tg_s('DRYRUN H1f'), pg_temp.tg_s('DRYRUN H1g')]))->>'status', 'input_tidak_valid', 'himpunan 7 subtes ditolak');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Terbalik', 'subtes', sc, 'reguler', 1000, '2099-05-10', '2099-05-01', true))->>'status',
        'input_tidak_valid', 'dijual_mulai sesudah dijual_sampai ditolak');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Diskon', 'subtes', sc, 'reguler', 1000, NULL, NULL, true, NULL, 1000))->>'status',
        'input_tidak_valid', 'CHECK harga diskon < normal tetap berlaku');
    PERFORM pg_temp.tg_cek(latihan_simpan_produk(adm, NULL, jsonb_build_object('nama', 'Lampau', 'cakupan', 'subtes', 'subtes_id', sc, 'tingkat', 'reguler',
        'harga_normal', 1000, 'berlaku_sampai', '2000-01-01', 'aktif', true))->>'status', 'tanggal_lampau', 'tanggal berakhir lampau tetap ditolak');
    PERFORM pg_temp.tg_cek(to_regprocedure('public.paket_latihan_jaga_harga()')::text, NULL, 'fungsi penjaga harga sudah tidak ada');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM pg_trigger WHERE tgname = 'trg_paket_latihan_jaga_harga'), '0', 'trigger penjaga harga sudah tidak ada');
    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H1: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= H2 (b): kuota bonus 30 soal berbeda per subtes =======================
DO $$
DECLARE adm UUID; u UUID; e UUID; s UUID; s2 UUID; skecil UUID; r JSONB; sebelum INT; v_sesi UUID;
BEGIN
  -- skenario: H2 30 soal berbeda per subtes; sesi ke-2 diberi sisa; sisa 0 habis tanpa sesi; ulang tidak menambah; tinggalkan tetap memakai
  BEGIN
    PERFORM pg_temp.tg_netral();
    adm := pg_temp.tg_akun('admin');
    s := pg_temp.tg_ss(adm, 'DRYRUN H2 besar', 20);     -- 40 soal reguler (mudah+sedang), 20 HOTS
    s2 := pg_temp.tg_ss(adm, 'DRYRUN H2 lain', 20);
    skecil := pg_temp.tg_ss(adm, 'DRYRUN H2 kecil', 3);  -- hanya 6 soal reguler
    SELECT p_user, p_enrollment INTO u, e FROM pg_temp.tg_siswa_bonus();
    PERFORM pg_temp.tg_cek(latihan_bonus_kuota()::text, '30', 'kuota bawaan 30');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '30', 'sisa awal 30');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(pg_temp.tg_akun('student'), s)::text, NULL, 'tanpa bonus: sisa NULL (bukan 0)');

    -- Sesi 1: ukuran bawaan 20; ditinggalkan (tak satu pun dijawab) tetap memakai kuota.
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'sesi bonus pertama');
    PERFORM pg_temp.tg_cek(pg_temp.tg_isi(r->>'sesi_id'), '10/10/0 berbayar', 'reguler 20 soal, HOTS tidak bocor');
    PERFORM pg_temp.tg_cek(r->>'bonus_sisa', '10', 'respons memuat sisa kuota bonus');
    PERFORM pg_temp.tg_cek(r->>'bonus_kuota', '30', 'respons memuat kuota bonus');
    PERFORM pg_temp.tg_cek(r->>'terpakai', '0', 'jatah gratis tidak berkurang');
    PERFORM pg_temp.tg_cek((SELECT memakai_bonus_kelas::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), 'true', 'sesi bertanda bonus');
    PERFORM pg_temp.tg_cek(latihan_bonus_terpakai(u, s)::text, '20', 'sesi yang belum dijawab sudah memakai kuota');
    -- Melanjutkan sesi berjalan: tidak memakan kuota dan tidak membuat sesi.
    sebelum := (SELECT count(*) FROM latihan_sesi WHERE pemilik_id = u);
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.tg_cek(r->>'status', 'dilanjutkan', 'melanjutkan sesi bonus');
    PERFORM pg_temp.tg_cek(r->>'bonus_sisa', '10', 'melanjutkan: sisa tetap');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = u), sebelum::text, 'melanjutkan tidak membuat sesi');
    PERFORM pg_temp.tg_cek(latihan_bonus_terpakai(u, s)::text, '20', 'melanjutkan tidak memakan kuota');
    PERFORM pg_temp.tg_selesai(u);

    -- Sesi 2: hanya sisa 10; soal baru didahulukan sehingga total berbeda = 30.
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'sesi bonus kedua');
    PERFORM pg_temp.tg_cek(pg_temp.tg_isi(r->>'sesi_id'), '5/5/0 berbayar', 'ukuran = sisa (10), komposisi reguler');
    PERFORM pg_temp.tg_cek(r->>'bonus_sisa', '0', 'sisa 0 sesudah sesi kedua');
    PERFORM pg_temp.tg_cek(latihan_bonus_terpakai(u, s)::text, '30', 'tepat 30 soal berbeda');
    PERFORM pg_temp.tg_selesai(u);

    -- Sesi 3: sisa 0 -> kuota_bonus_habis, tanpa sesi baru, tanpa memakai jatah gratis.
    sebelum := (SELECT count(*) FROM latihan_sesi WHERE pemilik_id = u);
    r := latihan_mulai('siswa', u, s, 5, 0);
    PERFORM pg_temp.tg_cek(r->>'status', 'kuota_bonus_habis', 'sisa 0 dan jatah gratis habis: kuota bonus habis');
    PERFORM pg_temp.tg_cek(r->>'bonus_sisa', '0', 'respons memuat sisa 0');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = u), sebelum::text, 'tanpa membuat sesi');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 0)->>'status', 'kuota_bonus_habis', 'tetap habis walau batas gratis 0');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '0', 'sisa 0');
    -- Subtes lain terpisah: kuota penuh.
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s2)::text, '30', 'subtes lain: kuota terpisah');
    r := latihan_mulai('siswa', u, s2, 5, 7);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'subtes lain masih bisa dimulai');
    PERFORM pg_temp.tg_cek(r->>'bonus_sisa', '10', 'subtes lain: 20 dipakai, sisa 10');
    PERFORM pg_temp.tg_selesai(u);
    -- Ringkasan untuk kartu subtes.
    PERFORM pg_temp.tg_cek((SELECT format('%s/%s/%s', terpakai, kuota, sisa) FROM latihan_bonus_ringkas(u) WHERE subtes_id = s), '30/30/0', 'ringkasan subtes habis');
    PERFORM pg_temp.tg_cek((SELECT format('%s/%s/%s', terpakai, kuota, sisa) FROM latihan_bonus_ringkas(u) WHERE subtes_id = s2), '20/30/10', 'ringkasan subtes lain');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_bonus_ringkas(pg_temp.tg_akun('student'))), '0', 'tanpa bonus: ringkasan kosong');

    -- Soal yang diulang tidak menambah hitungan (subtes hanya punya 6 soal reguler).
    r := latihan_mulai('siswa', u, skecil, 5, 7);
    PERFORM pg_temp.tg_cek(pg_temp.tg_isi(r->>'sesi_id'), '3/3/0 berbayar', 'stok kecil: 6 soal');
    PERFORM pg_temp.tg_cek(latihan_bonus_terpakai(u, skecil)::text, '6', '6 soal berbeda');
    PERFORM pg_temp.tg_selesai(u);
    r := latihan_mulai('siswa', u, skecil, 5, 7);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'mengulang soal yang sama');
    PERFORM pg_temp.tg_cek(latihan_bonus_terpakai(u, skecil)::text, '6', 'soal ulang tidak menambah hitungan');
    PERFORM pg_temp.tg_cek(r->>'bonus_sisa', '24', 'sisa tetap 24');
    PERFORM pg_temp.tg_selesai(u);

    -- Ukuran sesi mengikuti jumlah_soal_paket Admin, dipotong sisa; kuota yang diatur Admin berlaku; baris pengaturan hilang = 30.
    INSERT INTO pengaturan_latihan_subtes (subtes_id, jumlah_soal_paket) VALUES (s2, 25);
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s2)::text, '10', 'sisa subtes lain 10');
    UPDATE pengaturan_latihan SET bonus_kuota_soal = 12;
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s2)::text, '0', 'kuota diturunkan Admin: sisa 0');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s2, 5, 0)->>'status', 'kuota_bonus_habis', 'kuota 12 sudah terlewati');
    UPDATE pengaturan_latihan SET bonus_kuota_soal = 40;
    r := latihan_mulai('siswa', u, s2, 5, 7);
    PERFORM pg_temp.tg_cek(pg_temp.tg_isi(r->>'sesi_id'), '10/10/0 berbayar', 'kuota 40: sisa 20, ukuran 20 (paket 25 dipotong sisa)');
    PERFORM pg_temp.tg_selesai(u);
    DELETE FROM pengaturan_latihan;
    PERFORM pg_temp.tg_cek(latihan_bonus_kuota()::text, '30', 'baris pengaturan hilang: jatuh ke 30');
    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H2: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= H3 (c): akses bayar/admin tidak dibatasi kuota bonus =======================
DO $$
DECLARE adm UUID; u UUID; e UUID; u2 UUID; e2 UUID; u3 UUID; s UUID; r JSONB; v_pay UUID;
BEGIN
  -- skenario: H3 pemegang akses bayar/admin di subtes yang sama tidak dibatasi; akses berbayar mengalahkan kuota bonus
  BEGIN
    PERFORM pg_temp.tg_netral();
    adm := pg_temp.tg_akun('admin');
    s := pg_temp.tg_ss(adm, 'DRYRUN H3', 20);
    -- (1) Kuota bonus habis, lalu Admin memberi akses: berjalan tanpa kuota.
    SELECT p_user, p_enrollment INTO u, e FROM pg_temp.tg_siswa_bonus();
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 0)->>'status', 'kuota_bonus_habis', 'bonus habis');
    PERFORM pg_temp.tg_cek(latihan_beri_akses_admin(adm, u, s, 'reguler', now() + interval '30 days', 'uji')->>'status', 'ok', 'Admin memberi akses');
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'akses admin: tidak dibatasi kuota bonus');
    PERFORM pg_temp.tg_cek(pg_temp.tg_isi(r->>'sesi_id'), '10/10/0 berbayar', 'ukuran penuh 20');
    PERFORM pg_temp.tg_cek((SELECT memakai_bonus_kelas::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), 'false', 'tidak bertanda bonus');
    PERFORM pg_temp.tg_cek(r->>'bonus_sisa', NULL, 'respons tanpa bidang bonus');
    PERFORM pg_temp.tg_cek(latihan_bonus_terpakai(u, s)::text, '30', 'hitungan bonus tidak bertambah');
    PERFORM pg_temp.tg_selesai(u);
    -- (2) Punya akses bayar SEJAK AWAL (dan bonus): kuota bonus tidak pernah dipakai.
    SELECT p_user, p_enrollment INTO u2, e2 FROM pg_temp.tg_siswa_bonus();
    v_pay := pg_temp.tg_bayar(u2);
    INSERT INTO latihan_akses (user_id, cakupan, subtes_id, tingkat, sumber, payment_id, berakhir_pada)
    VALUES (u2, 'subtes', s, 'reguler', 'bayar', v_pay, now() + interval '100 days');
    FOR i IN 1..4 LOOP
        r := latihan_mulai('siswa', u2, s, 5, 7);
        PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'akses bayar: sesi ' || i);
        PERFORM pg_temp.tg_selesai(u2);
    END LOOP;
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = u2 AND memakai_bonus_kelas), '0', 'tak satu pun sesi memakai kuota bonus');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u2, s, 'reguler'), 'berbayar', 'sumber akses terbaik = berbayar');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, s, 'hots'), NULL, 'tanpa akses HOTS: NULL');
    -- (3) Akses HOTS berbayar di subtes yang sama tidak menyentuh reguler/bonus.
    u3 := pg_temp.tg_akun('student');
    PERFORM latihan_beri_akses_admin(adm, u3, s, 'hots', now() + interval '30 days', 'uji');
    r := latihan_mulai('siswa', u3, s, 5, 7, NULL, 'hots');
    PERFORM pg_temp.tg_cek(pg_temp.tg_isi(r->>'sesi_id'), '0/0/20 berbayar', 'HOTS berbayar: hanya HOTS');
    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H3: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= H4 (d): bonus baru sesudah bonus lama berakhir = kuota baru =======================
DO $$
DECLARE adm UUID; u UUID; e_lama UUID; e_baru UUID; s UUID; r JSONB;
BEGIN
  -- skenario: H4 bonus lama habis kuotanya lalu kedaluwarsa; bonus baru dari kelas lain = masa baru, kuota baru
  BEGIN
    PERFORM pg_temp.tg_netral();
    adm := pg_temp.tg_akun('admin');
    s := pg_temp.tg_ss(adm, 'DRYRUN H4', 20);
    SELECT p_user, p_enrollment INTO u, e_lama FROM pg_temp.tg_siswa_bonus();
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 0)->>'status', 'kuota_bonus_habis', 'kuota bonus lama habis');
    -- Waktu berjalan: kelas lama lewat 120 hari; sesi dan baris bonus lama dimundurkan.
    PERFORM pg_temp.tg_atur(e_lama, 200);
    UPDATE latihan_akses SET mulai_pada = now() - interval '200 days' WHERE enrollment_id = e_lama;
    UPDATE latihan_sesi SET dibuat_pada = now() - interval '150 days', selesai_pada = now() - interval '150 days' WHERE pemilik_id = u;
    PERFORM pg_temp.tg_cek(latihan_masa_bonus(u)::text, NULL, 'bonus lama sudah tidak sah');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 0)->>'status', 'kuota_habis', 'tanpa bonus sah: kembali ke jatah gratis (habis di batas 0)');
    -- Bonus baru dari kelas lain (rangkaian sendiri).
    e_baru := pg_temp.tg_enrollment(u, 10);
    PERFORM pg_temp.tg_cek(latihan_beri_akses_bonus_kelas(e_baru)->>'status', 'ok', 'bonus baru tercatat');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '30', 'masa bonus baru: kuota penuh lagi');
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'bonus baru: latihan dimulai');
    PERFORM pg_temp.tg_cek(r->>'bonus_sisa', '10', 'hanya sesi masa baru yang dihitung (20 dipakai)');
    PERFORM pg_temp.tg_cek(latihan_bonus_terpakai(u, s)::text, '20', 'sesi masa lama tidak ikut terhitung');
    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H4: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= H5 (e): refund kelas mencabut bonus =======================
DO $$
DECLARE adm UUID; u UUID; e UUID; s UUID; r JSONB;
BEGIN
  -- skenario: H5 refund kelas mencabut bonus walau kuota masih ada
  BEGIN
    PERFORM pg_temp.tg_netral();
    adm := pg_temp.tg_akun('admin');
    s := pg_temp.tg_ss(adm, 'DRYRUN H5', 20);
    SELECT p_user, p_enrollment INTO u, e FROM pg_temp.tg_siswa_bonus();
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'bonus berjalan');
    PERFORM pg_temp.tg_selesai(u);
    PERFORM pg_temp.tg_atur(e, 5, 0, 'refund');
    PERFORM pg_temp.tg_cek(latihan_masa_bonus(u)::text, NULL, 'refund: bonus tidak sah');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, NULL, 'refund: tidak ada kuota bonus');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 0)->>'status', 'kuota_habis', 'refund: latihan berbayar ditolak');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 0, NULL, 'reguler')->>'status', 'tanpa_akses', 'refund: p_tingkat reguler tanpa akses');
    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H5: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= H6 (f): gratis, anonim, klaim, HOTS, komposisi tidak berubah =======================
DO $$
DECLARE adm UUID; u UUID; anon UUID := gen_random_uuid(); s UUID; r JSONB; v_klaim JSONB;
BEGIN
  -- skenario: H6 latihan gratis (anon + siswa), klaim anonim, HOTS tidak bocor, komposisi, p_tingkat
  BEGIN
    PERFORM pg_temp.tg_netral();
    adm := pg_temp.tg_akun('admin'); u := pg_temp.tg_akun('student');
    s := pg_temp.tg_ss(adm, 'DRYRUN H6', 20);
    -- Anonim: satu latihan gratis, lanjut tidak memakan jatah, lalu habis.
    r := latihan_mulai('anon', anon, s, 5, 1);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'anon: dimulai');
    PERFORM pg_temp.tg_cek(split_part(pg_temp.tg_isi(r->>'sesi_id'), ' ', 2), 'gratis', 'anon: gratis');
    PERFORM pg_temp.tg_cek(r->>'terpakai', '1', 'anon: jatah terpakai 1');
    PERFORM pg_temp.tg_cek(r->>'bonus_sisa', NULL, 'anon: tanpa bidang bonus');
    PERFORM pg_temp.tg_cek(latihan_mulai('anon', anon, s, 5, 1)->>'status', 'dilanjutkan', 'anon: lanjut');
    PERFORM pg_temp.tg_selesai(anon);
    PERFORM pg_temp.tg_cek(latihan_mulai('anon', anon, s, 5, 1)->>'status', 'kuota_habis', 'anon: jatah habis');
    -- Klaim ke akun siswa.
    v_klaim := latihan_klaim_anon(anon, u, 7);
    PERFORM pg_temp.tg_cek(v_klaim->>'status', 'diklaim', 'klaim');
    PERFORM pg_temp.tg_cek(v_klaim->>'dipindahkan', '1', 'klaim memindahkan 1 sesi');
    -- Siswa tanpa akses: gratis (7 jatah), campuran tingkat bebas (tanpa filter HOTS), bukan bonus.
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.tg_cek(split_part(pg_temp.tg_isi(r->>'sesi_id'), ' ', 2), 'gratis', 'siswa: gratis');
    PERFORM pg_temp.tg_cek(r->>'terpakai', '2', 'siswa: klaim 1 + sesi baru 1');
    PERFORM pg_temp.tg_cek((SELECT memakai_bonus_kelas::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), 'false', 'gratis tidak bertanda bonus');
    PERFORM pg_temp.tg_selesai(u);
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 7, NULL, 'hots')->>'status', 'tanpa_akses', 'p_tingkat hots tanpa akses ditolak');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 7, NULL, 'reguler')->>'status', 'tanpa_akses', 'p_tingkat reguler tanpa akses ditolak');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 0, 7)->>'status', 'input_tidak_valid', 'input tidak valid tetap');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, gen_random_uuid(), 5, 0)->>'status', 'kuota_habis', 'subtes nihil + batas 0 (pembaca jatah) tetap kuota_habis');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, gen_random_uuid(), 5, 0)->>'terpakai', '2', 'pembaca jatah mengembalikan terpakai');
    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H6: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= H7 (g): hak eksekusi tertutup =======================
DO $$
DECLARE f TEXT; v_ditolak BOOLEAN;
BEGIN
  -- skenario: H7 anon/authenticated tidak punya EXECUTE pada fungsi baru maupun yang diganti
  BEGIN
    PERFORM pg_temp.tg_netral();
    FOREACH f IN ARRAY ARRAY[
        'paket_latihan_jaga_bentrok()', 'latihan_simpan_produk(uuid,uuid,jsonb)', 'latihan_hapus_produk(uuid,uuid)',
        'latihan_bonus_kuota()', 'latihan_akhir_bonus_asli(uuid)', 'latihan_masa_bonus(uuid)', 'latihan_bonus_terpakai_sejak(uuid,uuid,timestamptz)',
        'latihan_bonus_terpakai(uuid,uuid)', 'latihan_bonus_sisa(uuid,uuid)',
        'latihan_bonus_ringkas(uuid)', 'latihan_sumber_akses(uuid,uuid,text)',
        'latihan_mulai(text,uuid,uuid,integer,integer,jsonb,text)', 'latihan_log_anonim(jsonb,uuid)', 'latihan_anonimkan_akun(uuid)']
    LOOP
        PERFORM pg_temp.tg_cek(has_function_privilege('anon', f::regprocedure, 'EXECUTE')::text, 'false', 'anon ' || f);
        PERFORM pg_temp.tg_cek(has_function_privilege('authenticated', f::regprocedure, 'EXECUTE')::text, 'false', 'authenticated ' || f);
        PERFORM pg_temp.tg_cek(has_function_privilege('service_role', f::regprocedure, 'EXECUTE')::text, 'true', 'service_role ' || f);
    END LOOP;
    -- Nyata: memanggil sebagai anon / authenticated ditolak.
    FOREACH f IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        BEGIN
            EXECUTE format('SET LOCAL ROLE %I', f);
            PERFORM latihan_bonus_sisa(gen_random_uuid(), gen_random_uuid());
            v_ditolak := false;
        EXCEPTION WHEN insufficient_privilege THEN v_ditolak := true;
        END;
        RESET ROLE;
        PERFORM pg_temp.tg_cek(v_ditolak::text, 'true', f || ' tidak bisa memanggil latihan_bonus_sisa');
    END LOOP;
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname LIKE 'latihan\_bonus\_%' AND (has_function_privilege('anon', p.oid, 'EXECUTE')
          OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))), '0', 'tidak ada fungsi bonus yang terbuka');
    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H7: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= H8 (h): hapus akun menganonimkan log =======================
DO $$
DECLARE adm UUID; u UUID; u2 UUID; e UUID; s UUID; r JSONB; v_akses UUID; v_user TEXT; v_oleh INT; v_sisa INT;
BEGIN
  -- skenario: H8 hapus akun: user_id dan teks alasan di log_paket_latihan dianonimkan; log administratif lain utuh
  BEGIN
    PERFORM pg_temp.tg_netral();
    adm := pg_temp.tg_akun('admin'); u := pg_temp.tg_akun('student'); u2 := pg_temp.tg_akun('student');
    s := pg_temp.tg_s('DRYRUN H8');
    UPDATE paket_latihan_produk SET aktif = false;
    PERFORM latihan_simpan_produk(adm, NULL, pg_temp.tg_p('Produk H8', 'subtes', s, 'reguler', 12345, '2099-01-01', '2099-01-31', true));
    r := latihan_beri_akses_admin(adm, u, s, 'reguler', now() + interval '30 days', 'Budi komplain nilai, beri akses');
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'beri akses');
    v_akses := (r->>'akses_id')::uuid;
    PERFORM pg_temp.tg_cek(latihan_cabut_akses(adm, v_akses, 'Dicabut: Budi minta refund')->>'status', 'ok', 'cabut akses');
    -- Akun lain: log bonus kelas + beri akses ikut ada dan HARUS tetap utuh.
    PERFORM latihan_beri_akses_admin(adm, u2, s, 'reguler', now() + interval '30 days', 'untuk akun lain');
    e := pg_temp.tg_enrollment(u, 10);
    PERFORM pg_temp.tg_cek(latihan_beri_akses_bonus_kelas(e)->>'status', 'ok', 'bonus kelas (log bonus_kelas)');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE nilai_baru->>'user_id' = u::text OR nilai_lama->>'user_id' = u::text), '3',
        'sebelum hapus: 3 baris log menyebut akun (beri, cabut, bonus_kelas)');
    DELETE FROM users WHERE id = u;
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE nilai_baru::text LIKE '%' || u::text || '%' OR nilai_lama::text LIKE '%' || u::text || '%'),
        '0', 'user_id akun yang dihapus tidak tersisa di log (di mana pun di JSON)');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE nilai_baru::text LIKE '%Budi%' OR nilai_lama::text LIKE '%Budi%'),
        '0', 'teks alasan yang menyebut akun dibersihkan');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi IN ('beri_akses', 'cabut_akses', 'bonus_kelas') AND nilai_baru ? 'user_id' AND nilai_baru->'user_id' = 'null'::jsonb), '3',
        'user_id menjadi null (bukan baris hilang)');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE nilai_baru->>'alasan' = '[dianonimkan]' OR nilai_baru->>'dicabut_alasan' = '[dianonimkan]'), '2',
        'alasan beri dan cabut diganti penanda');
    -- Log lain utuh: akun lain, produk, dan kolom oleh (admin masih ada).
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE nilai_baru->>'user_id' = u2::text AND nilai_baru->>'alasan' = 'untuk akun lain'), '1', 'log akun lain utuh');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'simpan_produk' AND nilai_baru->>'nama' = 'Produk H8'), '1', 'log produk utuh');
    SELECT count(*) INTO v_oleh FROM log_paket_latihan WHERE oleh = adm;
    PERFORM pg_temp.tg_cek((v_oleh >= 4)::text, 'true', 'kolom oleh (admin) utuh');
    -- Idempoten: menjalankan lagi tidak mengubah apa pun dan tidak galat.
    PERFORM pg_temp.tg_cek(latihan_anonimkan_akun(u)::text, '0', 'anonimkan ulang aman');
    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H8: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= H9 (i): masa bonus tidak bisa di-reset =======================
DO $$
DECLARE adm UUID; u UUID; e_a UUID; e_b UUID; e_c UUID; s UUID; s2 UUID; r JSONB; v_a UUID;
BEGIN
  -- skenario: H9 a-f masa bonus (gabungan jendela bertumpuk/bersinggungan termasuk yang sudah di-refund/berakhir)
  BEGIN
    PERFORM pg_temp.tg_netral();
    adm := pg_temp.tg_akun('admin');
    s := pg_temp.tg_ss(adm, 'DRYRUN H9', 20);
    s2 := pg_temp.tg_ss(adm, 'DRYRUN H9b', 20);

    -- (a) 30 soal habis di bonus kelas A; kelas B dibeli bersamaan; A di-refund -> sisa tetap 0.
    SELECT p_user, p_enrollment INTO u, e_a FROM pg_temp.tg_siswa_bonus();
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM pg_temp.tg_atur(e_a, 10);
    UPDATE latihan_akses SET mulai_pada = now() - interval '10 days' WHERE enrollment_id = e_a;
    UPDATE latihan_sesi SET dibuat_pada = now() - interval '9 days', selesai_pada = now() - interval '9 days' WHERE pemilik_id = u;
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '0', 'a: 30 soal terpakai di kelas A');
    e_b := pg_temp.tg_enrollment(u, 10);
    PERFORM pg_temp.tg_cek(latihan_beri_akses_bonus_kelas(e_b)->>'status', 'ok', 'a: bonus kelas B tercatat');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '0', 'a: B bertumpuk dengan A: sisa tetap 0');
    PERFORM pg_temp.tg_atur(e_a, 10, 0, 'refund');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '0', 'a: A di-refund, B berjalan: sisa TETAP 0');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 0)->>'status', 'kuota_bonus_habis', 'a: mulai ditolak');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s2)::text, '30', 'f: subtes lain tetap terpisah, kuota penuh');
    -- Pencabutan Admin tidak menghidupkan kembali bonus: cabut baris B, tidak ada bonus sah, sisa NULL; masa tidak mundur.
    SELECT id INTO v_a FROM latihan_akses WHERE enrollment_id = e_b;
    PERFORM latihan_cabut_akses(adm, v_a, 'uji pencabutan');
    PERFORM pg_temp.tg_cek(latihan_masa_bonus(u)::text, NULL, 'a: semua bonus dicabut/refund: tidak punya bonus sah');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, NULL, 'a: tanpa bonus sah tidak ada kuota bonus');

    -- (b) A berakhir (lewat 120 hari) tetapi B masih berjalan -> sisa tetap 0.
    SELECT p_user, p_enrollment INTO u, e_a FROM pg_temp.tg_siswa_bonus();
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM pg_temp.tg_atur(e_a, 125);
    UPDATE latihan_akses SET mulai_pada = now() - interval '125 days' WHERE enrollment_id = e_a;
    UPDATE latihan_sesi SET dibuat_pada = now() - interval '124 days', selesai_pada = now() - interval '124 days' WHERE pemilik_id = u;
    e_b := pg_temp.tg_enrollment(u, 10);
    PERFORM pg_temp.tg_atur(e_b, 20);
    PERFORM pg_temp.tg_cek(latihan_beri_akses_bonus_kelas(e_b)->>'status', 'ok', 'b: bonus kelas B tercatat');
    UPDATE latihan_akses SET mulai_pada = now() - interval '20 days' WHERE enrollment_id = e_b;
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '0', 'b: A berakhir, B masih berjalan: sisa TETAP 0');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 0)->>'status', 'kuota_bonus_habis', 'b: mulai ditolak');

    -- (c) A berakhir, ada JEDA, lalu bonus baru dari kelas C -> kuota baru 30.
    SELECT p_user, p_enrollment INTO u, e_a FROM pg_temp.tg_siswa_bonus();
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM pg_temp.tg_atur(e_a, 130);
    UPDATE latihan_akses SET mulai_pada = now() - interval '130 days' WHERE enrollment_id = e_a;
    UPDATE latihan_sesi SET dibuat_pada = now() - interval '129 days', selesai_pada = now() - interval '129 days' WHERE pemilik_id = u;
    PERFORM pg_temp.tg_cek(latihan_masa_bonus(u)::text, NULL, 'c: A sudah berakhir');
    e_c := pg_temp.tg_enrollment(u, 10);
    PERFORM pg_temp.tg_cek(latihan_beri_akses_bonus_kelas(e_c)->>'status', 'ok', 'c: bonus kelas C tercatat');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '30', 'c: ada jeda: masa baru, kuota baru 30');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 0)->>'status', 'dimulai', 'c: latihan bonus baru dimulai');

    -- (d) satu bonus saja tanpa riwayat: awal masa = mulai_pada bonus itu (perilaku lama persis).
    SELECT p_user, p_enrollment INTO u, e_a FROM pg_temp.tg_siswa_bonus();
    PERFORM pg_temp.tg_cek(latihan_masa_bonus(u)::text, (SELECT mulai_pada::text FROM latihan_akses WHERE enrollment_id = e_a), 'd: masa = mulai_pada satu-satunya bonus');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '30', 'd: kuota penuh');

    -- (e) refund tunggal: bonus dicabut, siswa jatuh ke jatah gratis.
    SELECT p_user, p_enrollment INTO u, e_a FROM pg_temp.tg_siswa_bonus();
    PERFORM pg_temp.tg_atur(e_a, 5, 0, 'refund');
    PERFORM pg_temp.tg_cek(latihan_masa_bonus(u)::text, NULL, 'e: refund tunggal: tidak ada bonus sah');
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.tg_cek((SELECT sumber_akses || ':' || jumlah_soal FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), 'gratis:5', 'e: jatuh ke latihan gratis');

    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H9: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= H10 (j): bonus habis -> jatah gratis =======================
DO $$
DECLARE adm UUID; u UUID; u2 UUID; e UUID; s UUID; r JSONB; n_bonus INT;
BEGIN
  -- skenario: H10 bonus habis tanpa akses bayar/admin memakai jatah gratis 7 latihan; habis = kuota_bonus_habis
  BEGIN
    PERFORM pg_temp.tg_netral();
    adm := pg_temp.tg_akun('admin');
    s := pg_temp.tg_ss(adm, 'DRYRUN H10', 20);
    SELECT p_user, p_enrollment INTO u, e FROM pg_temp.tg_siswa_bonus();
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '0', 'bonus habis');
    n_bonus := latihan_bonus_terpakai(u, s);
    -- (a) bonus habis + jatah gratis belum dipakai -> sesi gratis, terpakai gratis bertambah.
    r := latihan_mulai('siswa', u, s, 5, 7);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'a: sesi gratis dimulai');
    PERFORM pg_temp.tg_cek(r->>'terpakai', '1', 'a: terpakai gratis 1');
    PERFORM pg_temp.tg_cek((SELECT sumber_akses || ':' || jumlah_soal FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), 'gratis:5', 'a: komposisi gratis seperti siswa tanpa kelas');
    PERFORM pg_temp.tg_cek((SELECT memakai_bonus_kelas::text FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), 'false', 'a: tidak bertanda bonus');
    PERFORM pg_temp.tg_cek(latihan_bonus_terpakai(u, s)::text, n_bonus::text, 'a: hitungan bonus tidak berubah');
    PERFORM pg_temp.tg_selesai(u);
    -- (b) jatah gratis habis (batas 1) -> kuota_bonus_habis tanpa sesi baru.
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 1)->>'status', 'kuota_bonus_habis', 'b: jatah gratis habis');
    -- Tingkat diminta eksplisit tidak pernah jatuh ke gratis.
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 7, NULL, 'reguler')->>'status', 'kuota_bonus_habis', 'tingkat eksplisit: bukan gratis');
    -- (c) bonus habis + akses bayar/admin -> jalur bayar, tanpa kuota.
    PERFORM pg_temp.tg_cek(latihan_beri_akses_admin(adm, u, s, 'reguler', now() + interval '30 days', 'uji')->>'status', 'ok', 'c: Admin memberi akses');
    r := latihan_mulai('siswa', u, s, 5, 1);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'c: jalur bayar');
    PERFORM pg_temp.tg_cek(pg_temp.tg_isi(r->>'sesi_id'), '10/10/0 berbayar', 'c: ukuran penuh, berbayar');
    -- (d) siswa tanpa kelas: identik dengan sebelumnya (gratis, lalu kuota_habis).
    u2 := pg_temp.tg_akun('student');
    r := latihan_mulai('siswa', u2, s, 5, 1);
    PERFORM pg_temp.tg_cek(r->>'status', 'dimulai', 'd: tanpa kelas: gratis');
    PERFORM pg_temp.tg_cek((SELECT sumber_akses || ':' || jumlah_soal FROM latihan_sesi WHERE id = (r->>'sesi_id')::uuid), 'gratis:5', 'd: komposisi gratis');
    PERFORM pg_temp.tg_selesai(u2);
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u2, s, 5, 1)->>'status', 'kuota_habis', 'd: tanpa kelas: kuota_habis');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u2, s, 5, 1, NULL, 'reguler')->>'status', 'tanpa_akses', 'd: tingkat eksplisit tanpa akses');
    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H10: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= H11 (k): refund TIDAK memperpendek masa bonus =======================
-- Satu siswa memakai 30 soal di kelas A (40 hari lalu), A keluar karena refund lewat salah satu jalur, 31+ hari berlalu, lalu kelas B
-- dibeli (5 hari lalu). Semua jalur refund: sisa TETAP 0 (kode lama: jalur alasan_keluar + tanggal_keluar mengembalikan 30).
CREATE FUNCTION pg_temp.tg_h11(p_varian TEXT, p_s UUID) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE u UUID; e_a UUID; e_b UUID;
BEGIN
    SELECT p_user, p_enrollment INTO u, e_a FROM pg_temp.tg_siswa_bonus();
    PERFORM latihan_mulai('siswa', u, p_s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM latihan_mulai('siswa', u, p_s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, p_s)::text, '0', p_varian || ': 30 soal terpakai di kelas A');
    UPDATE latihan_akses SET mulai_pada = now() - interval '40 days' WHERE enrollment_id = e_a;
    UPDATE latihan_sesi SET dibuat_pada = now() - interval '39 days', selesai_pada = now() - interval '39 days' WHERE pemilik_id = u;
    IF p_varian = 'alasan_keluar+tanggal_keluar' THEN
        PERFORM pg_temp.tg_atur(e_a, 40, 38, 'refund');
    ELSIF p_varian = 'payments.refunded' THEN
        PERFORM pg_temp.tg_atur(e_a, 40);
        INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
        SELECT u, 'kelas', kelas_id, 10000, 10000, 'refunded' FROM enrollments WHERE id = e_a;
    ELSIF p_varian = 'status batal' THEN
        PERFORM pg_temp.tg_atur(e_a, 40);
        UPDATE enrollments SET status_pembayaran = 'batal' WHERE id = e_a;
    ELSIF p_varian = 'alasan refund tanpa tanggal' THEN
        PERFORM pg_temp.tg_atur(e_a, 40, NULL, 'refund');
    ELSIF p_varian = 'keluar wajar' THEN
        PERFORM pg_temp.tg_atur(e_a, 40, 38, 'lainnya');
    END IF;
    e_b := pg_temp.tg_enrollment(u, 10);
    PERFORM pg_temp.tg_atur(e_b, 5);
    PERFORM pg_temp.tg_cek(latihan_beri_akses_bonus_kelas(e_b)->>'status', 'ok', p_varian || ': bonus kelas B tercatat');
    UPDATE latihan_akses SET mulai_pada = now() - interval '5 days' WHERE enrollment_id = e_b;
    RETURN latihan_bonus_sisa(u, p_s)::text || '/' || (latihan_mulai('siswa', u, p_s, 5, 0)->>'status');
END $$;

DO $$
DECLARE adm UUID; s UUID;
BEGIN
  -- skenario: H11 refund (empat jalur) tidak mengembalikan kuota; keluar wajar (bukan refund) tetap mengembalikannya sesudah jeda
  BEGIN
    PERFORM pg_temp.tg_netral();
    adm := pg_temp.tg_akun('admin');
    s := pg_temp.tg_ss(adm, 'DRYRUN H11', 20);
    PERFORM pg_temp.tg_cek(pg_temp.tg_h11('alasan_keluar+tanggal_keluar', s), '0/kuota_bonus_habis', 'refund lewat alasan_keluar + tanggal_keluar, 31+ hari: sisa TETAP 0');
    PERFORM pg_temp.tg_cek(pg_temp.tg_h11('payments.refunded', s), '0/kuota_bonus_habis', 'refund lewat payments.refunded: sisa tetap 0');
    PERFORM pg_temp.tg_cek(pg_temp.tg_h11('status batal', s), '0/kuota_bonus_habis', 'pendaftaran batal: sisa tetap 0');
    PERFORM pg_temp.tg_cek(pg_temp.tg_h11('alasan refund tanpa tanggal', s), '0/kuota_bonus_habis', 'alasan refund tanpa tanggal: sisa tetap 0');
    -- Pembanding: keluar wajar (bukan refund) 38 hari lalu -> bonus berakhir 8 hari lalu, jeda 3 hari, kelas B = kuota baru.
    PERFORM pg_temp.tg_cek(pg_temp.tg_h11('keluar wajar', s), '30/dimulai', 'keluar wajar (bukan refund) lalu jeda: kuota baru 30');
    RAISE NOTICE 'PAKET 3A DRY-RUN [v6] H11: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;
