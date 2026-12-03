-- Rollback untuk db/add_assessment_snbt_a1_patch1.sql. Revert kode lebih dulu atau bersamaan.
--
-- SENGAJA GAGAL (membatalkan semuanya) bila sudah ada hasil tanpa status peserta:
-- putuskan dulu nasib hasil itu. Menghapusnya permanen (jalankan sadar, sebelum baris ALTER):
--     DELETE FROM assessments WHERE id IN (SELECT assessment_id FROM assessment_snbt WHERE status_peserta IS NULL);

-- Latihan dulu: BEGIN ... ROLLBACK; sungguhan: ganti ke COMMIT.
BEGIN;

ALTER TABLE assessment_snbt ALTER COLUMN status_peserta SET NOT NULL;

-- Simpan satu hasil SNBT secara atomik. Kategori sudah dihitung server aplikasi.
CREATE OR REPLACE FUNCTION simpan_assessment_snbt(p_assessment JSONB, p_snbt JSONB, p_pilihan JSONB, p_skor JSONB)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_id UUID;
BEGIN
    IF coalesce(jsonb_array_length(p_pilihan), 0) NOT BETWEEN 1 AND 4 THEN
        RAISE EXCEPTION 'simpan_assessment_snbt: pilihan harus 1 sampai 4';
    END IF;

    INSERT INTO assessments (user_id, anonymous_trial_id, jalur, input_data, utm_source, utm_medium, utm_campaign)
    VALUES ((p_assessment->>'user_id')::uuid, p_assessment->>'anonymous_trial_id', 'snbt', p_assessment->'input_data',
            p_assessment->>'utm_source', p_assessment->>'utm_medium', p_assessment->>'utm_campaign')
    RETURNING id INTO v_id;

    INSERT INTO assessment_snbt (assessment_id, konfigurasi_id, versi_konfigurasi, versi_model, tahun_seleksi,
                                 status_peserta, konfigurasi_snapshot)
    VALUES (v_id, (p_snbt->>'konfigurasi_id')::uuid, (p_snbt->>'versi_konfigurasi')::int, p_snbt->>'versi_model',
            (p_snbt->>'tahun_seleksi')::smallint, p_snbt->>'status_peserta', p_snbt->'konfigurasi_snapshot');

    INSERT INTO assessment_snbt_pilihan (assessment_id, urutan, ptn_jurusan_id, nama_universitas, nama_jurusan, jenjang,
        terindikasi_kemenag, penanda_portofolio, rumpun, peminat, daya_tampung, tahun_peminat, tahun_daya_tampung, rasio, kategori,
        skor_diterima_kosong)
    SELECT v_id, x.urutan, x.ptn_jurusan_id, x.nama_universitas, x.nama_jurusan, x.jenjang, x.terindikasi_kemenag,
           x.penanda_portofolio, x.rumpun, x.peminat, x.daya_tampung, x.tahun_peminat, x.tahun_daya_tampung, x.rasio,
           x.kategori, x.skor_diterima_kosong
      FROM jsonb_to_recordset(p_pilihan) AS x(
           urutan SMALLINT, ptn_jurusan_id UUID, nama_universitas TEXT, nama_jurusan TEXT, jenjang TEXT, terindikasi_kemenag BOOLEAN,
           penanda_portofolio TEXT, rumpun TEXT, peminat INT, daya_tampung INT, tahun_peminat SMALLINT,
           tahun_daya_tampung SMALLINT, rasio NUMERIC, kategori TEXT, skor_diterima_kosong BOOLEAN);

    INSERT INTO assessment_snbt_skor (assessment_id, subtes, jenis_sumber, skor)
    SELECT v_id, x.subtes, x.jenis_sumber, x.skor
      FROM jsonb_to_recordset(coalesce(p_skor, '[]'::jsonb)) AS x(subtes TEXT, jenis_sumber TEXT, skor NUMERIC);

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION simpan_assessment_snbt(JSONB, JSONB, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION simpan_assessment_snbt(JSONB, JSONB, JSONB, JSONB) TO service_role;

UPDATE snbt_konfigurasi
   SET disclaimer = 'Kategori persaingan adalah klasifikasi Dimentoring, bukan istilah resmi SNPMB, dan bukan jaminan hasil seleksi. Dihitung dari perbandingan peminat tahun lalu dengan daya tampung pada tahun data yang tertera; skormu tidak ikut dihitung. Cek aturan dan data terbaru di laman resmi SNPMB.',
       aturan = aturan || '{"penjelasan_snbp": "Aturan bahwa lulusan SNBP tidak boleh ikut SNBT berlaku resmi untuk 2026; untuk tahun berikutnya belum diverifikasi."}'::jsonb,
       versi = versi + 1, updated_at = now()
 WHERE disclaimer = 'Keketatan dihitung dari peminat tahun lalu dibanding daya tampung. Ini perkiraan Dimentoring, bukan jaminan hasil seleksi.';

NOTIFY pgrst, 'reload schema';

-- Harapan: is_nullable = NO.
SELECT is_nullable FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'assessment_snbt' AND column_name = 'status_peserta';

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
