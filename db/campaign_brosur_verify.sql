-- Verifikasi db/campaign_brosur.sql. HANYA BACA (SELECT saja).
-- JALANKAN SATU PER SATU: SQL Editor Supabase hanya menampilkan hasil pernyataan terakhir.


-- ---- KUERI 1: kolom. Harapan: 3 baris (brosur_alt, brosur_path, link_tujuan) ----
SELECT column_name, data_type, is_nullable FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'landing_campaign'
  AND column_name IN ('link_tujuan', 'brosur_path', 'brosur_alt') ORDER BY column_name;


-- ---- KUERI 2: bucket. Harapan: 1 baris, public = true, batas 2097152, 3 MIME gambar ----
SELECT id, public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = 'campaign-brosur';


-- ---- KUERI 3: policy Storage. Harapan: campaign_brosur_baca_publik hanya SELECT; tidak ada policy
--      tulis untuk anon/authenticated tanpa syarat bucket_id ----
SELECT policyname, roles, cmd, qual, with_check FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects' ORDER BY policyname;
