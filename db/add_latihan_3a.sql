-- Migration: PR 3a Paket Latihan — saran harga (bukan aturan), kuota bonus kelas 30 soal, privasi log. Keputusan Rio 10 Des 2026.
--
-- Tambahan atas db/add_latihan_akses.sql, db/add_latihan_akses_selamanya.sql, dan db/add_latihan_paket_daftar.sql (semuanya
-- SUDAH di Production, TIDAK diubah). Aditif, idempoten, kompatibel mundur. TIDAK menyentuh pembayaran, fulfillPayment, atau webhook.
--
--   1. PENJAGA HARGA DIHAPUS. Harga paket gabungan/semua subtes diisi bebas oleh Admin; sistem hanya memberi SARAN (jumlah
--      harga satuan) di layar Admin. Dihapus: trigger trg_paket_latihan_jaga_harga dan fungsi paket_latihan_jaga_harga()
--      (yang juga memuat penjaga bentrok), pemeriksaan LP001/'harga_melanggar' di latihan_simpan_produk dan
--      latihan_hapus_produk, dan syarat "gabungan aktif hanya bila tiap subtesnya punya paket satuan aktif".
--      DIPERTAHANKAN: jendela jual tidak boleh tumpang tindih (LP003, kini fungsi paket_latihan_jaga_bentrok() dengan
--      kunci advisory yang sama), himpunan 2..6 subtes (LP004), tanggal (LP002), dan semua CHECK.
--   2. KUOTA BONUS KELAS. Pengaturan baru pengaturan_latihan.bonus_kuota_soal (bawaan 30; baris pengaturan hilang jatuh ke 30,
--      sama dengan pola latihan_bonus_hari). Akses bonus (semua subtes reguler selama kelas berjalan + bonus_hari_setelah_kelas,
--      maks 120 hari; aturan lama TIDAK berubah) kini dibatasi 30 soal BERBEDA per subtes selama MASA BONUS. Aturan satu-satunya:
--        * MASA BONUS (per siswa, semua subtes) = gabungan jendela bonus_kelas yang bertumpuk ATAU bersinggungan, TERMASUK baris
--          yang sudah dicabut Admin, di-refund, atau kedaluwarsa (jendela ASLI: mulai_pada sampai latihan_akhir_bonus_asli = akhir
--          yang sama dengan keabsahan, refund diabaikan (pendaftaran yang keluar karena refund dihitung seperti masih berjalan: tanggal_keluar TIDAK
--          memperpendek jendela), batas 120 hari tetap; rangkaian yang masih berjalan dihitung sampai
--          sekarang; baris tanpa dasar sama sekali dihitung selama jendela maksimum mulai_pada + 120 hari, paling lama sampai
--          sekarang). Kuota dihitung dari awal masa yang berisi saat ini (atau masa terakhir). Masa BARU (kuota baru) HANYA bila ada
--          JEDA tanpa satu pun jendela bonus. Jadi beli-refund-beli, kelas B yang dibeli selagi/menyambung kelas A, atau A
--          berakhir sementara B masih berjalan TIDAK mengembalikan kuota. Penafsiran konservatif: jendela tidak pernah lebih pendek
--          dari yang mungkin dipakai (konsekuensi: refund tidak memperpendek masa; siswa yang refund lalu beli lagi dalam jendela
--          lama tetap di kuota lama). Bonus hanya BERLAKU (kuota/akses) bila ada bonus sah sekarang; pencabutan Admin dan refund
--          tunggal tetap mencabut bonus (tidak dihidupkan kembali oleh masa).
--        * Soal berbeda = jumlah keluarga soal (soal_bank.keluarga_id; revisi soal = soal yang sama) yang ditetapkan ke sesi
--          bonus milik siswa pada subtes itu dengan latihan_sesi.dibuat_pada >= awal masa bonus. Baris jawaban dibuat saat sesi
--          mulai, jadi sesi yang ditinggalkan TETAP memakai kuota (tidak bisa dicurangi lewat mulai-tinggalkan). Soal yang diulang
--          tidak menambah hitungan. Hanya sesi bonus yang dihitung (latihan gratis dan berbayar tidak).
--        * Ukuran sesi bonus = min(jumlah_soal_paket, sisa). Sisa 0 DAN tanpa akses bayar/admin untuk subtes itu: bila jatah gratis
--          (p_batas_total, 7 latihan) belum habis, mulai latihan GRATIS seperti siswa tanpa kelas; bila sudah habis atau
--          tingkat diminta eksplisit (p_tingkat) -> status 'kuota_bonus_habis', tanpa membuat sesi. Melanjutkan sesi berjalan tidak
--          memakan kuota. Kuota gratis terpisah dan tidak berubah.
--        * Akses terbaik menang: siswa yang punya akses bayar/admin aktif untuk subtes itu memakai jalur berbayar TANPA kuota.
--      Sesi bonus ditandai kolom baru latihan_sesi.memakai_bonus_kelas (sumber_akses tetap 'berbayar': sesi bonus tidak
--      memakan jatah gratis, seperti sebelumnya). Sesi bonus SEBELUM migrasi tidak bertanda dan tidak dihitung (kuota mulai
--      dari nol saat migrasi dipasang).
--   3. latihan_mulai (tanda tangan 7 parameter TETAP) diganti: status baru kuota_bonus_habis; respons memuat bonus_kuota dan
--      bonus_sisa untuk sesi bonus. Fungsi bantu baru: latihan_bonus_kuota, latihan_masa_bonus, latihan_bonus_terpakai,
--      latihan_bonus_sisa, latihan_bonus_ringkas (untuk kartu subtes), latihan_sumber_akses, latihan_akhir_bonus_asli,
--      latihan_bonus_terpakai_sejak.
--   4. PRIVASI LOG. Satu langkah di latihan_anonimkan_akun (dipanggil trigger BEFORE DELETE pada users DAN rute hapus-akun):
--      baris log_paket_latihan yang memuat user_id akun itu (beri_akses, cabut_akses, bonus_kelas) dibersihkan di JSON-nya:
--      user_id dan enrollment_id menjadi null, teks alasan/dicabut_alasan diganti '[dianonimkan]'. Log administratif lain
--      (harga, produk, penjualan) tetap utuh; kolom oleh sudah ON DELETE SET NULL.
--
-- Prasyarat: db/add_latihan_akses.sql, db/add_latihan_akses_selamanya.sql, db/add_latihan_paket_daftar.sql, dan
-- db/add_trigger_anonim_data_latihan.sql.
--
-- URUTAN RILIS: (1) jalankan migrasi SQL ini DULU di Production, (2) kode UI/API SEGERA sesudahnya. Kode lama tidak mengenal status
-- baru 'kuota_bonus_habis': siswa yang kuota bonusnya habis (dan jatah gratisnya habis) melihat pesan galat umum "Gagal memproses
-- latihan" sampai kode baru terpasang; selain itu kode lama aman (harga bebas, bonus kini berkuota). Kode baru tanpa SQL juga aman
-- (RPC bonus yang belum ada diperlakukan kosong). latihan_mulai DIGANTI LAGI: SETELAH COMMIT, uji latihan GRATIS di Production
-- segera (mulai latihan sebagai tamu dan sebagai siswa tanpa akses; tidak boleh ada galat).
-- PERINGATAN: JANGAN jalankan ulang migrasi lama (db/add_latihan_akses.sql, db/add_latihan_paket_daftar.sql, dst.) SESUDAH file ini:
-- file-file itu memasang kembali penjaga harga (trigger + fungsi paket_latihan_jaga_harga) dan versi lama latihan_mulai/
-- latihan_simpan_produk/latihan_hapus_produk/latihan_anonimkan_akun. Bila terlanjur, jalankan ulang file ini (idempoten).
--
-- DRY-RUN sebelum COMMIT (SQL Editor, satu kali eksekusi):
--     BEGIN;
--     <isi file ini TANPA baris BEGIN; dan ROLLBACK;>
--     <isi db/test_latihan_akses_DRYRUN.sql>                -- skenario lama harus tetap lulus
--     <isi db/test_latihan_akses_selamanya_DRYRUN.sql>
--     <isi db/test_latihan_paket_daftar_DRYRUN.sql>
--     <isi db/test_latihan_3a_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "LATIHAN AKSES DRY-RUN [v1]: SEMUA SKENARIO LULUS", "[v2] F1..A7c: LULUS", "SELAMANYA DRY-RUN [v3] S1..S9: LULUS",
--   "PAKET DAFTAR DRY-RUN [v4] D1..D10: LULUS" (D3 melaporkan penjaga harga sudah dihapus), lalu "PAKET 3A DRY-RUN [v5] H1..H11: LULUS".
-- Lalu jalankan file ini apa adanya (berakhir ROLLBACK = latihan), dan setelah yakin ganti baris terakhir ke COMMIT.
-- Verifikasi sesudah COMMIT: db/add_latihan_3a_verify.sql. Pembatalan: db/add_latihan_3a_rollback.sql.

BEGIN;

DO $cek$
BEGIN
    IF to_regprocedure('public.latihan_kunci_paket(uuid)') IS NULL
       OR to_regprocedure('public.latihan_produk_dijual(date)') IS NULL THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_paket_daftar.sql dulu.';
    END IF;
    IF to_regprocedure('public.latihan_anonimkan_akun(uuid)') IS NULL THEN
        RAISE EXCEPTION 'Jalankan db/add_trigger_anonim_data_latihan.sql dulu.';
    END IF;
    IF to_regprocedure('public.latihan_mulai(text,uuid,uuid,integer,integer,jsonb,text)') IS NULL THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_akses.sql dulu.';
    END IF;
END $cek$;

-- ---------------------------------------------------------------- 1. penjaga harga dihapus, penjaga bentrok tetap
-- Hanya jendela jual: dua paket AKTIF berkunci sama (cakupan + himpunan subtes + tingkat) tidak boleh punya jendela beririsan.
-- Kunci advisory 'paket_latihan_harga' dipertahankan (sama dengan latihan_simpan_produk/latihan_hapus_produk): dua Admin
-- yang menyimpan bersamaan diurutkan, yang kedua melihat hasil yang pertama.
CREATE OR REPLACE FUNCTION paket_latihan_jaga_bentrok()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_a TEXT;
    v_b TEXT;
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
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_harga ON paket_latihan_produk;
DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_bentrok ON paket_latihan_produk;
CREATE TRIGGER trg_paket_latihan_jaga_bentrok
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_bentrok();

DROP TRIGGER IF EXISTS trg_paket_latihan_subtes_jaga ON paket_latihan_produk_subtes;
CREATE TRIGGER trg_paket_latihan_subtes_jaga
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk_subtes
    FOR EACH STATEMENT EXECUTE FUNCTION paket_latihan_jaga_bentrok();

DROP FUNCTION IF EXISTS paket_latihan_jaga_harga();

-- ---------------------------------------------------------------- 2. simpan dan hapus tanpa pemeriksaan harga
-- Sama dengan versi db/add_latihan_paket_daftar.sql kecuali cabang LP001 / status 'harga_melanggar' yang dihapus.
-- p_produk_id NULL = produk baru. Kunci p_data: nama, cakupan, subtes_id ('subtes'), subtes_ids (array, 'pilihan'), tingkat,
-- harga_normal, harga_diskon, berlaku_sampai, dijual_mulai, dijual_sampai, durasi_minimum_hari, aktif.
-- Produk baru: kunci yang tidak ada = kosong (aktif = false). Produk yang ada: hanya kunci yang ada di p_data yang
-- diubah (null = dikosongkan); cakupan/subtes/tingkat tidak bisa diubah. Status: ok | tidak_berubah | bukan_admin |
-- tidak_ditemukan | input_tidak_valid | tanggal_lampau | bentrok (galat spesifik ada di 'pesan').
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
    END;
    RETURN jsonb_build_object('status', 'ok', 'hasil', CASE WHEN v_dipakai THEN 'diarsipkan' ELSE 'dihapus' END);
END $$;

-- ---------------------------------------------------------------- 3. pengaturan dan penanda sesi bonus
ALTER TABLE pengaturan_latihan ADD COLUMN IF NOT EXISTS bonus_kuota_soal INT NOT NULL DEFAULT 30;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_bonus_kuota_soal_check;
ALTER TABLE pengaturan_latihan ADD CONSTRAINT pengaturan_latihan_bonus_kuota_soal_check CHECK (bonus_kuota_soal >= 1);
COMMENT ON COLUMN pengaturan_latihan.bonus_kuota_soal IS
    'Kuota bonus kelas: jumlah soal BERBEDA per subtes selama masa bonus. Baris hilang = 30 (latihan_bonus_kuota()).';

ALTER TABLE latihan_sesi ADD COLUMN IF NOT EXISTS memakai_bonus_kelas BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN latihan_sesi.memakai_bonus_kelas IS
    'true = sesi ini dibuat lewat akses bonus kelas dan memakai kuota bonus (sumber_akses tetap berbayar).';

-- Konstanta bisnis bila baris pengaturan_latihan hilang: 30 soal (sama dengan pola latihan_bonus_hari).
CREATE OR REPLACE FUNCTION latihan_bonus_kuota()
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT coalesce((SELECT g.bonus_kuota_soal FROM pengaturan_latihan g LIMIT 1), 30) $$;

-- ---------------------------------------------------------------- 4. fungsi bonus
-- Akhir bonus ASLI (eksklusif) rangkaian kelas p_enrollment_id: persis latihan_akhir_bonus() KECUALI refund/pembatalan DIABAIKAN
-- (jendela yang pernah berlaku sebelum dibatalkan). Hanya untuk menghitung MASA BONUS; keabsahan akses tetap latihan_akhir_bonus().
--   NULL = rangkaian masih berjalan (belum lewat batas keras); -infinity = tidak pernah punya dasar bonus.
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

-- MASA BONUS (per siswa, berlaku untuk semua subtes). Jendela bonus = [mulai_pada, akhir ASLI] tiap baris latihan_akses
-- bonus_kelas milik siswa, TERMASUK baris yang kini sudah dicabut Admin, di-refund, atau kedaluwarsa. Jendela yang bertumpuk
-- ATAU bersinggungan (mulai <= akhir jendela sebelumnya) digabung menjadi satu masa. Awal masa = mulai_pada paling awal dalam
-- gabungan TERAKHIR (yang berisi saat ini; bila tidak ada yang berjalan, masa terakhir). Masa baru HANYA terbentuk bila ada JEDA
-- tanpa satu pun jendela bonus. Penafsiran konservatif: refund/pencabutan tidak memperpendek jendela (jadi beli-refund-beli atau
-- kelas B yang menyambung kelas A tidak mengembalikan kuota); akhir jendela memakai latihan_akhir_bonus_asli (refund diabaikan,
-- batas 120 hari tetap); rangkaian yang masih berjalan dihitung sampai sekarang; baris yang kini tanpa dasar sama sekali
-- (mis. status pembayaran pendaftaran berubah) dihitung selama sisa jendela maksimum (mulai_pada + latihan_bonus_maks_hari(), paling
-- lama sampai sekarang) supaya tidak pernah lebih pendek dari yang mungkin dipakai. NULL = TIDAK punya bonus sah sekarang
-- (latihan_akses_berlaku): kuota hanya berlaku bagi pemegang bonus sah, pencabutan Admin/refund tunggal tetap mencabut bonus.
CREATE OR REPLACE FUNCTION latihan_masa_bonus(p_user_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH w AS (
        SELECT a.mulai_pada AS m,
               greatest(a.mulai_pada, CASE
                   WHEN h.akhir IS NULL THEN clock_timestamp()
                   WHEN h.akhir = '-infinity'::timestamptz THEN
                       least(clock_timestamp(), a.mulai_pada + make_interval(days => latihan_bonus_maks_hari()))
                   ELSE h.akhir END) AS e
        FROM latihan_akses a
        CROSS JOIN LATERAL (SELECT latihan_akhir_bonus_asli(a.enrollment_id) AS akhir) h
        WHERE a.user_id = p_user_id AND a.sumber = 'bonus_kelas' AND a.mulai_pada <= clock_timestamp()
    ), x AS (
        SELECT m, e, max(e) OVER (ORDER BY m, e ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS pe FROM w
    ), y AS (
        SELECT m, sum(CASE WHEN pe IS NULL OR m > pe THEN 1 ELSE 0 END) OVER (ORDER BY m, e) AS g FROM x
    )
    SELECT CASE WHEN EXISTS (SELECT 1 FROM latihan_akses_berlaku(p_user_id) v WHERE v.sumber = 'bonus_kelas')
                THEN (SELECT min(y.m) FROM y GROUP BY y.g ORDER BY y.g DESC LIMIT 1)
           END;
$$;

-- Soal BERBEDA (per keluarga soal) yang ditetapkan ke sesi bonus siswa pada subtes ini sejak p_sejak (awal masa bonus).
CREATE OR REPLACE FUNCTION latihan_bonus_terpakai_sejak(p_user_id UUID, p_subtes_id UUID, p_sejak TIMESTAMPTZ)
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT count(DISTINCT coalesce(b.keluarga_id, b.id))::int
    FROM latihan_sesi s
    JOIN latihan_jawaban j ON j.sesi_id = s.id
    JOIN soal_bank b ON b.id = j.soal_id
    WHERE s.pemilik_tipe = 'siswa' AND s.pemilik_id = p_user_id AND s.subtes_id = p_subtes_id
      AND s.memakai_bonus_kelas AND s.dibuat_pada >= p_sejak;
$$;

-- Soal BERBEDA yang sudah ditetapkan ke sesi bonus siswa pada subtes ini sejak awal masa bonus.
CREATE OR REPLACE FUNCTION latihan_bonus_terpakai(p_user_id UUID, p_subtes_id UUID)
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT latihan_bonus_terpakai_sejak(p_user_id, p_subtes_id, latihan_masa_bonus(p_user_id));
$$;

-- Sisa kuota bonus (>= 0). NULL = tidak punya bonus sah.
CREATE OR REPLACE FUNCTION latihan_bonus_sisa(p_user_id UUID, p_subtes_id UUID)
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT CASE WHEN latihan_masa_bonus(p_user_id) IS NULL THEN NULL
                ELSE greatest(latihan_bonus_kuota() - latihan_bonus_terpakai(p_user_id, p_subtes_id), 0) END;
$$;

-- Ringkasan kuota bonus per subtes latihan untuk kartu subtes. Tanpa bonus sah = tanpa baris.
CREATE OR REPLACE FUNCTION latihan_bonus_ringkas(p_user_id UUID)
RETURNS TABLE (subtes_id UUID, terpakai INT, kuota INT, sisa INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    -- MATERIALIZED: masa bonus dihitung SEKALI per panggilan (tanpa ini subquery di-inline dan dihitung ulang per subtes).
    WITH m AS MATERIALIZED (
        SELECT latihan_masa_bonus(p_user_id) AS awal, latihan_bonus_kuota() AS kuota
    )
    SELECT s.id, t.terpakai, m.kuota, greatest(m.kuota - t.terpakai, 0)
    FROM m
    CROSS JOIN subtes s
    CROSS JOIN LATERAL (SELECT latihan_bonus_terpakai_sejak(p_user_id, s.id, m.awal) AS terpakai) t
    WHERE s.kategori::text IN ('tps', 'literasi') AND m.awal IS NOT NULL;
$$;

-- Sumber akses terbaik siswa untuk subtes + tingkat: 'berbayar' (bayar/admin, tanpa kuota) mengalahkan 'bonus_kelas'.
-- NULL = tanpa akses (atau bukan subtes latihan).
CREATE OR REPLACE FUNCTION latihan_sumber_akses(p_user_id UUID, p_subtes_id UUID, p_tingkat TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT CASE
        WHEN NOT EXISTS (SELECT 1 FROM subtes s WHERE s.id = p_subtes_id AND s.kategori::text IN ('tps', 'literasi')) THEN NULL
        WHEN EXISTS (SELECT 1 FROM latihan_akses_berlaku(p_user_id) a
                     WHERE a.tingkat = p_tingkat AND (a.cakupan = 'semua' OR a.subtes_id = p_subtes_id)
                       AND a.sumber IN ('bayar', 'admin')) THEN 'berbayar'
        WHEN EXISTS (SELECT 1 FROM latihan_akses_berlaku(p_user_id) a
                     WHERE a.tingkat = p_tingkat AND (a.cakupan = 'semua' OR a.subtes_id = p_subtes_id)
                       AND a.sumber = 'bonus_kelas') THEN 'bonus_kelas'
    END;
$$;

-- ---------------------------------------------------------------- 5. latihan_mulai (7 parameter tetap)
-- Mulai (atau lanjutkan) latihan. Status: dimulai | dilanjutkan | kuota_habis | kuota_bonus_habis |
-- soal_belum_tersedia | tanpa_akses | input_tidak_valid. Satu transaksi, dikunci per pemilik.
-- Hanya bagian (b) dan (d) yang berubah dari versi db/add_latihan_akses.sql: pemilihan sumber akses dan kuota bonus.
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
    v_bonus BOOLEAN := false;          -- sesi ini memakai kuota bonus kelas
    v_bonus_ada BOOLEAN := false;      -- punya bonus sah (walau kuotanya habis)
    v_sisa INT;
    v_masa TIMESTAMPTZ;                -- awal masa bonus, dihitung SEKALI per panggilan (v_masa_ada = sudah dihitung)
    v_masa_ada BOOLEAN := false;
    v_sumber TEXT;
    v_tingkat RECORD;
    v_sesi_bonus BOOLEAN;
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

    -- (a) lanjutkan sesi berjalan di subtes yang sama: tidak memakai kuota (gratis maupun bonus).
    SELECT s.id, s.memakai_bonus_kelas INTO v_sesi_id, v_sesi_bonus FROM latihan_sesi s
    WHERE s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id
      AND s.subtes_id = p_subtes_id AND s.status = 'berjalan'
    ORDER BY s.dibuat_pada DESC, s.id
    LIMIT 1;
    IF FOUND THEN
        IF v_sesi_bonus THEN
            v_masa := latihan_masa_bonus(p_pemilik_id);
            v_masa_ada := true;
        END IF;
        RETURN jsonb_build_object('status', 'dilanjutkan', 'sesi_id', v_sesi_id,
                                  'stok_menipis', false, 'terpakai', v_terpakai)
               || CASE WHEN v_sesi_bonus THEN jsonb_build_object(
                          'bonus_kuota', latihan_bonus_kuota(),
                          'bonus_sisa', CASE WHEN v_masa IS NULL THEN 0
                                             ELSE greatest(latihan_bonus_kuota()
                                                           - latihan_bonus_terpakai_sejak(p_pemilik_id, p_subtes_id, v_masa), 0) END)
                       ELSE '{}'::jsonb END;
    END IF;

    -- (b) akses berbayar/admin melewati kuota; bonus kelas dibatasi kuota soal berbeda; tanpa akses, kuota gratis.
    --     Urutan: reguler berbayar, reguler bonus (bila sisa > 0), hots berbayar.
    IF p_pemilik_tipe = 'siswa' THEN
        FOR v_tingkat IN
            SELECT t.tingkat FROM (VALUES ('reguler', 1), ('hots', 2)) AS t(tingkat, urut)
            WHERE (p_tingkat IS NULL OR t.tingkat = p_tingkat)
            ORDER BY t.urut
        LOOP
            v_sumber := latihan_sumber_akses(p_pemilik_id, p_subtes_id, v_tingkat.tingkat);
            IF v_sumber = 'berbayar' THEN
                v_akses := v_tingkat.tingkat;
                EXIT;
            ELSIF v_sumber = 'bonus_kelas' THEN
                v_bonus_ada := true;
                IF NOT v_masa_ada THEN
                    v_masa := latihan_masa_bonus(p_pemilik_id);
                    v_masa_ada := true;
                END IF;
                -- Sama dengan latihan_bonus_sisa(), tetapi memakai masa bonus yang sudah dihitung (NULL = tanpa bonus sah).
                v_sisa := CASE WHEN v_masa IS NULL THEN NULL
                               ELSE greatest(latihan_bonus_kuota()
                                             - latihan_bonus_terpakai_sejak(p_pemilik_id, p_subtes_id, v_masa), 0) END;
                IF v_sisa > 0 THEN
                    v_akses := v_tingkat.tingkat;
                    v_bonus := true;
                    EXIT;
                END IF;
            END IF;
        END LOOP;
    END IF;
    IF v_akses IS NOT NULL THEN
        v_jumlah := coalesce((SELECT g.jumlah_soal_paket FROM pengaturan_latihan_subtes g
                              WHERE g.subtes_id = p_subtes_id), 20);
        IF v_bonus THEN
            v_jumlah := least(v_jumlah, v_sisa);
        END IF;
        v_komposisi := CASE v_akses
            WHEN 'reguler' THEN jsonb_build_object('mudah', (v_jumlah + 1) / 2, 'sedang', v_jumlah / 2)
        END;
    ELSIF v_bonus_ada AND (p_tingkat IS NOT NULL OR v_terpakai >= p_batas_total) THEN
        -- Bonus kelas habis, tanpa akses bayar/admin: tingkat diminta eksplisit atau jatah gratis habis = kuota_bonus_habis.
        -- Selain itu (jatah gratis 7 latihan masih ada) jatuh ke latihan gratis seperti siswa tanpa kelas.
        RETURN jsonb_build_object('status', 'kuota_bonus_habis', 'terpakai', v_terpakai,
                                  'bonus_kuota', latihan_bonus_kuota(), 'bonus_sisa', 0);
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

    -- (d) sesi + baris jawaban. Sesi bonus ditandai (sumber_akses tetap 'berbayar': tidak memakan jatah gratis).
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal, sumber_akses, memakai_bonus_kelas)
    VALUES (p_pemilik_tipe, p_pemilik_id, p_subtes_id, array_length(v_soal, 1),
            CASE WHEN v_akses IS NULL THEN 'gratis' ELSE 'berbayar' END, v_bonus)
    RETURNING id INTO v_sesi_id;

    INSERT INTO latihan_jawaban (sesi_id, soal_id, urutan)
    SELECT v_sesi_id, u.soal_id, u.urutan FROM unnest(v_soal) WITH ORDINALITY AS u(soal_id, urutan);

    RETURN jsonb_build_object('status', 'dimulai', 'sesi_id', v_sesi_id,
                              'stok_menipis', v_baru < v_jumlah,
                              'terpakai', v_terpakai + CASE WHEN v_akses IS NULL THEN 1 ELSE 0 END)
           || CASE WHEN v_bonus THEN jsonb_build_object(
                      'bonus_kuota', latihan_bonus_kuota(),
                      'bonus_sisa', CASE WHEN v_masa IS NULL THEN 0
                                         ELSE greatest(latihan_bonus_kuota()
                                                       - latihan_bonus_terpakai_sejak(p_pemilik_id, p_subtes_id, v_masa), 0) END)
                   ELSE '{}'::jsonb END;
END $$;

-- ---------------------------------------------------------------- 6. privasi log
-- Bersihkan satu nilai JSON log dari pengenal akun p_user_id: user_id/enrollment_id (dan dibuat_oleh bila akun itu sendiri)
-- menjadi null, teks alasan bebas diganti '[dianonimkan]'. Bagian lain (produk, subtes, tingkat, tanggal, payment_id) tetap.
CREATE OR REPLACE FUNCTION latihan_log_anonim(p_nilai JSONB, p_user_id UUID)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT CASE WHEN p_nilai IS NULL OR jsonb_typeof(p_nilai) <> 'object' THEN p_nilai
           ELSE p_nilai
               || CASE WHEN p_nilai->>'user_id' = p_user_id::text THEN jsonb_build_object('user_id', NULL::text) ELSE '{}'::jsonb END
               || CASE WHEN p_nilai->>'user_id' = p_user_id::text AND p_nilai ? 'enrollment_id'
                       THEN jsonb_build_object('enrollment_id', NULL::text) ELSE '{}'::jsonb END
               || CASE WHEN p_nilai->>'dibuat_oleh' = p_user_id::text THEN jsonb_build_object('dibuat_oleh', NULL::text) ELSE '{}'::jsonb END
               || CASE WHEN p_nilai->>'user_id' = p_user_id::text AND jsonb_typeof(p_nilai->'alasan') = 'string'
                       THEN jsonb_build_object('alasan', '[dianonimkan]') ELSE '{}'::jsonb END
               || CASE WHEN p_nilai->>'user_id' = p_user_id::text AND jsonb_typeof(p_nilai->'dicabut_alasan') = 'string'
                       THEN jsonb_build_object('dicabut_alasan', '[dianonimkan]') ELSE '{}'::jsonb END
           END;
$$;

-- Sama dengan versi db/add_trigger_anonim_data_latihan.sql ditambah satu langkah: log_paket_latihan dibersihkan.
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

-- ---------------------------------------------------------------- hak eksekusi (hanya service_role)
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'paket_latihan_jaga_bentrok', 'latihan_simpan_produk', 'latihan_hapus_produk', 'latihan_bonus_kuota',
            'latihan_akhir_bonus_asli', 'latihan_masa_bonus', 'latihan_bonus_terpakai_sejak', 'latihan_bonus_terpakai',
            'latihan_bonus_sisa', 'latihan_bonus_ringkas',
            'latihan_sumber_akses', 'latihan_mulai', 'latihan_log_anonim', 'latihan_anonimkan_akun')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- Pemeriksaan cepat: penjaga harga hilang, penjaga bentrok ada, satu versi latihan_mulai, kuota 30.
SELECT to_regprocedure('public.paket_latihan_jaga_harga()') IS NULL        AS penjaga_harga_hilang,
       to_regprocedure('public.paket_latihan_jaga_bentrok()') IS NOT NULL  AS penjaga_bentrok_ada,
       (SELECT count(*) FROM pg_proc WHERE proname = 'latihan_mulai')      AS versi_latihan_mulai,
       latihan_bonus_kuota()                                               AS bonus_kuota_soal;

NOTIFY pgrst, 'reload schema';

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
