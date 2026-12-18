-- Skenario uji DRY-RUN untuk db/rename_subtes_literasi.sql. Boleh dijalankan SEBELUM migrasinya: pernyataan
-- yang sama dijalankan pada data tiruan di dalam sub-transaksi yang SELALU dibatalkan (RAISE SIDR2),
-- jadi tidak ada data yang berubah.
-- Harapan: NOTICE "RENAME SUBTES LITERASI DRY-RUN: LULUS".

DO $uji$
DECLARE
    v_subtes UUID;
    v_inggris UUID;
    v_produk UUID;
    v_kelas UUID;
    v_nama TEXT;
BEGIN
  BEGIN
    INSERT INTO subtes (nama, kategori) VALUES ('Literasi dalam Bahasa Indonesia', 'literasi') RETURNING id INTO v_subtes;
    INSERT INTO subtes (nama, kategori) VALUES ('Literasi dalam Bahasa Inggris', 'literasi') RETURNING id INTO v_inggris;
    INSERT INTO paket_latihan_produk (nama, cakupan) VALUES ('DRYRUN Literasi Bahasa Indonesia HOTS', 'semua') RETURNING id INTO v_produk;
    INSERT INTO kelas (nama, program_kategori, tingkat_kelas, kapasitas, jumlah_sesi)
    VALUES ('DRYRUN Literasi dalam Bahasa Indonesia', (enum_range(NULL::kelas_program))[1], (enum_range(NULL::tingkat_kelas))[1], 5, 1)
    RETURNING id INTO v_kelas;

    -- ==== pernyataan migrasi ====
    -- 1. Tabel master subtes (id tidak berubah, semua relasi tetap).
    UPDATE subtes SET nama = 'Literasi Ilmu Pengetahuan'
     WHERE nama IN ('Literasi dalam Bahasa Indonesia', 'Literasi Bahasa Indonesia');

    -- 2. Nama produk Paket Latihan: hanya bagian nama subtesnya. Produk aktif yang tanggal aksesnya sudah lewat
    --    dilewati (trigger jaga tanggal menolak update-nya); verify akan menampilkannya.
    UPDATE paket_latihan_produk
       SET nama = replace(replace(nama, 'Literasi dalam Bahasa Indonesia', 'Literasi Ilmu Pengetahuan'), 'Literasi Bahasa Indonesia', 'Literasi Ilmu Pengetahuan')
     WHERE (nama LIKE '%Literasi dalam Bahasa Indonesia%' OR nama LIKE '%Literasi Bahasa Indonesia%')
       AND NOT (aktif AND berlaku_sampai IS NOT NULL AND berlaku_sampai < (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date);

    -- 3. Nama Kelas (produk kelas).
    UPDATE kelas
       SET nama = replace(replace(nama, 'Literasi dalam Bahasa Indonesia', 'Literasi Ilmu Pengetahuan'), 'Literasi Bahasa Indonesia', 'Literasi Ilmu Pengetahuan')
     WHERE nama LIKE '%Literasi dalam Bahasa Indonesia%' OR nama LIKE '%Literasi Bahasa Indonesia%';

    -- 4. Nama subtes di konfigurasi Assessment SNBT (kode "lbi" tidak berubah).
    UPDATE snbt_konfigurasi
       SET subtes = (
             SELECT jsonb_agg(
                      CASE WHEN x.e->>'kode' = 'lbi' AND x.e->>'nama' IN ('Literasi dalam Bahasa Indonesia', 'Literasi Bahasa Indonesia')
                           THEN jsonb_set(x.e, '{nama}', to_jsonb('Literasi Ilmu Pengetahuan'::text))
                           ELSE x.e END
                      ORDER BY x.urut)
               FROM jsonb_array_elements(snbt_konfigurasi.subtes) WITH ORDINALITY AS x(e, urut))
     WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(snbt_konfigurasi.subtes) y(e)
                    WHERE y.e->>'kode' = 'lbi' AND y.e->>'nama' IN ('Literasi dalam Bahasa Indonesia', 'Literasi Bahasa Indonesia'));
    -- ==== akhir pernyataan migrasi ====

    SELECT nama INTO v_nama FROM subtes WHERE id = v_subtes;
    IF v_nama <> 'Literasi Ilmu Pengetahuan' THEN RAISE EXCEPTION 'DRY-RUN GAGAL: subtes = %', v_nama; END IF;
    SELECT nama INTO v_nama FROM subtes WHERE id = v_inggris;
    IF v_nama <> 'Literasi dalam Bahasa Inggris' THEN RAISE EXCEPTION 'DRY-RUN GAGAL: Inggris ikut berubah = %', v_nama; END IF;
    SELECT nama INTO v_nama FROM paket_latihan_produk WHERE id = v_produk;
    IF v_nama <> 'DRYRUN Literasi Ilmu Pengetahuan HOTS' THEN RAISE EXCEPTION 'DRY-RUN GAGAL: produk = %', v_nama; END IF;
    SELECT nama INTO v_nama FROM kelas WHERE id = v_kelas;
    IF v_nama <> 'DRYRUN Literasi Ilmu Pengetahuan' THEN RAISE EXCEPTION 'DRY-RUN GAGAL: kelas = %', v_nama; END IF;
    IF EXISTS (SELECT 1 FROM snbt_konfigurasi k, jsonb_array_elements(k.subtes) x(e)
                WHERE x.e->>'kode' = 'lbi' AND x.e->>'nama' <> 'Literasi Ilmu Pengetahuan') THEN
        RAISE EXCEPTION 'DRY-RUN GAGAL: konfigurasi SNBT masih bernama lama';
    END IF;

    RAISE NOTICE 'RENAME SUBTES LITERASI DRY-RUN: LULUS';
    RAISE EXCEPTION USING ERRCODE = 'SIDR2';
  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;
  END;
END $uji$;
