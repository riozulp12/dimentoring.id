-- Migrasi data: hitung ulang hasil Assessment SNBP lama (rumus v1/v2) yang punya prestasi ke v4 (PRD FR-3.8e).
-- Baris tanpa prestasi, v3, dan v4 tidak disentuh. Idempoten. Hanya menambah dua tabel cadangan.
--
-- PEMASANGAN: (1) db/test_hitung_ulang_bonus_prestasi_DRYRUN.sql, (2) file ini (ganti ROLLBACK jadi COMMIT),
--             (3) db/hitung_ulang_bonus_prestasi_verify.sql.
-- Pembatalan: db/hitung_ulang_bonus_prestasi_rollback.sql
--
-- Baris yang nilai v4-nya lebih rendah DITAHAN: tetap berstatus v1/v2 dan muncul lagi sebagai sasaran bila query
-- dijalankan ulang; itu disengaja.
--
-- HITUNGAN (hanya baca, jalankan sendiri-sendiri).
-- (a) Jumlah diproses, ditahan (v4 lebih rendah, tidak disentuh), dan dilewati (data tidak sah), sebelum migrasi:
--   WITH h AS (
--   WITH bonus (tingkat, juara, poin) AS (VALUES
--           ('internasional', 'juara_1', 3.0), ('internasional', 'juara_2', 2.5), ('internasional', 'juara_3', 2.0), ('internasional', 'partisipasi', 1.0),
--           ('nasional', 'juara_1', 2.0), ('nasional', 'juara_2', 1.5), ('nasional', 'juara_3', 1.0), ('nasional', 'partisipasi', 0.5),
--           ('provinsi', 'juara_1', 1.5), ('provinsi', 'juara_2', 1.0), ('provinsi', 'juara_3', 0.75), ('provinsi', 'partisipasi', 0.25),
--           ('kabupaten_kota', 'juara_1', 1.0), ('kabupaten_kota', 'juara_2', 0.75), ('kabupaten_kota', 'juara_3', 0.5), ('kabupaten_kota', 'partisipasi', 0.25)),
--   dasar AS (
--       SELECT a.id, a.nilai_akhir AS lama, b.poin, (SELECT CASE WHEN count(v.x) = 5 THEN sum(v.x) / 5 END
--                 FROM (SELECT CASE WHEN jsonb_typeof(a.input_data->'nilaiRapor'->('semester' || n)) = 'number'
--                                   THEN (a.input_data->'nilaiRapor'->>('semester' || n))::numeric END AS x
--                         FROM generate_series(1, 5) n) v
--                WHERE v.x BETWEEN 0 AND 100) AS r
--         FROM assessments a JOIN bonus b ON b.tingkat = a.input_data->'prestasi'->>'tingkatKejuaraan' AND b.juara = a.input_data->'prestasi'->>'juaraBerapa'
--        WHERE a.jalur = 'snbp' AND coalesce(a.input_data->>'rumus_versi', 'v2') = 'v2'
--   )
--   SELECT id, lama, poin, r,
--          round(least(100, 0.5 * r + 0.5 * r + poin), 2) AS n,
--          round(least(100, 0.7 * r + 0.3 * r + poin), 2) AS n_w70
--     FROM dasar WHERE r IS NOT NULL
--   )
--   SELECT (SELECT count(*) FROM h t WHERE t.n >= coalesce(t.lama, t.n)) AS diproses,
--          (SELECT count(*) FROM h WHERE n < lama) AS ditahan,
--          (SELECT count(*) FROM assessments a WHERE a.jalur = 'snbp' AND coalesce(a.input_data->>'rumus_versi', 'v2') = 'v2' AND (a.nilai_prestasi IS NOT NULL OR coalesce(jsonb_typeof(a.input_data->'prestasi'), 'null') <> 'null')) - (SELECT count(*) FROM h) AS dilewati;
-- (b) Pratinjau arah perubahan, sebelum migrasi:
--   SELECT count(*) FILTER (WHERE n < lama) AS turun, count(*) FILTER (WHERE n = lama) AS tetap,
--          count(*) FILTER (WHERE n > lama) AS naik, count(*) FILTER (WHERE n < lama) AS ditahan,
--          min(n - lama) AS terbesar_turun, max(n - lama) AS terbesar_naik
--     FROM (
--   WITH bonus (tingkat, juara, poin) AS (VALUES
--           ('internasional', 'juara_1', 3.0), ('internasional', 'juara_2', 2.5), ('internasional', 'juara_3', 2.0), ('internasional', 'partisipasi', 1.0),
--           ('nasional', 'juara_1', 2.0), ('nasional', 'juara_2', 1.5), ('nasional', 'juara_3', 1.0), ('nasional', 'partisipasi', 0.5),
--           ('provinsi', 'juara_1', 1.5), ('provinsi', 'juara_2', 1.0), ('provinsi', 'juara_3', 0.75), ('provinsi', 'partisipasi', 0.25),
--           ('kabupaten_kota', 'juara_1', 1.0), ('kabupaten_kota', 'juara_2', 0.75), ('kabupaten_kota', 'juara_3', 0.5), ('kabupaten_kota', 'partisipasi', 0.25)),
--   dasar AS (
--       SELECT a.id, a.nilai_akhir AS lama, b.poin, (SELECT CASE WHEN count(v.x) = 5 THEN sum(v.x) / 5 END
--                 FROM (SELECT CASE WHEN jsonb_typeof(a.input_data->'nilaiRapor'->('semester' || n)) = 'number'
--                                   THEN (a.input_data->'nilaiRapor'->>('semester' || n))::numeric END AS x
--                         FROM generate_series(1, 5) n) v
--                WHERE v.x BETWEEN 0 AND 100) AS r
--         FROM assessments a JOIN bonus b ON b.tingkat = a.input_data->'prestasi'->>'tingkatKejuaraan' AND b.juara = a.input_data->'prestasi'->>'juaraBerapa'
--        WHERE a.jalur = 'snbp' AND coalesce(a.input_data->>'rumus_versi', 'v2') = 'v2'
--   )
--   SELECT id, lama, poin, r,
--          round(least(100, 0.5 * r + 0.5 * r + poin), 2) AS n,
--          round(least(100, 0.7 * r + 0.3 * r + poin), 2) AS n_w70
--     FROM dasar WHERE r IS NOT NULL
--     ) x;
-- (c) Sesudah migrasi, catatan AI yang memuat angka lama (tidak diubah):
--   SELECT count(*) FROM assessments a JOIN assessment_snbp_cadangan_v2 c ON c.assessment_id = a.id
--    WHERE c.nilai_akhir <> a.nilai_akhir
--      AND (a.note_ai LIKE '%' || replace(c.nilai_akhir::text, '.', ',') || '%' OR a.note_ai LIKE '%' || c.nilai_akhir::text || '%');

BEGIN;

CREATE TABLE IF NOT EXISTS assessment_snbp_cadangan_v2 (
    assessment_id UUID PRIMARY KEY REFERENCES assessments(id) ON DELETE CASCADE, -- ikut terhapus saat hapus akun
    nilai_akhir DECIMAL(5,2),
    nilai_akhir_label VARCHAR(30),
    input_data JSONB NOT NULL,
    dicadangkan_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS assessment_pilihan_cadangan_v2 (
    pilihan_id UUID PRIMARY KEY REFERENCES assessment_pilihan(id) ON DELETE CASCADE,
    assessment_id UUID NOT NULL,
    peluang_score DECIMAL(5,2) NOT NULL,
    peluang_label VARCHAR(30) NOT NULL,
    nilai_per_pilihan JSONB NOT NULL, -- nilai_akhir dan nilai_akhir_w70 baris itu, bila ada
    dicadangkan_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE assessment_snbp_cadangan_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_pilihan_cadangan_v2 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE assessment_snbp_cadangan_v2, assessment_pilihan_cadangan_v2 FROM PUBLIC, anon, authenticated;

-- ---- Hitung sasaran ----
-- v1 (tanpa rumus_versi) atau v2, dengan tingkat dan juara yang ada di tabel bonus (BONUS_PRESTASI) dan lima semester 0-100.
-- numeric itu eksak, jadi round(x, 2) sama dengan bulatkanNilai() di TypeScript (setengah ke atas).
-- Nilai TIDAK PERNAH diturunkan: baris yang N_v4 < nilai_akhir tersimpan ditahan (tidak diubah, tidak dicadangkan).
CREATE TEMP TABLE _hitung_ulang_v4 ON COMMIT DROP AS
SELECT * FROM (
WITH bonus (tingkat, juara, poin) AS (VALUES
        ('internasional', 'juara_1', 3.0), ('internasional', 'juara_2', 2.5), ('internasional', 'juara_3', 2.0), ('internasional', 'partisipasi', 1.0),
        ('nasional', 'juara_1', 2.0), ('nasional', 'juara_2', 1.5), ('nasional', 'juara_3', 1.0), ('nasional', 'partisipasi', 0.5),
        ('provinsi', 'juara_1', 1.5), ('provinsi', 'juara_2', 1.0), ('provinsi', 'juara_3', 0.75), ('provinsi', 'partisipasi', 0.25),
        ('kabupaten_kota', 'juara_1', 1.0), ('kabupaten_kota', 'juara_2', 0.75), ('kabupaten_kota', 'juara_3', 0.5), ('kabupaten_kota', 'partisipasi', 0.25)),
dasar AS (
    SELECT a.id, a.nilai_akhir AS lama, b.poin, (SELECT CASE WHEN count(v.x) = 5 THEN sum(v.x) / 5 END
              FROM (SELECT CASE WHEN jsonb_typeof(a.input_data->'nilaiRapor'->('semester' || n)) = 'number'
                                THEN (a.input_data->'nilaiRapor'->>('semester' || n))::numeric END AS x
                      FROM generate_series(1, 5) n) v
             WHERE v.x BETWEEN 0 AND 100) AS r
      FROM assessments a JOIN bonus b ON b.tingkat = a.input_data->'prestasi'->>'tingkatKejuaraan' AND b.juara = a.input_data->'prestasi'->>'juaraBerapa'
     WHERE a.jalur = 'snbp' AND coalesce(a.input_data->>'rumus_versi', 'v2') = 'v2'
)
SELECT id, lama, poin, r,
       round(least(100, 0.5 * r + 0.5 * r + poin), 2) AS n,
       round(least(100, 0.7 * r + 0.3 * r + poin), 2) AS n_w70
  FROM dasar WHERE r IS NOT NULL
) t
 WHERE t.n >= coalesce(t.lama, t.n);

-- ---- Cadangan SEBELUM update (yang sudah ada tidak ditimpa) ----
INSERT INTO assessment_snbp_cadangan_v2 (assessment_id, nilai_akhir, nilai_akhir_label, input_data)
SELECT a.id, a.nilai_akhir, a.nilai_akhir_label, a.input_data
  FROM assessments a JOIN _hitung_ulang_v4 h ON h.id = a.id
ON CONFLICT (assessment_id) DO NOTHING;

INSERT INTO assessment_pilihan_cadangan_v2 (pilihan_id, assessment_id, peluang_score, peluang_label, nilai_per_pilihan)
SELECT p.id, p.assessment_id, p.peluang_score, p.peluang_label,
       jsonb_build_object('nilai_akhir', to_jsonb(p)->'nilai_akhir', 'nilai_akhir_w70', to_jsonb(p)->'nilai_akhir_w70')
  FROM assessment_pilihan p JOIN _hitung_ulang_v4 h ON h.id = p.assessment_id
ON CONFLICT (pilihan_id) DO NOTHING;

-- ---- Update ----
UPDATE assessments a
   SET nilai_akhir = h.n,
       nilai_akhir_label = CASE WHEN h.n >= 95 THEN 'Sangat Tinggi' WHEN h.n >= 86 THEN 'Tinggi'
                                WHEN h.n >= 76 THEN 'Sedang' WHEN h.n >= 66 THEN 'Rendah'
                                WHEN h.n >= 50 THEN 'Sangat Rendah' ELSE 'Perlu Ditingkatkan' END,
       input_data = a.input_data || jsonb_build_object(
           'rumus_versi', 'v4', 'w', 0.5, 'nilai_w70', h.n_w70, 'bonus_prestasi', h.poin,
           'p_sumber', 'asumsi_sama_dengan_rapor', 'dihitung_ulang_v4_pada', now())
  FROM _hitung_ulang_v4 h
 WHERE a.id = h.id;

-- Peluang (calculatePeluang): 0,6 x N + 0,4 x min(keketatan tersimpan, 100). Termasuk baris rekomendasi.
UPDATE assessment_pilihan p
   SET peluang_score = x.skor,
       peluang_label = CASE WHEN x.skor > 85 THEN 'Peluang Besar' WHEN x.skor >= 60 THEN 'Peluang Sedang'
                            ELSE 'Peluang Kecil' END
  FROM (SELECT q.id, round(h.n * 0.6 + least(q.keketatan_score, 100) * 0.4, 2) AS skor
          FROM assessment_pilihan q JOIN _hitung_ulang_v4 h ON h.id = q.assessment_id) x
 WHERE p.id = x.id;

-- Kolom nilai per pilihan (dibaca popover Admin) hanya ada bila db/mapel_pendukung_pilihan.sql sudah dijalankan.
DO $isi$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'assessment_pilihan' AND column_name = 'nilai_akhir') THEN
        EXECUTE 'UPDATE assessment_pilihan p SET nilai_akhir = h.n, nilai_akhir_w70 = h.n_w70
                   FROM _hitung_ulang_v4 h WHERE p.assessment_id = h.id AND p.nilai_akhir IS NOT NULL';
    END IF;
END
$isi$;

ROLLBACK;  -- ganti menjadi COMMIT; setelah DRY-RUN lulus.
