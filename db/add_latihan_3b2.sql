-- Migration PR 3b-2 Paket Latihan: penagihan (siapkan tagihan, gagalkan tagihan, catat tautan gateway), harga + promo di server,
-- pengaturan penjualan (harga minimum, pembatasan metode murah, batas tagihan menunggu), cakupan promo untuk paket.
-- Aditif, idempoten, kompatibel mundur (Preview dan Production berbagi satu database). TIDAK mengubah fulfillment, webhook, kelas,
-- referral, kuota bonus. TIDAK mengisi harga paket dan TIDAK menyalakan "Penjualan aktif" (tetap mati) maupun batasi_metode_murah (tetap FALSE).
--
-- KEPUTUSAN RANCANGAN:
--   1. PENGATURAN. Memakai tabel singleton yang SUDAH ada, pengaturan_latihan (pola PR 3a: kolom + bawaan + CHECK), bukan mekanisme baru:
--      harga_bayar_minimum 10000, ambang_metode_murah 50000, batasi_metode_murah false, maks_tagihan_menunggu 3.
--      Barisnya di-seed ON CONFLICT DO NOTHING. Ubah lewat latihan_simpan_pengaturan_bayar (admin dicek di SQL, perubahan masuk
--      log_paket_latihan seperti pengaturan lain).
--   2. HARGA DI SQL SAJA. latihan_hitung_harga(produk, kode) = satu-satunya perhitungan: harga efektif (harga_diskon bila ada, jika tidak
--      harga_normal), promo (status, tanggal WIB, kuota, cakupan paket lewat latihan_promo_berlaku), diskon (persen dibulatkan, nominal
--      dibatasi harga), batas harga_bayar_minimum. Referral TIDAK diterapkan pada paket. Dipakai latihan_siapkan_tagihan dan
--      pratinjau di katalog, jadi angka di dialog = angka yang ditagih. Kuota promo hanya diperiksa; pemakaiannya dihitung saat lunas
--      (pakai_kode_promo, PR 3b-1).
--   3. SIAPKAN TAGIHAN (satu transaksi). Kunci advisory per USER ('latihan:tagihan:'||user) -- lebih ketat dari per (user, produk) supaya
--      batas maks_tagihan_menunggu lintas produk juga tak bisa dilewati dua permintaan paralel. Urutan kunci: tagihan -> (fungsi lain:
--      akses user -> baris payments). Fungsi lain tidak pernah menunggu kunci tagihan, jadi tidak ada siklus. Urutan pemeriksaan:
--      input -> akun ada -> Penjualan aktif (mati: hanya p_admin_uji=true DAN latihan_admin_sah(user); bendera parameter saja tidak cukup)
--      -> produk (ada, aktif, tak diarsipkan, harga terisi, jendela jual WIB, isi valid) -> sudah_punya -> tagihan_menunggu -> batas
--      tagihan -> harga/promo -> INSERT payments (menunggu) + item_snapshot lengkap. "Kedaluwarsa" = menunggu lebih dari 24 jam
--      (sama dengan expiredAt Mayar); tagihan menunggu TANPA gateway_reference lebih dari 2 menit dianggap yatim (route mati di tengah
--      jalan) dan digagalkan otomatis + dicatat di log.
--      sudah_punya memakai logika cakupan fulfillment: hanya akses sumber 'bayar' tanpa batas waktu yang tidak dicabut, dari pembayaran
--      yang masih berhasil, tingkat sama, subtes sama atau 'semua'. Akses bonus kelas dan akses Admin (berbatas) tidak menghalangi beli.
--      Konsekuensi disengaja: kode promo berbeda untuk produk yang sama TIDAK bisa dipakai selama tagihan lama masih menunggu
--      (kembalikan tagihan lama + tautannya); setelah 24 jam atau digagalkan, boleh membuat yang baru.
--      sudah_punya = latihan_sudah_punya (satu fungsi untuk tagihan dan lencana "Sudah kamu miliki" di katalog; latihan_produk_dimiliki).
--   4. latihan_catat_tagihan_gateway menyimpan gateway_reference dan payments.tautan_bayar (kolom baru, NULL untuk kelas) hanya untuk
--      tagihan paket 'menunggu'; idempoten. latihan_gagalkan_tagihan: menunggu -> gagal saja (berhasil/refunded tidak disentuh).
--      Keduanya hanya dipanggil route server; status 'berhasil' tetap hanya dari webhook/recheck.
--   5. latihan_atur_promo_paket: berlaku_paket_latihan + daftar produk (kode_promo_paket_produk), satu transaksi, admin dicek, dilog.
--
-- CARA MENJALANKAN (SQL Editor Supabase): jalankan db/add_latihan_3b1.sql dulu (dan enum-nya). File ini berdiri sendiri sesudahnya.
--   Latihan:  BEGIN;  <file ini TANPA baris BEGIN; dan ROLLBACK;>  <db/test_latihan_3b2_DRYRUN.sql>  ROLLBACK;
--   Harapan: "PAKET 3B2 DRY-RUN [v1] Q1..Q15: LULUS". Lalu jalankan file ini apa adanya (ROLLBACK = latihan), ganti ke COMMIT bila yakin.
-- Verifikasi: db/add_latihan_3b2_verify.sql. Pembatalan: db/add_latihan_3b2_rollback.sql.

BEGIN;

DO $cek$
BEGIN
    IF to_regprocedure('public.latihan_fulfill_pembayaran(uuid)') IS NULL OR to_regprocedure('public.latihan_promo_berlaku(uuid,uuid)') IS NULL
       OR to_regprocedure('public.pakai_kode_promo(uuid,uuid)') IS NULL OR to_regprocedure('public.refund_ajukan(uuid,uuid,text)') IS NULL THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_3b1_enum.sql dan db/add_latihan_3b1.sql dulu.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'item_snapshot') THEN
        RAISE EXCEPTION 'Kolom payments.item_snapshot belum ada (db/add_latihan_3b1.sql).';
    END IF;
END $cek$;

-- ---------------------------------------------------------------- 1. kolom dan pengaturan
ALTER TABLE pengaturan_latihan ADD COLUMN IF NOT EXISTS harga_bayar_minimum INT NOT NULL DEFAULT 10000;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_harga_bayar_minimum_check;
ALTER TABLE pengaturan_latihan ADD CONSTRAINT pengaturan_latihan_harga_bayar_minimum_check CHECK (harga_bayar_minimum BETWEEN 1 AND 10000000);
ALTER TABLE pengaturan_latihan ADD COLUMN IF NOT EXISTS ambang_metode_murah INT NOT NULL DEFAULT 50000;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_ambang_metode_murah_check;
ALTER TABLE pengaturan_latihan ADD CONSTRAINT pengaturan_latihan_ambang_metode_murah_check CHECK (ambang_metode_murah BETWEEN 0 AND 100000000);
ALTER TABLE pengaturan_latihan ADD COLUMN IF NOT EXISTS batasi_metode_murah BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE pengaturan_latihan ADD COLUMN IF NOT EXISTS maks_tagihan_menunggu INT NOT NULL DEFAULT 3;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_maks_tagihan_menunggu_check;
ALTER TABLE pengaturan_latihan ADD CONSTRAINT pengaturan_latihan_maks_tagihan_menunggu_check CHECK (maks_tagihan_menunggu BETWEEN 1 AND 20);
COMMENT ON COLUMN pengaturan_latihan.harga_bayar_minimum IS 'Harga akhir Paket Latihan (setelah diskon) tidak boleh di bawah ini (rupiah).';
COMMENT ON COLUMN pengaturan_latihan.ambang_metode_murah IS 'Tagihan di bawah ini dibatasi ke QRIS + e-wallet bila batasi_metode_murah = true.';
COMMENT ON COLUMN pengaturan_latihan.batasi_metode_murah IS 'Bawaan false: aktifkan hanya setelah pembelian kecil sungguhan terbukti di Mayar.';
COMMENT ON COLUMN pengaturan_latihan.maks_tagihan_menunggu IS 'Jumlah maksimum tagihan Paket Latihan berstatus menunggu (belum kedaluwarsa) per siswa.';
INSERT INTO pengaturan_latihan (satu) VALUES (true) ON CONFLICT (satu) DO NOTHING;

ALTER TABLE payments ADD COLUMN IF NOT EXISTS tautan_bayar TEXT;
COMMENT ON COLUMN payments.tautan_bayar IS 'Paket Latihan: tautan halaman bayar gateway, disimpan supaya tagihan menunggu bisa dilanjutkan tanpa membuat tagihan ganda. NULL untuk kelas.';

-- ---------------------------------------------------------------- 2. harga + promo (satu perhitungan)
-- Status: ok | produk_tidak_ditemukan | harga_belum_diisi | kode_tidak_valid | kode_tidak_aktif | kode_belum_berlaku | kode_kedaluwarsa |
-- kode_kuota_habis | kode_tidak_berlaku_paket | harga_di_bawah_minimum. Selalu memuat harga_sebelum_diskon bila produk ada.
CREATE OR REPLACE FUNCTION latihan_hitung_harga(p_produk_id UUID, p_kode_promo TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_produk paket_latihan_produk;
    v_harga INT;
    v_kode TEXT := upper(btrim(coalesce(p_kode_promo, '')));
    v_promo kode_promo;
    v_hari DATE := (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date;
    v_diskon INT := 0;
    v_akhir INT;
    v_min INT;
BEGIN
    SELECT * INTO v_produk FROM paket_latihan_produk WHERE id = p_produk_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'produk_tidak_ditemukan');
    END IF;
    IF v_produk.harga_normal IS NULL THEN
        RETURN jsonb_build_object('status', 'harga_belum_diisi');
    END IF;
    -- Hanya produk yang sedang dijual (aktif, tidak diarsipkan, dalam jendela jual): produk lain diperlakukan seperti tidak ada,
    -- supaya pratinjau tidak membocorkan harga produk yang belum/tidak dijual.
    IF NOT EXISTS (SELECT 1 FROM latihan_produk_dijual() d WHERE d.produk_id = v_produk.id) THEN
        RETURN jsonb_build_object('status', 'produk_tidak_ditemukan');
    END IF;
    v_harga := coalesce(v_produk.harga_diskon, v_produk.harga_normal);
    v_min := coalesce((SELECT g.harga_bayar_minimum FROM pengaturan_latihan g LIMIT 1), 10000);

    IF v_kode <> '' THEN
        SELECT * INTO v_promo FROM kode_promo WHERE kode = v_kode;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('status', 'kode_tidak_valid', 'harga_sebelum_diskon', v_harga);
        END IF;
        IF v_promo.status::text <> 'aktif' THEN
            RETURN jsonb_build_object('status', 'kode_tidak_aktif', 'harga_sebelum_diskon', v_harga);
        END IF;
        IF v_promo.tanggal_mulai IS NOT NULL AND v_hari < v_promo.tanggal_mulai THEN
            RETURN jsonb_build_object('status', 'kode_belum_berlaku', 'harga_sebelum_diskon', v_harga);
        END IF;
        IF v_promo.tanggal_selesai IS NOT NULL AND v_hari > v_promo.tanggal_selesai THEN
            RETURN jsonb_build_object('status', 'kode_kedaluwarsa', 'harga_sebelum_diskon', v_harga);
        END IF;
        IF v_promo.kuota_pemakaian IS NOT NULL AND v_promo.jumlah_terpakai >= v_promo.kuota_pemakaian THEN
            RETURN jsonb_build_object('status', 'kode_kuota_habis', 'harga_sebelum_diskon', v_harga);
        END IF;
        IF NOT latihan_promo_berlaku(v_promo.id, p_produk_id) THEN
            RETURN jsonb_build_object('status', 'kode_tidak_berlaku_paket', 'harga_sebelum_diskon', v_harga);
        END IF;
        v_diskon := least(round(CASE WHEN v_promo.tipe_diskon::text = 'persen' THEN v_harga * v_promo.nilai_diskon / 100
                                     ELSE v_promo.nilai_diskon END)::int, v_harga);
    END IF;

    v_akhir := v_harga - v_diskon;
    IF v_akhir < v_min THEN
        RETURN jsonb_build_object('status', 'harga_di_bawah_minimum', 'harga_sebelum_diskon', v_harga, 'diskon', v_diskon,
                                  'harga_akhir', v_akhir, 'harga_minimum', v_min);
    END IF;
    RETURN jsonb_build_object('status', 'ok', 'harga_sebelum_diskon', v_harga, 'diskon', v_diskon, 'harga_akhir', v_akhir,
                              'kode_promo_id', v_promo.id, 'kode', nullif(v_promo.kode, ''));
END $$;

-- ---------------------------------------------------------------- 3a. sudah punya (satu logika: tagihan DAN katalog)
-- true = akses bayar tanpa batas yang masih berhasil sudah mencakup SELURUH isi produk (logika sama dengan fulfillment: sumber 'bayar',
-- tanpa batas waktu, tidak dicabut, pembayaran berhasil, tingkat sama, subtes sama atau 'semua'). Bonus kelas dan akses Admin
-- (berbatas) tidak dihitung. Produk tidak ada / isi rusak = false.
CREATE OR REPLACE FUNCTION latihan_sudah_punya(p_user_id UUID, p_produk_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_produk paket_latihan_produk;
    v_targets UUID[];
BEGIN
    SELECT * INTO v_produk FROM paket_latihan_produk WHERE id = p_produk_id;
    IF NOT FOUND OR p_user_id IS NULL THEN
        RETURN false;
    END IF;
    IF v_produk.cakupan = 'semua' THEN
        RETURN EXISTS (SELECT 1 FROM latihan_akses a JOIN payments q ON q.id = a.payment_id
                       WHERE a.user_id = p_user_id AND a.sumber = 'bayar' AND a.berakhir_pada IS NULL AND a.dicabut_pada IS NULL
                         AND q.status::text = 'berhasil' AND q.user_id = a.user_id AND a.tingkat = v_produk.tingkat AND a.subtes_id IS NULL);
    END IF;
    IF v_produk.cakupan = 'subtes' THEN
        v_targets := ARRAY[v_produk.subtes_id];
    ELSE
        v_targets := ARRAY(SELECT x.subtes_id FROM paket_latihan_produk_subtes x WHERE x.produk_id = v_produk.id);
    END IF;
    IF cardinality(v_targets) = 0 THEN
        RETURN false;
    END IF;
    RETURN NOT EXISTS (
        SELECT 1 FROM unnest(v_targets) AS t
        WHERE NOT EXISTS (SELECT 1 FROM latihan_akses a JOIN payments q ON q.id = a.payment_id
                          WHERE a.user_id = p_user_id AND a.sumber = 'bayar' AND a.berakhir_pada IS NULL AND a.dicabut_pada IS NULL
                            AND q.status::text = 'berhasil' AND q.user_id = a.user_id AND a.tingkat = v_produk.tingkat
                            AND (a.subtes_id IS NULL OR a.subtes_id = t)));
END $$;

-- Produk yang masih dijual dan sudah dimiliki siswa (untuk lencana "Sudah kamu miliki" di katalog).
CREATE OR REPLACE FUNCTION latihan_produk_dimiliki(p_user_id UUID)
RETURNS TABLE (produk_id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT p.id FROM paket_latihan_produk p
    WHERE p.aktif AND p.diarsipkan_pada IS NULL AND latihan_sudah_punya(p_user_id, p.id);
$$;

-- ---------------------------------------------------------------- 3. siapkan tagihan
-- ok memuat metode_dibatasi + batasi_metode_murah + ambang_metode_murah (route memutuskan whitelist metode dari angka ini).
-- Status: ok | input_tidak_valid | akun_tidak_ditemukan | penjualan_nonaktif | produk_tidak_ditemukan | produk_tidak_aktif | harga_belum_diisi |
-- di_luar_jendela_jual | produk_tidak_valid | sudah_punya | tagihan_menunggu | terlalu_banyak_tagihan | kode_* | harga_di_bawah_minimum.
-- Tanda tangan lama (4 argumen, sebelum persetujuan wajib) dibuang bila ada.
DROP FUNCTION IF EXISTS latihan_siapkan_tagihan(uuid, uuid, text, boolean);
CREATE OR REPLACE FUNCTION latihan_siapkan_tagihan(p_user_id UUID, p_produk_id UUID, p_kode_promo TEXT, p_admin_uji BOOLEAN, p_persetujuan_versi TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_produk paket_latihan_produk;
    v_aktif BOOLEAN;
    v_uji BOOLEAN := false;
    v_targets UUID[];
    v_h JSONB;
    v_lama payments;
    v_maks INT;
    v_menunggu INT;
    v_pay payments;
    v_order TEXT;
    v_nama_isi TEXT[];
    v_batasi BOOLEAN;
    v_bendera BOOLEAN;
    v_ambang INT;
    v_akhir INT;
    v_kode_in TEXT := upper(btrim(coalesce(p_kode_promo, '')));
    v_kode_lama TEXT;
BEGIN
    IF p_user_id IS NULL OR p_produk_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id) THEN
        RETURN jsonb_build_object('status', 'akun_tidak_ditemukan');
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:tagihan:' || p_user_id::text, 0));

    SELECT coalesce((SELECT g.penjualan_aktif FROM pengaturan_latihan g LIMIT 1), false) INTO v_aktif;
    IF NOT v_aktif THEN
        -- Bendera parameter saja tidak cukup: peran admin dicek di sini.
        IF coalesce(p_admin_uji, false) AND latihan_admin_sah(p_user_id) THEN
            v_uji := true;
        ELSE
            RETURN jsonb_build_object('status', 'penjualan_nonaktif');
        END IF;
    END IF;

    -- Persetujuan produk digital wajib (versi teks dicatat di snapshot bersama waktu server). Tanpa itu tidak ada tagihan.
    IF p_persetujuan_versi IS NULL OR btrim(p_persetujuan_versi) = '' OR length(p_persetujuan_versi) > 40 THEN
        RETURN jsonb_build_object('status', 'persetujuan_diperlukan');
    END IF;

    SELECT * INTO v_produk FROM paket_latihan_produk WHERE id = p_produk_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'produk_tidak_ditemukan');
    END IF;
    IF v_produk.diarsipkan_pada IS NOT NULL OR NOT v_produk.aktif THEN
        RETURN jsonb_build_object('status', 'produk_tidak_aktif');
    END IF;
    IF v_produk.harga_normal IS NULL THEN
        RETURN jsonb_build_object('status', 'harga_belum_diisi');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM latihan_produk_dijual() d WHERE d.produk_id = v_produk.id) THEN
        RETURN jsonb_build_object('status', 'di_luar_jendela_jual');
    END IF;

    -- Isi produk: sama dengan yang diharapkan fulfillment (subtes 1, pilihan 2..6, semua tanpa daftar).
    IF v_produk.cakupan = 'subtes' THEN
        v_targets := ARRAY[v_produk.subtes_id];
    ELSIF v_produk.cakupan = 'pilihan' THEN
        v_targets := ARRAY(SELECT x.subtes_id FROM paket_latihan_produk_subtes x WHERE x.produk_id = v_produk.id ORDER BY x.subtes_id);
        IF cardinality(v_targets) NOT BETWEEN 2 AND 6 THEN
            RETURN jsonb_build_object('status', 'produk_tidak_valid');
        END IF;
    ELSE
        v_targets := ARRAY[]::UUID[];
    END IF;

    -- Tagihan yatim (route berhenti sebelum Mayar membalas): gagalkan, supaya tidak menghalangi pembelian ini.
    WITH yatim AS (
        UPDATE payments SET status = 'gagal'
        WHERE user_id = p_user_id AND item_type::text = 'paket_latihan' AND status::text = 'menunggu'
          AND gateway_reference IS NULL AND dibuat_pada < clock_timestamp() - interval '2 minutes'
        RETURNING id)
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    SELECT NULL, 'tagihan_yatim_digagalkan', jsonb_build_object('payment_id', y.id, 'user_id', p_user_id) FROM yatim y;

    -- sudah_punya: logika yang sama dengan katalog (latihan_sudah_punya).
    IF latihan_sudah_punya(p_user_id, v_produk.id) THEN
        RETURN jsonb_build_object('status', 'sudah_punya');
    END IF;

    -- Tagihan menunggu (belum kedaluwarsa) untuk produk yang sama: kembalikan yang lama.
    SELECT * INTO v_lama FROM payments
    WHERE user_id = p_user_id AND item_type::text = 'paket_latihan' AND status::text = 'menunggu' AND item_id = v_produk.id
      AND dibuat_pada > clock_timestamp() - interval '24 hours'
    ORDER BY dibuat_pada DESC LIMIT 1;
    IF FOUND THEN
        -- kode_diabaikan: siswa mengirim kode, tetapi tagihan lama dibuat tanpa kode itu (harga lama tetap berlaku).
        v_kode_lama := (SELECT k.kode FROM kode_promo k WHERE k.id = v_lama.kode_promo_id);
        RETURN jsonb_build_object('status', 'tagihan_menunggu', 'payment_id', v_lama.id, 'order_id', v_lama.order_id,
                                  'jumlah', v_lama.jumlah::int, 'tautan_bayar', v_lama.tautan_bayar,
                                  'kode_diabaikan', (v_kode_in <> '' AND v_kode_in IS DISTINCT FROM upper(coalesce(v_kode_lama, ''))));
    END IF;

    v_maks := coalesce((SELECT g.maks_tagihan_menunggu FROM pengaturan_latihan g LIMIT 1), 3);
    SELECT count(*) INTO v_menunggu FROM payments
    WHERE user_id = p_user_id AND item_type::text = 'paket_latihan' AND status::text = 'menunggu'
      AND dibuat_pada > clock_timestamp() - interval '24 hours';
    IF v_menunggu >= v_maks THEN
        RETURN jsonb_build_object('status', 'terlalu_banyak_tagihan', 'maksimum', v_maks);
    END IF;

    v_h := latihan_hitung_harga(v_produk.id, p_kode_promo);
    IF v_h->>'status' <> 'ok' THEN
        RETURN v_h;
    END IF;
    v_akhir := (v_h->>'harga_akhir')::int;

    v_order := 'DMT-' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text || '-'
               || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, kode_promo_id, order_id, item_snapshot)
    VALUES (p_user_id, 'paket_latihan', v_produk.id, (v_h->>'harga_sebelum_diskon')::int, v_akhir, 'menunggu',
            nullif(v_h->>'kode_promo_id', '')::uuid, v_order,
            jsonb_build_object('versi', 1, 'produk_id', v_produk.id, 'nama_paket', v_produk.nama, 'cakupan', v_produk.cakupan,
                               'tingkat', v_produk.tingkat, 'subtes_ids', to_jsonb(v_targets),
                               'kode_promo_id', nullif(v_h->>'kode_promo_id', '')::uuid,
                               'harga_sebelum_diskon', (v_h->>'harga_sebelum_diskon')::int, 'harga_akhir', v_akhir,
                               'persetujuan', jsonb_build_object('versi', btrim(p_persetujuan_versi), 'waktu', to_jsonb(clock_timestamp())))
                || CASE WHEN v_uji THEN jsonb_build_object('uji_admin', true) ELSE '{}'::jsonb END)
    RETURNING * INTO v_pay;
    IF v_uji THEN
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
        VALUES (p_user_id, 'tagihan_uji_admin', jsonb_build_object('payment_id', v_pay.id, 'produk_id', v_produk.id, 'jumlah', v_akhir));
    END IF;

    v_nama_isi := ARRAY(SELECT s.nama FROM subtes s WHERE s.id = ANY (v_targets) ORDER BY s.nama);
    v_ambang := coalesce((SELECT g.ambang_metode_murah FROM pengaturan_latihan g LIMIT 1), 50000);
    v_bendera := coalesce((SELECT g.batasi_metode_murah FROM pengaturan_latihan g LIMIT 1), false);
    v_batasi := v_bendera AND v_akhir < v_ambang;

    RETURN jsonb_build_object(
        'status', 'ok', 'payment_id', v_pay.id, 'order_id', v_pay.order_id, 'jumlah', v_akhir, 'metode_dibatasi', v_batasi,
        'batasi_metode_murah', v_bendera, 'ambang_metode_murah', v_ambang,
        'ringkasan', jsonb_build_object('nama_paket', v_produk.nama, 'cakupan', v_produk.cakupan, 'tingkat', v_produk.tingkat,
                                        'isi', to_jsonb(v_nama_isi), 'harga_sebelum_diskon', (v_h->>'harga_sebelum_diskon')::int,
                                        'diskon', (v_h->>'diskon')::int, 'harga_akhir', v_akhir, 'kode', v_h->>'kode'));
END $$;

-- ---------------------------------------------------------------- 4. tautan gateway dan gagalkan tagihan
-- Status: ok | sudah_dicatat | tidak_ditemukan | bukan_paket_latihan | tidak_menunggu | input_tidak_valid | referensi_dobel.
CREATE OR REPLACE FUNCTION latihan_catat_tagihan_gateway(p_payment_id UUID, p_gateway_reference TEXT, p_tautan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pay payments;
BEGIN
    IF p_payment_id IS NULL OR p_gateway_reference IS NULL OR btrim(p_gateway_reference) = '' OR p_tautan IS NULL OR btrim(p_tautan) = '' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_pay.item_type::text <> 'paket_latihan' THEN
        RETURN jsonb_build_object('status', 'bukan_paket_latihan');
    END IF;
    IF v_pay.gateway_reference IS NOT DISTINCT FROM p_gateway_reference THEN
        RETURN jsonb_build_object('status', 'sudah_dicatat');
    END IF;
    IF v_pay.status::text <> 'menunggu' OR v_pay.gateway_reference IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'tidak_menunggu');
    END IF;
    BEGIN
        UPDATE payments SET gateway_reference = p_gateway_reference, tautan_bayar = p_tautan WHERE id = p_payment_id;
    EXCEPTION WHEN unique_violation THEN
        RETURN jsonb_build_object('status', 'referensi_dobel');
    END;
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- Status: ok | sudah_gagal | tidak_diubah (berhasil/refunded: tidak disentuh) | tidak_ditemukan | bukan_paket_latihan.
CREATE OR REPLACE FUNCTION latihan_gagalkan_tagihan(p_payment_id UUID, p_alasan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pay payments;
BEGIN
    IF p_payment_id IS NULL THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_pay.item_type::text <> 'paket_latihan' THEN
        RETURN jsonb_build_object('status', 'bukan_paket_latihan');
    END IF;
    IF v_pay.status::text = 'gagal' THEN
        RETURN jsonb_build_object('status', 'sudah_gagal');
    END IF;
    IF v_pay.status::text <> 'menunggu' THEN
        RETURN jsonb_build_object('status', 'tidak_diubah', 'status_pembayaran', v_pay.status::text);
    END IF;
    UPDATE payments SET status = 'gagal' WHERE id = p_payment_id;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (NULL, 'tagihan_digagalkan', jsonb_build_object('payment_id', p_payment_id, 'alasan', left(coalesce(p_alasan, ''), 200)));
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- ---------------------------------------------------------------- 5. admin: pengaturan penjualan dan cakupan promo
-- p_data: kunci opsional harga_bayar_minimum (1..10000000), ambang_metode_murah (0..100000000), batasi_metode_murah (boolean),
-- maks_tagihan_menunggu (1..20). Hanya kunci yang ada diubah. Status: ok | tidak_berubah | bukan_admin | input_tidak_valid.
CREATE OR REPLACE FUNCTION latihan_simpan_pengaturan_bayar(p_admin_id UUID, p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_g pengaturan_latihan;
    v_k TEXT;
    v_n NUMERIC;
    v_ubah JSONB := '{}'::jsonb;
    v_lama JSONB := '{}'::jsonb;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' OR p_data = '{}'::jsonb THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Tidak ada pengaturan yang dikirim.');
    END IF;
    FOR v_k IN SELECT jsonb_object_keys(p_data) LOOP
        IF v_k NOT IN ('harga_bayar_minimum', 'ambang_metode_murah', 'batasi_metode_murah', 'maks_tagihan_menunggu') THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Pengaturan tidak dikenal: ' || left(v_k, 40));
        END IF;
    END LOOP;
    IF p_data ? 'batasi_metode_murah' AND jsonb_typeof(p_data->'batasi_metode_murah') <> 'boolean' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Pembatasan metode harus ya atau tidak.');
    END IF;
    FOREACH v_k IN ARRAY ARRAY['harga_bayar_minimum', 'ambang_metode_murah', 'maks_tagihan_menunggu'] LOOP
        IF p_data ? v_k THEN
            IF jsonb_typeof(p_data->v_k) <> 'number' THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Nilai ' || v_k || ' harus angka.');
            END IF;
            v_n := (p_data->>v_k)::numeric;
            IF v_n <> trunc(v_n)
               OR (v_k = 'harga_bayar_minimum' AND v_n NOT BETWEEN 1 AND 10000000)
               OR (v_k = 'ambang_metode_murah' AND v_n NOT BETWEEN 0 AND 100000000)
               OR (v_k = 'maks_tagihan_menunggu' AND v_n NOT BETWEEN 1 AND 20) THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Nilai ' || v_k || ' di luar batas yang diizinkan.');
            END IF;
        END IF;
    END LOOP;

    INSERT INTO pengaturan_latihan (satu) VALUES (true) ON CONFLICT (satu) DO NOTHING;
    SELECT * INTO v_g FROM pengaturan_latihan WHERE satu FOR UPDATE;
    IF p_data ? 'harga_bayar_minimum' AND (p_data->>'harga_bayar_minimum')::int <> v_g.harga_bayar_minimum THEN
        v_lama := v_lama || jsonb_build_object('harga_bayar_minimum', v_g.harga_bayar_minimum);
        v_ubah := v_ubah || jsonb_build_object('harga_bayar_minimum', (p_data->>'harga_bayar_minimum')::int);
    END IF;
    IF p_data ? 'ambang_metode_murah' AND (p_data->>'ambang_metode_murah')::int <> v_g.ambang_metode_murah THEN
        v_lama := v_lama || jsonb_build_object('ambang_metode_murah', v_g.ambang_metode_murah);
        v_ubah := v_ubah || jsonb_build_object('ambang_metode_murah', (p_data->>'ambang_metode_murah')::int);
    END IF;
    IF p_data ? 'batasi_metode_murah' AND (p_data->>'batasi_metode_murah')::boolean <> v_g.batasi_metode_murah THEN
        v_lama := v_lama || jsonb_build_object('batasi_metode_murah', v_g.batasi_metode_murah);
        v_ubah := v_ubah || jsonb_build_object('batasi_metode_murah', (p_data->>'batasi_metode_murah')::boolean);
    END IF;
    IF p_data ? 'maks_tagihan_menunggu' AND (p_data->>'maks_tagihan_menunggu')::int <> v_g.maks_tagihan_menunggu THEN
        v_lama := v_lama || jsonb_build_object('maks_tagihan_menunggu', v_g.maks_tagihan_menunggu);
        v_ubah := v_ubah || jsonb_build_object('maks_tagihan_menunggu', (p_data->>'maks_tagihan_menunggu')::int);
    END IF;
    IF v_ubah = '{}'::jsonb THEN
        RETURN jsonb_build_object('status', 'tidak_berubah');
    END IF;
    UPDATE pengaturan_latihan SET
        harga_bayar_minimum = coalesce((v_ubah->>'harga_bayar_minimum')::int, harga_bayar_minimum),
        ambang_metode_murah = coalesce((v_ubah->>'ambang_metode_murah')::int, ambang_metode_murah),
        batasi_metode_murah = coalesce((v_ubah->>'batasi_metode_murah')::boolean, batasi_metode_murah),
        maks_tagihan_menunggu = coalesce((v_ubah->>'maks_tagihan_menunggu')::int, maks_tagihan_menunggu)
    WHERE satu;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru) VALUES (p_admin_id, 'pengaturan_bayar', v_lama, v_ubah);
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- p_berlaku false: flag dimatikan dan cakupan produk dikosongkan. p_produk_ids kosong/NULL (saat berlaku) = semua paket.
-- Status: ok | tidak_berubah | bukan_admin | kode_tidak_ditemukan | produk_tidak_ditemukan | input_tidak_valid.
CREATE OR REPLACE FUNCTION latihan_atur_promo_paket(p_admin_id UUID, p_kode_promo_id UUID, p_berlaku BOOLEAN, p_produk_ids UUID[])
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama_berlaku BOOLEAN;
    v_lama_produk UUID[];
    v_baru UUID[];
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_kode_promo_id IS NULL OR p_berlaku IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    SELECT k.berlaku_paket_latihan INTO v_lama_berlaku FROM kode_promo k WHERE k.id = p_kode_promo_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'kode_tidak_ditemukan');
    END IF;
    v_baru := CASE WHEN p_berlaku THEN ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_produk_ids, ARRAY[]::uuid[])) AS x WHERE x IS NOT NULL ORDER BY x)
                   ELSE ARRAY[]::UUID[] END;
    IF cardinality(v_baru) > 200 THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF (SELECT count(*) FROM paket_latihan_produk q WHERE q.id = ANY (v_baru)) <> cardinality(v_baru) THEN
        RETURN jsonb_build_object('status', 'produk_tidak_ditemukan');
    END IF;
    v_lama_produk := ARRAY(SELECT x.produk_id FROM kode_promo_paket_produk x WHERE x.kode_promo_id = p_kode_promo_id ORDER BY x.produk_id);
    IF v_lama_berlaku = p_berlaku AND v_lama_produk = v_baru THEN
        RETURN jsonb_build_object('status', 'tidak_berubah');
    END IF;
    UPDATE kode_promo SET berlaku_paket_latihan = p_berlaku WHERE id = p_kode_promo_id;
    -- Penggantian cakupan oleh Admin: penjaga cakupan (trigger di bawah) tidak boleh mematikan flag selama baris diganti.
    PERFORM set_config('latihan.atur_promo', '1', true);
    DELETE FROM kode_promo_paket_produk WHERE kode_promo_id = p_kode_promo_id;
    INSERT INTO kode_promo_paket_produk (kode_promo_id, produk_id) SELECT p_kode_promo_id, x FROM unnest(v_baru) AS x;
    PERFORM set_config('latihan.atur_promo', '', true);
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
    VALUES (p_admin_id, 'promo_paket', jsonb_build_object('kode_promo_id', p_kode_promo_id, 'berlaku', v_lama_berlaku, 'produk_ids', to_jsonb(v_lama_produk)),
            jsonb_build_object('kode_promo_id', p_kode_promo_id, 'berlaku', p_berlaku, 'produk_ids', to_jsonb(v_baru)));
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- ---------------------------------------------------------------- 6. penjaga cakupan promo
-- Tanpa baris di kode_promo_paket_produk berarti "semua paket". Bila baris cakupan TERAKHIR suatu kode hilang karena produknya dihapus
-- (ON DELETE CASCADE), kode itu tidak boleh melebar ke semua paket: flag berlaku_paket_latihan dimatikan dan dicatat di log.
-- Penggantian cakupan oleh Admin (latihan_atur_promo_paket) dikecualikan lewat setelan transaksi 'latihan.atur_promo'.
CREATE OR REPLACE FUNCTION kode_promo_paket_jaga_cakupan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF coalesce(current_setting('latihan.atur_promo', true), '') = '1' THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM kode_promo_paket_produk x WHERE x.kode_promo_id = OLD.kode_promo_id) THEN
        WITH mati AS (
            UPDATE kode_promo SET berlaku_paket_latihan = false WHERE id = OLD.kode_promo_id AND berlaku_paket_latihan RETURNING id)
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
        SELECT NULL, 'promo_paket_dimatikan', jsonb_build_object('kode_promo_id', m.id, 'alasan', 'cakupan_produk_habis') FROM mati m;
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_kode_promo_paket_jaga_cakupan ON kode_promo_paket_produk;
CREATE TRIGGER trg_kode_promo_paket_jaga_cakupan
    AFTER DELETE ON kode_promo_paket_produk
    FOR EACH ROW EXECUTE FUNCTION kode_promo_paket_jaga_cakupan();

-- ---------------------------------------------------------------- hak eksekusi (hanya service_role)
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'latihan_hitung_harga', 'latihan_sudah_punya', 'latihan_produk_dimiliki', 'latihan_siapkan_tagihan', 'latihan_catat_tagihan_gateway',
            'latihan_gagalkan_tagihan', 'latihan_simpan_pengaturan_bayar', 'latihan_atur_promo_paket', 'kode_promo_paket_jaga_cakupan')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- Pemeriksaan cepat.
SELECT to_regprocedure('public.latihan_siapkan_tagihan(uuid,uuid,text,boolean,text)') IS NOT NULL AS siapkan_ada,
       (SELECT g.penjualan_aktif FROM pengaturan_latihan g LIMIT 1) AS penjualan_aktif_harus_false,
       (SELECT g.batasi_metode_murah FROM pengaturan_latihan g LIMIT 1) AS batasi_metode_harus_false;

NOTIFY pgrst, 'reload schema';

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
