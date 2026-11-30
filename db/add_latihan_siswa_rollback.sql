-- Rollback untuk db/add_latihan_siswa.sql.
--
-- PERINGATAN — baca sebelum menjalankan:
--   * Matikan LATIHAN_SISWA_AKTIF (atau revert kode PR latihan siswa) SEBELUM rollback.
--   * latihan_sesi & latihan_jawaban DIHAPUS beserta seluruh riwayat dan hitungan kuota.
--     Cek KUERI 1 dulu; ekspor bila datanya masih dibutuhkan.
--   * Soal, subtes, dan akun tidak disentuh.
--   * Tanpa BEGIN/COMMIT — Anda yang mengatur transaksi. Aman dijalankan dua kali.

-- ---- KUERI 1 (pra-cek): data yang akan hilang ----
-- SELECT pemilik_tipe, count(*) AS sesi FROM latihan_sesi GROUP BY pemilik_tipe ORDER BY pemilik_tipe;

-- ============================== ROLLBACK ==============================
DROP FUNCTION IF EXISTS latihan_mulai(TEXT, UUID, UUID, INT, INT);
DROP FUNCTION IF EXISTS latihan_catat_jawaban(UUID, TEXT, UUID, UUID, JSONB, BOOLEAN);
DROP FUNCTION IF EXISTS latihan_klaim_anon(UUID, UUID, INT);
DROP FUNCTION IF EXISTS latihan_baca_sesi(UUID, TEXT, UUID);
DROP TABLE IF EXISTS latihan_jawaban;          -- trigger ikut terhapus
DROP TABLE IF EXISTS latihan_sesi;
DROP FUNCTION IF EXISTS latihan_jawaban_terkunci();
