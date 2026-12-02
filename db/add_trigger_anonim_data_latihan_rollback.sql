-- Rollback untuk db/add_trigger_anonim_data_latihan.sql.
--
-- PERINGATAN — baca sebelum menjalankan:
--   * Sesudah rollback, menghapus baris users TIDAK lagi menganonimkan data latihan akun itu:
--     sesinya tetap menunjuk id akun yang sudah tiada. Pakai kode cadangan (hapusDataLatihanAkun /
--     anonimisasi lewat lib/latihan/dataAkun.ts) atau jalankan migrasi ini lagi.
--   * Baris latihan_sesi yang SUDAH dianonimkan (pemilik_tipe = 'dihapus') TIDAK dikembalikan —
--     tidak bisa (hubungan ke akun sengaja diputus). Karena itu CHECK latihan_sesi_isi_valid hanya
--     dikembalikan ke ('anon','siswa') bila tidak ada baris 'dihapus'; kalau ada, CHECK dibiarkan
--     menerima 'dihapus' (NOTICE akan muncul).
--   * Tanpa BEGIN/COMMIT — Anda yang mengatur transaksi. Aman dijalankan dua kali.

-- ---- KUERI 1 (pra-cek): baris yang sudah dianonimkan ----
-- SELECT count(*) AS sesi_dianonimkan FROM latihan_sesi WHERE pemilik_tipe = 'dihapus';

-- ============================== ROLLBACK ==============================
DROP TRIGGER IF EXISTS trg_latihan_anonimkan_akun ON users;
DROP FUNCTION IF EXISTS latihan_anonimkan_saat_akun_dihapus();
DROP FUNCTION IF EXISTS latihan_anonimkan_akun(UUID);

DO $$
BEGIN
    IF to_regclass('public.latihan_sesi') IS NULL THEN
        RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM latihan_sesi WHERE pemilik_tipe = 'dihapus') THEN
        RAISE NOTICE 'CHECK latihan_sesi_isi_valid TIDAK dikembalikan: masih ada baris pemilik_tipe = ''dihapus''.';
        RETURN;
    END IF;
    ALTER TABLE latihan_sesi DROP CONSTRAINT IF EXISTS latihan_sesi_isi_valid;
    ALTER TABLE latihan_sesi ADD CONSTRAINT latihan_sesi_isi_valid CHECK (
        pemilik_tipe IN ('anon', 'siswa')
        AND status IN ('berjalan', 'selesai')
        AND jumlah_soal BETWEEN 1 AND 50
        AND (status = 'selesai') = (selesai_pada IS NOT NULL)
        AND (asal_anon_id IS NULL OR pemilik_tipe = 'siswa')
    );
END $$;
