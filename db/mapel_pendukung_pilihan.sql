-- DIBANGKITKAN oleh scripts/buat-seed-kelompok-prodi.ts, jangan disunting langsung.
-- Nilai mapel pendukung per pilihan prodi (Tahap 2 PR 2). Aditif, idempoten, kompatibel dengan kode lama.
-- Butuh db/kelompok_prodi_snbp.sql sudah dijalankan. Preview dan Production berbagi satu DB.
-- Urutan: test_mapel_pendukung_pilihan_DRYRUN.sql, file ini (ganti ROLLBACK jadi COMMIT), mapel_pendukung_pilihan_verify.sql.

BEGIN;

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

ROLLBACK;  -- ganti menjadi COMMIT; setelah DRY-RUN lulus.
