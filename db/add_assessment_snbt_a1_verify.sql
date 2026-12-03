-- Verifikasi db/add_assessment_snbt_a1.sql — HANYA BACA (SELECT saja). Jalankan SATU PER SATU.

-- ---- KUERI 1: tabel baru + RLS. Harapan: 4 baris, rowsecurity = true ----
SELECT tablename, rowsecurity FROM pg_tables
 WHERE schemaname = 'public' AND tablename IN ('snbt_konfigurasi', 'assessment_snbt', 'assessment_snbt_pilihan', 'assessment_snbt_skor')
 ORDER BY tablename;

-- ---- KUERI 2: tanpa policy. Harapan: 0 baris ----
SELECT tablename, policyname FROM pg_policies
 WHERE schemaname = 'public' AND tablename IN ('snbt_konfigurasi', 'assessment_snbt', 'assessment_snbt_pilihan', 'assessment_snbt_skor');

-- ---- KUERI 3: hak anon/authenticated. Harapan: 0 baris ----
SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated')
   AND table_name IN ('snbt_konfigurasi', 'assessment_snbt', 'assessment_snbt_pilihan', 'assessment_snbt_skor');

-- ---- KUERI 4: RPC hanya service_role. Harapan: anon=false, authenticated=false, service_role=true ----
SELECT r AS peran, has_function_privilege(r, 'simpan_assessment_snbt(jsonb,jsonb,jsonb,jsonb)', 'EXECUTE') AS boleh
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r;

-- ---- KUERI 5: sumber lead. Harapan: definisi memuat assessment_snbp dan assessment_snbt ----
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'leads_sumber_valid';

-- ---- KUERI 6: konfigurasi. Harapan: 2026 resmi aktif=false; 2027 belum_diumumkan aktif=true; disetujui=false ----
SELECT tahun_seleksi, versi, aktif, status_kebijakan, aturan_dari_tahun,
       ambang->>'disetujui' AS disetujui, ambang->'batas' AS batas, jadwal
  FROM snbt_konfigurasi ORDER BY tahun_seleksi;

-- ---- KUERI 7: kelengkapan data SNBT di ptn_jurusan (pembanding CSV: 4930 baris, 0 kosong) ----
SELECT tahun_data, count(*) AS prodi,
       count(*) FILTER (WHERE jumlah_peminat_tahun_lalu <= 0) AS tanpa_peminat,
       count(*) FILTER (WHERE kuota_tahun_berjalan <= 0) AS tanpa_daya_tampung,
       count(rata_rata_nilai_diterima) AS skor_diterima_terisi
  FROM ptn_jurusan WHERE jalur = 'snbt' GROUP BY tahun_data ORDER BY tahun_data;

-- ---- KUERI 8: persentil rasio dari data LIVE (pembanding ambang: p25=1,82 p50=5,03 p75=12,69) ----
SELECT count(*) AS prodi,
       percentile_cont(ARRAY[0.10, 0.25, 0.50, 0.75, 0.90])
         WITHIN GROUP (ORDER BY jumlah_peminat_tahun_lalu::float8 / kuota_tahun_berjalan) AS p10_25_50_75_90
  FROM ptn_jurusan WHERE jalur = 'snbt' AND jumlah_peminat_tahun_lalu > 0 AND kuota_tahun_berjalan > 0;
