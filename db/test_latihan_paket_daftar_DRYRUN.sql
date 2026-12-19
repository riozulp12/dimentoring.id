-- Skenario uji DRY-RUN untuk db/add_latihan_paket_daftar.sql (daftar Paket Latihan: tambah, ubah, hapus).
-- Aman di database berisi data asli: akun, subtes, soal, produk, dan pembayaran tiruan dibuat di dalam sub-transaksi
-- yang SELALU dibatalkan. Berdiri sendiri (fungsi bantu berawalan pd_). Tanggal uji memakai tahun 2099 supaya tidak
-- bergantung pada hari ini.
--
-- Jalankan SESUDAH migrasi baru, DAN SESUDAH db/test_latihan_akses_DRYRUN.sql serta
-- db/test_latihan_akses_selamanya_DRYRUN.sql (keduanya harus tetap lulus). Tanpa migrasi baru, SEMUA skenario D1-D10
-- harus GAGAL (itulah buktinya skenario ini bermakna; D7 gagal karena kolom baru belum ada, selebihnya karena aturannya).
--
-- Peta skenario:  D1 (a) jendela jual: berbeda boleh, beririsan ditolak, dua Admin bersamaan
--                 D2 (b) paket gabungan 2..6 subtes; 1, 7, dobel, subtes salah ditolak (juga tulis langsung)
--                 D3 (c) penjaga harga: harga efektif, jendela beririsan, subtes tanpa paket satuan, ubah paket satuan
--                 D4 (d) hapus: permanen bila belum dipakai, diarsipkan bila ada akses/pembayaran/log
--                 D5 (e) beri akses gabungan: satu grup, cabut sekali; refund pembayaran mematikan semua baris
--                 D6 evaluasi akses + latihan_mulai tidak berubah untuk akses gabungan
--                 D7 produk bentuk lama (seed) + payload lama tetap bekerja     D8 hak eksekusi tertutup
--                 D9 paket yang sedang dijual (siswa)                           D10 ubah: validasi dan kunci tetap
-- Harapan: satu NOTICE "PAKET DAFTAR DRY-RUN [v5] <kode>: LULUS" per skenario; yang gagal menghentikan skrip.

CREATE FUNCTION pg_temp.pd_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL [v5]: % — diharapkan %, dapat %',
            p_pesan, coalesce(p_harap, '<NULL>'), coalesce(p_dapat, '<NULL>');
    END IF;
END $$;

CREATE FUNCTION pg_temp.pd_akun(p_peran TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO users (nama, email, password_hash)
    VALUES ('DRYRUN daftar', 'dryrun-daftar-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', 'x')
    RETURNING id INTO v;
    EXECUTE format('INSERT INTO user_roles (user_id, role_type, status) VALUES (%L, %L, %L)', v, p_peran, 'active');
    RETURN v;
END $$;

-- Subtes tiruan tanpa soal (kategori tps kecuali diminta lain).
CREATE FUNCTION pg_temp.pd_s(p_nama TEXT, p_kategori TEXT DEFAULT 'tps') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    EXECUTE format('INSERT INTO subtes (nama, kategori) VALUES (%L, %L) RETURNING id', p_nama, p_kategori) INTO v;
    RETURN v;
END $$;

-- Subtes tiruan dengan p_per_tingkat soal terbit untuk tiap tingkat kesulitan.
CREATE FUNCTION pg_temp.pd_ss(p_admin UUID, p_nama TEXT, p_per_tingkat INT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
    v_subtes UUID;
    r JSONB;
BEGIN
    v_subtes := pg_temp.pd_s(p_nama);
    r := studio_soal_impor_admin(p_admin, jsonb_build_object('soal', (
        SELECT jsonb_agg(jsonb_build_object(
            'subtes_id', v_subtes, 'tipe', 'pilihan_ganda', 'redaksi', p_nama || ' nomor ' || n,
            'konten', '{"v":1,"opsi":[{"label":"A","teks":"1"},{"label":"B","teks":"2"},{"label":"C","teks":"3"},{"label":"D","teks":"4"},{"label":"E","teks":"5"}]}'::jsonb,
            'kunci', '{"v":1,"opsi":"C"}'::jsonb, 'pembahasan', 'Dua ditambah satu sama dengan tiga.',
            'sumber_rujukan', 'Buatan sendiri', 'tingkat_kesulitan', (ARRAY['mudah','sedang','hots'])[1 + (n - 1) % 3]))
        FROM generate_series(1, p_per_tingkat * 3) AS n)));
    PERFORM pg_temp.pd_cek(r->>'status', 'disimpan', 'siapkan soal ' || p_nama);
    PERFORM studio_soal_terbitkan_admin(p_admin, (SELECT array_agg(id) FROM soal_bank WHERE subtes_id = v_subtes), NULL);
    RETURN v_subtes;
END $$;

-- Isian produk untuk latihan_simpan_produk. p_mulai/p_sampai teks yyyy-mm-dd atau NULL; p_ids hanya untuk 'pilihan'.
CREATE FUNCTION pg_temp.pd_p(p_nama TEXT, p_cakupan TEXT, p_subtes UUID, p_tingkat TEXT, p_harga INT,
                             p_mulai TEXT, p_sampai TEXT, p_aktif BOOLEAN, p_ids UUID[] DEFAULT NULL, p_diskon INT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql AS $$
    SELECT jsonb_build_object('nama', p_nama, 'cakupan', p_cakupan, 'subtes_id', p_subtes, 'tingkat', p_tingkat,
                              'harga_normal', p_harga, 'harga_diskon', p_diskon, 'dijual_mulai', p_mulai,
                              'dijual_sampai', p_sampai, 'aktif', p_aktif, 'subtes_ids', to_jsonb(p_ids));
$$;

CREATE FUNCTION pg_temp.pd_bayar(p_user UUID, p_item UUID DEFAULT NULL, p_status TEXT DEFAULT 'berhasil') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
    VALUES (p_user, 'lainnya', coalesce(p_item, gen_random_uuid()), 10000, 10000, p_status::payment_status) RETURNING id INTO v;
    RETURN v;
END $$;

CREATE FUNCTION pg_temp.pd_selesai(p_siswa UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    UPDATE latihan_sesi SET status = 'selesai', selesai_pada = clock_timestamp() WHERE pemilik_id = p_siswa AND status = 'berjalan';
END $$;

-- "mudah/sedang/hots sumber_akses" satu sesi.
CREATE FUNCTION pg_temp.pd_isi(p_sesi TEXT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT format('%s/%s/%s %s', count(*) FILTER (WHERE b.tingkat_kesulitan = 'mudah'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'sedang'),
                  count(*) FILTER (WHERE b.tingkat_kesulitan = 'hots'), min(s.sumber_akses))
    FROM latihan_sesi s JOIN latihan_jawaban j ON j.sesi_id = s.id JOIN soal_bank b ON b.id = j.soal_id
    WHERE s.id = p_sesi::uuid;
$$;

-- Data asli (paket aktif, pengaturan yang sudah diubah Admin) tidak boleh ikut menentukan hasil. Dipanggil di AWAL
-- tiap sub-transaksi, jadi ikut dibatalkan. penjualan_aktif sengaja dibiarkan.
CREATE FUNCTION pg_temp.pd_netral() RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE k TEXT;
BEGIN
    UPDATE paket_latihan_produk SET aktif = false WHERE aktif;
    FOR k IN SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'pengaturan_latihan'
               AND column_name NOT IN ('satu', 'penjualan_aktif') AND column_default IS NOT NULL LOOP
        EXECUTE format('UPDATE pengaturan_latihan SET %I = DEFAULT', k);
    END LOOP;
END $$;

-- ======================= D1 (a): jendela jual =======================
DO $$
DECLARE adm UUID; adm2 UUID; s1 UUID; s2 UUID; s3 UUID; r JSONB; p1 UUID; p2 UUID; pd UUID; v_ok BOOLEAN;
BEGIN
  -- skenario: D1 dua paket subtes sama berjendela berbeda boleh, beririsan ditolak, dua Admin bersamaan salah satu ditolak
  BEGIN
    PERFORM pg_temp.pd_netral();
    adm := pg_temp.pd_akun('admin'); adm2 := pg_temp.pd_akun('admin');
    s1 := pg_temp.pd_s('DRYRUN D1a'); s2 := pg_temp.pd_s('DRYRUN D1b'); s3 := pg_temp.pd_s('DRYRUN D1c');
    UPDATE paket_latihan_produk SET aktif = false;

    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Early Bird S1', 'subtes', s1, 'reguler', 15000, '2099-01-01', '2099-01-15', true));
    PERFORM pg_temp.pd_cek(r->>'status', 'ok', 'Early Bird');
    p1 := (r->>'produk_id')::uuid;
    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Reguler S1', 'subtes', s1, 'reguler', 20000, '2099-01-16', '2099-02-28', true));
    PERFORM pg_temp.pd_cek(r->>'status', 'ok', 'jendela berbeda untuk subtes yang sama: boleh');
    p2 := (r->>'produk_id')::uuid;

    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Last Chance S1', 'subtes', s1, 'reguler', 18000, '2099-02-20', '2099-03-10', true));
    PERFORM pg_temp.pd_cek(r->>'status', 'bentrok', 'jendela beririsan ditolak');
    PERFORM pg_temp.pd_cek((r->>'pesan' LIKE '%Reguler S1%')::text, 'true', 'pesan menyebut paket yang bentrok');
    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Sehari', 'subtes', s1, 'reguler', 18000, '2099-01-15', '2099-01-15', true));
    PERFORM pg_temp.pd_cek(r->>'status', 'bentrok', 'tanggal terakhir ikut jendela (inklusif)');
    PERFORM pg_temp.pd_cek((r->>'pesan' LIKE '%Early Bird S1%')::text, 'true', 'pesan menyebut Early Bird');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Terbuka', 'subtes', s1, 'reguler', 18000, NULL, NULL, true))->>'status',
        'bentrok', 'tanpa jendela = terbuka, beririsan dengan semuanya');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Terbalik', 'subtes', s1, 'reguler', 18000, '2099-05-10', '2099-05-01', true))->>'status',
        'input_tidak_valid', 'mulai sesudah sampai ditolak');
    -- Nonaktif boleh beririsan; mengaktifkannya baru ditolak.
    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Draf S1', 'subtes', s1, 'reguler', 18000, '2099-02-20', '2099-03-10', false));
    PERFORM pg_temp.pd_cek(r->>'status', 'ok', 'nonaktif beririsan boleh');
    pd := (r->>'produk_id')::uuid;
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, pd, '{"aktif":true}')->>'status', 'bentrok', 'mengaktifkan yang beririsan ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, pd, '{"dijual_mulai":"2099-03-01","dijual_sampai":"2099-03-31","aktif":true}')->>'status',
        'ok', 'jendela digeser lalu aktif');
    -- Mengubah jendela yang sudah aktif sampai beririsan juga ditolak, nilai lama utuh.
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, pd, '{"dijual_mulai":"2099-02-20"}')->>'status', 'bentrok', 'geser jendela ke irisan ditolak');
    PERFORM pg_temp.pd_cek((SELECT dijual_mulai::text FROM paket_latihan_produk WHERE id = pd), '2099-03-01', 'jendela lama utuh');
    -- Tingkat lain dan subtes lain tidak bentrok.
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('HOTS S1', 'subtes', s1, 'hots', 18000, '2099-01-01', '2099-01-15', true))->>'status',
        'ok', 'tingkat lain tidak bentrok');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Reguler S3', 'subtes', s3, 'reguler', 18000, '2099-01-01', '2099-01-15', true))->>'status',
        'ok', 'subtes lain tidak bentrok');
    -- Penulisan langsung (tanpa RPC) juga dijaga.
    BEGIN
        INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, dijual_mulai, dijual_sampai, aktif)
        VALUES ('Langsung', 'subtes', s1, 'reguler', 17000, '2099-01-05', '2099-01-06', true);
        v_ok := false;
    EXCEPTION WHEN SQLSTATE 'LP003' THEN v_ok := true;
    END;
    PERFORM pg_temp.pd_cek(v_ok::text, 'true', 'INSERT langsung beririsan ditolak database');

    -- Dua Admin bersamaan: keduanya melihat s2 belum punya paket aktif. A menyimpan lebih dulu; B ditolak di database.
    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Paket A', 'subtes', s2, 'reguler', 12000, '2099-04-01', '2099-04-30', true));
    PERFORM pg_temp.pd_cek(r->>'status', 'ok', 'Admin A menyimpan');
    r := latihan_simpan_produk(adm2, NULL, pg_temp.pd_p('Paket B', 'subtes', s2, 'reguler', 13000, '2099-04-20', '2099-05-20', true));
    PERFORM pg_temp.pd_cek(r->>'status', 'bentrok', 'Admin B yang usang ditolak');
    PERFORM pg_temp.pd_cek((r->>'pesan' LIKE '%Paket A%')::text, 'true', 'pesan menyebut paket Admin A');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM log_paket_latihan WHERE oleh = adm2 AND aksi = 'simpan_produk'), '0', 'penolakan tidak tercatat');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM paket_latihan_produk WHERE nama = 'Paket B'), '0', 'paket B tidak tersimpan');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm2, NULL, pg_temp.pd_p('Paket B', 'subtes', s2, 'reguler', 13000, '2099-05-01', '2099-05-31', true))->>'status',
        'ok', 'B memilih jendela yang bebas');
    RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D1: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= D2 (b): paket gabungan =======================
DO $$
DECLARE adm UUID; ids UUID[] := ARRAY[]::uuid[]; i INT; r JSONB; v_ok BOOLEAN; pg UUID; ps UUID; v_n INT;
BEGIN
  -- skenario: D2 paket gabungan 2..6 subtes sah; 1, 7, subtes ganda, subtes bukan latihan ditolak
  BEGIN
    PERFORM pg_temp.pd_netral();
    adm := pg_temp.pd_akun('admin');
    FOR i IN 1..7 LOOP ids := ids || pg_temp.pd_s('DRYRUN D2 ' || i); END LOOP;
    UPDATE paket_latihan_produk SET aktif = false;
    SELECT count(*) INTO v_n FROM paket_latihan_produk;

    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan 2', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false, ids[1:2]));
    PERFORM pg_temp.pd_cek(r->>'status', 'ok', '2 subtes sah');
    pg := (r->>'produk_id')::uuid;
    PERFORM pg_temp.pd_cek((SELECT format('%s %s', cakupan, subtes_id IS NULL) FROM paket_latihan_produk WHERE id = pg), 'pilihan t', 'subtes_id NULL untuk pilihan');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM paket_latihan_produk_subtes WHERE produk_id = pg), '2', 'dua baris himpunan');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan 6', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false, ids[1:6]))->>'status',
        'ok', '6 subtes sah');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan 1', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false, ids[1:1]))->>'status',
        'input_tidak_valid', '1 subtes ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan 7', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false, ids[1:7]))->>'status',
        'input_tidak_valid', '7 subtes ditolak');
    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan ganda', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false, ARRAY[ids[1], ids[2], ids[1]]));
    PERFORM pg_temp.pd_cek(r->>'status', 'input_tidak_valid', 'subtes ganda ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan tanpa daftar', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false, NULL))->>'status',
        'input_tidak_valid', 'tanpa daftar subtes ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan TKA', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false,
        ARRAY[ids[1], pg_temp.pd_s('DRYRUN D2 tka', 'tka_wajib')]))->>'status', 'input_tidak_valid', 'subtes bukan latihan ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false, ids[1:2]))->>'status',
        'input_tidak_valid', 'nama kosong ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('X', 'lain', NULL, 'reguler', NULL, NULL, NULL, false, ids[1:2]))->>'status',
        'input_tidak_valid', 'cakupan tidak dikenal ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan HOTS', 'pilihan', NULL, 'hots', NULL, NULL, NULL, false, ids[3:4]))->>'status',
        'ok', 'tingkat HOTS terpisah');
    PERFORM pg_temp.pd_cek((SELECT (count(*) - v_n)::text FROM paket_latihan_produk), '3', 'hanya tiga paket sah yang tersimpan (2, 6, HOTS)');

    -- Himpunan yang rusak lewat penulisan langsung ditolak begitu pemeriksaan tertunda dijalankan.
    BEGIN
        INSERT INTO paket_latihan_produk (nama, cakupan, tingkat) VALUES ('Langsung kosong', 'pilihan', 'reguler');
        SET CONSTRAINTS trg_paket_latihan_himpunan IMMEDIATE;
        v_ok := false;
    EXCEPTION WHEN SQLSTATE 'LP004' THEN v_ok := true;
    END;
    PERFORM pg_temp.pd_cek(v_ok::text, 'true', 'pilihan tanpa himpunan ditolak database');
    BEGIN
        INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat) VALUES ('Langsung subtes', 'subtes', ids[1], 'reguler') RETURNING id INTO ps;
        INSERT INTO paket_latihan_produk_subtes (produk_id, subtes_id) VALUES (ps, ids[2]);
        SET CONSTRAINTS trg_paket_latihan_himpunan IMMEDIATE;
        v_ok := false;
    EXCEPTION WHEN SQLSTATE 'LP004' THEN v_ok := true;
    END;
    PERFORM pg_temp.pd_cek(v_ok::text, 'true', 'paket subtes dengan himpunan ditolak database');
    BEGIN
        DELETE FROM paket_latihan_produk_subtes WHERE produk_id = pg AND subtes_id = ids[1];
        SET CONSTRAINTS trg_paket_latihan_himpunan IMMEDIATE;
        v_ok := false;
    EXCEPTION WHEN SQLSTATE 'LP004' THEN v_ok := true;
    END;
    PERFORM pg_temp.pd_cek(v_ok::text, 'true', 'himpunan dikurangi sampai 1 ditolak database');
    RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D2: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= D3 (c): penjaga harga =======================
DO $$
DECLARE adm UUID; sa UUID; sb UUID; sc UUID; sd UUID; r JSONB; a_awal UUID; a_biasa UUID; b UUID; c UUID; g1 UUID; v_ok BOOLEAN;
BEGIN
  -- skenario: D3 gabungan lebih murah dari jumlah satuan berlaku bersamaan lolos; sama/lebih mahal ditolak; ubah satuan dijaga
  BEGIN
    PERFORM pg_temp.pd_netral();
    -- Penjaga harga dihapus db/add_latihan_3a.sql: skenario ini hanya berlaku di keadaan PR 2 (penggantinya: H1 di test_latihan_3a_DRYRUN.sql).
    IF to_regprocedure('public.paket_latihan_jaga_harga()') IS NULL THEN
        RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D3: LULUS (penjaga harga sudah dihapus oleh add_latihan_3a.sql; lihat H1)';
        RAISE EXCEPTION USING ERRCODE = 'SIDR2';
    END IF;
    adm := pg_temp.pd_akun('admin');
    sa := pg_temp.pd_s('DRYRUN D3a'); sb := pg_temp.pd_s('DRYRUN D3b'); sc := pg_temp.pd_s('DRYRUN D3c'); sd := pg_temp.pd_s('DRYRUN D3d');
    UPDATE paket_latihan_produk SET aktif = false;
    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('A awal', 'subtes', sa, 'reguler', 10000, '2099-01-01', '2099-01-31', true));
    a_awal := (r->>'produk_id')::uuid;
    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('A biasa', 'subtes', sa, 'reguler', 20000, '2099-02-01', '2099-12-31', true));
    a_biasa := (r->>'produk_id')::uuid;
    b := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('B', 'subtes', sb, 'reguler', 30000, NULL, NULL, true))->>'produk_id')::uuid;
    c := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('C', 'subtes', sc, 'reguler', 25000, NULL, NULL, true))->>'produk_id')::uuid;
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM paket_latihan_produk WHERE aktif), '4', 'empat paket satuan aktif');

    -- Jendela hanya mengenai "A biasa": jumlah satuan 20000 + 30000 = 50000.
    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gab AB sama', 'pilihan', NULL, 'reguler', 50000, '2099-02-05', '2099-03-01', true, ARRAY[sa, sb]));
    PERFORM pg_temp.pd_cek(r->>'status', 'harga_melanggar', 'sama dengan jumlah satuan ditolak');
    PERFORM pg_temp.pd_cek((r->>'pesan' LIKE '%harus lebih murah%')::text, 'true', 'pesan menjelaskan aturan');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gab AB mahal', 'pilihan', NULL, 'reguler', 60000, '2099-02-05', '2099-03-01', true, ARRAY[sa, sb]))->>'status',
        'harga_melanggar', 'lebih mahal ditolak');
    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gab AB', 'pilihan', NULL, 'reguler', 49000, '2099-02-05', '2099-03-01', true, ARRAY[sa, sb]));
    PERFORM pg_temp.pd_cek(r->>'status', 'ok', 'lebih murah dari jumlah satuan lolos');
    g1 := (r->>'produk_id')::uuid;

    -- Jendela mengenai "A awal" (10000) DAN "A biasa" (20000): dipakai yang termurah, 10000 + 25000 = 35000.
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gab AC 40', 'pilihan', NULL, 'reguler', 40000, '2099-01-15', '2099-02-15', true, ARRAY[sa, sc]))->>'status',
        'harga_melanggar', 'harga termurah per subtes yang dipakai (bukan 20000)');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gab AC 34', 'pilihan', NULL, 'reguler', 34000, '2099-01-15', '2099-02-15', true, ARRAY[sa, sc]))->>'status',
        'ok', '34000 < 35000 lolos');

    -- Harga efektif: diskon bila ada.
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gab BC diskon', 'pilihan', NULL, 'reguler', 80000, NULL, NULL, true, ARRAY[sb, sc], 50000))->>'status',
        'ok', 'harga diskon (50000) yang dibandingkan, bukan normal (80000)');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gab BC diskon mahal', 'pilihan', NULL, 'hots', 80000, NULL, NULL, false, ARRAY[sb, sc], 55000))->>'status',
        'ok', 'nonaktif tidak diperiksa harganya');

    -- Subtes tanpa paket satuan aktif: gabungan aktif ditolak (nama subtes disebut), nonaktif boleh.
    r := latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gab AD', 'pilihan', NULL, 'reguler', 1000, '2099-02-05', '2099-03-01', true, ARRAY[sa, sd]));
    PERFORM pg_temp.pd_cek(r->>'status', 'harga_melanggar', 'subtes tanpa paket satuan ditolak');
    PERFORM pg_temp.pd_cek((r->>'pesan' LIKE '%DRYRUN D3d%')::text, 'true', 'pesan menyebut subtes tanpa paket satuan');
    -- Tingkat lain tidak punya paket satuan sama sekali.
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gab HOTS', 'pilihan', NULL, 'hots', 1000, NULL, NULL, true, ARRAY[sa, sb]))->>'status',
        'harga_melanggar', 'paket satuan reguler tidak menjadi pembanding HOTS');

    -- Paket semua subtes: dibandingkan dengan satuan aktif yang beririsan (A awal 10000 + B 30000 + C 25000 = 65000).
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Semua', 'semua', NULL, 'reguler', 65000, '2099-01-10', '2099-01-20', true))->>'status',
        'harga_melanggar', 'semua sama dengan total ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Semua', 'semua', NULL, 'reguler', 60000, '2099-01-10', '2099-01-20', true))->>'status',
        'ok', 'semua lebih murah lolos');

    -- Mengubah paket SATUAN sampai gabungan melanggar: ditolak, nilai lama utuh.
    r := latihan_simpan_produk(adm, a_biasa, '{"harga_normal":15000}');
    PERFORM pg_temp.pd_cek(r->>'status', 'harga_melanggar', 'satuan jadi lebih murah, gabungan melanggar');
    PERFORM pg_temp.pd_cek((SELECT harga_normal::text FROM paket_latihan_produk WHERE id = a_biasa), '20000', 'harga satuan lama utuh');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, b, '{"aktif":false}')->>'status', 'harga_melanggar', 'menonaktifkan satuan yang jadi dasar gabungan ditolak');
    PERFORM pg_temp.pd_cek(latihan_hapus_produk(adm, b)->>'status', 'harga_melanggar', 'menghapus satuan yang jadi dasar gabungan ditolak');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM paket_latihan_produk WHERE id = b AND aktif AND diarsipkan_pada IS NULL), '1', 'satuan B tetap ada');
    BEGIN
        UPDATE paket_latihan_produk SET harga_normal = 15000 WHERE id = a_biasa;
        v_ok := false;
    EXCEPTION WHEN SQLSTATE 'LP001' THEN v_ok := true;
    END;
    PERFORM pg_temp.pd_cek(v_ok::text, 'true', 'UPDATE langsung juga ditolak database');
    -- Menaikkan harga satuan aman; menaikkan harga gabungan sampai melewati jumlah satuan ditolak.
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, a_biasa, '{"harga_normal":22000}')->>'status', 'ok', 'satuan naik aman');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, g1, '{"harga_normal":51000}')->>'status', 'ok', 'gabungan naik tetap di bawah total baru (51000)');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, g1, '{"harga_normal":51000,"harga_diskon":null}')->>'status', 'tidak_berubah', 'idempoten');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, g1, '{"harga_normal":60000}')->>'status', 'harga_melanggar', 'gabungan naik melewati total ditolak');
    RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D3: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= D4 (d): hapus permanen atau arsip =======================
DO $$
DECLARE adm UUID; siswa UUID; s1 UUID; s2 UUID; s3 UUID; bersih UUID; berakses UUID; berbayar UUID; berlog UUID; gab UUID; r JSONB; v_log INT;
BEGIN
  -- skenario: D4 hapus paket belum terpakai permanen; yang punya akses/pembayaran/log diarsipkan dengan riwayat utuh
  BEGIN
    PERFORM pg_temp.pd_netral();
    adm := pg_temp.pd_akun('admin'); siswa := pg_temp.pd_akun('student');
    s1 := pg_temp.pd_s('DRYRUN D4a'); s2 := pg_temp.pd_s('DRYRUN D4b'); s3 := pg_temp.pd_s('DRYRUN D4c');
    UPDATE paket_latihan_produk SET aktif = false;
    bersih := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Bersih', 'subtes', s1, 'reguler', 10000, NULL, NULL, true))->>'produk_id')::uuid;
    berakses := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Berakses', 'subtes', s2, 'reguler', 10000, NULL, NULL, true))->>'produk_id')::uuid;
    berbayar := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Berbayar', 'subtes', s3, 'reguler', 10000, NULL, NULL, true))->>'produk_id')::uuid;
    berlog := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Berlog', 'subtes', s1, 'hots', 10000, NULL, NULL, true))->>'produk_id')::uuid;
    gab := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan bersih', 'pilihan', NULL, 'reguler', 15000, NULL, NULL, true, ARRAY[s1, s2]))->>'produk_id')::uuid;

    -- Belum terpakai: permanen. Hanya Admin.
    PERFORM pg_temp.pd_cek(latihan_hapus_produk(siswa, bersih)->>'status', 'bukan_admin', 'hanya Admin');
    r := latihan_hapus_produk(adm, gab);
    PERFORM pg_temp.pd_cek(r->>'hasil', 'dihapus', 'gabungan bersih dihapus permanen');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM paket_latihan_produk WHERE id = gab), '0', 'baris hilang');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM paket_latihan_produk_subtes WHERE produk_id = gab), '0', 'himpunan ikut hilang');
    r := latihan_hapus_produk(adm, bersih);
    PERFORM pg_temp.pd_cek(r->>'status' || ' ' || (r->>'hasil'), 'ok dihapus', 'bersih dihapus permanen');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'hapus_produk' AND nilai_lama->>'id' = bersih::text), '1', 'penghapusan tercatat');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'simpan_produk' AND nilai_baru->>'id' = bersih::text), '1', 'riwayat pengaturannya tetap ada');
    PERFORM pg_temp.pd_cek(latihan_hapus_produk(adm, bersih)->>'status', 'tidak_ditemukan', 'hapus ulang');

    -- Punya akses: diarsipkan.
    PERFORM pg_temp.pd_cek(latihan_beri_akses_admin(adm, siswa, s2, 'reguler', now() + interval '30 days', 'uji', berakses)->>'status', 'ok', 'beri akses');
    r := latihan_hapus_produk(adm, berakses);
    PERFORM pg_temp.pd_cek(r->>'hasil', 'diarsipkan', 'punya akses: diarsipkan');
    PERFORM pg_temp.pd_cek((SELECT format('%s %s', aktif, diarsipkan_pada IS NOT NULL) FROM paket_latihan_produk WHERE id = berakses), 'f t', 'nonaktif dan berstempel arsip');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_akses WHERE produk_id = berakses), '1', 'akses utuh');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'arsip_produk' AND nilai_lama->>'id' = berakses::text), '1', 'pengarsipan tercatat');
    PERFORM pg_temp.pd_cek(akses_latihan_aktif(siswa, s2, 'reguler')::text, 'true', 'akses siswa tetap berlaku sesudah paketnya diarsipkan');
    PERFORM pg_temp.pd_cek(latihan_hapus_produk(adm, berakses)->>'status', 'tidak_ditemukan', 'sudah hilang dari daftar');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, berakses, '{"harga_normal":9000}')->>'status', 'tidak_ditemukan', 'arsip tidak bisa diubah');
    PERFORM pg_temp.pd_cek(latihan_beri_akses_admin(adm, siswa, s2, 'reguler', now() + interval '40 days', 'uji', berakses)->>'status', 'tidak_ditemukan', 'arsip tidak bisa diberi akses');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_produk_dijual() WHERE produk_id = berakses), '0', 'arsip tidak dijual');
    -- Arsip tidak lagi bentrok: kunci dan jendela yang sama bisa dipakai paket baru.
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Pengganti', 'subtes', s2, 'reguler', 11000, NULL, NULL, true))->>'status', 'ok', 'arsip tidak menghalangi paket baru');

    -- Punya pembayaran yang menunjuk paket: diarsipkan.
    PERFORM pg_temp.pd_bayar(siswa, berbayar);
    PERFORM pg_temp.pd_cek(latihan_hapus_produk(adm, berbayar)->>'hasil', 'diarsipkan', 'punya pembayaran: diarsipkan');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM payments WHERE item_id = berbayar), '1', 'pembayaran utuh');

    -- Punya log penggunaan yang menunjuk paket (tanpa baris akses): diarsipkan.
    INSERT INTO log_paket_latihan (aksi, nilai_baru) VALUES ('beri_akses', jsonb_build_object('produk_id', berlog));
    PERFORM pg_temp.pd_cek(latihan_hapus_produk(adm, berlog)->>'hasil', 'diarsipkan', 'punya log penggunaan: diarsipkan');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM paket_latihan_produk WHERE id = berlog), '1', 'baris tetap ada');
    RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D4: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= D5 (e): akses gabungan, grup, refund =======================
DO $$
DECLARE adm UUID; u UUID; sa UUID; sb UUID; sc UUID; sd UUID; gab UUID; r JSONB; grup UUID; ak UUID; pay UUID; v_ok BOOLEAN; semua UUID;
BEGIN
  -- skenario: D5 akses admin paket gabungan: tiap subtes, satu grup, cabut sekali; refund pembayaran mematikan semua baris
  BEGIN
    PERFORM pg_temp.pd_netral();
    adm := pg_temp.pd_akun('admin'); u := pg_temp.pd_akun('student');
    sa := pg_temp.pd_s('DRYRUN D5a'); sb := pg_temp.pd_s('DRYRUN D5b'); sc := pg_temp.pd_s('DRYRUN D5c'); sd := pg_temp.pd_s('DRYRUN D5d');
    UPDATE paket_latihan_produk SET aktif = false;
    gab := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan ABC', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false, ARRAY[sa, sb, sc]))->>'produk_id')::uuid;

    r := latihan_beri_akses_admin(adm, u, NULL, 'reguler', now() + interval '30 days', 'uji gabungan', gab);
    PERFORM pg_temp.pd_cek(r->>'status', 'ok', 'beri akses gabungan');
    PERFORM pg_temp.pd_cek(r->>'jumlah', '3', 'tiga subtes');
    grup := (r->>'grup_id')::uuid;
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u AND grup_id = grup AND produk_id = gab AND cakupan = 'subtes' AND sumber = 'admin'), '3', 'satu baris per subtes, satu grup');
    PERFORM pg_temp.pd_cek((SELECT count(DISTINCT subtes_id)::text FROM latihan_akses WHERE grup_id = grup), '3', 'subtes berbeda');
    PERFORM pg_temp.pd_cek(akses_latihan_aktif(u, sa, 'reguler')::text || akses_latihan_aktif(u, sb, 'reguler')::text || akses_latihan_aktif(u, sc, 'reguler')::text,
        'truetruetrue', 'ketiga subtes terbuka');
    PERFORM pg_temp.pd_cek(akses_latihan_aktif(u, sd, 'reguler')::text, 'false', 'subtes di luar himpunan tertutup');
    PERFORM pg_temp.pd_cek(akses_latihan_aktif(u, sa, 'hots')::text, 'false', 'tingkat lain tertutup');
    PERFORM pg_temp.pd_cek(latihan_beri_akses_admin(adm, u, NULL, 'reguler', (SELECT berakhir_pada FROM latihan_akses WHERE grup_id = grup LIMIT 1), 'ulang', gab)->>'status',
        'sudah_ada', 'beri ulang idempoten');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u), '3', 'tidak ada baris ganda');
    PERFORM pg_temp.pd_cek(latihan_beri_akses_admin(adm, u, sa, 'reguler', now() + interval '31 days', 'campur', gab)->>'status', 'input_tidak_valid', 'subtes tunggal untuk paket gabungan ditolak');
    PERFORM pg_temp.pd_cek(latihan_beri_akses_admin(adm, u, NULL, 'hots', now() + interval '31 days', 'campur', gab)->>'status', 'input_tidak_valid', 'tingkat beda dari paket ditolak');

    -- Cabut lewat SATU baris: seluruh grup tercabut, satu entri log per baris.
    ak := (SELECT id FROM latihan_akses WHERE grup_id = grup ORDER BY id LIMIT 1);
    r := latihan_cabut_akses(adm, ak, 'salah orang');
    PERFORM pg_temp.pd_cek(r->>'status', 'ok', 'cabut grup');
    PERFORM pg_temp.pd_cek(r->>'dicabut', '3', 'tiga baris dicabut sekaligus');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_akses WHERE grup_id = grup AND dicabut_pada IS NOT NULL), '3', 'semua berstempel dicabut');
    PERFORM pg_temp.pd_cek(akses_latihan_aktif(u, sa, 'reguler')::text || akses_latihan_aktif(u, sb, 'reguler')::text || akses_latihan_aktif(u, sc, 'reguler')::text,
        'falsefalsefalse', 'ketiganya tertutup');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'cabut_akses' AND nilai_lama->>'grup_id' = grup::text), '3', 'tiga entri log pencabutan');
    PERFORM pg_temp.pd_cek(latihan_cabut_akses(adm, ak, 'salah orang')->>'status', 'sudah_dicabut', 'cabut ulang idempoten');
    -- Akses tunggal lama tetap bekerja (tanpa grup).
    r := latihan_beri_akses_admin(adm, u, sd, 'reguler', now() + interval '30 days', 'tunggal');
    PERFORM pg_temp.pd_cek(r->>'status', 'ok', 'akses tunggal tanpa produk');
    PERFORM pg_temp.pd_cek(latihan_cabut_akses(adm, (r->>'akses_id')::uuid, 'selesai')->>'dicabut', '1', 'cabut tunggal = satu baris');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u AND dicabut_pada IS NULL AND sumber = 'admin' AND subtes_id <> sd), '0', 'cabut tunggal tidak menyentuh grup lain');

    -- Pembayaran paket gabungan (checkout PR 3): satu pembayaran, satu baris per subtes, tanpa batas waktu.
    pay := pg_temp.pd_bayar(u, gab);
    INSERT INTO latihan_akses (user_id, produk_id, cakupan, subtes_id, tingkat, sumber, payment_id, berakhir_pada, grup_id)
    SELECT u, gab, 'subtes', s, 'reguler', 'bayar', pay, NULL, pay FROM unnest(ARRAY[sa, sb, sc]) s;
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u)), '3', 'tiga akses bayar berlaku');
    PERFORM pg_temp.pd_cek(akses_latihan_aktif(u, sb, 'reguler')::text, 'true', 'berlaku tanpa batas waktu');
    BEGIN
        INSERT INTO latihan_akses (user_id, produk_id, cakupan, subtes_id, tingkat, sumber, payment_id, berakhir_pada)
        VALUES (u, gab, 'subtes', sa, 'reguler', 'bayar', pay, NULL);
        v_ok := false;
    EXCEPTION WHEN unique_violation THEN v_ok := true;
    END;
    PERFORM pg_temp.pd_cek(v_ok::text, 'true', 'pembayaran yang sama tidak memberi akses ganda untuk subtes yang sama');
    UPDATE payments SET status = 'refunded'::payment_status WHERE id = pay;
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u)), '0', 'refund mematikan semua baris pembayaran itu');
    PERFORM pg_temp.pd_cek(akses_latihan_aktif(u, sa, 'reguler')::text || akses_latihan_aktif(u, sc, 'reguler')::text, 'falsefalse', 'subtes tertutup sesudah refund');
    -- Pembayaran 'semua subtes' (subtes NULL) tetap satu baris per pembayaran.
    pay := pg_temp.pd_bayar(u);
    INSERT INTO latihan_akses (user_id, cakupan, subtes_id, tingkat, sumber, payment_id, berakhir_pada) VALUES (u, 'semua', NULL, 'reguler', 'bayar', pay, NULL);
    BEGIN
        INSERT INTO latihan_akses (user_id, cakupan, subtes_id, tingkat, sumber, payment_id, berakhir_pada) VALUES (u, 'semua', NULL, 'reguler', 'bayar', pay, NULL);
        v_ok := false;
    EXCEPTION WHEN unique_violation THEN v_ok := true;
    END;
    PERFORM pg_temp.pd_cek(v_ok::text, 'true', 'satu pembayaran semua subtes tidak bisa dua baris');
    RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D5: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= D6: evaluasi akses dan latihan_mulai =======================
DO $$
DECLARE adm UUID; u UUID; sa UUID; sb UUID; sd UUID; gab UUID; r JSONB;
BEGIN
  -- skenario: D6 akses gabungan dievaluasi berdasarkan subtes + tingkat, latihan_mulai tidak berubah perilakunya
  BEGIN
    PERFORM pg_temp.pd_netral();
    adm := pg_temp.pd_akun('admin'); u := pg_temp.pd_akun('student');
    sa := pg_temp.pd_ss(adm, 'DRYRUN D6a', 10); sb := pg_temp.pd_ss(adm, 'DRYRUN D6b', 10); sd := pg_temp.pd_ss(adm, 'DRYRUN D6d', 10);
    UPDATE paket_latihan_produk SET aktif = false;
    gab := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gabungan AB', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false, ARRAY[sa, sb]))->>'produk_id')::uuid;
    r := latihan_mulai('siswa', u, sd, 5, 3);   -- satu sesi gratis dulu
    PERFORM pg_temp.pd_cek(split_part(pg_temp.pd_isi(r->>'sesi_id'), ' ', 2), 'gratis', 'sesi awal gratis');
    PERFORM pg_temp.pd_selesai(u);
    PERFORM pg_temp.pd_cek(latihan_mulai('siswa', u, sa, 5, 1)->>'status', 'kuota_habis', 'sebelum akses: terkunci');
    PERFORM pg_temp.pd_cek(latihan_beri_akses_admin(adm, u, NULL, 'reguler', now() + interval '30 days', 'uji', gab)->>'status', 'ok', 'beri akses gabungan');

    r := latihan_mulai('siswa', u, sa, 5, 1);
    PERFORM pg_temp.pd_cek(r->>'status', 'dimulai', 'subtes A terbuka');
    PERFORM pg_temp.pd_cek(pg_temp.pd_isi(r->>'sesi_id'), '10/10/0 berbayar', 'reguler 20 soal, HOTS tidak bocor');
    PERFORM pg_temp.pd_cek(r->>'terpakai', '1', 'jatah gratis tidak bertambah');
    PERFORM pg_temp.pd_selesai(u);
    PERFORM pg_temp.pd_cek(latihan_mulai('siswa', u, sb, 5, 1)->>'status', 'dimulai', 'subtes B terbuka');
    PERFORM pg_temp.pd_selesai(u);
    PERFORM pg_temp.pd_cek(latihan_mulai('siswa', u, sd, 5, 1)->>'status', 'kuota_habis', 'subtes di luar himpunan tetap kena kuota gratis');
    PERFORM pg_temp.pd_cek(latihan_mulai('siswa', u, sa, 5, 1, NULL, 'hots')->>'status', 'tanpa_akses', 'akses reguler tidak membuka HOTS');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_sesi WHERE pemilik_id = u AND sumber_akses = 'gratis'), '1', 'hitungan gratis tetap 1');
    -- Mengarsipkan/menghapus paket tidak mengubah akses yang sudah diberikan.
    PERFORM pg_temp.pd_cek(latihan_hapus_produk(adm, gab)->>'hasil', 'diarsipkan', 'paket gabungan yang sudah dipakai diarsipkan');
    PERFORM pg_temp.pd_cek(akses_latihan_aktif(u, sa, 'reguler')::text, 'true', 'akses tetap berlaku');
    -- Cabut grup (lewat baris mana pun): latihan berbayar ditolak.
    PERFORM latihan_cabut_akses(adm, (SELECT id FROM latihan_akses WHERE user_id = u AND subtes_id = sb), 'selesai');
    PERFORM pg_temp.pd_cek((latihan_mulai('siswa', u, sa, 5, 0)->>'status' IN ('tanpa_akses', 'kuota_habis'))::text, 'true', 'sesudah cabut grup: latihan berbayar ditolak');
    RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D6: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= D7: produk bentuk lama tetap bekerja =======================
DO $$
DECLARE v_awal BOOLEAN; adm UUID; s1 UUID; p UUID; r JSONB;
BEGIN
  -- skenario: D7 produk bentuk seed (nonaktif, tanpa harga) dan payload lama tetap valid
  BEGIN
    PERFORM pg_temp.pd_netral();
    v_awal := (SELECT penjualan_aktif FROM pengaturan_latihan LIMIT 1);
    adm := pg_temp.pd_akun('admin');
    s1 := pg_temp.pd_s('DRYRUN D7');
    UPDATE paket_latihan_produk SET aktif = false;
    INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat) VALUES ('Latihan DRYRUN D7', 'subtes', s1, 'reguler') RETURNING id INTO p;
    PERFORM pg_temp.pd_cek((SELECT format('%s %s %s %s', aktif, dijual_mulai IS NULL, diarsipkan_pada IS NULL, harga_normal IS NULL) FROM paket_latihan_produk WHERE id = p),
        'f t t t', 'baris seed: nonaktif, tanpa jendela, tidak diarsipkan');
    -- Payload bentuk lama (tanpa kunci baru) mengaktifkan produk seed.
    r := latihan_simpan_produk(adm, p, '{"harga_normal":15000,"aktif":true}');
    PERFORM pg_temp.pd_cek(r->>'status', 'ok', 'aktifkan seed dengan harga normal saja');
    PERFORM pg_temp.pd_cek((SELECT format('%s %s', harga_normal, aktif) FROM paket_latihan_produk WHERE id = p), '15000 t', 'tersimpan');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM paket_latihan_produk_subtes WHERE produk_id = p), '0', 'paket subtes tidak punya himpunan');
    -- Payload lama yang menyebut cakupan/tingkat yang sama tidak dianggap perubahan kunci.
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, '{"cakupan":"subtes","tingkat":"reguler","harga_normal":16000}')->>'status', 'ok', 'kunci yang sama diterima');
    -- Nilai lama penjualan_aktif dan pengaturan lain tidak tersentuh.
    PERFORM pg_temp.pd_cek((SELECT penjualan_aktif::text FROM pengaturan_latihan LIMIT 1), v_awal::text, 'penjualan aktif tidak berubah');
    RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D7: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= D8: hak eksekusi =======================
DO $$
DECLARE f TEXT;
BEGIN
  -- skenario: D8 anon/authenticated tidak punya EXECUTE pada fungsi baru maupun yang diganti; tabel himpunan tertutup
  BEGIN
    PERFORM pg_temp.pd_netral();
    FOREACH f IN ARRAY ARRAY[
        'latihan_hapus_produk(uuid,uuid)', 'latihan_simpan_produk(uuid,uuid,jsonb)',
        'latihan_beri_akses_admin(uuid,uuid,uuid,text,timestamp with time zone,text,uuid)', 'latihan_cabut_akses(uuid,uuid,text)',
        'latihan_produk_dijual(date)', 'latihan_kunci_paket(uuid)', 'paket_latihan_jaga_himpunan()',
        -- Penjaga harga diganti penjaga bentrok oleh db/add_latihan_3a.sql.
        coalesce(to_regprocedure('public.paket_latihan_jaga_harga()')::text, 'paket_latihan_jaga_bentrok()')]
    LOOP
        PERFORM pg_temp.pd_cek(has_function_privilege('anon', f::regprocedure, 'EXECUTE')::text, 'false', 'anon ' || f);
        PERFORM pg_temp.pd_cek(has_function_privilege('authenticated', f::regprocedure, 'EXECUTE')::text, 'false', 'authenticated ' || f);
        PERFORM pg_temp.pd_cek(has_function_privilege('service_role', f::regprocedure, 'EXECUTE')::text, 'true', 'service_role ' || f);
    END LOOP;
    PERFORM pg_temp.pd_cek(has_table_privilege('anon', 'paket_latihan_produk_subtes', 'SELECT')::text, 'false', 'anon tidak boleh baca himpunan');
    PERFORM pg_temp.pd_cek(has_table_privilege('authenticated', 'paket_latihan_produk_subtes', 'SELECT')::text, 'false', 'authenticated tidak boleh baca himpunan');
    PERFORM pg_temp.pd_cek((SELECT relrowsecurity::text FROM pg_class WHERE oid = 'paket_latihan_produk_subtes'::regclass), 'true', 'RLS aktif');
    -- Bukan Admin ditolak di semua RPC baru.
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(pg_temp.pd_akun('student'), NULL, '{}')->>'status', 'bukan_admin', 'simpan');
    PERFORM pg_temp.pd_cek(latihan_hapus_produk(pg_temp.pd_akun('student'), gen_random_uuid())->>'status', 'bukan_admin', 'hapus');
    RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D8: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= D9: paket yang sedang dijual =======================
DO $$
DECLARE v_awal BOOLEAN; adm UUID; siswa UUID; s1 UUID; s2 UUID; p_awal UUID; p_akhir UUID;
BEGIN
  -- skenario: D9 hanya paket aktif dalam jendela jual (inklusif) yang dijual; siswa tanpa akses tidak terpengaruh
  BEGIN
    PERFORM pg_temp.pd_netral();
    v_awal := (SELECT penjualan_aktif FROM pengaturan_latihan LIMIT 1);
    adm := pg_temp.pd_akun('admin'); siswa := pg_temp.pd_akun('student');
    s1 := pg_temp.pd_s('DRYRUN D9a'); s2 := pg_temp.pd_s('DRYRUN D9b');
    UPDATE paket_latihan_produk SET aktif = false;
    p_awal := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Dibuka nanti', 'subtes', s1, 'reguler', 20000, '2099-06-10', '2099-06-20', true, NULL, 15000))->>'produk_id')::uuid;
    p_akhir := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Selalu', 'subtes', s2, 'reguler', 18000, NULL, NULL, true))->>'produk_id')::uuid;
    PERFORM latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Nonaktif', 'subtes', s2, 'hots', 18000, NULL, NULL, false));
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_produk_dijual('2099-06-09') WHERE produk_id = p_awal), '0', 'sebelum dijual_mulai');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_produk_dijual('2099-06-10') WHERE produk_id = p_awal), '1', 'hari pertama ikut');
    PERFORM pg_temp.pd_cek((SELECT harga_efektif::text FROM latihan_produk_dijual('2099-06-15') WHERE produk_id = p_awal), '15000', 'harga efektif = diskon');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_produk_dijual('2099-06-20') WHERE produk_id = p_awal), '1', 'hari terakhir ikut');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_produk_dijual('2099-06-21') WHERE produk_id = p_awal), '0', 'sesudah dijual_sampai');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_produk_dijual('2099-06-15') WHERE produk_id = p_akhir), '1', 'tanpa jendela = dijual selama aktif');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_produk_dijual('2099-06-15') WHERE nama = 'Nonaktif'), '0', 'nonaktif tidak dijual');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_produk_dijual() WHERE produk_id = p_awal), '0', 'hari ini (bukan 2099) di luar jendela');
    -- Siswa tanpa akses: tidak ada perubahan perilaku.
    PERFORM pg_temp.pd_cek(akses_latihan_aktif(siswa, s2, 'reguler')::text, 'false', 'siswa tanpa akses tetap tanpa akses');
    PERFORM pg_temp.pd_cek((SELECT count(*)::text FROM latihan_akses_berlaku(siswa)), '0', 'tidak ada akses berlaku');
    PERFORM pg_temp.pd_cek((SELECT penjualan_aktif::text FROM pengaturan_latihan LIMIT 1), v_awal::text, 'penjualan aktif tidak berubah');
    RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D9: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= D10: ubah paket =======================
DO $$
DECLARE adm UUID; s1 UUID; s2 UUID; s3 UUID; p UUID; g UUID; r JSONB; v_log INT;
BEGIN
  -- skenario: D10 ubah paket: nama bebas, validasi, kunci cakupan tetap, log lengkap
  BEGIN
    PERFORM pg_temp.pd_netral();
    adm := pg_temp.pd_akun('admin');
    s1 := pg_temp.pd_s('DRYRUN D10a'); s2 := pg_temp.pd_s('DRYRUN D10b'); s3 := pg_temp.pd_s('DRYRUN D10c');
    UPDATE paket_latihan_produk SET aktif = false;
    p := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Latihan D10', 'subtes', s1, 'reguler', 20000, NULL, NULL, true))->>'produk_id')::uuid;
    g := (latihan_simpan_produk(adm, NULL, pg_temp.pd_p('Gab D10', 'pilihan', NULL, 'reguler', NULL, NULL, NULL, false, ARRAY[s1, s2]))->>'produk_id')::uuid;

    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, '{"nama":"Early Bird Penalaran Umum"}')->>'status', 'ok', 'nama bebas diganti');
    PERFORM pg_temp.pd_cek((SELECT nama FROM paket_latihan_produk WHERE id = p), 'Early Bird Penalaran Umum', 'nama tersimpan');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, '{"nama":"   "}')->>'status', 'input_tidak_valid', 'nama kosong ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, '{"nama":"Early Bird Penalaran Umum"}')->>'status', 'tidak_berubah', 'tanpa perubahan');
    r := latihan_simpan_produk(adm, p, '{"cakupan":"semua"}');
    PERFORM pg_temp.pd_cek(r->>'status', 'input_tidak_valid', 'cakupan tidak bisa diubah');
    PERFORM pg_temp.pd_cek((r->>'pesan' LIKE '%tidak bisa diubah%')::text, 'true', 'pesan menjelaskan');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, jsonb_build_object('subtes_id', s2))->>'status', 'input_tidak_valid', 'subtes tidak bisa diubah');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, '{"tingkat":"hots"}')->>'status', 'input_tidak_valid', 'tingkat tidak bisa diubah');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, g, jsonb_build_object('subtes_ids', jsonb_build_array(s1, s3)))->>'status', 'input_tidak_valid', 'himpunan tidak bisa diubah');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, g, jsonb_build_object('subtes_ids', jsonb_build_array(s2, s1), 'nama', 'Gab D10 baru'))->>'status', 'ok', 'himpunan yang sama (urutan lain) diterima');
    -- Validasi isian.
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, '{"harga_diskon":20000}')->>'status', 'input_tidak_valid', 'diskon sama dengan normal ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, '{"harga_normal":null}')->>'status', 'input_tidak_valid', 'aktif tanpa harga ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, '{"dijual_mulai":"2099-07-10","dijual_sampai":"2099-07-01"}')->>'status', 'input_tidak_valid', 'mulai > sampai ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, '{"harga_normal":"abc"}')->>'status', 'input_tidak_valid', 'harga bukan angka ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, p, jsonb_build_object('berlaku_sampai', to_char((now() AT TIME ZONE 'Asia/Jakarta')::date - 1, 'YYYY-MM-DD')))->>'status',
        'tanggal_lampau', 'aktif dengan tanggal akses lampau tetap ditolak');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(adm, gen_random_uuid(), '{"aktif":false}')->>'status', 'tidak_ditemukan', 'produk tidak ada');
    PERFORM pg_temp.pd_cek(latihan_simpan_produk(pg_temp.pd_akun('student'), p, '{"aktif":false}')->>'status', 'bukan_admin', 'bukan Admin');
    -- Produk tidak berubah oleh percobaan yang ditolak.
    PERFORM pg_temp.pd_cek((SELECT format('%s %s %s', nama, harga_normal, aktif) FROM paket_latihan_produk WHERE id = p), 'Early Bird Penalaran Umum 20000 t', 'nilai utuh');
    -- Log: setiap simpan yang berhasil tercatat bersama himpunan subtesnya.
    SELECT count(*) INTO v_log FROM log_paket_latihan WHERE oleh = adm AND aksi = 'simpan_produk' AND nilai_baru->>'id' = g::text;
    PERFORM pg_temp.pd_cek(v_log::text, '2', 'dua simpan sukses untuk gabungan (buat + ganti nama)');
    PERFORM pg_temp.pd_cek((SELECT jsonb_array_length(nilai_baru->'subtes_ids')::text FROM log_paket_latihan WHERE aksi = 'simpan_produk' AND nilai_baru->>'id' = g::text ORDER BY id LIMIT 1),
        '2', 'log memuat himpunan subtes');
    RAISE NOTICE 'PAKET DAFTAR DRY-RUN [v5] D10: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;
