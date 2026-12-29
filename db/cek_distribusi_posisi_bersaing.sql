-- Sebaran "posisi bersaing" atas pilihan SNBP non-rekomendasi. Hanya SELECT, tanpa data pribadi.
-- Replika lib/assessment/posisiBersaing.ts: ubah di sana = ubah di sini.
-- nilai_akhir per pilihan dibaca lewat to_jsonb supaya tetap jalan bila kolomnya belum ada.
WITH b AS (
  SELECT p.urutan_pilihan,
         coalesce((to_jsonb(p)->>'nilai_akhir')::numeric, a.nilai_akhir) AS n,
         p.keketatan_score AS k
  FROM assessment_pilihan p
  JOIN assessments a ON a.id = p.assessment_id
  WHERE a.jalur = 'snbp' AND NOT p.is_rekomendasi
),
dasar AS (
  SELECT urutan_pilihan,
    CASE
      WHEN n IS NULL OR k IS NULL OR k <= 0 THEN NULL
      WHEN n >= 86 THEN CASE WHEN k < 5 THEN 'TANTANGAN' WHEN k < 20 THEN 'SEDANG' ELSE 'BESAR' END
      WHEN n >= 76 THEN CASE WHEN k < 10 THEN 'KECIL' ELSE 'SEDANG' END
      ELSE CASE WHEN k < 20 THEN 'KECIL' ELSE 'SEDANG' END
    END AS posisi
  FROM b
),
akhir AS (
  SELECT urutan_pilihan,
    CASE
      WHEN urutan_pilihan > 1 THEN
        CASE posisi WHEN 'BESAR' THEN 'SEDANG' WHEN 'SEDANG' THEN 'KECIL' WHEN 'TANTANGAN' THEN 'KECIL' ELSE posisi END
      ELSE posisi
    END AS posisi
  FROM dasar
)
SELECT urutan_pilihan,
       coalesce(posisi, 'TANPA DATA') AS posisi,
       count(*) AS jumlah,
       round(count(*) * 100.0 / sum(count(*)) OVER (PARTITION BY urutan_pilihan), 1) AS persen_dalam_urutan
FROM akhir
GROUP BY urutan_pilihan, posisi
ORDER BY urutan_pilihan, jumlah DESC;
