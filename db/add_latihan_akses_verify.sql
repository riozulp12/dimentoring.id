-- Verifikasi (hanya baca) sesudah db/add_latihan_akses.sql di-COMMIT. Jalankan per blok.

-- 1. Lima tabel: rls = true, anon_baca = false, authenticated_baca = false.
SELECT t.tablename, t.rowsecurity AS rls,
       has_table_privilege('anon', 'public.' || t.tablename, 'SELECT')          AS anon_baca,
       has_table_privilege('authenticated', 'public.' || t.tablename, 'SELECT') AS authenticated_baca
  FROM pg_tables t
 WHERE t.schemaname = 'public' AND t.tablename IN
       ('paket_latihan_produk', 'latihan_akses', 'pengaturan_latihan', 'pengaturan_latihan_subtes', 'log_paket_latihan')
 ORDER BY t.tablename;

-- 2. Fungsi: latihan_mulai hanya SATU (7 parameter); anon = false, service_role = true di semua baris.
SELECT p.oid::regprocedure AS fungsi,
       has_function_privilege('anon', p.oid, 'EXECUTE')         AS anon,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname IN
       ('latihan_mulai', 'latihan_klaim_anon', 'akses_latihan_aktif', 'latihan_akses_berlaku', 'latihan_simpan_produk',
        'latihan_beri_akses_admin', 'latihan_cabut_akses', 'latihan_beri_akses_bonus_kelas',
        'latihan_simpan_penjualan', 'latihan_simpan_jumlah_soal', 'latihan_akhir_bonus',
        'latihan_enrollment_sah', 'latihan_enrollment_direfund', 'latihan_bonus_maks_hari',
        'latihan_ambang_sesi', 'latihan_bonus_hari', 'latihan_sambungan', 'latihan_rangkaian')
 ORDER BY 1;

-- 3. Seed: 8 baris reguler, semuanya aktif = false sampai Admin mengisi harga.
SELECT cakupan, nama, tingkat, harga_normal, harga_diskon, berlaku_sampai, aktif
  FROM paket_latihan_produk ORDER BY cakupan DESC, nama;

-- 4. Pengaturan: false / 7 / 30 / batas bonus 120, dan dua penjaga produk terpasang.
SELECT penjualan_aktif, ambang_sesi_bonus, bonus_hari_setelah_kelas, latihan_bonus_maks_hari() FROM pengaturan_latihan;
SELECT tgname FROM pg_trigger WHERE tgrelid = 'paket_latihan_produk'::regclass AND NOT tgisinternal ORDER BY 1;

-- 5. Semua sesi lama bertanda 'gratis' (tidak ada 'berbayar' sebelum ada akses).
SELECT sumber_akses, count(*) FROM latihan_sesi GROUP BY sumber_akses;

-- 6. SEMUA fungsi latihan baru (migrasi ini): anon = false, authenticated = false, service_role = true di setiap baris.
SELECT p.oid::regprocedure AS fungsi,
       has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  AS service_role
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname IN
       ('paket_latihan_jaga_harga', 'paket_latihan_jaga_tanggal', 'latihan_akhir_akses', 'latihan_bonus_maks_hari',
        'latihan_ambang_sesi', 'latihan_bonus_hari', 'latihan_sambungan', 'latihan_rangkaian',
        'latihan_enrollment_direfund', 'latihan_enrollment_sah', 'latihan_akhir_bonus', 'latihan_akses_berlaku',
        'akses_latihan_aktif', 'latihan_mulai', 'latihan_klaim_anon', 'latihan_admin_sah', 'latihan_simpan_produk',
        'latihan_beri_akses_admin', 'latihan_cabut_akses', 'latihan_beri_akses_bonus_kelas',
        'latihan_simpan_penjualan', 'latihan_simpan_jumlah_soal')
 ORDER BY 1;
