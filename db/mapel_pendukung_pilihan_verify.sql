-- DIBANGKITKAN oleh scripts/buat-seed-kelompok-prodi.ts, jangan disunting langsung.
-- Jalankan setelah migrasi di-COMMIT dan SEBELUM saklar SNBP_MAPEL_PENDUKUNG_AKTIF dinyalakan. Semua baris harus true.
WITH sel AS (
    SELECT id, bebas, mapel_grup_merdeka AS grup, mapel_calon_merdeka AS calon FROM ref_kelompok_prodi
    UNION ALL SELECT id, bebas, mapel_grup_k13_ipa AS grup, mapel_calon_k13_ipa AS calon FROM ref_kelompok_prodi
    UNION ALL SELECT id, bebas, mapel_grup_k13_ips AS grup, mapel_calon_k13_ips AS calon FROM ref_kelompok_prodi
    UNION ALL SELECT id, bebas, mapel_grup_k13_bahasa AS grup, mapel_calon_k13_bahasa AS calon FROM ref_kelompok_prodi
)
SELECT 'kolom baru ada' AS cek, count(*) = 9 AS lulus FROM information_schema.columns
 WHERE table_schema = 'public' AND (
       (table_name = 'assessment_pilihan' AND column_name IN ('nilai_akhir', 'nilai_akhir_w70', 'p_nilai', 'p_sumber', 'p_mapel'))
    OR (table_name = 'ref_kelompok_prodi' AND column_name IN ('mapel_grup_merdeka', 'mapel_grup_k13_ipa', 'mapel_grup_k13_ips', 'mapel_grup_k13_bahasa')))
UNION ALL
SELECT '236 sel punya grup (kecuali sel bebas)',
       count(*) = 236 AND bool_and(COALESCE(jsonb_array_length(grup) > 0 OR (bebas AND cardinality(calon) = 0), false)) FROM sel
UNION ALL
SELECT 'nama mapel di grup dikenal', NOT EXISTS (
    SELECT 1 FROM sel, jsonb_array_elements(sel.grup) g, jsonb_array_elements_text(g) m
     WHERE m NOT IN ('Antropologi', 'Bahasa Asing lainnya / bahasa asing yang relevan', 'Bahasa Indonesia', 'Bahasa Indonesia Tingkat Lanjut', 'Bahasa Inggris', 'Bahasa Inggris Tingkat Lanjut', 'Bahasa dan Sastra Inggris', 'Biologi', 'Ekonomi', 'Fisika', 'Geografi', 'Kimia', 'Matematika', 'Matematika Tingkat Lanjut', 'Matematika dari kelompok peminatan MIPA', 'PJOK', 'PPKn / Pendidikan Pancasila', 'Sejarah', 'Sejarah Indonesia', 'Seni Budaya', 'Sosiologi'))
UNION ALL
SELECT 'baris lama assessment_pilihan tidak terisi', NOT EXISTS (
    SELECT 1 FROM assessment_pilihan
     WHERE nilai_akhir IS NOT NULL OR nilai_akhir_w70 IS NOT NULL OR p_nilai IS NOT NULL OR p_sumber IS NOT NULL OR p_mapel IS NOT NULL);
