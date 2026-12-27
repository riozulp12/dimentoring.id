-- Skenario uji DRY-RUN untuk db/hitung_ulang_nilai_snbp.sql.
--
-- CARA: tempel file ini UTUH ke Supabase SQL Editor, jalankan SEKALI. "Success. No rows returned" = LULUS.
--       Galat "DRY-RUN GAGAL: ..." = tidak lulus. Semuanya satu transaksi yang diakhiri ROLLBACK.

BEGIN;

-- ============ data uji (ikut dibatalkan) ============
INSERT INTO provinsi (nama) VALUES ('DRYRUN Provinsi');
INSERT INTO ptn_jurusan (id, nama_universitas, nama_jurusan, rumpun, jenjang, provinsi_id, kuota_tahun_berjalan,
                         jumlah_peminat_tahun_lalu, jalur, sumber_data, tahun_data)
VALUES ('d0000000-0000-4000-8000-0000000000ff', 'DRYRUN PTN', 'DRYRUN Prodi', 'saintek', 'S1',
        (SELECT id FROM provinsi WHERE nama = 'DRYRUN Provinsi'), 20, 100, 'snbp', 'dryrun', 2026);

INSERT INTO assessments (id, anonymous_trial_id, jalur, input_data, rata_rata_rapor, nilai_prestasi, nilai_akhir, nilai_akhir_label)
SELECT ('d0000000-0000-4000-8000-00000000000' || u.no)::uuid, 'dryrun', 'snbp',
       jsonb_build_object('nilaiRapor', CASE WHEN u.no = 5 THEN '{}'::jsonb ELSE jsonb_build_object(
           'semester1', 89.73, 'semester2', 89.73, 'semester3', 89.73, 'semester4', 89.73, 'semester5', 89.73) END,
           'prestasi', CASE WHEN u.a IS NULL THEN NULL ELSE jsonb_build_object('tingkatKejuaraan', 'nasional') END)
         || CASE WHEN u.no = 6 THEN '{"rumus_versi":"v2","nilai_w70":1}'::jsonb ELSE '{}'::jsonb END,
       89.73, u.a, u.lama, 'Sedang'
  FROM (VALUES (1, NULL::numeric, 89.73), (2, 70, 79.87), (3, 95, 92.37), (4, 50, 69.87), (5, NULL, 89.73), (6, 70, 1.00))
       AS u(no, a, lama);

INSERT INTO assessment_pilihan (assessment_id, urutan_pilihan, ptn_jurusan_id, keketatan_score, keketatan_label,
                                peluang_score, peluang_label)
SELECT id, 1, 'd0000000-0000-4000-8000-0000000000ff', 20, 'Sedang', 1, 'Peluang Kecil'
  FROM assessments WHERE anonymous_trial_id = 'dryrun';

-- ============ definisi yang diuji (salinan db/hitung_ulang_nilai_snbp.sql) ============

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

-- ============ asersi ============
DO $dryrun$
DECLARE salah TEXT;
BEGIN
    SELECT string_agg(right(a.id::text, 1), ', ' ORDER BY a.id) INTO salah
      FROM (VALUES (1, 89.73, 'Tinggi', 89.73, 'v2', 61.84, 'Peluang Sedang'),
                   (2, 89.73, 'Tinggi', 89.73, 'v2', 61.84, 'Peluang Sedang'),
                   (3, 91.05, 'Tinggi', 90.52, 'v2', 62.63, 'Peluang Sedang'),
                   (4, 89.73, 'Tinggi', 89.73, 'v2', 61.84, 'Peluang Sedang'),
                   (5, 89.73, 'Sedang', NULL, NULL, 1.00, 'Peluang Kecil'),
                   (6, 1.00, 'Sedang', 1, 'v2', 1.00, 'Peluang Kecil'))
           AS h(no, n, label, w70, versi, peluang, peluang_label)
      JOIN assessments a ON a.id = ('d0000000-0000-4000-8000-00000000000' || h.no)::uuid
      JOIN assessment_pilihan p ON p.assessment_id = a.id
     WHERE (a.nilai_akhir, a.nilai_akhir_label::text, (a.input_data->>'nilai_w70')::numeric, a.input_data->>'rumus_versi',
            p.peluang_score, p.peluang_label::text)
           IS DISTINCT FROM (h.n::numeric, h.label, h.w70::numeric, h.versi, h.peluang::numeric, h.peluang_label);
    IF salah IS NOT NULL THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: hasil hitung ulang data uji %', salah;
    END IF;
    IF (SELECT count(*) FROM assessment_snbp_cadangan_v1 c JOIN assessments a ON a.id = c.assessment_id
         WHERE a.anonymous_trial_id = 'dryrun') <> 4 THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: jumlah cadangan data uji';
    END IF;
    IF EXISTS (SELECT 1 FROM assessments WHERE jalur = 'snbp' AND (nilai_akhir < 0 OR nilai_akhir > 100)) THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: nilai_akhir di luar 0-100';
    END IF;
    IF EXISTS (SELECT 1 FROM assessments WHERE input_data->>'dihitung_ulang_pada' IS NOT NULL AND nilai_prestasi IS NULL
                AND (abs(nilai_akhir - rata_rata_rapor) <= 0.01) IS NOT TRUE) THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: baris tanpa prestasi berbeda dari rata-rata rapor';
    END IF;
END
$dryrun$;

ROLLBACK;
