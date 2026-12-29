-- Verifikasi db/harga_coret_kelas.sql. HANYA BACA (SELECT saja).
-- JALANKAN SATU PER SATU: SQL Editor Supabase hanya menampilkan hasil pernyataan terakhir.


-- ---- KUERI 1: kolom ada. Harapan: 1 baris, integer, is_nullable = YES ----
SELECT column_name, data_type, is_nullable FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'kelas' AND column_name = 'harga_coret';


-- ---- KUERI 2: CHECK ada. Harapan: 1 baris ----
SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
WHERE conrelid = 'public.kelas'::regclass AND conname = 'kelas_harga_coret_positif';
