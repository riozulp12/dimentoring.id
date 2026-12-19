-- Skenario uji DRY-RUN untuk db/add_latihan_3b2.sql (penagihan Paket Latihan: siapkan tagihan, gagalkan tagihan, tautan gateway, harga + promo,
-- pengaturan penjualan, cakupan promo). Aman di database berisi data asli: akun, subtes, produk, promo, dan pembayaran tiruan dibuat di dalam
-- sub-transaksi yang SELALU dibatalkan. Berdiri sendiri (fungsi bantu berawalan tq_).
--
-- Jalankan SESUDAH db/add_latihan_3b1_enum.sql, db/add_latihan_3b1.sql, dan migrasi baru, DAN SESUDAH test_latihan_3b1_DRYRUN.sql (tetap lulus).
-- Tanpa migrasi baru, SETIAP skenario Q1-Q19 harus GAGAL (itulah buktinya skenario ini bermakna).
--
-- Peta skenario:  Q1  sukses satuan / pilihan / semua (baris payments, snapshot lengkap, fulfillment menerima snapshot)
--                 Q2  produk tidak ada / nonaktif / diarsipkan / harga kosong
--                 Q3  jendela jual (belum mulai, sudah lewat, tepat hari ini)
--                 Q4  Penjualan aktif mati: siswa ditolak, admin lolos, non-admin dengan p_admin_uji=true tetap ditolak
--                 Q5  sudah_punya (satuan, pilihan, 'semua'; tingkat lain, bonus/admin/refunded tidak menghalangi)
--                 Q6  tagihan_menunggu idempoten (sama persis, tautan, kedaluwarsa, produk lain bebas)
--                 Q7  batas maks_tagihan_menunggu
--                 Q8  promo: sah (persen/nominal), tidak berlaku, tidak valid, nonaktif, jadwal, kuota, huruf kecil
--                 Q9  harga di bawah minimum (dengan/tanpa promo, minimum bisa diubah)
--                 Q10 snapshot memuat nama_paket dan tetap dipakai walau produk diganti nama/diarsipkan
--                 Q11 latihan_gagalkan_tagihan idempoten, tidak menyentuh berhasil/refunded/kelas
--                 Q12 latihan_catat_tagihan_gateway + tagihan yatim digagalkan otomatis
--                 Q13 latihan_simpan_pengaturan_bayar (admin, validasi, log) + metode_dibatasi
--                 Q14 latihan_atur_promo_paket
--                 Q15 EXECUTE anon/authenticated tertutup, kunci advisory dipegang, pratinjau tanpa efek samping
--                 Q16 persetujuan wajib (tanpa versi = tidak ada tagihan), snapshot memuat persetujuan, fulfillment tetap membaca snapshot
--                 Q17 pratinjau/hitung harga hanya untuk produk yang sedang dijual (nonaktif, arsip, di luar jendela = tidak ada)
--                 Q18 cakupan promo tidak melebar ke semua paket saat produk terakhirnya dihapus
--                 Q19 tagihan_menunggu memuat jumlah lama dan penanda kode_diabaikan
-- Harapan: satu NOTICE "PAKET 3B2 DRY-RUN [v2] <kode>: LULUS" per skenario; yang gagal menghentikan skrip.

CREATE FUNCTION pg_temp.tq_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL [v2]: % — diharapkan %, dapat %', p_pesan, coalesce(p_harap, '<NULL>'), coalesce(p_dapat, '<NULL>');
    END IF;
END $$;

CREATE FUNCTION pg_temp.tq_akun(p_peran TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO users (nama, email, password_hash)
    VALUES ('DRYRUN 3b2', 'dryrun-3b2-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', 'x') RETURNING id INTO v;
    EXECUTE format('INSERT INTO user_roles (user_id, role_type, status) VALUES (%L, %L, %L)', v, p_peran, 'active');
    RETURN v;
END $$;

CREATE FUNCTION pg_temp.tq_s(p_nama TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    EXECUTE format('INSERT INTO subtes (nama, kategori) VALUES (%L, %L) RETURNING id', p_nama, 'tps') INTO v;
    RETURN v;
END $$;

-- Produk aktif tiruan. p_ids: subtes untuk 'pilihan' (untuk 'subtes' = elemen pertama).
CREATE FUNCTION pg_temp.tq_produk(p_nama TEXT, p_cakupan TEXT, p_ids UUID[], p_harga INT DEFAULT 100000, p_tingkat TEXT DEFAULT 'reguler',
                                  p_aktif BOOLEAN DEFAULT true) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, aktif)
    VALUES (p_nama, p_cakupan, CASE WHEN p_cakupan = 'subtes' THEN p_ids[1] END, p_tingkat, p_harga, p_aktif) RETURNING id INTO v;
    IF p_cakupan = 'pilihan' THEN
        INSERT INTO paket_latihan_produk_subtes (produk_id, subtes_id) SELECT v, x FROM unnest(p_ids) AS x;
    END IF;
    RETURN v;
END $$;

CREATE FUNCTION pg_temp.tq_jual(p_aktif BOOLEAN) RETURNS VOID LANGUAGE sql AS $$
    UPDATE pengaturan_latihan SET penjualan_aktif = p_aktif WHERE satu;
$$;

CREATE FUNCTION pg_temp.tq_st(r JSONB) RETURNS TEXT LANGUAGE sql AS $$ SELECT r->>'status' $$;

-- Tagihan siswa (penjualan sudah dinyalakan oleh pemanggil).
CREATE FUNCTION pg_temp.tq_tagih(p_user UUID, p_produk UUID, p_kode TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE sql AS $$
    SELECT latihan_siapkan_tagihan(p_user, p_produk, p_kode, false, 'pl-v1');
$$;

-- Tagihan -> dilunasi (seolah webhook) -> fulfillment. Mengembalikan payment_id.
CREATE FUNCTION pg_temp.tq_beli(p_user UUID, p_produk UUID) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE r JSONB; v UUID;
BEGIN
    r := pg_temp.tq_tagih(p_user, p_produk);
    PERFORM pg_temp.tq_cek(r->>'status', 'ok', 'tagihan untuk beli');
    v := (r->>'payment_id')::uuid;
    UPDATE payments SET status = 'berhasil', tanggal_lunas = clock_timestamp() WHERE id = v;
    PERFORM pg_temp.tq_cek(latihan_fulfill_pembayaran(v)->>'status', 'ok', 'fulfillment beli');
    RETURN v;
END $$;

CREATE FUNCTION pg_temp.tq_promo(p_kode TEXT, p_tipe TEXT, p_nilai NUMERIC, p_berlaku BOOLEAN DEFAULT true, p_status TEXT DEFAULT 'aktif',
                                 p_mulai DATE DEFAULT NULL, p_selesai DATE DEFAULT NULL, p_kuota INT DEFAULT NULL, p_terpakai INT DEFAULT 0)
RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID; a UUID;
BEGIN
    a := pg_temp.tq_akun('admin');
    INSERT INTO kode_promo (kode, tipe_diskon, nilai_diskon, tanggal_mulai, tanggal_selesai, kuota_pemakaian, jumlah_terpakai, status,
                            berlaku_paket_latihan, dibuat_oleh_id)
    VALUES (p_kode, p_tipe::promo_tipe_diskon, p_nilai, p_mulai, p_selesai, p_kuota, p_terpakai, p_status::promo_status, p_berlaku, a)
    RETURNING id INTO v;
    RETURN v;
END $$;

-- Data asli (paket aktif, pengaturan yang sudah diubah Admin) tidak boleh ikut menentukan hasil. Dipanggil di AWAL
-- tiap sub-transaksi, jadi ikut dibatalkan. penjualan_aktif sengaja dibiarkan.
CREATE FUNCTION pg_temp.tq_netral() RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE k TEXT;
BEGIN
    UPDATE paket_latihan_produk SET aktif = false WHERE aktif;
    FOR k IN SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'pengaturan_latihan'
               AND column_name NOT IN ('satu', 'penjualan_aktif') AND column_default IS NOT NULL LOOP
        EXECUTE format('UPDATE pengaturan_latihan SET %I = DEFAULT', k);
    END LOOP;
END $$;

-- ======================= Q1: sukses satuan, pilihan, semua =======================
DO $$
DECLARE u UUID; a UUID; b UUID; c UUID; pa UUID; pp UUID; ps UUID; r JSONB; v UUID; s JSONB;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q1a'); b := pg_temp.tq_s('DRYRUN Q1b'); c := pg_temp.tq_s('DRYRUN Q1c');
    pa := pg_temp.tq_produk('Paket A', 'subtes', ARRAY[a], 80000);
    pp := pg_temp.tq_produk('Paket ABC', 'pilihan', ARRAY[a, b, c], 150000);
    ps := pg_temp.tq_produk('Paket Semua', 'semua', NULL, 300000);
    u := pg_temp.tq_akun('student');

    r := pg_temp.tq_tagih(u, pa);
    PERFORM pg_temp.tq_cek(r->>'status', 'ok', 'satuan: ok');
    PERFORM pg_temp.tq_cek(r->>'jumlah', '80000', 'satuan: jumlah dari harga produk');
    v := (r->>'payment_id')::uuid;
    PERFORM pg_temp.tq_cek((SELECT concat_ws('/', item_type::text, status::text, (item_id = pa)::text, jumlah::int, jumlah_sebelum_diskon::int, (kode_promo_id IS NULL)::text,
                                              (order_id LIKE 'DMT-%')::text, (gateway_reference IS NULL)::text) FROM payments WHERE id = v),
                           'paket_latihan/menunggu/true/80000/80000/true/true/true', 'satuan: baris payments');
    s := (SELECT item_snapshot FROM payments WHERE id = v);
    PERFORM pg_temp.tq_cek(s->>'versi', '1', 'snapshot versi');
    PERFORM pg_temp.tq_cek(s->>'produk_id', pa::text, 'snapshot produk_id');
    PERFORM pg_temp.tq_cek(s->>'nama_paket', 'Paket A', 'snapshot nama_paket');
    PERFORM pg_temp.tq_cek(s->>'cakupan' || '/' || (s->>'tingkat'), 'subtes/reguler', 'snapshot cakupan+tingkat');
    PERFORM pg_temp.tq_cek((s->'subtes_ids')::text, to_jsonb(ARRAY[a])::text, 'snapshot subtes_ids');
    PERFORM pg_temp.tq_cek(s->>'harga_sebelum_diskon' || '/' || (s->>'harga_akhir'), '80000/80000', 'snapshot harga');
    PERFORM pg_temp.tq_cek(jsonb_typeof(s->'kode_promo_id'), 'null', 'snapshot kode_promo_id ada (null)');
    PERFORM pg_temp.tq_cek(r#>>'{ringkasan,nama_paket}' || '/' || (r#>>'{ringkasan,harga_akhir}') || '/' || (r#>>'{ringkasan,isi,0}'),
                           'Paket A/80000/DRYRUN Q1a', 'satuan: ringkasan');
    PERFORM pg_temp.tq_cek((r->>'metode_dibatasi'), 'false', 'satuan: metode tidak dibatasi (bendera mati)');

    r := pg_temp.tq_tagih(u, pp);
    PERFORM pg_temp.tq_cek(r->>'status', 'ok', 'pilihan: ok');
    s := (SELECT item_snapshot FROM payments WHERE id = (r->>'payment_id')::uuid);
    PERFORM pg_temp.tq_cek(jsonb_array_length(s->'subtes_ids')::text, '3', 'pilihan: 3 subtes di snapshot');
    PERFORM pg_temp.tq_cek(jsonb_array_length(r#>'{ringkasan,isi}')::text, '3', 'pilihan: 3 nama di ringkasan');

    r := pg_temp.tq_tagih(u, ps);
    PERFORM pg_temp.tq_cek(r->>'status', 'ok', 'semua: ok');
    s := (SELECT item_snapshot FROM payments WHERE id = (r->>'payment_id')::uuid);
    PERFORM pg_temp.tq_cek(s->>'cakupan' || '/' || jsonb_array_length(s->'subtes_ids'), 'semua/0', 'semua: snapshot tanpa subtes');

    -- Fulfillment menerima snapshot yang dibuat tagihan (satuan, pilihan, semua; akun baru).
    u := pg_temp.tq_akun('student'); v := pg_temp.tq_beli(u, pa);
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM latihan_akses WHERE payment_id = v), '1', 'fulfillment satuan');
    u := pg_temp.tq_akun('student'); v := pg_temp.tq_beli(u, pp);
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM latihan_akses WHERE payment_id = v), '3', 'fulfillment pilihan');
    u := pg_temp.tq_akun('student'); v := pg_temp.tq_beli(u, ps);
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM latihan_akses WHERE payment_id = v), '1', 'fulfillment semua');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q1: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q2: produk tidak layak jual =======================
DO $$
DECLARE u UUID; a UUID; p1 UUID; p2 UUID; p3 UUID; h JSONB;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q2a'); u := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, gen_random_uuid())), 'produk_tidak_ditemukan', 'produk tak ada');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(NULL, NULL, NULL, false, 'pl-v1')), 'input_tidak_valid', 'input null');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(gen_random_uuid(), gen_random_uuid(), NULL, false, 'pl-v1')), 'akun_tidak_ditemukan', 'akun tak ada');
    p1 := pg_temp.tq_produk('Nonaktif', 'subtes', ARRAY[a], 50000, 'reguler', false);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p1)), 'produk_tidak_aktif', 'produk nonaktif');
    p2 := pg_temp.tq_produk('Arsip', 'subtes', ARRAY[a], 50000);
    UPDATE paket_latihan_produk SET aktif = false, diarsipkan_pada = now() WHERE id = p2;
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p2)), 'produk_tidak_aktif', 'produk diarsipkan');
    p3 := pg_temp.tq_produk('Tanpa harga', 'subtes', ARRAY[a], NULL, 'reguler', false);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p3)), 'produk_tidak_aktif', 'produk tanpa harga (nonaktif)');
    h := latihan_hitung_harga(p3, NULL);
    PERFORM pg_temp.tq_cek(h->>'status', 'harga_belum_diisi', 'hitung harga: harga kosong');
    PERFORM pg_temp.tq_cek(latihan_hitung_harga(gen_random_uuid(), NULL)->>'status', 'produk_tidak_ditemukan', 'hitung harga: produk tak ada');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM payments WHERE user_id = u), '0', 'tak ada payments dibuat');
    -- Pilihan dengan isi rusak (satu subtes saja) ditolak.
    p1 := pg_temp.tq_produk('Pilihan rusak', 'pilihan', ARRAY[a]);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p1)), 'produk_tidak_valid', 'pilihan <2 subtes ditolak');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q2: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q3: jendela jual =======================
DO $$
DECLARE u UUID; a UUID; p UUID; hari DATE := (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q3a'); u := pg_temp.tq_akun('student');
    p := pg_temp.tq_produk('Jendela', 'subtes', ARRAY[a]);
    UPDATE paket_latihan_produk SET dijual_mulai = hari + 1 WHERE id = p;
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p)), 'di_luar_jendela_jual', 'belum mulai');
    UPDATE paket_latihan_produk SET dijual_mulai = NULL, dijual_sampai = hari - 1 WHERE id = p;
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p)), 'di_luar_jendela_jual', 'sudah lewat');
    UPDATE paket_latihan_produk SET dijual_mulai = hari, dijual_sampai = hari WHERE id = p;
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p)), 'ok', 'tepat hari ini (inklusif)');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q3: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q4: Penjualan aktif mati =======================
DO $$
DECLARE s UUID; adm UUID; mentor UUID; a UUID; p UUID; r JSONB;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    a := pg_temp.tq_s('DRYRUN Q4a'); p := pg_temp.tq_produk('Uji', 'subtes', ARRAY[a]);
    s := pg_temp.tq_akun('student'); adm := pg_temp.tq_akun('admin'); mentor := pg_temp.tq_akun('mentor');
    PERFORM pg_temp.tq_jual(false);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(s, p, NULL, false, 'pl-v1')), 'penjualan_nonaktif', 'siswa ditolak');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(s, p, NULL, true, 'pl-v1')), 'penjualan_nonaktif', 'siswa dengan p_admin_uji=true tetap ditolak');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(mentor, p, NULL, true, 'pl-v1')), 'penjualan_nonaktif', 'mentor dengan p_admin_uji=true ditolak');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(adm, p, NULL, false, 'pl-v1')), 'penjualan_nonaktif', 'admin tanpa p_admin_uji ditolak');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM payments WHERE user_id IN (s, mentor, adm)), '0', 'tidak ada tagihan dibuat');
    r := latihan_siapkan_tagihan(adm, p, NULL, true, 'pl-v1');
    PERFORM pg_temp.tq_cek(r->>'status', 'ok', 'admin dengan p_admin_uji lolos');
    PERFORM pg_temp.tq_cek((SELECT (item_snapshot->>'uji_admin') FROM payments WHERE id = (r->>'payment_id')::uuid), 'true', 'tagihan uji ditandai');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'tagihan_uji_admin' AND oleh = adm), '1', 'tagihan uji dilog');
    PERFORM pg_temp.tq_jual(true);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(s, p, NULL, false, 'pl-v1')), 'ok', 'penjualan hidup: siswa lolos');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q4: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q5: sudah_punya =======================
DO $$
DECLARE u UUID; a UUID; b UUID; c UUID; pa UUID; pb UUID; pab UUID; pabc UUID; ps UUID; pah UUID; v UUID; adm UUID;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    UPDATE pengaturan_latihan SET maks_tagihan_menunggu = 20 WHERE satu;
    a := pg_temp.tq_s('DRYRUN Q5a'); b := pg_temp.tq_s('DRYRUN Q5b'); c := pg_temp.tq_s('DRYRUN Q5c');
    pa := pg_temp.tq_produk('A', 'subtes', ARRAY[a]); pb := pg_temp.tq_produk('B', 'subtes', ARRAY[b]);
    pab := pg_temp.tq_produk('AB', 'pilihan', ARRAY[a, b]); pabc := pg_temp.tq_produk('ABC', 'pilihan', ARRAY[a, b, c]);
    ps := pg_temp.tq_produk('Semua', 'semua', NULL); pah := pg_temp.tq_produk('A HOTS', 'subtes', ARRAY[a], 100000, 'hots');
    adm := pg_temp.tq_akun('admin');

    u := pg_temp.tq_akun('student');
    v := pg_temp.tq_beli(u, pa);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa)), 'sudah_punya', 'satuan sudah dimiliki');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pab)), 'ok', 'pilihan AB: baru sebagian dimiliki -> boleh beli');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pah)), 'ok', 'HOTS tidak tercakup akses reguler');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, ps)), 'ok', '"semua" tidak tercakup satu subtes');
    PERFORM pg_temp.tq_beli(u, pb);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pab)), 'sudah_punya', 'pilihan AB tercakup A + B');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pabc)), 'ok', 'pilihan ABC belum seluruhnya');

    u := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_beli(u, ps);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, ps)), 'sudah_punya', '"semua" sudah dimiliki');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa)), 'sudah_punya', 'satuan tercakup "semua"');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pabc)), 'sudah_punya', 'pilihan tercakup "semua"');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pah)), 'ok', 'HOTS tetap bisa dibeli');
    PERFORM pg_temp.tq_cek((SELECT string_agg(produk_id::text, ',' ORDER BY produk_id) FROM latihan_produk_dimiliki(u) WHERE produk_id IN (pa, pb, pab, pabc, ps, pah)),
                           (SELECT string_agg(x::text, ',' ORDER BY x) FROM unnest(ARRAY[pa, pb, pab, pabc, ps]) AS x), 'katalog: produk dimiliki = yang tercakup "semua", HOTS tidak');
    PERFORM pg_temp.tq_cek(latihan_sudah_punya(u, pa)::text || '/' || latihan_sudah_punya(u, pah)::text || '/' || latihan_sudah_punya(NULL, pa)::text
                           || '/' || latihan_sudah_punya(u, gen_random_uuid())::text, 'true/false/false/false', 'latihan_sudah_punya langsung');

    -- Akses Admin berbatas dan refunded tidak menghalangi.
    u := pg_temp.tq_akun('student');
    INSERT INTO latihan_akses (user_id, cakupan, subtes_id, tingkat, sumber, berakhir_pada, dibuat_oleh)
    VALUES (u, 'subtes', a, 'reguler', 'admin', now() + interval '30 days', adm);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa)), 'ok', 'akses Admin berbatas tidak menghalangi beli');
    u := pg_temp.tq_akun('student');
    v := pg_temp.tq_beli(u, pa);
    UPDATE payments SET status = 'refunded' WHERE id = v;
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa)), 'ok', 'pembayaran refunded tidak dihitung');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q5: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q6: tagihan_menunggu idempoten =======================
DO $$
DECLARE u UUID; a UUID; b UUID; pa UUID; pb UUID; r1 JSONB; r2 JSONB; r3 JSONB;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q6a'); b := pg_temp.tq_s('DRYRUN Q6b');
    pa := pg_temp.tq_produk('A', 'subtes', ARRAY[a]); pb := pg_temp.tq_produk('B', 'subtes', ARRAY[b]);
    u := pg_temp.tq_akun('student');
    r1 := pg_temp.tq_tagih(u, pa);
    PERFORM pg_temp.tq_cek(r1->>'status', 'ok', 'tagihan pertama');
    r2 := pg_temp.tq_tagih(u, pa);
    PERFORM pg_temp.tq_cek(r2->>'status', 'tagihan_menunggu', 'panggilan kedua: tagihan menunggu');
    PERFORM pg_temp.tq_cek((r2->>'payment_id') || '/' || (r2->>'order_id') || '/' || (r2->>'jumlah'),
                           (r1->>'payment_id') || '/' || (r1->>'order_id') || '/' || (r1->>'jumlah'), 'yang dikembalikan = tagihan pertama');
    PERFORM pg_temp.tq_cek(coalesce(r2->>'tautan_bayar', '<kosong>'), '<kosong>', 'belum ada tautan');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM payments WHERE user_id = u), '1', 'hanya satu baris payments');
    PERFORM pg_temp.tq_cek(latihan_catat_tagihan_gateway((r1->>'payment_id')::uuid, 'MAYAR-Q6', 'https://bayar.example/q6')->>'status', 'ok', 'catat tautan');
    r3 := pg_temp.tq_tagih(u, pa);
    PERFORM pg_temp.tq_cek(r3->>'status' || '/' || (r3->>'tautan_bayar'), 'tagihan_menunggu/https://bayar.example/q6', 'tautan dikembalikan');
    -- Produk lain tidak terhalang; kode promo berbeda untuk produk sama tetap mengembalikan tagihan lama.
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pb)), 'ok', 'produk lain tidak terhalang');
    PERFORM pg_temp.tq_promo('Q6KODE', 'persen', 10);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa, 'Q6KODE')), 'tagihan_menunggu', 'kode berbeda: tagihan lama tetap');
    -- Kedaluwarsa (24 jam): boleh buat baru.
    UPDATE payments SET dibuat_pada = now() - interval '25 hours' WHERE id = (r1->>'payment_id')::uuid;
    r2 := pg_temp.tq_tagih(u, pa);
    PERFORM pg_temp.tq_cek(r2->>'status', 'ok', 'kedaluwarsa: tagihan baru');
    PERFORM pg_temp.tq_cek(((r2->>'payment_id')::uuid <> (r1->>'payment_id')::uuid)::text, 'true', 'payment baru berbeda');
    -- Tagihan yang sudah lunas tidak dianggap menunggu (dan memberi sudah_punya).
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q6: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q7: batas maks_tagihan_menunggu =======================
DO $$
DECLARE u UUID; u2 UUID; a UUID; p1 UUID; p2 UUID; p3 UUID; p4 UUID; r JSONB;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    UPDATE pengaturan_latihan SET maks_tagihan_menunggu = 2 WHERE satu;
    a := pg_temp.tq_s('DRYRUN Q7a');
    p1 := pg_temp.tq_produk('P1', 'subtes', ARRAY[a]); p2 := pg_temp.tq_produk('P2', 'semua', NULL);
    p3 := pg_temp.tq_produk('P3', 'subtes', ARRAY[a], 90000, 'hots'); p4 := pg_temp.tq_produk('P4', 'semua', NULL, 200000, 'hots');
    u := pg_temp.tq_akun('student'); u2 := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p1)), 'ok', 'tagihan 1');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p2)), 'ok', 'tagihan 2');
    r := pg_temp.tq_tagih(u, p3);
    PERFORM pg_temp.tq_cek(r->>'status' || '/' || (r->>'maksimum'), 'terlalu_banyak_tagihan/2', 'tagihan 3 ditolak');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p1)), 'tagihan_menunggu', 'produk yang sudah ditagih: kembalikan tagihan, bukan batas');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u2, p3)), 'ok', 'akun lain tidak terpengaruh');
    -- Kedaluwarsa tidak dihitung; gagal tidak dihitung.
    UPDATE payments SET dibuat_pada = now() - interval '25 hours' WHERE user_id = u AND item_id = p1;
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p3)), 'ok', 'kedaluwarsa tidak dihitung');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p4)), 'terlalu_banyak_tagihan', 'batas penuh lagi');
    PERFORM pg_temp.tq_cek(latihan_gagalkan_tagihan((SELECT id FROM payments WHERE user_id = u AND item_id = p3), 'uji')->>'status', 'ok', 'gagalkan satu');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p4)), 'ok', 'gagal tidak dihitung');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q7: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q8: promo =======================
DO $$
DECLARE u UUID; a UUID; b UUID; pa UUID; pb UUID; k UUID; r JSONB; hari DATE := (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q8a'); b := pg_temp.tq_s('DRYRUN Q8b');
    pa := pg_temp.tq_produk('A', 'subtes', ARRAY[a], 100000); pb := pg_temp.tq_produk('B', 'subtes', ARRAY[b], 100000);
    u := pg_temp.tq_akun('student');
    k := pg_temp.tq_promo('Q8PERSEN', 'persen', 25);
    r := pg_temp.tq_tagih(u, pa, 'Q8PERSEN');
    PERFORM pg_temp.tq_cek(r->>'status' || '/' || (r->>'jumlah') || '/' || (r#>>'{ringkasan,diskon}') || '/' || (r#>>'{ringkasan,kode}'), 'ok/75000/25000/Q8PERSEN', 'persen 25%');
    PERFORM pg_temp.tq_cek((SELECT concat_ws('/', jumlah::int, jumlah_sebelum_diskon::int, (kode_promo_id = k)::text) FROM payments WHERE id = (r->>'payment_id')::uuid),
                           '75000/100000/true', 'payments: jumlah, sebelum diskon, kode_promo_id');
    PERFORM pg_temp.tq_cek((SELECT item_snapshot->>'kode_promo_id' FROM payments WHERE id = (r->>'payment_id')::uuid), k::text, 'snapshot kode_promo_id');
    PERFORM pg_temp.tq_cek((SELECT jumlah_terpakai::text FROM kode_promo WHERE id = k), '0', 'kuota belum dihitung saat tagihan dibuat');
    -- Huruf kecil dan spasi diterima.
    u := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek(latihan_siapkan_tagihan(u, pa, '  q8persen ', false, 'pl-v1')->>'jumlah', '75000', 'huruf kecil + spasi');
    -- Nominal dibatasi harga.
    u := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_promo('Q8NOMINAL', 'nominal', 30000);
    PERFORM pg_temp.tq_cek(pg_temp.tq_tagih(u, pa, 'Q8NOMINAL')->>'jumlah', '70000', 'nominal 30rb');
    PERFORM pg_temp.tq_promo('Q8BESAR', 'nominal', 500000);
    u := pg_temp.tq_akun('student');
    r := pg_temp.tq_tagih(u, pa, 'Q8BESAR');
    PERFORM pg_temp.tq_cek(r->>'status' || '/' || coalesce(r->>'diskon', '') || '/' || coalesce(r->>'harga_akhir', ''), 'harga_di_bawah_minimum/100000/0', 'nominal melebihi harga: diskon dibatasi harga, harga 0 di bawah minimum');
    -- Status jelas, bukan galat.
    u := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa, 'TIDAKADA')), 'kode_tidak_valid', 'kode tidak ada');
    PERFORM pg_temp.tq_promo('Q8OFF', 'persen', 10, true, 'nonaktif');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa, 'Q8OFF')), 'kode_tidak_aktif', 'kode nonaktif');
    PERFORM pg_temp.tq_promo('Q8NANTI', 'persen', 10, true, 'aktif', hari + 3);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa, 'Q8NANTI')), 'kode_belum_berlaku', 'kode belum berlaku');
    PERFORM pg_temp.tq_promo('Q8LAMA', 'persen', 10, true, 'aktif', NULL, hari - 1);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa, 'Q8LAMA')), 'kode_kedaluwarsa', 'kode kedaluwarsa');
    PERFORM pg_temp.tq_promo('Q8HABIS', 'persen', 10, true, 'aktif', NULL, NULL, 5, 5);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa, 'Q8HABIS')), 'kode_kuota_habis', 'kuota habis');
    PERFORM pg_temp.tq_promo('Q8KELAS', 'persen', 10, false);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa, 'Q8KELAS')), 'kode_tidak_berlaku_paket', 'kode khusus kelas tidak berlaku untuk paket');
    k := pg_temp.tq_promo('Q8TERBATAS', 'persen', 10);
    INSERT INTO kode_promo_paket_produk (kode_promo_id, produk_id) VALUES (k, pb);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pa, 'Q8TERBATAS')), 'kode_tidak_berlaku_paket', 'kode terbatas produk lain: ditolak');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, pb, 'Q8TERBATAS')), 'ok', 'kode terbatas produk ini: lolos');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM payments WHERE user_id = u), '1', 'kode ditolak tidak membuat tagihan');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q8: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q9: harga di bawah minimum =======================
DO $$
DECLARE u UUID; a UUID; b UUID; p1 UUID; p2 UUID; adm UUID; r JSONB;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q9a'); b := pg_temp.tq_s('DRYRUN Q9b'); adm := pg_temp.tq_akun('admin');
    p1 := pg_temp.tq_produk('Murah', 'subtes', ARRAY[a], 9000);
    p2 := pg_temp.tq_produk('Sedang', 'subtes', ARRAY[b], 20000);
    u := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek((SELECT harga_bayar_minimum::text FROM pengaturan_latihan), '10000', 'bawaan minimum 10000');
    r := pg_temp.tq_tagih(u, p1);
    PERFORM pg_temp.tq_cek(r->>'status' || '/' || (r->>'harga_akhir') || '/' || (r->>'harga_minimum'), 'harga_di_bawah_minimum/9000/10000', 'tanpa promo: 9000 < 10000');
    PERFORM pg_temp.tq_promo('Q9POTONG', 'nominal', 15000);
    r := pg_temp.tq_tagih(u, p2, 'Q9POTONG');
    PERFORM pg_temp.tq_cek(r->>'status' || '/' || (r->>'harga_akhir'), 'harga_di_bawah_minimum/5000', 'dengan promo: 5000 < 10000');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM payments WHERE user_id = u), '0', 'tidak ada tagihan dibuat');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p2)), 'ok', 'tanpa promo 20000 lolos');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, jsonb_build_object('harga_bayar_minimum', 5000))->>'status', 'ok', 'minimum diturunkan');
    u := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p2, 'Q9POTONG')), 'ok', 'tepat 5000 = minimum lolos');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q9: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q10: snapshot dan produk berubah =======================
DO $$
DECLARE u UUID; a UUID; b UUID; p UUID; r JSONB; v UUID;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q10a'); b := pg_temp.tq_s('DRYRUN Q10b');
    p := pg_temp.tq_produk('Nama Lama', 'pilihan', ARRAY[a, b], 120000);
    u := pg_temp.tq_akun('student');
    r := pg_temp.tq_tagih(u, p);
    v := (r->>'payment_id')::uuid;
    UPDATE paket_latihan_produk SET nama = 'Nama Baru', harga_normal = 999000 WHERE id = p;
    DELETE FROM paket_latihan_produk_subtes WHERE produk_id = p AND subtes_id = b;
    UPDATE paket_latihan_produk SET aktif = false, diarsipkan_pada = now() WHERE id = p;
    PERFORM pg_temp.tq_cek((SELECT item_snapshot->>'nama_paket' || '/' || (jumlah::int) FROM payments WHERE id = v), 'Nama Lama/120000', 'snapshot tetap nama + harga saat tagihan dibuat');
    UPDATE payments SET status = 'berhasil', tanggal_lunas = clock_timestamp() WHERE id = v;
    PERFORM pg_temp.tq_cek(latihan_fulfill_pembayaran(v)->>'status', 'ok', 'fulfillment dari snapshot walau produk diubah/diarsipkan');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM latihan_akses WHERE payment_id = v AND dicabut_pada IS NULL), '2', 'dua subtes menurut snapshot');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q10: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q11: gagalkan tagihan =======================
DO $$
DECLARE u UUID; a UUID; p UUID; r JSONB; v UUID; ok UUID; kelas UUID;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q11a'); p := pg_temp.tq_produk('A', 'subtes', ARRAY[a]);
    u := pg_temp.tq_akun('student');
    r := pg_temp.tq_tagih(u, p); v := (r->>'payment_id')::uuid;
    PERFORM pg_temp.tq_cek(latihan_gagalkan_tagihan(v, 'Mayar mati')->>'status', 'ok', 'menunggu -> gagal');
    PERFORM pg_temp.tq_cek((SELECT status::text FROM payments WHERE id = v), 'gagal', 'status gagal');
    PERFORM pg_temp.tq_cek(latihan_gagalkan_tagihan(v, 'lagi')->>'status', 'sudah_gagal', 'idempoten');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'tagihan_digagalkan' AND nilai_baru->>'payment_id' = v::text), '1', 'dilog sekali');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p)), 'ok', 'setelah gagal, tagihan baru boleh dibuat');
    -- Tidak menyentuh berhasil / refunded.
    u := pg_temp.tq_akun('student');
    ok := pg_temp.tq_beli(u, p);
    r := latihan_gagalkan_tagihan(ok, 'x');
    PERFORM pg_temp.tq_cek(r->>'status' || '/' || (r->>'status_pembayaran'), 'tidak_diubah/berhasil', 'berhasil tidak disentuh');
    PERFORM pg_temp.tq_cek((SELECT status::text FROM payments WHERE id = ok), 'berhasil', 'status tetap berhasil');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM latihan_akses WHERE payment_id = ok AND dicabut_pada IS NULL), '1', 'akses utuh');
    UPDATE payments SET status = 'refunded' WHERE id = ok;
    PERFORM pg_temp.tq_cek(latihan_gagalkan_tagihan(ok, 'x')->>'status', 'tidak_diubah', 'refunded tidak disentuh');
    PERFORM pg_temp.tq_cek((SELECT status::text FROM payments WHERE id = ok), 'refunded', 'status tetap refunded');
    -- Kelas dan id asing.
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, order_id)
    VALUES (u, 'kelas', gen_random_uuid(), 100000, 100000, 'menunggu', 'DRYRUN-Q11-' || gen_random_uuid()::text) RETURNING id INTO kelas;
    PERFORM pg_temp.tq_cek(latihan_gagalkan_tagihan(kelas, 'x')->>'status', 'bukan_paket_latihan', 'pembayaran kelas tidak disentuh');
    PERFORM pg_temp.tq_cek((SELECT status::text FROM payments WHERE id = kelas), 'menunggu', 'kelas tetap menunggu');
    PERFORM pg_temp.tq_cek(latihan_gagalkan_tagihan(gen_random_uuid(), 'x')->>'status', 'tidak_ditemukan', 'id asing');
    PERFORM pg_temp.tq_cek(latihan_gagalkan_tagihan(NULL, 'x')->>'status', 'tidak_ditemukan', 'id null');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q11: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q12: tautan gateway dan tagihan yatim =======================
DO $$
DECLARE u UUID; u2 UUID; a UUID; p UUID; r1 JSONB; r2 JSONB; v1 UUID; v2 UUID; kelas UUID;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q12a'); p := pg_temp.tq_produk('A', 'subtes', ARRAY[a]);
    u := pg_temp.tq_akun('student'); u2 := pg_temp.tq_akun('student');
    r1 := pg_temp.tq_tagih(u, p); v1 := (r1->>'payment_id')::uuid;
    r2 := pg_temp.tq_tagih(u2, p); v2 := (r2->>'payment_id')::uuid;
    PERFORM pg_temp.tq_cek(latihan_catat_tagihan_gateway(v1, 'MAYAR-Q12', 'https://bayar.example/q12')->>'status', 'ok', 'catat tautan');
    PERFORM pg_temp.tq_cek((SELECT gateway_reference || '/' || tautan_bayar || '/' || status::text FROM payments WHERE id = v1),
                           'MAYAR-Q12/https://bayar.example/q12/menunggu', 'kolom terisi, status tetap menunggu');
    PERFORM pg_temp.tq_cek(latihan_catat_tagihan_gateway(v1, 'MAYAR-Q12', 'https://bayar.example/q12')->>'status', 'sudah_dicatat', 'idempoten');
    PERFORM pg_temp.tq_cek(latihan_catat_tagihan_gateway(v1, 'MAYAR-LAIN', 'https://bayar.example/lain')->>'status', 'tidak_menunggu', 'referensi lain untuk payment yang sama ditolak');
    PERFORM pg_temp.tq_cek(latihan_catat_tagihan_gateway(v2, 'MAYAR-Q12', 'https://bayar.example/x')->>'status', 'referensi_dobel', 'referensi dobel antar payment');
    PERFORM pg_temp.tq_cek(latihan_catat_tagihan_gateway(v2, ' ', 'https://x')->>'status', 'input_tidak_valid', 'referensi kosong');
    PERFORM pg_temp.tq_cek(latihan_catat_tagihan_gateway(gen_random_uuid(), 'R', 'https://x')->>'status', 'tidak_ditemukan', 'payment asing');
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, order_id)
    VALUES (u, 'kelas', gen_random_uuid(), 100000, 100000, 'menunggu', 'DRYRUN-Q12-' || gen_random_uuid()::text) RETURNING id INTO kelas;
    PERFORM pg_temp.tq_cek(latihan_catat_tagihan_gateway(kelas, 'MAYAR-K', 'https://x')->>'status', 'bukan_paket_latihan', 'kelas ditolak');
    UPDATE payments SET status = 'berhasil' WHERE id = v2;
    PERFORM pg_temp.tq_cek(latihan_catat_tagihan_gateway(v2, 'MAYAR-Z', 'https://x')->>'status', 'tidak_menunggu', 'sudah berhasil ditolak');

    -- Yatim: menunggu tanpa gateway lebih dari 2 menit digagalkan oleh siapkan_tagihan berikutnya; yang baru (<2 menit) tidak.
    u := pg_temp.tq_akun('student');
    r1 := pg_temp.tq_tagih(u, p); v1 := (r1->>'payment_id')::uuid;
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p)), 'tagihan_menunggu', 'baru dibuat tanpa gateway: dianggap sedang diproses');
    UPDATE payments SET dibuat_pada = now() - interval '3 minutes' WHERE id = v1;
    r2 := pg_temp.tq_tagih(u, p);
    PERFORM pg_temp.tq_cek(r2->>'status', 'ok', 'yatim digagalkan, tagihan baru dibuat');
    PERFORM pg_temp.tq_cek((SELECT status::text FROM payments WHERE id = v1), 'gagal', 'yatim berstatus gagal');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'tagihan_yatim_digagalkan' AND nilai_baru->>'payment_id' = v1::text), '1', 'yatim dilog');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q12: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q13: pengaturan + metode dibatasi =======================
DO $$
DECLARE adm UUID; s UUID; u UUID; a UUID; b UUID; murah UUID; mahal UUID; r JSONB; n INT;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    adm := pg_temp.tq_akun('admin'); s := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek((SELECT concat_ws('/', harga_bayar_minimum, ambang_metode_murah, batasi_metode_murah::text, maks_tagihan_menunggu) FROM pengaturan_latihan),
                           '10000/50000/false/3', 'bawaan pengaturan');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(s, '{"maks_tagihan_menunggu": 5}')->>'status', 'bukan_admin', 'siswa ditolak');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(NULL, '{"maks_tagihan_menunggu": 5}')->>'status', 'bukan_admin', 'null ditolak');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{}')->>'status', 'input_tidak_valid', 'kosong');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, NULL)->>'status', 'input_tidak_valid', 'null');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"lain": 1}')->>'status', 'input_tidak_valid', 'kunci asing');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"harga_bayar_minimum": 0}')->>'status', 'input_tidak_valid', 'minimum 0');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"harga_bayar_minimum": 1.5}')->>'status', 'input_tidak_valid', 'minimum pecahan');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"harga_bayar_minimum": "9000"}')->>'status', 'input_tidak_valid', 'minimum teks');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"ambang_metode_murah": -1}')->>'status', 'input_tidak_valid', 'ambang negatif');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"maks_tagihan_menunggu": 21}')->>'status', 'input_tidak_valid', 'maks 21');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"maks_tagihan_menunggu": 0}')->>'status', 'input_tidak_valid', 'maks 0');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"batasi_metode_murah": "ya"}')->>'status', 'input_tidak_valid', 'batasi bukan boolean');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"batasi_metode_murah": false}')->>'status', 'tidak_berubah', 'tidak berubah');
    PERFORM pg_temp.tq_cek((SELECT concat_ws('/', harga_bayar_minimum, ambang_metode_murah, batasi_metode_murah::text, maks_tagihan_menunggu) FROM pengaturan_latihan),
                           '10000/50000/false/3', 'ditolak = tidak berubah');
    n := (SELECT count(*) FROM log_paket_latihan WHERE aksi = 'pengaturan_bayar');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"harga_bayar_minimum": 12000, "maks_tagihan_menunggu": 4, "batasi_metode_murah": true}')->>'status', 'ok', 'simpan ok');
    PERFORM pg_temp.tq_cek((SELECT concat_ws('/', harga_bayar_minimum, ambang_metode_murah, batasi_metode_murah::text, maks_tagihan_menunggu) FROM pengaturan_latihan),
                           '12000/50000/true/4', 'nilai tersimpan, yang tidak dikirim utuh');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'pengaturan_bayar'), (n + 1)::text, 'satu entri log');
    PERFORM pg_temp.tq_cek((SELECT (nilai_lama = '{"harga_bayar_minimum": 10000, "batasi_metode_murah": false, "maks_tagihan_menunggu": 3}'::jsonb)::text
                            FROM log_paket_latihan WHERE aksi = 'pengaturan_bayar' AND oleh = adm ORDER BY id DESC LIMIT 1), 'true', 'log menyimpan nilai lama');

    -- metode_dibatasi: hanya bila bendera hidup DAN jumlah < ambang.
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q13a'); b := pg_temp.tq_s('DRYRUN Q13b');
    murah := pg_temp.tq_produk('Murah', 'subtes', ARRAY[a], 30000); mahal := pg_temp.tq_produk('Mahal', 'subtes', ARRAY[b], 50000);
    u := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek(pg_temp.tq_tagih(u, murah)->>'metode_dibatasi', 'true', 'di bawah ambang + bendera hidup: dibatasi');
    PERFORM pg_temp.tq_cek(pg_temp.tq_tagih(u, mahal)->>'metode_dibatasi', 'false', 'tepat di ambang: tidak dibatasi');
    r := (SELECT latihan_siapkan_tagihan(pg_temp.tq_akun('student'), murah, NULL, false, 'pl-v1'));
    PERFORM pg_temp.tq_cek((r->>'batasi_metode_murah') || '/' || (r->>'ambang_metode_murah'), 'true/50000', 'respons memuat bendera dan ambang untuk route');
    PERFORM pg_temp.tq_cek(latihan_simpan_pengaturan_bayar(adm, '{"batasi_metode_murah": false}')->>'status', 'ok', 'matikan pembatasan');
    u := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek(pg_temp.tq_tagih(u, murah)->>'metode_dibatasi', 'false', 'bendera mati: tidak dibatasi');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q13: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q14: cakupan promo paket =======================
DO $$
DECLARE adm UUID; s UUID; a UUID; b UUID; pa UUID; pb UUID; k UUID;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    adm := pg_temp.tq_akun('admin'); s := pg_temp.tq_akun('student');
    a := pg_temp.tq_s('DRYRUN Q14a'); b := pg_temp.tq_s('DRYRUN Q14b');
    pa := pg_temp.tq_produk('A', 'subtes', ARRAY[a]); pb := pg_temp.tq_produk('B', 'subtes', ARRAY[b]);
    k := pg_temp.tq_promo('Q14KODE', 'persen', 20, false);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(s, pa, 'Q14KODE')), 'kode_tidak_berlaku_paket', 'awal: tidak berlaku');
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(s, k, true, NULL)->>'status', 'bukan_admin', 'siswa ditolak');
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, gen_random_uuid(), true, NULL)->>'status', 'kode_tidak_ditemukan', 'kode asing');
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, k, true, ARRAY[gen_random_uuid()])->>'status', 'produk_tidak_ditemukan', 'produk asing');
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, NULL, true, NULL)->>'status', 'input_tidak_valid', 'input null');
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, k, true, NULL)->>'status', 'ok', 'berlaku semua paket');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(s, pa, 'Q14KODE')), 'ok', 'berlaku untuk produk A');
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, k, true, NULL)->>'status', 'tidak_berubah', 'idempoten');
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, k, true, ARRAY[pb, pb])->>'status', 'ok', 'batasi ke produk B (duplikat dibuang)');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM kode_promo_paket_produk WHERE kode_promo_id = k), '1', 'satu baris cakupan');
    s := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(s, pa, 'Q14KODE')), 'kode_tidak_berlaku_paket', 'produk A kini ditolak');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(s, pb, 'Q14KODE')), 'ok', 'produk B lolos');
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, k, false, ARRAY[pb])->>'status', 'ok', 'matikan: cakupan dikosongkan');
    PERFORM pg_temp.tq_cek((SELECT berlaku_paket_latihan::text || '/' || (SELECT count(*) FROM kode_promo_paket_produk WHERE kode_promo_id = k) FROM kode_promo WHERE id = k), 'false/0', 'flag mati, tanpa baris');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'promo_paket' AND oleh = adm), '3', 'tiga perubahan dilog');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q14: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q15: EXECUTE tertutup, kunci, pratinjau =======================
DO $$
DECLARE f TEXT; u UUID; a UUID; p UUID; n INT; kunci INT;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    FOREACH f IN ARRAY ARRAY['latihan_hitung_harga(uuid,text)', 'latihan_sudah_punya(uuid,uuid)', 'latihan_produk_dimiliki(uuid)', 'latihan_siapkan_tagihan(uuid,uuid,text,boolean,text)', 'latihan_catat_tagihan_gateway(uuid,text,text)',
                             'latihan_gagalkan_tagihan(uuid,text)', 'latihan_simpan_pengaturan_bayar(uuid,jsonb)', 'latihan_atur_promo_paket(uuid,uuid,boolean,uuid[])', 'kode_promo_paket_jaga_cakupan()'] LOOP
        PERFORM pg_temp.tq_cek(has_function_privilege('anon', f, 'EXECUTE')::text, 'false', 'anon tidak boleh EXECUTE ' || f);
        PERFORM pg_temp.tq_cek(has_function_privilege('authenticated', f, 'EXECUTE')::text, 'false', 'authenticated tidak boleh EXECUTE ' || f);
        PERFORM pg_temp.tq_cek(has_function_privilege('service_role', f, 'EXECUTE')::text, 'true', 'service_role boleh EXECUTE ' || f);
    END LOOP;
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q15a'); p := pg_temp.tq_produk('A', 'subtes', ARRAY[a], 60000);
    u := pg_temp.tq_akun('student');
    -- Pratinjau harga tanpa efek samping.
    n := (SELECT count(*) FROM payments);
    PERFORM pg_temp.tq_promo('Q15KODE', 'persen', 50);
    PERFORM pg_temp.tq_cek(latihan_hitung_harga(p, 'q15kode')->>'harga_akhir', '30000', 'pratinjau: harga akhir');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM payments), n::text, 'pratinjau tidak membuat payments');
    -- Kunci advisory per user dipegang sampai transaksi selesai (dua panggilan paralel akan antre di sini, bukan membuat dua tagihan).
    PERFORM pg_temp.tq_tagih(u, p);
    kunci := (SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid());
    PERFORM pg_temp.tq_cek((kunci >= 1)::text, 'true', 'kunci advisory dipegang');
    PERFORM pg_temp.tq_tagih(u, p);
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM payments WHERE user_id = u), '1', 'dua panggilan berurutan: satu tagihan');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q15: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q16: persetujuan wajib dan tercatat =======================
DO $$
DECLARE u UUID; a UUID; p UUID; r JSONB; n INT; v UUID; snap JSONB;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q16a'); p := pg_temp.tq_produk('A', 'subtes', ARRAY[a], 60000);
    u := pg_temp.tq_akun('student');
    n := (SELECT count(*) FROM payments WHERE user_id = u);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(u, p, NULL, false, NULL)), 'persetujuan_diperlukan', 'versi NULL');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(u, p, NULL, false, '')), 'persetujuan_diperlukan', 'versi kosong');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(u, p, NULL, false, '   ')), 'persetujuan_diperlukan', 'versi spasi');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(u, p, NULL, false, repeat('x', 41))), 'persetujuan_diperlukan', 'versi terlalu panjang');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM payments WHERE user_id = u), n::text, 'tanpa persetujuan: tidak ada tagihan');
    r := latihan_siapkan_tagihan(u, p, NULL, false, ' pl-v1 ');
    PERFORM pg_temp.tq_cek(r->>'status', 'ok', 'dengan versi: tagihan dibuat');
    v := (r->>'payment_id')::uuid;
    snap := (SELECT item_snapshot FROM payments WHERE id = v);
    PERFORM pg_temp.tq_cek(jsonb_typeof(snap->'persetujuan'), 'object', 'snapshot memuat persetujuan');
    PERFORM pg_temp.tq_cek(snap->'persetujuan'->>'versi', 'pl-v1', 'versi dipangkas dan dicatat');
    PERFORM pg_temp.tq_cek((abs(extract(epoch FROM (now() - (snap->'persetujuan'->>'waktu')::timestamptz))) < 120)::text, 'true', 'waktu persetujuan = waktu server');
    -- Kunci tambahan tidak merusak fulfillment.
    UPDATE payments SET status = 'berhasil', tanggal_lunas = clock_timestamp() WHERE id = v;
    PERFORM pg_temp.tq_cek(latihan_fulfill_pembayaran(v)->>'status', 'ok', 'fulfillment membaca snapshot dengan kunci persetujuan');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM latihan_akses WHERE payment_id = v AND dicabut_pada IS NULL), '1', 'akses dibuat');
    -- Penjualan mati: tetap 'penjualan_nonaktif' (bukan soal persetujuan).
    PERFORM pg_temp.tq_jual(false);
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(latihan_siapkan_tagihan(pg_temp.tq_akun('student'), p, NULL, false, NULL)), 'penjualan_nonaktif', 'penjualan mati didahulukan');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q16: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q17: hitung harga hanya untuk produk yang dijual =======================
DO $$
DECLARE a UUID; p UUID; pn UUID; pa UUID; r JSONB; hari DATE := (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q17a');
    PERFORM pg_temp.tq_promo('Q17KODE', 'persen', 10);
    p := pg_temp.tq_produk('Dijual', 'subtes', ARRAY[a], 60000);
    r := latihan_hitung_harga(p, 'Q17KODE');
    PERFORM pg_temp.tq_cek(r->>'status', 'ok', 'produk dijual: ok');
    pn := pg_temp.tq_produk('Nonaktif', 'subtes', ARRAY[a], 60000, 'reguler', false);
    r := latihan_hitung_harga(pn, 'Q17KODE');
    PERFORM pg_temp.tq_cek(r->>'status', 'produk_tidak_ditemukan', 'nonaktif');
    PERFORM pg_temp.tq_cek((r ? 'harga_sebelum_diskon')::text, 'false', 'nonaktif: harga tidak bocor');
    UPDATE paket_latihan_produk SET dijual_mulai = hari + 1 WHERE id = p;
    r := latihan_hitung_harga(p, NULL);
    PERFORM pg_temp.tq_cek(r->>'status', 'produk_tidak_ditemukan', 'belum mulai dijual');
    PERFORM pg_temp.tq_cek((r ? 'harga_sebelum_diskon')::text, 'false', 'belum mulai: harga tidak bocor');
    UPDATE paket_latihan_produk SET dijual_mulai = NULL, dijual_sampai = hari - 1 WHERE id = p;
    PERFORM pg_temp.tq_cek(latihan_hitung_harga(p, NULL)->>'status', 'produk_tidak_ditemukan', 'sudah lewat');
    UPDATE paket_latihan_produk SET dijual_sampai = NULL, aktif = false, diarsipkan_pada = clock_timestamp() WHERE id = p;
    PERFORM pg_temp.tq_cek(latihan_hitung_harga(p, NULL)->>'status', 'produk_tidak_ditemukan', 'diarsipkan');
    PERFORM pg_temp.tq_cek(latihan_hitung_harga(gen_random_uuid(), 'Q17KODE')->>'status', 'produk_tidak_ditemukan', 'tidak ada');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q17: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q18: cakupan promo tidak melebar saat produk dihapus =======================
DO $$
DECLARE adm UUID; s UUID; a UUID; b UUID; c UUID; pa UUID; pb UUID; pc UUID; k UUID; k2 UUID; k3 UUID;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    UPDATE pengaturan_latihan SET maks_tagihan_menunggu = 20 WHERE satu;
    adm := pg_temp.tq_akun('admin'); s := pg_temp.tq_akun('student');
    a := pg_temp.tq_s('DRYRUN Q18a'); b := pg_temp.tq_s('DRYRUN Q18b'); c := pg_temp.tq_s('DRYRUN Q18c');
    pa := pg_temp.tq_produk('A', 'subtes', ARRAY[a]); pb := pg_temp.tq_produk('B', 'subtes', ARRAY[b]); pc := pg_temp.tq_produk('C', 'subtes', ARRAY[c]);

    -- Kode terbatas ke A saja; A dihapus -> flag mati (tidak melebar ke B dan C), tercatat di log.
    k := pg_temp.tq_promo('Q18KODE1', 'persen', 20, false);
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, k, true, ARRAY[pa])->>'status', 'ok', 'batasi ke A');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(s, pb, 'Q18KODE1')), 'kode_tidak_berlaku_paket', 'B ditolak sebelum A dihapus');
    DELETE FROM paket_latihan_produk WHERE id = pa;
    PERFORM pg_temp.tq_cek((SELECT berlaku_paket_latihan::text FROM kode_promo WHERE id = k), 'false', 'flag dimatikan setelah produk terakhir dihapus');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(pg_temp.tq_akun('student'), pb, 'Q18KODE1')), 'kode_tidak_berlaku_paket', 'B tetap ditolak (tidak melebar)');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(pg_temp.tq_akun('student'), pc, 'Q18KODE1')), 'kode_tidak_berlaku_paket', 'C tetap ditolak (tidak melebar)');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM log_paket_latihan WHERE aksi = 'promo_paket_dimatikan' AND nilai_baru->>'kode_promo_id' = k::text), '1', 'dilog');

    -- Kode terbatas ke B dan C; B dihapus -> masih terbatas ke C, flag tetap hidup.
    k2 := pg_temp.tq_promo('Q18KODE2', 'persen', 20, false);
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, k2, true, ARRAY[pb, pc])->>'status', 'ok', 'batasi ke B dan C');
    DELETE FROM paket_latihan_produk WHERE id = pb;
    PERFORM pg_temp.tq_cek((SELECT berlaku_paket_latihan::text FROM kode_promo WHERE id = k2), 'true', 'masih ada cakupan: flag tetap');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(pg_temp.tq_akun('student'), pc, 'Q18KODE2')), 'ok', 'C lolos');

    -- Kode "semua paket" yang diatur Admin (flag hidup, tanpa baris) tidak terpengaruh penggantian cakupan.
    k3 := pg_temp.tq_promo('Q18KODE3', 'persen', 20, false);
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, k3, true, ARRAY[pc])->>'status', 'ok', 'batasi ke C');
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, k3, true, NULL)->>'status', 'ok', 'ganti ke semua paket');
    PERFORM pg_temp.tq_cek((SELECT berlaku_paket_latihan::text FROM kode_promo WHERE id = k3), 'true', 'semua paket: flag tetap hidup setelah penggantian Admin');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM kode_promo_paket_produk WHERE kode_promo_id = k3), '0', 'tanpa baris');
    -- Penggantian Admin tidak meninggalkan setelan transaksi yang mematikan penjaga.
    PERFORM pg_temp.tq_cek(coalesce(current_setting('latihan.atur_promo', true), ''), '', 'setelan transaksi dibersihkan');
    -- Menghapus kode promo sendiri (cascade) tidak galat.
    k2 := pg_temp.tq_promo('Q18KODE4', 'persen', 20, false);
    PERFORM pg_temp.tq_cek(latihan_atur_promo_paket(adm, k2, true, ARRAY[pc])->>'status', 'ok', 'batasi ke C');
    DELETE FROM kode_promo WHERE id = k2;
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM kode_promo_paket_produk WHERE kode_promo_id = k2), '0', 'cascade dari kode berjalan');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q18: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;

-- ======================= Q19: tagihan_menunggu memuat jumlah lama dan kode_diabaikan =======================
DO $$
DECLARE u UUID; a UUID; p UUID; r JSONB; k UUID;
BEGIN
  BEGIN
    PERFORM pg_temp.tq_netral();
    PERFORM pg_temp.tq_jual(true);
    a := pg_temp.tq_s('DRYRUN Q19a'); p := pg_temp.tq_produk('A', 'subtes', ARRAY[a], 60000);
    k := pg_temp.tq_promo('Q19KODE', 'persen', 50);
    u := pg_temp.tq_akun('student');
    r := pg_temp.tq_tagih(u, p);
    PERFORM pg_temp.tq_cek(r->>'status', 'ok', 'tagihan pertama tanpa kode');
    r := pg_temp.tq_tagih(u, p);
    PERFORM pg_temp.tq_cek(r->>'status', 'tagihan_menunggu', 'ulang tanpa kode');
    PERFORM pg_temp.tq_cek(r->>'jumlah', '60000', 'jumlah tagihan lama');
    PERFORM pg_temp.tq_cek(r->>'kode_diabaikan', 'false', 'tanpa kode baru: tidak ada yang diabaikan');
    r := pg_temp.tq_tagih(u, p, 'q19kode');
    PERFORM pg_temp.tq_cek(r->>'status', 'tagihan_menunggu', 'ulang dengan kode baru');
    PERFORM pg_temp.tq_cek(r->>'jumlah', '60000', 'jumlah tetap harga lama (kode tidak diterapkan)');
    PERFORM pg_temp.tq_cek(r->>'kode_diabaikan', 'true', 'kode baru diabaikan');
    PERFORM pg_temp.tq_cek((SELECT count(*)::text FROM payments WHERE user_id = u), '1', 'tetap satu tagihan');

    -- Tagihan lama sudah memakai kode yang sama: tidak ada yang diabaikan.
    u := pg_temp.tq_akun('student');
    PERFORM pg_temp.tq_cek(pg_temp.tq_st(pg_temp.tq_tagih(u, p, 'Q19KODE')), 'ok', 'tagihan dengan kode');
    r := pg_temp.tq_tagih(u, p, ' q19kode ');
    PERFORM pg_temp.tq_cek(r->>'status', 'tagihan_menunggu', 'ulang dengan kode yang sama');
    PERFORM pg_temp.tq_cek(r->>'jumlah', '30000', 'jumlah tagihan lama berdiskon');
    PERFORM pg_temp.tq_cek(r->>'kode_diabaikan', 'false', 'kode sama: tidak diabaikan');
    RAISE NOTICE 'PAKET 3B2 DRY-RUN [v2] Q19: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $$;
