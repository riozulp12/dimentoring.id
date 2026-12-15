-- Pembatalan db/add_latihan_3b1.sql. Mengembalikan fungsi ke versi sebelum PR 3b-1 dan membuang objek baru.
-- TIDAK membuang nilai enum 'paket_latihan' (PostgreSQL tidak mendukungnya; nilainya tidak berbahaya bila tidak dipakai).
-- AMAN: menolak berjalan bila sudah ada pembayaran paket_latihan atau data antrean refund/anomali/promo (supaya tidak ada uang yang
-- hilang tanpa jejak). Kosongkan/arsipkan datanya secara sadar dulu, lalu jalankan lagi.
-- Kolom enrollments.tanggal_daftar_awal: nilai yang sudah terisi DIKEMBALIKAN ke tanggal_daftar (tanggal asli) sebelum kolom dibuang,
-- supaya aturan bonus tidak bergeser.

BEGIN;

DO $cek$
BEGIN
    IF EXISTS (SELECT 1 FROM payments WHERE item_type::text = 'paket_latihan') THEN
        RAISE EXCEPTION 'Ada pembayaran paket_latihan. Selesaikan/arsipkan dulu sebelum pembatalan.';
    END IF;
    IF EXISTS (SELECT 1 FROM permintaan_refund) OR EXISTS (SELECT 1 FROM pembayaran_anomali)
       OR EXISTS (SELECT 1 FROM pemakaian_kode_promo) OR EXISTS (SELECT 1 FROM kode_promo_paket_produk) THEN
        RAISE EXCEPTION 'Tabel refund/anomali/pemakaian promo/cakupan promo berisi data. Arsipkan dulu sebelum pembatalan.';
    END IF;
END $cek$;

-- Tanggal daftar asli kembali ke kolom aslinya (hanya baris yang pernah direset).
UPDATE enrollments SET tanggal_daftar = tanggal_daftar_awal WHERE tanggal_daftar_awal IS NOT NULL;

DROP FUNCTION IF EXISTS enrollment_aktifkan_ulang(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS latihan_fulfill_pembayaran(uuid);
DROP FUNCTION IF EXISTS refund_ajukan(uuid, uuid, text);
DROP FUNCTION IF EXISTS refund_putuskan(uuid, uuid, boolean, text, numeric, text);
DROP FUNCTION IF EXISTS refund_tandai_selesai(uuid, uuid, text);
DROP FUNCTION IF EXISTS pakai_kode_promo(uuid, uuid);
DROP FUNCTION IF EXISTS latihan_promo_berlaku(uuid, uuid);
DROP FUNCTION IF EXISTS pembayaran_anomali_selesai(uuid, uuid, text);
DROP FUNCTION IF EXISTS tutup_anomali_otomatis(uuid, text);
DROP FUNCTION IF EXISTS catat_pembayaran_anomali(uuid, text, text);

-- Versi lama (sebelum PR 3b-1).
CREATE OR REPLACE FUNCTION latihan_sambungan(p_user_id UUID)
RETURNS TABLE (lama UUID, baru UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT l.id, b.id
    FROM enrollments l
    JOIN enrollments b ON b.user_id = l.user_id AND b.id <> l.id AND b.tanggal_daftar >= l.tanggal_daftar
    WHERE l.user_id = p_user_id
      AND l.alasan_keluar IN ('pindah_kelas', 'pindah_mode') AND l.tanggal_keluar IS NOT NULL
      AND b.tanggal_daftar <= l.tanggal_keluar + make_interval(days => latihan_bonus_hari());
$$;

CREATE OR REPLACE FUNCTION latihan_akhir_bonus(p_enrollment_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH milik AS (
        SELECT e.id, e.tanggal_daftar, e.tanggal_keluar, e.status_pembayaran,
               coalesce(e.jumlah_sesi_total, k.jumlah_sesi) AS total,
               latihan_enrollment_direfund(e.id) AS direfund
        FROM enrollments e
        JOIN kelas k ON k.id = e.kelas_id
        WHERE e.user_id = (SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)
    ), sambungan AS (
        SELECT s.lama, s.baru FROM latihan_sambungan((SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)) s
    ), rangkaian AS (
        SELECT r.enrollment_id AS id FROM latihan_rangkaian(p_enrollment_id) r
    ), anggota AS (
        SELECT m.* FROM milik m JOIN rangkaian r ON r.id = m.id
    ), seri AS (
        SELECT min(a.tanggal_daftar) AS mulai,
               bool_or(a.total >= latihan_ambang_sesi()) AS layak,
               bool_or(a.direfund) AS direfund
        FROM anggota a
    ), dasar AS (
        SELECT CASE
                   WHEN m.tanggal_keluar IS NOT NULL THEN m.tanggal_keluar + make_interval(days => latihan_bonus_hari())
                   WHEN t.terlaksana >= m.total THEN
                       (coalesce(t.terakhir, (m.tanggal_daftar AT TIME ZONE 'Asia/Jakarta')::date) + latihan_bonus_hari() + 1)
                           ::timestamp AT TIME ZONE 'Asia/Jakarta'
               END AS akhir
        FROM anggota m
        CROSS JOIN LATERAL (
            SELECT count(*) AS terlaksana,
                   max(coalesce(x.tanggal_dilaksanakan, (x.dikonfirmasi_mentor_pada AT TIME ZONE 'Asia/Jakarta')::date)) AS terakhir
            FROM sesi_kelas x
            WHERE x.enrollment_id = m.id AND x.dikonfirmasi_mentor AND x.status_siswa <> 'disangkal'
        ) t
        WHERE m.status_pembayaran = 'lunas'
          AND NOT EXISTS (SELECT 1 FROM sambungan n JOIN milik b ON b.id = n.baru
                          WHERE n.lama = m.id AND b.status_pembayaran = 'lunas')
    )
    SELECT CASE
               WHEN s.mulai IS NULL OR NOT s.layak OR s.direfund OR NOT EXISTS (SELECT 1 FROM dasar) THEN '-infinity'::timestamptz
               WHEN EXISTS (SELECT 1 FROM dasar d WHERE d.akhir IS NULL) THEN
                   CASE WHEN b.pada > clock_timestamp() THEN NULL ELSE b.pada END
               ELSE least((SELECT max(d.akhir) FROM dasar d), b.pada)
           END
    FROM seri s
    CROSS JOIN LATERAL (SELECT s.mulai + make_interval(days => latihan_bonus_maks_hari()) AS pada) b;
$$;

CREATE OR REPLACE FUNCTION latihan_akhir_bonus_asli(p_enrollment_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH milik AS (
        SELECT e.id, e.tanggal_daftar, e.tanggal_keluar, e.status_pembayaran,
               coalesce(e.jumlah_sesi_total, k.jumlah_sesi) AS total,
               latihan_enrollment_direfund(e.id) AS direfund
        FROM enrollments e
        JOIN kelas k ON k.id = e.kelas_id
        WHERE e.user_id = (SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)
    ), sambungan AS (
        SELECT s.lama, s.baru FROM latihan_sambungan((SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)) s
    ), rangkaian AS (
        SELECT r.enrollment_id AS id FROM latihan_rangkaian(p_enrollment_id) r
    ), anggota AS (
        SELECT m.* FROM milik m JOIN rangkaian r ON r.id = m.id
    ), seri AS (
        SELECT min(a.tanggal_daftar) AS mulai,
               bool_or(a.total >= latihan_ambang_sesi()) AS layak
        FROM anggota a
    ), dasar AS (
        SELECT CASE
                   -- Keluar karena REFUND: tanggal_keluar TIDAK dipakai (refund tidak memperpendek masa); diperlakukan seperti
                   -- pendaftaran yang masih berjalan, jadi jendelanya sampai sekarang / batas keras (sama dengan jalur
                   -- payments.refunded dan alasan refund tanpa tanggal).
                   WHEN m.direfund THEN NULL
                   WHEN m.tanggal_keluar IS NOT NULL THEN m.tanggal_keluar + make_interval(days => latihan_bonus_hari())
                   WHEN t.terlaksana >= m.total THEN
                       (coalesce(t.terakhir, (m.tanggal_daftar AT TIME ZONE 'Asia/Jakarta')::date) + latihan_bonus_hari() + 1)
                           ::timestamp AT TIME ZONE 'Asia/Jakarta'
               END AS akhir
        FROM anggota m
        CROSS JOIN LATERAL (
            SELECT count(*) AS terlaksana,
                   max(coalesce(x.tanggal_dilaksanakan, (x.dikonfirmasi_mentor_pada AT TIME ZONE 'Asia/Jakarta')::date)) AS terakhir
            FROM sesi_kelas x
            WHERE x.enrollment_id = m.id AND x.dikonfirmasi_mentor AND x.status_siswa <> 'disangkal'
        ) t
        WHERE m.status_pembayaran = 'lunas'
          AND NOT EXISTS (SELECT 1 FROM sambungan n JOIN milik b ON b.id = n.baru
                          WHERE n.lama = m.id AND b.status_pembayaran = 'lunas')
    )
    SELECT CASE
               WHEN s.mulai IS NULL OR NOT s.layak OR NOT EXISTS (SELECT 1 FROM dasar) THEN '-infinity'::timestamptz
               WHEN EXISTS (SELECT 1 FROM dasar d WHERE d.akhir IS NULL) THEN
                   CASE WHEN b.pada > clock_timestamp() THEN NULL ELSE b.pada END
               ELSE least((SELECT max(d.akhir) FROM dasar d), b.pada)
           END
    FROM seri s
    CROSS JOIN LATERAL (SELECT s.mulai + make_interval(days => latihan_bonus_maks_hari()) AS pada) b;
$$;

CREATE OR REPLACE FUNCTION latihan_hapus_produk(p_admin_id UUID, p_produk_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama paket_latihan_produk;
    v_baru paket_latihan_produk;
    v_ids UUID[];
    v_dipakai BOOLEAN;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_produk_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('paket_latihan_harga', 0));
    BEGIN
        SELECT * INTO v_lama FROM paket_latihan_produk WHERE id = p_produk_id AND diarsipkan_pada IS NULL FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('status', 'tidak_ditemukan');
        END IF;
        v_ids := ARRAY(SELECT l.subtes_id FROM paket_latihan_produk_subtes l WHERE l.produk_id = p_produk_id ORDER BY l.subtes_id);
        v_dipakai := EXISTS (SELECT 1 FROM latihan_akses a WHERE a.produk_id = p_produk_id)
                  OR EXISTS (SELECT 1 FROM payments y WHERE y.item_type::text = 'lainnya' AND y.item_id = p_produk_id)
                  OR EXISTS (SELECT 1 FROM log_paket_latihan g
                             WHERE g.aksi NOT IN ('simpan_produk', 'hapus_produk', 'arsip_produk')
                               AND (g.nilai_baru->>'produk_id' = p_produk_id::text OR g.nilai_lama->>'produk_id' = p_produk_id::text));
        IF v_dipakai THEN
            UPDATE paket_latihan_produk SET aktif = false, diarsipkan_pada = clock_timestamp(), diubah_pada = clock_timestamp()
            WHERE id = p_produk_id RETURNING * INTO v_baru;
            INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
            VALUES (p_admin_id, 'arsip_produk', to_jsonb(v_lama) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)),
                    to_jsonb(v_baru) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)));
        ELSE
            DELETE FROM paket_latihan_produk WHERE id = p_produk_id;
            INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama)
            VALUES (p_admin_id, 'hapus_produk', to_jsonb(v_lama) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)));
        END IF;
    END;
    RETURN jsonb_build_object('status', 'ok', 'hasil', CASE WHEN v_dipakai THEN 'diarsipkan' ELSE 'dihapus' END);
END $$;

CREATE OR REPLACE FUNCTION latihan_anonimkan_akun(p_user_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_anon UUID[];
    v_a UUID;
    v_sesi INT;
    v_sisa INT;
BEGIN
    IF p_user_id IS NULL THEN
        RETURN 0;
    END IF;

    SELECT coalesce(array_agg(DISTINCT s.asal_anon_id ORDER BY s.asal_anon_id), ARRAY[]::UUID[]) INTO v_anon
    FROM latihan_sesi s
    WHERE s.pemilik_tipe = 'siswa' AND s.pemilik_id = p_user_id AND s.asal_anon_id IS NOT NULL;

    FOREACH v_a IN ARRAY v_anon LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended('latihan:anon:' || v_a::text, 0));
    END LOOP;
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:siswa:' || p_user_id::text, 0));

    -- Baca ulang sesudah kunci: klaim yang selesai selagi menunggu ikut terhitung.
    SELECT coalesce(array_agg(DISTINCT s.asal_anon_id ORDER BY s.asal_anon_id), ARRAY[]::UUID[]) INTO v_anon
    FROM latihan_sesi s
    WHERE s.pemilik_tipe = 'siswa' AND s.pemilik_id = p_user_id AND s.asal_anon_id IS NOT NULL;

    -- Sisa sesi anonim dari browser yang pernah diklaim (harus lebih dulu: asal_anon_id masih terisi).
    UPDATE latihan_sesi
    SET pemilik_tipe = 'dihapus', pemilik_id = gen_random_uuid(), asal_anon_id = NULL
    WHERE pemilik_tipe = 'anon' AND pemilik_id = ANY (v_anon);
    GET DIAGNOSTICS v_sisa = ROW_COUNT;

    -- Sesi milik akun. gen_random_uuid() dievaluasi per baris.
    UPDATE latihan_sesi
    SET pemilik_tipe = 'dihapus', pemilik_id = gen_random_uuid(), asal_anon_id = NULL
    WHERE pemilik_tipe = 'siswa' AND pemilik_id = p_user_id;
    GET DIAGNOSTICS v_sesi = ROW_COUNT;

    -- Penghitung batas laju yang kuncinya memuat id akun / id anonim yang diklaim.
    DELETE FROM latihan_laju l
    WHERE l.kunci LIKE 'latihan-%:siswa:' || p_user_id::text
       OR l.kunci IN ('ganti-password:akun:' || p_user_id::text, 'buat-password:akun:' || p_user_id::text)
       OR EXISTS (SELECT 1 FROM unnest(v_anon) AS a(id) WHERE l.kunci LIKE 'latihan-%:anon:' || a.id::text);

    -- Log Paket Latihan (beri_akses / cabut_akses / bonus_kelas) memuat user_id dan teks alasan Admin di JSON-nya.
    UPDATE log_paket_latihan g
    SET nilai_lama = latihan_log_anonim(g.nilai_lama, p_user_id),
        nilai_baru = latihan_log_anonim(g.nilai_baru, p_user_id)
    WHERE g.nilai_lama->>'user_id' = p_user_id::text OR g.nilai_baru->>'user_id' = p_user_id::text
       OR g.nilai_lama->>'dibuat_oleh' = p_user_id::text OR g.nilai_baru->>'dibuat_oleh' = p_user_id::text;

    RETURN v_sesi + v_sisa;
END $$;

DROP TABLE IF EXISTS permintaan_refund;
DROP TABLE IF EXISTS pembayaran_anomali;
DROP TABLE IF EXISTS pemakaian_kode_promo;
DROP TABLE IF EXISTS kode_promo_paket_produk;
ALTER TABLE kode_promo DROP COLUMN IF EXISTS berlaku_paket_latihan;
ALTER TABLE enrollments DROP COLUMN IF EXISTS tanggal_daftar_awal;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_paket_latihan_snapshot;
ALTER TABLE payments DROP COLUMN IF EXISTS item_snapshot;

DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'latihan_hapus_produk', 'latihan_sambungan', 'latihan_akhir_bonus', 'latihan_akhir_bonus_asli', 'latihan_anonimkan_akun')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

ROLLBACK;  -- ganti ke COMMIT setelah yakin
