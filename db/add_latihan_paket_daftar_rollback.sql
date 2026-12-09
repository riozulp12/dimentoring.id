-- Pembatalan db/add_latihan_paket_daftar.sql: kembali ke keadaan sesudah db/add_latihan_akses_selamanya.sql.
--
-- Yang dipulihkan: aturan CHECK isi produk (tanpa 'pilihan'), dua indeks unik "satu paket aktif per kunci", UNIQUE
-- latihan_akses.payment_id, penjaga harga lama, dan keempat RPC (simpan, beri akses, cabut) versi lama. Yang DIHAPUS:
-- trigger himpunan/pernyataan dan fungsi baru (latihan_kunci_paket, paket_latihan_jaga_himpunan, latihan_hapus_produk,
-- latihan_produk_dijual). Yang DIPERTAHANKAN (aditif, tidak merusak kode lama): kolom dijual_mulai, diarsipkan_pada,
-- grup_id dan tabel paket_latihan_produk_subtes beserta isinya, supaya tidak ada data yang hilang.
-- Catatan: paket yang sudah diarsipkan akan muncul lagi (nonaktif) di UI lama; akses bergrup dicabut satu per satu.
-- Rollback PR 2 (db/add_latihan_akses_rollback.sql) tidak tahu tabel himpunan: jalankan file ini LALU
--   DROP TABLE paket_latihan_produk_subtes;   -- hanya bila memang membatalkan PR 2 juga
-- sebelum rollback PR 2.
--
-- Pembatalan DITOLAK (RAISE) bila data baru tidak muat di aturan lama:
--   - ada paket berjenis 'pilihan';
--   - ada dua paket aktif berkunci sama (subtes+tingkat atau semua+tingkat) yang jendelanya beririsan atau tidak;
--   - ada satu pembayaran yang dipakai lebih dari satu baris latihan_akses.
-- Selesaikan dulu (hapus/nonaktifkan paket gabungan, nonaktifkan salah satu paket kembar), lalu ulangi.
--
-- Jalankan apa adanya (berakhir ROLLBACK = latihan); setelah yakin ganti baris terakhir ke COMMIT.

BEGIN;

DO $guard$
BEGIN
    IF EXISTS (SELECT 1 FROM paket_latihan_produk WHERE cakupan = 'pilihan') THEN
        RAISE EXCEPTION 'Masih ada paket berjenis pilihan (gabungan). Hapus paket itu dulu (latihan_hapus_produk) lalu ulangi.';
    END IF;
    IF EXISTS (SELECT 1 FROM paket_latihan_produk WHERE aktif AND cakupan = 'subtes' GROUP BY subtes_id, tingkat HAVING count(*) > 1)
       OR EXISTS (SELECT 1 FROM paket_latihan_produk WHERE aktif AND cakupan = 'semua' GROUP BY tingkat HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Masih ada dua paket aktif untuk cakupan dan tingkat yang sama. Nonaktifkan salah satunya dulu lalu ulangi.';
    END IF;
    IF EXISTS (SELECT 1 FROM latihan_akses WHERE payment_id IS NOT NULL GROUP BY payment_id HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Ada pembayaran yang memberi akses ke lebih dari satu baris (paket gabungan). Pembatalan ditolak.';
    END IF;
END $guard$;

-- Fungsi dan trigger baru dilepas lebih dulu.
DROP TRIGGER IF EXISTS trg_paket_latihan_subtes_jaga ON paket_latihan_produk_subtes;
DROP TRIGGER IF EXISTS trg_paket_latihan_himpunan ON paket_latihan_produk_subtes;
DROP TRIGGER IF EXISTS trg_paket_latihan_himpunan ON paket_latihan_produk;
DROP FUNCTION IF EXISTS paket_latihan_jaga_himpunan();
DROP FUNCTION IF EXISTS latihan_hapus_produk(UUID, UUID);
DROP FUNCTION IF EXISTS latihan_produk_dijual(DATE);

-- Aturan isi produk versi sebelumnya.
ALTER TABLE paket_latihan_produk DROP CONSTRAINT IF EXISTS paket_latihan_produk_isi_valid;
ALTER TABLE paket_latihan_produk ADD CONSTRAINT paket_latihan_produk_isi_valid CHECK (
    cakupan IN ('subtes', 'semua')
    AND (cakupan = 'subtes') = (subtes_id IS NOT NULL)
    AND tingkat IN ('reguler', 'hots')
    AND (harga_normal IS NULL OR harga_normal > 0)
    AND (harga_diskon IS NULL OR (harga_normal IS NOT NULL AND harga_diskon > 0 AND harga_diskon < harga_normal))
    AND (durasi_minimum_hari IS NULL OR durasi_minimum_hari BETWEEN 1 AND 3650)
    AND (NOT aktif OR harga_normal IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_paket_latihan_aktif_subtes
    ON paket_latihan_produk (subtes_id, tingkat) WHERE aktif AND cakupan = 'subtes';
CREATE UNIQUE INDEX IF NOT EXISTS uq_paket_latihan_aktif_semua
    ON paket_latihan_produk (tingkat) WHERE aktif AND cakupan = 'semua';

DROP INDEX IF EXISTS uq_latihan_akses_payment_subtes;
ALTER TABLE latihan_akses DROP CONSTRAINT IF EXISTS latihan_akses_payment_id_key;
ALTER TABLE latihan_akses ADD CONSTRAINT latihan_akses_payment_id_key UNIQUE (payment_id);

-- Penjaga harga lama (satu paket semua subtes vs total paket per subtes aktif).
CREATE OR REPLACE FUNCTION paket_latihan_jaga_harga()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('paket_latihan_harga', 0));
    IF EXISTS (
        SELECT 1 FROM paket_latihan_produk s
        WHERE s.aktif AND s.cakupan = 'semua'
          AND coalesce(s.harga_diskon, s.harga_normal) >= (
              SELECT coalesce(sum(coalesce(p.harga_diskon, p.harga_normal)), 0) FROM paket_latihan_produk p
              WHERE p.aktif AND p.cakupan = 'subtes' AND p.tingkat = s.tingkat)
    ) THEN
        RAISE EXCEPTION 'Harga paket semua subtes harus lebih murah daripada total harga paket per subtes yang aktif.'
            USING ERRCODE = 'LP001';
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_harga ON paket_latihan_produk;
CREATE TRIGGER trg_paket_latihan_jaga_harga
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_harga();

DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_harga ON paket_latihan_produk;
CREATE TRIGGER trg_paket_latihan_jaga_harga
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_harga();
DROP FUNCTION IF EXISTS latihan_kunci_paket(UUID);

-- RPC versi sebelumnya (simpan produk, beri akses, cabut akses).
-- p_produk_id NULL = produk baru. Untuk produk yang ada, cakupan/subtes/tingkat tidak bisa diubah.
-- Produk yang ada: hanya kunci yang ada di p_data yang diubah. Produk baru: yang tidak ada = kosong.
CREATE OR REPLACE FUNCTION latihan_simpan_produk(p_admin_id UUID, p_produk_id UUID, p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama paket_latihan_produk;
    v_baru paket_latihan_produk;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('paket_latihan_harga', 0));
    BEGIN
        IF p_produk_id IS NULL THEN
            v_baru.nama := nullif(btrim(p_data->>'nama'), '');
            INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, harga_diskon,
                                              berlaku_sampai, dijual_sampai, durasi_minimum_hari, aktif)
            VALUES (v_baru.nama, p_data->>'cakupan', (p_data->>'subtes_id')::uuid, coalesce(p_data->>'tingkat', 'reguler'),
                    (p_data->>'harga_normal')::int, (p_data->>'harga_diskon')::int,
                    (p_data->>'berlaku_sampai')::date, (p_data->>'dijual_sampai')::date,
                    (p_data->>'durasi_minimum_hari')::int, coalesce((p_data->>'aktif')::boolean, false))
            RETURNING * INTO v_baru;
        ELSE
            SELECT * INTO v_lama FROM paket_latihan_produk WHERE id = p_produk_id FOR UPDATE;
            IF NOT FOUND THEN
                RETURN jsonb_build_object('status', 'tidak_ditemukan');
            END IF;
            v_baru := v_lama;
            v_baru.nama := coalesce(nullif(btrim(p_data->>'nama'), ''), v_lama.nama);
            -- Kunci yang tidak dikirim = tetap; null yang dikirim = dikosongkan.
            IF p_data ? 'harga_normal' THEN v_baru.harga_normal := (p_data->>'harga_normal')::int; END IF;
            IF p_data ? 'harga_diskon' THEN v_baru.harga_diskon := (p_data->>'harga_diskon')::int; END IF;
            IF p_data ? 'berlaku_sampai' THEN v_baru.berlaku_sampai := (p_data->>'berlaku_sampai')::date; END IF;
            IF p_data ? 'dijual_sampai' THEN v_baru.dijual_sampai := (p_data->>'dijual_sampai')::date; END IF;
            IF p_data ? 'durasi_minimum_hari' THEN v_baru.durasi_minimum_hari := (p_data->>'durasi_minimum_hari')::int; END IF;
            IF p_data ? 'aktif' THEN v_baru.aktif := coalesce((p_data->>'aktif')::boolean, false); END IF;
            IF to_jsonb(v_baru) = to_jsonb(v_lama) THEN
                RETURN jsonb_build_object('status', 'tidak_berubah', 'produk_id', v_lama.id);
            END IF;
            UPDATE paket_latihan_produk SET
                nama = v_baru.nama, harga_normal = v_baru.harga_normal, harga_diskon = v_baru.harga_diskon,
                berlaku_sampai = v_baru.berlaku_sampai, dijual_sampai = v_baru.dijual_sampai,
                durasi_minimum_hari = v_baru.durasi_minimum_hari, aktif = v_baru.aktif, diubah_pada = clock_timestamp()
            WHERE id = p_produk_id
            RETURNING * INTO v_baru;
        END IF;
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
        VALUES (p_admin_id, 'simpan_produk', CASE WHEN p_produk_id IS NULL THEN NULL ELSE to_jsonb(v_lama) END, to_jsonb(v_baru));
    EXCEPTION
        WHEN SQLSTATE 'LP001' THEN
            RETURN jsonb_build_object('status', 'harga_melanggar');
        WHEN SQLSTATE 'LP002' THEN
            RETURN jsonb_build_object('status', 'tanggal_lampau');
        WHEN unique_violation THEN
            RETURN jsonb_build_object('status', 'bentrok');
        WHEN check_violation OR not_null_violation OR foreign_key_violation OR data_exception THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
    END;
    RETURN jsonb_build_object('status', 'ok', 'produk_id', v_baru.id);
END $$;

-- p_subtes_id NULL = semua subtes.
CREATE OR REPLACE FUNCTION latihan_beri_akses_admin(
    p_admin_id UUID, p_user_id UUID, p_subtes_id UUID, p_tingkat TEXT, p_berakhir_pada TIMESTAMPTZ,
    p_alasan TEXT, p_produk_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_akses latihan_akses;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF coalesce(btrim(p_alasan), '') = '' THEN
        RETURN jsonb_build_object('status', 'alasan_wajib');
    END IF;
    IF p_tingkat IS NULL OR p_tingkat NOT IN ('reguler', 'hots') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF p_berakhir_pada IS NULL OR p_berakhir_pada <= clock_timestamp() THEN
        RETURN jsonb_build_object('status', 'berakhir_lampau');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM user_roles r
                   WHERE r.user_id = p_user_id AND r.role_type::text = 'student' AND r.status::text = 'active') THEN
        RETURN jsonb_build_object('status', 'bukan_siswa');
    END IF;
    IF p_subtes_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM subtes s WHERE s.id = p_subtes_id AND s.kategori::text IN ('tps', 'literasi')) THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || p_user_id::text, 0));
    SELECT * INTO v_akses FROM latihan_akses a
    WHERE a.user_id = p_user_id AND a.sumber = 'admin' AND a.subtes_id IS NOT DISTINCT FROM p_subtes_id
      AND a.tingkat = p_tingkat AND a.berakhir_pada = p_berakhir_pada AND a.dicabut_pada IS NULL;
    IF FOUND THEN
        RETURN jsonb_build_object('status', 'sudah_ada', 'akses_id', v_akses.id);
    END IF;

    INSERT INTO latihan_akses (user_id, produk_id, cakupan, subtes_id, tingkat, sumber, berakhir_pada, dibuat_oleh)
    VALUES (p_user_id, p_produk_id, CASE WHEN p_subtes_id IS NULL THEN 'semua' ELSE 'subtes' END,
            p_subtes_id, p_tingkat, 'admin', p_berakhir_pada, p_admin_id)
    RETURNING * INTO v_akses;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (p_admin_id, 'beri_akses', to_jsonb(v_akses) || jsonb_build_object('alasan', btrim(p_alasan)));
    RETURN jsonb_build_object('status', 'ok', 'akses_id', v_akses.id);
END $$;

CREATE OR REPLACE FUNCTION latihan_cabut_akses(p_admin_id UUID, p_akses_id UUID, p_alasan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama latihan_akses;
    v_baru latihan_akses;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF coalesce(btrim(p_alasan), '') = '' THEN
        RETURN jsonb_build_object('status', 'alasan_wajib');
    END IF;
    SELECT * INTO v_lama FROM latihan_akses WHERE id = p_akses_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_lama.dicabut_pada IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'sudah_dicabut');
    END IF;
    UPDATE latihan_akses SET dicabut_pada = clock_timestamp(), dicabut_alasan = btrim(p_alasan)
    WHERE id = p_akses_id
    RETURNING * INTO v_baru;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
    VALUES (p_admin_id, 'cabut_akses', to_jsonb(v_lama), to_jsonb(v_baru));
    RETURN jsonb_build_object('status', 'ok', 'akses_id', p_akses_id);
END $$;

-- Pastikan hanya service_role yang boleh menjalankan.
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN ('paket_latihan_jaga_harga', 'latihan_simpan_produk', 'latihan_beri_akses_admin', 'latihan_cabut_akses')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

SELECT to_regprocedure('public.latihan_hapus_produk(uuid,uuid)') IS NULL AS fungsi_baru_sudah_lepas;

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
