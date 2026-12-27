-- Pembatalan db/hitung_ulang_bonus_prestasi.sql: kembali persis ke nilai cadangan (termasuk input_data).
-- Hanya baris hasil hitung ulang (punya 'dihitung_ulang_v4_pada'); hasil v4 asli tidak disentuh.
-- Tabel cadangan dipertahankan.

BEGIN;

UPDATE assessment_pilihan p
   SET peluang_score = c.peluang_score, peluang_label = c.peluang_label
  FROM assessment_pilihan_cadangan_v2 c
  JOIN assessments a ON a.id = c.assessment_id
 WHERE p.id = c.pilihan_id AND a.input_data->>'dihitung_ulang_v4_pada' IS NOT NULL;

DO $isi$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'assessment_pilihan' AND column_name = 'nilai_akhir') THEN
        EXECUTE 'UPDATE assessment_pilihan p
                    SET nilai_akhir = (c.nilai_per_pilihan->>''nilai_akhir'')::numeric,
                        nilai_akhir_w70 = (c.nilai_per_pilihan->>''nilai_akhir_w70'')::numeric
                   FROM assessment_pilihan_cadangan_v2 c JOIN assessments a ON a.id = c.assessment_id
                  WHERE p.id = c.pilihan_id AND a.input_data->>''dihitung_ulang_v4_pada'' IS NOT NULL';
    END IF;
END
$isi$;

UPDATE assessments a
   SET nilai_akhir = c.nilai_akhir, nilai_akhir_label = c.nilai_akhir_label, input_data = c.input_data
  FROM assessment_snbp_cadangan_v2 c
 WHERE a.id = c.assessment_id AND a.input_data->>'dihitung_ulang_v4_pada' IS NOT NULL;

ROLLBACK;  -- ganti menjadi COMMIT; untuk menerapkan.
