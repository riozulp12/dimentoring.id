-- Verifikasi sesudah db/hitung_ulang_bonus_prestasi.sql di-COMMIT. Hanya baca, satu query. Harapan: semua lulus = true.
SELECT 'sasaran tersisa hanya yang ditahan (v4 lebih rendah)' AS cek,
       NOT EXISTS (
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
 WHERE t.n >= coalesce(t.lama, t.n)
       ) AS lulus
UNION ALL
SELECT 'diproses: tidak di bawah cadangan dan R <= N <= R + 3',
       NOT EXISTS (SELECT 1 FROM assessments a JOIN assessment_snbp_cadangan_v2 c ON c.assessment_id = a.id
                    WHERE a.input_data->>'dihitung_ulang_v4_pada' IS NOT NULL
                      AND (a.nilai_akhir >= coalesce(c.nilai_akhir, a.nilai_akhir)
                           AND a.nilai_akhir >= round((SELECT CASE WHEN count(v.x) = 5 THEN sum(v.x) / 5 END
              FROM (SELECT CASE WHEN jsonb_typeof(a.input_data->'nilaiRapor'->('semester' || n)) = 'number'
                                THEN (a.input_data->'nilaiRapor'->>('semester' || n))::numeric END AS x
                      FROM generate_series(1, 5) n) v
             WHERE v.x BETWEEN 0 AND 100), 2)
                           AND a.nilai_akhir - round((SELECT CASE WHEN count(v.x) = 5 THEN sum(v.x) / 5 END
              FROM (SELECT CASE WHEN jsonb_typeof(a.input_data->'nilaiRapor'->('semester' || n)) = 'number'
                                THEN (a.input_data->'nilaiRapor'->>('semester' || n))::numeric END AS x
                      FROM generate_series(1, 5) n) v
             WHERE v.x BETWEEN 0 AND 100), 2) <= 3) IS NOT TRUE)
UNION ALL
SELECT 'tidak ada nilai yang turun dibanding cadangan',
       NOT EXISTS (SELECT 1 FROM assessments a JOIN assessment_snbp_cadangan_v2 c ON c.assessment_id = a.id
                    WHERE a.nilai_akhir < c.nilai_akhir)
UNION ALL
SELECT 'ditahan, v3, dan v4 asli tidak ada di cadangan',
       NOT EXISTS (SELECT 1 FROM assessment_snbp_cadangan_v2 c WHERE coalesce(c.input_data->>'rumus_versi', 'v2') <> 'v2')
   AND NOT EXISTS (SELECT 1 FROM assessment_snbp_cadangan_v2 c WHERE c.assessment_id IN (
SELECT d.id FROM (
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
 WHERE t.n < t.lama
) d))
UNION ALL
SELECT 'jumlah cadangan = jumlah diproses',
       (SELECT count(*) FROM assessment_snbp_cadangan_v2)
     = (SELECT count(*) FROM assessments a WHERE a.input_data->>'dihitung_ulang_v4_pada' IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM assessment_pilihan p JOIN assessments a ON a.id = p.assessment_id
                    WHERE a.input_data->>'dihitung_ulang_v4_pada' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM assessment_pilihan_cadangan_v2 c WHERE c.pilihan_id = p.id))
UNION ALL
SELECT 'nilai_akhir SNBP dalam 0-100',
       NOT EXISTS (SELECT 1 FROM assessments WHERE jalur = 'snbp' AND (nilai_akhir < 0 OR nilai_akhir > 100))
UNION ALL
SELECT 'peluang dan nilai per pilihan sesuai nilai akhir baru',
       NOT EXISTS (SELECT 1 FROM assessment_pilihan p JOIN assessments a ON a.id = p.assessment_id
                    WHERE a.input_data->>'dihitung_ulang_v4_pada' IS NOT NULL
                      AND (p.peluang_score <> round(a.nilai_akhir * 0.6 + least(p.keketatan_score, 100) * 0.4, 2)
                           OR (to_jsonb(p)->>'nilai_akhir')::numeric <> a.nilai_akhir))
UNION ALL
SELECT 'cadangan: RLS aktif tanpa policy, anon/authenticated tanpa hak',
       (SELECT count(*) = 2 AND bool_and(relrowsecurity
                   AND NOT has_table_privilege('anon', oid, 'SELECT, INSERT, UPDATE, DELETE')
                   AND NOT has_table_privilege('authenticated', oid, 'SELECT, INSERT, UPDATE, DELETE'))
          FROM pg_class WHERE oid IN (to_regclass('public.assessment_snbp_cadangan_v2'),
                                      to_regclass('public.assessment_pilihan_cadangan_v2')))
   AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                    AND tablename IN ('assessment_snbp_cadangan_v2', 'assessment_pilihan_cadangan_v2'));
