-- Skenario uji DRY-RUN untuk db/hitung_ulang_bonus_prestasi.sql.
-- Jalankan dengan Run without RLS (tabel kerja TEMP).
-- Tempel file ini UTUH ke Supabase SQL Editor, jalankan SEKALI. "Success. No rows returned" = LULUS.
-- Galat "DRY-RUN GAGAL: ..." = tidak lulus. Semuanya satu transaksi yang diakhiri ROLLBACK.

BEGIN;

-- ============ data uji (ikut dibatalkan) ============
INSERT INTO provinsi (nama) VALUES ('DRYRUN Provinsi');
INSERT INTO ptn_jurusan (id, nama_universitas, nama_jurusan, rumpun, jenjang, provinsi_id, kuota_tahun_berjalan,
                         jumlah_peminat_tahun_lalu, jalur, sumber_data, tahun_data)
VALUES ('d4000000-0000-4000-8000-0000000000ff', 'DRYRUN PTN', 'DRYRUN Prodi', 'saintek', 'S1',
        (SELECT id FROM provinsi WHERE nama = 'DRYRUN Provinsi'), 20, 100, 'snbp', 'dryrun', 2026);

-- 1 v1, 2 v2, 3 tanpa prestasi, 4 v3, 5 v4 asli, 6 tingkat tidak sah, 7 ditahan (v4 63 < tersimpan 80).
INSERT INTO assessments (id, anonymous_trial_id, jalur, input_data, rata_rata_rapor, nilai_prestasi, nilai_akhir, nilai_akhir_label)
SELECT ('d4000000-0000-4000-8000-00000000000' || u.no)::uuid, 'dryrun', 'snbp',
       jsonb_build_object(
           'nilaiRapor', jsonb_build_object('semester1', u.r, 'semester2', u.r, 'semester3', u.r, 'semester4', u.r, 'semester5', u.r),
           'prestasi', CASE WHEN u.t IS NULL THEN NULL ELSE jsonb_build_object('tingkatKejuaraan', u.t, 'juaraBerapa', u.j) END)
         || CASE WHEN u.versi IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('rumus_versi', u.versi) END,
       u.r, CASE WHEN u.t IS NULL THEN NULL ELSE 70 END, u.lama, 'Sedang'
  FROM (VALUES (1, 93.66, 'kabupaten_kota', 'juara_2', NULL, 80.00),
               (2, 99.00, 'internasional', 'juara_1', 'v2', 99.25),
               (3, 80.00, NULL, NULL, 'v2', 80.00),
               (4, 80.00, 'nasional', 'juara_1', 'v3', 82.50),
               (5, 80.00, 'nasional', 'juara_1', 'v4', 82.00),
               (6, 80.00, 'toString', 'juara_1', 'v2', 80.00),
               (7, 60.00, 'internasional', 'juara_1', NULL, 80.00))
       AS u(no, r, t, j, versi, lama);

INSERT INTO assessment_pilihan (assessment_id, urutan_pilihan, ptn_jurusan_id, keketatan_score, keketatan_label,
                                peluang_score, peluang_label)
SELECT id, 1, 'd4000000-0000-4000-8000-0000000000ff', 20, 'Sedang', 1, 'Peluang Kecil'
  FROM assessments WHERE anonymous_trial_id = 'dryrun';

-- ============ definisi yang diuji (salinan db/hitung_ulang_bonus_prestasi.sql) ============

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

-- ============ asersi ============
DO $dryrun$
DECLARE salah TEXT;
BEGIN
    SELECT string_agg(h.no::text, ', ' ORDER BY h.no) INTO salah
      FROM (VALUES (1, 94.41, 'Tinggi', 'v4', 64.65, 'Peluang Sedang'),
                   (2, 100.00, 'Sangat Tinggi', 'v4', 68.00, 'Peluang Sedang'),
                   (3, 80.00, 'Sedang', 'v2', 1.00, 'Peluang Kecil'),
                   (4, 82.50, 'Sedang', 'v3', 1.00, 'Peluang Kecil'),
                   (5, 82.00, 'Sedang', 'v4', 1.00, 'Peluang Kecil'),
                   (6, 80.00, 'Sedang', 'v2', 1.00, 'Peluang Kecil'),
                   (7, 80.00, 'Sedang', NULL, 1.00, 'Peluang Kecil'))
           AS h(no, n, label, versi, peluang, peluang_label)
      JOIN assessments a ON a.id = ('d4000000-0000-4000-8000-00000000000' || h.no)::uuid
      JOIN assessment_pilihan p ON p.assessment_id = a.id
     WHERE (a.nilai_akhir, a.nilai_akhir_label::text, a.input_data->>'rumus_versi', p.peluang_score, p.peluang_label::text)
           IS DISTINCT FROM (h.n::numeric, h.label, h.versi, h.peluang::numeric, h.peluang_label);
    IF salah IS NOT NULL THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: hasil hitung ulang data uji %', salah;
    END IF;
    IF (SELECT count(*) FROM assessment_snbp_cadangan_v2 c JOIN assessments a ON a.id = c.assessment_id
         WHERE a.anonymous_trial_id = 'dryrun') <> 2 THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: jumlah cadangan data uji';
    END IF;
END
$dryrun$;

ROLLBACK;
