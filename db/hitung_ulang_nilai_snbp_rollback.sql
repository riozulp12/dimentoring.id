-- Pembatalan db/hitung_ulang_nilai_snbp.sql: nilai kembali dari tabel cadangan, kunci v2 dihapus.
-- Hanya baris hasil hitung ulang (punya 'dihitung_ulang_pada'); hasil v2 asli tidak disentuh.
-- Tabel cadangan dipertahankan.

BEGIN;

UPDATE assessment_pilihan p
   SET peluang_score = c.peluang_score, peluang_label = c.peluang_label
  FROM assessment_pilihan_cadangan_v1 c
  JOIN assessments a ON a.id = c.assessment_id
 WHERE p.id = c.pilihan_id AND a.input_data->>'dihitung_ulang_pada' IS NOT NULL;

UPDATE assessments a
   SET nilai_akhir = c.nilai_akhir,
       nilai_akhir_label = c.nilai_akhir_label,
       rata_rata_rapor = c.rata_rata_rapor,
       nilai_prestasi = c.nilai_prestasi,
       input_data = a.input_data - ARRAY['rumus_versi', 'w', 'u', 'nilai_w70', 'p_sumber', 'dihitung_ulang_pada']
  FROM assessment_snbp_cadangan_v1 c
 WHERE a.id = c.assessment_id AND a.input_data->>'dihitung_ulang_pada' IS NOT NULL;

ROLLBACK;  -- ganti menjadi COMMIT; untuk menerapkan.
