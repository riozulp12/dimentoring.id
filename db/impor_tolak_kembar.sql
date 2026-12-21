-- Cegah soal kembar saat impor. ADITIF dan idempotent (Preview & Production satu database): kolom baru nullable,
-- data lama tidak disentuh, studio_soal_impor_admin TIDAK diubah (kode lama tetap jalan).
-- Syarat: db/add_impor_soal.sql & db/add_soal_media.sql. JALANKAN SEBELUM kode impor baru dipakai.
-- Tanpa BEGIN/COMMIT. Uji: db/test_impor_tolak_kembar_DRYRUN.sql · Cek: db/impor_tolak_kembar_verify.sql

-- Hash SHA-256 byte berkas (batch lama NULL). Sengaja TIDAK unik: berkas boleh diimpor lagi bila semua soal
-- batch lamanya sudah dibuang/diarsipkan.
ALTER TABLE soal_impor_batch ADD COLUMN IF NOT EXISTS sidik_berkas TEXT;
DROP INDEX IF EXISTS idx_soal_impor_batch_sidik_berkas;
CREATE INDEX idx_soal_impor_batch_sidik_berkas
    ON soal_impor_batch(sidik_berkas) WHERE sidik_berkas IS NOT NULL;

-- Sidik soal SAAT DIIMPOR (catatan). Tidak unik: draf bisa disunting; pemeriksaan kembar selalu menghitung ulang
-- dari isi soal terkini (lib/admin/soalKembar.ts).
ALTER TABLE soal_bank ADD COLUMN IF NOT EXISTS sidik_impor TEXT;

-- Impor berkunci: satu per satu, menolak berkas yang soalnya masih ada di bank, dan menolak bila ada batch baru sejak
-- server memeriksa bank (server lalu memeriksa ulang). Status tambahan: berkas_sudah | bank_berubah.
CREATE OR REPLACE FUNCTION studio_soal_impor_unik(p_admin_id UUID, p_batch JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_sidik TEXT := p_batch->>'sidik_berkas';
    v_lama RECORD;
    v_hasil JSONB;
BEGIN
    IF p_admin_id IS NULL OR v_sidik IS NULL OR v_sidik !~ '^[0-9a-f]{64}$'
       OR jsonb_typeof(p_batch->'jumlah_batch_dilihat') IS DISTINCT FROM 'number' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;

    -- Kunci per berkas, lalu kunci umum (kembar per soal antar berkas berbeda). Urutannya selalu sama.
    PERFORM pg_advisory_xact_lock(hashtextextended('studio_soal:impor_berkas:' || v_sidik, 0));
    PERFORM pg_advisory_xact_lock(hashtextextended('studio_soal:impor_unik', 0));

    -- Berkas kembar hanya bila batch lamanya masih punya soal yang tidak diarsipkan (yang dibuang sudah terhapus).
    SELECT b.dibuat_pada, u.nama INTO v_lama
    FROM soal_impor_batch b JOIN users u ON u.id = b.admin_id
    WHERE b.sidik_berkas = v_sidik
      AND EXISTS (SELECT 1 FROM soal_bank s WHERE s.impor_batch_id = b.id AND s.status <> 'diarsipkan')
    ORDER BY b.dibuat_pada DESC
    LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('status', 'berkas_sudah', 'dibuat_pada', v_lama.dibuat_pada, 'nama', v_lama.nama);
    END IF;
    IF (SELECT count(*) FROM soal_impor_batch) <> (p_batch->>'jumlah_batch_dilihat')::int THEN
        RETURN jsonb_build_object('status', 'bank_berubah');
    END IF;

    v_hasil := studio_soal_impor_admin(p_admin_id, p_batch);
    IF v_hasil->>'status' IS DISTINCT FROM 'disimpan' THEN
        RETURN v_hasil;
    END IF;

    UPDATE soal_impor_batch SET sidik_berkas = v_sidik WHERE id = (v_hasil->>'batch_id')::uuid;
    -- Baris dicocokkan lewat semua unsur sidik, jadi baris yang cocok pasti bersidik sama.
    PERFORM set_config('studio_soal.impor', 'on', true);
    UPDATE soal_bank b SET sidik_impor = e.nilai->>'sidik'
    FROM jsonb_array_elements(p_batch->'soal') AS e(nilai)
    WHERE b.impor_batch_id = (v_hasil->>'batch_id')::uuid
      AND b.tipe = e.nilai->>'tipe'
      AND b.redaksi = coalesce(e.nilai->>'redaksi', '')
      AND b.konten = e.nilai->'konten'
      AND (SELECT s.konten FROM soal_stimulus s WHERE s.id = b.stimulus_id) IS NOT DISTINCT FROM
          (SELECT t->'konten' FROM jsonb_array_elements(coalesce(p_batch->'stimulus', '[]'::jsonb)) AS t
           WHERE t->>'kode' = e.nilai->>'stimulus_kode' LIMIT 1);
    PERFORM set_config('studio_soal.impor', 'off', true);

    RETURN v_hasil;
END $$;

REVOKE ALL ON FUNCTION studio_soal_impor_unik(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION studio_soal_impor_unik(UUID, JSONB) TO service_role;
