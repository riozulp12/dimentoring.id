-- Verifikasi (hanya baca) sesudah db/add_latihan_paket_daftar.sql di-COMMIT. Jalankan per blok.

-- 1. Kolom dan tabel baru. Harapan: dijual_mulai, diarsipkan_pada (produk), grup_id (akses) ada; tabel himpunan ada.
SELECT table_name, column_name, data_type
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND ((table_name = 'paket_latihan_produk' AND column_name IN ('dijual_mulai', 'diarsipkan_pada'))
     OR (table_name = 'latihan_akses' AND column_name = 'grup_id'))
 ORDER BY 1, 2;
SELECT to_regclass('public.paket_latihan_produk_subtes') IS NOT NULL AS tabel_himpunan_ada;

-- 2. Aturan CHECK produk. Harapan: memuat 'pilihan', dijual_mulai <= dijual_sampai, dan diarsipkan_pada.
SELECT pg_get_constraintdef(oid) AS aturan FROM pg_constraint WHERE conname = 'paket_latihan_produk_isi_valid';

-- 3. Indeks. Harapan: dua indeks unik lama (uq_paket_latihan_aktif_*) TIDAK ada; uq_latihan_akses_payment_subtes ada;
--    constraint UNIQUE latihan_akses_payment_id_key TIDAK ada.
SELECT indexname FROM pg_indexes
 WHERE tablename IN ('paket_latihan_produk', 'latihan_akses', 'paket_latihan_produk_subtes') ORDER BY 1;
SELECT conname FROM pg_constraint WHERE conname = 'latihan_akses_payment_id_key';

-- 4. Trigger. Harapan: trg_paket_latihan_jaga_harga (baris, produk), trg_paket_latihan_subtes_jaga (pernyataan, himpunan),
--    trg_paket_latihan_himpunan pada kedua tabel (constraint trigger, DEFERRABLE).
SELECT tgrelid::regclass AS tabel, tgname, tgconstraint <> 0 AS constraint_trigger, tgdeferrable AS bisa_ditunda
  FROM pg_trigger
 WHERE NOT tgisinternal AND tgname LIKE 'trg_paket_latihan%'
 ORDER BY 1, 2;

-- 5. Hak eksekusi fungsi baru/diganti: anon = false, authenticated = false, service_role = true di setiap baris.
SELECT p.oid::regprocedure AS fungsi,
       has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  AS service_role
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN ('latihan_kunci_paket', 'paket_latihan_jaga_harga', 'paket_latihan_jaga_himpunan', 'latihan_simpan_produk',
                     'latihan_hapus_produk', 'latihan_beri_akses_admin', 'latihan_cabut_akses', 'latihan_produk_dijual')
 ORDER BY 1;
SELECT has_table_privilege('anon', 'paket_latihan_produk_subtes', 'SELECT') AS anon_baca_himpunan_harus_false,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'paket_latihan_produk_subtes'::regclass) AS rls_aktif_harus_true;

-- 6. Data: delapan produk seed tetap ada, nonaktif/tanpa harga bila belum pernah diubah, tidak ada yang diarsipkan atau
--    berjenis pilihan. Kolom jumlah di bawah ini harus sama dengan keadaan sebelum migrasi.
SELECT count(*) AS produk_total,
       count(*) FILTER (WHERE cakupan = 'subtes') AS satuan,
       count(*) FILTER (WHERE cakupan = 'semua') AS semua,
       count(*) FILTER (WHERE cakupan = 'pilihan') AS gabungan_harus_0_sebelum_dipakai,
       count(*) FILTER (WHERE diarsipkan_pada IS NOT NULL) AS arsip_harus_0_sebelum_dipakai,
       count(*) FILTER (WHERE dijual_mulai IS NOT NULL) AS dengan_dijual_mulai_harus_0
  FROM paket_latihan_produk;
SELECT count(*) AS akses_bergrup_harus_0_sebelum_dipakai FROM latihan_akses WHERE grup_id IS NOT NULL;

-- 7. Perilaku (tanpa menulis): tidak ada dua paket aktif berkunci sama dengan jendela beririsan (harus 0 baris).
SELECT a.nama AS paket_a, b.nama AS paket_b
  FROM paket_latihan_produk a JOIN paket_latihan_produk b ON a.id < b.id
 WHERE a.aktif AND b.aktif AND latihan_kunci_paket(a.id) = latihan_kunci_paket(b.id)
   AND coalesce(a.dijual_mulai, '-infinity'::date) <= coalesce(b.dijual_sampai, 'infinity'::date)
   AND coalesce(b.dijual_mulai, '-infinity'::date) <= coalesce(a.dijual_sampai, 'infinity'::date);
SELECT * FROM latihan_produk_dijual();   -- paket yang dijual hari ini (WIB); kosong bila belum ada yang aktif
