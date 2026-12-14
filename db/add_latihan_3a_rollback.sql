-- Rollback db/add_latihan_3a.sql: kembali ke keadaan db/add_latihan_paket_daftar.sql (PR 2).
--   * Penjaga harga lama dipasang kembali (fungsi paket_latihan_jaga_harga + trigger; penjaga bentrok digabung di dalamnya
--     seperti semula), latihan_simpan_produk / latihan_hapus_produk kembali memeriksa harga, latihan_mulai kembali ke versi
--     tanpa kuota bonus, latihan_anonimkan_akun kembali tanpa langkah log.
--   * Fungsi masa bonus (latihan_masa_bonus, latihan_akhir_bonus_asli, latihan_bonus_terpakai_sejak, dst.) dibuang.
--   * Kolom pengaturan_latihan.bonus_kuota_soal dan latihan_sesi.memakai_bonus_kelas dihapus (sesi bonus kembali biasa).
--   * TIDAK bisa dipulihkan: JSON log_paket_latihan yang sudah dianonimkan oleh latihan_anonimkan_akun.
--   * Penjaga harga baru bekerja pada penulisan berikutnya: paket gabungan yang sudah tersimpan dengan harga >= jumlah satuan
--     tetap ada sampai diubah (lalu ditolak LP001). Periksa daftar paket sebelum menjalankan ini bila perlu.
-- Berakhir ROLLBACK (latihan); ganti ke COMMIT setelah yakin.

BEGIN;

-- Idempoten: aman dijalankan ulang (tanpa 3a terpasang, semuanya menjadi tanpa efek).

-- ---------------------------------------------------------------- penjaga harga kembali
CREATE OR REPLACE FUNCTION paket_latihan_jaga_harga()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_a TEXT;
    v_b TEXT;
    g RECORD;
    v_total BIGINT;
    v_tanpa TEXT;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('paket_latihan_harga', 0));

    SELECT a.nama, b.nama INTO v_a, v_b
    FROM paket_latihan_produk a
    JOIN paket_latihan_produk b ON a.id < b.id
    WHERE a.aktif AND b.aktif
      AND latihan_kunci_paket(a.id) = latihan_kunci_paket(b.id)
      AND coalesce(a.dijual_mulai, '-infinity'::date) <= coalesce(b.dijual_sampai, 'infinity'::date)
      AND coalesce(b.dijual_mulai, '-infinity'::date) <= coalesce(a.dijual_sampai, 'infinity'::date)
    ORDER BY a.dibuat_pada, a.id
    LIMIT 1;
    IF v_a IS NOT NULL THEN
        RAISE EXCEPTION 'Paket "%" bentrok dengan paket "%": keduanya aktif untuk cakupan dan tingkat yang sama dan jendela penjualannya tumpang tindih. Ubah tanggal penjualan salah satunya atau nonaktifkan salah satunya.', v_a, v_b
            USING ERRCODE = 'LP003';
    END IF;

    FOR g IN
        SELECT p.* FROM paket_latihan_produk p
        WHERE p.aktif AND p.cakupan IN ('pilihan', 'semua')
          AND (p.cakupan = 'semua' OR EXISTS (SELECT 1 FROM paket_latihan_produk_subtes l WHERE l.produk_id = p.id))
        ORDER BY p.dibuat_pada, p.id
    LOOP
        WITH himpunan AS (
            SELECT l.subtes_id FROM paket_latihan_produk_subtes l WHERE g.cakupan = 'pilihan' AND l.produk_id = g.id
            UNION
            SELECT s.subtes_id FROM paket_latihan_produk s
            WHERE g.cakupan = 'semua' AND s.aktif AND s.cakupan = 'subtes' AND s.tingkat = g.tingkat
              AND coalesce(s.dijual_mulai, '-infinity'::date) <= coalesce(g.dijual_sampai, 'infinity'::date)
              AND coalesce(g.dijual_mulai, '-infinity'::date) <= coalesce(s.dijual_sampai, 'infinity'::date)
        ), termurah AS (
            SELECT h.subtes_id,
                   (SELECT min(coalesce(s.harga_diskon, s.harga_normal)) FROM paket_latihan_produk s
                    WHERE s.aktif AND s.cakupan = 'subtes' AND s.tingkat = g.tingkat AND s.subtes_id = h.subtes_id
                      AND coalesce(s.dijual_mulai, '-infinity'::date) <= coalesce(g.dijual_sampai, 'infinity'::date)
                      AND coalesce(g.dijual_mulai, '-infinity'::date) <= coalesce(s.dijual_sampai, 'infinity'::date)) AS harga
            FROM himpunan h
        )
        SELECT coalesce(sum(t.harga), 0),
               string_agg(sb.nama, ', ' ORDER BY sb.nama) FILTER (WHERE t.harga IS NULL)
        INTO v_total, v_tanpa
        FROM termurah t JOIN subtes sb ON sb.id = t.subtes_id;

        IF g.cakupan = 'pilihan' AND v_tanpa IS NOT NULL THEN
            RAISE EXCEPTION 'Paket "%": subtes % belum punya paket satuan aktif yang dijual pada jendela yang sama, jadi harganya tidak bisa dibandingkan. Aktifkan paket satuannya dulu.', g.nama, v_tanpa
                USING ERRCODE = 'LP001';
        END IF;
        IF coalesce(g.harga_diskon, g.harga_normal) >= v_total THEN
            RAISE EXCEPTION 'Harga paket "%" (Rp%) harus lebih murah daripada total harga paket per subtes yang berlaku bersamaan (Rp%).',
                g.nama, coalesce(g.harga_diskon, g.harga_normal), v_total
                USING ERRCODE = 'LP001';
        END IF;
    END LOOP;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_bentrok ON paket_latihan_produk;
DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_harga ON paket_latihan_produk;
CREATE TRIGGER trg_paket_latihan_jaga_harga
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_harga();

DROP TRIGGER IF EXISTS trg_paket_latihan_subtes_jaga ON paket_latihan_produk_subtes;
CREATE TRIGGER trg_paket_latihan_subtes_jaga
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk_subtes
    FOR EACH STATEMENT EXECUTE FUNCTION paket_latihan_jaga_harga();

DROP FUNCTION IF EXISTS paket_latihan_jaga_bentrok();

-- ---------------------------------------------------------------- simpan dan hapus kembali memeriksa harga
-- p_produk_id NULL = produk baru. Kunci p_data: nama, cakupan, subtes_id ('subtes'), subtes_ids (array, 'pilihan'), tingkat,
-- harga_normal, harga_diskon, berlaku_sampai, dijual_mulai, dijual_sampai, durasi_minimum_hari, aktif.
-- Produk baru: kunci yang tidak ada = kosong (aktif = false). Produk yang ada: hanya kunci yang ada di p_data yang
-- diubah (null = dikosongkan); cakupan/subtes/tingkat tidak bisa diubah. Status: ok | tidak_berubah | bukan_admin |
-- tidak_ditemukan | input_tidak_valid | harga_melanggar | tanggal_lampau | bentrok (galat spesifik ada di 'pesan').
CREATE OR REPLACE FUNCTION latihan_simpan_produk(p_admin_id UUID, p_produk_id UUID, p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama paket_latihan_produk;
    v_baru paket_latihan_produk;
    v_cakupan TEXT;
    v_ids UUID[];
    v_ids_lama UUID[];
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
            IF coalesce(btrim(p_data->>'nama'), '') = '' THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Nama paket wajib diisi.');
            END IF;
            v_cakupan := p_data->>'cakupan';
            IF v_cakupan IS NULL OR v_cakupan NOT IN ('subtes', 'pilihan', 'semua') THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Pilih jenis cakupan paket.');
            END IF;
            IF coalesce(p_data->>'tingkat', 'reguler') NOT IN ('reguler', 'hots') THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Tingkat harus reguler atau HOTS.');
            END IF;
            IF v_cakupan = 'subtes' THEN
                v_ids := ARRAY[(p_data->>'subtes_id')::uuid];
            ELSIF v_cakupan = 'pilihan' THEN
                v_ids := ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(p_data->'subtes_ids') x);
                IF cardinality(v_ids) <> (SELECT count(DISTINCT u) FROM unnest(v_ids) u) THEN
                    RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Subtes tidak boleh dipilih dua kali.');
                END IF;
                IF cardinality(v_ids) NOT BETWEEN 2 AND 6 THEN
                    RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Paket gabungan berisi 2 sampai 6 subtes.');
                END IF;
            ELSE
                v_ids := ARRAY[]::uuid[];
            END IF;
            IF v_cakupan <> 'semua' AND (SELECT count(*) FROM subtes s WHERE s.id = ANY (v_ids) AND s.kategori::text IN ('tps', 'literasi'))
                                        <> cardinality(v_ids) THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Subtes tidak sah untuk paket latihan.');
            END IF;

            INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, harga_diskon,
                                              berlaku_sampai, dijual_mulai, dijual_sampai, durasi_minimum_hari, aktif)
            VALUES (btrim(p_data->>'nama'), v_cakupan, CASE WHEN v_cakupan = 'subtes' THEN v_ids[1] END,
                    coalesce(p_data->>'tingkat', 'reguler'), (p_data->>'harga_normal')::int, (p_data->>'harga_diskon')::int,
                    (p_data->>'berlaku_sampai')::date, (p_data->>'dijual_mulai')::date, (p_data->>'dijual_sampai')::date,
                    (p_data->>'durasi_minimum_hari')::int, coalesce((p_data->>'aktif')::boolean, false))
            RETURNING * INTO v_baru;
            IF v_cakupan = 'pilihan' THEN
                INSERT INTO paket_latihan_produk_subtes (produk_id, subtes_id) SELECT v_baru.id, u FROM unnest(v_ids) u;
            END IF;
        ELSE
            SELECT * INTO v_lama FROM paket_latihan_produk WHERE id = p_produk_id AND diarsipkan_pada IS NULL FOR UPDATE;
            IF NOT FOUND THEN
                RETURN jsonb_build_object('status', 'tidak_ditemukan');
            END IF;
            v_ids_lama := ARRAY(SELECT l.subtes_id FROM paket_latihan_produk_subtes l WHERE l.produk_id = p_produk_id ORDER BY l.subtes_id);
            IF (p_data ? 'cakupan' AND p_data->>'cakupan' IS DISTINCT FROM v_lama.cakupan)
               OR (p_data ? 'tingkat' AND p_data->>'tingkat' IS DISTINCT FROM v_lama.tingkat)
               OR (p_data ? 'subtes_id' AND (p_data->>'subtes_id')::uuid IS DISTINCT FROM v_lama.subtes_id)
               OR (p_data ? 'subtes_ids' AND ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(p_data->'subtes_ids') x ORDER BY 1) IS DISTINCT FROM v_ids_lama) THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid',
                    'pesan', 'Jenis cakupan, subtes, dan tingkat paket tidak bisa diubah. Buat paket baru.');
            END IF;
            v_baru := v_lama;
            IF p_data ? 'nama' THEN
                IF coalesce(btrim(p_data->>'nama'), '') = '' THEN
                    RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Nama paket wajib diisi.');
                END IF;
                v_baru.nama := btrim(p_data->>'nama');
            END IF;
            -- Kunci yang tidak dikirim = tetap; null yang dikirim = dikosongkan.
            IF p_data ? 'harga_normal' THEN v_baru.harga_normal := (p_data->>'harga_normal')::int; END IF;
            IF p_data ? 'harga_diskon' THEN v_baru.harga_diskon := (p_data->>'harga_diskon')::int; END IF;
            IF p_data ? 'berlaku_sampai' THEN v_baru.berlaku_sampai := (p_data->>'berlaku_sampai')::date; END IF;
            IF p_data ? 'dijual_mulai' THEN v_baru.dijual_mulai := (p_data->>'dijual_mulai')::date; END IF;
            IF p_data ? 'dijual_sampai' THEN v_baru.dijual_sampai := (p_data->>'dijual_sampai')::date; END IF;
            IF p_data ? 'durasi_minimum_hari' THEN v_baru.durasi_minimum_hari := (p_data->>'durasi_minimum_hari')::int; END IF;
            IF p_data ? 'aktif' THEN v_baru.aktif := coalesce((p_data->>'aktif')::boolean, false); END IF;
            IF to_jsonb(v_baru) = to_jsonb(v_lama) THEN
                RETURN jsonb_build_object('status', 'tidak_berubah', 'produk_id', v_lama.id);
            END IF;
            UPDATE paket_latihan_produk SET
                nama = v_baru.nama, harga_normal = v_baru.harga_normal, harga_diskon = v_baru.harga_diskon,
                berlaku_sampai = v_baru.berlaku_sampai, dijual_mulai = v_baru.dijual_mulai, dijual_sampai = v_baru.dijual_sampai,
                durasi_minimum_hari = v_baru.durasi_minimum_hari, aktif = v_baru.aktif, diubah_pada = clock_timestamp()
            WHERE id = p_produk_id
            RETURNING * INTO v_baru;
            v_ids := v_ids_lama;
        END IF;
        -- Himpunan subtes dicek sekarang (bukan menunggu COMMIT) supaya galatnya dilaporkan di sini.
        SET CONSTRAINTS trg_paket_latihan_himpunan IMMEDIATE;
        SET CONSTRAINTS trg_paket_latihan_himpunan DEFERRED;
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
        VALUES (p_admin_id, 'simpan_produk',
                CASE WHEN p_produk_id IS NULL THEN NULL ELSE to_jsonb(v_lama) || jsonb_build_object('subtes_ids', to_jsonb(v_ids_lama)) END,
                to_jsonb(v_baru) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)));
    EXCEPTION
        WHEN SQLSTATE 'LP001' THEN
            RETURN jsonb_build_object('status', 'harga_melanggar', 'pesan', SQLERRM);
        WHEN SQLSTATE 'LP002' THEN
            RETURN jsonb_build_object('status', 'tanggal_lampau');
        WHEN SQLSTATE 'LP003' THEN
            RETURN jsonb_build_object('status', 'bentrok', 'pesan', SQLERRM);
        WHEN SQLSTATE 'LP004' THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', SQLERRM);
        WHEN unique_violation THEN
            RETURN jsonb_build_object('status', 'bentrok');
        WHEN check_violation OR not_null_violation OR foreign_key_violation OR data_exception THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
    END;
    RETURN jsonb_build_object('status', 'ok', 'produk_id', v_baru.id);
END $$;

-- Hasil 'dihapus' (tanpa rujukan nyata) atau 'diarsipkan' (sudah pernah dipakai). Alasan tidak wajib.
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
    EXCEPTION
        WHEN SQLSTATE 'LP001' THEN
            RETURN jsonb_build_object('status', 'harga_melanggar', 'pesan', SQLERRM);
    END;
    RETURN jsonb_build_object('status', 'ok', 'hasil', CASE WHEN v_dipakai THEN 'diarsipkan' ELSE 'dihapus' END);
END $$;

-- ---------------------------------------------------------------- latihan_mulai versi PR 2 (7 parameter, tanpa kuota bonus)
-- Mulai (atau lanjutkan) latihan. Status: dimulai | dilanjutkan | kuota_habis |
-- soal_belum_tersedia | tanpa_akses | input_tidak_valid. Satu transaksi, dikunci per pemilik.
CREATE OR REPLACE FUNCTION latihan_mulai(
    p_pemilik_tipe TEXT,
    p_pemilik_id UUID,
    p_subtes_id UUID,
    p_jumlah INT DEFAULT 5,
    p_batas_total INT DEFAULT NULL,
    -- {"mudah": a, "sedang": b, "hots": c}; jumlahnya <= p_jumlah. NULL = tanpa aturan kesulitan.
    p_komposisi JSONB DEFAULT NULL,
    -- 'reguler' | 'hots' = wajib punya akses berbayar tingkat itu. NULL = pakai akses bila ada, selain itu gratis.
    p_tingkat TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_terpakai INT;
    v_sesi_id UUID;
    v_soal UUID[];
    v_baru INT;
    v_akses TEXT;                      -- tingkat akses berbayar yang dipakai; NULL = gratis
    v_jumlah INT := p_jumlah;
    v_komposisi JSONB := p_komposisi;
BEGIN
    IF p_pemilik_tipe IS NULL OR p_pemilik_tipe NOT IN ('anon', 'siswa') OR p_pemilik_id IS NULL
       OR p_subtes_id IS NULL OR p_jumlah IS NULL OR p_jumlah NOT BETWEEN 1 AND 50
       OR p_batas_total IS NULL OR p_batas_total < 0
       OR (p_tingkat IS NOT NULL AND p_tingkat NOT IN ('reguler', 'hots')) THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF p_komposisi IS NOT NULL THEN
        IF jsonb_typeof(p_komposisi) <> 'object' THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
        IF EXISTS (SELECT 1 FROM jsonb_each(p_komposisi) k
                   WHERE k.key NOT IN ('mudah', 'sedang', 'hots') OR jsonb_typeof(k.value) <> 'number'
                      OR (k.value #>> '{}') !~ '^[0-9]{1,2}$') THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
        IF (SELECT coalesce(sum(k.value::int), 0) FROM jsonb_each_text(p_komposisi) k) > p_jumlah THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:' || p_pemilik_tipe || ':' || p_pemilik_id::text, 0));

    -- Kuota GRATIS per pemilik, lintas semua subtes (termasuk yang tidak diselesaikan).
    SELECT count(*) INTO v_terpakai FROM latihan_sesi s
    WHERE s.sumber_akses = 'gratis'
      AND ((s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
        OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id));

    -- (a) lanjutkan sesi berjalan di subtes yang sama: tidak memakai kuota.
    SELECT s.id INTO v_sesi_id FROM latihan_sesi s
    WHERE s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id
      AND s.subtes_id = p_subtes_id AND s.status = 'berjalan'
    ORDER BY s.dibuat_pada DESC, s.id
    LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('status', 'dilanjutkan', 'sesi_id', v_sesi_id,
                                  'stok_menipis', false, 'terpakai', v_terpakai);
    END IF;

    -- (b) akses berbayar melewati kuota; tanpa akses, kuota gratis.
    IF p_pemilik_tipe = 'siswa' THEN
        SELECT t.tingkat INTO v_akses
        FROM (VALUES ('reguler', 1), ('hots', 2)) AS t(tingkat, urut)
        WHERE (p_tingkat IS NULL OR t.tingkat = p_tingkat)
          AND akses_latihan_aktif(p_pemilik_id, p_subtes_id, t.tingkat)
        ORDER BY t.urut
        LIMIT 1;
    END IF;
    IF v_akses IS NOT NULL THEN
        v_jumlah := coalesce((SELECT g.jumlah_soal_paket FROM pengaturan_latihan_subtes g
                              WHERE g.subtes_id = p_subtes_id), 20);
        v_komposisi := CASE v_akses
            WHEN 'reguler' THEN jsonb_build_object('mudah', (v_jumlah + 1) / 2, 'sedang', v_jumlah / 2)
        END;
    ELSIF p_tingkat IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'tanpa_akses', 'terpakai', v_terpakai);
    ELSIF v_terpakai >= p_batas_total THEN
        RETURN jsonb_build_object('status', 'kuota_habis', 'terpakai', v_terpakai);
    END IF;

    -- (c) soal terbit; prioritas: belum pernah muncul -> jawaban TERAKHIR salah (atau muncul tanpa
    --     dijawab) -> pernah dijawab benar; acak di tiap kelompok. Per keluarga: revisi soal = soal yang sama.
    --     Akses reguler hanya soal mudah+sedang, akses hots hanya soal hots.
    WITH riwayat AS (
        SELECT b.keluarga_id,
               (array_agg(j.benar ORDER BY j.dijawab_pada DESC, s.dibuat_pada DESC)
                    FILTER (WHERE j.dijawab_pada IS NOT NULL))[1] AS benar_terakhir
        FROM latihan_sesi s
        JOIN latihan_jawaban j ON j.sesi_id = s.id
        JOIN soal_bank b ON b.id = j.soal_id
        WHERE (s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
           OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id)
        GROUP BY b.keluarga_id
    ), kandidat AS (
        SELECT b.id, b.tingkat_kesulitan, random() AS acak,
               CASE WHEN r.keluarga_id IS NULL THEN 0 WHEN r.benar_terakhir THEN 2 ELSE 1 END AS kelompok
        FROM soal_bank b
        LEFT JOIN riwayat r ON r.keluarga_id = b.keluarga_id
        WHERE b.subtes_id = p_subtes_id AND b.status = 'terpublikasi'
          AND (v_akses IS NULL OR (b.tingkat_kesulitan = 'hots') = (v_akses = 'hots'))
    ), bertingkat AS (
        SELECT k.*, row_number() OVER (PARTITION BY k.tingkat_kesulitan ORDER BY k.kelompok, k.acak) AS ke
        FROM kandidat k
    ), pilih AS (
        -- Jatah komposisi tiap tingkat diisi dulu; sisanya (termasuk kekurangan satu tingkat) dari
        -- tingkat mana pun menurut prioritas. Komposisi NULL: kunci pertama sama untuk semua soal.
        SELECT t.id, t.kelompok FROM bertingkat t
        ORDER BY coalesce(t.ke <= (v_komposisi->>t.tingkat_kesulitan)::int, false) DESC, t.kelompok, t.acak
        LIMIT v_jumlah
    )
    SELECT array_agg(p.id ORDER BY random()), count(*) FILTER (WHERE p.kelompok = 0)
    INTO v_soal, v_baru
    FROM pilih p;

    IF v_soal IS NULL THEN
        RETURN jsonb_build_object('status', 'soal_belum_tersedia', 'terpakai', v_terpakai);
    END IF;

    -- (d) sesi + baris jawaban.
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal, sumber_akses)
    VALUES (p_pemilik_tipe, p_pemilik_id, p_subtes_id, array_length(v_soal, 1),
            CASE WHEN v_akses IS NULL THEN 'gratis' ELSE 'berbayar' END)
    RETURNING id INTO v_sesi_id;

    INSERT INTO latihan_jawaban (sesi_id, soal_id, urutan)
    SELECT v_sesi_id, u.soal_id, u.urutan FROM unnest(v_soal) WITH ORDINALITY AS u(soal_id, urutan);

    RETURN jsonb_build_object('status', 'dimulai', 'sesi_id', v_sesi_id,
                              'stok_menipis', v_baru < v_jumlah,
                              'terpakai', v_terpakai + CASE WHEN v_akses IS NULL THEN 1 ELSE 0 END);
END $$;

-- ---------------------------------------------------------------- anonimisasi akun tanpa langkah log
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

    RETURN v_sesi + v_sisa;
END $$;

-- ---------------------------------------------------------------- buang objek 3a
DROP FUNCTION IF EXISTS latihan_log_anonim(JSONB, UUID);
DROP FUNCTION IF EXISTS latihan_bonus_ringkas(UUID);
DROP FUNCTION IF EXISTS latihan_sumber_akses(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS latihan_bonus_sisa(UUID, UUID);
DROP FUNCTION IF EXISTS latihan_bonus_terpakai(UUID, UUID);
DROP FUNCTION IF EXISTS latihan_bonus_terpakai_sejak(UUID, UUID, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS latihan_masa_bonus(UUID);
DROP FUNCTION IF EXISTS latihan_akhir_bonus_asli(UUID);
DROP FUNCTION IF EXISTS latihan_bonus_kuota();
ALTER TABLE latihan_sesi DROP COLUMN IF EXISTS memakai_bonus_kelas;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_bonus_kuota_soal_check;
ALTER TABLE pengaturan_latihan DROP COLUMN IF EXISTS bonus_kuota_soal;

-- ---------------------------------------------------------------- hak eksekusi (hanya service_role)
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'paket_latihan_jaga_harga', 'latihan_simpan_produk', 'latihan_hapus_produk', 'latihan_mulai', 'latihan_anonimkan_akun')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
