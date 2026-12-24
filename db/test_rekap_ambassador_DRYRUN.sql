-- Skenario uji DRY-RUN untuk db/rekap_ambassador.sql.
--
-- CARA: tempel file ini UTUH ke Supabase SQL Editor, jalankan SEKALI. "Success. No rows returned" = LULUS.
--       Galat "DRY-RUN GAGAL: ..." = tidak lulus (tidak ada yang berubah).
--
-- Berdiri sendiri: fungsi (salinan persis dari migrasinya), fungsi bantu (pg_temp, berawalan rk_), dan data tiruan
-- (tahun 1990, nama berawalan unik) dibuat di dalam satu sub-transaksi yang SELALU dibatalkan lewat SIDR2.

DO $dryrun$
DECLARE
    a UUID; b UUID; c UUID; adm UUID; hadiah UUID; u UUID; ref UUID; i INT; h JSONB; d JSONB; f TEXT;
    tag TEXT := 'zzrk' || replace(gen_random_uuid()::text, '-', '');
BEGIN
  BEGIN  -- pembungkus: semua di bawah ini dibatalkan
    -- ============ definisi yang diuji (salinan db/rekap_ambassador.sql) ============
    EXECUTE $ddl$
CREATE OR REPLACE FUNCTION rekap_ambassador(p_dari DATE, p_sampai DATE, p_cari TEXT, p_limit INT, p_offset INT) RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH r AS (
        SELECT id, referrer_id, referee_id, status, ditandai_tinjau, tanggal_daftar
          FROM referrals
         WHERE (p_dari IS NULL OR tanggal_daftar >= p_dari::timestamp AT TIME ZONE 'Asia/Jakarta')
           AND (p_sampai IS NULL OR tanggal_daftar < (p_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
    ),
    ajak AS (
        -- 'tidak_valid' (perangkat sama atau ditolak Admin) tidak dihitung sebagai pendaftar maupun pembeli.
        SELECT r.referrer_id,
               count(*) FILTER (WHERE r.status <> 'tidak_valid') AS pendaftar,
               count(*) FILTER (WHERE r.status <> 'tidak_valid'
                   AND EXISTS (SELECT 1 FROM assessments a WHERE a.user_id = r.referee_id)) AS cek_peluang,
               count(*) FILTER (WHERE r.status <> 'tidak_valid'
                   AND EXISTS (SELECT 1 FROM payments p WHERE p.user_id = r.referee_id AND p.item_type = 'kelas' AND p.status = 'berhasil')) AS pembeli,
               count(*) FILTER (WHERE r.ditandai_tinjau
                   AND EXISTS (SELECT 1 FROM referral_rewards w WHERE w.referral_id = r.id AND w.status_pencairan = 'ditahan')) AS tinjauan,
               max(r.tanggal_daftar) AS terakhir
          FROM r GROUP BY r.referrer_id
    ),
    poin AS (
        SELECT r.referrer_id,
               sum(w.nominal_atau_poin) FILTER (WHERE w.status_pencairan IN ('tertunda', 'ditahan')) AS pending,
               sum(w.nominal_atau_poin) FILTER (WHERE w.status_pencairan = 'cair') AS aktif
          FROM r JOIN referral_rewards w ON w.referral_id = r.id AND w.penerima = 'referrer'
         GROUP BY r.referrer_id
    ),
    tukar AS (
        -- Penukaran tidak terikat ke referral: dihitung per akun menurut tanggal penukaran.
        SELECT user_id, sum(poin_terpakai) AS dicairkan
          FROM reward_redemptions
         WHERE status = 'selesai'
           AND (p_dari IS NULL OR tanggal >= p_dari::timestamp AT TIME ZONE 'Asia/Jakarta')
           AND (p_sampai IS NULL OR tanggal < (p_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
         GROUP BY user_id
    ),
    semua AS (
        SELECT u.id, u.nama, u.kode_referral AS kode, u.referral_click_count AS klik,
               coalesce(j.pendaftar, 0) AS pendaftar, coalesce(j.cek_peluang, 0) AS cek_peluang,
               coalesce(j.pembeli, 0) AS pembeli, coalesce(j.tinjauan, 0) AS tinjauan,
               coalesce(n.pending, 0) AS poin_pending, coalesce(n.aktif, 0) AS poin_aktif,
               coalesce(t.dicairkan, 0) AS poin_dicairkan, j.terakhir
          FROM users u
          LEFT JOIN ajak j ON j.referrer_id = u.id
          LEFT JOIN poin n ON n.referrer_id = u.id
          LEFT JOIN tukar t ON t.user_id = u.id
         -- Klik tidak bertanggal: akun yang hanya punya klik muncul bila periode kosong.
         WHERE j.referrer_id IS NOT NULL OR (p_dari IS NULL AND p_sampai IS NULL AND u.referral_click_count > 0)
    ),
    cocok AS (
        SELECT * FROM semua
         WHERE coalesce(btrim(p_cari), '') = ''
            OR strpos(lower(nama), lower(btrim(p_cari))) > 0
            OR strpos(lower(coalesce(kode, '')), lower(btrim(p_cari))) > 0
    ),
    halaman AS (
        SELECT * FROM cocok
         ORDER BY pembeli DESC, pendaftar DESC, klik DESC, nama, id
         LIMIT least(greatest(coalesce(p_limit, 25), 1), 100) OFFSET greatest(coalesce(p_offset, 0), 0)
    )
    SELECT jsonb_build_object(
        'total', (SELECT count(*) FROM cocok),
        'ringkasan', (SELECT jsonb_build_object(
                          'pengajak', count(*), 'pendaftar', coalesce(sum(pendaftar), 0), 'pembeli', coalesce(sum(pembeli), 0),
                          'poin_pending', coalesce(sum(poin_pending), 0), 'poin_aktif', coalesce(sum(poin_aktif), 0),
                          'poin_dicairkan', coalesce(sum(poin_dicairkan), 0))
                        FROM semua),
        'baris', (SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.pembeli DESC, h.pendaftar DESC, h.klik DESC, h.nama, h.id), '[]'::jsonb)
                    FROM halaman h));
$$;
$ddl$;
    EXECUTE $ddl$
CREATE OR REPLACE FUNCTION rekap_ambassador_diajak(p_referrer UUID, p_dari DATE, p_sampai DATE) RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.tanggal_daftar DESC, x.id), '[]'::jsonb)
      FROM (
        SELECT r.id, u.nama, u.nama_panggilan, r.status, r.tanggal_daftar,
               EXISTS (SELECT 1 FROM assessments a WHERE a.user_id = r.referee_id) AS cek_peluang,
               EXISTS (SELECT 1 FROM payments p WHERE p.user_id = r.referee_id AND p.item_type = 'kelas' AND p.status = 'berhasil') AS beli,
               w.nominal_atau_poin AS poin, w.status_pencairan AS status_poin
          FROM referrals r
          JOIN users u ON u.id = r.referee_id
          LEFT JOIN referral_rewards w ON w.referral_id = r.id AND w.penerima = 'referrer'
         WHERE r.referrer_id = p_referrer
           AND (p_dari IS NULL OR r.tanggal_daftar >= p_dari::timestamp AT TIME ZONE 'Asia/Jakarta')
           AND (p_sampai IS NULL OR r.tanggal_daftar < (p_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
         ORDER BY r.tanggal_daftar DESC, r.id
         LIMIT 500
      ) x;
$$;
$ddl$;
    EXECUTE $ddl$
REVOKE ALL ON FUNCTION rekap_ambassador(DATE, DATE, TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION rekap_ambassador(DATE, DATE, TEXT, INT, INT) TO service_role;
REVOKE ALL ON FUNCTION rekap_ambassador_diajak(UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION rekap_ambassador_diajak(UUID, DATE, DATE) TO service_role;
$ddl$;

    -- ============ fungsi bantu ============
    EXECUTE $ddl$
CREATE FUNCTION pg_temp.rk_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: % — diharapkan %, dapat %', p_pesan, coalesce(p_harap, '<NULL>'), coalesce(p_dapat, '<NULL>');
    END IF;
END $$;
-- Klik akun asli tidak boleh ikut menentukan hasil tanpa periode (ikut dibatalkan).
CREATE FUNCTION pg_temp.rk_netral() RETURNS VOID LANGUAGE sql AS $$
    UPDATE users SET referral_click_count = 0 WHERE referral_click_count > 0;
$$;
CREATE FUNCTION pg_temp.rk_akun(p_nama TEXT, p_klik INT DEFAULT 0) RETURNS UUID LANGUAGE sql AS $$
    INSERT INTO users (nama, email, referral_click_count)
    VALUES (p_nama, 'dryrun-rk-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', p_klik) RETURNING id;
$$;
-- Satu yang diajak. p_poin NULL = tanpa baris poin.
CREATE FUNCTION pg_temp.rk_ajak(p_pengajak UUID, p_tanggal TIMESTAMPTZ, p_cek BOOLEAN, p_bayar TEXT,
                                p_poin INT, p_status_poin TEXT, p_status TEXT DEFAULT 'terdaftar') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_b UUID; v_ref UUID;
BEGIN
    v_b := pg_temp.rk_akun('Diajak Rahasia');
    INSERT INTO referrals (referrer_id, referee_id, kode_referral, tanggal_daftar, status, ditandai_tinjau, referee_device_hash, referee_ip_hash)
    VALUES (p_pengajak, v_b, 'DRYRUNRK', p_tanggal, p_status::referral_status, coalesce(p_status_poin = 'ditahan', false), 'hash-perangkat', 'hash-ip')
    RETURNING id INTO v_ref;
    IF p_cek THEN
        INSERT INTO assessments (user_id, jalur, input_data) VALUES (v_b, 'snbt', '{}'), (v_b, 'snbt', '{}');
    END IF;
    IF p_bayar IS NOT NULL THEN
        INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status)
        VALUES (v_b, 'kelas', gen_random_uuid(), 1000, 1000, p_bayar::payment_status),
               (v_b, 'kelas', gen_random_uuid(), 1000, 1000, p_bayar::payment_status);
    END IF;
    IF p_poin IS NOT NULL THEN
        INSERT INTO referral_rewards (referral_id, penerima, jenis_reward, nominal_atau_poin, status_pencairan)
        VALUES (v_ref, 'referrer', 'poin', p_poin, p_status_poin::reward_pencairan_status),
               (v_ref, 'referee', 'poin', 9999, p_status_poin::reward_pencairan_status);
    END IF;
    RETURN v_ref;
END $$;
$ddl$;

    PERFORM pg_temp.rk_netral();

    -- A: 2 pembeli, B: 1 pembeli, C: hanya klik.
    a := pg_temp.rk_akun(tag || ' A', 7);
    b := pg_temp.rk_akun(tag || ' B');
    c := pg_temp.rk_akun(tag || ' C', 3);
    PERFORM pg_temp.rk_ajak(a, '1990-03-01 10:00+07', true,  'berhasil', 500, 'cair');
    PERFORM pg_temp.rk_ajak(a, '1990-03-02 10:00+07', false, 'berhasil', 150, 'ditahan');
    PERFORM pg_temp.rk_ajak(a, '1990-03-03 10:00+07', true,  'gagal',    100, 'tertunda');
    PERFORM pg_temp.rk_ajak(a, '1990-03-04 10:00+07', false, 'refunded', 80,  'ditarik');
    PERFORM pg_temp.rk_ajak(a, '1990-03-05 23:59+07', true,  'berhasil', NULL, NULL, 'tidak_valid');
    PERFORM pg_temp.rk_ajak(b, '1990-03-31 23:30+07', false, 'berhasil', 200, 'cair');
    PERFORM pg_temp.rk_ajak(b, '1990-04-01 00:30+07', false, NULL, NULL, NULL);
    adm := pg_temp.rk_akun('Admin uji');
    INSERT INTO reward_catalog (nama_reward, biaya_poin, stok_atau_anggaran_tersisa, dikelola_oleh_admin_id)
    VALUES ('DRYRUN rk', 1, 1, adm) RETURNING id INTO hadiah;
    INSERT INTO reward_redemptions (user_id, reward_catalog_id, poin_terpakai, status, tanggal)
    VALUES (a, hadiah, 300, 'selesai', '1990-03-10'), (a, hadiah, 40, 'diproses', '1990-03-10'), (a, hadiah, 50, 'gagal', '1990-03-10');

    -- R1: periode Maret 1990 (batas hari WIB).
    h := rekap_ambassador('1990-03-01', '1990-03-31', NULL, 25, 0);
    PERFORM pg_temp.rk_cek(h->>'total', '2', 'R1 jumlah pengajak');
    PERFORM pg_temp.rk_cek(concat_ws('/', h#>>'{baris,0,klik}', h#>>'{baris,0,pendaftar}', h#>>'{baris,0,cek_peluang}',
        h#>>'{baris,0,pembeli}', h#>>'{baris,0,tinjauan}'), '7/4/2/2/1', 'R1 hitungan A');
    PERFORM pg_temp.rk_cek(concat_ws('/', (h#>>'{baris,0,poin_pending}')::numeric::int, (h#>>'{baris,0,poin_aktif}')::numeric::int,
        h#>>'{baris,0,poin_dicairkan}'), '250/500/300', 'R1 poin A');
    PERFORM pg_temp.rk_cek(h#>>'{baris,1,pendaftar}', '1', 'R1 B tanpa 1 April');
    PERFORM pg_temp.rk_cek(concat_ws('/', h#>>'{ringkasan,pengajak}', h#>>'{ringkasan,pendaftar}', h#>>'{ringkasan,pembeli}',
        (h#>>'{ringkasan,poin_pending}')::numeric::int, (h#>>'{ringkasan,poin_aktif}')::numeric::int, h#>>'{ringkasan,poin_dicairkan}'),
        '2/5/3/250/700/300', 'R1 ringkasan');

    -- R2: tanpa periode, akun yang hanya punya klik ikut; pencarian nama; pagination.
    h := rekap_ambassador(NULL, NULL, upper(tag), 2, 0);
    PERFORM pg_temp.rk_cek(concat_ws('/', h->>'total', jsonb_array_length(h->'baris'), h#>>'{baris,0,id}'), '3/2/' || a, 'R2 halaman 1');
    h := rekap_ambassador(NULL, NULL, tag, 2, 2);
    PERFORM pg_temp.rk_cek(concat_ws('/', jsonb_array_length(h->'baris'), h#>>'{baris,0,id}', h#>>'{baris,0,klik}', h#>>'{baris,0,pendaftar}'),
        concat_ws('/', 1, c, 3, 0), 'R2 halaman 2');
    PERFORM pg_temp.rk_cek(rekap_ambassador(NULL, NULL, '%', 25, 0)->>'total', '0', 'R2 % bukan pola');

    -- R3: daftar yang diajak; tanpa email, nomor WA, atau hash.
    d := rekap_ambassador_diajak(a, '1990-03-01', '1990-03-31');
    PERFORM pg_temp.rk_cek(jsonb_array_length(d)::text, '5', 'R3 jumlah');
    PERFORM pg_temp.rk_cek(concat_ws('/', d#>>'{4,cek_peluang}', d#>>'{4,beli}', d#>>'{4,status_poin}'), 'true/true/cair', 'R3 baris tertua');
    PERFORM pg_temp.rk_cek((SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(d->0) k),
        'beli,cek_peluang,id,nama,nama_panggilan,poin,status,status_poin,tanggal_daftar', 'R3 kolom');

    -- R4: hanya service_role.
    FOREACH f IN ARRAY ARRAY['rekap_ambassador(date,date,text,int,int)', 'rekap_ambassador_diajak(uuid,date,date)'] LOOP
        PERFORM pg_temp.rk_cek(has_function_privilege('anon', f, 'EXECUTE')::text, 'false', 'R4 anon ' || f);
        PERFORM pg_temp.rk_cek(has_function_privilege('authenticated', f, 'EXECUTE')::text, 'false', 'R4 authenticated ' || f);
        PERFORM pg_temp.rk_cek(has_function_privilege('service_role', f, 'EXECUTE')::text, 'true', 'R4 service_role ' || f);
    END LOOP;

    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $dryrun$;
