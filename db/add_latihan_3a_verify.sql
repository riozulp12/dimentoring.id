-- Verifikasi (hanya baca) sesudah db/add_latihan_3a.sql di-COMMIT. Jalankan per blok.

-- 1. Penjaga harga hilang, penjaga bentrok ada. Harapan: jaga_harga_hilang = true, jaga_bentrok_ada = true.
SELECT to_regprocedure('public.paket_latihan_jaga_harga()') IS NULL       AS jaga_harga_hilang,
       to_regprocedure('public.paket_latihan_jaga_bentrok()') IS NOT NULL AS jaga_bentrok_ada;

-- 2. Trigger paket. Harapan: trg_paket_latihan_jaga_bentrok (baris, produk), trg_paket_latihan_subtes_jaga (pernyataan,
--    himpunan), trg_paket_latihan_himpunan pada kedua tabel, trg_paket_latihan_jaga_tanggal; TIDAK ada trg_paket_latihan_jaga_harga.
SELECT tgrelid::regclass AS tabel, tgname, pg_get_triggerdef(oid) LIKE '%jaga_bentrok%' AS memakai_jaga_bentrok
  FROM pg_trigger
 WHERE NOT tgisinternal AND tgname LIKE 'trg_paket_latihan%'
 ORDER BY 1, 2;

-- 3. Pengaturan dan penanda. Harapan: bonus_kuota_soal = 30 (satu baris), kolom memakai_bonus_kelas (boolean, bawaan false).
SELECT bonus_kuota_soal, ambang_sesi_bonus, bonus_hari_setelah_kelas FROM pengaturan_latihan;
SELECT column_name, data_type, column_default, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'latihan_sesi' AND column_name IN ('memakai_bonus_kelas', 'sumber_akses');

-- 4. Satu versi latihan_mulai (7 parameter). Harapan: satu baris latihan_mulai(text,uuid,uuid,integer,integer,jsonb,text).
SELECT oid::regprocedure AS versi FROM pg_proc WHERE proname = 'latihan_mulai';

-- 5. Hak eksekusi fungsi baru/diganti: anon = false, authenticated = false, service_role = true di setiap baris.
SELECT p.oid::regprocedure AS fungsi,
       has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  AS service_role
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN ('paket_latihan_jaga_bentrok', 'latihan_simpan_produk', 'latihan_hapus_produk', 'latihan_bonus_kuota',
                     'latihan_akhir_bonus_asli', 'latihan_masa_bonus', 'latihan_bonus_terpakai_sejak', 'latihan_bonus_terpakai',
                     'latihan_bonus_sisa', 'latihan_bonus_ringkas',
                     'latihan_sumber_akses', 'latihan_mulai', 'latihan_log_anonim', 'latihan_anonimkan_akun')
 ORDER BY 1;

-- 6. Data tidak berubah: produk dan akses sama dengan sebelum migrasi; tidak ada dua paket aktif berkunci sama dengan
--    jendela beririsan (harus 0 baris).
SELECT count(*) AS produk_total, count(*) FILTER (WHERE aktif) AS produk_aktif FROM paket_latihan_produk;
SELECT a.nama AS paket_a, b.nama AS paket_b
  FROM paket_latihan_produk a JOIN paket_latihan_produk b ON a.id < b.id
 WHERE a.aktif AND b.aktif AND latihan_kunci_paket(a.id) = latihan_kunci_paket(b.id)
   AND coalesce(a.dijual_mulai, '-infinity'::date) <= coalesce(b.dijual_sampai, 'infinity'::date)
   AND coalesce(b.dijual_mulai, '-infinity'::date) <= coalesce(a.dijual_sampai, 'infinity'::date);

-- 7. Log: tidak ada baris yang masih menyebut user_id akun yang sudah tidak ada (harus 0).
SELECT count(*) AS log_menunjuk_akun_hilang
  FROM log_paket_latihan g
 WHERE (g.nilai_baru->>'user_id' IS NOT NULL OR g.nilai_lama->>'user_id' IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id::text IN (g.nilai_baru->>'user_id', g.nilai_lama->>'user_id'));
