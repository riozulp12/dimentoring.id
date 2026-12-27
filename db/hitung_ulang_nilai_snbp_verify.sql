-- Verifikasi sesudah db/hitung_ulang_nilai_snbp.sql di-COMMIT. Hanya baca, satu query. Harapan: semua lulus = true.
SELECT 'tidak ada sasaran tersisa (selain yang dilewati)' AS cek,
       NOT EXISTS (
           SELECT 1 FROM assessments a
            WHERE a.jalur = 'snbp' AND a.input_data->>'rumus_versi' IS NULL
              AND (a.nilai_prestasi IS NOT NULL OR coalesce(jsonb_typeof(a.input_data->'prestasi'), 'null') = 'null')
              AND (SELECT count(*) FROM generate_series(1, 5) n
                    WHERE CASE WHEN jsonb_typeof(a.input_data->'nilaiRapor'->('semester' || n)) = 'number'
                               THEN (a.input_data->'nilaiRapor'->>('semester' || n))::numeric BETWEEN 0 AND 100 END) = 5) AS lulus
UNION ALL
SELECT 'jumlah cadangan = jumlah yang diubah',
       (SELECT count(*) FROM assessment_snbp_cadangan_v1)
     = (SELECT count(*) FROM assessments WHERE input_data->>'dihitung_ulang_pada' IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM assessment_pilihan p JOIN assessments a ON a.id = p.assessment_id
                    WHERE a.input_data->>'dihitung_ulang_pada' IS NOT NULL
                      AND NOT EXISTS (SELECT 1 FROM assessment_pilihan_cadangan_v1 c WHERE c.pilihan_id = p.id))
UNION ALL
SELECT 'hasil v2 asli tidak ikut diubah',
       NOT EXISTS (SELECT 1 FROM assessment_snbp_cadangan_v1 c WHERE c.input_data->>'rumus_versi' IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM assessment_snbp_cadangan_v1 c JOIN assessments a ON a.id = c.assessment_id
                    WHERE a.input_data->>'dihitung_ulang_pada' IS NULL)
UNION ALL
SELECT 'nilai_akhir SNBP dalam 0-100',
       NOT EXISTS (SELECT 1 FROM assessments WHERE jalur = 'snbp' AND (nilai_akhir < 0 OR nilai_akhir > 100))
UNION ALL
-- Toleransi 0,01: rata_rata_rapor lama dibulatkan di JavaScript (floating point).
SELECT 'tanpa prestasi: nilai_akhir sama dengan rata_rata_rapor',
       NOT EXISTS (SELECT 1 FROM assessments
                    WHERE input_data->>'dihitung_ulang_pada' IS NOT NULL AND nilai_prestasi IS NULL
                      AND (abs(nilai_akhir - rata_rata_rapor) <= 0.01) IS NOT TRUE)
UNION ALL
SELECT 'peluang sesuai nilai akhir baru',
       NOT EXISTS (SELECT 1 FROM assessment_pilihan p JOIN assessments a ON a.id = p.assessment_id
                    WHERE a.input_data->>'dihitung_ulang_pada' IS NOT NULL
                      AND p.peluang_score <> round(a.nilai_akhir * 0.6 + least(p.keketatan_score, 100) * 0.4, 2))
UNION ALL
SELECT 'cadangan: RLS aktif tanpa policy, anon/authenticated tanpa hak',
       (SELECT count(*) = 2 AND bool_and(relrowsecurity
                   AND NOT has_table_privilege('anon', oid, 'SELECT, INSERT, UPDATE, DELETE')
                   AND NOT has_table_privilege('authenticated', oid, 'SELECT, INSERT, UPDATE, DELETE'))
          FROM pg_class WHERE oid IN (to_regclass('public.assessment_snbp_cadangan_v1'),
                                      to_regclass('public.assessment_pilihan_cadangan_v1')))
   AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                    AND tablename IN ('assessment_snbp_cadangan_v1', 'assessment_pilihan_cadangan_v1'));
