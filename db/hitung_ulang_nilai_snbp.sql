-- Migrasi data: hitung ulang hasil Assessment SNBP lama (rumus v1) ke rumus v2 (PRD FR-3.8b).
-- Sasaran: assessments jalur 'snbp' tanpa input_data->>'rumus_versi'. Baris v2 tidak disentuh.
-- Idempoten. Kompatibel mundur: hanya menambah dua tabel cadangan; kode Tahap 1 harus sudah tayang.
--
-- PEMASANGAN: (1) db/test_hitung_ulang_nilai_snbp_DRYRUN.sql, (2) file ini (ganti ROLLBACK jadi COMMIT),
--             (3) db/hitung_ulang_nilai_snbp_verify.sql.
-- Pembatalan: db/hitung_ulang_nilai_snbp_rollback.sql
--
-- HITUNGAN (hanya baca, jalankan sendiri-sendiri).
-- Sebelum migrasi, jumlah sasaran dan yang akan dilewati:
--   SELECT count(*) AS v1,
--          count(*) FILTER (WHERE NOT coalesce(
--              (SELECT count(*) FROM generate_series(1, 5) n
--                WHERE CASE WHEN jsonb_typeof(input_data->'nilaiRapor'->('semester' || n)) = 'number'
--                           THEN (input_data->'nilaiRapor'->>('semester' || n))::numeric BETWEEN 0 AND 100 END) = 5
--              AND (nilai_prestasi IS NOT NULL OR coalesce(jsonb_typeof(input_data->'prestasi'), 'null') = 'null'), false)) AS dilewati
--     FROM assessments WHERE jalur = 'snbp' AND input_data->>'rumus_versi' IS NULL;
-- Sesudah migrasi, catatan AI yang kemungkinan masih menyebut nilai akhir lama (tidak diubah):
--   SELECT count(*) FROM assessments a JOIN assessment_snbp_cadangan_v1 c ON c.assessment_id = a.id
--    WHERE a.nilai_akhir IS DISTINCT FROM c.nilai_akhir AND a.note_ai IS NOT NULL
--      AND (a.note_ai ~* 'nilai akhir\D{0,30}\d'
--           OR position(c.nilai_akhir::text IN a.note_ai) > 0
--           OR position(replace(c.nilai_akhir::text, '.', ',') IN a.note_ai) > 0);

BEGIN;

CREATE TABLE IF NOT EXISTS assessment_snbp_cadangan_v1 (
    assessment_id UUID PRIMARY KEY REFERENCES assessments(id) ON DELETE CASCADE, -- ikut terhapus saat hapus akun
    nilai_akhir DECIMAL(5,2),
    nilai_akhir_label VARCHAR(30),
    rata_rata_rapor DECIMAL(5,2),
    nilai_prestasi DECIMAL(5,2),
    input_data JSONB NOT NULL,
    dicadangkan_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS assessment_pilihan_cadangan_v1 (
    pilihan_id UUID PRIMARY KEY REFERENCES assessment_pilihan(id) ON DELETE CASCADE,
    assessment_id UUID NOT NULL,
    peluang_score DECIMAL(5,2) NOT NULL,
    peluang_label VARCHAR(30) NOT NULL,
    dicadangkan_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE assessment_snbp_cadangan_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_pilihan_cadangan_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE assessment_snbp_cadangan_v1, assessment_pilihan_cadangan_v1 FROM PUBLIC, anon, authenticated;

-- ---- Hitung sasaran ----
-- R dari lima nilai semester di input_data (tidak dibulatkan dulu). A dari kolom nilai_prestasi.
-- Baris dilewati bila ada semester yang bukan angka 0-100, atau prestasi ada tetapi nilainya kosong.
-- numeric itu eksak, jadi round(x, 2) sama hasilnya dengan bulatkanNilai() di TypeScript (setengah ke atas).
CREATE TEMP TABLE _hitung_ulang_snbp ON COMMIT DROP AS
WITH dasar AS (
    SELECT a.id, a.nilai_prestasi AS a_prestasi,
           (SELECT CASE WHEN count(v.x) = 5 THEN sum(v.x) / 5 END
              FROM (SELECT CASE WHEN jsonb_typeof(a.input_data->'nilaiRapor'->('semester' || n)) = 'number'
                                THEN (a.input_data->'nilaiRapor'->>('semester' || n))::numeric END AS x
                      FROM generate_series(1, 5) n) v
             WHERE v.x BETWEEN 0 AND 100) AS r
      FROM assessments a
     WHERE a.jalur = 'snbp' AND a.input_data->>'rumus_versi' IS NULL
       AND (a.nilai_prestasi IS NOT NULL OR coalesce(jsonb_typeof(a.input_data->'prestasi'), 'null') = 'null')
), k AS (
    SELECT id, r, CASE WHEN a_prestasi IS NULL THEN r ELSE greatest(r, 0.5 * r + 0.5 * a_prestasi) END AS k2
      FROM dasar
     WHERE r IS NOT NULL
)
SELECT id, round(0.5 * r + 0.5 * k2, 2) AS n, round(0.7 * r + 0.3 * k2, 2) AS n_w70 FROM k;

-- ---- Cadangan SEBELUM update (yang sudah ada tidak ditimpa) ----
INSERT INTO assessment_snbp_cadangan_v1 (assessment_id, nilai_akhir, nilai_akhir_label, rata_rata_rapor, nilai_prestasi, input_data)
SELECT a.id, a.nilai_akhir, a.nilai_akhir_label, a.rata_rata_rapor, a.nilai_prestasi, a.input_data
  FROM assessments a JOIN _hitung_ulang_snbp h ON h.id = a.id
ON CONFLICT (assessment_id) DO NOTHING;

INSERT INTO assessment_pilihan_cadangan_v1 (pilihan_id, assessment_id, peluang_score, peluang_label)
SELECT p.id, p.assessment_id, p.peluang_score, p.peluang_label
  FROM assessment_pilihan p JOIN _hitung_ulang_snbp h ON h.id = p.assessment_id
ON CONFLICT (pilihan_id) DO NOTHING;

-- ---- Update ----
UPDATE assessments a
   SET nilai_akhir = h.n,
       nilai_akhir_label = CASE WHEN h.n >= 95 THEN 'Sangat Tinggi' WHEN h.n >= 86 THEN 'Tinggi'
                                WHEN h.n >= 76 THEN 'Sedang' WHEN h.n >= 66 THEN 'Rendah'
                                WHEN h.n >= 50 THEN 'Sangat Rendah' ELSE 'Perlu Ditingkatkan' END,
       input_data = a.input_data || jsonb_build_object(
           'rumus_versi', 'v2', 'w', 0.5, 'u', 0.5, 'nilai_w70', h.n_w70,
           'p_sumber', 'asumsi_sama_dengan_rapor', 'dihitung_ulang_pada', now())
  FROM _hitung_ulang_snbp h
 WHERE a.id = h.id;

-- Peluang (calculatePeluang): 0,6 x N + 0,4 x min(keketatan tersimpan, 100). Termasuk baris rekomendasi.
UPDATE assessment_pilihan p
   SET peluang_score = x.skor,
       peluang_label = CASE WHEN x.skor > 85 THEN 'Peluang Besar' WHEN x.skor >= 60 THEN 'Peluang Sedang'
                            ELSE 'Peluang Kecil' END
  FROM (SELECT q.id, round(h.n * 0.6 + least(q.keketatan_score, 100) * 0.4, 2) AS skor
          FROM assessment_pilihan q JOIN _hitung_ulang_snbp h ON h.id = q.assessment_id) x
 WHERE p.id = x.id;

ROLLBACK;  -- ganti menjadi COMMIT; setelah DRY-RUN lulus.
