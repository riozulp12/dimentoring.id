-- Migration PR 3b-1 Paket Latihan: fulfillment pembelian, antrean refund, anomali pembayaran, promo atomik, perbaikan beli ulang
-- setelah refund. BELUM ADA jalur beli untuk siswa (itu PR 3b-2): migrasi ini hanya menyiapkan sisi basis data dan sisi webhook.
-- Keputusan Rio 15 Des 2026. Aditif, idempoten, kompatibel mundur (Preview dan Production berbagi satu database).
--
-- KEPUTUSAN RANCANGAN (semua ditulis di sini supaya bisa ditinjau):
--   1. ENUM. payment_item_type mendapat 'paket_latihan' (file TERPISAH db/add_latihan_3b1_enum.sql, harus COMMIT dulu: nilai enum
--      baru tidak bisa dipakai di transaksi yang sama). Semua fungsi di file ini membandingkan item_type lewat ::text, jadi
--      mengenali 'paket_latihan' DAN baris lama 'lainnya' bila perlu (latihan_hapus_produk: produk yang pernah dipakai pembayaran
--      'lainnya' dengan item_id = produk tetap diarsipkan, bukan dihapus). Pembayaran Paket Latihan wajib membawa item_snapshot
--      (CHECK payments_paket_latihan_snapshot).
--   2. SNAPSHOT. payments.item_snapshot JSONB NULL: {versi:1, produk_id, cakupan('subtes'|'pilihan'|'semua'), tingkat, subtes_ids[],
--      kode_promo_id, harga_sebelum_diskon, harga_akhir} diisi saat tagihan dibuat (PR 3b-2). Fulfillment HANYA membaca snapshot,
--      tidak membaca komposisi produk saat dibayar. Snapshot tidak valid -> tidak ada akses, anomali 'fulfillment_gagal',
--      status 'snapshot_tidak_valid' (kode TS membalas 500 supaya webhook dikirim ulang dan Admin melihat anomalinya).
--      Bentuk baris akses: 'subtes' = 1 baris; 'pilihan' = 1 baris per subtes dengan grup_id sama; 'semua' = 1 baris cakupan
--      'semua' (subtes_id NULL, ikut subtes yang kelak ditambah, sama dengan akses 'semua' buatan Admin). sumber 'bayar',
--      berakhir_pada NULL (tanpa batas), payment_id terisi.
--   3. FULFILLMENT (latihan_fulfill_pembayaran). Satu transaksi: kunci per siswa (advisory 'latihan:akses:<user>', sama dengan
--      latihan_beri_akses_admin) lalu baris payment FOR UPDATE. Idempoten per (payment_id, subtes_id) lewat indeks
--      uq_latihan_akses_payment_subtes (INSERT ... ON CONFLICT (payment_id, coalesce(subtes_id, 0-uuid)) DO NOTHING). BAYAR GANDA:
--      subtes+tingkat yang SUDAH tercakup akses bayar tanpa batas milik pembayaran LAIN yang masih berhasil (subtes sama atau 'semua')
--      dilewati: tidak ada baris duplikat, akses sah tidak disentuh, anomali 'bayar_ganda' dicatat. Konsekuensi yang disengaja:
--      bila pembayaran pertama kelak di-refund, pembayaran kedua TIDAK otomatis menghidupkan akses (tidak ada baris untuknya);
--      catatan anomali memberi tahu Admin. Normalnya yang di-refund adalah pembayaran ganda itu sendiri (dana penuh).
--      payments.status 'refunded' -> tidak ada akses + anomali 'lunas_setelah_refund'. Belum 'berhasil' / item_type lain -> tidak
--      melakukan apa pun, status jelas. Akses tanpa batas mengalahkan akses berbatas: aturan PR 2 yang sudah ada
--      (latihan_akses_berlaku / latihan_sumber_akses menghitung semua baris sah; NULL = tanpa batas), tidak diubah.
--   4. ANTREAN REFUND UMUM (permintaan_refund). Satu permintaan AKTIF (diajukan/disetujui) per payment (indeks unik parsial).
--      refund_ajukan / refund_putuskan / refund_tandai_selesai: SECURITY DEFINER, hanya service_role, Admin diperiksa di SQL
--      (latihan_admin_sah). Aplikasi TIDAK mengirim uang: Admin transfer manual di luar aplikasi lalu menandai selesai.
--      Disetujui + paket_latihan: SATU transaksi = payments 'refunded' + cabut SEMUA baris latihan_akses berpayment_id itu (bundel
--      ikut) + log; akses lain milik siswa (bonus kelas, Admin, pembayaran lain) tidak disentuh. Referral tidak terlibat
--      (paket_latihan dikecualikan di konversi_referral). Disetujui + kelas: HANYA status + eksekusi_manual_diperlukan=true;
--      enrollments, poin, bonus TIDAK diubah (SQL manual sampai kebijakan refund kelas diputuskan). jumlah_dana wajib 1..jumlah
--      bayar saat disetujui (tidak boleh melebihi yang dibayar); kebijakan "kesalahan kami = dana penuh" tidak dipaksa di SQL
--      (kebijaksanaan Admin). Tolak wajib beralasan. Tanda-tangan 'sudah_*' memberi respons idempoten pada klik ganda.
--   5. ANOMALI (pembayaran_anomali). Satu baris TERBUKA per (payment_id, jenis) (indeks unik parsial); catat_pembayaran_anomali
--      idempoten. Dipanggil dari kode webhook/recheck (lunas_setelah_gagal/refund/kedaluwarsa, nominal_beda, fulfillment_gagal)
--      dan dari SQL ini (bayar_ganda, lunas_setelah_refund, promo_melebihi_batas, fulfillment_gagal untuk snapshot rusak).
--   5b. PERBAIKAN SETELAH REVIEW. (i) Bayar ganda lalu refund pembayaran PERTAMA: refund_putuskan (paket, disetujui) sesudah mencabut akses
--      menjalankan latihan_fulfill_pembayaran untuk payment paket lain milik siswa yang berhasil, belum refunded, tanpa permintaan refund
--      aktif, dan punya anomali 'bayar_ganda' terbuka (satu transaksi); anomali ditutup (selesai_oleh NULL) bila tidak ada subtes yang
--      masih dilewati. Kunci user diambil di awal refund_putuskan (urutan kunci sama dengan fulfillment). (ii) jumlah_dana dibulatkan 2 desimal
--      dan wajib >= 1 (jumlah_tidak_valid), bukan lagi galat CHECK. (iii) tutup_anomali_otomatis: latihan_fulfill_pembayaran yang berhasil
--      menutup 'fulfillment_gagal'; kode syncPayment menutup 'nominal_beda' saat payment akhirnya lunas. Jenis lain tidak pernah ditutup otomatis.
--   6. PROMO ATOMIK. pakai_kode_promo(promo, payment): satu UPDATE ... WHERE jumlah_terpakai < kuota_pemakaian RETURNING, idempoten per
--      payment lewat pemakaian_kode_promo (PK payment_id). Batas penuh saat lunas (balapan): akses/kelas TETAP diberikan, pemakaian
--      tidak dihitung, anomali 'promo_melebihi_batas'. Cakupan promo untuk paket: kode_promo.berlaku_paket_latihan (bawaan false:
--      kode lama tidak berubah) + kode_promo_paket_produk (tanpa baris = semua paket, ada baris = hanya produk itu);
--      latihan_promo_berlaku(promo, produk) hanya memeriksa cakupan ini (status/tanggal/kuota tetap urusan validasi checkout 3b-2).
--   7. BELI ULANG KELAS SETELAH REFUND. Upsert enrollment di kode webhook menimpa baris lama tetapi alasan_keluar='refund',
--      tanggal_keluar, dan tanggal_daftar tidak ikut diperbarui, sehingga siswa tampil "sudah keluar". Perbaikan:
--      enrollment_aktifkan_ulang(user, kelas, payment) dipanggil sebelum upsert: bila pendaftaran lama keluar karena refund DAN
--      pembayaran ini lunas SESUDAH keluarnya (pembayaran lama yang terlambat/diulang tidak menghidupkan pendaftaran yang sudah di-refund),
--      maka alasan_keluar=NULL, tanggal_keluar=NULL, tanggal_daftar=sekarang, dan tanggal daftar ASLI disimpan di kolom baru
--      enrollments.tanggal_daftar_awal (hanya diisi sekali) + dicatat di log_paket_latihan ('enrollment_aktif_ulang').
--      ANALISIS ATURAN BONUS 3A: baris bonus latihan_akses (satu per rangkaian, enrollment_id sama karena baris ditimpa, bukan
--      dibuat ulang) tetap bersama mulai_pada aslinya, jadi MASA BONUS (latihan_masa_bonus: gabungan jendela dari mulai_pada) dan
--      penghitungan kuota (sejak awal masa) tidak berubah: beli-pakai 30 soal-refund-beli ulang tetap sisa 0, kuota baru hanya
--      sesudah jeda tanpa jendela. Satu-satunya input bonus yang memakai enrollments.tanggal_daftar adalah (i) batas keras 120 hari
--      dari pendaftaran PERTAMA rangkaian dan (ii) aturan sambungan pindah_kelas/pindah_mode. Agar reset tanggal_daftar TIDAK mengubah
--      keduanya, latihan_sambungan, latihan_akhir_bonus, dan latihan_akhir_bonus_asli sekarang memakai
--      coalesce(tanggal_daftar_awal, tanggal_daftar). Baris tanpa reset (tanggal_daftar_awal NULL) berperilaku persis seperti sebelumnya.
--      Pendaftaran yang pernah diisi sesi_kelas tetap membawa sesi lamanya (tidak dihapus; itu data absensi dan honor).
--   8. PRIVASI. latihan_anonimkan_akun ditambah: alasan siswa dan catatan Admin pada permintaan_refund serta catatan selesai anomali
--      milik akun itu menjadi '[dianonimkan]'. Log baru memakai kunci user_id/alasan sehingga ikut dibersihkan latihan_log_anonim.
--
-- RLS: tabel baru aktif tanpa policy untuk anon/authenticated (akses lewat API service_role). Semua fungsi baru: EXECUTE hanya
-- service_role, search_path aman.
--
-- Prasyarat: db/add_latihan_3a.sql dan db/add_latihan_3b1_enum.sql (SUDAH COMMIT).
--
-- URUTAN RILIS: (1) db/add_latihan_3b1_enum.sql, COMMIT; (2) file ini; (3) deploy kode. Kode baru TANPA SQL: pembayaran kelas tetap
-- berjalan (promo memakai jalur lama bila RPC pakai_kode_promo belum ada; enrollment_aktifkan_ulang yang hilang hanya dicatat);
-- pembayaran paket_latihan memang belum bisa dibuat (tidak ada jalur beli), dan bila terjadi, RPC fulfillment yang hilang membuat
-- webhook membalas 500 (tidak ada akses diberikan, status payment tetap 'berhasil' dan bisa diproses ulang lewat recheck Admin, uang tidak
-- hilang tanpa jejak). SQL baru dengan kode lama: tidak berpengaruh (tabel/fungsi tambahan; fungsi bonus identik untuk baris tanpa reset).
--
-- DRY-RUN sebelum COMMIT (SQL Editor): jalankan db/add_latihan_3b1_enum.sql lebih dulu (permanen, tidak berbahaya), lalu
--     BEGIN;
--     <isi file ini TANPA baris BEGIN; dan ROLLBACK;>
--     <isi db/test_latihan_3b1_DRYRUN.sql>   (juga db/test_latihan_akses_DRYRUN.sql, ..._selamanya_, ..._paket_daftar_, ..._3a_ harus tetap lulus)
--     ROLLBACK;
--   Harapan: "PAKET 3B1 DRY-RUN [v6] P1..P17: LULUS". Lalu jalankan file ini apa adanya (ROLLBACK = latihan), ganti ke COMMIT bila yakin.
-- Verifikasi: db/add_latihan_3b1_verify.sql. Pembatalan: db/add_latihan_3b1_rollback.sql.

BEGIN;

DO $cek$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
                   WHERE t.typname = 'payment_item_type' AND e.enumlabel = 'paket_latihan') THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_3b1_enum.sql dulu dan COMMIT.';
    END IF;
    IF to_regprocedure('public.latihan_bonus_kuota()') IS NULL OR to_regprocedure('public.latihan_admin_sah(uuid)') IS NULL
       OR to_regprocedure('public.latihan_anonimkan_akun(uuid)') IS NULL THEN
        RAISE EXCEPTION 'Jalankan db/add_latihan_3a.sql dulu.';
    END IF;
END $cek$;

-- ---------------------------------------------------------------- 1. kolom dan tabel
ALTER TABLE payments ADD COLUMN IF NOT EXISTS item_snapshot JSONB;
COMMENT ON COLUMN payments.item_snapshot IS
    'Paket Latihan: isi pembelian saat tagihan dibuat (fulfillment memakai ini, bukan produk saat dibayar). NULL untuk kelas.';
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_paket_latihan_snapshot;
ALTER TABLE payments ADD CONSTRAINT payments_paket_latihan_snapshot CHECK (
    item_type::text <> 'paket_latihan' OR (item_snapshot IS NOT NULL AND jsonb_typeof(item_snapshot) = 'object'));

ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS tanggal_daftar_awal TIMESTAMPTZ;
COMMENT ON COLUMN enrollments.tanggal_daftar_awal IS
    'Tanggal daftar ASLI sebelum direset karena beli ulang setelah refund (enrollment_aktifkan_ulang). NULL = tidak pernah direset.';

ALTER TABLE kode_promo ADD COLUMN IF NOT EXISTS berlaku_paket_latihan BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN kode_promo.berlaku_paket_latihan IS
    'true = kode boleh dipakai untuk Paket Latihan. Tanpa baris di kode_promo_paket_produk = semua paket; dengan baris = hanya produk itu.';

CREATE TABLE IF NOT EXISTS kode_promo_paket_produk (
    kode_promo_id UUID NOT NULL REFERENCES kode_promo(id) ON DELETE CASCADE,
    produk_id UUID NOT NULL REFERENCES paket_latihan_produk(id) ON DELETE CASCADE,
    PRIMARY KEY (kode_promo_id, produk_id)
);

CREATE TABLE IF NOT EXISTS pemakaian_kode_promo (
    payment_id UUID PRIMARY KEY REFERENCES payments(id) ON DELETE CASCADE,
    kode_promo_id UUID NOT NULL REFERENCES kode_promo(id),
    dihitung BOOLEAN NOT NULL,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS pembayaran_anomali (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    jenis TEXT NOT NULL,
    catatan TEXT,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    selesai_pada TIMESTAMPTZ,
    selesai_oleh UUID REFERENCES users(id) ON DELETE SET NULL,
    catatan_selesai TEXT,
    CONSTRAINT pembayaran_anomali_jenis_valid CHECK (jenis IN (
        'lunas_setelah_gagal', 'lunas_setelah_refund', 'lunas_setelah_kedaluwarsa', 'bayar_ganda',
        'nominal_beda', 'fulfillment_gagal', 'promo_melebihi_batas', 'lainnya'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pembayaran_anomali_terbuka ON pembayaran_anomali (payment_id, jenis) WHERE selesai_pada IS NULL;
CREATE INDEX IF NOT EXISTS idx_pembayaran_anomali_daftar ON pembayaran_anomali (selesai_pada, dibuat_pada DESC);

CREATE TABLE IF NOT EXISTS permintaan_refund (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL,
    alasan_siswa TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'diajukan',
    jenis_refund TEXT,
    jumlah_dana NUMERIC(12,2),
    alasan_admin TEXT,
    eksekusi_manual_diperlukan BOOLEAN NOT NULL DEFAULT false,
    diputuskan_oleh UUID REFERENCES users(id) ON DELETE SET NULL,
    diputuskan_pada TIMESTAMPTZ,
    transfer_selesai_pada TIMESTAMPTZ,
    transfer_catatan TEXT,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT permintaan_refund_isi_valid CHECK (
        item_type IN ('kelas', 'paket_latihan')
        AND char_length(btrim(alasan_siswa)) BETWEEN 1 AND 500
        AND status IN ('diajukan', 'disetujui', 'ditolak', 'selesai')
        AND (jenis_refund IS NULL OR jenis_refund IN ('kesalahan_kami', 'lainnya'))
        AND (jumlah_dana IS NULL OR jumlah_dana > 0)
        AND (status NOT IN ('disetujui', 'selesai') OR (jenis_refund IS NOT NULL AND jumlah_dana IS NOT NULL))
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_permintaan_refund_aktif ON permintaan_refund (payment_id) WHERE status IN ('diajukan', 'disetujui');
CREATE INDEX IF NOT EXISTS idx_permintaan_refund_user ON permintaan_refund (user_id, dibuat_pada DESC);
CREATE INDEX IF NOT EXISTS idx_permintaan_refund_status ON permintaan_refund (status, dibuat_pada DESC);

ALTER TABLE kode_promo_paket_produk ENABLE ROW LEVEL SECURITY;
ALTER TABLE pemakaian_kode_promo ENABLE ROW LEVEL SECURITY;
ALTER TABLE pembayaran_anomali ENABLE ROW LEVEL SECURITY;
ALTER TABLE permintaan_refund ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kode_promo_paket_produk, pemakaian_kode_promo, pembayaran_anomali, permintaan_refund FROM PUBLIC, anon, authenticated;
GRANT SELECT ON kode_promo_paket_produk, pemakaian_kode_promo, pembayaran_anomali, permintaan_refund TO service_role;

-- ---------------------------------------------------------------- 2. anomali pembayaran
CREATE OR REPLACE FUNCTION catat_pembayaran_anomali(p_payment_id UUID, p_jenis TEXT, p_catatan TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id UUID;
BEGIN
    IF p_payment_id IS NULL OR p_jenis IS NULL OR p_jenis NOT IN (
        'lunas_setelah_gagal', 'lunas_setelah_refund', 'lunas_setelah_kedaluwarsa', 'bayar_ganda',
        'nominal_beda', 'fulfillment_gagal', 'promo_melebihi_batas', 'lainnya') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM payments p WHERE p.id = p_payment_id) THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    INSERT INTO pembayaran_anomali (payment_id, jenis, catatan)
    VALUES (p_payment_id, p_jenis, nullif(left(btrim(coalesce(p_catatan, '')), 500), ''))
    ON CONFLICT (payment_id, jenis) WHERE selesai_pada IS NULL DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
        SELECT a.id INTO v_id FROM pembayaran_anomali a
        WHERE a.payment_id = p_payment_id AND a.jenis = p_jenis AND a.selesai_pada IS NULL;
        RETURN jsonb_build_object('status', 'sudah_ada', 'anomali_id', v_id);
    END IF;
    RETURN jsonb_build_object('status', 'ok', 'anomali_id', v_id);
END $$;

-- Penutupan OTOMATIS oleh sistem, hanya untuk dua jenis yang selesai dengan sendirinya (masalahnya hilang): 'fulfillment_gagal' (akses
-- akhirnya diberikan) dan 'nominal_beda' (pembayaran akhirnya lunas dengan nominal cocok). Hanya bila payment 'berhasil'. Jenis lain
-- (bayar_ganda, lunas_setelah_refund, promo_melebihi_batas, ...) butuh keputusan manusia dan DITOLAK di sini. selesai_oleh NULL = sistem.
CREATE OR REPLACE FUNCTION tutup_anomali_otomatis(p_payment_id UUID, p_jenis TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_n INT;
BEGIN
    IF p_payment_id IS NULL OR p_jenis IS NULL OR p_jenis NOT IN ('fulfillment_gagal', 'nominal_beda') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    UPDATE pembayaran_anomali a
    SET selesai_pada = clock_timestamp(), selesai_oleh = NULL,
        catatan_selesai = 'Ditutup otomatis oleh sistem: masalahnya sudah teratasi.'
    WHERE a.payment_id = p_payment_id AND a.jenis = p_jenis AND a.selesai_pada IS NULL
      AND EXISTS (SELECT 1 FROM payments p WHERE p.id = p_payment_id AND p.status::text = 'berhasil');
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN jsonb_build_object('status', 'ok', 'ditutup', v_n);
END $$;

CREATE OR REPLACE FUNCTION pembayaran_anomali_selesai(p_anomali_id UUID, p_oleh UUID, p_catatan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_a pembayaran_anomali;
BEGIN
    IF NOT latihan_admin_sah(p_oleh) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    SELECT * INTO v_a FROM pembayaran_anomali WHERE id = p_anomali_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_a.selesai_pada IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'sudah_selesai');
    END IF;
    UPDATE pembayaran_anomali
    SET selesai_pada = clock_timestamp(), selesai_oleh = p_oleh,
        catatan_selesai = nullif(left(btrim(coalesce(p_catatan, '')), 500), '')
    WHERE id = p_anomali_id;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (p_oleh, 'anomali_selesai', jsonb_build_object('anomali_id', p_anomali_id, 'payment_id', v_a.payment_id, 'jenis', v_a.jenis));
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- ---------------------------------------------------------------- 3. promo: atomik dan cakupan paket
CREATE OR REPLACE FUNCTION pakai_kode_promo(p_kode_promo_id UUID, p_payment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pay payments;
    v_baru BOOLEAN;
    v_terhitung UUID;
BEGIN
    IF p_kode_promo_id IS NULL THEN
        RETURN jsonb_build_object('status', 'tanpa_promo');
    END IF;
    IF p_payment_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    SELECT * INTO v_pay FROM payments WHERE id = p_payment_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_pay.kode_promo_id IS DISTINCT FROM p_kode_promo_id THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF v_pay.status::text <> 'berhasil' THEN
        RETURN jsonb_build_object('status', 'belum_lunas');
    END IF;

    -- Idempoten per pembayaran: hanya pemanggil yang berhasil memasukkan baris ini yang menghitung.
    INSERT INTO pemakaian_kode_promo (payment_id, kode_promo_id, dihitung)
    VALUES (p_payment_id, p_kode_promo_id, false)
    ON CONFLICT (payment_id) DO NOTHING
    RETURNING true INTO v_baru;
    IF v_baru IS NULL THEN
        RETURN jsonb_build_object('status', 'sudah_dihitung');
    END IF;

    UPDATE kode_promo
    SET jumlah_terpakai = jumlah_terpakai + 1
    WHERE id = p_kode_promo_id AND (kuota_pemakaian IS NULL OR jumlah_terpakai < kuota_pemakaian)
    RETURNING id INTO v_terhitung;
    IF v_terhitung IS NOT NULL THEN
        UPDATE pemakaian_kode_promo SET dihitung = true WHERE payment_id = p_payment_id;
        RETURN jsonb_build_object('status', 'dihitung');
    END IF;

    PERFORM catat_pembayaran_anomali(p_payment_id, 'promo_melebihi_batas',
        'Kuota kode promo sudah penuh saat pembayaran ini lunas. Pembeli tetap menerima akses/kelas; pemakaian tidak dihitung.');
    RETURN jsonb_build_object('status', 'melebihi_batas');
END $$;

-- Cakupan saja: berlaku_paket_latihan, dan (bila ada baris) produknya cocok. Tanpa baris = semua paket.
CREATE OR REPLACE FUNCTION latihan_promo_berlaku(p_kode_promo_id UUID, p_produk_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT coalesce((
        SELECT k.berlaku_paket_latihan
               AND (NOT EXISTS (SELECT 1 FROM kode_promo_paket_produk x WHERE x.kode_promo_id = k.id)
                    OR EXISTS (SELECT 1 FROM kode_promo_paket_produk x WHERE x.kode_promo_id = k.id AND x.produk_id = p_produk_id))
        FROM kode_promo k WHERE k.id = p_kode_promo_id), false);
$$;

-- ---------------------------------------------------------------- 4. fulfillment pembelian Paket Latihan
CREATE OR REPLACE FUNCTION latihan_fulfill_pembayaran(p_payment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID;
    v_pay payments;
    v_snap JSONB;
    v_cakupan TEXT;
    v_tingkat TEXT;
    v_produk UUID;
    v_targets UUID[];
    v_t UUID;
    v_grup UUID;
    v_id UUID;
    v_beri UUID[] := ARRAY[]::UUID[];
    v_ada INT := 0;
    v_lewat UUID[] := ARRAY[]::UUID[];
    v_lewat_semua BOOLEAN := false;
    v_valid BOOLEAN := true;
BEGIN
    SELECT p.user_id INTO v_user FROM payments p WHERE p.id = p_payment_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || v_user::text, 0));
    SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;

    IF v_pay.item_type::text <> 'paket_latihan' THEN
        RETURN jsonb_build_object('status', 'bukan_paket_latihan');
    END IF;
    IF v_pay.status::text = 'refunded' THEN
        PERFORM catat_pembayaran_anomali(p_payment_id, 'lunas_setelah_refund',
            'Fulfillment diminta untuk pembayaran yang sudah refunded. Tidak ada akses diberikan.');
        RETURN jsonb_build_object('status', 'refunded', 'anomali', 'lunas_setelah_refund');
    END IF;
    IF v_pay.status::text <> 'berhasil' THEN
        RETURN jsonb_build_object('status', 'belum_lunas');
    END IF;

    -- Snapshot: satu-satunya sumber isi pembelian.
    v_snap := v_pay.item_snapshot;
    IF v_snap IS NULL OR jsonb_typeof(v_snap) <> 'object' THEN
        v_valid := false;
    ELSE
        v_cakupan := v_snap->>'cakupan';
        v_tingkat := v_snap->>'tingkat';
        IF v_cakupan IS NULL OR v_cakupan NOT IN ('subtes', 'pilihan', 'semua')
           OR v_tingkat IS NULL OR v_tingkat NOT IN ('reguler', 'hots') THEN
            v_valid := false;
        END IF;
    END IF;
    IF v_valid THEN
        BEGIN
            v_produk := nullif(v_snap->>'produk_id', '')::uuid;
            IF v_cakupan = 'semua' THEN
                v_targets := ARRAY[NULL]::UUID[];
            ELSE
                IF jsonb_typeof(v_snap->'subtes_ids') IS DISTINCT FROM 'array' THEN
                    v_valid := false;
                ELSE
                    v_targets := ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(v_snap->'subtes_ids') AS x ORDER BY x::uuid);
                END IF;
            END IF;
        EXCEPTION WHEN invalid_text_representation OR data_exception THEN
            v_valid := false;
        END;
    END IF;
    IF v_valid AND v_cakupan <> 'semua' THEN
        IF (v_cakupan = 'subtes' AND cardinality(v_targets) <> 1)
           OR (v_cakupan = 'pilihan' AND cardinality(v_targets) NOT BETWEEN 2 AND 6)
           OR (SELECT count(DISTINCT t) FROM unnest(v_targets) AS t) <> cardinality(v_targets)
           OR (SELECT count(*) FROM subtes s WHERE s.id = ANY (v_targets)) <> cardinality(v_targets) THEN
            v_valid := false;
        END IF;
    END IF;
    IF v_valid AND v_produk IS NOT NULL AND v_pay.item_id <> v_produk THEN
        v_valid := false;
    END IF;
    IF NOT v_valid THEN
        PERFORM catat_pembayaran_anomali(p_payment_id, 'fulfillment_gagal',
            'Snapshot pembelian (payments.item_snapshot) tidak valid; akses tidak diberikan. Periksa pembayaran ini.');
        RETURN jsonb_build_object('status', 'snapshot_tidak_valid');
    END IF;
    IF v_produk IS NOT NULL AND NOT EXISTS (SELECT 1 FROM paket_latihan_produk q WHERE q.id = v_produk) THEN
        v_produk := NULL;  -- produk sudah tidak ada: akses tetap diberikan menurut snapshot.
    END IF;

    v_grup := coalesce((SELECT a.grup_id FROM latihan_akses a WHERE a.payment_id = p_payment_id AND a.grup_id IS NOT NULL LIMIT 1),
                       CASE WHEN v_cakupan = 'pilihan' THEN gen_random_uuid() END);

    FOREACH v_t IN ARRAY v_targets LOOP
        IF EXISTS (SELECT 1 FROM latihan_akses a WHERE a.payment_id = p_payment_id AND a.subtes_id IS NOT DISTINCT FROM v_t) THEN
            v_ada := v_ada + 1;
            CONTINUE;
        END IF;
        -- Sudah tercakup akses bayar TANPA BATAS dari pembayaran lain yang masih berhasil -> bayar ganda.
        IF EXISTS (
            SELECT 1 FROM latihan_akses a JOIN payments q ON q.id = a.payment_id
            WHERE a.user_id = v_user AND a.sumber = 'bayar' AND a.berakhir_pada IS NULL AND a.dicabut_pada IS NULL
              AND a.payment_id <> p_payment_id AND q.status::text = 'berhasil' AND q.user_id = a.user_id
              AND a.tingkat = v_tingkat AND (a.subtes_id IS NULL OR a.subtes_id = v_t)) THEN
            IF v_t IS NULL THEN v_lewat_semua := true; ELSE v_lewat := v_lewat || v_t; END IF;
            CONTINUE;
        END IF;
        v_id := NULL;
        INSERT INTO latihan_akses (user_id, produk_id, cakupan, subtes_id, tingkat, sumber, payment_id, grup_id)
        VALUES (v_user, v_produk, CASE WHEN v_t IS NULL THEN 'semua' ELSE 'subtes' END, v_t, v_tingkat, 'bayar', p_payment_id, v_grup)
        ON CONFLICT (payment_id, coalesce(subtes_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE payment_id IS NOT NULL DO NOTHING
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            v_ada := v_ada + 1;
        ELSE
            v_beri := v_beri || v_id;
        END IF;
    END LOOP;

    IF cardinality(v_beri) > 0 THEN
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
        VALUES (NULL, 'beri_akses_bayar', jsonb_build_object(
            'user_id', v_user, 'payment_id', p_payment_id, 'produk_id', v_produk, 'grup_id', v_grup, 'cakupan', v_cakupan,
            'tingkat', v_tingkat, 'sumber', 'bayar', 'akses_ids', to_jsonb(v_beri)));
    END IF;
    IF cardinality(v_lewat) > 0 OR v_lewat_semua THEN
        PERFORM catat_pembayaran_anomali(p_payment_id, 'bayar_ganda',
            'Pembeli sudah punya akses bayar tanpa batas dari pembayaran lain untuk ' ||
            CASE WHEN v_lewat_semua THEN 'semua subtes' ELSE cardinality(v_lewat)::text || ' subtes' END ||
            ' (' || v_tingkat || '). Tidak ada akses ganda dibuat. Pertimbangkan refund dana penuh untuk pembayaran ini.');
    END IF;
    -- Fulfillment berhasil (akses baru atau sudah ada): anomali 'fulfillment_gagal' yang terbuka untuk payment ini sudah teratasi.
    IF cardinality(v_beri) + v_ada > 0 THEN
        PERFORM tutup_anomali_otomatis(p_payment_id, 'fulfillment_gagal');
    END IF;
    RETURN jsonb_build_object('status', 'ok', 'diberikan', cardinality(v_beri), 'sudah_ada', v_ada,
                              'dilewati', cardinality(v_lewat) + CASE WHEN v_lewat_semua THEN 1 ELSE 0 END, 'grup_id', v_grup);
END $$;

-- ---------------------------------------------------------------- 5. antrean refund
CREATE OR REPLACE FUNCTION refund_ajukan(p_payment_id UUID, p_user_id UUID, p_alasan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pay payments;
    v_ada permintaan_refund;
    v_alasan TEXT;
    v_id UUID;
BEGIN
    IF p_payment_id IS NULL OR p_user_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    v_alasan := btrim(coalesce(p_alasan, ''));
    IF char_length(v_alasan) NOT BETWEEN 1 AND 500 THEN
        RETURN jsonb_build_object('status', 'alasan_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('refund:' || p_payment_id::text, 0));
    -- Milik orang lain dan tidak ada tampil sama (tidak membocorkan keberadaan pembayaran).
    SELECT * INTO v_pay FROM payments WHERE id = p_payment_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_pay.item_type::text NOT IN ('kelas', 'paket_latihan') THEN
        RETURN jsonb_build_object('status', 'jenis_tidak_didukung');
    END IF;
    SELECT * INTO v_ada FROM permintaan_refund WHERE payment_id = p_payment_id AND status IN ('diajukan', 'disetujui');
    IF FOUND THEN
        RETURN jsonb_build_object('status', 'sudah_ada', 'permintaan_id', v_ada.id, 'status_permintaan', v_ada.status);
    END IF;
    IF EXISTS (SELECT 1 FROM permintaan_refund WHERE payment_id = p_payment_id AND status = 'selesai') THEN
        RETURN jsonb_build_object('status', 'sudah_selesai');
    END IF;
    IF v_pay.status::text <> 'berhasil' THEN
        RETURN jsonb_build_object('status', 'status_pembayaran_tidak_valid');
    END IF;
    INSERT INTO permintaan_refund (payment_id, user_id, item_type, alasan_siswa)
    VALUES (p_payment_id, p_user_id, v_pay.item_type::text, v_alasan)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('status', 'ok', 'permintaan_id', v_id, 'item_type', v_pay.item_type::text);
END $$;

CREATE OR REPLACE FUNCTION refund_putuskan(
    p_permintaan_id UUID, p_oleh UUID, p_setujui BOOLEAN, p_jenis TEXT, p_jumlah_dana NUMERIC, p_catatan TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pid UUID;
    v_user UUID;
    v_lain UUID;
    v_r JSONB;
    v_hidup JSONB := '[]'::jsonb;
    v_pay payments;
    v_req permintaan_refund;
    v_cat TEXT;
    v_dicabut UUID[];
BEGIN
    IF NOT latihan_admin_sah(p_oleh) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_permintaan_id IS NULL OR p_setujui IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    SELECT r.payment_id INTO v_pid FROM permintaan_refund r WHERE r.id = p_permintaan_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    SELECT r.user_id INTO v_user FROM permintaan_refund r WHERE r.id = p_permintaan_id;
    -- Urutan kunci sama dengan latihan_fulfill_pembayaran (kunci user dulu, baru baris payments), karena persetujuan paket menjalankan
    -- fulfillment untuk payment lain milik user ini; tanpa ini dua persetujuan serempak bisa saling menunggu.
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || v_user::text, 0));
    PERFORM pg_advisory_xact_lock(hashtextextended('refund:' || v_pid::text, 0));
    SELECT * INTO v_pay FROM payments WHERE id = v_pid FOR UPDATE;
    SELECT * INTO v_req FROM permintaan_refund WHERE id = p_permintaan_id FOR UPDATE;
    v_cat := nullif(left(btrim(coalesce(p_catatan, '')), 500), '');

    IF v_req.status <> 'diajukan' THEN
        IF p_setujui AND v_req.status IN ('disetujui', 'selesai') THEN
            RETURN jsonb_build_object('status', 'sudah_disetujui', 'permintaan_id', p_permintaan_id);
        ELSIF NOT p_setujui AND v_req.status = 'ditolak' THEN
            RETURN jsonb_build_object('status', 'sudah_ditolak', 'permintaan_id', p_permintaan_id);
        END IF;
        RETURN jsonb_build_object('status', 'sudah_diputuskan', 'status_permintaan', v_req.status);
    END IF;

    IF NOT p_setujui THEN
        IF v_cat IS NULL THEN
            RETURN jsonb_build_object('status', 'alasan_wajib');
        END IF;
        UPDATE permintaan_refund
        SET status = 'ditolak', alasan_admin = v_cat, diputuskan_oleh = p_oleh, diputuskan_pada = clock_timestamp()
        WHERE id = p_permintaan_id;
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
        VALUES (p_oleh, 'refund_ditolak', jsonb_build_object('user_id', v_req.user_id, 'payment_id', v_pid,
                'permintaan_id', p_permintaan_id, 'item_type', v_req.item_type, 'alasan', v_cat));
        RETURN jsonb_build_object('status', 'ok', 'hasil', 'ditolak', 'permintaan_id', p_permintaan_id);
    END IF;

    IF p_jenis IS NULL OR p_jenis NOT IN ('kesalahan_kami', 'lainnya') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF p_jumlah_dana IS NULL OR round(p_jumlah_dana, 2) < 1 OR round(p_jumlah_dana, 2) > v_pay.jumlah THEN
        RETURN jsonb_build_object('status', 'jumlah_tidak_valid');
    END IF;

    IF v_req.item_type = 'paket_latihan' THEN
        IF v_pay.status::text <> 'berhasil' THEN
            RETURN jsonb_build_object('status', 'status_pembayaran_tidak_valid');
        END IF;
        UPDATE payments SET status = 'refunded' WHERE id = v_pid;
        WITH dicabut AS (
            UPDATE latihan_akses
            SET dicabut_pada = clock_timestamp(), dicabut_alasan = 'Refund disetujui (permintaan ' || p_permintaan_id::text || ')'
            WHERE payment_id = v_pid AND dicabut_pada IS NULL
            RETURNING id)
        SELECT coalesce(array_agg(id), ARRAY[]::UUID[]) INTO v_dicabut FROM dicabut;

        -- Bayar ganda lalu refund pembayaran PERTAMA: pembayaran lain milik siswa ini yang tadinya dilewati (anomali 'bayar_ganda' terbuka)
        -- dijalankan fulfillment-nya SEKARANG, supaya siswa tidak kehilangan akses. Dilewati: payment yang punya permintaan refund aktif
        -- (diajukan/disetujui) dan yang sudah refunded/belum lunas. Anomali ditutup hanya bila TIDAK ada subtes yang masih dilewati.
        FOR v_lain IN
            SELECT q.id FROM payments q
            WHERE q.user_id = v_req.user_id AND q.id <> v_pid AND q.item_type::text = 'paket_latihan' AND q.status::text = 'berhasil'
              AND EXISTS (SELECT 1 FROM pembayaran_anomali a
                          WHERE a.payment_id = q.id AND a.jenis = 'bayar_ganda' AND a.selesai_pada IS NULL)
              AND NOT EXISTS (SELECT 1 FROM permintaan_refund x
                              WHERE x.payment_id = q.id AND x.status IN ('diajukan', 'disetujui'))
            ORDER BY q.tanggal_lunas NULLS LAST, q.id
        LOOP
            v_r := latihan_fulfill_pembayaran(v_lain);
            IF v_r->>'status' = 'ok' AND coalesce((v_r->>'dilewati')::int, 1) = 0
               AND coalesce((v_r->>'diberikan')::int, 0) + coalesce((v_r->>'sudah_ada')::int, 0) > 0 THEN
                UPDATE pembayaran_anomali a
                SET selesai_pada = clock_timestamp(), selesai_oleh = NULL,
                    catatan_selesai = 'Ditutup otomatis oleh sistem: akses diberikan setelah pembayaran lain di-refund.'
                WHERE a.payment_id = v_lain AND a.jenis = 'bayar_ganda' AND a.selesai_pada IS NULL;
                v_hidup := v_hidup || to_jsonb(v_lain);
            END IF;
        END LOOP;
    END IF;

    UPDATE permintaan_refund
    SET status = 'disetujui', jenis_refund = p_jenis, jumlah_dana = round(p_jumlah_dana, 2), alasan_admin = v_cat,
        eksekusi_manual_diperlukan = (v_req.item_type = 'kelas'), diputuskan_oleh = p_oleh, diputuskan_pada = clock_timestamp()
    WHERE id = p_permintaan_id;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (p_oleh, 'refund_disetujui', jsonb_build_object('user_id', v_req.user_id, 'payment_id', v_pid,
            'permintaan_id', p_permintaan_id, 'item_type', v_req.item_type, 'jenis_refund', p_jenis, 'jumlah_dana', round(p_jumlah_dana, 2),
            'akses_dicabut', to_jsonb(coalesce(v_dicabut, ARRAY[]::UUID[])), 'payment_dihidupkan_ulang', v_hidup, 'alasan', v_cat));
    RETURN jsonb_build_object('status', 'ok', 'hasil', 'disetujui', 'permintaan_id', p_permintaan_id,
                              'akses_dicabut', cardinality(coalesce(v_dicabut, ARRAY[]::UUID[])), 'payment_dihidupkan_ulang', v_hidup,
                              'eksekusi_manual_diperlukan', v_req.item_type = 'kelas');
END $$;

CREATE OR REPLACE FUNCTION refund_tandai_selesai(p_permintaan_id UUID, p_oleh UUID, p_catatan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pid UUID;
    v_req permintaan_refund;
    v_cat TEXT;
BEGIN
    IF NOT latihan_admin_sah(p_oleh) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    SELECT r.payment_id INTO v_pid FROM permintaan_refund r WHERE r.id = p_permintaan_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('refund:' || v_pid::text, 0));
    SELECT * INTO v_req FROM permintaan_refund WHERE id = p_permintaan_id FOR UPDATE;
    IF v_req.status = 'selesai' THEN
        RETURN jsonb_build_object('status', 'sudah_selesai');
    END IF;
    IF v_req.status <> 'disetujui' THEN
        RETURN jsonb_build_object('status', 'belum_disetujui', 'status_permintaan', v_req.status);
    END IF;
    v_cat := nullif(left(btrim(coalesce(p_catatan, '')), 500), '');
    UPDATE permintaan_refund
    SET status = 'selesai', transfer_selesai_pada = clock_timestamp(), transfer_catatan = v_cat
    WHERE id = p_permintaan_id;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (p_oleh, 'refund_selesai', jsonb_build_object('user_id', v_req.user_id, 'payment_id', v_pid,
            'permintaan_id', p_permintaan_id, 'item_type', v_req.item_type, 'jumlah_dana', v_req.jumlah_dana, 'alasan', v_cat));
    RETURN jsonb_build_object('status', 'ok', 'permintaan_id', p_permintaan_id);
END $$;

-- ---------------------------------------------------------------- 6. pemeriksaan "produk pernah dipakai" (paket_latihan + 'lainnya' lama)
-- Sama dengan versi db/add_latihan_3a.sql; satu-satunya perubahan: pembayaran 'paket_latihan' ikut dihitung (selain 'lainnya' lama).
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
                  OR EXISTS (SELECT 1 FROM payments y WHERE y.item_type::text IN ('paket_latihan', 'lainnya') AND y.item_id = p_produk_id)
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

-- ---------------------------------------------------------------- 7. beli ulang kelas setelah refund
CREATE OR REPLACE FUNCTION enrollment_aktifkan_ulang(p_user_id UUID, p_kelas_id UUID, p_payment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_e enrollments;
    v_lunas TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL OR p_kelas_id IS NULL OR p_payment_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || p_user_id::text, 0));
    SELECT p.tanggal_lunas INTO v_lunas FROM payments p
    WHERE p.id = p_payment_id AND p.user_id = p_user_id AND p.item_type::text = 'kelas' AND p.item_id = p_kelas_id
      AND p.status::text = 'berhasil';
    IF NOT FOUND OR v_lunas IS NULL THEN
        RETURN jsonb_build_object('status', 'tidak_perlu');
    END IF;
    SELECT * INTO v_e FROM enrollments WHERE user_id = p_user_id AND kelas_id = p_kelas_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_perlu');
    END IF;
    -- Hanya pendaftaran yang keluar karena refund, dan hanya untuk pembayaran yang lunas SESUDAH keluar/pendaftarannya.
    IF v_e.alasan_keluar IS DISTINCT FROM 'refund' OR v_lunas <= coalesce(v_e.tanggal_keluar, v_e.tanggal_daftar) THEN
        RETURN jsonb_build_object('status', 'tidak_perlu');
    END IF;
    UPDATE enrollments
    SET tanggal_daftar_awal = coalesce(tanggal_daftar_awal, tanggal_daftar), tanggal_daftar = clock_timestamp(),
        alasan_keluar = NULL, tanggal_keluar = NULL
    WHERE id = v_e.id;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
    VALUES (NULL, 'enrollment_aktif_ulang',
            jsonb_build_object('user_id', p_user_id, 'enrollment_id', v_e.id, 'tanggal_daftar', v_e.tanggal_daftar,
                               'tanggal_keluar', v_e.tanggal_keluar, 'alasan_keluar', v_e.alasan_keluar),
            jsonb_build_object('user_id', p_user_id, 'enrollment_id', v_e.id, 'payment_id', p_payment_id));
    RETURN jsonb_build_object('status', 'ok', 'enrollment_id', v_e.id);
END $$;

-- Tiga fungsi bonus di bawah SAMA dengan versi sebelumnya, kecuali tanggal daftar yang dipakai = coalesce(tanggal_daftar_awal, tanggal_daftar).
CREATE OR REPLACE FUNCTION latihan_sambungan(p_user_id UUID)
RETURNS TABLE (lama UUID, baru UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT l.id, b.id
    FROM enrollments l
    JOIN enrollments b ON b.user_id = l.user_id AND b.id <> l.id AND coalesce(b.tanggal_daftar_awal, b.tanggal_daftar) >= coalesce(l.tanggal_daftar_awal, l.tanggal_daftar)
    WHERE l.user_id = p_user_id
      AND l.alasan_keluar IN ('pindah_kelas', 'pindah_mode') AND l.tanggal_keluar IS NOT NULL
      AND coalesce(b.tanggal_daftar_awal, b.tanggal_daftar) <= l.tanggal_keluar + make_interval(days => latihan_bonus_hari());
$$;

CREATE OR REPLACE FUNCTION latihan_akhir_bonus(p_enrollment_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH milik AS (
        SELECT e.id, coalesce(e.tanggal_daftar_awal, e.tanggal_daftar) AS tanggal_daftar, e.tanggal_keluar, e.status_pembayaran,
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
        SELECT e.id, coalesce(e.tanggal_daftar_awal, e.tanggal_daftar) AS tanggal_daftar, e.tanggal_keluar, e.status_pembayaran,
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

-- ---------------------------------------------------------------- 8. privasi akun
-- Sama dengan versi db/add_latihan_3a.sql + satu langkah: refund dan catatan anomali milik akun itu dibersihkan.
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

    -- Permintaan refund: alasan siswa dan catatan Admin (teks bebas) milik akun ini.
    UPDATE permintaan_refund r
    SET alasan_siswa = '[dianonimkan]',
        alasan_admin = CASE WHEN r.alasan_admin IS NULL THEN NULL ELSE '[dianonimkan]' END,
        transfer_catatan = CASE WHEN r.transfer_catatan IS NULL THEN NULL ELSE '[dianonimkan]' END
    WHERE r.user_id = p_user_id;
    UPDATE pembayaran_anomali a
    SET catatan_selesai = '[dianonimkan]'
    WHERE a.catatan_selesai IS NOT NULL AND a.payment_id IN (SELECT p.id FROM payments p WHERE p.user_id = p_user_id);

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
            'catat_pembayaran_anomali', 'pembayaran_anomali_selesai', 'tutup_anomali_otomatis', 'pakai_kode_promo', 'latihan_promo_berlaku',
            'latihan_fulfill_pembayaran', 'refund_ajukan', 'refund_putuskan', 'refund_tandai_selesai',
            'latihan_hapus_produk', 'enrollment_aktifkan_ulang', 'latihan_sambungan', 'latihan_akhir_bonus',
            'latihan_akhir_bonus_asli', 'latihan_anonimkan_akun')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- Pemeriksaan cepat.
SELECT to_regprocedure('public.latihan_fulfill_pembayaran(uuid)') IS NOT NULL AS fulfillment_ada,
       to_regprocedure('public.refund_putuskan(uuid,uuid,boolean,text,numeric,text)') IS NOT NULL AS refund_ada,
       (SELECT count(*) FROM payments WHERE item_type::text = 'paket_latihan') AS pembayaran_paket;

NOTIFY pgrst, 'reload schema';

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
