-- Pembatalan db/add_latihan_akses.sql: kembalikan latihan_mulai & latihan_klaim_anon lama, buang tabel
-- dan fungsi akses. PERHATIAN: SEMUA data akses, produk, pengaturan, dan log ikut TERHAPUS, dan sesi
-- 'berbayar' menjadi dihitung sebagai jatah gratis. Kembalikan kode aplikasi lebih dulu.
--
-- Latihan dulu: berakhir ROLLBACK. Setelah yakin, ganti ke COMMIT.

BEGIN;

DROP FUNCTION IF EXISTS latihan_mulai(TEXT, UUID, UUID, INT, INT, JSONB, TEXT);

CREATE OR REPLACE FUNCTION latihan_mulai(
    p_pemilik_tipe TEXT,
    p_pemilik_id UUID,
    p_subtes_id UUID,
    p_jumlah INT DEFAULT 5,
    p_batas_total INT DEFAULT NULL,
    -- {"mudah": a, "sedang": b, "hots": c}; jumlahnya <= p_jumlah. NULL = tanpa aturan kesulitan.
    p_komposisi JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_terpakai INT;
    v_sesi_id UUID;
    v_soal UUID[];
    v_baru INT;
BEGIN
    IF p_pemilik_tipe IS NULL OR p_pemilik_tipe NOT IN ('anon', 'siswa') OR p_pemilik_id IS NULL
       OR p_subtes_id IS NULL OR p_jumlah IS NULL OR p_jumlah NOT BETWEEN 1 AND 50
       OR p_batas_total IS NULL OR p_batas_total < 0 THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF p_komposisi IS NOT NULL THEN
        IF jsonb_typeof(p_komposisi) <> 'object' THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
        IF EXISTS (SELECT 1 FROM jsonb_each(p_komposisi) k
                   WHERE k.key NOT IN ('mudah', 'sedang', 'hots') OR jsonb_typeof(k.value) <> 'number'
                      OR (k.value #>> '{}') !~ '^[0-9]{1,2}$') THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
        IF (SELECT coalesce(sum(k.value::int), 0) FROM jsonb_each_text(p_komposisi) k) > p_jumlah THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:' || p_pemilik_tipe || ':' || p_pemilik_id::text, 0));

    -- Kuota per pemilik, lintas semua subtes (termasuk yang tidak diselesaikan).
    SELECT count(*) INTO v_terpakai FROM latihan_sesi s
    WHERE (s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
       OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id);

    -- (a) lanjutkan sesi berjalan di subtes yang sama: tidak memakai kuota.
    SELECT s.id INTO v_sesi_id FROM latihan_sesi s
    WHERE s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id
      AND s.subtes_id = p_subtes_id AND s.status = 'berjalan'
    ORDER BY s.dibuat_pada DESC, s.id
    LIMIT 1;
    IF FOUND THEN
        RETURN jsonb_build_object('status', 'dilanjutkan', 'sesi_id', v_sesi_id,
                                  'stok_menipis', false, 'terpakai', v_terpakai);
    END IF;

    -- (b) kuota.
    IF v_terpakai >= p_batas_total THEN
        RETURN jsonb_build_object('status', 'kuota_habis', 'terpakai', v_terpakai);
    END IF;

    -- (c) soal terbit; prioritas: belum pernah muncul -> jawaban TERAKHIR salah (atau muncul tanpa
    --     dijawab) -> pernah dijawab benar; acak di tiap kelompok. Per keluarga: revisi soal = soal yang sama.
    WITH riwayat AS (
        SELECT b.keluarga_id,
               (array_agg(j.benar ORDER BY j.dijawab_pada DESC, s.dibuat_pada DESC)
                    FILTER (WHERE j.dijawab_pada IS NOT NULL))[1] AS benar_terakhir
        FROM latihan_sesi s
        JOIN latihan_jawaban j ON j.sesi_id = s.id
        JOIN soal_bank b ON b.id = j.soal_id
        WHERE (s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
           OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id)
        GROUP BY b.keluarga_id
    ), kandidat AS (
        SELECT b.id, b.tingkat_kesulitan, random() AS acak,
               CASE WHEN r.keluarga_id IS NULL THEN 0 WHEN r.benar_terakhir THEN 2 ELSE 1 END AS kelompok
        FROM soal_bank b
        LEFT JOIN riwayat r ON r.keluarga_id = b.keluarga_id
        WHERE b.subtes_id = p_subtes_id AND b.status = 'terpublikasi'
    ), bertingkat AS (
        SELECT k.*, row_number() OVER (PARTITION BY k.tingkat_kesulitan ORDER BY k.kelompok, k.acak) AS ke
        FROM kandidat k
    ), pilih AS (
        -- Jatah komposisi tiap tingkat diisi dulu; sisanya (termasuk kekurangan satu tingkat) dari
        -- tingkat mana pun menurut prioritas. p_komposisi NULL: kunci pertama sama untuk semua soal.
        SELECT t.id, t.kelompok FROM bertingkat t
        ORDER BY coalesce(t.ke <= (p_komposisi->>t.tingkat_kesulitan)::int, false) DESC, t.kelompok, t.acak
        LIMIT p_jumlah
    )
    SELECT array_agg(p.id ORDER BY random()), count(*) FILTER (WHERE p.kelompok = 0)
    INTO v_soal, v_baru
    FROM pilih p;

    IF v_soal IS NULL THEN
        RETURN jsonb_build_object('status', 'soal_belum_tersedia', 'terpakai', v_terpakai);
    END IF;

    -- (d) sesi + baris jawaban.
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal)
    VALUES (p_pemilik_tipe, p_pemilik_id, p_subtes_id, array_length(v_soal, 1))
    RETURNING id INTO v_sesi_id;

    INSERT INTO latihan_jawaban (sesi_id, soal_id, urutan)
    SELECT v_sesi_id, u.soal_id, u.urutan FROM unnest(v_soal) WITH ORDINALITY AS u(soal_id, urutan);

    RETURN jsonb_build_object('status', 'dimulai', 'sesi_id', v_sesi_id,
                              'stok_menipis', v_baru < p_jumlah, 'terpakai', v_terpakai + 1);
END $$;

CREATE OR REPLACE FUNCTION latihan_klaim_anon(p_anon_id UUID, p_user_id UUID, p_batas_total INT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_punya INT;
    v_dipindah INT;
    v_tersisa INT;
BEGIN
    IF p_anon_id IS NULL OR p_user_id IS NULL OR p_batas_total IS NULL OR p_batas_total < 0 THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;

    -- Urutan kunci selalu anon lalu siswa (latihan_mulai hanya mengambil satu kunci).
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:anon:' || p_anon_id::text, 0));
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:siswa:' || p_user_id::text, 0));

    SELECT count(*) INTO v_punya FROM latihan_sesi WHERE pemilik_tipe = 'siswa' AND pemilik_id = p_user_id;

    UPDATE latihan_sesi
    SET pemilik_tipe = 'siswa', pemilik_id = p_user_id, asal_anon_id = p_anon_id
    WHERE id IN (
        SELECT id FROM latihan_sesi
        WHERE pemilik_tipe = 'anon' AND pemilik_id = p_anon_id
        ORDER BY dibuat_pada, id
        LIMIT greatest(p_batas_total - v_punya, 0)
    );
    GET DIAGNOSTICS v_dipindah = ROW_COUNT;

    SELECT count(*) INTO v_tersisa FROM latihan_sesi WHERE pemilik_tipe = 'anon' AND pemilik_id = p_anon_id;

    RETURN jsonb_build_object('status', 'diklaim', 'dipindahkan', v_dipindah,
                              'tersisa', v_tersisa, 'terpakai', v_punya + v_dipindah);
END $$;

REVOKE ALL ON FUNCTION latihan_mulai(TEXT, UUID, UUID, INT, INT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION latihan_mulai(TEXT, UUID, UUID, INT, INT, JSONB) TO service_role;

DROP FUNCTION IF EXISTS latihan_simpan_jumlah_soal(UUID, UUID, INT);
DROP FUNCTION IF EXISTS latihan_simpan_penjualan(UUID, BOOLEAN);
DROP FUNCTION IF EXISTS latihan_beri_akses_bonus_kelas(UUID);
DROP FUNCTION IF EXISTS latihan_cabut_akses(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS latihan_beri_akses_admin(UUID, UUID, UUID, TEXT, TIMESTAMPTZ, TEXT, UUID);
DROP FUNCTION IF EXISTS latihan_simpan_produk(UUID, UUID, JSONB);
DROP FUNCTION IF EXISTS latihan_admin_sah(UUID);
DROP FUNCTION IF EXISTS akses_latihan_aktif(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS latihan_akses_berlaku(UUID);
DROP FUNCTION IF EXISTS latihan_akhir_bonus(UUID);
DROP FUNCTION IF EXISTS latihan_rangkaian(UUID);
DROP FUNCTION IF EXISTS latihan_sambungan(UUID);
DROP FUNCTION IF EXISTS latihan_enrollment_sah(UUID);
DROP FUNCTION IF EXISTS latihan_enrollment_direfund(UUID);
DROP FUNCTION IF EXISTS latihan_bonus_maks_hari();
DROP FUNCTION IF EXISTS latihan_bonus_hari();
DROP FUNCTION IF EXISTS latihan_ambang_sesi();
DROP FUNCTION IF EXISTS latihan_akhir_akses(DATE, INT, TIMESTAMPTZ);

DROP TABLE IF EXISTS log_paket_latihan, pengaturan_latihan_subtes, pengaturan_latihan, latihan_akses,
    paket_latihan_produk;
DROP FUNCTION IF EXISTS paket_latihan_jaga_harga();
DROP FUNCTION IF EXISTS paket_latihan_jaga_tanggal();
ALTER TABLE latihan_sesi DROP COLUMN IF EXISTS sumber_akses;

NOTIFY pgrst, 'reload schema';

ROLLBACK;  -- ganti ke COMMIT setelah verifikasi
