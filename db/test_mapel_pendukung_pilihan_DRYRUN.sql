-- DIBANGKITKAN oleh scripts/buat-seed-kelompok-prodi.ts, jangan disunting langsung.
-- DRY-RUN db/mapel_pendukung_pilihan.sql: selalu ROLLBACK. Berhasil = "Success. No rows returned".
-- Jalankan dengan Run without RLS (tabel kerja TEMP, jangan ditambahi RLS oleh editor).

BEGIN;

CREATE TEMP TABLE _pilihan_sebelum ON COMMIT DROP AS
SELECT id, md5(ROW(assessment_id, urutan_pilihan, ptn_jurusan_id, keketatan_score, keketatan_label,
    peluang_score, peluang_label, is_rekomendasi)::text) AS sidik FROM assessment_pilihan;

ALTER TABLE assessment_pilihan
    ADD COLUMN IF NOT EXISTS nilai_akhir NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS nilai_akhir_w70 NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS p_nilai NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS p_sumber TEXT CHECK (p_sumber IN ('mapel_pendukung', 'smk', 'asumsi_sama_dengan_rapor')),
    ADD COLUMN IF NOT EXISTS p_mapel JSONB;

ALTER TABLE ref_kelompok_prodi
    ADD COLUMN IF NOT EXISTS mapel_grup_merdeka JSONB,
    ADD COLUMN IF NOT EXISTS mapel_grup_k13_ipa JSONB,
    ADD COLUMN IF NOT EXISTS mapel_grup_k13_ips JSONB,
    ADD COLUMN IF NOT EXISTS mapel_grup_k13_bahasa JSONB;

-- Hanya mengisi kolom grup yang masih kosong (suntingan manual tidak ditimpa).
UPDATE ref_kelompok_prodi AS r SET
    mapel_grup_merdeka = COALESCE(r.mapel_grup_merdeka, v.mapel_grup_merdeka),
    mapel_grup_k13_ipa = COALESCE(r.mapel_grup_k13_ipa, v.mapel_grup_k13_ipa),
    mapel_grup_k13_ips = COALESCE(r.mapel_grup_k13_ips, v.mapel_grup_k13_ips),
    mapel_grup_k13_bahasa = COALESCE(r.mapel_grup_k13_bahasa, v.mapel_grup_k13_bahasa)
FROM (VALUES
    (1, '[["Seni Budaya"]]'::jsonb, '[["Seni Budaya"]]'::jsonb, '[["Seni Budaya"]]'::jsonb, '[["Seni Budaya"]]'::jsonb),
    (2, '[["Sejarah"]]'::jsonb, '[["Sejarah Indonesia"]]'::jsonb, '[["Sejarah Indonesia"]]'::jsonb, '[["Sejarah Indonesia"]]'::jsonb),
    (3, '[["Bahasa Indonesia Tingkat Lanjut"],["Bahasa Inggris"]]'::jsonb, '[["Bahasa Indonesia"],["Bahasa Inggris"]]'::jsonb, '[["Bahasa Indonesia"],["Bahasa Inggris"]]'::jsonb, '[["Bahasa Indonesia"],["Bahasa Inggris"]]'::jsonb),
    (4, '[["Bahasa Indonesia Tingkat Lanjut"],["Bahasa Asing lainnya / bahasa asing yang relevan"]]'::jsonb, '[["Bahasa Indonesia"],["Bahasa Asing lainnya / bahasa asing yang relevan"]]'::jsonb, '[["Bahasa Indonesia"],["Bahasa Asing lainnya / bahasa asing yang relevan"]]'::jsonb, '[["Bahasa Indonesia"],["Bahasa Asing lainnya / bahasa asing yang relevan"]]'::jsonb),
    (5, '[["Sosiologi"]]'::jsonb, '[["Sejarah Indonesia"]]'::jsonb, '[["Sosiologi"]]'::jsonb, '[["Antropologi"]]'::jsonb),
    (6, '[["Sosiologi"]]'::jsonb, '[["Sejarah Indonesia"]]'::jsonb, '[["Sosiologi"]]'::jsonb, '[["Antropologi"]]'::jsonb),
    (7, '[["Ekonomi"],["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb, '[["Ekonomi"],["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb),
    (8, '[["PPKn / Pendidikan Pancasila"]]'::jsonb, '[["PPKn / Pendidikan Pancasila"]]'::jsonb, '[["PPKn / Pendidikan Pancasila"]]'::jsonb, '[["PPKn / Pendidikan Pancasila"]]'::jsonb),
    (9, '[["Sosiologi"],["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb, '[["Sosiologi"]]'::jsonb, '[["Matematika"]]'::jsonb),
    (10, '[["Kimia"]]'::jsonb, '[["Kimia"]]'::jsonb, '[["Kimia"]]'::jsonb, '[["Kimia"]]'::jsonb),
    (11, '[["Fisika"],["Matematika Tingkat Lanjut"]]'::jsonb, '[["Fisika"],["Matematika dari kelompok peminatan MIPA"]]'::jsonb, '[["Fisika"],["Geografi"]]'::jsonb, '[["Fisika"],["Matematika"]]'::jsonb),
    (12, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"],["Geografi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (13, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (14, '[["Fisika"]]'::jsonb, '[["Fisika"]]'::jsonb, '[["Fisika"]]'::jsonb, '[["Fisika"]]'::jsonb),
    (15, '[["Fisika"]]'::jsonb, '[["Fisika"]]'::jsonb, '[["Fisika"]]'::jsonb, '[["Fisika"]]'::jsonb),
    (16, '[["Fisika"],["Matematika Tingkat Lanjut"]]'::jsonb, '[["Fisika"],["Matematika dari kelompok peminatan MIPA"]]'::jsonb, '[["Fisika"],["Matematika"]]'::jsonb, '[["Fisika"],["Matematika"]]'::jsonb),
    (17, '[["Matematika Tingkat Lanjut"]]'::jsonb, '[["Matematika dari kelompok peminatan MIPA"]]'::jsonb, '[["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb),
    (18, '[["Matematika Tingkat Lanjut"]]'::jsonb, '[["Matematika dari kelompok peminatan MIPA"]]'::jsonb, '[["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb),
    (19, '[["Matematika Tingkat Lanjut"]]'::jsonb, '[["Matematika dari kelompok peminatan MIPA"]]'::jsonb, '[["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb),
    (20, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (21, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (22, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (23, '[["Matematika"],["Fisika"]]'::jsonb, '[["Matematika"],["Fisika"]]'::jsonb, '[["Matematika"],["Fisika"]]'::jsonb, '[["Matematika"],["Fisika"]]'::jsonb),
    (24, '[["Ekonomi"],["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb, '[["Ekonomi"],["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb),
    (25, '[["Seni Budaya"],["Matematika"]]'::jsonb, '[["Seni Budaya"],["Matematika"]]'::jsonb, '[["Seni Budaya"],["Matematika"]]'::jsonb, '[["Seni Budaya"],["Matematika"]]'::jsonb),
    (26, '[["Ekonomi"]]'::jsonb, '[["Matematika"],["Ekonomi"]]'::jsonb, '[["Ekonomi"]]'::jsonb, '[["Matematika"],["Ekonomi"]]'::jsonb),
    (27, '[["Ekonomi"]]'::jsonb, '[["Matematika"],["Ekonomi"]]'::jsonb, '[["Ekonomi"]]'::jsonb, '[["Matematika"],["Ekonomi"]]'::jsonb),
    (28, '[["Ekonomi"]]'::jsonb, '[["Matematika"],["Ekonomi"]]'::jsonb, '[["Ekonomi"]]'::jsonb, '[["Matematika"],["Ekonomi"]]'::jsonb),
    (29, '[["Ekonomi"]]'::jsonb, '[["Matematika"],["Ekonomi"]]'::jsonb, '[["Ekonomi"]]'::jsonb, '[["Matematika"],["Ekonomi"]]'::jsonb),
    (30, '[["Ekonomi"]]'::jsonb, '[["Matematika"],["Ekonomi"]]'::jsonb, '[["Ekonomi"]]'::jsonb, '[["Matematika"],["Ekonomi"]]'::jsonb),
    (31, '[["Sosiologi"],["Antropologi"]]'::jsonb, '[["Bahasa Indonesia"],["Sosiologi"]]'::jsonb, '[["Sosiologi"]]'::jsonb, '[["Antropologi"],["Sosiologi"]]'::jsonb),
    (32, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb),
    (33, '[["Fisika","Kimia"],["Matematika Tingkat Lanjut"]]'::jsonb, '[["Fisika","Kimia"],["Matematika dari kelompok peminatan MIPA"]]'::jsonb, '[["Fisika","Kimia"],["Matematika"]]'::jsonb, '[["Fisika","Kimia"],["Matematika"]]'::jsonb),
    (34, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (35, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (36, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb),
    (37, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb),
    (38, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb),
    (39, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb),
    (40, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb, '[["Biologi"],["Kimia"]]'::jsonb),
    (41, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Sosiologi"],["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (42, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (43, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (44, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (45, '[["Matematika Tingkat Lanjut"]]'::jsonb, '[["Matematika dari kelompok peminatan MIPA"]]'::jsonb, '[["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb),
    (46, '[["Sosiologi"],["PPKn / Pendidikan Pancasila"]]'::jsonb, '[["PPKn / Pendidikan Pancasila"]]'::jsonb, '[["Sosiologi"],["PPKn / Pendidikan Pancasila"]]'::jsonb, '[["PPKn / Pendidikan Pancasila"]]'::jsonb),
    (47, '[["Sosiologi"]]'::jsonb, '[["PPKn / Pendidikan Pancasila"],["Sosiologi"]]'::jsonb, '[["Sosiologi"]]'::jsonb, '[["PPKn / Pendidikan Pancasila"],["Antropologi"]]'::jsonb),
    (48, '[["Sosiologi"]]'::jsonb, '[["PPKn / Pendidikan Pancasila"],["Sosiologi"]]'::jsonb, '[["Sosiologi"]]'::jsonb, '[["PPKn / Pendidikan Pancasila"],["Antropologi"]]'::jsonb),
    (49, '[["PJOK"],["Biologi"]]'::jsonb, '[["PJOK"],["Biologi"]]'::jsonb, '[["PJOK"]]'::jsonb, '[["PJOK"]]'::jsonb),
    (50, '[["Ekonomi"],["Bahasa Inggris Tingkat Lanjut","Bahasa Asing lainnya / bahasa asing yang relevan"]]'::jsonb, '[["Bahasa Inggris"],["Ekonomi"]]'::jsonb, '[["Ekonomi"],["Bahasa Inggris"]]'::jsonb, '[["Bahasa dan Sastra Inggris"],["Bahasa Asing lainnya / bahasa asing yang relevan"]]'::jsonb),
    (51, '[["Matematika Tingkat Lanjut"]]'::jsonb, '[["Matematika dari kelompok peminatan MIPA"]]'::jsonb, '[["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb),
    (52, '[["Biologi"],["Matematika"]]'::jsonb, '[["Biologi"],["Matematika"]]'::jsonb, '[["Biologi"],["Matematika"]]'::jsonb, '[["Biologi"],["Matematika"]]'::jsonb),
    (53, '[["Geografi"],["Matematika"]]'::jsonb, '[["Fisika"],["Matematika"]]'::jsonb, '[["Geografi"],["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb),
    (54, '[["Biologi"],["Matematika Tingkat Lanjut"]]'::jsonb, '[["Biologi"],["Matematika dari kelompok peminatan MIPA"]]'::jsonb, '[["Biologi"],["Matematika"]]'::jsonb, '[["Biologi"],["Matematika"]]'::jsonb),
    (55, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (56, '[["Kimia"],["Biologi"]]'::jsonb, '[["Kimia"],["Biologi"]]'::jsonb, '[["Kimia"],["Biologi"]]'::jsonb, '[["Kimia"],["Biologi"]]'::jsonb),
    (57, '[["Matematika Tingkat Lanjut"]]'::jsonb, '[["Matematika dari kelompok peminatan MIPA"]]'::jsonb, '[["Matematika"]]'::jsonb, '[["Matematika"]]'::jsonb),
    (58, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb, '[["Biologi"]]'::jsonb),
    (59, '[["Antropologi"],["Sosiologi"]]'::jsonb, '[["PPKn / Pendidikan Pancasila"],["Sosiologi"]]'::jsonb, '[["Sosiologi"]]'::jsonb, '[["Antropologi"]]'::jsonb)
) AS v (id, mapel_grup_merdeka, mapel_grup_k13_ipa, mapel_grup_k13_ips, mapel_grup_k13_bahasa)
WHERE r.id = v.id AND (r.mapel_grup_merdeka IS NULL OR r.mapel_grup_k13_ipa IS NULL OR r.mapel_grup_k13_ips IS NULL OR r.mapel_grup_k13_bahasa IS NULL);

CREATE TEMP TABLE _cek_mapel ON COMMIT DROP AS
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
SELECT 'baris lama assessment_pilihan tidak berubah', NOT EXISTS (
    (SELECT * FROM _pilihan_sebelum EXCEPT SELECT id, md5(ROW(assessment_id, urutan_pilihan, ptn_jurusan_id, keketatan_score, keketatan_label,
    peluang_score, peluang_label, is_rekomendasi)::text) AS sidik FROM assessment_pilihan)
    UNION ALL (SELECT id, md5(ROW(assessment_id, urutan_pilihan, ptn_jurusan_id, keketatan_score, keketatan_label,
    peluang_score, peluang_label, is_rekomendasi)::text) AS sidik FROM assessment_pilihan EXCEPT SELECT * FROM _pilihan_sebelum));

DO $$
DECLARE gagal TEXT;
BEGIN
    SELECT string_agg(cek, ', ') INTO gagal FROM _cek_mapel WHERE lulus IS NOT TRUE;
    IF gagal IS NOT NULL THEN RAISE EXCEPTION 'DRY-RUN gagal: %', gagal; END IF;
END $$;

ROLLBACK;
