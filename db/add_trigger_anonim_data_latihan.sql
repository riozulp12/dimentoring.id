-- Migration: anonimkan data Latihan Siswa saat baris users dihapus (dari mana pun: Table Editor
-- Supabase, SQL, kode). Data latihan TIDAK dihapus; hubungan ke akun diputus dan tidak ada
-- pengenal pribadi yang tersisa, supaya statistik soal tetap bisa dipakai untuk kalibrasi.
-- Additive: 2 fungsi, 1 trigger BEFORE DELETE pada users, CHECK latihan_sesi diperluas.
--
-- Isi:
--   1. CHECK latihan_sesi_isi_valid menerima pemilik_tipe 'dihapus'
--   2. latihan_anonimkan_akun(user_id): satu sumber kebenaran anonimisasi (dipanggil trigger DAN
--      app/api/pengaturan/hapus-akun lewat RPC). Idempotent, aman dipanggil berulang.
--   3. Trigger BEFORE DELETE ON users FOR EACH ROW -> fungsi di atas
--   4. Hak EXECUTE: fungsi RPC hanya service_role; fungsi trigger tidak bisa dipanggil siapa pun
--
-- Yang dianonimkan (latihan_sesi) untuk akun yang dihapus:
--   * sesi milik akun (pemilik_tipe 'siswa', pemilik_id = users.id) DAN
--   * sisa sesi anonim dari browser yang pernah diklaim akun itu (asal_anon_id), yang tidak ikut
--     terklaim karena batas kuota. Keduanya: pemilik_tipe = 'dihapus', pemilik_id = UUID acak BARU
--     per baris (tidak ada dua baris yang bisa dihubungkan satu sama lain), asal_anon_id = NULL.
-- latihan_jawaban tidak menyimpan pengenal (hanya sesi_id/soal_id/jawaban), jadi tidak diubah.
-- Baris latihan_laju yang kuncinya memuat id akun / id anonim yang diklaim dihapus. Kunci yang hanya
-- berisi HMAC IP / HMAC email tidak bisa ditautkan ke akun dari SQL dan kedaluwarsa sendiri.
--
-- Baris 'dihapus' TIDAK pernah cocok dengan pemilik hidup mana pun: latihan_mulai / latihan_catat_jawaban
-- / latihan_baca_sesi menolak p_pemilik_tipe di luar ('anon','siswa'), kuota dan pemilihan soal
-- memfilter pemilik_tipe + pemilik_id (UUID acak, tidak dikenal siapa pun) atau asal_anon_id (NULL).
--
-- Urutan: jalankan SESUDAH db/add_latihan_siswa.sql. Bila tabel latihan belum ada, migrasi ini
-- GAGAL dengan pesan jelas (bagian 0) dan tidak mengubah apa pun.
-- CATATAN: menjalankan ulang add_latihan_siswa.sql sesudah ada baris 'dihapus' membuat CHECK-nya
-- gagal ditambahkan (transaksi batal, tidak ada data rusak); jalankan migrasi ini lagi sesudahnya.
-- Idempotent: DROP ... IF EXISTS, CREATE OR REPLACE. TIDAK menyentuh webhook/pembayaran.
--
-- DRY-RUN (SQL Editor Supabase, satu kali eksekusi):
--     BEGIN;
--     <isi file ini>
--     <isi file ini SEKALI LAGI>                    -- bukti idempotent
--     ROLLBACK;
-- Verifikasi (termasuk uji transaksi yang dibatalkan): db/add_trigger_anonim_data_latihan_verify.sql.
-- Pembatalan: db/add_trigger_anonim_data_latihan_rollback.sql.

-- ============================================================================
-- 0. PRASYARAT
-- ============================================================================
DO $$
BEGIN
    IF to_regclass('public.latihan_sesi') IS NULL
       OR to_regclass('public.latihan_jawaban') IS NULL
       OR to_regclass('public.latihan_laju') IS NULL THEN
        RAISE EXCEPTION 'Tabel latihan_* belum ada: jalankan db/add_latihan_siswa.sql lebih dulu, baru migrasi ini.';
    END IF;
    IF to_regclass('public.users') IS NULL THEN
        RAISE EXCEPTION 'Tabel users belum ada.';
    END IF;
END $$;

-- ============================================================================
-- 1. CHECK: pemilik_tipe boleh 'dihapus'
-- ============================================================================
ALTER TABLE latihan_sesi DROP CONSTRAINT IF EXISTS latihan_sesi_isi_valid;
ALTER TABLE latihan_sesi ADD CONSTRAINT latihan_sesi_isi_valid CHECK (
    pemilik_tipe IN ('anon', 'siswa', 'dihapus')
    AND status IN ('berjalan', 'selesai')
    AND jumlah_soal BETWEEN 1 AND 50
    AND (status = 'selesai') = (selesai_pada IS NOT NULL)
    AND (asal_anon_id IS NULL OR pemilik_tipe = 'siswa')
);

-- ============================================================================
-- 2. FUNGSI ANONIMISASI (satu sumber kebenaran)
-- ============================================================================
-- Mengembalikan jumlah sesi yang dianonimkan. Kunci advisory mengikuti urutan latihan_klaim_anon
-- (anon dulu, siswa kemudian) supaya tidak deadlock dengan klaim / mulai yang berjalan bersamaan.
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

-- Fungsi trigger: dipanggil sebelum baris users terhapus. Galat di sini membatalkan penghapusan
-- akun (sengaja: lebih baik gagal keras daripada meninggalkan data latihan yang masih menunjuk akun).
CREATE OR REPLACE FUNCTION latihan_anonimkan_saat_akun_dihapus()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM latihan_anonimkan_akun(OLD.id);
    RETURN OLD;
END $$;

-- ============================================================================
-- 3. TRIGGER
-- ============================================================================
DROP TRIGGER IF EXISTS trg_latihan_anonimkan_akun ON users;
CREATE TRIGGER trg_latihan_anonimkan_akun
    BEFORE DELETE ON users
    FOR EACH ROW EXECUTE FUNCTION latihan_anonimkan_saat_akun_dihapus();

-- ============================================================================
-- 4. HAK EXECUTE
-- ============================================================================
REVOKE ALL ON FUNCTION latihan_anonimkan_akun(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION latihan_anonimkan_akun(UUID) TO service_role;
REVOKE ALL ON FUNCTION latihan_anonimkan_saat_akun_dihapus() FROM PUBLIC, anon, authenticated;
