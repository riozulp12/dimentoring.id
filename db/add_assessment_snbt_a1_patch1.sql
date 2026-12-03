-- Patch 1 untuk db/add_assessment_snbt_a1.sql: formulir SNBT tinggal pilihan prodi.
-- status_peserta boleh kosong, skor boleh kosong, teks disclaimer dan aturan SNBP diringkas.
-- Tabel assessment_snbt_skor TIDAK diubah (dipakai Tahap 2). Hasil lama tidak disentuh.
--
-- Jalankan SEBELUM deploy kodenya: tanpa patch ini setiap simpan SNBT gagal.
-- Idempotent: aman dijalankan ulang.
--
-- DRY-RUN (SQL Editor, satu kali eksekusi):
--     BEGIN;
--     <isi file ini>
--     <isi file ini SEKALI LAGI>
--     ROLLBACK;
-- Verifikasi: db/add_assessment_snbt_a1_verify.sql. Pembatalan: db/add_assessment_snbt_a1_patch1_rollback.sql.

ALTER TABLE assessment_snbt ALTER COLUMN status_peserta DROP NOT NULL;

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
      FROM jsonb_to_recordset(CASE WHEN jsonb_typeof(p_skor) = 'array' THEN p_skor ELSE '[]'::jsonb END)
           AS x(subtes TEXT, jenis_sumber TEXT, skor NUMERIC);

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION simpan_assessment_snbt(JSONB, JSONB, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION simpan_assessment_snbt(JSONB, JSONB, JSONB, JSONB) TO service_role;

UPDATE snbt_konfigurasi
   SET disclaimer = 'Keketatan dihitung dari peminat tahun lalu dibanding daya tampung. Ini perkiraan Dimentoring, bukan jaminan hasil seleksi.',
       aturan = aturan || '{"penjelasan_snbp": "Lulusan SNBP tidak boleh ikut SNBT (aturan resmi 2026)."}'::jsonb,
       versi = versi + 1, updated_at = now()
 WHERE disclaimer IS DISTINCT FROM 'Keketatan dihitung dari peminat tahun lalu dibanding daya tampung. Ini perkiraan Dimentoring, bukan jaminan hasil seleksi.'
    OR aturan->>'penjelasan_snbp' IS DISTINCT FROM 'Lulusan SNBP tidak boleh ikut SNBT (aturan resmi 2026).';

NOTIFY pgrst, 'reload schema';
