-- Skenario uji DRY-RUN untuk db/add_latihan_3b1.sql (fulfillment Paket Latihan, antrean refund, anomali pembayaran, promo atomik,
-- beli ulang kelas setelah refund). Aman di database berisi data asli: akun, subtes, kelas, produk, pembayaran, dan promo tiruan
-- dibuat di dalam sub-transaksi yang SELALU dibatalkan. Berdiri sendiri (fungsi bantu berawalan tp_).
--
-- Jalankan SESUDAH db/add_latihan_3b1_enum.sql (sudah COMMIT) dan migrasi baru, DAN SESUDAH db/test_latihan_akses_DRYRUN.sql,
-- db/test_latihan_akses_selamanya_DRYRUN.sql, db/test_latihan_paket_daftar_DRYRUN.sql, db/test_latihan_3a_DRYRUN.sql (semuanya harus
-- tetap lulus). Tanpa migrasi baru, SETIAP skenario P1-P13 harus GAGAL (itulah buktinya skenario ini bermakna).
--
-- Peta skenario:  P1  (a) fulfillment satuan, gabungan 'pilihan' (grup_id sama), 'semua', tingkat HOTS
--                 P2  (b) idempoten: dipanggil 2x -> tidak ada baris ganda, tidak ada galat, log sekali
--                 P3  (c) bayar ganda: akses sah tetap, anomali dicatat, tidak ada duplikat aktif
--                 P4  (d) snapshot dipakai walau produk diubah/dinonaktifkan/diarsipkan; snapshot rusak ditolak
--                 P5  (e) belum lunas / item_type lain / tidak ada: tidak memberi akses
--                 P6  (f) antrean refund: kepemilikan, dobel, non-admin, paket (akses payment itu dicabut, akses lain utuh),
--                        kelas (enrollments/bonus tidak berubah), tandai selesai, tolak, idempoten
--                 P7  (g) fulfillment terlambat setelah refund tidak menghidupkan akses; anomali lunas_setelah_refund
--                 P8  (h) akses tanpa batas mengalahkan akses berbatas
--                 P9  (i) promo atomik: kuota 1 dua pembayaran, idempoten per payment, kode kelas lama identik, cakupan paket
--                 P10 (j) EXECUTE anon/authenticated false, RLS tabel baru aktif
--                 P11 (k) pembayaran 'lainnya' lama dan 'paket_latihan' sama-sama dikenali pada cek "pernah dipakai"
--                 P12 (l) beli ulang kelas setelah refund: aktif di kueri dashboard, kuota bonus tetap 0, batas 120 hari tetap
--                 P13     anomali idempoten/selesai, hapus akun menganonimkan refund + log
-- Skenario tambahan sesudah review: P14 bayar ganda lalu refund pertama; P15 pembayaran kedua dengan refund aktif/akun lain/refunded tidak dihidupkan; P16 jumlah dana >= 1; P17 anomali tutup otomatis.
-- Harapan: satu NOTICE "PAKET 3B1 DRY-RUN [v7] <kode>: LULUS" per skenario; yang gagal menghentikan skrip.

CREATE FUNCTION pg_temp.tg_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL [v7]: % — diharapkan %, dapat %',
            p_pesan, coalesce(p_harap, '<NULL>'), coalesce(p_dapat, '<NULL>');
    END IF;
END $$;

CREATE FUNCTION pg_temp.tg_akun(p_peran TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO users (nama, email, password_hash)
    VALUES ('DRYRUN 3b1', 'dryrun-3b1-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', 'x')
    RETURNING id INTO v;
    EXECUTE format('INSERT INTO user_roles (user_id, role_type, status) VALUES (%L, %L, %L)', v, p_peran, 'active');
    RETURN v;
END $$;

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

CREATE FUNCTION pg_temp.tg_enrollment(p_user UUID, p_sesi INT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_kelas UUID; v UUID;
BEGIN
    INSERT INTO kelas (nama, program_kategori, tingkat_kelas, kapasitas, jumlah_sesi)
    VALUES ('DRYRUN kelas 3b1', (enum_range(NULL::kelas_program))[1], (enum_range(NULL::tingkat_kelas))[1], 5, p_sesi)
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

-- Produk tiruan nonaktif (isian lewat latihan_simpan_produk).
CREATE FUNCTION pg_temp.tp_produk(p_admin UUID, p_nama TEXT, p_cakupan TEXT, p_subtes UUID, p_ids UUID[] DEFAULT NULL) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE r JSONB;
BEGIN
    r := latihan_simpan_produk(p_admin, NULL, jsonb_build_object('nama', p_nama, 'cakupan', p_cakupan, 'subtes_id', p_subtes,
        'tingkat', 'reguler', 'harga_normal', 50000, 'aktif', false, 'subtes_ids', to_jsonb(p_ids)));
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'produk tiruan ' || p_nama);
    RETURN (r->>'produk_id')::uuid;
END $$;

CREATE FUNCTION pg_temp.tp_snap(p_cakupan TEXT, p_tingkat TEXT, p_ids UUID[], p_produk UUID DEFAULT NULL) RETURNS JSONB LANGUAGE sql AS $$
    SELECT jsonb_build_object('versi', 1, 'produk_id', p_produk, 'cakupan', p_cakupan, 'tingkat', p_tingkat,
                              'subtes_ids', to_jsonb(coalesce(p_ids, ARRAY[]::uuid[])), 'kode_promo_id', NULL,
                              'harga_sebelum_diskon', 50000, 'harga_akhir', 50000);
$$;

CREATE FUNCTION pg_temp.tp_bayar(p_user UUID, p_tipe TEXT, p_item UUID, p_status TEXT, p_snap JSONB DEFAULT NULL,
                                 p_jumlah INT DEFAULT 50000, p_promo UUID DEFAULT NULL) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, item_snapshot, kode_promo_id,
                          tanggal_lunas, order_id)
    VALUES (p_user, p_tipe::payment_item_type, p_item, p_jumlah, p_jumlah, p_status::payment_status, p_snap, p_promo,
            CASE WHEN p_status IN ('berhasil', 'refunded') THEN clock_timestamp() END, 'DRYRUN-' || gen_random_uuid()::text)
    RETURNING id INTO v;
    RETURN v;
END $$;

-- Pembayaran paket_latihan berhasil + fulfillment; mengembalikan id pembayaran.
CREATE FUNCTION pg_temp.tp_beli(p_user UUID, p_snap JSONB, p_produk UUID DEFAULT NULL) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    v := pg_temp.tp_bayar(p_user, 'paket_latihan', coalesce(p_produk, gen_random_uuid()), 'berhasil', p_snap);
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(v)->>'status', 'ok', 'fulfillment beli');
    RETURN v;
END $$;

CREATE FUNCTION pg_temp.tp_n(p_payment UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT count(*)::text FROM latihan_akses WHERE payment_id = p_payment AND dicabut_pada IS NULL;
$$;

CREATE FUNCTION pg_temp.tp_anomali(p_payment UUID, p_jenis TEXT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT count(*)::text FROM pembayaran_anomali WHERE payment_id = p_payment AND jenis = p_jenis AND selesai_pada IS NULL;
$$;

-- Data asli (paket aktif, pengaturan yang sudah diubah Admin) tidak boleh ikut menentukan hasil. Dipanggil di AWAL
-- tiap sub-transaksi, jadi ikut dibatalkan. penjualan_aktif sengaja dibiarkan.
CREATE FUNCTION pg_temp.tg1_netral() RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE k TEXT;
BEGIN
    UPDATE paket_latihan_produk SET aktif = false WHERE aktif;
    FOR k IN SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'pengaturan_latihan'
               AND column_name NOT IN ('satu', 'penjualan_aktif') AND column_default IS NOT NULL LOOP
        EXECUTE format('UPDATE pengaturan_latihan SET %I = DEFAULT', k);
    END LOOP;
END $$;

-- ======================= P1 (a): fulfillment satuan, pilihan, semua, HOTS =======================
DO $$
DECLARE u UUID; a UUID; b UUID; c UUID; p1 UUID; p2 UUID; p3 UUID; p4 UUID; r JSONB;
BEGIN
  -- skenario: P1 satuan 1 baris; pilihan 1 baris/subtes dengan grup_id sama; semua 1 baris; HOTS hanya tingkat itu; akses tanpa batas
  BEGIN
    PERFORM pg_temp.tg1_netral();
    a := pg_temp.tg_s('DRYRUN P1a'); b := pg_temp.tg_s('DRYRUN P1b'); c := pg_temp.tg_s('DRYRUN P1c');
    u := pg_temp.tg_akun('student');
    p1 := pg_temp.tp_beli(u, pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p1), '1', 'satuan: 1 baris');
    PERFORM pg_temp.tg_cek((SELECT concat_ws('/', cakupan, tingkat, sumber, berakhir_pada IS NULL, grup_id IS NULL, subtes_id = a)
                            FROM latihan_akses WHERE payment_id = p1), 'subtes/reguler/bayar/t/t/t', 'bentuk baris satuan');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, a, 'reguler'), 'berbayar', 'satuan: akses berbayar di subtes A');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, b, 'reguler'), NULL, 'satuan: subtes lain tidak ikut');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, a, 'hots'), NULL, 'satuan reguler: HOTS tidak ikut');

    u := pg_temp.tg_akun('student');
    p2 := pg_temp.tp_beli(u, pg_temp.tp_snap('pilihan', 'reguler', ARRAY[a, b, c]));
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p2), '3', 'pilihan: 3 baris');
    PERFORM pg_temp.tg_cek((SELECT count(DISTINCT grup_id)::text || '/' || count(*) FILTER (WHERE grup_id IS NOT NULL)
                            FROM latihan_akses WHERE payment_id = p2), '1/3', 'pilihan: satu grup_id untuk semua baris');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, c, 'reguler'), 'berbayar', 'pilihan: subtes ketiga berbayar');

    u := pg_temp.tg_akun('student');
    p3 := pg_temp.tp_beli(u, pg_temp.tp_snap('semua', 'reguler', NULL));
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p3), '1', 'semua: 1 baris');
    PERFORM pg_temp.tg_cek((SELECT concat_ws('/', cakupan, subtes_id IS NULL, berakhir_pada IS NULL) FROM latihan_akses WHERE payment_id = p3),
                           'semua/t/t', 'bentuk baris semua');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, b, 'reguler'), 'berbayar', 'semua: subtes mana pun berbayar');

    u := pg_temp.tg_akun('student');
    p4 := pg_temp.tp_beli(u, pg_temp.tp_snap('subtes', 'hots', ARRAY[a]));
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, a, 'hots'), 'berbayar', 'HOTS: akses HOTS');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, a, 'reguler'), NULL, 'HOTS: reguler tidak ikut');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P1: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P2 (b): idempoten =======================
DO $$
DECLARE u UUID; a UUID; b UUID; p UUID; r JSONB; n_log1 BIGINT; ids1 TEXT;
BEGIN
  -- skenario: P2 dipanggil dua kali berurutan -> baris sama, tanpa galat, log sekali, grup_id tetap
  BEGIN
    PERFORM pg_temp.tg1_netral();
    a := pg_temp.tg_s('DRYRUN P2a'); b := pg_temp.tg_s('DRYRUN P2b');
    u := pg_temp.tg_akun('student');
    p := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('pilihan', 'reguler', ARRAY[a, b]));
    r := latihan_fulfill_pembayaran(p);
    PERFORM pg_temp.tg_cek(r->>'status' || '/' || (r->>'diberikan'), 'ok/2', 'pemanggilan pertama memberi 2 baris');
    ids1 := (SELECT string_agg(id::text || ':' || grup_id::text, ',' ORDER BY id) FROM latihan_akses WHERE payment_id = p);
    n_log1 := (SELECT count(*) FROM log_paket_latihan WHERE aksi = 'beri_akses_bayar' AND nilai_baru->>'payment_id' = p::text);
    r := latihan_fulfill_pembayaran(p);
    PERFORM pg_temp.tg_cek(r->>'status' || '/' || (r->>'diberikan') || '/' || (r->>'sudah_ada'), 'ok/0/2', 'pemanggilan kedua: tidak memberi apa pun');
    r := latihan_fulfill_pembayaran(p);
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses WHERE payment_id = p), '2', 'tidak ada baris ganda');
    PERFORM pg_temp.tg_cek((SELECT string_agg(id::text || ':' || grup_id::text, ',' ORDER BY id) FROM latihan_akses WHERE payment_id = p), ids1,
                           'baris dan grup_id tidak berubah');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'beri_akses_bayar' AND nilai_baru->>'payment_id' = p::text),
                           n_log1::text, 'log tidak bertambah');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM pembayaran_anomali WHERE payment_id = p), '0', 'tanpa anomali');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P2: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P3 (c): bayar ganda =======================
DO $$
DECLARE u UUID; a UUID; b UUID; c UUID; p1 UUID; p2 UUID; p3 UUID; p4 UUID; r JSONB;
BEGIN
  -- skenario: P3 beli subtes yang sama dua kali; pilihan sebagian tercakup; semua dua kali; akses sah tetap
  BEGIN
    PERFORM pg_temp.tg1_netral();
    a := pg_temp.tg_s('DRYRUN P3a'); b := pg_temp.tg_s('DRYRUN P3b'); c := pg_temp.tg_s('DRYRUN P3c');
    u := pg_temp.tg_akun('student');
    p1 := pg_temp.tp_beli(u, pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    p2 := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    r := latihan_fulfill_pembayaran(p2);
    PERFORM pg_temp.tg_cek(r->>'status' || '/' || (r->>'diberikan') || '/' || (r->>'dilewati'), 'ok/0/1', 'bayar ganda satu subtes: dilewati');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p2, 'bayar_ganda'), '1', 'anomali bayar_ganda tercatat');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u AND subtes_id = a AND dicabut_pada IS NULL), '1', 'tidak ada duplikat aktif');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u) WHERE subtes_id = a), '1', 'akses sah tetap satu');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p1), '1', 'akses pembayaran pertama utuh');
    r := latihan_fulfill_pembayaran(p2);
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p2, 'bayar_ganda'), '1', 'anomali tidak ganda saat diulang');

    -- Pilihan [a, b, c]: a sudah tercakup -> b dan c diberikan.
    p3 := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('pilihan', 'reguler', ARRAY[a, b, c]));
    r := latihan_fulfill_pembayaran(p3);
    PERFORM pg_temp.tg_cek(r->>'status' || '/' || (r->>'diberikan') || '/' || (r->>'dilewati'), 'ok/2/1', 'pilihan sebagian tercakup');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p3, 'bayar_ganda'), '1', 'anomali pilihan sebagian');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u AND subtes_id = a AND dicabut_pada IS NULL), '1', 'subtes a tetap satu baris');

    -- Semua dua kali.
    u := pg_temp.tg_akun('student');
    p1 := pg_temp.tp_beli(u, pg_temp.tp_snap('semua', 'reguler', NULL));
    p4 := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('semua', 'reguler', NULL));
    r := latihan_fulfill_pembayaran(p4);
    PERFORM pg_temp.tg_cek(r->>'status' || '/' || (r->>'diberikan') || '/' || (r->>'dilewati'), 'ok/0/1', 'semua dua kali: dilewati');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u AND cakupan = 'semua' AND dicabut_pada IS NULL), '1', 'satu baris semua');
    -- Subtes yang tercakup 'semua' juga dihitung bayar ganda; tingkat lain TIDAK.
    p2 := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p2)->>'dilewati', '1', 'subtes tercakup paket semua: dilewati');
    p3 := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'hots', ARRAY[a]));
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p3)->>'diberikan', '1', 'tingkat HOTS tidak tercakup paket reguler');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P3: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P4 (d): snapshot =======================
DO $$
DECLARE adm UUID; u UUID; a UUID; b UUID; c UUID; prod UUID; prod2 UUID; p UUID; r JSONB; v_ok BOOLEAN;
BEGIN
  -- skenario: P4 produk diubah/dinonaktifkan/diarsipkan setelah tagihan -> akses mengikuti snapshot; snapshot rusak ditolak
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin');
    a := pg_temp.tg_s('DRYRUN P4a'); b := pg_temp.tg_s('DRYRUN P4b'); c := pg_temp.tg_s('DRYRUN P4c');
    u := pg_temp.tg_akun('student');
    prod := pg_temp.tp_produk(adm, 'P4 pilihan', 'pilihan', NULL, ARRAY[a, c]);   -- komposisi produk SEKARANG: a + c
    -- Tagihan dibuat saat komposisi a + b (snapshot), lalu produk berubah jadi a + c dan dinonaktifkan/diarsipkan.
    p := pg_temp.tp_bayar(u, 'paket_latihan', prod, 'berhasil', pg_temp.tp_snap('pilihan', 'reguler', ARRAY[a, b], prod));
    PERFORM pg_temp.tg_cek(latihan_hapus_produk(adm, prod)->>'hasil', 'diarsipkan', 'produk dengan pembayaran diarsipkan');
    r := latihan_fulfill_pembayaran(p);
    PERFORM pg_temp.tg_cek(r->>'status' || '/' || (r->>'diberikan'), 'ok/2', 'fulfillment memakai snapshot');
    PERFORM pg_temp.tg_cek((SELECT string_agg(subtes_id::text, ',' ORDER BY subtes_id) FROM latihan_akses WHERE payment_id = p),
                           (SELECT string_agg(x::text, ',' ORDER BY x) FROM unnest(ARRAY[a, b]) x), 'subtes = snapshot (a, b), bukan produk (a, c)');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, c, 'reguler'), NULL, 'subtes baru milik produk tidak ikut');
    PERFORM pg_temp.tg_cek((SELECT produk_id::text FROM latihan_akses WHERE payment_id = p LIMIT 1), prod::text, 'produk_id tercatat');

    -- Produk sudah hilang dari tabel: akses tetap diberikan, produk_id NULL.
    u := pg_temp.tg_akun('student');
    p := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil',
                          pg_temp.tp_snap('subtes', 'reguler', ARRAY[a], gen_random_uuid()));
    UPDATE payments SET item_id = (item_snapshot->>'produk_id')::uuid WHERE id = p;
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'diberikan', '1', 'produk tak ada: tetap diberikan');
    PERFORM pg_temp.tg_cek((SELECT (produk_id IS NULL)::text FROM latihan_akses WHERE payment_id = p), 'true', 'produk_id NULL');

    -- Snapshot rusak: tidak ada akses, anomali, status jelas.
    u := pg_temp.tg_akun('student');
    p := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('pilihan', 'reguler', ARRAY[a]));       -- pilihan 1 subtes
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'status', 'snapshot_tidak_valid', 'pilihan 1 subtes ditolak');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p), '0', 'tanpa akses');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p, 'fulfillment_gagal'), '1', 'anomali fulfillment_gagal');
    p := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'reguler', ARRAY[gen_random_uuid()]));
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'status', 'snapshot_tidak_valid', 'subtes tidak ada ditolak');
    p := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', jsonb_build_object('cakupan', 'subtes', 'tingkat', 'reguler', 'subtes_ids', jsonb_build_array('bukan-uuid')));
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'status', 'snapshot_tidak_valid', 'uuid rusak ditolak');
    p := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'ekstra', ARRAY[a]));
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'status', 'snapshot_tidak_valid', 'tingkat tak dikenal ditolak');
    p := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a], gen_random_uuid()));
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'status', 'snapshot_tidak_valid', 'produk_id snapshot beda dengan item_id ditolak');
    BEGIN
        PERFORM pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', NULL);
        v_ok := true;
    EXCEPTION WHEN check_violation THEN v_ok := false;
    END;
    PERFORM pg_temp.tg_cek(v_ok::text, 'false', 'CHECK: paket_latihan tanpa snapshot tidak bisa dibuat');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P4: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P5 (e): belum lunas / jenis lain =======================
DO $$
DECLARE u UUID; a UUID; e UUID; p UUID; st TEXT;
BEGIN
  -- skenario: P5 menunggu/gagal/kelas/tidak ada -> tidak memberi akses, status jelas
  BEGIN
    PERFORM pg_temp.tg1_netral();
    a := pg_temp.tg_s('DRYRUN P5a');
    u := pg_temp.tg_akun('student');
    FOREACH st IN ARRAY ARRAY['menunggu', 'gagal'] LOOP
        p := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), st, pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
        PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'status', 'belum_lunas', 'status ' || st);
        PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses WHERE payment_id = p), '0', 'tanpa akses ' || st);
    END LOOP;
    e := pg_temp.tg_enrollment(u, 10);
    p := pg_temp.tp_bayar(u, 'kelas', (SELECT kelas_id FROM enrollments WHERE id = e), 'berhasil');
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'status', 'bukan_paket_latihan', 'item_type kelas');
    p := pg_temp.tp_bayar(u, 'lainnya', gen_random_uuid(), 'berhasil');
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'status', 'bukan_paket_latihan', 'item_type lainnya');
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(gen_random_uuid())->>'status', 'tidak_ditemukan', 'payment tidak ada');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u AND sumber = 'bayar'), '0', 'tidak ada akses bayar sama sekali');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P5: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P6 (f): antrean refund =======================
DO $$
DECLARE adm UUID; u UUID; u2 UUID; a UUID; b UUID; c UUID; d UUID; e UUID; e2 UUID; p UUID; q UUID; k UUID; pm UUID; r JSONB; rid UUID;
        j_sebelum JSONB; masa_sebelum TIMESTAMPTZ; n_sebelum BIGINT;
BEGIN
  -- skenario: P6 ajukan (milik, dobel, validasi), putuskan (admin), paket mencabut akses payment itu saja, kelas tidak menyentuh enrollments
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin');
    a := pg_temp.tg_s('DRYRUN P6a'); b := pg_temp.tg_s('DRYRUN P6b'); c := pg_temp.tg_s('DRYRUN P6c'); d := pg_temp.tg_s('DRYRUN P6d');
    u := pg_temp.tg_akun('student'); u2 := pg_temp.tg_akun('student');
    p := pg_temp.tp_beli(u, pg_temp.tp_snap('pilihan', 'reguler', ARRAY[a, b]));
    q := pg_temp.tp_beli(u, pg_temp.tp_snap('subtes', 'reguler', ARRAY[c]));
    PERFORM pg_temp.tg_cek(latihan_beri_akses_admin(adm, u, d, 'reguler', now() + interval '10 days', 'uji')->>'status', 'ok', 'akses Admin');
    e := pg_temp.tg_enrollment(u, 10);
    PERFORM pg_temp.tg_cek(latihan_beri_akses_bonus_kelas(e)->>'status', 'ok', 'bonus kelas');

    -- ajukan
    PERFORM pg_temp.tg_cek(refund_ajukan(p, u2, 'ini bukan milikku')->>'status', 'tidak_ditemukan', 'ajukan oleh user lain ditolak');
    PERFORM pg_temp.tg_cek(refund_ajukan(p, u, '   ')->>'status', 'alasan_tidak_valid', 'alasan kosong ditolak');
    PERFORM pg_temp.tg_cek(refund_ajukan(p, u, repeat('x', 501))->>'status', 'alasan_tidak_valid', 'alasan 501 huruf ditolak');
    PERFORM pg_temp.tg_cek(refund_ajukan(pg_temp.tp_bayar(u, 'tryout', gen_random_uuid(), 'berhasil'), u, 'x')->>'status', 'jenis_tidak_didukung', 'tryout tidak didukung');
    PERFORM pg_temp.tg_cek(refund_ajukan(pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'menunggu', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a])), u, 'x')->>'status',
                           'status_pembayaran_tidak_valid', 'belum berhasil tidak bisa diajukan');
    r := refund_ajukan(p, u, 'salah beli paket');
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'ajukan berhasil');
    rid := (r->>'permintaan_id')::uuid;
    r := refund_ajukan(p, u, 'sekali lagi');
    PERFORM pg_temp.tg_cek(r->>'status' || '/' || (r->>'permintaan_id'), 'sudah_ada/' || rid::text, 'ajukan dua kali: permintaan aktif yang sama');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM permintaan_refund WHERE payment_id = p AND status IN ('diajukan', 'disetujui')), '1', 'satu permintaan aktif');
    PERFORM pg_temp.tg_cek((SELECT status FROM payments WHERE id = p)::text, 'berhasil', 'mengajukan tidak mengubah pembayaran');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p), '2', 'mengajukan tidak mencabut akses');

    -- putuskan oleh non-admin
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, u, true, 'kesalahan_kami', 50000, 'curang')->>'status', 'bukan_admin', 'siswa tidak bisa memutuskan');
    PERFORM pg_temp.tg_cek((SELECT status FROM permintaan_refund WHERE id = rid), 'diajukan', 'status tetap diajukan');
    PERFORM pg_temp.tg_cek(refund_tandai_selesai(rid, adm, 'x')->>'status', 'belum_disetujui', 'tandai selesai belum bisa dari diajukan');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'bebas', 50000, NULL)->>'status', 'input_tidak_valid', 'jenis tak dikenal ditolak');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'lainnya', 50001, NULL)->>'status', 'jumlah_tidak_valid', 'jumlah melebihi bayar ditolak');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'lainnya', 0, NULL)->>'status', 'jumlah_tidak_valid', 'jumlah 0 ditolak');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p), '2', 'putusan gagal tidak mencabut akses');

    -- setujui paket
    masa_sebelum := latihan_masa_bonus(u);
    r := refund_putuskan(rid, adm, true, 'kesalahan_kami', 50000, 'dana penuh');
    PERFORM pg_temp.tg_cek(r->>'status' || '/' || (r->>'akses_dicabut'), 'ok/2', 'setujui paket mencabut 2 baris');
    PERFORM pg_temp.tg_cek((SELECT status FROM payments WHERE id = p)::text, 'refunded', 'pembayaran refunded');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p), '0', 'semua baris payment itu dicabut');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses WHERE payment_id = p), '2', 'baris tetap ada (dicabut, bukan dihapus)');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u)), '3', 'akses lain utuh (pembayaran lain, Admin, bonus kelas)');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(q), '1', 'pembayaran lain utuh');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, a, 'reguler'), 'bonus_kelas', 'subtes refund: tinggal bonus kelas (bukan berbayar)');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, c, 'reguler'), 'berbayar', 'subtes pembayaran lain tetap');
    PERFORM pg_temp.tg_cek((SELECT latihan_masa_bonus(u) IS NOT DISTINCT FROM masa_sebelum)::text, 'true', 'masa bonus tidak berubah');
    PERFORM pg_temp.tg_cek((SELECT concat_ws('/', status, jenis_refund, jumlah_dana::text, eksekusi_manual_diperlukan) FROM permintaan_refund WHERE id = rid),
                           'disetujui/kesalahan_kami/50000.00/f', 'permintaan tercatat');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'refund_disetujui' AND nilai_baru->>'permintaan_id' = rid::text), '1', 'log refund');
    -- idempoten
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'kesalahan_kami', 50000, NULL)->>'status', 'sudah_disetujui', 'setujui dua kali idempoten');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, false, NULL, NULL, 'batal')->>'status', 'sudah_diputuskan', 'tolak setelah setuju ditolak');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'refund_disetujui' AND nilai_baru->>'permintaan_id' = rid::text), '1', 'log tidak ganda');
    PERFORM pg_temp.tg_cek(refund_ajukan(p, u, 'lagi')->>'status', 'sudah_ada', 'sesudah disetujui, ajukan lagi = permintaan aktif yang sama');

    -- tandai selesai
    PERFORM pg_temp.tg_cek(refund_tandai_selesai(rid, u, 'curang')->>'status', 'bukan_admin', 'siswa tidak bisa menandai selesai');
    PERFORM pg_temp.tg_cek(refund_tandai_selesai(rid, adm, 'transfer BCA 15/12')->>'status', 'ok', 'tandai selesai');
    PERFORM pg_temp.tg_cek((SELECT concat_ws('/', status, transfer_selesai_pada IS NOT NULL, transfer_catatan) FROM permintaan_refund WHERE id = rid),
                           'selesai/t/transfer BCA 15/12', 'selesai tercatat');
    PERFORM pg_temp.tg_cek(refund_tandai_selesai(rid, adm, 'lagi')->>'status', 'sudah_selesai', 'selesai dua kali idempoten');
    PERFORM pg_temp.tg_cek(refund_ajukan(p, u, 'lagi')->>'status', 'sudah_selesai', 'sudah selesai tidak bisa diajukan lagi');

    -- tolak
    r := refund_ajukan(q, u, 'berubah pikiran'); rid := (r->>'permintaan_id')::uuid;
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, false, NULL, NULL, '  ')->>'status', 'alasan_wajib', 'tolak wajib alasan');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, false, NULL, NULL, 'bukan kesalahan kami')->>'status', 'ok', 'tolak');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, false, NULL, NULL, 'bukan kesalahan kami')->>'status', 'sudah_ditolak', 'tolak dua kali idempoten');
    PERFORM pg_temp.tg_cek((SELECT status FROM payments WHERE id = q)::text, 'berhasil', 'ditolak: pembayaran utuh');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(q), '1', 'ditolak: akses utuh');
    PERFORM pg_temp.tg_cek(refund_ajukan(q, u, 'ajukan ulang')->>'status', 'ok', 'setelah ditolak boleh diajukan ulang');

    -- kelas: HANYA status + penanda eksekusi manual
    SELECT p_user, p_enrollment INTO u2, e2 FROM pg_temp.tg_siswa_bonus();
    k := pg_temp.tp_bayar(u2, 'kelas', (SELECT kelas_id FROM enrollments WHERE id = e2), 'berhasil');
    j_sebelum := (SELECT to_jsonb(x) FROM enrollments x WHERE id = e2);
    masa_sebelum := latihan_masa_bonus(u2);
    n_sebelum := (SELECT count(*) FROM latihan_akses WHERE user_id = u2 AND dicabut_pada IS NULL);
    r := refund_ajukan(k, u2, 'kelas tidak cocok');
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'ajukan kelas');
    rid := (r->>'permintaan_id')::uuid;
    r := refund_putuskan(rid, adm, true, 'lainnya', 25000, 'sebagian');
    PERFORM pg_temp.tg_cek(r->>'status' || '/' || (r->>'eksekusi_manual_diperlukan'), 'ok/true', 'setujui kelas');
    PERFORM pg_temp.tg_cek((SELECT concat_ws('/', status, eksekusi_manual_diperlukan) FROM permintaan_refund WHERE id = rid), 'disetujui/t', 'penanda eksekusi manual');
    PERFORM pg_temp.tg_cek((SELECT to_jsonb(x) FROM enrollments x WHERE id = e2)::text, j_sebelum::text, 'enrollments tidak berubah');
    PERFORM pg_temp.tg_cek((SELECT status FROM payments WHERE id = k)::text, 'berhasil', 'pembayaran kelas tidak berubah');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u2 AND dicabut_pada IS NULL), n_sebelum::text, 'bonus tidak berubah');
    PERFORM pg_temp.tg_cek((latihan_masa_bonus(u2) IS NOT DISTINCT FROM masa_sebelum)::text, 'true', 'masa bonus tidak berubah');
    PERFORM pg_temp.tg_cek(refund_tandai_selesai(rid, adm, NULL)->>'status', 'ok', 'tandai selesai kelas');
    PERFORM pg_temp.tg_cek((SELECT to_jsonb(x) FROM enrollments x WHERE id = e2)::text, j_sebelum::text, 'enrollments tetap tidak berubah sesudah selesai');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P6: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P7 (g): fulfillment terlambat setelah refund =======================
DO $$
DECLARE adm UUID; u UUID; a UUID; b UUID; p UUID; r JSONB; rid UUID;
BEGIN
  -- skenario: P7 payment sudah refunded lalu fulfillment datang -> tidak ada akses, anomali lunas_setelah_refund
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin');
    a := pg_temp.tg_s('DRYRUN P7a'); b := pg_temp.tg_s('DRYRUN P7b');
    u := pg_temp.tg_akun('student');
    p := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'refunded', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    r := latihan_fulfill_pembayaran(p);
    PERFORM pg_temp.tg_cek(r->>'status', 'refunded', 'status refunded');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses WHERE payment_id = p), '0', 'tanpa akses');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p, 'lunas_setelah_refund'), '1', 'anomali lunas_setelah_refund');
    PERFORM latihan_fulfill_pembayaran(p);
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p, 'lunas_setelah_refund'), '1', 'anomali tidak ganda');

    -- Setelah alur refund resmi: akses dicabut, fulfillment ulang tidak menghidupkan lagi.
    u := pg_temp.tg_akun('student');
    p := pg_temp.tp_beli(u, pg_temp.tp_snap('pilihan', 'reguler', ARRAY[a, b]));
    rid := (refund_ajukan(p, u, 'salah')->>'permintaan_id')::uuid;
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'kesalahan_kami', 50000, NULL)->>'status', 'ok', 'setujui');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p), '0', 'akses dicabut');
    r := latihan_fulfill_pembayaran(p);
    PERFORM pg_temp.tg_cek(r->>'status', 'refunded', 'fulfillment terlambat: refunded');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p), '0', 'tidak hidup lagi');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, a, 'reguler'), NULL, 'tanpa akses di subtes');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p, 'lunas_setelah_refund'), '1', 'anomali tercatat');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P7: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P8 (h): tanpa batas mengalahkan berbatas =======================
DO $$
DECLARE adm UUID; u UUID; a UUID; p UUID; r JSONB;
BEGIN
  -- skenario: P8 akses Admin berbatas + akses bayar tanpa batas; sesudah yang berbatas habis, yang tanpa batas tetap berlaku
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin');
    a := pg_temp.tg_s('DRYRUN P8a');
    u := pg_temp.tg_akun('student');
    PERFORM pg_temp.tg_cek(latihan_beri_akses_admin(adm, u, a, 'reguler', now() + interval '2 days', 'uji')->>'status', 'ok', 'akses Admin berbatas');
    p := pg_temp.tp_beli(u, pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u) WHERE subtes_id = a), '2', 'keduanya berlaku');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u) WHERE sumber = 'bayar' AND berakhir_pada IS NULL), '1', 'akses bayar tanpa batas');
    UPDATE latihan_akses SET mulai_pada = now() - interval '10 days', berakhir_pada = now() - interval '1 day' WHERE user_id = u AND sumber = 'admin';
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u) WHERE subtes_id = a), '1', 'yang berbatas habis, satu berlaku');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, a, 'reguler'), 'berbayar', 'tanpa batas tetap berlaku');
    PERFORM pg_temp.tg_cek(akses_latihan_aktif(u, a, 'reguler')::text, 'true', 'akses aktif');
    -- Dicabut lewat refund: yang tanpa batas berhenti, tidak ada yang tersisa.
    PERFORM refund_putuskan((refund_ajukan(p, u, 'x')->>'permintaan_id')::uuid, adm, true, 'kesalahan_kami', 50000, NULL);
    PERFORM pg_temp.tg_cek(akses_latihan_aktif(u, a, 'reguler')::text, 'false', 'refund menghentikan akses tanpa batas');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P8: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P9 (i): promo atomik dan cakupan paket =======================
DO $$
DECLARE adm UUID; u1 UUID; u2 UUID; a UUID; kd UUID; kn UUID; kp UUID; pa UUID; pb UUID; pc UUID; pd UUID; prod1 UUID; prod2 UUID; r JSONB;
BEGIN
  -- skenario: P9 kuota 1 dua pembayaran -> satu terhitung, keduanya tetap dapat akses + anomali; idempoten; kelas lama identik; cakupan
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin');
    a := pg_temp.tg_s('DRYRUN P9a');
    u1 := pg_temp.tg_akun('student'); u2 := pg_temp.tg_akun('student');
    INSERT INTO kode_promo (kode, tipe_diskon, nilai_diskon, kuota_pemakaian, dibuat_oleh_id, berlaku_paket_latihan)
    VALUES ('DRYRUN-' || substr(gen_random_uuid()::text, 1, 8), (enum_range(NULL::promo_tipe_diskon))[1], 10, 1, adm, true) RETURNING id INTO kd;
    pa := pg_temp.tp_bayar(u1, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]), 45000, kd);
    pb := pg_temp.tp_bayar(u2, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]), 45000, kd);
    PERFORM pg_temp.tg_cek(pakai_kode_promo(kd, pa)->>'status', 'dihitung', 'pemakaian pertama dihitung');
    PERFORM pg_temp.tg_cek(pakai_kode_promo(kd, pb)->>'status', 'melebihi_batas', 'pemakaian kedua melebihi batas');
    PERFORM pg_temp.tg_cek((SELECT jumlah_terpakai::text FROM kode_promo WHERE id = kd), '1', 'hanya satu terhitung');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(pb, 'promo_melebihi_batas'), '1', 'anomali promo_melebihi_batas');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(pa, 'promo_melebihi_batas'), '0', 'pembayaran pertama tanpa anomali');
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(pa)->>'status', 'ok', 'akses pertama');
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(pb)->>'status', 'ok', 'akses kedua tetap diberikan');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(pb), '1', 'pembeli kedua mendapat akses');
    PERFORM pg_temp.tg_cek(pakai_kode_promo(kd, pa)->>'status', 'sudah_dihitung', 'idempoten per payment (dihitung)');
    PERFORM pg_temp.tg_cek(pakai_kode_promo(kd, pb)->>'status', 'sudah_dihitung', 'idempoten per payment (melebihi)');
    PERFORM pg_temp.tg_cek((SELECT jumlah_terpakai::text FROM kode_promo WHERE id = kd), '1', 'jumlah tetap 1');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM pemakaian_kode_promo WHERE kode_promo_id = kd), '2', 'dua catatan pemakaian');
    PERFORM pg_temp.tg_cek(pakai_kode_promo(NULL, pa)->>'status', 'tanpa_promo', 'tanpa promo');
    PERFORM pg_temp.tg_cek(pakai_kode_promo(kd, pg_temp.tp_bayar(u1, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a])))->>'status',
                           'input_tidak_valid', 'payment tanpa kode itu ditolak');
    PERFORM pg_temp.tg_cek(pakai_kode_promo(kd, pg_temp.tp_bayar(u1, 'paket_latihan', gen_random_uuid(), 'menunggu', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]), 45000, kd))->>'status',
                           'belum_lunas', 'belum lunas tidak menghitung');

    -- Kode kelas lama (tanpa batas, bukan untuk paket): perilaku sama dengan versi lama (jumlah_terpakai + 1 per pembayaran).
    INSERT INTO kode_promo (kode, tipe_diskon, nilai_diskon, kuota_pemakaian, dibuat_oleh_id)
    VALUES ('DRYRUN-' || substr(gen_random_uuid()::text, 1, 8), (enum_range(NULL::promo_tipe_diskon))[1], 10, NULL, adm) RETURNING id INTO kn;
    PERFORM pg_temp.tg_cek((SELECT berlaku_paket_latihan::text FROM kode_promo WHERE id = kn), 'false', 'kode lama: bawaan tidak berlaku untuk paket');
    pc := pg_temp.tp_bayar(u1, 'kelas', gen_random_uuid(), 'berhasil', NULL, 100000, kn);
    pd := pg_temp.tp_bayar(u2, 'kelas', gen_random_uuid(), 'berhasil', NULL, 100000, kn);
    PERFORM pg_temp.tg_cek(pakai_kode_promo(kn, pc)->>'status', 'dihitung', 'kelas: dihitung');
    PERFORM pg_temp.tg_cek(pakai_kode_promo(kn, pd)->>'status', 'dihitung', 'kelas: kuota NULL tak terbatas');
    PERFORM pg_temp.tg_cek((SELECT jumlah_terpakai::text FROM kode_promo WHERE id = kn), '2', 'kelas: jumlah_terpakai + 1 per pembayaran');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(pc, 'promo_melebihi_batas') || pg_temp.tp_anomali(pd, 'promo_melebihi_batas'), '00', 'kelas: tanpa anomali');

    -- Cakupan paket.
    prod1 := pg_temp.tp_produk(adm, 'P9 satu', 'subtes', a);
    prod2 := pg_temp.tp_produk(adm, 'P9 dua', 'subtes', pg_temp.tg_s('DRYRUN P9b'));
    PERFORM pg_temp.tg_cek(latihan_promo_berlaku(kn, prod1)::text, 'false', 'kode lama tidak berlaku untuk paket');
    PERFORM pg_temp.tg_cek(latihan_promo_berlaku(kd, prod1)::text, 'true', 'berlaku_paket_latihan tanpa baris = semua paket (1)');
    PERFORM pg_temp.tg_cek(latihan_promo_berlaku(kd, prod2)::text, 'true', 'berlaku_paket_latihan tanpa baris = semua paket (2)');
    INSERT INTO kode_promo_paket_produk (kode_promo_id, produk_id) VALUES (kd, prod1);
    PERFORM pg_temp.tg_cek(latihan_promo_berlaku(kd, prod1)::text, 'true', 'dengan baris: produk itu berlaku');
    PERFORM pg_temp.tg_cek(latihan_promo_berlaku(kd, prod2)::text, 'false', 'dengan baris: produk lain tidak');
    UPDATE kode_promo SET berlaku_paket_latihan = false WHERE id = kd;
    PERFORM pg_temp.tg_cek(latihan_promo_berlaku(kd, prod1)::text, 'false', 'bendera mati menutup walau ada baris');
    PERFORM pg_temp.tg_cek(latihan_promo_berlaku(gen_random_uuid(), prod1)::text, 'false', 'kode tak dikenal tidak berlaku');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P9: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P10 (j): hak eksekusi dan RLS =======================
DO $$
DECLARE v_buruk TEXT; v_n INT;
BEGIN
  -- skenario: P10 semua fungsi baru/berubah: anon & authenticated tidak boleh EXECUTE, service_role boleh; tabel baru RLS aktif
  BEGIN
    PERFORM pg_temp.tg1_netral();
    SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_buruk
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN (
        'catat_pembayaran_anomali', 'pembayaran_anomali_selesai', 'pakai_kode_promo', 'latihan_promo_berlaku',
        'latihan_fulfill_pembayaran', 'refund_ajukan', 'refund_putuskan', 'refund_tandai_selesai',
        'latihan_hapus_produk', 'enrollment_aktifkan_ulang', 'latihan_sambungan', 'latihan_akhir_bonus',
        'latihan_akhir_bonus_asli', 'latihan_anonimkan_akun')
      AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
           OR NOT has_function_privilege('service_role', p.oid, 'EXECUTE'));
    PERFORM pg_temp.tg_cek(v_buruk, NULL, 'anon/authenticated tidak boleh EXECUTE; service_role harus boleh');
    SELECT count(*) INTO v_n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN (
        'catat_pembayaran_anomali', 'pembayaran_anomali_selesai', 'pakai_kode_promo', 'latihan_promo_berlaku',
        'latihan_fulfill_pembayaran', 'refund_ajukan', 'refund_putuskan', 'refund_tandai_selesai', 'enrollment_aktifkan_ulang');
    PERFORM pg_temp.tg_cek(v_n::text, '9', 'sembilan fungsi baru ada, masing-masing satu versi');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                            WHERE n.nspname = 'public' AND p.proname IN (
                                'latihan_hapus_produk', 'latihan_sambungan', 'latihan_akhir_bonus', 'latihan_akhir_bonus_asli', 'latihan_anonimkan_akun')), '5',
                           'fungsi yang diganti tetap satu versi');
    PERFORM pg_temp.tg_cek((SELECT string_agg(c.relname, ',') FROM pg_class c WHERE c.relname IN (
        'permintaan_refund', 'pembayaran_anomali', 'pemakaian_kode_promo', 'kode_promo_paket_produk') AND NOT c.relrowsecurity), NULL, 'RLS aktif di tabel baru');
    PERFORM pg_temp.tg_cek((SELECT string_agg(t, ',') FROM unnest(ARRAY['permintaan_refund', 'pembayaran_anomali', 'pemakaian_kode_promo', 'kode_promo_paket_produk']) t
                            WHERE has_table_privilege('anon', t, 'SELECT') OR has_table_privilege('authenticated', t, 'SELECT')
                               OR has_table_privilege('anon', t, 'INSERT') OR has_table_privilege('authenticated', t, 'INSERT')
                               OR has_table_privilege('anon', t, 'UPDATE') OR has_table_privilege('authenticated', t, 'UPDATE')), NULL,
                           'anon/authenticated tidak punya hak tabel');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P10: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P11 (k): 'lainnya' lama dan 'paket_latihan' pada cek "pernah dipakai" =======================
DO $$
DECLARE adm UUID; u UUID; a UUID; p_lama UUID; p_baru UUID; p_kosong UUID;
BEGIN
  -- skenario: P11 produk yang pernah dipakai pembayaran 'lainnya' (item_id = produk) ATAU 'paket_latihan' diarsipkan, bukan dihapus
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin'); u := pg_temp.tg_akun('student');
    a := pg_temp.tg_s('DRYRUN P11a');
    p_lama := pg_temp.tp_produk(adm, 'P11 lama', 'subtes', a);
    p_baru := pg_temp.tp_produk(adm, 'P11 baru', 'pilihan', NULL, ARRAY[a, pg_temp.tg_s('DRYRUN P11b')]);
    p_kosong := pg_temp.tp_produk(adm, 'P11 kosong', 'pilihan', NULL, ARRAY[a, pg_temp.tg_s('DRYRUN P11c')]);
    PERFORM pg_temp.tp_bayar(u, 'lainnya', p_lama, 'berhasil');
    PERFORM pg_temp.tp_bayar(u, 'paket_latihan', p_baru, 'menunggu', pg_temp.tp_snap('pilihan', 'reguler', ARRAY[a], p_baru));
    PERFORM pg_temp.tg_cek(latihan_hapus_produk(adm, p_lama)->>'hasil', 'diarsipkan', 'baris lama (lainnya) tetap dikenali');
    PERFORM pg_temp.tg_cek(latihan_hapus_produk(adm, p_baru)->>'hasil', 'diarsipkan', 'paket_latihan dikenali');
    PERFORM pg_temp.tg_cek(latihan_hapus_produk(adm, p_kosong)->>'hasil', 'dihapus', 'tanpa pemakaian: dihapus');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P11: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P12 (l): beli ulang kelas setelah refund =======================
-- Meniru kode webhook: enrollment_aktifkan_ulang(...) lalu upsert status 'lunas'.
CREATE FUNCTION pg_temp.tp_beli_ulang(p_user UUID, p_enrollment UUID, p_lunas_hari_lalu INT DEFAULT 0, p_pakai_perbaikan BOOLEAN DEFAULT true)
RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_kelas UUID; v_pay UUID;
BEGIN
    SELECT kelas_id INTO v_kelas FROM enrollments WHERE id = p_enrollment;
    v_pay := pg_temp.tp_bayar(p_user, 'kelas', v_kelas, 'berhasil');
    UPDATE payments SET tanggal_lunas = now() - make_interval(days => p_lunas_hari_lalu) WHERE id = v_pay;
    IF p_pakai_perbaikan THEN
        PERFORM pg_temp.tg_cek(enrollment_aktifkan_ulang(p_user, v_kelas, v_pay)->>'status', 'ok', 'aktifkan ulang');
    END IF;
    INSERT INTO enrollments (user_id, kelas_id, status_pembayaran) VALUES (p_user, v_kelas, 'lunas')
    ON CONFLICT (user_id, kelas_id) DO UPDATE SET status_pembayaran = 'lunas';
    RETURN v_pay;
END $$;

DO $$
DECLARE adm UUID; s UUID; u UUID; e UUID; p2 UUID; v_awal TIMESTAMPTZ;
BEGIN
  -- skenario: P12 beli-pakai 30 soal-refund-beli ulang: aktif di kueri dashboard, sisa kuota tetap 0, batas 120 hari dari pendaftaran asli
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin');
    s := pg_temp.tg_ss(adm, 'DRYRUN P12', 20);
    SELECT p_user, p_enrollment INTO u, e FROM pg_temp.tg_siswa_bonus();
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM latihan_mulai('siswa', u, s, 5, 7); PERFORM pg_temp.tg_selesai(u);
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '0', '30 soal terpakai');
    UPDATE latihan_akses SET mulai_pada = now() - interval '40 days' WHERE enrollment_id = e;
    UPDATE latihan_sesi SET dibuat_pada = now() - interval '39 days', selesai_pada = now() - interval '39 days' WHERE pemilik_id = u;
    PERFORM pg_temp.tg_atur(e, 40, 38, 'refund');
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, tanggal_lunas)
    SELECT u, 'kelas', kelas_id, 10000, 10000, 'refunded', now() - interval '40 days' FROM enrollments WHERE id = e;
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, NULL, 'setelah refund: bonus tidak berlaku (refund mencabut bonus)');
    v_awal := (SELECT tanggal_daftar FROM enrollments WHERE id = e);

    p2 := pg_temp.tp_beli_ulang(u, e);
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM enrollments WHERE id = e AND status_pembayaran = 'lunas' AND tanggal_keluar IS NULL AND alasan_keluar IS NULL),
                           '1', 'kueri dashboard mentor/progres: pendaftaran aktif lagi');
    PERFORM pg_temp.tg_cek((SELECT (tanggal_daftar > now() - interval '1 minute')::text FROM enrollments WHERE id = e), 'true', 'tanggal_daftar = sekarang');
    PERFORM pg_temp.tg_cek((SELECT (tanggal_daftar_awal = v_awal)::text FROM enrollments WHERE id = e), 'true', 'tanggal daftar asli tersimpan');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'enrollment_aktif_ulang' AND nilai_lama->>'enrollment_id' = e::text), '1', 'jejak di log');
    PERFORM pg_temp.tg_cek(latihan_bonus_sisa(u, s)::text, '0', 'beli ulang: sisa kuota TETAP 0');
    PERFORM pg_temp.tg_cek(latihan_mulai('siswa', u, s, 5, 0)->>'status', 'kuota_bonus_habis', 'beli ulang: tidak ada sesi bonus baru');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses WHERE user_id = u AND sumber = 'bonus_kelas'), '1', 'tetap satu baris bonus');

    -- Panggilan ulang / pembayaran lama yang terlambat tidak mengubah apa pun.
    PERFORM pg_temp.tg_cek(enrollment_aktifkan_ulang(u, (SELECT kelas_id FROM enrollments WHERE id = e), p2)->>'status', 'tidak_perlu', 'diulang: tidak perlu');
    PERFORM pg_temp.tg_cek((SELECT (tanggal_daftar_awal = v_awal)::text FROM enrollments WHERE id = e), 'true', 'tanggal asli tidak ditimpa');

    -- Batas keras 120 hari tetap dihitung dari pendaftaran PERTAMA: bonus yang sudah lewat 120 hari tidak hidup lagi karena beli ulang.
    SELECT p_user, p_enrollment INTO u, e FROM pg_temp.tg_siswa_bonus();
    UPDATE latihan_akses SET mulai_pada = now() - interval '125 days' WHERE enrollment_id = e;
    PERFORM pg_temp.tg_atur(e, 125, 123, 'refund');
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, tanggal_lunas)
    SELECT u, 'kelas', kelas_id, 10000, 10000, 'refunded', now() - interval '125 days' FROM enrollments WHERE id = e;
    PERFORM pg_temp.tp_beli_ulang(u, e);
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM enrollments WHERE id = e AND tanggal_keluar IS NULL AND alasan_keluar IS NULL), '1', '120 hari: aktif');
    PERFORM pg_temp.tg_cek((SELECT (latihan_akhir_bonus(e) <= now())::text), 'true', '120 hari: batas keras dari pendaftaran asli (bukan dari beli ulang)');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM latihan_akses_berlaku(u) WHERE sumber = 'bonus_kelas'), '0', '120 hari: bonus tidak berlaku lagi');

    -- Pembayaran LAMA yang diproses terlambat (lunas sebelum keluar) tidak menghidupkan pendaftaran yang sudah di-refund.
    SELECT p_user, p_enrollment INTO u, e FROM pg_temp.tg_siswa_bonus();
    PERFORM pg_temp.tg_atur(e, 20, 5, 'refund');
    p2 := pg_temp.tp_bayar(u, 'kelas', (SELECT kelas_id FROM enrollments WHERE id = e), 'berhasil');
    UPDATE payments SET tanggal_lunas = now() - interval '20 days' WHERE id = p2;
    PERFORM pg_temp.tg_cek(enrollment_aktifkan_ulang(u, (SELECT kelas_id FROM enrollments WHERE id = e), p2)->>'status', 'tidak_perlu', 'pembayaran lama terlambat: tidak menghidupkan');
    PERFORM pg_temp.tg_cek((SELECT alasan_keluar FROM enrollments WHERE id = e), 'refund', 'masih keluar karena refund');
    -- Keluar dengan alasan lain dan pendaftaran baru tanpa riwayat tidak disentuh.
    PERFORM pg_temp.tg_atur(e, 20, 5, 'pindah_kelas');
    p2 := pg_temp.tp_bayar(u, 'kelas', (SELECT kelas_id FROM enrollments WHERE id = e), 'berhasil');
    PERFORM pg_temp.tg_cek(enrollment_aktifkan_ulang(u, (SELECT kelas_id FROM enrollments WHERE id = e), p2)->>'status', 'tidak_perlu', 'alasan lain tidak disentuh');
    PERFORM pg_temp.tg_cek(enrollment_aktifkan_ulang(u, gen_random_uuid(), p2)->>'status', 'tidak_perlu', 'tanpa pendaftaran: tidak perlu');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P12: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P13: anomali idempoten/selesai, privasi hapus akun =======================
DO $$
DECLARE adm UUID; u UUID; a UUID; p UUID; r JSONB; rid UUID; id1 UUID;
BEGIN
  -- skenario: P13 catat anomali idempoten per (payment, jenis) selagi terbuka; selesai admin; hapus akun menganonimkan refund dan log
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin'); u := pg_temp.tg_akun('student');
    a := pg_temp.tg_s('DRYRUN P13a');
    p := pg_temp.tp_beli(u, pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    r := catat_pembayaran_anomali(p, 'nominal_beda', 'tagihan 50000 vs 40000');
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'anomali tercatat');
    id1 := (r->>'anomali_id')::uuid;
    PERFORM pg_temp.tg_cek(catat_pembayaran_anomali(p, 'nominal_beda', 'lagi')->>'status', 'sudah_ada', 'idempoten per (payment, jenis)');
    PERFORM pg_temp.tg_cek((SELECT count(*)::text FROM pembayaran_anomali WHERE payment_id = p), '1', 'satu baris terbuka');
    PERFORM pg_temp.tg_cek(catat_pembayaran_anomali(p, 'lunas_setelah_gagal', NULL)->>'status', 'ok', 'jenis lain terpisah');
    PERFORM pg_temp.tg_cek(catat_pembayaran_anomali(p, 'ngawur', NULL)->>'status', 'input_tidak_valid', 'jenis tak dikenal');
    PERFORM pg_temp.tg_cek(catat_pembayaran_anomali(gen_random_uuid(), 'lainnya', NULL)->>'status', 'tidak_ditemukan', 'payment tak ada');
    PERFORM pg_temp.tg_cek(pembayaran_anomali_selesai(id1, u, 'curang')->>'status', 'bukan_admin', 'siswa tidak bisa menyelesaikan');
    PERFORM pg_temp.tg_cek(pembayaran_anomali_selesai(id1, adm, 'dicek manual, nama Budi')->>'status', 'ok', 'Admin menyelesaikan');
    PERFORM pg_temp.tg_cek(pembayaran_anomali_selesai(id1, adm, 'lagi')->>'status', 'sudah_selesai', 'selesai dua kali idempoten');
    PERFORM pg_temp.tg_cek(catat_pembayaran_anomali(p, 'nominal_beda', 'muncul lagi')->>'status', 'ok', 'sesudah selesai, kejadian baru dicatat lagi');

    -- hapus akun
    rid := (refund_ajukan(p, u, 'rahasia: saya Budi')->>'permintaan_id')::uuid;
    PERFORM refund_putuskan(rid, adm, true, 'kesalahan_kami', 50000, 'transfer ke rekening Budi');
    PERFORM refund_tandai_selesai(rid, adm, 'transfer BCA Budi');
    PERFORM pg_temp.tg_cek((SELECT (nilai_baru->>'alasan') FROM log_paket_latihan WHERE aksi = 'refund_disetujui' AND nilai_baru->>'permintaan_id' = rid::text),
                           'transfer ke rekening Budi', 'log memuat alasan sebelum anonimisasi');
    PERFORM latihan_anonimkan_akun(u);
    PERFORM pg_temp.tg_cek((SELECT concat_ws('|', alasan_siswa, alasan_admin, transfer_catatan) FROM permintaan_refund WHERE id = rid),
                           '[dianonimkan]|[dianonimkan]|[dianonimkan]', 'refund dianonimkan');
    PERFORM pg_temp.tg_cek((SELECT catatan_selesai FROM pembayaran_anomali WHERE id = id1), '[dianonimkan]', 'catatan selesai anomali dianonimkan');
    PERFORM pg_temp.tg_cek((SELECT (nilai_baru->>'user_id' IS NULL)::text || '/' || (nilai_baru->>'alasan') FROM log_paket_latihan
                            WHERE aksi = 'refund_disetujui' AND nilai_baru->>'permintaan_id' = rid::text), 'true/[dianonimkan]', 'log refund dianonimkan');
    PERFORM pg_temp.tg_cek((SELECT (nilai_baru->>'user_id' IS NULL)::text FROM log_paket_latihan WHERE aksi = 'beri_akses_bayar' AND nilai_baru->>'payment_id' = p::text),
                           'true', 'log akses bayar dianonimkan');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P13: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- Pembantu: ajukan lalu setujui refund; mengembalikan hasil refund_putuskan.
CREATE FUNCTION pg_temp.tp_refund(p_adm UUID, p_user UUID, p_payment UUID, p_dana NUMERIC DEFAULT 100) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE r JSONB;
BEGIN
    r := refund_ajukan(p_payment, p_user, 'uji');
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'ajukan refund uji');
    RETURN refund_putuskan((r->>'permintaan_id')::uuid, p_adm, true, 'lainnya', p_dana, 'uji');
END $$;

-- ======================= P14: bayar ganda lalu refund pembayaran PERTAMA -> akses terjaga lewat pembayaran kedua =======================
DO $$
DECLARE adm UUID; u UUID; a UUID; p1 UUID; p2 UUID; r JSONB;
BEGIN
  -- skenario: P14 refund pembayaran pertama menghidupkan pembayaran kedua (anomali bayar_ganda ditutup sistem); refund kedua mencabut akses
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin'); u := pg_temp.tg_akun('student'); a := pg_temp.tg_s('DRYRUN P14a');
    p1 := pg_temp.tp_beli(u, pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    p2 := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    r := latihan_fulfill_pembayaran(p2);
    PERFORM pg_temp.tg_cek(r->>'dilewati', '1', 'pembayaran kedua dilewati (bayar ganda)');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p2), '0', 'pembayaran kedua belum punya akses');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p2, 'bayar_ganda'), '1', 'anomali bayar_ganda terbuka');

    r := pg_temp.tp_refund(adm, u, p1);
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'refund pertama disetujui');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p1), '0', 'akses pembayaran pertama dicabut');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p2), '1', 'akses terjaga lewat pembayaran kedua');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, a, 'reguler'), 'berbayar', 'siswa tetap punya akses berbayar');
    PERFORM pg_temp.tg_cek(jsonb_array_length(r->'payment_dihidupkan_ulang')::text, '1', 'hasil memuat pembayaran yang dihidupkan');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p2, 'bayar_ganda'), '0', 'anomali bayar_ganda ditutup');
    PERFORM pg_temp.tg_cek((SELECT (selesai_oleh IS NULL)::text || '/' || (selesai_pada IS NOT NULL)::text FROM pembayaran_anomali
                            WHERE payment_id = p2 AND jenis = 'bayar_ganda'), 'true/true', 'ditutup oleh sistem (selesai_oleh NULL)');
    PERFORM pg_temp.tg_cek((SELECT status::text FROM payments WHERE id = p2), 'berhasil', 'pembayaran kedua tetap berhasil');

    r := pg_temp.tp_refund(adm, u, p2);
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'refund kedua disetujui');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p2), '0', 'refund kedua mencabut akses');
    PERFORM pg_temp.tg_cek(latihan_sumber_akses(u, a, 'reguler'), NULL, 'tidak ada akses berbayar tersisa');
    PERFORM pg_temp.tg_cek(jsonb_array_length(r->'payment_dihidupkan_ulang')::text, '0', 'tidak ada yang dihidupkan lagi');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P14: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P15: pembayaran kedua dengan permintaan refund aktif / user lain / sudah refunded tidak dihidupkan =======================
DO $$
DECLARE adm UUID; u UUID; v UUID; a UUID; p1 UUID; p2 UUID; q1 UUID; q2 UUID; r JSONB; s1 UUID; s2 UUID;
BEGIN
  -- skenario: P15 pembayaran kedua dengan permintaan refund aktif tidak dihidupkan; akun lain dan pembayaran refunded tidak tersentuh
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin'); u := pg_temp.tg_akun('student'); v := pg_temp.tg_akun('student'); a := pg_temp.tg_s('DRYRUN P15a');
    p1 := pg_temp.tp_beli(u, pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    p2 := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    PERFORM latihan_fulfill_pembayaran(p2);
    PERFORM pg_temp.tg_cek(refund_ajukan(p2, u, 'saya minta refund yang kedua')->>'status', 'ok', 'permintaan refund aktif untuk pembayaran kedua');
    -- akun lain dengan bayar ganda sendiri
    q1 := pg_temp.tp_beli(v, pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    q2 := pg_temp.tp_bayar(v, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    PERFORM latihan_fulfill_pembayaran(q2);

    r := pg_temp.tp_refund(adm, u, p1);
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'refund pertama disetujui');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(p2), '0', 'pembayaran kedua dengan permintaan refund aktif TIDAK dihidupkan');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p2, 'bayar_ganda'), '1', 'anomalinya tetap terbuka');
    PERFORM pg_temp.tg_cek(jsonb_array_length(r->'payment_dihidupkan_ulang')::text, '0', 'tidak ada yang dihidupkan');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(q2), '0', 'akun lain tidak tersentuh');
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(q1), '1', 'akses akun lain utuh');

    -- permintaan kedua ditolak: pembayaran kedua tetap tanpa akses sampai ada refund pertama berikutnya; pembayaran 'refunded' tidak dihidupkan
    s1 := pg_temp.tp_beli(v, pg_temp.tp_snap('subtes', 'hots', ARRAY[a]));
    s2 := pg_temp.tp_bayar(v, 'paket_latihan', gen_random_uuid(), 'berhasil', pg_temp.tp_snap('subtes', 'hots', ARRAY[a]));
    PERFORM latihan_fulfill_pembayaran(s2);
    UPDATE payments SET status = 'refunded' WHERE id = s2;
    r := pg_temp.tp_refund(adm, v, s1);
    PERFORM pg_temp.tg_cek(pg_temp.tp_n(s2), '0', 'pembayaran refunded tidak dihidupkan');
    PERFORM pg_temp.tg_cek(jsonb_array_length(r->'payment_dihidupkan_ulang')::text, '0', 'refunded tidak dihitung');

    -- refund KELAS tidak menjalankan fulfillment apa pun
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P15: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P16: jumlah dana refund minimal 1 (setelah pembulatan) =======================
DO $$
DECLARE adm UUID; u UUID; a UUID; p UUID; r JSONB; rid UUID;
BEGIN
  -- skenario: P16 jumlah_dana di bawah 1 setelah pembulatan 2 desimal ditolak dengan status jelas, bukan galat CHECK
  BEGIN
    PERFORM pg_temp.tg1_netral();
    adm := pg_temp.tg_akun('admin'); u := pg_temp.tg_akun('student'); a := pg_temp.tg_s('DRYRUN P16a');
    p := pg_temp.tp_beli(u, pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]));
    r := refund_ajukan(p, u, 'uji'); rid := (r->>'permintaan_id')::uuid;
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'lainnya', 0.001, 'x')->>'status', 'jumlah_tidak_valid', '0,001 ditolak');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'lainnya', 0.994, 'x')->>'status', 'jumlah_tidak_valid', '0,994 -> 0,99 ditolak');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'lainnya', 0, 'x')->>'status', 'jumlah_tidak_valid', '0 ditolak');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'lainnya', -5, 'x')->>'status', 'jumlah_tidak_valid', 'negatif ditolak');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'lainnya', 'NaN'::numeric, 'x')->>'status', 'jumlah_tidak_valid', 'NaN ditolak');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'lainnya', 50000.004, 'x')->>'status', 'ok', '50000,004 -> 50000,00 = jumlah bayar: boleh');
    PERFORM pg_temp.tg_cek((SELECT status::text FROM payments WHERE id = p), 'refunded', 'yang valid berlaku');

    p := pg_temp.tp_beli(u, pg_temp.tp_snap('subtes', 'hots', ARRAY[a]));
    rid := (refund_ajukan(p, u, 'uji')->>'permintaan_id')::uuid;
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'lainnya', 50000.01, 'x')->>'status', 'jumlah_tidak_valid', 'di atas jumlah bayar ditolak');
    PERFORM pg_temp.tg_cek((SELECT status::text || '/' || pg_temp.tp_n(p) FROM payments WHERE id = p), 'berhasil/1', 'penolakan tidak mengubah payment/akses');
    PERFORM pg_temp.tg_cek(refund_putuskan(rid, adm, true, 'lainnya', 1234.567, 'x')->>'status', 'ok', 'pecahan dibulatkan lalu disetujui');
    PERFORM pg_temp.tg_cek((SELECT jumlah_dana::text FROM permintaan_refund WHERE id = rid), '1234.57', 'jumlah tersimpan dibulatkan 2 desimal');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P16: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= P17: anomali yang teratasi ditutup sistem; yang butuh keputusan manusia tidak =======================
DO $$
DECLARE u UUID; a UUID; p UUID; q UUID; r JSONB;
BEGIN
  -- skenario: P17 fulfillment_gagal tertutup otomatis setelah fulfillment berhasil; bayar_ganda tetap terbuka; nominal_beda hanya ditutup bila payment berhasil
  BEGIN
    PERFORM pg_temp.tg1_netral();
    u := pg_temp.tg_akun('student'); a := pg_temp.tg_s('DRYRUN P17a');
    p := pg_temp.tp_bayar(u, 'paket_latihan', gen_random_uuid(), 'berhasil', '{"cakupan": "subtes", "tingkat": "reguler"}'::jsonb);
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'status', 'snapshot_tidak_valid', 'snapshot rusak');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p, 'fulfillment_gagal'), '1', 'anomali fulfillment_gagal terbuka');
    PERFORM catat_pembayaran_anomali(p, 'bayar_ganda', 'dicatat manual untuk uji');
    PERFORM catat_pembayaran_anomali(p, 'promo_melebihi_batas', 'uji');
    PERFORM catat_pembayaran_anomali(p, 'lunas_setelah_refund', 'uji');

    UPDATE payments SET item_snapshot = pg_temp.tp_snap('subtes', 'reguler', ARRAY[a]) WHERE id = p;
    r := latihan_fulfill_pembayaran(p);
    PERFORM pg_temp.tg_cek(r->>'status', 'ok', 'fulfillment ulang berhasil');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p, 'fulfillment_gagal'), '0', 'fulfillment_gagal ditutup');
    PERFORM pg_temp.tg_cek((SELECT (selesai_oleh IS NULL)::text || '/' || (selesai_pada IS NOT NULL)::text FROM pembayaran_anomali
                            WHERE payment_id = p AND jenis = 'fulfillment_gagal'), 'true/true', 'ditutup sistem');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p, 'bayar_ganda') || pg_temp.tp_anomali(p, 'promo_melebihi_batas') || pg_temp.tp_anomali(p, 'lunas_setelah_refund'),
                           '111', 'jenis yang butuh keputusan manusia tidak ditutup');
    PERFORM pg_temp.tg_cek(latihan_fulfill_pembayaran(p)->>'status', 'ok', 'fulfillment ketiga idempoten');
    PERFORM pg_temp.tg_cek(pg_temp.tp_anomali(p, 'bayar_ganda'), '1', 'bayar_ganda tetap terbuka');

    -- pembantu: hanya dua jenis, hanya payment berhasil
    PERFORM pg_temp.tg_cek(tutup_anomali_otomatis(p, 'bayar_ganda')->>'status', 'input_tidak_valid', 'bayar_ganda ditolak pembantu');
    PERFORM pg_temp.tg_cek(tutup_anomali_otomatis(p, 'lunas_setelah_refund')->>'status', 'input_tidak_valid', 'lunas_setelah_refund ditolak pembantu');
    PERFORM pg_temp.tg_cek(tutup_anomali_otomatis(NULL, 'nominal_beda')->>'status', 'input_tidak_valid', 'payment kosong');
    q := pg_temp.tp_bayar(u, 'kelas', gen_random_uuid(), 'menunggu');
    PERFORM catat_pembayaran_anomali(q, 'nominal_beda', 'uji');
    PERFORM pg_temp.tg_cek(tutup_anomali_otomatis(q, 'nominal_beda')->>'ditutup', '0', 'nominal_beda belum ditutup selagi payment menunggu');
    UPDATE payments SET status = 'berhasil' WHERE id = q;
    PERFORM pg_temp.tg_cek(tutup_anomali_otomatis(q, 'nominal_beda')->>'ditutup', '1', 'nominal_beda ditutup saat payment berhasil');
    PERFORM pg_temp.tg_cek(tutup_anomali_otomatis(q, 'nominal_beda')->>'ditutup', '0', 'idempoten');
    RAISE NOTICE 'PAKET 3B1 DRY-RUN [v7] P17: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;
