-- Migration: Assessment SNBT tahap 1 (A1) — perkiraan tingkat persaingan per pilihan
-- prodi (PRD 7.4, Bagian 13). Additive: 4 tabel baru, 1 RPC, perluasan leads_sumber_valid,
-- 2 baris konfigurasi (2026 resmi tidak aktif, 2027 belum diumumkan dan aktif).
--
-- Urutan: jalankan SETELAH add_leads.sql, SEBELUM deploy kodenya. Tanpa baris
-- konfigurasi aktif, tab SNBT tetap "Segera Hadir".
-- Idempotent: aman dijalankan ulang (baris konfigurasi yang sudah ada tidak ditimpa).
-- TIDAK menyentuh pembayaran.
--
-- DRY-RUN (SQL Editor, satu kali eksekusi):
--     BEGIN;
--     <isi file ini>
--     <isi file ini SEKALI LAGI>
--     ROLLBACK;
-- Verifikasi sesudah jalan sungguhan: db/add_assessment_snbt_a1_verify.sql.
-- Pembatalan: db/add_assessment_snbt_a1_rollback.sql.
--
-- Halaman hasil menyebut kategori "dibanding seluruh prodi SNBT (persentil rasio)": kalau
-- batas diubah, ambil dari persentil (kueri 8 di file verify).
--
-- AMBANG KATEGORI: di-seed dari kuartil dan BELUM DISETUJUI Rio, jadi kategori belum
-- tampil. Menyetujui (jalankan sendiri bila setuju; angka batas boleh diubah di sini):
--     UPDATE snbt_konfigurasi
--        SET ambang = ambang || '{"disetujui": true, "catatan": "Disetujui Rio"}'::jsonb,
--            versi = versi + 1, updated_at = now()
--      WHERE aktif;

-- Versi awal file ini (commit 3752031) memakai kolom lain, dan IF NOT EXISTS tidak akan mengubahnya.
DO $$
BEGIN
    IF to_regclass('public.assessment_snbt') IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'assessment_snbt' AND column_name = 'sedang_snbp'
    ) THEN
        RAISE EXCEPTION 'Versi lama tabel SNBT terpasang: jalankan db/add_assessment_snbt_a1_rollback.sql lebih dulu.';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS snbt_konfigurasi (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tahun_seleksi SMALLINT NOT NULL,
    versi INT NOT NULL DEFAULT 1,
    aktif BOOLEAN NOT NULL DEFAULT false,
    status_kebijakan TEXT NOT NULL CHECK (status_kebijakan IN ('resmi', 'dugaan', 'belum_diumumkan')),
    diverifikasi_pada DATE,                        -- NULL = belum dicatat
    aturan_dari_tahun SMALLINT NOT NULL,           -- tahun asal aturan yang dipakai
    jadwal JSONB NOT NULL DEFAULT '{}'::jsonb,     -- tanggal NULL = belum tersedia
    maks_pilihan SMALLINT NOT NULL CHECK (maks_pilihan BETWEEN 1 AND 4),
    komposisi JSONB NOT NULL CHECK (jsonb_typeof(komposisi) = 'array'),
    subtes JSONB NOT NULL CHECK (jsonb_typeof(subtes) = 'array'),
    skor_min NUMERIC(7,2) NOT NULL,
    skor_maks NUMERIC(7,2) NOT NULL,
    aturan JSONB NOT NULL,                         -- teks aturan, KIP, pola jenis PTN & portofolio
    disclaimer TEXT NOT NULL,
    snapshot_data JSONB NOT NULL,                  -- asal & tahun data peminat/daya tampung
    ambang JSONB NOT NULL,                         -- {disetujui, catatan, batas:[rendah, sedang, tinggi]}
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT snbt_konfigurasi_tahun_versi_unik UNIQUE (tahun_seleksi, versi),
    CONSTRAINT snbt_konfigurasi_skor_valid CHECK (skor_min >= 0 AND skor_maks > skor_min)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_snbt_konfigurasi_satu_aktif ON snbt_konfigurasi (aktif) WHERE aktif;

-- Pelengkap 1:1 baris assessments berjalur 'snbt' (nilai_akhir di sana tetap NULL).
CREATE TABLE IF NOT EXISTS assessment_snbt (
    assessment_id UUID PRIMARY KEY REFERENCES assessments(id) ON DELETE CASCADE,
    konfigurasi_id UUID NOT NULL REFERENCES snbt_konfigurasi(id),
    versi_konfigurasi INT NOT NULL,
    versi_model TEXT NOT NULL,
    tahun_seleksi SMALLINT NOT NULL,
    status_peserta TEXT NOT NULL CHECK (status_peserta IN ('siswa_akhir', 'lulusan_3_tahun', 'di_luar')),
    pernah_snbp BOOLEAN NOT NULL,
    sedang_snbp BOOLEAN NOT NULL,
    daftar_kip BOOLEAN NOT NULL,
    konfigurasi_snapshot JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS assessment_snbt_pilihan (
    assessment_id UUID NOT NULL REFERENCES assessment_snbt(assessment_id) ON DELETE CASCADE,
    urutan SMALLINT NOT NULL CHECK (urutan BETWEEN 1 AND 4),
    ptn_jurusan_id UUID NOT NULL REFERENCES ptn_jurusan(id),
    nama_universitas VARCHAR(255) NOT NULL,
    nama_jurusan VARCHAR(255) NOT NULL,
    jenjang VARCHAR(10) NOT NULL,
    terindikasi_kemenag BOOLEAN NOT NULL,          -- dari pola nama; hanya untuk peringatan KIP
    penanda_portofolio TEXT CHECK (penanda_portofolio IN ('seni', 'olahraga')),
    rumpun TEXT,
    peminat INT CHECK (peminat > 0),                -- NULL = data belum tersedia
    daya_tampung INT CHECK (daya_tampung > 0),
    tahun_peminat SMALLINT NOT NULL,
    tahun_daya_tampung SMALLINT NOT NULL,
    rasio NUMERIC(10,2),
    kategori TEXT CHECK (kategori IN ('rendah', 'sedang', 'tinggi', 'sangat_tinggi')),
    skor_diterima_kosong BOOLEAN NOT NULL,
    PRIMARY KEY (assessment_id, urutan),
    CONSTRAINT assessment_snbt_pilihan_prodi_unik UNIQUE (assessment_id, ptn_jurusan_id),
    CONSTRAINT assessment_snbt_pilihan_data_valid CHECK (
        (rasio IS NULL OR (peminat IS NOT NULL AND daya_tampung IS NOT NULL))
        AND (kategori IS NULL OR rasio IS NOT NULL)
    )
);

-- Skor opsional; jenis sumber bagian dari kunci supaya tidak tercampur.
CREATE TABLE IF NOT EXISTS assessment_snbt_skor (
    assessment_id UUID NOT NULL REFERENCES assessment_snbt(assessment_id) ON DELETE CASCADE,
    subtes TEXT NOT NULL,
    jenis_sumber TEXT NOT NULL CHECK (jenis_sumber IN ('utbk_resmi', 'tryout', 'target')),
    skor NUMERIC(7,2) NOT NULL CHECK (skor >= 0),
    PRIMARY KEY (assessment_id, subtes, jenis_sumber)
);

ALTER TABLE snbt_konfigurasi ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_snbt ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_snbt_pilihan ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_snbt_skor ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON snbt_konfigurasi, assessment_snbt, assessment_snbt_pilihan, assessment_snbt_skor FROM PUBLIC, anon, authenticated;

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
                                 status_peserta, pernah_snbp, sedang_snbp, daftar_kip, konfigurasi_snapshot)
    VALUES (v_id, (p_snbt->>'konfigurasi_id')::uuid, (p_snbt->>'versi_konfigurasi')::int, p_snbt->>'versi_model',
            (p_snbt->>'tahun_seleksi')::smallint, p_snbt->>'status_peserta', (p_snbt->>'pernah_snbp')::boolean,
            (p_snbt->>'sedang_snbp')::boolean,
            (p_snbt->>'daftar_kip')::boolean, p_snbt->'konfigurasi_snapshot');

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

ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_sumber_valid;
ALTER TABLE leads ADD CONSTRAINT leads_sumber_valid CHECK (sumber IN ('assessment_snbp', 'assessment_snbt'));

-- ---- Seed 2026 (aturan resmi, tidak aktif) -------------------------------
INSERT INTO snbt_konfigurasi (tahun_seleksi, versi, aktif, status_kebijakan, diverifikasi_pada, aturan_dari_tahun,
    jadwal, maks_pilihan, komposisi, subtes, skor_min, skor_maks, aturan, disclaimer,
    snapshot_data, ambang)
SELECT 2026, 1, false, 'resmi', NULL, 2026,
    '{"pendaftaran_utbk_buka": null, "pendaftaran_utbk_tutup": null, "utbk_mulai": null, "utbk_selesai": null, "pengumuman": null}'::jsonb,
    4,
    $j$[
      {"jumlah": 1, "bebas": true},
      {"jumlah": 2, "bebas": true},
      {"jumlah": 3, "sarjana": 2, "vokasi": 1, "min_d3": 0},
      {"jumlah": 3, "sarjana": 1, "vokasi": 2, "min_d3": 0},
      {"jumlah": 3, "sarjana": 0, "vokasi": 3, "min_d3": 1},
      {"jumlah": 4, "sarjana": 2, "vokasi": 2, "min_d3": 1},
      {"jumlah": 4, "sarjana": 1, "vokasi": 3, "min_d3": 1}
    ]$j$::jsonb,
    $j$[
      {"kode": "pu",  "nama": "Penalaran Umum", "urutan": 1},
      {"kode": "ppu", "nama": "Pengetahuan dan Pemahaman Umum", "urutan": 2},
      {"kode": "pbm", "nama": "Pemahaman Bacaan dan Menulis", "urutan": 3},
      {"kode": "pk",  "nama": "Pengetahuan Kuantitatif", "urutan": 4},
      {"kode": "lbi", "nama": "Literasi Bahasa Indonesia", "urutan": 5},
      {"kode": "lbe", "nama": "Literasi Bahasa Inggris", "urutan": 6},
      {"kode": "pm",  "nama": "Penalaran Matematika", "urutan": 7}
    ]$j$::jsonb,
    -- Skala resmi tidak dipublikasikan (maksimum 2025 tercatat 819,85): batas sengaja longgar.
    0, 1000,
    $j${
      "info_pendaftaran": "Pada SNBT 2026, kamu memilih prodi di awal, saat mendaftar UTBK, sebelum tes dan sebelum skor diketahui. Pilihan terkunci setelah \"simpan permanen\".",
      "penjelasan_snbp": "Aturan bahwa lulusan SNBP tidak boleh ikut SNBT berlaku resmi untuk 2026; untuk tahun berikutnya belum diverifikasi.",
      "syarat_peserta": "SNBT diikuti siswa tahun terakhir atau lulusan paling lama 3 tahun terakhir.",
      "kip": {"pesan": "Pendaftar KIP Kuliah tidak boleh memilih PTN atau prodi di bawah Kementerian Agama, misalnya UIN."},
      "pola_uin": "^(UIN|IAIN|STAIN|Universitas Islam Negeri|Institut Agama Islam Negeri|Sekolah Tinggi Agama Islam Negeri)\\b",
      "maks_sarjana": 2,
      "pola_portofolio": {"seni": "\\b(seni|senirupa|musik|musikologi|etnomusikologi|tari|teater|karawitan|pedalangan|kriya)\\b|desain (dan )?(komunikasi visual|grafis|interior|produk|mode)", "olahraga": "olahraga|keolahragaan|jasmani|kepelatihan|pjkr"}
    }$j$::jsonb,
    'Kategori persaingan adalah klasifikasi Dimentoring, bukan istilah resmi SNPMB, dan bukan jaminan hasil seleksi. Dihitung dari perbandingan peminat tahun lalu dengan daya tampung tahun berjalan; skormu tidak ikut dihitung. Cek aturan dan data terbaru di laman resmi SNPMB.',
    $j${
      "tahun_daya_tampung": 2026,
      "tahun_peminat": 2025,
      "definisi_peminat": "Peminat adalah jumlah yang memilih prodi itu, bukan siswa unik, karena satu siswa bisa memilih sampai 4 prodi.",
      "sumber": "sidatagrun SNPMB (sumber_data: sidatagrun_snpmb_resmi_2026)",
      "tanggal_ambil": "2026-09-05 s.d. 2026-09-07 (perkiraan dari tanggal berkas CSV)",
      "catatan_daya_tampung": "Total daya tampung SNBT 2026 bertentangan antar sumber: 261.497 vs 286.864."
    }$j$::jsonb,
    -- Kuartil rasio peminat/daya tampung 4.930 prodi SNBT di CSV sidatagrun lokal.
    '{"disetujui": false, "catatan": "BELUM DISETUJUI Rio (seed dari kuartil CSV lokal)", "batas": [1.82, 5.03, 12.69]}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM snbt_konfigurasi WHERE tahun_seleksi = 2026);

-- ---- Seed 2027 (belum diumumkan: memakai aturan 2026, aktif) ---------------
INSERT INTO snbt_konfigurasi (tahun_seleksi, versi, aktif, status_kebijakan, diverifikasi_pada, aturan_dari_tahun,
    jadwal, maks_pilihan, komposisi, subtes, skor_min, skor_maks, aturan, disclaimer,
    snapshot_data, ambang)
SELECT 2027, 1, NOT EXISTS (SELECT 1 FROM snbt_konfigurasi WHERE aktif), 'belum_diumumkan', NULL, 2026,
    jadwal, maks_pilihan, komposisi, subtes, skor_min, skor_maks, aturan, disclaimer,
    snapshot_data, ambang
  FROM snbt_konfigurasi k
 WHERE k.tahun_seleksi = 2026
   AND NOT EXISTS (SELECT 1 FROM snbt_konfigurasi WHERE tahun_seleksi = 2027)
 ORDER BY k.versi DESC
 LIMIT 1;

NOTIFY pgrst, 'reload schema';
