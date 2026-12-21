-- Skenario uji DRY-RUN untuk db/impor_tolak_kembar.sql.
--
-- CARA: tempel file ini UTUH ke Supabase SQL Editor, jalankan SEKALI. "Success. No rows returned" = LULUS.
--       Galat "DRY-RUN GAGAL: ..." = tidak lulus (tidak ada yang berubah).
--
-- Berdiri sendiri: kolom, indeks, fungsi (salinan persis dari migrasi), dan akun/soal tiruan dibuat di dalam satu
-- sub-transaksi yang SELALU dibatalkan lewat SIDR2. Syarat: db/add_impor_soal.sql & db/add_soal_media.sql, subtes
-- 'Penalaran Umum'. ALTER TABLE mengunci soal_bank sebentar selama skrip berjalan.
--
-- Catatan: SQL Editor satu koneksi, jadi dua impor yang benar-benar paralel tidak bisa diuji di sini; yang diuji
-- penanda basi (bank_berubah).

CREATE OR REPLACE FUNCTION pg_temp.ik_cek(p_dapat TEXT, p_harap TEXT, p_pesan TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF p_dapat IS DISTINCT FROM p_harap THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: % — diharapkan %, dapat %', p_pesan, p_harap, coalesce(p_dapat, '<NULL>');
    END IF;
END $$;

-- Data asli tidak boleh ikut menentukan hasil: hash berkas yang sudah tersimpan dikosongkan (ikut dibatalkan).
CREATE OR REPLACE FUNCTION pg_temp.ik_netral() RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    UPDATE soal_impor_batch SET sidik_berkas = NULL WHERE sidik_berkas IS NOT NULL;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.ik_batch(p_subtes UUID, p_berkas TEXT) RETURNS JSONB LANGUAGE sql AS $$
    SELECT jsonb_build_object(
        'nama_berkas', 'dryrun.csv', 'sidik_berkas', p_berkas,
        'jumlah_batch_dilihat', (SELECT count(*) FROM soal_impor_batch), 'stimulus', '[]'::jsonb,
        'soal', jsonb_build_array(jsonb_build_object(
            'subtes_id', p_subtes, 'tipe', 'pilihan_ganda', 'redaksi', 'DRYRUN kembar?',
            'konten', '{"v":1,"opsi":[{"label":"A","teks":"1"},{"label":"B","teks":"2"},{"label":"C","teks":"3"},{"label":"D","teks":"4"},{"label":"E","teks":"5"}]}'::jsonb,
            'kunci', '{"v":1,"opsi":"C"}'::jsonb, 'pembahasan', 'Sudah dibahas lengkap.',
            'sumber_rujukan', 'Buatan sendiri', 'tingkat_kesulitan', 'sedang', 'sidik', repeat('e', 64))));
$$;

DO $dryrun$
DECLARE
    adm UUID; pu UUID; r JSONB; basi JSONB; batch UUID;
BEGIN
  BEGIN  -- pembungkus: semua di bawah ini dibatalkan
    IF to_regprocedure('public.studio_soal_impor_admin(uuid,jsonb)') IS NULL THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: jalankan db/add_impor_soal.sql & db/add_soal_media.sql dulu.';
    END IF;

    -- ============ definisi yang diuji (salinan db/impor_tolak_kembar.sql) ============
ALTER TABLE soal_impor_batch ADD COLUMN IF NOT EXISTS sidik_berkas TEXT;
DROP INDEX IF EXISTS idx_soal_impor_batch_sidik_berkas;
CREATE INDEX idx_soal_impor_batch_sidik_berkas
    ON soal_impor_batch(sidik_berkas) WHERE sidik_berkas IS NOT NULL;

-- Sidik soal SAAT DIIMPOR (catatan). Tidak unik: draf bisa disunting; pemeriksaan kembar selalu menghitung ulang
-- dari isi soal terkini (lib/admin/soalKembar.ts).
ALTER TABLE soal_bank ADD COLUMN IF NOT EXISTS sidik_impor TEXT;

    EXECUTE $ddl$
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
    $ddl$;

    PERFORM pg_temp.ik_netral();
    SELECT id INTO pu FROM subtes WHERE nama = 'Penalaran Umum' AND kategori = 'tps';
    INSERT INTO users (nama, email, password_hash)
    VALUES ('DRYRUN kembar', 'dryrun-kembar-' || gen_random_uuid() || '@example.invalid', 'x') RETURNING id INTO adm;
    INSERT INTO user_roles (user_id, role_type, status) VALUES (adm, 'admin', 'active');

    basi := pg_temp.ik_batch(pu, repeat('b', 64));
    r := studio_soal_impor_unik(adm, pg_temp.ik_batch(pu, repeat('a', 64)));
    PERFORM pg_temp.ik_cek(r->>'status', 'disimpan', 'impor pertama');
    batch := (r->>'batch_id')::uuid;
    PERFORM pg_temp.ik_cek((SELECT sidik_berkas FROM soal_impor_batch WHERE id = batch), repeat('a', 64), 'hash berkas tersimpan');
    PERFORM pg_temp.ik_cek((SELECT sidik_impor FROM soal_bank WHERE impor_batch_id = batch), repeat('e', 64), 'sidik soal tersimpan');

    r := studio_soal_impor_unik(adm, pg_temp.ik_batch(pu, repeat('a', 64)));
    PERFORM pg_temp.ik_cek(r->>'status', 'berkas_sudah', 'berkas yang sama ditolak');
    PERFORM pg_temp.ik_cek(r->>'nama', 'DRYRUN kembar', 'nama pengimpor');
    PERFORM pg_temp.ik_cek(studio_soal_impor_unik(adm, basi)->>'status', 'bank_berubah', 'penanda basi ditolak');
    PERFORM pg_temp.ik_cek(studio_soal_impor_unik(adm, pg_temp.ik_batch(pu, 'x'))->>'status', 'input_tidak_valid', 'hash rusak');
    PERFORM pg_temp.ik_cek((SELECT count(*)::text FROM soal_bank WHERE penulis_id = adm), '1', 'penolakan tidak menulis soal');

    -- Semua soal batch dibuang: berkas yang sama boleh masuk lagi, lalu ditolak lagi.
    PERFORM pg_temp.ik_cek(studio_soal_admin_hapus_batch_draf(adm, batch)->>'status', 'dihapus', 'buang draf batch');
    r := studio_soal_impor_unik(adm, pg_temp.ik_batch(pu, repeat('a', 64)));
    PERFORM pg_temp.ik_cek(r->>'status', 'disimpan', 'impor ulang sesudah dibuang');
    PERFORM pg_temp.ik_cek(studio_soal_impor_unik(adm, pg_temp.ik_batch(pu, repeat('a', 64)))->>'status', 'berkas_sudah', 'batch baru hidup');

    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN
    RAISE NOTICE 'IMPOR TOLAK KEMBAR DRY-RUN: SEMUA SKENARIO LULUS';
  END;
END $dryrun$;
