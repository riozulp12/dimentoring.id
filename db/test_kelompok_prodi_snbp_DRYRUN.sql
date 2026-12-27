-- DIBANGKITKAN oleh scripts/buat-seed-kelompok-prodi.ts, jangan disunting langsung.
-- DRY-RUN db/kelompok_prodi_snbp.sql: selalu ROLLBACK. Berhasil = "Success. No rows returned".

BEGIN;

CREATE TABLE IF NOT EXISTS ref_kelompok_prodi (
    id                    SMALLINT PRIMARY KEY CHECK (id BETWEEN 1 AND 59), -- nomor di Lampiran Kepmen
    rumpun                TEXT NOT NULL,
    nama                  TEXT NOT NULL,
    mapel_merdeka_teks    TEXT NOT NULL,
    mapel_k13_ipa_teks    TEXT NOT NULL,
    mapel_k13_ips_teks    TEXT NOT NULL,
    mapel_k13_bahasa_teks TEXT NOT NULL,
    mapel_calon_merdeka    TEXT[] NOT NULL,
    mapel_calon_k13_ipa    TEXT[] NOT NULL,
    mapel_calon_k13_ips    TEXT[] NOT NULL,
    mapel_calon_k13_bahasa TEXT[] NOT NULL,
    maks_mapel            SMALLINT NOT NULL DEFAULT 2 CHECK (maks_mapel BETWEEN 1 AND 2),
    bebas                 BOOLEAN NOT NULL DEFAULT false,
    perlu_tinjau          BOOLEAN NOT NULL DEFAULT false,
    diverifikasi_manusia  BOOLEAN NOT NULL DEFAULT false,
    sumber                TEXT NOT NULL DEFAULT 'Kepmendikdasmen 102/M/2025'
);

CREATE TABLE IF NOT EXISTS pemetaan_prodi_kelompok (
    nama_normal     TEXT PRIMARY KEY,
    kelompok_id     SMALLINT REFERENCES ref_kelompok_prodi(id), -- NULL = belum
    status          TEXT NOT NULL CHECK (status IN ('otomatis', 'tinjau', 'manual', 'tanpa_kelompok')),
    diperbarui_oleh UUID,
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE ref_kelompok_prodi ENABLE ROW LEVEL SECURITY;
ALTER TABLE pemetaan_prodi_kelompok ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ref_kelompok_prodi, pemetaan_prodi_kelompok FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE ON TABLE ref_kelompok_prodi TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE pemetaan_prodi_kelompok TO service_role;

INSERT INTO ref_kelompok_prodi (
    id, rumpun, nama, mapel_merdeka_teks, mapel_k13_ipa_teks, mapel_k13_ips_teks, mapel_k13_bahasa_teks,
    mapel_calon_merdeka, mapel_calon_k13_ipa, mapel_calon_k13_ips, mapel_calon_k13_bahasa,
    maks_mapel, bebas, perlu_tinjau
) VALUES
    (1, 'Humaniora', 'Seni', 'Seni Budaya', 'Seni Budaya', 'Seni Budaya', 'Seni Budaya', ARRAY['Seni Budaya']::text[], ARRAY['Seni Budaya']::text[], ARRAY['Seni Budaya']::text[], ARRAY['Seni Budaya']::text[], 2, false, false),
    (2, 'Humaniora', 'Sejarah', 'Sejarah', 'Sejarah Indonesia', 'Sejarah Indonesia', 'Sejarah Indonesia', ARRAY['Sejarah']::text[], ARRAY['Sejarah Indonesia']::text[], ARRAY['Sejarah Indonesia']::text[], ARRAY['Sejarah Indonesia']::text[], 2, false, false),
    (3, 'Humaniora', 'Linguistik', 'Bahasa Indonesia Tingkat Lanjut dan/atau Bahasa Inggris', 'Bahasa Indonesia dan/atau Bahasa Inggris', 'Bahasa Indonesia dan/atau Bahasa Inggris', 'Bahasa Indonesia dan/atau Bahasa Inggris', ARRAY['Bahasa Indonesia Tingkat Lanjut', 'Bahasa Inggris']::text[], ARRAY['Bahasa Indonesia', 'Bahasa Inggris']::text[], ARRAY['Bahasa Indonesia', 'Bahasa Inggris']::text[], ARRAY['Bahasa Indonesia', 'Bahasa Inggris']::text[], 2, false, false),
    (4, 'Humaniora', 'Susastra atau Sastra', 'Bahasa Indonesia Tingkat Lanjut dan/atau bahasa asing yang relevan', 'Bahasa Indonesia dan/atau bahasa asing yang relevan', 'Bahasa Indonesia dan/atau bahasa asing yang relevan', 'Bahasa Indonesia dan/atau bahasa asing yang relevan', ARRAY['Bahasa Indonesia Tingkat Lanjut', 'Bahasa Asing lainnya / bahasa asing yang relevan']::text[], ARRAY['Bahasa Indonesia', 'Bahasa Asing lainnya / bahasa asing yang relevan']::text[], ARRAY['Bahasa Indonesia', 'Bahasa Asing lainnya / bahasa asing yang relevan']::text[], ARRAY['Bahasa Indonesia', 'Bahasa Asing lainnya / bahasa asing yang relevan']::text[], 2, true, false),
    (5, 'Humaniora', 'Filsafat', 'Sosiologi', 'Sejarah Indonesia', 'Sosiologi', 'Antropologi', ARRAY['Sosiologi']::text[], ARRAY['Sejarah Indonesia']::text[], ARRAY['Sosiologi']::text[], ARRAY['Antropologi']::text[], 2, false, false),
    (6, 'Ilmu Sosial', 'Sosial', 'Sosiologi', 'Sejarah Indonesia', 'Sosiologi', 'Antropologi', ARRAY['Sosiologi']::text[], ARRAY['Sejarah Indonesia']::text[], ARRAY['Sosiologi']::text[], ARRAY['Antropologi']::text[], 2, false, false),
    (7, 'Ilmu Sosial', 'Ekonomi', 'Ekonomi dan/atau Matematika', 'Matematika', 'Ekonomi dan/atau Matematika', 'Matematika', ARRAY['Ekonomi', 'Matematika']::text[], ARRAY['Matematika']::text[], ARRAY['Ekonomi', 'Matematika']::text[], ARRAY['Matematika']::text[], 2, false, false),
    (8, 'Ilmu Sosial', 'Pertahanan', 'Pendidikan Pancasila', 'PPKn', 'PPKn', 'PPKn', ARRAY['PPKn / Pendidikan Pancasila']::text[], ARRAY['PPKn / Pendidikan Pancasila']::text[], ARRAY['PPKn / Pendidikan Pancasila']::text[], ARRAY['PPKn / Pendidikan Pancasila']::text[], 2, false, false),
    (9, 'Ilmu Sosial', 'Psikologi', 'Sosiologi dan/atau Matematika', 'Matematika', 'Sosiologi', 'Matematika', ARRAY['Sosiologi', 'Matematika']::text[], ARRAY['Matematika']::text[], ARRAY['Sosiologi']::text[], ARRAY['Matematika']::text[], 2, false, false),
    (10, 'Ilmu Alam', 'Kimia', 'Kimia', 'Kimia', 'Kimia', 'Kimia', ARRAY['Kimia']::text[], ARRAY['Kimia']::text[], ARRAY['Kimia']::text[], ARRAY['Kimia']::text[], 2, false, false),
    (11, 'Ilmu Alam', 'Ilmu atau Sains Kebumian', 'Fisika dan/atau Matematika Tingkat Lanjut', 'Fisika dan/atau Matematika dari kelompok peminatan MIPA', 'Fisika dan/atau Geografi', 'Fisika dan/atau Matematika', ARRAY['Fisika', 'Matematika Tingkat Lanjut']::text[], ARRAY['Fisika', 'Matematika dari kelompok peminatan MIPA']::text[], ARRAY['Fisika', 'Geografi']::text[], ARRAY['Fisika', 'Matematika']::text[], 2, false, false),
    (12, 'Ilmu Alam', 'Ilmu atau Sains Kelautan', 'Biologi', 'Biologi', 'Biologi dan/atau Geografi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi', 'Geografi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (13, 'Ilmu Alam', 'Biologi', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (14, 'Ilmu Alam', 'Biofisika', 'Fisika', 'Fisika', 'Fisika', 'Fisika', ARRAY['Fisika']::text[], ARRAY['Fisika']::text[], ARRAY['Fisika']::text[], ARRAY['Fisika']::text[], 2, false, false),
    (15, 'Ilmu Alam', 'Fisika', 'Fisika', 'Fisika', 'Fisika', 'Fisika', ARRAY['Fisika']::text[], ARRAY['Fisika']::text[], ARRAY['Fisika']::text[], ARRAY['Fisika']::text[], 2, false, false),
    (16, 'Ilmu Alam', 'Astronomi', 'Fisika dan/atau Matematika Tingkat Lanjut', 'Fisika dan/atau Matematika dari kelompok peminatan MIPA', 'Fisika dan/atau Matematika', 'Fisika dan/atau Matematika', ARRAY['Fisika', 'Matematika Tingkat Lanjut']::text[], ARRAY['Fisika', 'Matematika dari kelompok peminatan MIPA']::text[], ARRAY['Fisika', 'Matematika']::text[], ARRAY['Fisika', 'Matematika']::text[], 2, false, false),
    (17, 'Ilmu Formal', 'Komputer', 'Matematika Tingkat Lanjut', 'Matematika dari kelompok peminatan MIPA', 'Matematika', 'Matematika', ARRAY['Matematika Tingkat Lanjut']::text[], ARRAY['Matematika dari kelompok peminatan MIPA']::text[], ARRAY['Matematika']::text[], ARRAY['Matematika']::text[], 2, false, false),
    (18, 'Ilmu Formal', 'Logika', 'Matematika Tingkat Lanjut', 'Matematika dari kelompok peminatan MIPA', 'Matematika', 'Matematika', ARRAY['Matematika Tingkat Lanjut']::text[], ARRAY['Matematika dari kelompok peminatan MIPA']::text[], ARRAY['Matematika']::text[], ARRAY['Matematika']::text[], 2, false, false),
    (19, 'Ilmu Formal', 'Matematika', 'Matematika Tingkat Lanjut', 'Matematika dari kelompok peminatan MIPA', 'Matematika', 'Matematika', ARRAY['Matematika Tingkat Lanjut']::text[], ARRAY['Matematika dari kelompok peminatan MIPA']::text[], ARRAY['Matematika']::text[], ARRAY['Matematika']::text[], 2, false, false),
    (20, 'Ilmu Terapan', 'Ilmu dan Sains Pertanian', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (21, 'Ilmu Terapan', 'Peternakan', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (22, 'Ilmu Terapan', 'Ilmu atau Sains Perikanan', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (23, 'Ilmu Terapan', 'Arsitektur', 'Matematika dan/atau Fisika', 'Matematika dan/atau Fisika', 'Matematika dan/atau Fisika', 'Matematika dan/atau Fisika', ARRAY['Matematika', 'Fisika']::text[], ARRAY['Matematika', 'Fisika']::text[], ARRAY['Matematika', 'Fisika']::text[], ARRAY['Matematika', 'Fisika']::text[], 2, false, false),
    (24, 'Ilmu Terapan', 'Perencanaan Wilayah', 'Ekonomi dan/atau Matematika', 'Matematika', 'Ekonomi dan/atau Matematika', 'Matematika', ARRAY['Ekonomi', 'Matematika']::text[], ARRAY['Matematika']::text[], ARRAY['Ekonomi', 'Matematika']::text[], ARRAY['Matematika']::text[], 2, false, false),
    (25, 'Ilmu Terapan', 'Desain', 'Seni Budaya dan/atau Matematika', 'Seni Budaya dan/atau Matematika', 'Seni Budaya dan/atau Matematika', 'Seni Budaya dan/atau Matematika', ARRAY['Seni Budaya', 'Matematika']::text[], ARRAY['Seni Budaya', 'Matematika']::text[], ARRAY['Seni Budaya', 'Matematika']::text[], ARRAY['Seni Budaya', 'Matematika']::text[], 2, false, false),
    (26, 'Ilmu Terapan', 'Ilmu atau Sains Akuntansi', 'Ekonomi', 'Matematika dan/atau Ekonomi', 'Ekonomi', 'Matematika dan/atau Ekonomi', ARRAY['Ekonomi']::text[], ARRAY['Matematika', 'Ekonomi']::text[], ARRAY['Ekonomi']::text[], ARRAY['Matematika', 'Ekonomi']::text[], 2, false, false),
    (27, 'Ilmu Terapan', 'Ilmu atau Sains Manajemen', 'Ekonomi', 'Matematika dan/atau Ekonomi', 'Ekonomi', 'Matematika dan/atau Ekonomi', ARRAY['Ekonomi']::text[], ARRAY['Matematika', 'Ekonomi']::text[], ARRAY['Ekonomi']::text[], ARRAY['Matematika', 'Ekonomi']::text[], 2, false, false),
    (28, 'Ilmu Terapan', 'Logistik', 'Ekonomi', 'Matematika dan/atau Ekonomi', 'Ekonomi', 'Matematika dan/atau Ekonomi', ARRAY['Ekonomi']::text[], ARRAY['Matematika', 'Ekonomi']::text[], ARRAY['Ekonomi']::text[], ARRAY['Matematika', 'Ekonomi']::text[], 2, false, false),
    (29, 'Ilmu Terapan', 'Administrasi Bisnis', 'Ekonomi', 'Matematika dan/atau Ekonomi', 'Ekonomi', 'Matematika dan/atau Ekonomi', ARRAY['Ekonomi']::text[], ARRAY['Matematika', 'Ekonomi']::text[], ARRAY['Ekonomi']::text[], ARRAY['Matematika', 'Ekonomi']::text[], 2, false, false),
    (30, 'Ilmu Terapan', 'Bisnis', 'Ekonomi', 'Matematika dan/atau Ekonomi', 'Ekonomi', 'Matematika dan/atau Ekonomi', ARRAY['Ekonomi']::text[], ARRAY['Matematika', 'Ekonomi']::text[], ARRAY['Ekonomi']::text[], ARRAY['Matematika', 'Ekonomi']::text[], 2, false, false),
    (31, 'Ilmu Terapan', 'Ilmu atau Sains Komunikasi', 'Sosiologi dan/atau Antropologi', 'Bahasa Indonesia dan/atau Sosiologi', 'Sosiologi', 'Antropologi dan/atau Sosiologi', ARRAY['Sosiologi', 'Antropologi']::text[], ARRAY['Bahasa Indonesia', 'Sosiologi']::text[], ARRAY['Sosiologi']::text[], ARRAY['Antropologi', 'Sosiologi']::text[], 2, false, false),
    (32, 'Ilmu Terapan', 'Pendidikan', 'Paling banyak 1 (satu) mata pelajaran pendukung yang relevan dengan program studi kependidikannya', 'Paling banyak 1 (satu) mata pelajaran pendukung yang relevan dengan program studi kependidikannya', 'Paling banyak 1 (satu) mata pelajaran pendukung yang relevan dengan program studi kependidikannya', 'Paling banyak 1 (satu) mata pelajaran pendukung yang relevan dengan program studi kependidikannya', '{}'::text[], '{}'::text[], '{}'::text[], '{}'::text[], 1, true, false),
    (33, 'Ilmu Terapan', 'Teknik atau rekayasa', 'Fisika/Kimia dan/atau Matematika Tingkat Lanjut', 'Fisika/Kimia dan/atau Matematika dari kelompok peminatan MIPA', 'Fisika/Kimia dan/atau Matematika', 'Fisika/Kimia dan/atau Matematika', ARRAY['Fisika', 'Kimia', 'Matematika Tingkat Lanjut']::text[], ARRAY['Fisika', 'Kimia', 'Matematika dari kelompok peminatan MIPA']::text[], ARRAY['Fisika', 'Kimia', 'Matematika']::text[], ARRAY['Fisika', 'Kimia', 'Matematika']::text[], 2, false, true),
    (34, 'Ilmu Terapan', 'Ilmu atau Sains Lingkungan', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (35, 'Ilmu Terapan', 'Kehutanan', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (36, 'Ilmu Terapan', 'Ilmu atau Sains Kedokteran', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], 2, false, false),
    (37, 'Ilmu Terapan', 'Ilmu atau Sains Kedokteran Gigi', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], 2, false, false),
    (38, 'Ilmu Terapan', 'Ilmu atau Sains Veteriner', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], 2, false, false),
    (39, 'Ilmu Terapan', 'Ilmu Farmasi', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], 2, false, false),
    (40, 'Ilmu Terapan', 'Ilmu atau Sains Gizi', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', 'Biologi dan/atau Kimia', ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], ARRAY['Biologi', 'Kimia']::text[], 2, false, false),
    (41, 'Ilmu Terapan', 'Kesehatan Masyarakat', 'Biologi', 'Biologi', 'Sosiologi dan/atau Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Sosiologi', 'Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (42, 'Ilmu Terapan', 'Kebidanan', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (43, 'Ilmu Terapan', 'Keperawatan', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (44, 'Ilmu Terapan', 'Kesehatan', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (45, 'Ilmu Terapan', 'Ilmu atau Sains Informasi', 'Matematika Tingkat Lanjut', 'Matematika dari kelompok peminatan MIPA', 'Matematika', 'Matematika', ARRAY['Matematika Tingkat Lanjut']::text[], ARRAY['Matematika dari kelompok peminatan MIPA']::text[], ARRAY['Matematika']::text[], ARRAY['Matematika']::text[], 2, false, false),
    (46, 'Ilmu Terapan', 'Hukum', 'Sosiologi dan/atau Pendidikan Pancasila', 'PPKn', 'Sosiologi dan/atau PPKn', 'PPKn', ARRAY['Sosiologi', 'PPKn / Pendidikan Pancasila']::text[], ARRAY['PPKn / Pendidikan Pancasila']::text[], ARRAY['Sosiologi', 'PPKn / Pendidikan Pancasila']::text[], ARRAY['PPKn / Pendidikan Pancasila']::text[], 2, false, false),
    (47, 'Ilmu Terapan', 'Ilmu atau Sains Militer', 'Sosiologi', 'PPKn dan/atau Sosiologi', 'Sosiologi', 'PPKn dan/atau Antropologi', ARRAY['Sosiologi']::text[], ARRAY['PPKn / Pendidikan Pancasila', 'Sosiologi']::text[], ARRAY['Sosiologi']::text[], ARRAY['PPKn / Pendidikan Pancasila', 'Antropologi']::text[], 2, false, false),
    (48, 'Ilmu Terapan', 'Urusan Publik', 'Sosiologi', 'PPKn dan/atau Sosiologi', 'Sosiologi', 'PPKn dan/atau Antropologi', ARRAY['Sosiologi']::text[], ARRAY['PPKn / Pendidikan Pancasila', 'Sosiologi']::text[], ARRAY['Sosiologi']::text[], ARRAY['PPKn / Pendidikan Pancasila', 'Antropologi']::text[], 2, false, false),
    (49, 'Ilmu Terapan', 'Ilmu atau Sains Keolahragaan', 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK) dan/atau Biologi', 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK) dan/atau Biologi', 'PJOK', 'PJOK', ARRAY['PJOK', 'Biologi']::text[], ARRAY['PJOK', 'Biologi']::text[], ARRAY['PJOK']::text[], ARRAY['PJOK']::text[], 2, false, false),
    (50, 'Ilmu Terapan', 'Pariwisata', 'Ekonomi dan/atau Bahasa Inggris Tingkat Lanjut/Bahasa Asing lainnya', 'Bahasa Inggris dan/atau Ekonomi', 'Ekonomi dan/atau Bahasa Inggris', 'Bahasa dan Sastra Inggris dan/atau Bahasa Asing lainnya', ARRAY['Ekonomi', 'Bahasa Inggris Tingkat Lanjut', 'Bahasa Asing lainnya / bahasa asing yang relevan']::text[], ARRAY['Bahasa Inggris', 'Ekonomi']::text[], ARRAY['Ekonomi', 'Bahasa Inggris']::text[], ARRAY['Bahasa dan Sastra Inggris', 'Bahasa Asing lainnya / bahasa asing yang relevan']::text[], 2, false, true),
    (51, 'Ilmu Terapan', 'Transportasi', 'Matematika Tingkat Lanjut', 'Matematika dari kelompok peminatan MIPA', 'Matematika', 'Matematika', ARRAY['Matematika Tingkat Lanjut']::text[], ARRAY['Matematika dari kelompok peminatan MIPA']::text[], ARRAY['Matematika']::text[], ARRAY['Matematika']::text[], 2, false, false),
    (52, 'Ilmu Terapan', 'Bioteknologi, Biokewirausahaan, Bioinformatika', 'Biologi dan/atau Matematika', 'Biologi dan/atau Matematika', 'Biologi dan/atau Matematika', 'Biologi dan/atau Matematika', ARRAY['Biologi', 'Matematika']::text[], ARRAY['Biologi', 'Matematika']::text[], ARRAY['Biologi', 'Matematika']::text[], ARRAY['Biologi', 'Matematika']::text[], 2, false, false),
    (53, 'Ilmu Terapan', 'Geografi, Geografi Lingkungan, Sains Informasi Geografi', 'Geografi dan/atau Matematika', 'Fisika dan/atau Matematika', 'Geografi dan/atau Matematika', 'Matematika', ARRAY['Geografi', 'Matematika']::text[], ARRAY['Fisika', 'Matematika']::text[], ARRAY['Geografi', 'Matematika']::text[], ARRAY['Matematika']::text[], 2, false, false),
    (54, 'Ilmu Terapan', 'Informatika Medis atau Informatika Kesehatan', 'Biologi dan/atau Matematika Tingkat Lanjut', 'Biologi dan/atau Matematika dari kelompok peminatan MIPA', 'Biologi dan/atau Matematika', 'Biologi dan/atau Matematika', ARRAY['Biologi', 'Matematika Tingkat Lanjut']::text[], ARRAY['Biologi', 'Matematika dari kelompok peminatan MIPA']::text[], ARRAY['Biologi', 'Matematika']::text[], ARRAY['Biologi', 'Matematika']::text[], 2, false, false),
    (55, 'Ilmu Terapan', 'Konservasi Biologi, Konservasi Hewan Liar, Konservasi Hewan Liar dan Hutan, Konservasi Hutan, Konservasi Sumber Daya Alam', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (56, 'Ilmu Terapan', 'Teknologi Pangan, Teknologi Hasil Pertanian/Peternakan/Perikanan', 'Kimia dan/atau Biologi', 'Kimia dan/atau Biologi', 'Kimia dan/atau Biologi', 'Kimia dan/atau Biologi', ARRAY['Kimia', 'Biologi']::text[], ARRAY['Kimia', 'Biologi']::text[], ARRAY['Kimia', 'Biologi']::text[], ARRAY['Kimia', 'Biologi']::text[], 2, false, false),
    (57, 'Ilmu Terapan', 'Sains Data', 'Matematika Tingkat Lanjut', 'Matematika dari kelompok peminatan MIPA', 'Matematika', 'Matematika', ARRAY['Matematika Tingkat Lanjut']::text[], ARRAY['Matematika dari kelompok peminatan MIPA']::text[], ARRAY['Matematika']::text[], ARRAY['Matematika']::text[], 2, false, false),
    (58, 'Ilmu Terapan', 'Sains Perkopian', 'Biologi', 'Biologi', 'Biologi', 'Biologi', ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], ARRAY['Biologi']::text[], 2, false, false),
    (59, 'Ilmu Terapan', 'Studi Humanitas', 'Antropologi dan/atau Sosiologi', 'PPKn dan/atau Sosiologi', 'Sosiologi', 'Antropologi', ARRAY['Antropologi', 'Sosiologi']::text[], ARRAY['PPKn / Pendidikan Pancasila', 'Sosiologi']::text[], ARRAY['Sosiologi']::text[], ARRAY['Antropologi']::text[], 2, false, false)
ON CONFLICT (id) DO NOTHING; -- jangan menimpa suntingan manual

CREATE TEMP TABLE _cek_kelompok (cek TEXT, lulus BOOLEAN) ON COMMIT DROP;
INSERT INTO _cek_kelompok
SELECT '59 baris id 1..59', count(*) = 59 AND min(id) = 1 AND max(id) = 59 FROM ref_kelompok_prodi
UNION ALL
SELECT 'RLS aktif', count(*) = 2 FROM pg_class
 WHERE oid IN ('ref_kelompok_prodi'::regclass, 'pemetaan_prodi_kelompok'::regclass) AND relrowsecurity
UNION ALL
SELECT 'tanpa policy', NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename IN ('ref_kelompok_prodi', 'pemetaan_prodi_kelompok'))
UNION ALL
SELECT 'anon/authenticated tanpa hak', NOT has_table_privilege('anon', 'ref_kelompok_prodi', 'SELECT')
   AND NOT has_table_privilege('authenticated', 'pemetaan_prodi_kelompok', 'SELECT');

DO $$
DECLARE gagal TEXT;
BEGIN
    SELECT string_agg(cek, ', ') INTO gagal FROM _cek_kelompok WHERE lulus IS NOT TRUE;
    IF gagal IS NOT NULL THEN RAISE EXCEPTION 'DRY-RUN gagal: %', gagal; END IF;
END $$;

ROLLBACK;
