-- Migration: DAFTAR Paket Latihan (tambah, ubah, hapus) — keputusan Rio 9 Des 2026.
--
-- Tambahan atas db/add_latihan_akses.sql dan db/add_latihan_akses_selamanya.sql (keduanya SUDAH di Production, tidak
-- diubah). Aditif, idempoten, kompatibel mundur: delapan produk seed (7 subtes + 1 semua) tetap valid dan tidak berubah.
--
--   1. paket_latihan_produk: cakupan 'subtes' | 'pilihan' | 'semua'. 'pilihan' = 2..6 subtes yang dipilih Admin, disimpan
--      di tabel baru paket_latihan_produk_subtes (subtes_id produk tetap NULL untuk 'pilihan' dan 'semua').
--      Kolom baru: dijual_mulai (DATE, opsional; jendela jual = [dijual_mulai, dijual_sampai] inklusif, NULL = terbuka)
--      dan diarsipkan_pada (soft delete). Nama bebas diedit (wajib terisi).
--   2. Aturan "satu paket aktif per cakupan+tingkat" (dua indeks unik) DIGANTI: dua paket AKTIF dengan kunci cakupan yang
--      sama (cakupan + himpunan subtes + tingkat) tidak boleh punya jendela jual yang tumpang tindih. Ditegakkan trigger
--      di bawah kunci advisory global 'paket_latihan_harga' (sama dengan penjaga harga), jadi dua Admin yang menyimpan
--      bersamaan diurutkan: yang kedua melihat hasil yang pertama dan ditolak (LP003, pesan menyebut paket yang bentrok).
--      Exclusion constraint TIDAK dipakai: himpunan subtes paket 'pilihan' ada di tabel lain dan btree_gist belum tentu aktif.
--   3. Penjaga harga ditulis ulang (LP001). Paket 'pilihan' dan 'semua' harus lebih murah (harga efektif = diskon bila
--      ada, kalau tidak normal) daripada jumlah harga satuan per subtes yang berlaku BERSAMAAN dengan jendela jualnya
--      (paket 'subtes' aktif, tingkat sama, jendela beririsan; bila ada beberapa untuk satu subtes dipakai yang termurah).
--      Diperiksa pada setiap perubahan paket gabungan DAN paket satuan (termasuk menonaktifkan/mengarsipkan/menghapusnya).
--      Bila TIDAK ada paket satuan aktif beririsan untuk suatu subtes:
--        'pilihan': ditolak (tidak ada pembanding harga), nama subtes disebut di pesan.
--        'semua'  : aturan lama dipertahankan: yang dibandingkan hanya subtes yang punya paket satuan aktif; bila tidak ada
--                   satu pun, total = 0 sehingga paket 'semua' aktif ditolak.
--   4. latihan_hapus_produk(admin, produk): dihapus PERMANEN bila tidak ada rujukan nyata; selain itu DIARSIPKAN
--      (aktif = false, diarsipkan_pada terisi, hilang dari daftar). Rujukan = baris latihan_akses.produk_id (satu-satunya
--      FK ke produk), pembayaran item_type 'lainnya' dengan item_id = id produk (jalur checkout PR 3), dan log penggunaan
--      (beri_akses/cabut_akses/dst. yang memuat produk_id). Log pengaturan produk itu sendiri (simpan_produk) bukan rujukan:
--      log tanpa FK, jadi tetap utuh walau produknya dihapus. Setiap hapus/arsip ditulis ke log_paket_latihan.
--   5. latihan_simpan_produk: membuat (produk NULL) DAN mengubah, dengan validasi nama, cakupan, himpunan subtes,
--      tingkat, harga, jendela jual. Cakupan/subtes/tingkat produk yang sudah ada tidak bisa diubah (buat paket baru).
--      Logging dalam transaksi yang sama. Hanya service_role.
--   6. latihan_beri_akses_admin untuk produk 'pilihan': satu baris latihan_akses per subtes, diberi grup_id yang sama
--      (kolom baru). latihan_cabut_akses mencabut seluruh grup sekaligus. Evaluasi akses (latihan_akses_berlaku,
--      akses_latihan_aktif, latihan_mulai) TIDAK diubah: akses tetap berbasis subtes + tingkat, bukan id paket.
--   7. latihan_akses.payment_id tidak lagi UNIQUE sendirian: satu pembayaran paket 'pilihan' kelak (checkout PR 3) perlu
--      satu baris per subtes. Diganti indeks unik (payment_id, subtes_id): satu pembayaran tetap tidak bisa memberi akses
--      ganda untuk subtes yang sama (idempotensi webhook). Refund tetap mematikan semua baris pembayaran itu.
--   8. latihan_produk_dijual(): paket yang SEDANG dijual (aktif, tidak diarsipkan, hari ini WIB dalam jendela jual).
--      Dasar kartu subtes siswa dan checkout PR 3. Perilaku siswa saat ini tidak berubah (penjualan_aktif tetap mati).
--
-- Prasyarat: db/add_latihan_akses.sql dan db/add_latihan_akses_selamanya.sql.
--
-- URUTAN RILIS: (1) jalankan migrasi SQL ini DULU di Production (aditif; kode lama tetap berjalan untuk produk
-- 'subtes'/'semua'), (2) baru push kode UI/API yang memakai daftar paket.
--
-- DRY-RUN sebelum COMMIT (SQL Editor, satu kali eksekusi):
--     BEGIN;
--     <isi file ini TANPA baris BEGIN; dan ROLLBACK;>
--     <isi db/test_latihan_akses_DRYRUN.sql>               -- skenario lama harus tetap lulus
--     <isi db/test_latihan_akses_selamanya_DRYRUN.sql>
--     <isi db/test_latihan_paket_daftar_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "LATIHAN AKSES DRY-RUN [v1]: SEMUA SKENARIO LULUS", "[v2] F1..A7c: LULUS",
--   "SELAMANYA DRY-RUN [v3] S1..S9: LULUS", lalu "PAKET DAFTAR DRY-RUN [v4] D1..D10: LULUS".
-- Lalu jalankan file ini apa adanya (berakhir ROLLBACK = latihan), dan setelah yakin ganti baris terakhir ke COMMIT.
-- Verifikasi sesudah COMMIT: db/add_latihan_paket_daftar_verify.sql. Pembatalan: db/add_latihan_paket_daftar_rollback.sql.

BEGIN;

DO $cek$
BEGIN
    IF to_regprocedure('public.latihan_simpan_produk(uuid,uuid,jsonb)') IS NULL
       OR to_regprocedure('public.latihan_cabut_akses(uuid,uuid,text)') IS NULL
       OR to_regprocedure('public.latihan_akses_berlaku(uuid)') IS NULL THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_akses.sql dulu.';
    END IF;
    IF pg_get_functiondef('public.latihan_akses_berlaku(uuid)'::regprocedure) NOT LIKE '%h.akhir IS NULL%' THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_akses_selamanya.sql dulu.';
    END IF;
END $cek$;

-- ---------------------------------------------------------------- 1. kolom dan tabel baru
ALTER TABLE paket_latihan_produk ADD COLUMN IF NOT EXISTS dijual_mulai DATE;
ALTER TABLE paket_latihan_produk ADD COLUMN IF NOT EXISTS diarsipkan_pada TIMESTAMPTZ;
COMMENT ON COLUMN paket_latihan_produk.dijual_mulai IS
    'Opsional. Jendela jual = [dijual_mulai, dijual_sampai] inklusif (WIB); NULL = terbuka di sisi itu.';
COMMENT ON COLUMN paket_latihan_produk.diarsipkan_pada IS
    'Soft delete: terisi = hilang dari daftar Admin dan dari penjualan; riwayat akses/pembayaran/log tetap utuh.';

CREATE TABLE IF NOT EXISTS paket_latihan_produk_subtes (
    produk_id UUID NOT NULL REFERENCES paket_latihan_produk(id) ON DELETE CASCADE,
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    PRIMARY KEY (produk_id, subtes_id)
);
CREATE INDEX IF NOT EXISTS idx_paket_latihan_produk_subtes_subtes ON paket_latihan_produk_subtes(subtes_id);
ALTER TABLE paket_latihan_produk_subtes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON paket_latihan_produk_subtes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON paket_latihan_produk_subtes TO service_role;

ALTER TABLE latihan_akses ADD COLUMN IF NOT EXISTS grup_id UUID;
COMMENT ON COLUMN latihan_akses.grup_id IS
    'Baris-baris yang diberikan bersama untuk satu paket ''pilihan''; dicabut sekaligus oleh latihan_cabut_akses.';
CREATE INDEX IF NOT EXISTS idx_latihan_akses_grup ON latihan_akses(grup_id) WHERE grup_id IS NOT NULL;

-- ---------------------------------------------------------------- 2. aturan isi produk
ALTER TABLE paket_latihan_produk DROP CONSTRAINT IF EXISTS paket_latihan_produk_isi_valid;
ALTER TABLE paket_latihan_produk ADD CONSTRAINT paket_latihan_produk_isi_valid CHECK (
    cakupan IN ('subtes', 'pilihan', 'semua')
    AND (cakupan = 'subtes') = (subtes_id IS NOT NULL)
    AND btrim(nama) <> ''
    AND tingkat IN ('reguler', 'hots')
    AND (harga_normal IS NULL OR harga_normal > 0)
    AND (harga_diskon IS NULL OR (harga_normal IS NOT NULL AND harga_diskon > 0 AND harga_diskon < harga_normal))
    AND (durasi_minimum_hari IS NULL OR durasi_minimum_hari BETWEEN 1 AND 3650)
    AND (NOT aktif OR harga_normal IS NOT NULL)
    AND (dijual_mulai IS NULL OR dijual_sampai IS NULL OR dijual_mulai <= dijual_sampai)
    AND (diarsipkan_pada IS NULL OR NOT aktif)
);

-- Pengganti dua indeks unik lama (satu paket aktif per subtes+tingkat / per tingkat): sekarang boleh banyak paket aktif
-- selama jendela jualnya tidak tumpang tindih (lihat latihan_jaga_paket di bawah).
DROP INDEX IF EXISTS uq_paket_latihan_aktif_subtes;
DROP INDEX IF EXISTS uq_paket_latihan_aktif_semua;

-- Satu pembayaran boleh memberi akses ke beberapa subtes (paket 'pilihan'), tetapi tidak dua kali untuk subtes yang sama.
ALTER TABLE latihan_akses DROP CONSTRAINT IF EXISTS latihan_akses_payment_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_latihan_akses_payment_subtes
    ON latihan_akses (payment_id, coalesce(subtes_id, '00000000-0000-0000-0000-000000000000'::uuid))
    WHERE payment_id IS NOT NULL;

-- ---------------------------------------------------------------- 3. kunci cakupan, penjaga bentrok + harga
-- Kunci cakupan paket: cakupan + tingkat + himpunan subtes. NULL bila paket 'pilihan' belum punya himpunan
-- (sementara, saat baris produk sudah masuk tetapi daftar subtesnya belum).
CREATE OR REPLACE FUNCTION latihan_kunci_paket(p_produk_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT CASE p.cakupan
               WHEN 'subtes' THEN 'subtes:' || p.tingkat || ':' || p.subtes_id::text
               WHEN 'semua' THEN 'semua:' || p.tingkat
               ELSE (SELECT 'pilihan:' || p.tingkat || ':' || string_agg(l.subtes_id::text, ',' ORDER BY l.subtes_id::text)
                     FROM paket_latihan_produk_subtes l WHERE l.produk_id = p.id)
           END
    FROM paket_latihan_produk p WHERE p.id = p_produk_id;
$$;

-- Dipanggil trigger baris pada paket_latihan_produk DAN trigger pernyataan pada paket_latihan_produk_subtes
-- (nama fungsi lama dipertahankan supaya trigger yang sudah ada tetap memakainya).
--   LP003 = dua paket aktif berkunci sama dengan jendela jual beririsan.
--   LP001 = harga paket gabungan tidak lebih murah daripada jumlah harga satuan yang berlaku bersamaan.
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

DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_harga ON paket_latihan_produk;
CREATE TRIGGER trg_paket_latihan_jaga_harga
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_harga();

-- Himpunan subtes paket 'pilihan' diisi dalam SATU pernyataan, jadi penjaga dijalankan sekali pada himpunan lengkap.
DROP TRIGGER IF EXISTS trg_paket_latihan_subtes_jaga ON paket_latihan_produk_subtes;
CREATE TRIGGER trg_paket_latihan_subtes_jaga
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk_subtes
    FOR EACH STATEMENT EXECUTE FUNCTION paket_latihan_jaga_harga();

-- Himpunan subtes sah (LP004): 'pilihan' = 2..6 subtes kategori latihan; cakupan lain = tanpa baris. Dicek DITUNDA
-- (sampai COMMIT, atau saat latihan_simpan_produk memaksanya) karena baris produk dan himpunannya masuk bertahap.
CREATE OR REPLACE FUNCTION paket_latihan_jaga_himpunan()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    -- to_jsonb(): kolom NEW/OLD yang berbeda antar tabel tidak boleh dirujuk langsung (rencana plpgsql memeriksa semua cabang).
    v_id UUID := (CASE WHEN TG_TABLE_NAME = 'paket_latihan_produk' THEN to_jsonb(NEW)->>'id'
                       WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD)->>'produk_id' ELSE to_jsonb(NEW)->>'produk_id' END)::uuid;
    v_cakupan TEXT;
    v_n INT;
    v_salah INT;
BEGIN
    SELECT p.cakupan INTO v_cakupan FROM paket_latihan_produk p WHERE p.id = v_id;
    IF NOT FOUND THEN
        RETURN NULL;   -- produk sudah dihapus (himpunan ikut terhapus)
    END IF;
    SELECT count(*), count(*) FILTER (WHERE s.id IS NULL OR s.kategori::text NOT IN ('tps', 'literasi'))
    INTO v_n, v_salah
    FROM paket_latihan_produk_subtes l LEFT JOIN subtes s ON s.id = l.subtes_id
    WHERE l.produk_id = v_id;
    IF v_cakupan = 'pilihan' AND (v_n NOT BETWEEN 2 AND 6 OR v_salah > 0) THEN
        RAISE EXCEPTION 'Paket pilihan harus berisi 2 sampai 6 subtes latihan.' USING ERRCODE = 'LP004';
    END IF;
    IF v_cakupan <> 'pilihan' AND v_n > 0 THEN
        RAISE EXCEPTION 'Hanya paket pilihan yang punya daftar subtes.' USING ERRCODE = 'LP004';
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_paket_latihan_himpunan ON paket_latihan_produk;
CREATE CONSTRAINT TRIGGER trg_paket_latihan_himpunan
    AFTER INSERT OR UPDATE ON paket_latihan_produk
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_himpunan();
DROP TRIGGER IF EXISTS trg_paket_latihan_himpunan ON paket_latihan_produk_subtes;
CREATE CONSTRAINT TRIGGER trg_paket_latihan_himpunan
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk_subtes
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_himpunan();

-- ---------------------------------------------------------------- 4. simpan (buat + ubah)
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

-- ---------------------------------------------------------------- 5. hapus (permanen atau arsip)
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

-- ---------------------------------------------------------------- 6. beri/cabut akses (grup untuk paket 'pilihan')
-- Produk 'pilihan': p_subtes_id harus NULL dan p_tingkat harus sama dengan tingkat produk; akses dibuat per subtes dalam
-- himpunannya, semuanya satu grup_id. Produk 'subtes'/'semua' dan tanpa produk: perilaku lama.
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
    v_produk paket_latihan_produk;
    v_grup UUID;
    v_ids UUID[];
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
    IF p_produk_id IS NOT NULL THEN
        SELECT * INTO v_produk FROM paket_latihan_produk WHERE id = p_produk_id AND diarsipkan_pada IS NULL;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('status', 'tidak_ditemukan');
        END IF;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || p_user_id::text, 0));

    IF p_produk_id IS NOT NULL AND v_produk.cakupan = 'pilihan' THEN
        IF p_subtes_id IS NOT NULL OR p_tingkat <> v_produk.tingkat THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
        SELECT a.grup_id INTO v_grup FROM latihan_akses a
        WHERE a.user_id = p_user_id AND a.sumber = 'admin' AND a.produk_id = p_produk_id AND a.grup_id IS NOT NULL
          AND a.tingkat = p_tingkat AND a.berakhir_pada = p_berakhir_pada AND a.dicabut_pada IS NULL
        LIMIT 1;
        IF FOUND THEN
            RETURN jsonb_build_object('status', 'sudah_ada', 'grup_id', v_grup);
        END IF;
        v_grup := gen_random_uuid();
        v_ids := ARRAY(SELECT l.subtes_id FROM paket_latihan_produk_subtes l WHERE l.produk_id = p_produk_id ORDER BY l.subtes_id);
        IF cardinality(v_ids) NOT BETWEEN 2 AND 6 THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
        INSERT INTO latihan_akses (user_id, produk_id, cakupan, subtes_id, tingkat, sumber, berakhir_pada, dibuat_oleh, grup_id)
        SELECT p_user_id, p_produk_id, 'subtes', u, p_tingkat, 'admin', p_berakhir_pada, p_admin_id, v_grup FROM unnest(v_ids) u;
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
        VALUES (p_admin_id, 'beri_akses', jsonb_build_object(
            'user_id', p_user_id, 'produk_id', p_produk_id, 'grup_id', v_grup, 'subtes_ids', to_jsonb(v_ids),
            'tingkat', p_tingkat, 'sumber', 'admin', 'berakhir_pada', p_berakhir_pada, 'alasan', btrim(p_alasan)));
        RETURN jsonb_build_object('status', 'ok', 'grup_id', v_grup, 'jumlah', cardinality(v_ids));
    END IF;

    SELECT * INTO v_akses FROM latihan_akses a
    WHERE a.user_id = p_user_id AND a.sumber = 'admin' AND a.subtes_id IS NOT DISTINCT FROM p_subtes_id
      AND a.tingkat = p_tingkat AND a.berakhir_pada = p_berakhir_pada AND a.dicabut_pada IS NULL AND a.grup_id IS NULL;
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

-- Akses yang bergrup dicabut SELURUH grupnya (semua baris yang belum dicabut), satu entri log per baris.
CREATE OR REPLACE FUNCTION latihan_cabut_akses(p_admin_id UUID, p_akses_id UUID, p_alasan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama latihan_akses;
    v_baris latihan_akses;
    v_baru latihan_akses;
    v_n INT := 0;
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
    FOR v_baris IN
        SELECT * FROM latihan_akses a
        WHERE (a.id = p_akses_id OR (v_lama.grup_id IS NOT NULL AND a.grup_id = v_lama.grup_id)) AND a.dicabut_pada IS NULL
        ORDER BY a.id FOR UPDATE
    LOOP
        UPDATE latihan_akses SET dicabut_pada = clock_timestamp(), dicabut_alasan = btrim(p_alasan)
        WHERE id = v_baris.id
        RETURNING * INTO v_baru;
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
        VALUES (p_admin_id, 'cabut_akses', to_jsonb(v_baris), to_jsonb(v_baru));
        v_n := v_n + 1;
    END LOOP;
    RETURN jsonb_build_object('status', 'ok', 'akses_id', p_akses_id, 'dicabut', v_n);
END $$;

-- ---------------------------------------------------------------- 7. paket yang sedang dijual
-- Aktif, tidak diarsipkan, dan p_tanggal (bawaan: hari ini WIB) di dalam jendela jual inklusif. Tidak memeriksa
-- pengaturan_latihan.penjualan_aktif (saklar itu dibaca halaman pembayaran).
CREATE OR REPLACE FUNCTION latihan_produk_dijual(p_tanggal DATE DEFAULT NULL)
RETURNS TABLE (produk_id UUID, nama TEXT, cakupan TEXT, subtes_id UUID, tingkat TEXT, harga_efektif INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT p.id, p.nama, p.cakupan, p.subtes_id, p.tingkat, coalesce(p.harga_diskon, p.harga_normal)
    FROM paket_latihan_produk p
    CROSS JOIN LATERAL (SELECT coalesce(p_tanggal, (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date) AS hari) h
    WHERE p.aktif AND p.diarsipkan_pada IS NULL AND p.harga_normal IS NOT NULL
      AND coalesce(p.dijual_mulai, '-infinity'::date) <= h.hari
      AND h.hari <= coalesce(p.dijual_sampai, 'infinity'::date);
$$;

-- ---------------------------------------------------------------- hak eksekusi (hanya service_role)
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'latihan_kunci_paket', 'paket_latihan_jaga_harga', 'paket_latihan_jaga_himpunan', 'latihan_simpan_produk',
            'latihan_hapus_produk', 'latihan_beri_akses_admin', 'latihan_cabut_akses', 'latihan_produk_dijual')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- Pemeriksaan cepat: delapan produk seed tetap ada dan valid; daftar fungsi baru ada.
SELECT (SELECT count(*) FROM paket_latihan_produk WHERE diarsipkan_pada IS NULL) AS produk_di_daftar,
       to_regprocedure('public.latihan_hapus_produk(uuid,uuid)') IS NOT NULL AS fungsi_hapus_ada;

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
