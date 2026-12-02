-- Verifikasi db/add_trigger_anonim_data_latihan.sql.
-- KUERI 1-4 HANYA BACA. KUERI 5 menulis data uji tetapi SELALU dibatalkan (BEGIN ... ROLLBACK).
-- JALANKAN SATU PER SATU: SQL Editor Supabase hanya menampilkan hasil pernyataan TERAKHIR.


-- ---- KUERI 1: fungsi + hak EXECUTE. Harapan: 2 baris, security_definer = true,
--      search_path = {"search_path=public, pg_temp"}, anon = false, authenticated = false;
--      service_role = true untuk latihan_anonimkan_akun, false untuk latihan_anonimkan_saat_akun_dihapus ----
SELECT p.proname,
       p.prosecdef                                               AS security_definer,
       p.proconfig                                               AS search_path,
       has_function_privilege('public', p.oid, 'EXECUTE')        AS public_,
       has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  AS service_role
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('latihan_anonimkan_akun', 'latihan_anonimkan_saat_akun_dihapus')
ORDER BY p.proname;


-- ---- KUERI 2: trigger. Harapan: 1 baris, tabel = users, tgenabled = O, BEFORE (tipe & 2 = 2), DELETE (tipe & 8 = 8),
--      FOR EACH ROW (tipe & 1 = 1) ----
SELECT tgname, tgrelid::regclass AS tabel, tgenabled, (tgtype & 1) = 1 AS tiap_baris,
       (tgtype & 2) = 2 AS before_, (tgtype & 8) = 8 AS delete_
FROM pg_trigger WHERE tgname = 'trg_latihan_anonimkan_akun' AND NOT tgisinternal;


-- ---- KUERI 3: CHECK. Harapan: definisi memuat 'dihapus' ----
SELECT conname, pg_get_constraintdef(oid) AS definisi
FROM pg_constraint WHERE conrelid = 'public.latihan_sesi'::regclass AND conname = 'latihan_sesi_isi_valid';


-- ---- KUERI 4: data nyata. Harapan sesudah instalasi pertama: dihapus = 0.
--      Baris 'dihapus' TIDAK boleh punya asal_anon_id (kolom terakhir harus 0) ----
SELECT count(*) FILTER (WHERE pemilik_tipe = 'dihapus')                          AS dihapus,
       count(*) FILTER (WHERE pemilik_tipe = 'dihapus' AND asal_anon_id IS NOT NULL) AS dihapus_masih_berpengenal
FROM latihan_sesi;


-- ---- KUERI 5: UJI TRANSAKSI (dibatalkan). Jalankan SELURUH blok ini sekaligus.
--      Harapan: NOTICE "ANONIM LATIHAN VERIFY: SEMUA LULUS" lalu ROLLBACK; tidak ada data uji yang tersisa.
--      Akun A (dihapus) punya 1 sesi siswa hasil klaim dari browser anonim X + 1 sisa sesi anonim X + 1 sesi siswa;
--      akun B (tidak dihapus) punya 1 sesi siswa. Setelah A dihapus: sesi A tetap ada tanpa pengenal ke A atau X,
--      sesi B tidak berubah, kuota B tidak berubah, dan A tidak lagi punya kuota terpakai. ----
BEGIN;
DO $$
DECLARE
    v_subtes UUID;
    v_subtes_kosong UUID;
    v_a UUID;
    v_b UUID;
    v_x UUID := gen_random_uuid();
    v_sesi_a1 UUID;
    v_sesi_a2 UUID;
    v_sesi_x UUID;
    v_sesi_b UUID;
    v_pemilik_b_sebelum UUID;
    n INT;
    r JSONB;
BEGIN
    INSERT INTO subtes (nama, kategori) VALUES ('VERIFY anonim latihan', 'tps') RETURNING id INTO v_subtes;
    INSERT INTO subtes (nama, kategori) VALUES ('VERIFY anonim latihan kosong', 'tps') RETURNING id INTO v_subtes_kosong;
    INSERT INTO users (nama, email, no_wa, password_hash)
    VALUES ('VERIFY akun A', 'verify-a-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', NULL, 'x')
    RETURNING id INTO v_a;
    INSERT INTO users (nama, email, no_wa, password_hash)
    VALUES ('VERIFY akun B', 'verify-b-' || replace(gen_random_uuid()::text, '-', '') || '@example.invalid', NULL, 'x')
    RETURNING id INTO v_b;

    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, asal_anon_id, subtes_id, jumlah_soal)
    VALUES ('siswa', v_a, v_x, v_subtes, 5) RETURNING id INTO v_sesi_a1;
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal)
    VALUES ('siswa', v_a, v_subtes, 5) RETURNING id INTO v_sesi_a2;
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal)
    VALUES ('anon', v_x, v_subtes, 5) RETURNING id INTO v_sesi_x;           -- sisa anonim yang tidak ikut diklaim
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal)
    VALUES ('siswa', v_b, v_subtes, 5) RETURNING id INTO v_sesi_b;
    v_pemilik_b_sebelum := v_b;

    INSERT INTO latihan_laju (kunci, jumlah, berakhir_pada) VALUES
        ('latihan-mulai:siswa:' || v_a, 1, now() + interval '1 hour'),
        ('ganti-password:akun:' || v_a, 1, now() + interval '1 hour'),
        ('latihan-mulai:anon:' || v_x, 1, now() + interval '1 hour'),
        ('latihan-mulai:siswa:' || v_b, 1, now() + interval '1 hour');

    DELETE FROM users WHERE id = v_a;

    -- 1. Sesi A tetap ada, tanpa pengenal.
    SELECT count(*) INTO n FROM latihan_sesi WHERE id IN (v_sesi_a1, v_sesi_a2, v_sesi_x);
    IF n <> 3 THEN RAISE EXCEPTION 'GAGAL: sesi A harus tetap ada (ada %, harap 3)', n; END IF;
    SELECT count(*) INTO n FROM latihan_sesi
    WHERE id IN (v_sesi_a1, v_sesi_a2, v_sesi_x) AND pemilik_tipe = 'dihapus' AND asal_anon_id IS NULL
      AND pemilik_id NOT IN (v_a, v_x);
    IF n <> 3 THEN RAISE EXCEPTION 'GAGAL: sesi A belum anonim penuh (anonim %, harap 3)', n; END IF;
    SELECT count(DISTINCT pemilik_id) INTO n FROM latihan_sesi WHERE id IN (v_sesi_a1, v_sesi_a2, v_sesi_x);
    IF n <> 3 THEN RAISE EXCEPTION 'GAGAL: pemilik_id anonim harus berbeda per baris (berbeda %, harap 3)', n; END IF;
    SELECT count(*) INTO n FROM latihan_sesi WHERE pemilik_id IN (v_a, v_x) OR asal_anon_id IN (v_a, v_x);
    IF n <> 0 THEN RAISE EXCEPTION 'GAGAL: masih ada % baris yang menunjuk akun A / browser X', n; END IF;

    -- 2. Baris laju A & X hilang, milik B tetap.
    SELECT count(*) INTO n FROM latihan_laju WHERE kunci LIKE '%' || v_a::text OR kunci LIKE '%' || v_x::text;
    IF n <> 0 THEN RAISE EXCEPTION 'GAGAL: % baris latihan_laju masih memuat id A / X', n; END IF;
    SELECT count(*) INTO n FROM latihan_laju WHERE kunci = 'latihan-mulai:siswa:' || v_b;
    IF n <> 1 THEN RAISE EXCEPTION 'GAGAL: baris laju milik B tersentuh'; END IF;

    -- 3. Akun B tidak tersentuh.
    SELECT count(*) INTO n FROM latihan_sesi
    WHERE id = v_sesi_b AND pemilik_tipe = 'siswa' AND pemilik_id = v_pemilik_b_sebelum AND asal_anon_id IS NULL;
    IF n <> 1 THEN RAISE EXCEPTION 'GAGAL: sesi B berubah'; END IF;

    -- 4. Kuota: B tetap terpakai 1 (batas 1 -> kuota_habis), A / X tidak punya kuota terpakai
    --    (subtes tanpa soal -> soal_belum_tersedia, BUKAN kuota_habis).
    r := latihan_mulai('siswa', v_b, v_subtes_kosong, 5, 1);
    IF r->>'status' <> 'kuota_habis' OR (r->>'terpakai')::INT <> 1 THEN
        RAISE EXCEPTION 'GAGAL: kuota B berubah: %', r;
    END IF;
    r := latihan_mulai('siswa', v_a, v_subtes_kosong, 5, 1);
    IF r->>'status' <> 'soal_belum_tersedia' OR (r->>'terpakai')::INT <> 0 THEN
        RAISE EXCEPTION 'GAGAL: baris dianonimkan masih dihitung pada kuota A: %', r;
    END IF;
    r := latihan_mulai('anon', v_x, v_subtes_kosong, 5, 1);
    IF r->>'status' <> 'soal_belum_tersedia' OR (r->>'terpakai')::INT <> 0 THEN
        RAISE EXCEPTION 'GAGAL: baris dianonimkan masih dihitung pada kuota anonim X: %', r;
    END IF;

    -- 5. Panggilan ulang aman (idempotent) dan latihan_mulai menolak tipe 'dihapus'.
    IF latihan_anonimkan_akun(v_a) <> 0 THEN RAISE EXCEPTION 'GAGAL: panggilan ulang harus 0'; END IF;
    r := latihan_mulai('dihapus', gen_random_uuid(), v_subtes_kosong, 5, 1);
    IF r->>'status' <> 'input_tidak_valid' THEN RAISE EXCEPTION 'GAGAL: tipe dihapus harus ditolak: %', r; END IF;

    RAISE NOTICE 'ANONIM LATIHAN VERIFY: SEMUA LULUS';
END $$;
ROLLBACK;
