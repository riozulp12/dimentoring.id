-- ============================================================================
-- DIMENTORING — DATABASE SCHEMA
-- Diturunkan dari PRD v3.0 Bagian 13 (Data Model)
-- Target: PostgreSQL (kompatibel Supabase / Neon / RDS Postgres)
-- Cara pakai: jalankan file ini sebagai migration awal lewat Claude Code
--             (atau `psql -f dimentoring_schema.sql`), lalu sesuaikan dengan
--             ORM pilihan CTO (Prisma/Drizzle) jika perlu generate schema file.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto"; -- untuk gen_random_uuid()

-- ============================================================================
-- ENUM TYPES
-- ============================================================================

CREATE TYPE status_verifikasi_akun AS ENUM ('unverified', 'verified');
CREATE TYPE sub_status_student AS ENUM ('calon_mahasiswa', 'mahasiswa');
CREATE TYPE role_type AS ENUM ('student', 'mentor', 'admin');
CREATE TYPE role_status AS ENUM ('active', 'pending', 'rejected');
CREATE TYPE sumber_pengajuan_role AS ENUM ('register_publik', 'upgrade_dari_akun_existing');
CREATE TYPE verification_channel AS ENUM ('wa', 'email');
CREATE TYPE subtes_kategori AS ENUM ('tps', 'literasi', 'tka_wajib', 'tka_elektif');
CREATE TYPE jalur_seleksi AS ENUM ('snbp', 'snbt', 'mandiri');
CREATE TYPE referral_status AS ENUM ('terdaftar', 'dalam_proses', 'terkonversi', 'tidak_valid');
CREATE TYPE reward_pencairan_status AS ENUM ('tertunda', 'cair', 'ditahan', 'ditarik');
CREATE TYPE tingkat_kelas AS ENUM ('kelas_10', 'kelas_11', 'kelas_12', 'gap_year');
CREATE TYPE status_pembayaran_enrollment AS ENUM ('menunggu', 'lunas', 'batal');
CREATE TYPE tryout_kategori AS ENUM ('tka', 'snbt', 'mandiri');
CREATE TYPE tryout_akses AS ENUM ('free', 'premium');
CREATE TYPE payment_item_type AS ENUM ('kelas', 'tryout', 'lainnya', 'paket_latihan');
CREATE TYPE payment_status AS ENUM ('menunggu', 'berhasil', 'gagal', 'refunded');
CREATE TYPE konten_info_tipe AS ENUM ('beasiswa', 'internship', 'event', 'webinar', 'workshop', 'lainnya');
-- 'lainnya' ditambah lewat db/add_jenis_lainnya.sql — untuk info di luar jenis spesifik di atas;
-- tampil ke siswa dengan label "Lainnya" (badge abu-abu). 'event' tetap jenis "Event" biasa.
CREATE TYPE konten_info_status AS ENUM ('aktif', 'ditutup');
CREATE TYPE interaksi_konten_jenis AS ENUM ('disimpan', 'tertarik');
CREATE TYPE soal_ai_kesulitan AS ENUM ('mudah', 'sedang', 'hots');
CREATE TYPE soal_ai_status AS ENUM ('draft', 'published', 'ditolak');
CREATE TYPE redemption_status AS ENUM ('diproses', 'selesai', 'gagal');

-- ============================================================================
-- REFERENSI LOKASI & SEKOLAH (BR-16: auto-fill data SNBP dari Sekolah)
-- ============================================================================

CREATE TABLE provinsi (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE kota (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama VARCHAR(100) NOT NULL,
    provinsi_id UUID NOT NULL REFERENCES provinsi(id)
);

CREATE TABLE sekolah (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama VARCHAR(255) NOT NULL,
    kota_id UUID NOT NULL REFERENCES kota(id),
    akreditasi VARCHAR(10),              -- 'A' / 'B' / 'C' / dst.
    kuota_snbp INT,                      -- kuota siswa yang bisa diajukan sekolah untuk SNBP
    ranking_data JSONB,                  -- data ranking historis jika tersedia
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- REFERENSI SUBTES (dipakai lintas MentorProfile, Kelas, TryOut, SoalAI)
-- ============================================================================

CREATE TABLE subtes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama VARCHAR(100) NOT NULL,          -- mis. 'Penalaran Matematika', 'Literasi B. Inggris'
    kategori subtes_kategori NOT NULL,
    mapel_dasar VARCHAR(100),            -- BARU: pengelompokan mapel serumpun (mis. 'Bahasa Indonesia',
                                          -- 'Bahasa Inggris', 'Matematika') — dipakai untuk cocokkan mentor
                                          -- lintas varian subtes yang serumpun (Literasi vs biasa vs Lanjut)
    ditawarkan BOOLEAN NOT NULL DEFAULT true  -- db/add_subtes_ditawarkan.sql: cuma true yang tampil di
                                          -- checklist Subtes form Kelola Kelas (elektif langka = false)
);

-- ============================================================================
-- USERS & ROLE (BR-2, BR-26: multi-role dalam satu akun)
-- ============================================================================

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    no_wa VARCHAR(20) UNIQUE,                     -- NULLABLE: baru diisi di /lengkapi-profil (db/make_no_wa_password_nullable.sql)
    password_hash TEXT,                           -- NULLABLE: NULL permanen untuk akun yang hanya login lewat Google
    status_verifikasi_akun status_verifikasi_akun NOT NULL DEFAULT 'unverified',
    sub_status sub_status_student,               -- NULL jika bukan Student
    tingkat_kelas tingkat_kelas,                  -- Kelas 10/11/12/Gap Year, diisi saat onboarding (7.0.2 Langkah 2)
    nama_sekolah VARCHAR(255),                    -- DIREVISI: text bebas, bukan FK ke tabel sekolah (terlalu banyak sekolah untuk dipopulate satu-satu)
    kota_id UUID REFERENCES kota(id),
    provinsi_id UUID REFERENCES provinsi(id),     -- WAJIB diisi untuk Student — dasar validasi BR-28 (aturan provinsi SNBP), bukan lagi lewat sekolah→kota→provinsi
    nama_panggilan VARCHAR(50),                   -- dipakai di leaderboard (privasi anak)
    consent_leaderboard_lokasi BOOLEAN NOT NULL DEFAULT false,
    opt_out_leaderboard BOOLEAN NOT NULL DEFAULT false,
    kode_referral TEXT UNIQUE,                    -- generate otomatis saat akun dibuat (FR-R1)
    utm_source VARCHAR(100),                      -- BARU: sumber traffic saat daftar (mis. 'meta_ads', 'organic', 'tiktok')
    utm_campaign VARCHAR(150),                     -- BARU: nama campaign spesifik, buat cross-reference ke iklan_campaign
    referral_click_count INT NOT NULL DEFAULT 0,  -- jumlah klik link referral (FR-R3)
    avatar_url TEXT,
    avatar_transparent_url TEXT,  -- versi background dihapus (remove.bg), khusus section Mentor landing page
    notif_email BOOLEAN NOT NULL DEFAULT true,
    notif_wa BOOLEAN NOT NULL DEFAULT true,
    permintaan_hapus_akun BOOLEAN NOT NULL DEFAULT false,
    alasan_hapus_akun TEXT,
    tanggal_permintaan_hapus TIMESTAMPTZ,
    profiling_selesai BOOLEAN NOT NULL DEFAULT false,  -- FR-1.15: gerbang wajib sebelum akses dashboard
    sesi_valid_sejak TIMESTAMPTZ,  -- sesi yang terbit sebelum ini ditolak (diisi saat password berubah), db/add_sesi_valid_sejak.sql
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_provinsi ON users(provinsi_id);

CREATE TYPE notifikasi_tipe AS ENUM (
    'approval_mentor', 'materi_baru', 'konten_review', 'sistem'
);

CREATE TABLE notifikasi (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tipe notifikasi_tipe NOT NULL,
    judul VARCHAR(255) NOT NULL,
    pesan TEXT,
    link_tujuan TEXT,              -- URL relatif untuk diarahkan saat diklik
    dibaca BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifikasi_user ON notifikasi(user_id, dibaca);

-- Jejak login untuk mencegah akun ganda di program referral (db/add_referral_anti_curang.sql).
CREATE TABLE IF NOT EXISTS user_devices (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_hash TEXT NOT NULL,           -- HMAC dari cookie dm_dev; nilai mentah tidak disimpan
    pertama_terlihat TIMESTAMPTZ NOT NULL DEFAULT now(),
    terakhir_terlihat TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, device_hash)
);
CREATE TABLE IF NOT EXISTS user_login_ips (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ip_hash TEXT NOT NULL,               -- HMAC IP (hashIp); IP mentah tidak disimpan
    pertama_terlihat TIMESTAMPTZ NOT NULL DEFAULT now(),
    terakhir_terlihat TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, ip_hash)
);
ALTER TABLE user_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_login_ips ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- INTEGRASI PARTNER EKSTERNAL — kerjasama agensoal.com SUDAH DISEPAKATI
-- (per Agustus 2026). Tabel ini tetap dipisah dengan prefix jelas untuk
-- kerapian modular, TAPI sekarang sudah boleh dibangun penuh (bukan lagi
-- sekadar kerangka/stub menunggu kepastian).
-- ============================================================================

CREATE TABLE sso_token_eksternal (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform VARCHAR(50) NOT NULL DEFAULT 'agensoal',
    token TEXT NOT NULL UNIQUE,
    expired_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_sso_token_eksternal_user ON sso_token_eksternal(user_id);

-- Log mentah — belum tahu bentuk pasti payload dari agensoal, jadi
-- disimpan apa adanya dulu (JSONB), parsing detail menyusul setelah
-- kontrak data final.
CREATE TABLE webhook_log_eksternal (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    platform VARCHAR(50) NOT NULL DEFAULT 'agensoal',
    raw_payload JSONB NOT NULL,
    diproses BOOLEAN NOT NULL DEFAULT false,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TYPE promo_tipe_diskon AS ENUM ('persen', 'nominal');
CREATE TYPE promo_status AS ENUM ('aktif', 'nonaktif');

-- Kode Promo — TERPISAH dari iklan_campaign (beda fungsi: ini dipakai
-- langsung siswa saat checkout, bukan cuma catatan internal Admin).
-- Link opsional ke campaign cuma buat pelaporan, bukan penggabungan fitur.
CREATE TABLE kode_promo (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kode VARCHAR(50) UNIQUE NOT NULL,       -- mis. 'MERDEKA17', disimpan uppercase
    tipe_diskon promo_tipe_diskon NOT NULL,
    nilai_diskon DECIMAL(10,2) NOT NULL,    -- persen (0-100) atau nominal Rupiah, sesuai tipe_diskon
    tanggal_mulai DATE,
    tanggal_selesai DATE,
    kuota_pemakaian INT,                    -- NULL = tidak terbatas
    jumlah_terpakai INT NOT NULL DEFAULT 0,
    status promo_status NOT NULL DEFAULT 'aktif',
    campaign_terkait_id UUID REFERENCES iklan_campaign(id),  -- opsional, buat pelaporan
    label_sekolah VARCHAR(255),             -- CUMA LABEL pengingat Admin (mis. "SMAN 1 Purwokerto"),
                                             -- TIDAK divalidasi sistem — nama_sekolah siswa teks bebas,
                                             -- jadi scoping sekolah dilakukan lewat distribusi kode manual
    berlaku_semua_kelas BOOLEAN NOT NULL DEFAULT true,  -- false = wajib ada baris di kode_promo_kelas
    dibuat_oleh_id UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_kode_promo_kode ON kode_promo(kode);

-- Scoping ke kelas tertentu — kalau kode_promo.berlaku_semua_kelas=false,
-- kode cuma valid untuk kelas yang baris-nya ada di sini.
CREATE TABLE kode_promo_kelas (
    kode_promo_id UUID NOT NULL REFERENCES kode_promo(id) ON DELETE CASCADE,
    kelas_id UUID NOT NULL REFERENCES kelas(id) ON DELETE CASCADE,
    PRIMARY KEY (kode_promo_id, kelas_id)
);

CREATE TYPE pengeluaran_kategori AS ENUM ('operasional', 'gaji_honor', 'lainnya');

-- Pengeluaran umum di luar iklan (iklan_campaign.budget sudah cover itu 
-- terpisah) — dipakai gabung buat chart "Pengeluaran" di Analytics.
CREATE TABLE pengeluaran_bisnis (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kategori pengeluaran_kategori NOT NULL,
    deskripsi VARCHAR(255) NOT NULL,
    jumlah DECIMAL(12,2) NOT NULL,
    tanggal DATE NOT NULL,
    dibuat_oleh_id UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TYPE iklan_platform AS ENUM ('meta', 'google', 'tiktok', 'lainnya');

-- Data campaign iklan diinput MANUAL oleh Admin (bukan integrasi API ke
-- Meta/Google/TikTok Ads Manager — terlalu berat untuk tim kecil sekarang).
-- utm_campaign_tag dipakai buat cocokkan ke users.utm_campaign supaya bisa
-- hitung jumlah leads per campaign tanpa perlu API pihak ketiga.
CREATE TABLE iklan_campaign (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama_campaign VARCHAR(255) NOT NULL,
    platform iklan_platform NOT NULL,
    budget DECIMAL(12,2),
    tanggal_mulai DATE,
    tanggal_selesai DATE,
    utm_campaign_tag VARCHAR(150),        -- harus SAMA PERSIS dengan yang dipasang di link iklan
    catatan TEXT,
    dibuat_oleh_id UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Kerjasama agensoal.com SUDAH DISEPAKATI (bukan lagi "belum final") —
-- mentor Dimentoring bisa buat soal di dashboard bimbel Agensoal,
-- direward poin di Dimentoring begitu soal itu published di sana.

-- Pemetaan akun: satu mentor Dimentoring = satu identitas di Agensoal.
-- WAJIB ada supaya webhook publish soal bisa tahu "ini poinnya milik siapa".
CREATE TABLE mentor_agensoal_mapping (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    agensoal_identifier TEXT NOT NULL UNIQUE,  -- ID/email mentor ini di sistem Agensoal
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Konfigurasi poin per soal — singleton row, Admin bisa ubah lewat Table
-- Editor tanpa redeploy (pola sama dengan honor_persentase_config dkk).
-- Dibedakan per tingkat kesulitan karena HOTS wajar dapat lebih besar.
CREATE TABLE mentor_soal_reward_config (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    poin_per_soal_mudah INT NOT NULL DEFAULT 10,
    poin_per_soal_sedang INT NOT NULL DEFAULT 15,
    poin_per_soal_hots INT NOT NULL DEFAULT 25,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO mentor_soal_reward_config (id, poin_per_soal_mudah, poin_per_soal_sedang, poin_per_soal_hots)
VALUES (1, 10, 15, 25);

-- Log tiap reward yang diberikan — kunci UNIQUE di agensoal_soal_id
-- mencegah reward ganda kalau webhook yang sama terkirim berkali-kali
-- (idempotency, prinsip sama dengan payments.gateway_reference).
CREATE TABLE mentor_soal_reward_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    agensoal_soal_id TEXT NOT NULL UNIQUE,
    tingkat_kesulitan VARCHAR(20),
    poin_diberikan INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TYPE campaign_status AS ENUM ('aktif', 'nonaktif');

-- Banner campaign di landing page — fleksibel, bisa umumkan apa saja yang
-- bertujuan konversi (diskon, kelas baru, musim ujian, dst), tidak terikat
-- ke kode_promo. Admin kelola sendiri tanpa perlu developer.
CREATE TABLE landing_campaign (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    judul VARCHAR(150) NOT NULL,
    link_tujuan TEXT NOT NULL,
    tanggal_mulai DATE,           -- NULL = aktif segera setelah dibuat
    tanggal_selesai DATE,         -- NULL = tidak ada batas akhir otomatis
    status campaign_status NOT NULL DEFAULT 'aktif',
    dibuat_oleh_id UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Undangan Admin baru (BR-3) — Admin existing generate token sekali pakai,
-- dikirim manual (WA/email) ke calon Admin. Beda dari Mentor: begitu submit,
-- akun LANGSUNG aktif tanpa approval tambahan (generate undangan = approval).
CREATE TABLE admin_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invited_by_id UUID NOT NULL REFERENCES users(id),
    label TEXT,                        -- catatan opsional, mis. "untuk Amrul"
    token TEXT UNIQUE,                 -- lama; tidak diisi lagi (yang disimpan token_hash)
    expired_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    used_by_id UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    email_target TEXT,                 -- satu-satunya email yang boleh memakai undangan (trim + lowercase)
    token_hash TEXT                    -- SHA-256 token
);

CREATE INDEX idx_admin_invitations_token ON admin_invitations(token);
CREATE UNIQUE INDEX idx_admin_invitations_token_hash ON admin_invitations(token_hash);

-- Field mapel_tersulit (array Student, FR onboarding Langkah 3) dinormalisasi jadi join table
CREATE TABLE user_mapel_tersulit (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    PRIMARY KEY (user_id, subtes_id)
);

-- FR-1.8/BR-26: satu user_id bisa punya >1 baris role aktif sekaligus
CREATE TABLE user_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_type role_type NOT NULL,
    status role_status NOT NULL DEFAULT 'pending',
    sumber_pengajuan sumber_pengajuan_role NOT NULL DEFAULT 'register_publik',
    direview_oleh_id UUID REFERENCES users(id),  -- Admin yang approve/reject (audit trail)
    tanggal_review TIMESTAMPTZ,
    alasan_tolak TEXT,                            -- opsional, diisi kalau status='rejected'
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, role_type)   -- satu user tidak boleh punya baris role_type ganda
);

CREATE INDEX idx_user_roles_user ON user_roles(user_id);

-- FR-1.4, Flow 9.2: profil tambahan khusus Mentor
CREATE TABLE mentor_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    asal_ptn VARCHAR(255) NOT NULL,
    semester INT NOT NULL,
    jurusan VARCHAR(255) NOT NULL,
    foto_landing_url TEXT,                        -- BARU: foto PNG (background sudah 
                                                    -- dihapus manual) khusus untuk section 
                                                    -- Mentor di landing page, diupload Admin
    tampil_di_landing BOOLEAN NOT NULL DEFAULT false  -- BARU: Admin yang kontrol siapa tampil
);

CREATE TABLE mentor_subtes_diampu (
    mentor_profile_id UUID NOT NULL REFERENCES mentor_profiles(id) ON DELETE CASCADE,
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    PRIMARY KEY (mentor_profile_id, subtes_id)
);

-- BR-15: verifikasi via klik link (WA utama, email fallback), bukan OTP manual
CREATE TABLE verification_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    channel verification_channel NOT NULL,
    expired_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_verification_tokens_user ON verification_tokens(user_id);

-- ============================================================================
-- ASSESSMENT PREDIKSI PTN (Bagian 7.4 — Keketatan vs Peluang terpisah)
-- ============================================================================

CREATE TYPE jenjang_prodi AS ENUM ('D3', 'D4', 'S1');

CREATE TYPE rumpun_ilmu AS ENUM ('saintek', 'soshum');

CREATE TABLE ptn_jurusan (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama_universitas VARCHAR(255) NOT NULL,
    nama_jurusan VARCHAR(255) NOT NULL,
    rumpun rumpun_ilmu NOT NULL,          -- BARU: dasar filter Rekomendasi Jurusan (harus 1 rumpun sama)
    jenjang jenjang_prodi NOT NULL,       -- S1/D3/D4 dianggap prodi berbeda (FR-3.9)
    provinsi_id UUID NOT NULL REFERENCES provinsi(id), -- lokasi PTN, wajib untuk validasi BR-28
    kuota_tahun_berjalan INT NOT NULL,
    jumlah_peminat_tahun_lalu INT NOT NULL,
    jalur jalur_seleksi NOT NULL,
    sumber_data VARCHAR(100) NOT NULL,   -- 'snpmb.id' / 'input_manual_ptn'
    tahun_data INT NOT NULL,
    rata_rata_nilai_diterima DECIMAL(5,2), -- opsional, dari migrasi univ_major dulu, boleh diisi manual juga
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (nama_universitas, nama_jurusan, jenjang, jalur, tahun_data)
);

CREATE INDEX idx_ptn_jurusan_provinsi ON ptn_jurusan(provinsi_id);
CREATE INDEX idx_ptn_jurusan_rumpun ON ptn_jurusan(rumpun);

CREATE TABLE assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE, -- NULLABLE: NULL = assessment anonim (Bagian 7.4.1b/BR-29)
    anonymous_trial_id TEXT,             -- cookie trial ID, diisi kalau user_id NULL; NULL kalau sudah ditautkan ke akun
    jalur jalur_seleksi NOT NULL,
    input_data JSONB NOT NULL,           -- nilai rapor, prestasi, dsb. (lihat 7.4.2)
    rata_rata_rapor DECIMAL(5,2),        -- rata-rata Semester 1-5 (Bagian 7.4.3 #0)
    nilai_prestasi DECIMAL(5,2),         -- NULL jika siswa tidak isi Prestasi
    nilai_akhir DECIMAL(5,2),            -- rata-rata rapor+prestasi, atau = rata_rata_rapor jika prestasi NULL
    nilai_akhir_label VARCHAR(30),       -- 'Sangat Tinggi'/'Tinggi'/'Sedang'/'Rendah'/'Sangat Rendah' (FR-3.8)
    note_ai TEXT,                        -- hasil generate Gemini untuk section "Note" (BR-30), NULL jika belum/gagal generate
    hasil_breakdown JSONB,               -- catatan/insight tambahan
    utm_source TEXT,                     -- BARU (BR-38): atribusi first-touch dari cookie dm_attr saat submit
    utm_medium TEXT,
    utm_campaign TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_assessments_user ON assessments(user_id);
CREATE INDEX idx_assessments_anonymous_trial ON assessments(anonymous_trial_id) WHERE anonymous_trial_id IS NOT NULL;

ALTER TABLE assessments ADD CONSTRAINT chk_assessment_owner
  CHECK (user_id IS NOT NULL OR anonymous_trial_id IS NOT NULL); -- salah satu wajib ada

-- Setiap assessment punya 1-4 pilihan (sesuai desain Hasil Assessment SNBP)
CREATE TABLE assessment_pilihan (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    -- Catatan: SNBP maksimal 2 pilihan (aturan Kemendikbudristek SNBP 2026, BR-28),
    -- SNBT tetap 4 pilihan. Constraint DB dilonggarkan ke 1-4 supaya menampung
    -- kedua jalur; penegakan "maksimal 2 khusus SNBP" dan validasi provinsi
    -- WAJIB dilakukan di application layer (FR-3.10), bukan cuma di sini.
    urutan_pilihan SMALLINT NOT NULL CHECK (urutan_pilihan BETWEEN 1 AND 4),
    ptn_jurusan_id UUID NOT NULL REFERENCES ptn_jurusan(id),
    keketatan_score DECIMAL(5,2) NOT NULL,   -- formula publik: (kuota/peminat)*100
    keketatan_label VARCHAR(30) NOT NULL,    -- diisi pitaKeketatan; tampilan dihitung ulang dari score
    peluang_score DECIMAL(5,2) NOT NULL,     -- personal, terpisah dari keketatan
    peluang_label VARCHAR(30) NOT NULL,      -- 'Peluang Kecil'/'Sedang'/'Peluang Besar'
    is_rekomendasi BOOLEAN NOT NULL DEFAULT false, -- true jika masuk "Rekomendasi Jurusan"
    UNIQUE (assessment_id, urutan_pilihan, is_rekomendasi)
);

CREATE INDEX idx_assessment_pilihan_assessment ON assessment_pilihan(assessment_id);

-- ============================================================================
-- KELAS BIMBINGAN & ENROLLMENT (Bagian 7.5)
-- ============================================================================

CREATE TYPE kelas_tipe AS ENUM ('private', 'semi_private', 'grouping');

CREATE TYPE kelas_program AS ENUM (
    'konsultasi', 'tka', 'snbt', 'ujian_mandiri', 'pendampingan_mahasiswa'
);

CREATE TABLE kelas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama VARCHAR(255) NOT NULL,
    program_kategori kelas_program NOT NULL,  -- BARU: kategori bisnis (halaman /program), bukan mapel
    tingkat_kelas tingkat_kelas NOT NULL,
    tipe_kelas kelas_tipe NOT NULL DEFAULT 'grouping',  -- dasar hitung persentase honor mentor
    subtes_id UUID REFERENCES subtes(id),  -- DIREVISI: nullable — Konsultasi/Pendampingan Mahasiswa tidak selalu terikat mapel
    mentor_id UUID REFERENCES users(id),   -- DEPRECATED, dipertahankan untuk kompatibilitas lama — 
                                            -- mentor sekarang dikelola lewat kelas_mentor (many-to-many)
    kapasitas INT NOT NULL,
    harga DECIMAL(12,2) NOT NULL DEFAULT 0,
    diskon_persen SMALLINT NOT NULL DEFAULT 0  -- diskon yang MELEKAT ke kelas (tanpa kode promo) — db/add_kelas_diskon.sql
        CONSTRAINT kelas_diskon_persen_range CHECK (diskon_persen >= 0 AND diskon_persen <= 100),
    deskripsi TEXT,                        -- manual atau AI-generated, tampil di detail kelas
    jadwal JSONB,                          -- array of {hari, jam} — mendukung lebih dari satu slot
    link_meet TEXT,                        -- link recurring statis per Kelas (bukan per siswa)
    link_lynkid TEXT,                      -- SEMENTARA: link produk Lynk.id, dipakai selama Payment 
                                            -- otomatis belum aktif (lihat BR pendaftaran manual)
    tampil_di_katalog BOOLEAN NOT NULL DEFAULT true,  -- false = disembunyikan dari katalog, rekomendasi & checkout
                                            -- (TIDAK menyentuh kelas yang sudah diikuti) — db/add_kelas_tampil_di_katalog.sql
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_kelas_mentor ON kelas(mentor_id);
CREATE INDEX idx_kelas_program ON kelas(program_kategori);

-- Relasi banyak-ke-banyak: satu kelas bisa punya banyak mentor, satu mentor
-- bisa mengampu banyak kelas. Menggantikan kelas.mentor_id (tunggal) sebagai
-- sumber data utama untuk section "Mentor Kelas Ini" dan notifikasi checkout.
CREATE TABLE kelas_mentor (
    kelas_id UUID NOT NULL REFERENCES kelas(id) ON DELETE CASCADE,
    mentor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (kelas_id, mentor_id)
);

CREATE INDEX idx_kelas_mentor_kelas ON kelas_mentor(kelas_id);
CREATE INDEX idx_kelas_mentor_mentor ON kelas_mentor(mentor_id);

-- Relasi banyak-ke-banyak: satu kelas bisa mencakup beberapa subtes sekaligus
-- (paket bundling, mis. "Paket TKA Saintek" = Matematika+Fisika+Kimia+Biologi).
-- Menggantikan kelas.subtes_id (tunggal, nullable) sebagai sumber utama.
CREATE TABLE kelas_subtes (
    kelas_id UUID NOT NULL REFERENCES kelas(id) ON DELETE CASCADE,
    subtes_id UUID NOT NULL REFERENCES subtes(id) ON DELETE CASCADE,
    PRIMARY KEY (kelas_id, subtes_id)
);

CREATE INDEX idx_kelas_subtes_kelas ON kelas_subtes(kelas_id);
CREATE INDEX idx_kelas_subtes_subtes ON kelas_subtes(subtes_id);

-- Pasangan Mentor-Subtes DALAM satu kelas paket (BARU) — beda dari kelas_mentor
-- (yang cuma daftar datar), ini eksplisit: "di kelas ini, Subtes X diajar Mentor Y".
-- Jadi sumber utama untuk notifikasi checkout & tampilan "siapa ngajar apa".
CREATE TABLE kelas_subtes_mentor (
    kelas_id UUID NOT NULL REFERENCES kelas(id) ON DELETE CASCADE,
    subtes_id UUID NOT NULL REFERENCES subtes(id) ON DELETE CASCADE,
    mentor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (kelas_id, subtes_id, mentor_id)
);

CREATE INDEX idx_ksm_kelas ON kelas_subtes_mentor(kelas_id);
CREATE INDEX idx_ksm_subtes ON kelas_subtes_mentor(subtes_id);
CREATE INDEX idx_ksm_mentor ON kelas_subtes_mentor(mentor_id);

-- Pilihan SISWA saat checkout (BARU) — dari pool subtes yang tersedia di kelas 
-- (kelas_subtes), siswa pilih maksimal 3 untuk dirinya sendiri. Beda siswa, 
-- beda kelas yang sama, bisa pilih subtes berbeda-beda.
CREATE TABLE enrollment_subtes (
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    subtes_id UUID NOT NULL REFERENCES subtes(id) ON DELETE CASCADE,
    PRIMARY KEY (enrollment_id, subtes_id)
);

CREATE INDEX idx_enrollment_subtes_enrollment ON enrollment_subtes(enrollment_id);

-- Mode Pembelajaran & Jumlah Sesi (BARU) — offline berarti mentor mendatangi 
-- lokasi siswa, mentor dipilih otomatis berdasar jarak TERDEKAT saat checkout, 
-- bukan ditentukan di muka waktu bikin kelas (beda dari online).
CREATE TYPE mode_pembelajaran AS ENUM ('online', 'offline');

ALTER TABLE kelas ADD COLUMN mode_pembelajaran mode_pembelajaran NOT NULL DEFAULT 'online';
ALTER TABLE kelas ADD COLUMN jumlah_sesi INT NOT NULL DEFAULT 10; 
-- Default diisi 10 (online) di kode aplikasi waktu bikin kelas baru; kalau 
-- mode_pembelajaran='offline' dipilih, default form berubah jadi 8 — TETAP 
-- BISA diubah manual oleh Admin (mis. untuk campaign khusus).

-- Lokasi mentor (opsional, cuma perlu diisi kalau mentor bersedia ngajar 
-- offline/tatap muka) — diambil dari GPS device (navigator.geolocation), 
-- BUKAN geocoding alamat berbayar.
ALTER TABLE mentor_profiles ADD COLUMN bisa_offline BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE mentor_profiles ADD COLUMN lokasi_lat DECIMAL(10,7);
ALTER TABLE mentor_profiles ADD COLUMN lokasi_lng DECIMAL(10,7);

-- Lokasi siswa & mentor yang di-assign OTOMATIS berdasar jarak, dicatat PER 
-- ENROLLMENT (bukan per kelas) — karena beda siswa, beda lokasi, beda mentor 
-- terdekat, meski beli kelas offline yang sama.
ALTER TABLE enrollments ADD COLUMN lokasi_siswa_lat DECIMAL(10,7);
ALTER TABLE enrollments ADD COLUMN lokasi_siswa_lng DECIMAL(10,7);
ALTER TABLE enrollments ADD COLUMN mentor_offline_id UUID REFERENCES users(id);

-- Absensi Sesi (BARU) — konfirmasi DUA ARAH: mentor klik "Selesai", siswa 
-- konfirmasi terpisah. Cocok = valid otomatis. Tidak cocok = perlu_review_admin.
CREATE TYPE status_konfirmasi_sesi AS ENUM ('belum', 'dikonfirmasi', 'disangkal');

CREATE TABLE sesi_kelas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    nomor_sesi INT NOT NULL,
    tanggal_dilaksanakan DATE,
    dikonfirmasi_mentor BOOLEAN NOT NULL DEFAULT false,
    dikonfirmasi_mentor_pada TIMESTAMPTZ,
    status_siswa status_konfirmasi_sesi NOT NULL DEFAULT 'belum',
    dikonfirmasi_siswa_pada TIMESTAMPTZ,
    perlu_review_admin BOOLEAN NOT NULL DEFAULT false,
    -- Multi-mentor (db/add_sesi_mentor_mapel.sql): mentor yang MENANDAI sesi
    -- ini + snapshot nama Subtes-nya saat ditandai. NULL = baris lama / belum ditandai.
    mentor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    nama_mapel TEXT,
    UNIQUE(enrollment_id, nomor_sesi)
);

CREATE INDEX idx_sesi_kelas_enrollment ON sesi_kelas(enrollment_id);
CREATE INDEX idx_sesi_kelas_enrollment_mentor ON sesi_kelas(enrollment_id, mentor_id);
CREATE INDEX idx_sesi_kelas_mentor ON sesi_kelas(mentor_id);

-- Log audit keputusan Admin atas sesi yang disangkal siswa (BR-34, FR-A3) —
-- db/add_sesi_review_log.sql. snapshot_sebelum = baris sesi_kelas sebelum
-- keputusan. SET NULL supaya log tetap ada walau baris sesi dihapus.
CREATE TABLE sesi_review_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sesi_id UUID REFERENCES sesi_kelas(id) ON DELETE SET NULL,
    admin_id UUID NOT NULL REFERENCES users(id),
    keputusan TEXT NOT NULL CHECK (keputusan IN ('setujui', 'batalkan')),
    snapshot_sebelum JSONB NOT NULL,
    alasan TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT sesi_review_log_alasan_batalkan
        CHECK (keputusan <> 'batalkan' OR length(btrim(coalesce(alasan, ''))) > 0)
);

CREATE INDEX idx_sesi_review_log_sesi ON sesi_review_log(sesi_id);

-- Keputusan Admin + log dalam SATU transaksi (baris dikunci FOR UPDATE).
-- Dipanggil app/api/admin/sesi-review via service_role saja.
CREATE OR REPLACE FUNCTION putuskan_sesi_review(
    p_sesi_id UUID,
    p_admin_id UUID,
    p_keputusan TEXT,
    p_alasan TEXT
) RETURNS BOOLEAN
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_sesi sesi_kelas%ROWTYPE;
BEGIN
    SELECT * INTO v_sesi FROM sesi_kelas
    WHERE id = p_sesi_id AND perlu_review_admin = true
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN false;
    END IF;

    INSERT INTO sesi_review_log (sesi_id, admin_id, keputusan, snapshot_sebelum, alasan)
    VALUES (p_sesi_id, p_admin_id, p_keputusan, to_jsonb(v_sesi), NULLIF(btrim(p_alasan), ''));

    IF p_keputusan = 'setujui' THEN
        UPDATE sesi_kelas
        SET status_siswa = 'dikonfirmasi', perlu_review_admin = false
        WHERE id = p_sesi_id;
    ELSE
        UPDATE sesi_kelas
        SET dikonfirmasi_mentor = false,
            dikonfirmasi_mentor_pada = NULL,
            tanggal_dilaksanakan = NULL,
            status_siswa = 'belum',
            dikonfirmasi_siswa_pada = NULL,
            perlu_review_admin = false,
            mentor_id = NULL,
            nama_mapel = NULL
        WHERE id = p_sesi_id;
    END IF;

    RETURN true;
END $$;

REVOKE ALL ON FUNCTION putuskan_sesi_review(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION putuskan_sesi_review(UUID, UUID, TEXT, TEXT) TO service_role;

-- Konfigurasi persentase honor per tipe kelas — tabel terpisah (bukan hardcode
-- di query) supaya Admin bisa ubah angkanya lewat Table Editor tanpa perlu
-- developer redeploy kode. Persentase berlaku dari HARGA KELAS, bukan flat
-- Rupiah (prinsip bisnis: margin konsisten meski ada diskon).
CREATE TABLE honor_persentase_config (
    tipe_kelas kelas_tipe PRIMARY KEY,
    persentase DECIMAL(5,2) NOT NULL
);

INSERT INTO honor_persentase_config (tipe_kelas, persentase) VALUES
    ('private', 65.00),
    ('semi_private', 65.00),
    ('grouping', 50.00);

-- Lacak materi mana yang sudah "selesai" per siswa — dasar perhitungan
-- enrollments.progres_persen (bukan angka manual yang mengambang)
CREATE TABLE materi_progress (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    materi_id UUID NOT NULL REFERENCES materi(id) ON DELETE CASCADE,
    selesai BOOLEAN NOT NULL DEFAULT false,
    tanggal_selesai TIMESTAMPTZ,
    UNIQUE (user_id, materi_id)
);

CREATE INDEX idx_materi_progress_user ON materi_progress(user_id);

CREATE TABLE enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kelas_id UUID NOT NULL REFERENCES kelas(id),
    status_pembayaran status_pembayaran_enrollment NOT NULL DEFAULT 'menunggu',
    progres_persen SMALLINT NOT NULL DEFAULT 0 CHECK (progres_persen BETWEEN 0 AND 100),
    tanggal_daftar TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, kelas_id)
);

-- ============================================================================
-- TRY OUT (Bagian 7.6 — Free/Premium, timer, navigator soal)
-- ============================================================================

CREATE TYPE tryout_sumber AS ENUM ('in_house', 'agensoal');

CREATE TABLE tryouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama VARCHAR(255) NOT NULL,
    kategori tryout_kategori NOT NULL,
    ptn_terkait UUID REFERENCES ptn_jurusan(id),  -- wajib diisi jika kategori='mandiri' (BR-8)
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    durasi_menit INT NOT NULL,
    tipe_akses tryout_akses NOT NULL DEFAULT 'free',
    sumber tryout_sumber NOT NULL DEFAULT 'agensoal',  -- BELUM FINAL, lihat catatan integrasi agensoal
    link_eksternal TEXT,  -- URL spesifik paket ini di agensoal.com, NULL kalau sumber='in_house'
    jadwal TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_mandiri_wajib_ptn CHECK (
        (kategori <> 'mandiri') OR (kategori = 'mandiri' AND ptn_terkait IS NOT NULL)
    )
);

-- Riwayat hasil tryout dari partner eksternal (BELUM FINAL, bagian dari
-- modul integrasi agensoal — lihat catatan di sso_token_eksternal).
-- TERPISAH dari TryOutAttempt in-house karena datanya cuma ringkasan
-- (skor), bukan detail per-soal seperti tryout in-house.
CREATE TABLE tryout_riwayat_eksternal (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tryout_id UUID NOT NULL REFERENCES tryouts(id),
    skor DECIMAL(6,2),
    breakdown_subtes JSONB,        -- opsional, kalau agensoal kirim rincian per subtes
    link_review_eksternal TEXT,    -- link "Lihat Pembahasan" di agensoal, kalau tersedia
    waktu_selesai TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tryout_riwayat_eksternal_user ON tryout_riwayat_eksternal(user_id);

-- FR-T5–T8: navigator soal & timer server-side
CREATE TABLE tryout_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tryout_id UUID NOT NULL REFERENCES tryouts(id),
    jawaban JSONB NOT NULL DEFAULT '{}',
    status_per_soal JSONB NOT NULL DEFAULT '{}',   -- {"1": "dikerjakan", "2": "belum", ...}
    skor DECIMAL(6,2),
    waktu_mulai TIMESTAMPTZ NOT NULL DEFAULT now(),
    waktu_tersisa_server INT NOT NULL,             -- detik tersisa, source of truth (FR-T2)
    waktu_selesai TIMESTAMPTZ,
    immutable_lock BOOLEAN NOT NULL DEFAULT false, -- true setelah submit (BR-9)
    pdf_export_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tryout_attempts_user ON tryout_attempts(user_id);
CREATE INDEX idx_tryout_attempts_tryout ON tryout_attempts(tryout_id);

-- ============================================================================
-- REFERRAL & GAMIFIKASI (Bagian 7.1–7.3)
-- ============================================================================

CREATE TABLE referrals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    referrer_id UUID NOT NULL REFERENCES users(id),
    referee_id UUID NOT NULL REFERENCES users(id),
    kode_referral VARCHAR(30) NOT NULL,
    status referral_status NOT NULL DEFAULT 'terdaftar',
    tanggal_daftar TIMESTAMPTZ NOT NULL DEFAULT now(),
    tanggal_konversi TIMESTAMPTZ,
    jenis TEXT NOT NULL DEFAULT 'siswa'    -- 'rekrut_mentor' = mentor merekrut mentor
        CONSTRAINT referrals_jenis_valid CHECK (jenis IN ('siswa', 'rekrut_mentor')),
    referee_device_hash TEXT,
    referee_ip_hash TEXT,
    ditandai_tinjau BOOLEAN NOT NULL DEFAULT false,  -- poin ditahan menunggu keputusan Admin
    alasan_tinjau TEXT,
    CONSTRAINT chk_no_self_referral CHECK (referrer_id <> referee_id)  -- BR-11
);

CREATE UNIQUE INDEX idx_referrals_referee ON referrals(referee_id); -- 1 referee cuma dirujuk 1x
CREATE INDEX idx_referrals_referrer ON referrals(referrer_id);

CREATE TABLE referral_rewards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    referral_id UUID NOT NULL REFERENCES referrals(id) ON DELETE CASCADE,
    penerima VARCHAR(20) NOT NULL DEFAULT 'referrer',  -- BARU: 'referrer' atau 'referee' — reward dua sisi
    jenis_reward VARCHAR(50) NOT NULL,     -- 'diskon' / 'saldo' / 'poin'
    nominal_atau_poin DECIMAL(12,2) NOT NULL,
    status_pencairan reward_pencairan_status NOT NULL DEFAULT 'tertunda',
    tanggal TIMESTAMPTZ NOT NULL DEFAULT now(),
    sumber TEXT
        CONSTRAINT referral_rewards_sumber_valid
        CHECK (sumber IS NULL OR sumber IN ('siswa_diajak', 'mentor_bawa_siswa', 'mentor_direkrut', 'diajak')),
    poin_tak_tertarik INT NOT NULL DEFAULT 0     -- sisa yang tidak bisa ditarik saat refund
);
CREATE UNIQUE INDEX idx_referral_rewards_satu_per_penerima ON referral_rewards(referral_id, penerima);

-- Konfigurasi besaran reward referral — singleton row (selalu id=1), Admin
-- bisa ubah lewat Table Editor tanpa perlu developer redeploy kode.
-- DIREVISI: persentase dari nilai transaksi, dengan batas bawah & atas
-- (bukan lagi poin flat) — supaya proporsional ke harga paket yang
-- rentangnya lebar (Konsultasi murah s/d Pendampingan Mahasiswa).
CREATE TABLE referral_reward_config (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    persen_referrer DECIMAL(5,2) NOT NULL DEFAULT 5.00,  -- % dari payments.jumlah
    persen_referee DECIMAL(5,2) NOT NULL DEFAULT 2.00,
    poin_minimum_referrer INT NOT NULL DEFAULT 50,   -- floor
    poin_maksimum_referrer INT NOT NULL DEFAULT 500, -- cap
    poin_minimum_referee INT NOT NULL DEFAULT 20,
    poin_maksimum_referee INT NOT NULL DEFAULT 200,
    rupiah_per_100_poin DECIMAL(12,2) NOT NULL DEFAULT 10000,  -- kurs referensi (100 poin = Rp 10.000)
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    poin_rekrut_mentor INT NOT NULL DEFAULT 500,
    sesi_minimum_rekrut_mentor INT NOT NULL DEFAULT 10
);

INSERT INTO referral_reward_config (id, persen_referrer, persen_referee, poin_minimum_referrer, poin_maksimum_referrer, poin_minimum_referee, poin_maksimum_referee, rupiah_per_100_poin)
VALUES (1, 5.00, 2.00, 50, 500, 20, 200, 10000);

CREATE TABLE gamifikasi_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    total_poin INT NOT NULL DEFAULT 0
        CONSTRAINT gamifikasi_profiles_poin_tidak_minus CHECK (total_poin >= 0),
    level VARCHAR(50) NOT NULL DEFAULT 'Rookie Referrer',
    streak_counter INT NOT NULL DEFAULT 0
);

-- Konfigurasi ambang batas tiap level — Admin bisa ubah lewat Table Editor
-- tanpa redeploy. level di gamifikasi_profiles di-update ulang tiap kali
-- total_poin berubah (lihat lib/referral/convertReferralOnPayment.ts).
CREATE TABLE gamifikasi_level_tier (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama_level VARCHAR(50) NOT NULL,
    poin_minimum INT NOT NULL UNIQUE,
    urutan INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO gamifikasi_level_tier (nama_level, poin_minimum, urutan) VALUES
    ('Rookie Referrer', 0, 1),
    ('Rising Star', 500, 2),
    ('Referral Master', 2000, 3),
    ('Referral Legend', 5000, 4);

CREATE TABLE badges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama VARCHAR(100) NOT NULL,
    kriteria TEXT NOT NULL,
    ikon TEXT
);

CREATE TABLE gamifikasi_user_badges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gamifikasi_profile_id UUID NOT NULL REFERENCES gamifikasi_profiles(id) ON DELETE CASCADE,
    badge_id UUID NOT NULL REFERENCES badges(id),
    earned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (gamifikasi_profile_id, badge_id)
);

CREATE TABLE reward_catalog (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama_reward VARCHAR(255) NOT NULL,
    biaya_poin INT NOT NULL,
    stok_atau_anggaran_tersisa INT NOT NULL DEFAULT 0,  -- BR-13: anggaran wajib ada cap
    dikelola_oleh_admin_id UUID NOT NULL REFERENCES users(id)
);

CREATE TABLE reward_redemptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    reward_catalog_id UUID NOT NULL REFERENCES reward_catalog(id),
    poin_terpakai INT NOT NULL,
    status redemption_status NOT NULL DEFAULT 'diproses',
    tanggal TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- PAYMENT (Bagian 8 BR-19: hanya webhook/admin override yang bisa ubah status)
-- ============================================================================

CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    item_type payment_item_type NOT NULL,
    item_id UUID NOT NULL,               -- polymorphic: kelas.id atau tryouts.id
    jumlah_sebelum_diskon DECIMAL(12,2) NOT NULL,
    jumlah DECIMAL(12,2) NOT NULL,       -- jumlah_sebelum_diskon dikurangi diskon kode_promo
    metode VARCHAR(50),
    status payment_status NOT NULL DEFAULT 'menunggu',
    kode_promo_id UUID REFERENCES kode_promo(id),  -- DIREVISI: relasi ke tabel resmi, bukan teks bebas
    gateway_reference TEXT,              -- id transaksi dari Midtrans/Xendit, utk idempotency webhook
    order_id TEXT UNIQUE,                -- ID yang KITA generate, dikirim ke Midtrans sebagai order_id
    tanggal_lunas TIMESTAMPTZ,           -- diisi saat status berubah jadi 'berhasil', dasar chart Sales
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Mentor Offline (BARU) — kelas.mode_pembelajaran='offline' saja. Ditampung
    -- di sini dulu (enrollments belum ada di titik checkout), dipindahkan
    -- webhook ke kolom enrollments senama begitu enrollment dibuat.
    mentor_offline_id UUID REFERENCES users(id),
    lokasi_siswa_lat DECIMAL(10,7),
    lokasi_siswa_lng DECIMAL(10,7)
);

-- Pembayaran pemicu reward (payments dibuat sesudah referral_rewards, jadi kolomnya ditambahkan di sini).
ALTER TABLE referral_rewards ADD COLUMN IF NOT EXISTS payment_id UUID REFERENCES payments(id) ON DELETE SET NULL;
CREATE INDEX idx_referral_rewards_payment ON referral_rewards(payment_id);

CREATE UNIQUE INDEX idx_payments_gateway_ref ON payments(gateway_reference)
    WHERE gateway_reference IS NOT NULL;  -- cegah webhook diproses ganda
CREATE INDEX idx_payments_user ON payments(user_id);

-- Pilihan Subtes siswa yang MASIH MENUNGGU pembayaran (BARU) — enrollments
-- baru dibuat di webhook Payment SETELAH sukses, jadi pilihan subtes checkout
-- ditampung di sini dulu (per payment) sampai webhook memindahkannya ke
-- enrollment_subtes.
CREATE TABLE payment_subtes_pilihan (
    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    subtes_id UUID NOT NULL REFERENCES subtes(id) ON DELETE CASCADE,
    PRIMARY KEY (payment_id, subtes_id)
);

CREATE INDEX idx_payment_subtes_pilihan_payment ON payment_subtes_pilihan(payment_id);

-- Pilihan Jadwal Siswa (BARU, Oktober 2026 — PRD 7.5.8, migration
-- db/add_jadwal_pilihan.sql). Saklar per kelas, default MATI. Kalau menyala,
-- kelas.jadwal = OPSI slot; siswa memilih maks. 2 (berurutan) saat checkout,
-- Admin menetapkan jadwal akhir. Slot dirujuk lewat salinan {hari, jam_mulai}.
ALTER TABLE kelas ADD COLUMN jadwal_pilih_siswa BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE payments ADD COLUMN jadwal_pilihan JSONB;  -- ditampung dulu, disalin webhook ke enrollments
ALTER TABLE payments ADD CONSTRAINT payments_jadwal_pilihan_maks_2 CHECK (
    CASE
        WHEN jadwal_pilihan IS NULL THEN true
        WHEN jsonb_typeof(jadwal_pilihan) = 'array' THEN jsonb_array_length(jadwal_pilihan) <= 2
        ELSE false
    END
);

ALTER TABLE enrollments ADD COLUMN jadwal_pilihan JSONB;           -- [{hari, jam_mulai}] index 0 = Pilihan 1
ALTER TABLE enrollments ADD COLUMN jadwal_ditetapkan JSONB;        -- {hari, jam_mulai} hasil penetapan Admin
ALTER TABLE enrollments ADD COLUMN jadwal_ditetapkan_at TIMESTAMPTZ;

-- Pendaftaran MANUAL oleh Admin (BARU, Oktober 2026 — PRD 7.5.10, migration
-- db/add_enrollment_manual.sql). Siswa yang bayar di luar website didaftarkan
-- Admin tanpa baris payments (tanpa promo/poin/referral), tanpa override
-- kapasitas, alasan wajib, semua aksi tercatat di enrollment_manual_log.
-- ---- 1. Kolom baru di enrollments ------------------------------------------
ALTER TABLE enrollments ADD COLUMN sumber TEXT NOT NULL DEFAULT 'checkout';
ALTER TABLE enrollments ADD COLUMN nominal_dibayar INTEGER;  -- rupiah, informasi saja (bukan dasar honor/pendapatan)
ALTER TABLE enrollments ADD COLUMN dibuat_oleh UUID REFERENCES users(id) ON DELETE SET NULL;  -- Admin yang mendaftarkan (NULL = checkout)

ALTER TABLE enrollments ADD CONSTRAINT enrollments_sumber_valid
    CHECK (sumber IN ('checkout', 'manual'));
ALTER TABLE enrollments ADD CONSTRAINT enrollments_nominal_dibayar_nonneg
    CHECK (nominal_dibayar IS NULL OR nominal_dibayar >= 0);

-- ---- 2. Log audit -----------------------------------------------------------
CREATE TABLE enrollment_manual_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NOT NULL REFERENCES users(id),
    aksi TEXT NOT NULL CHECK (aksi IN ('daftar_siswa', 'tugaskan_mentor')),
    -- SET NULL: log tetap ada walau enrollment/kelas/akun dihapus (id ada di snapshot).
    enrollment_id UUID REFERENCES enrollments(id) ON DELETE SET NULL,
    kelas_id UUID REFERENCES kelas(id) ON DELETE SET NULL,
    siswa_id UUID REFERENCES users(id) ON DELETE SET NULL,
    metode_pembayaran TEXT
        CHECK (metode_pembayaran IS NULL
               OR metode_pembayaran IN ('transfer', 'tunai', 'mayar_luar', 'beasiswa', 'lainnya')),
    nominal INTEGER CHECK (nominal IS NULL OR nominal >= 0),
    alasan TEXT NOT NULL CHECK (length(btrim(alasan)) >= 10),
    snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- Kunci idempotensi dari klien (satu per pengisian form) — klik dobel /
    -- kirim ulang dengan request_id sama tidak membuat pendaftaran kedua.
    request_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT enrollment_manual_log_metode_daftar
        CHECK (aksi <> 'daftar_siswa' OR metode_pembayaran IS NOT NULL)
);

CREATE INDEX idx_enrollment_manual_log_enrollment ON enrollment_manual_log(enrollment_id);
CREATE INDEX idx_enrollment_manual_log_kelas ON enrollment_manual_log(kelas_id);
CREATE UNIQUE INDEX idx_enrollment_manual_log_request
    ON enrollment_manual_log(request_id) WHERE request_id IS NOT NULL;

-- RLS wajib aktif di semua tabel (CLAUDE.md) — tanpa policy: cuma service_role.
ALTER TABLE enrollment_manual_log ENABLE ROW LEVEL SECURITY;

-- Fondasi data honor mentor — Tahap A (BARU, Oktober 2026, migration
-- db/add_honor_fondasi.sql). Aditif saja. UI/API pengisinya BELUM dibangun
-- (Tahap B): penanda dibayar diisi lewat tandai-dibayar.sql hasil
-- scripts/laporan-honor-v2.ts (dijalankan SETELAH transfer), kolom keluar &
-- diskon lewat SQL Editor.
ALTER TABLE sesi_kelas ADD COLUMN dibayar_pada TIMESTAMPTZ;  -- NULL = honor sesi belum ditandai dibayar
ALTER TABLE sesi_kelas ADD COLUMN dibayar_batch TEXT;        -- periode bayar 'YYYY-MM', mis. '2026-10'
CREATE INDEX idx_sesi_kelas_dibayar_batch ON sesi_kelas(dibayar_batch) WHERE dibayar_pada IS NOT NULL;

ALTER TABLE enrollments ADD COLUMN tanggal_keluar TIMESTAMPTZ;  -- NULL = tidak (tercatat) keluar
ALTER TABLE enrollments ADD COLUMN alasan_keluar TEXT;
ALTER TABLE enrollments ADD COLUMN diskon_dari_mentor BOOLEAN NOT NULL DEFAULT false;  -- true = dasar honor = harga dibayar
ALTER TABLE enrollments ADD CONSTRAINT enrollments_alasan_keluar_valid
    CHECK (alasan_keluar IS NULL
           OR alasan_keluar IN ('refund', 'pindah_kelas', 'pindah_mode', 'dikeluarkan_admin', 'lainnya'));

-- ---- 3. Daftarkan siswa manual (SATU transaksi) ----------------------------
-- enrollment 'lunas' (sumber='manual') + enrollment_subtes + sesi_kelas
-- 1..jumlah_sesi + log. Gagal di langkah mana pun = semuanya batal.
-- Baris kelas dikunci FOR NO KEY UPDATE supaya dua pendaftaran manual
-- bersamaan ke kelas yang sama bergantian (kunci ini bentrok dengan dirinya
-- sendiri) dan tidak bisa sama-sama lolos cek kapasitas — hitungan 'lunas'
-- dibaca SETELAH kunci didapat (READ COMMITTED: snapshot baru per statement,
-- jadi pemanggil kedua melihat enrollment pemanggil pertama). Sengaja bukan
-- FOR UPDATE: FOR NO KEY UPDATE tidak menahan FOR KEY SHARE yang dipakai cek
-- FK saat checkout/webhook menulis enrollments ke kelas ini.
--
-- sesi_kelas dibentuk SAMA PERSIS dengan lib/absensi/generateSesiKelas.ts
-- (enrollment_id, nomor_sesi 1..N, kolom lain default) — diulang di SQL
-- karena helper JS tidak bisa ikut transaksi ini.
--
-- Validasi peran (siswa aktif, mentor offline layak, pool subtes) dilakukan
-- di app/api/admin/enrollment-manual; di sini lapis terakhir yang menyangkut
-- integritas data (duplikat, kapasitas, idempotensi).
--
-- Checkout yang masih MENUNGGU bayar (payments 'menunggu', link belum
-- kedaluwarsa) untuk siswa+kelas yang sama juga ditolak: kalau siswa tetap
-- membayar link itu, webhook akan menimpa baris manual ini dan siswa membayar
-- dua kali. payments tidak punya kolom kedaluwarsa — batasnya dibuat_pada +
-- p_payment_kedaluwarsa_jam (dikirim API dari PAYMENT_EXPIRY_HOURS,
-- lib/payment/mayarLogic.ts). payments HANYA dibaca, tidak pernah diubah.
--
-- Idempotensi request_id: dikunci dengan pg_advisory_xact_lock (per
-- request_id, lepas otomatis di akhir transaksi) SEBELUM kunci kelas, supaya
-- request_id yang sama untuk kelas BERBEDA juga bergantian. request_id yang
-- sudah tercatat untuk siswa+kelas yang sama -> 'sudah_diproses'; untuk
-- siswa/kelas lain -> 'request_id_bentrok' (bukan error UNIQUE / HTTP 500).
-- Urutan kunci selalu request_id lalu kelas, jadi tidak ada deadlock.
--
-- status hasil: 'dibuat' | 'sudah_diproses' (request_id sama) | 'duplikat'
-- | 'payment_menunggu' | 'penuh' | 'kelas_tidak_ada' | 'mentor_sama_dengan_siswa'
-- | 'request_id_bentrok'.
CREATE OR REPLACE FUNCTION daftar_siswa_manual(
    p_admin_id UUID,
    p_siswa_id UUID,
    p_kelas_id UUID,
    p_subtes_ids UUID[],
    p_mentor_offline_id UUID,
    p_lokasi_lat DECIMAL,
    p_lokasi_lng DECIMAL,
    p_metode TEXT,
    p_nominal INTEGER,
    p_alasan TEXT,
    p_request_id UUID,
    p_payment_kedaluwarsa_jam INTEGER
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_kelas kelas%ROWTYPE;
    v_existing enrollments%ROWTYPE;
    v_log enrollment_manual_log%ROWTYPE;
    v_lunas INT;
    v_enrollment enrollments%ROWTYPE;
    v_subtes UUID[] := coalesce(p_subtes_ids, ARRAY[]::UUID[]);
BEGIN
    -- Akun multi-role (Student + Mentor) tidak boleh jadi mentor dirinya sendiri.
    IF p_mentor_offline_id IS NOT NULL AND p_mentor_offline_id = p_siswa_id THEN
        RETURN jsonb_build_object('status', 'mentor_sama_dengan_siswa');
    END IF;

    -- Idempotensi — dicek SETELAH kunci request_id supaya permintaan kembar
    -- yang menunggu kunci melihat log milik permintaan pertama.
    IF p_request_id IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('daftar_siswa_manual:' || p_request_id::text, 0));
        SELECT * INTO v_log FROM enrollment_manual_log WHERE request_id = p_request_id;
        IF FOUND THEN
            IF v_log.siswa_id IS NOT DISTINCT FROM p_siswa_id AND v_log.kelas_id IS NOT DISTINCT FROM p_kelas_id THEN
                RETURN jsonb_build_object('status', 'sudah_diproses', 'enrollment_id', v_log.enrollment_id);
            END IF;
            RETURN jsonb_build_object('status', 'request_id_bentrok');
        END IF;
    END IF;

    SELECT * INTO v_kelas FROM kelas WHERE id = p_kelas_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'kelas_tidak_ada');
    END IF;

    SELECT * INTO v_existing FROM enrollments
    WHERE user_id = p_siswa_id AND kelas_id = p_kelas_id;
    IF FOUND THEN
        RETURN jsonb_build_object(
            'status', 'duplikat',
            'enrollment_id', v_existing.id,
            'status_pembayaran', v_existing.status_pembayaran
        );
    END IF;

    IF EXISTS (
        SELECT 1 FROM payments
        WHERE user_id = p_siswa_id
          AND item_type = 'kelas'
          AND item_id = p_kelas_id
          AND status = 'menunggu'
          -- NULL = fail-closed: semua payment 'menunggu' dianggap masih berlaku.
          AND (p_payment_kedaluwarsa_jam IS NULL
               OR dibuat_pada > now() - make_interval(hours => p_payment_kedaluwarsa_jam))
    ) THEN
        RETURN jsonb_build_object('status', 'payment_menunggu');
    END IF;

    SELECT count(*) INTO v_lunas FROM enrollments
    WHERE kelas_id = p_kelas_id AND status_pembayaran = 'lunas';
    IF v_lunas >= v_kelas.kapasitas THEN
        RETURN jsonb_build_object('status', 'penuh', 'kapasitas', v_kelas.kapasitas, 'terisi', v_lunas);
    END IF;

    BEGIN
        INSERT INTO enrollments (
            user_id, kelas_id, status_pembayaran, sumber, nominal_dibayar, dibuat_oleh,
            mentor_offline_id, lokasi_siswa_lat, lokasi_siswa_lng
        )
        VALUES (
            p_siswa_id, p_kelas_id, 'lunas', 'manual', p_nominal, p_admin_id,
            p_mentor_offline_id, p_lokasi_lat, p_lokasi_lng
        )
        RETURNING * INTO v_enrollment;
    EXCEPTION WHEN unique_violation THEN
        -- Checkout siswa yang lunas di detik yang sama (webhook tidak mengunci kelas).
        RETURN jsonb_build_object('status', 'duplikat');
    END;

    INSERT INTO enrollment_subtes (enrollment_id, subtes_id)
    SELECT v_enrollment.id, s FROM unnest(v_subtes) AS s
    ON CONFLICT DO NOTHING;

    IF v_kelas.jumlah_sesi > 0 THEN
        INSERT INTO sesi_kelas (enrollment_id, nomor_sesi)
        SELECT v_enrollment.id, n FROM generate_series(1, v_kelas.jumlah_sesi) AS n;
    END IF;

    INSERT INTO enrollment_manual_log (
        admin_id, aksi, enrollment_id, kelas_id, siswa_id,
        metode_pembayaran, nominal, alasan, snapshot, request_id
    )
    VALUES (
        p_admin_id, 'daftar_siswa', v_enrollment.id, p_kelas_id, p_siswa_id,
        p_metode, p_nominal, btrim(p_alasan),
        jsonb_build_object(
            -- TANPA lokasi siswa: log ini permanen (bertahan walau akun dihapus),
            -- koordinat anak tidak boleh ikut tersimpan di sini.
            'enrollment', to_jsonb(v_enrollment) - 'lokasi_siswa_lat' - 'lokasi_siswa_lng',
            'subtes_ids', to_jsonb(v_subtes),
            'jumlah_sesi', v_kelas.jumlah_sesi,
            'kelas', jsonb_build_object(
                'nama', v_kelas.nama,
                'harga', v_kelas.harga,
                'kapasitas', v_kelas.kapasitas,
                'terisi_sebelum', v_lunas
            )
        ),
        p_request_id
    );

    RETURN jsonb_build_object(
        'status', 'dibuat',
        'enrollment_id', v_enrollment.id,
        'jumlah_sesi', v_kelas.jumlah_sesi
    );
END $$;

REVOKE ALL ON FUNCTION daftar_siswa_manual(UUID, UUID, UUID, UUID[], UUID, DECIMAL, DECIMAL, TEXT, INTEGER, TEXT, UUID, INTEGER)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION daftar_siswa_manual(UUID, UUID, UUID, UUID[], UUID, DECIMAL, DECIMAL, TEXT, INTEGER, TEXT, UUID, INTEGER)
    TO service_role;

-- ---- 4. Ubah mentor offline satu enrollment (SATU transaksi) ---------------
-- Enrollment dikunci FOR UPDATE. Mentor baru wajib role mentor 'active' dan
-- bisa_offline (kecocokan mapel dicek di API). Sesi yang sudah ditandai mentor
-- lama TIDAK diubah (sesi_kelas.mentor_id tetap mencatat siapa yang mengajar).
--
-- status hasil: 'diubah' | 'tidak_ditemukan' | 'bukan_offline' | 'belum_lunas'
-- | 'sama' | 'mentor_tidak_valid' | 'mentor_sama_dengan_siswa'.
CREATE OR REPLACE FUNCTION ubah_mentor_offline_manual(
    p_admin_id UUID,
    p_enrollment_id UUID,
    p_mentor_baru UUID,
    p_alasan TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_enrollment enrollments%ROWTYPE;
    v_mode mode_pembelajaran;
BEGIN
    SELECT * INTO v_enrollment FROM enrollments WHERE id = p_enrollment_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;

    SELECT mode_pembelajaran INTO v_mode FROM kelas WHERE id = v_enrollment.kelas_id;
    IF v_mode IS DISTINCT FROM 'offline' THEN
        RETURN jsonb_build_object('status', 'bukan_offline');
    END IF;
    IF v_enrollment.status_pembayaran <> 'lunas' THEN
        RETURN jsonb_build_object('status', 'belum_lunas');
    END IF;
    IF p_mentor_baru = v_enrollment.user_id THEN
        RETURN jsonb_build_object('status', 'mentor_sama_dengan_siswa');
    END IF;
    IF v_enrollment.mentor_offline_id IS NOT DISTINCT FROM p_mentor_baru THEN
        RETURN jsonb_build_object('status', 'sama');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM user_roles ur
        JOIN mentor_profiles mp ON mp.user_id = ur.user_id
        WHERE ur.user_id = p_mentor_baru
          AND ur.role_type = 'mentor' AND ur.status = 'active'
          AND mp.bisa_offline = true
    ) THEN
        RETURN jsonb_build_object('status', 'mentor_tidak_valid');
    END IF;

    UPDATE enrollments SET mentor_offline_id = p_mentor_baru WHERE id = p_enrollment_id;

    INSERT INTO enrollment_manual_log (
        admin_id, aksi, enrollment_id, kelas_id, siswa_id, alasan, snapshot
    )
    VALUES (
        p_admin_id, 'tugaskan_mentor', p_enrollment_id, v_enrollment.kelas_id, v_enrollment.user_id,
        btrim(p_alasan),
        jsonb_build_object(
            'mentor_offline_id_lama', v_enrollment.mentor_offline_id,
            'mentor_offline_id_baru', p_mentor_baru
        )
    );

    RETURN jsonb_build_object(
        'status', 'diubah',
        'mentor_lama', v_enrollment.mentor_offline_id,
        'kelas_id', v_enrollment.kelas_id,
        'siswa_id', v_enrollment.user_id
    );
END $$;

REVOKE ALL ON FUNCTION ubah_mentor_offline_manual(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ubah_mentor_offline_manual(UUID, UUID, UUID, TEXT) TO service_role;

-- ============================================================================
-- KONTEN BEASISWA / INTERNSHIP / EVENT (Bagian 7 — FR-7.x)
-- ============================================================================

CREATE TABLE konten_info (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tipe konten_info_tipe NOT NULL,
    judul VARCHAR(255) NOT NULL,
    deskripsi TEXT,                      -- ringkasan singkat, dipakai di card
    deskripsi_lengkap TEXT,              -- konten detail, dipakai di halaman detail (fallback ke deskripsi kalau kosong)
    link_pendaftaran TEXT,               -- URL eksternal tujuan "Daftar Sekarang"
    deadline DATE,
    target_filter JSONB,                 -- kriteria personalisasi (jurusan/PTN)
    status konten_info_status NOT NULL DEFAULT 'aktif',
    dibuat_oleh_admin_id UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE konten_info_interactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    konten_info_id UUID NOT NULL REFERENCES konten_info(id) ON DELETE CASCADE,
    jenis interaksi_konten_jenis NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, konten_info_id, jenis)
);

-- ============================================================================
-- AI MENTOR & AI PEMBUAT SOAL (Bagian 7.7, BR-17/BR-18/BR-21/BR-22)
-- ============================================================================

CREATE TABLE ai_mentor_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pertanyaan TEXT NOT NULL,
    jawaban TEXT NOT NULL,
    eskalasi_bool BOOLEAN NOT NULL DEFAULT false,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Data kampanye iklan (BARU) — input MANUAL oleh Admin, karena belum ada
-- integrasi API ke Meta/TikTok Ads Manager (dianggap belum perlu di Fase 1)
CREATE TYPE platform_iklan AS ENUM ('meta', 'tiktok', 'lainnya');

CREATE TABLE campaign_data (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama_campaign VARCHAR(255) NOT NULL,
    platform platform_iklan NOT NULL,
    periode_mulai DATE NOT NULL,
    periode_selesai DATE NOT NULL,
    biaya DECIMAL(12,2),
    reach INT,
    klik INT,
    leads_dihasilkan INT,          -- estimasi manual Admin, dari data Ads Manager
    catatan TEXT,
    dicatat_oleh_id UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_campaign_data_periode ON campaign_data(periode_mulai, periode_selesai);

CREATE TYPE konten_sumber AS ENUM ('ai_generated', 'upload_mentor');

CREATE TABLE soal_ai (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    kelas_id UUID REFERENCES kelas(id),   -- NULL kalau soal generik lintas kelas (mis. bank tryout)
    konsep_sumber TEXT NOT NULL,          -- referensi konsep, BUKAN teks sumber asli (BR-18)
    redaksi TEXT NOT NULL,
    jawaban TEXT NOT NULL,
    pembahasan TEXT NOT NULL,
    tingkat_kesulitan soal_ai_kesulitan NOT NULL,
    estimasi_waktu_detik INT NOT NULL,
    versi INT NOT NULL DEFAULT 1,
    sumber konten_sumber NOT NULL DEFAULT 'ai_generated',  -- BR-31: manual mentor = auto-published
    status soal_ai_status NOT NULL DEFAULT 'draft',  -- wajib direview dulu KALAU sumber='ai_generated' (BR-17/BR-31)
    dibuat_oleh_id UUID REFERENCES users(id),  -- mentor yang upload manual; NULL kalau AI-generated
    direview_oleh_id UUID REFERENCES users(id),
    tanggal_review TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Materi belajar (BARU, BR-31): sama pola dengan soal_ai — bisa AI-generated (wajib review)
-- atau upload manual mentor (auto-published)
CREATE TYPE materi_tipe AS ENUM ('video', 'dokumen', 'rangkuman_teks');

CREATE TABLE materi (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kelas_id UUID NOT NULL REFERENCES kelas(id),
    subtes_id UUID REFERENCES subtes(id),
    judul VARCHAR(255) NOT NULL,
    tipe materi_tipe NOT NULL,
    konten TEXT,                          -- rangkuman teks, atau URL video/dokumen
    sumber konten_sumber NOT NULL DEFAULT 'ai_generated',
    status soal_ai_status NOT NULL DEFAULT 'draft',  -- reuse enum status yang sama (draft/published/ditolak)
    dibuat_oleh_id UUID REFERENCES users(id),
    direview_oleh_id UUID REFERENCES users(id),
    tanggal_review TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_materi_kelas ON materi(kelas_id);
CREATE INDEX idx_materi_status ON materi(status) WHERE status = 'draft';
CREATE INDEX idx_soal_ai_status ON soal_ai(status) WHERE status = 'draft';

-- Lead Capture tahap 1 (BARU, Oktober 2026 — PRD 7.4.6 / BR-38, migration
-- db/add_leads.sql). Nomor WhatsApp pengunjung Assessment gratis yang setuju
-- dihubungi. Kolom utm_* assessments ada di CREATE TABLE assessments di atas.
-- ---- leads -------------------------------------------------------------------
CREATE TABLE leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    no_wa VARCHAR(20) NOT NULL UNIQUE,              -- selalu 628xxxxxxxxx (lib/shared/noWa.ts)
    nama VARCHAR(100),                              -- opsional, diisi pengunjung sendiri
    sumber TEXT NOT NULL,
    -- SET NULL: lead tetap ada walau assessment/akun dihapus.
    assessment_id UUID REFERENCES assessments(id) ON DELETE SET NULL,
    anonymous_trial_id UUID,                        -- cookie dm_trial_id saat submit (tamu)
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    -- Atribusi first-touch (cookie dm_attr) dari submit PERTAMA — tidak ditimpa.
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    utm_content TEXT,
    fbclid TEXT,
    -- Persetujuan dihubungi via WhatsApp (BR-38): wajib true, versi teks dari server.
    consent_wa BOOLEAN NOT NULL,
    consent_versi TEXT NOT NULL,
    consent_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'baru',
    catatan TEXT,
    jumlah_submit INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE leads ADD CONSTRAINT leads_no_wa_format CHECK (no_wa ~ '^628[0-9]{8,12}$');
ALTER TABLE leads ADD CONSTRAINT leads_sumber_valid CHECK (sumber IN ('assessment_snbp'));
ALTER TABLE leads ADD CONSTRAINT leads_consent_wa_wajib CHECK (consent_wa = true);
ALTER TABLE leads ADD CONSTRAINT leads_status_valid
    CHECK (status IN ('baru', 'dihubungi', 'daftar', 'tidak_tertarik'));
ALTER TABLE leads ADD CONSTRAINT leads_jumlah_submit_positif CHECK (jumlah_submit >= 1);

CREATE INDEX idx_leads_status ON leads(status);
CREATE INDEX idx_leads_created_at ON leads(created_at DESC);
CREATE INDEX idx_leads_utm_campaign ON leads(utm_campaign) WHERE utm_campaign IS NOT NULL;
CREATE INDEX idx_leads_assessment ON leads(assessment_id) WHERE assessment_id IS NOT NULL;

-- ---- Audit perubahan status lead ---------------------------------------------
CREATE TABLE lead_status_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    admin_id UUID REFERENCES users(id) ON DELETE SET NULL,
    status_lama TEXT NOT NULL,
    status_baru TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_lead_status_log_lead ON lead_status_log(lead_id, created_at DESC);

-- ---- Rate limit POST /api/leads -----------------------------------------
-- kunci: 'trial:<uuid>' atau 'ip:<hmac-sha256>' — IP mentah tidak disimpan.
-- Baris > 1 hari dibersihkan oleh aplikasi saat ada percobaan baru.
CREATE TABLE lead_rate_limit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kunci TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_lead_rate_limit_kunci ON lead_rate_limit(kunci, created_at DESC);

-- RLS wajib aktif di semua tabel (CLAUDE.md) — tanpa policy: cuma service_role.
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_status_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_rate_limit ENABLE ROW LEVEL SECURITY;

-- ---- simpan_lead: insert-or-update atomik --------------------------------
-- Nomor baru  -> baris baru (consent_at = now()).
-- Nomor lama  -> jumlah_submit + 1, updated_at = now(), assessment_id terbaru
--                (kalau dikirim). UTM, fbclid, consent, sumber, status TIDAK
--                diubah. nama / user_id / anonymous_trial_id cuma diisi kalau
--                sebelumnya kosong.
-- Mengembalikan {"baru": true|false}; aplikasi TIDAK meneruskannya ke klien.
CREATE OR REPLACE FUNCTION simpan_lead(
    p_no_wa TEXT,
    p_nama TEXT,
    p_sumber TEXT,
    p_assessment_id UUID,
    p_anonymous_trial_id UUID,
    p_user_id UUID,
    p_utm_source TEXT,
    p_utm_medium TEXT,
    p_utm_campaign TEXT,
    p_utm_content TEXT,
    p_fbclid TEXT,
    p_consent_versi TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_baru BOOLEAN;
BEGIN
    INSERT INTO leads (
        no_wa, nama, sumber, assessment_id, anonymous_trial_id, user_id,
        utm_source, utm_medium, utm_campaign, utm_content, fbclid,
        consent_wa, consent_versi, consent_at
    ) VALUES (
        p_no_wa, NULLIF(btrim(p_nama), ''), p_sumber, p_assessment_id, p_anonymous_trial_id, p_user_id,
        p_utm_source, p_utm_medium, p_utm_campaign, p_utm_content, p_fbclid,
        true, p_consent_versi, now()
    )
    ON CONFLICT (no_wa) DO UPDATE SET
        assessment_id      = COALESCE(EXCLUDED.assessment_id, leads.assessment_id),
        nama               = COALESCE(leads.nama, EXCLUDED.nama),
        user_id            = COALESCE(leads.user_id, EXCLUDED.user_id),
        anonymous_trial_id = COALESCE(leads.anonymous_trial_id, EXCLUDED.anonymous_trial_id),
        jumlah_submit      = leads.jumlah_submit + 1,
        updated_at         = now()
    RETURNING (xmax = 0) INTO v_baru;

    RETURN jsonb_build_object('baru', v_baru);
END;
$$;

REVOKE ALL ON FUNCTION simpan_lead(TEXT, TEXT, TEXT, UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION simpan_lead(TEXT, TEXT, TEXT, UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
    TO service_role;

-- ============================================================================
-- STUDIO SOAL SNBT TAHAP 1 (PRD 7.7 revisi, BR-37, Bagian 13)
-- ============================================================================
-- Disalin APA ADANYA dari db/add_studio_soal.sql (sumber utama — ubah di sana
-- dulu, lalu salin ulang ke sini). Desain: docs/design/studio-soal-snbt-tahap1.md.

-- ============================================================================
-- 1. TABEL
-- ============================================================================

-- Topik/bab per subtes — opsional dipakai di soal. Nama unik per subtes
-- (tanpa membedakan huruf besar-kecil & spasi tepi).
CREATE TABLE IF NOT EXISTS soal_topik (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    nama VARCHAR(100) NOT NULL,
    dibuat_oleh_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Stimulus (bacaan/tabel; gambar menyusul di PR 7) yang dipakai banyak soal.
-- Satu baris = satu VERSI; keluarga_id sama untuk semua versi.
CREATE TABLE IF NOT EXISTS soal_stimulus (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    keluarga_id UUID NOT NULL DEFAULT gen_random_uuid(),
    versi INT NOT NULL DEFAULT 1,
    menggantikan_id UUID REFERENCES soal_stimulus(id),
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    judul_internal VARCHAR(150) NOT NULL,             -- hanya untuk mentor, tidak tampil ke siswa
    konten JSONB NOT NULL DEFAULT '{"v": 1, "blok": []}'::jsonb,
    sumber_rujukan TEXT NOT NULL DEFAULT '',          -- WAJIB saat diajukan: "Buatan sendiri" / nama sumber (BR-18)
    status TEXT NOT NULL DEFAULT 'draf',
    penulis_id UUID NOT NULL REFERENCES users(id),
    peninjau_id UUID REFERENCES users(id),
    diajukan_pada TIMESTAMPTZ,
    ditinjau_pada TIMESTAMPTZ,
    alasan_tolak TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Bank soal. Satu baris = satu VERSI soal. `konten` = bagian yang boleh dilihat
-- siswa; `kunci` = RAHASIA (Tahap 2: API siswa tidak pernah memilih kolom ini).
CREATE TABLE IF NOT EXISTS soal_bank (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    keluarga_id UUID NOT NULL DEFAULT gen_random_uuid(),
    versi INT NOT NULL DEFAULT 1,
    menggantikan_id UUID REFERENCES soal_bank(id),
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    topik_id UUID REFERENCES soal_topik(id) ON DELETE SET NULL,
    stimulus_id UUID REFERENCES soal_stimulus(id),    -- NULL = soal mandiri
    urutan_dalam_stimulus SMALLINT,
    tipe TEXT NOT NULL,                               -- pilihan_ganda | majemuk_kompleks | isian
    redaksi TEXT NOT NULL DEFAULT '',
    konten JSONB NOT NULL DEFAULT '{"v": 1}'::jsonb,
    kunci JSONB NOT NULL DEFAULT '{"v": 1}'::jsonb,
    pembahasan TEXT NOT NULL DEFAULT '',
    sumber_rujukan TEXT,                              -- opsional untuk soal (K4)
    tingkat_kesulitan TEXT NOT NULL DEFAULT 'sedang',
    level_kognitif SMALLINT,                          -- TKA 1/2/3, opsional, tidak tampil di UI Tahap 1
    estimasi_waktu_detik INT,
    aturan_skor TEXT NOT NULL DEFAULT 'semua_benar',  -- diperluas nanti (skor parsial) cukup lewat CHECK
    bobot NUMERIC(5,2) NOT NULL DEFAULT 1,
    sumber TEXT NOT NULL DEFAULT 'manual',            -- diperluas nanti ('ai') cukup lewat CHECK
    status TEXT NOT NULL DEFAULT 'draf',
    penulis_id UUID NOT NULL REFERENCES users(id),
    peninjau_id UUID REFERENCES users(id),
    diajukan_pada TIMESTAMPTZ,
    ditinjau_pada TIMESTAMPTZ,
    alasan_tolak TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Paket = kumpulan soal berurutan (satu subtes). Satu baris = satu VERSI paket.
CREATE TABLE IF NOT EXISTS paket_soal (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    keluarga_id UUID NOT NULL DEFAULT gen_random_uuid(),
    versi INT NOT NULL DEFAULT 1,
    menggantikan_id UUID REFERENCES paket_soal(id),
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    judul VARCHAR(150) NOT NULL,
    deskripsi TEXT,
    durasi_menit SMALLINT,                            -- opsional
    status TEXT NOT NULL DEFAULT 'draf',
    pembuat_id UUID NOT NULL REFERENCES users(id),
    dipublikasikan_pada TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Isi paket. Menunjuk VERSI soal spesifik (paket terbit tetap memakai versi
-- lama walau soalnya punya versi baru).
CREATE TABLE IF NOT EXISTS paket_soal_item (
    paket_id UUID NOT NULL REFERENCES paket_soal(id) ON DELETE CASCADE,
    soal_id UUID NOT NULL REFERENCES soal_bank(id) ON DELETE RESTRICT,
    urutan SMALLINT NOT NULL,
    PRIMARY KEY (paket_id, soal_id)
);

-- Log audit semua aksi tinjau/publikasi. Tanpa FK ke objek supaya log tetap
-- ada walau objeknya dihapus (draf yang pernah diajukan memang tidak bisa
-- dihapus, lihat trigger).
CREATE TABLE IF NOT EXISTS soal_tinjauan_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    objek_jenis TEXT NOT NULL,
    objek_id UUID NOT NULL,
    aktor_id UUID NOT NULL REFERENCES users(id),
    peran TEXT NOT NULL,
    aksi TEXT NOT NULL,
    alasan TEXT,
    jumlah_peninjau_eligible INT,                     -- diisi untuk ajukan & publikasi_admin
    snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 2. CONSTRAINT
-- ============================================================================
-- Panjang teks: Postgres length() pada UTF-8 menghitung karakter (code point)
-- = [...str].length di JS (lib/shared/studio-soal). Trim memakai spasi, tab,
-- CR, LF.
--
-- Kelengkapan isi (5 opsi, kunci, 2–6 pernyataan, 1–5 rumpang, pembahasan,
-- sumber rujukan stimulus) hanya DIWAJIBKAN untuk status yang sudah melewati
-- pengajuan (diajukan/terpublikasi/digantikan) — draf, ditolak, diarsipkan
-- boleh belum lengkap. Validasi lengkap ada di validator aplikasi
-- (lib/shared/studio-soal/validasiSoal.ts); CHECK di sini jaring pengaman.
-- CASE dipakai supaya jsonb_array_length tidak pernah dipanggil pada non-array.

-- ---- soal_topik ----
ALTER TABLE soal_topik DROP CONSTRAINT IF EXISTS soal_topik_nama_valid;
ALTER TABLE soal_topik ADD CONSTRAINT soal_topik_nama_valid
    CHECK (length(btrim(nama, E' \t\r\n')) BETWEEN 2 AND 100);

-- ---- soal_stimulus ----
ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_keluarga_versi_unik;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_keluarga_versi_unik UNIQUE (keluarga_id, versi);

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_versi_valid;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_versi_valid
    CHECK (versi >= 1 AND (versi = 1) = (menggantikan_id IS NULL));

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_status_valid;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_status_valid
    CHECK (status IN ('draf', 'diajukan', 'terpublikasi', 'ditolak', 'digantikan', 'diarsipkan'));

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_judul_valid;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_judul_valid
    CHECK (length(btrim(judul_internal, E' \t\r\n')) BETWEEN 3 AND 150);

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_sumber_rujukan_valid;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_sumber_rujukan_valid
    CHECK (length(sumber_rujukan) <= 300
           AND (status NOT IN ('diajukan', 'terpublikasi', 'digantikan') OR length(btrim(sumber_rujukan, E' \t\r\n')) >= 3));

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_konten_bentuk;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_konten_bentuk
    CHECK (CASE WHEN jsonb_typeof(konten) = 'object' AND jsonb_typeof(konten->'blok') = 'array'
                THEN jsonb_array_length(konten->'blok') <= 20
                     AND (status NOT IN ('diajukan', 'terpublikasi', 'digantikan') OR jsonb_array_length(konten->'blok') >= 1)
                ELSE false END);

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_alasan_tolak;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_alasan_tolak
    CHECK (status <> 'ditolak' OR length(btrim(coalesce(alasan_tolak, ''), E' \t\r\n')) >= 10);

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_diajukan_valid;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_diajukan_valid
    CHECK (status <> 'diajukan' OR diajukan_pada IS NOT NULL);

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_peninjau_bukan_penulis;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_peninjau_bukan_penulis
    CHECK (peninjau_id IS NULL OR peninjau_id <> penulis_id);

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_terbit_ditinjau;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_terbit_ditinjau
    CHECK (status NOT IN ('terpublikasi', 'digantikan') OR (peninjau_id IS NOT NULL AND ditinjau_pada IS NOT NULL));

-- ---- soal_bank ----
ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_keluarga_versi_unik;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_keluarga_versi_unik UNIQUE (keluarga_id, versi);

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_versi_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_versi_valid
    CHECK (versi >= 1 AND (versi = 1) = (menggantikan_id IS NULL));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_status_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_status_valid
    CHECK (status IN ('draf', 'diajukan', 'terpublikasi', 'ditolak', 'digantikan', 'diarsipkan'));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_tipe_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_tipe_valid
    CHECK (tipe IN ('pilihan_ganda', 'majemuk_kompleks', 'isian'));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_kesulitan_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_kesulitan_valid
    CHECK (tingkat_kesulitan IN ('mudah', 'sedang', 'hots'));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_level_kognitif_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_level_kognitif_valid
    CHECK (level_kognitif IS NULL OR level_kognitif BETWEEN 1 AND 3);

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_estimasi_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_estimasi_valid
    CHECK (estimasi_waktu_detik IS NULL OR estimasi_waktu_detik BETWEEN 10 AND 1800);

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_aturan_skor_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_aturan_skor_valid
    CHECK (aturan_skor IN ('semua_benar'));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_bobot_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_bobot_valid CHECK (bobot > 0);

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_sumber_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_sumber_valid CHECK (sumber IN ('manual'));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_sumber_rujukan_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_sumber_rujukan_valid
    CHECK (sumber_rujukan IS NULL OR length(sumber_rujukan) <= 300);

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_redaksi_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_redaksi_valid
    CHECK (length(redaksi) <= 5000
           AND (status NOT IN ('diajukan', 'terpublikasi', 'digantikan') OR length(btrim(redaksi, E' \t\r\n')) >= 1));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_pembahasan_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_pembahasan_valid
    CHECK (length(pembahasan) <= 10000
           AND (status NOT IN ('diajukan', 'terpublikasi', 'digantikan') OR length(btrim(pembahasan, E' \t\r\n')) >= 10));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_stimulus_urutan;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_stimulus_urutan
    CHECK ((stimulus_id IS NULL) = (urutan_dalam_stimulus IS NULL)
           AND (urutan_dalam_stimulus IS NULL OR urutan_dalam_stimulus BETWEEN 1 AND 50));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_json_objek;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_json_objek
    CHECK (jsonb_typeof(konten) = 'object' AND jsonb_typeof(kunci) = 'object');

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_bentuk_pg;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_bentuk_pg
    CHECK (tipe <> 'pilihan_ganda' OR status NOT IN ('diajukan', 'terpublikasi', 'digantikan') OR (
        CASE WHEN jsonb_typeof(konten->'opsi') = 'array'
             THEN jsonb_array_length(konten->'opsi') = 5
                  AND coalesce(kunci->>'opsi', '') IN ('A', 'B', 'C', 'D', 'E')
             ELSE false END));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_bentuk_majemuk;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_bentuk_majemuk
    CHECK (tipe <> 'majemuk_kompleks' OR status NOT IN ('diajukan', 'terpublikasi', 'digantikan') OR (
        CASE WHEN jsonb_typeof(konten->'label_kolom') = 'array'
                  AND jsonb_typeof(konten->'pernyataan') = 'array'
                  AND jsonb_typeof(kunci->'per_baris') = 'object'
             THEN jsonb_array_length(konten->'label_kolom') = 2
                  AND length(btrim(coalesce(konten->'label_kolom'->>0, ''), E' \t\r\n')) > 0
                  AND length(btrim(coalesce(konten->'label_kolom'->>1, ''), E' \t\r\n')) > 0
                  AND jsonb_array_length(konten->'pernyataan') BETWEEN 2 AND 6
             ELSE false END));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_bentuk_isian;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_bentuk_isian
    CHECK (tipe <> 'isian' OR status NOT IN ('diajukan', 'terpublikasi', 'digantikan') OR (
        CASE WHEN jsonb_typeof(konten->'rumpang') = 'array' AND jsonb_typeof(kunci->'rumpang') = 'object'
             THEN jsonb_array_length(konten->'rumpang') BETWEEN 1 AND 5
             ELSE false END));

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_alasan_tolak;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_alasan_tolak
    CHECK (status <> 'ditolak' OR length(btrim(coalesce(alasan_tolak, ''), E' \t\r\n')) >= 10);

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_diajukan_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_diajukan_valid
    CHECK (status <> 'diajukan' OR diajukan_pada IS NOT NULL);

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_peninjau_bukan_penulis;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_peninjau_bukan_penulis
    CHECK (peninjau_id IS NULL OR peninjau_id <> penulis_id);

ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_terbit_ditinjau;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_terbit_ditinjau
    CHECK (status NOT IN ('terpublikasi', 'digantikan') OR (peninjau_id IS NOT NULL AND ditinjau_pada IS NOT NULL));

-- ---- paket_soal ----
ALTER TABLE paket_soal DROP CONSTRAINT IF EXISTS paket_soal_keluarga_versi_unik;
ALTER TABLE paket_soal ADD CONSTRAINT paket_soal_keluarga_versi_unik UNIQUE (keluarga_id, versi);

ALTER TABLE paket_soal DROP CONSTRAINT IF EXISTS paket_soal_versi_valid;
ALTER TABLE paket_soal ADD CONSTRAINT paket_soal_versi_valid
    CHECK (versi >= 1 AND (versi = 1) = (menggantikan_id IS NULL));

ALTER TABLE paket_soal DROP CONSTRAINT IF EXISTS paket_soal_status_valid;
ALTER TABLE paket_soal ADD CONSTRAINT paket_soal_status_valid
    CHECK (status IN ('draf', 'menunggu_soal', 'terpublikasi', 'digantikan', 'diarsipkan'));

ALTER TABLE paket_soal DROP CONSTRAINT IF EXISTS paket_soal_judul_valid;
ALTER TABLE paket_soal ADD CONSTRAINT paket_soal_judul_valid
    CHECK (length(btrim(judul, E' \t\r\n')) BETWEEN 3 AND 150);

ALTER TABLE paket_soal DROP CONSTRAINT IF EXISTS paket_soal_deskripsi_valid;
ALTER TABLE paket_soal ADD CONSTRAINT paket_soal_deskripsi_valid
    CHECK (deskripsi IS NULL OR length(deskripsi) <= 500);

ALTER TABLE paket_soal DROP CONSTRAINT IF EXISTS paket_soal_durasi_valid;
ALTER TABLE paket_soal ADD CONSTRAINT paket_soal_durasi_valid
    CHECK (durasi_menit IS NULL OR durasi_menit BETWEEN 1 AND 300);

ALTER TABLE paket_soal DROP CONSTRAINT IF EXISTS paket_soal_terbit_valid;
ALTER TABLE paket_soal ADD CONSTRAINT paket_soal_terbit_valid
    CHECK (status NOT IN ('terpublikasi', 'digantikan') OR dipublikasikan_pada IS NOT NULL);

-- ---- paket_soal_item ----
ALTER TABLE paket_soal_item DROP CONSTRAINT IF EXISTS paket_soal_item_urutan_valid;
ALTER TABLE paket_soal_item ADD CONSTRAINT paket_soal_item_urutan_valid
    CHECK (urutan BETWEEN 1 AND 100);

ALTER TABLE paket_soal_item DROP CONSTRAINT IF EXISTS paket_soal_item_urutan_unik;
ALTER TABLE paket_soal_item ADD CONSTRAINT paket_soal_item_urutan_unik
    UNIQUE (paket_id, urutan) DEFERRABLE INITIALLY DEFERRED;

-- ---- soal_tinjauan_log ----
ALTER TABLE soal_tinjauan_log DROP CONSTRAINT IF EXISTS soal_tinjauan_log_objek_valid;
ALTER TABLE soal_tinjauan_log ADD CONSTRAINT soal_tinjauan_log_objek_valid
    CHECK (objek_jenis IN ('soal', 'stimulus', 'paket'));

ALTER TABLE soal_tinjauan_log DROP CONSTRAINT IF EXISTS soal_tinjauan_log_peran_valid;
ALTER TABLE soal_tinjauan_log ADD CONSTRAINT soal_tinjauan_log_peran_valid
    CHECK (peran IN ('mentor', 'admin'));

ALTER TABLE soal_tinjauan_log DROP CONSTRAINT IF EXISTS soal_tinjauan_log_aksi_valid;
ALTER TABLE soal_tinjauan_log ADD CONSTRAINT soal_tinjauan_log_aksi_valid
    CHECK (aksi IN ('ajukan', 'tarik', 'setujui', 'tolak', 'publikasi_admin', 'arsipkan',
                    'publikasi_paket', 'versi_baru'));

ALTER TABLE soal_tinjauan_log DROP CONSTRAINT IF EXISTS soal_tinjauan_log_alasan_tolak;
ALTER TABLE soal_tinjauan_log ADD CONSTRAINT soal_tinjauan_log_alasan_tolak
    CHECK (aksi <> 'tolak' OR length(btrim(coalesce(alasan, ''), E' \t\r\n')) >= 10);

ALTER TABLE soal_tinjauan_log DROP CONSTRAINT IF EXISTS soal_tinjauan_log_publikasi_admin;
ALTER TABLE soal_tinjauan_log ADD CONSTRAINT soal_tinjauan_log_publikasi_admin
    CHECK (aksi <> 'publikasi_admin'
           OR (peran = 'admin'
               AND length(btrim(coalesce(alasan, ''), E' \t\r\n')) >= 10
               AND jumlah_peninjau_eligible = 0));

-- ============================================================================
-- 3. INDEKS
-- ============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS idx_soal_topik_nama_unik
    ON soal_topik(subtes_id, lower(btrim(nama, E' \t\r\n')));

CREATE INDEX IF NOT EXISTS idx_soal_stimulus_penulis ON soal_stimulus(penulis_id, status);
CREATE INDEX IF NOT EXISTS idx_soal_stimulus_antrean ON soal_stimulus(subtes_id, diajukan_pada) WHERE status = 'diajukan';
CREATE UNIQUE INDEX IF NOT EXISTS idx_soal_stimulus_satu_terbit ON soal_stimulus(keluarga_id) WHERE status = 'terpublikasi';
CREATE UNIQUE INDEX IF NOT EXISTS idx_soal_stimulus_satu_terbuka ON soal_stimulus(keluarga_id) WHERE status IN ('draf', 'diajukan', 'ditolak');

CREATE INDEX IF NOT EXISTS idx_soal_bank_subtes_status ON soal_bank(subtes_id, status);
CREATE INDEX IF NOT EXISTS idx_soal_bank_penulis ON soal_bank(penulis_id, status);
CREATE INDEX IF NOT EXISTS idx_soal_bank_antrean ON soal_bank(subtes_id, diajukan_pada) WHERE status = 'diajukan';
CREATE INDEX IF NOT EXISTS idx_soal_bank_stimulus ON soal_bank(stimulus_id) WHERE stimulus_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_soal_bank_topik ON soal_bank(topik_id) WHERE topik_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_soal_bank_satu_terbit ON soal_bank(keluarga_id) WHERE status = 'terpublikasi';
CREATE UNIQUE INDEX IF NOT EXISTS idx_soal_bank_satu_terbuka ON soal_bank(keluarga_id) WHERE status IN ('draf', 'diajukan', 'ditolak');

CREATE INDEX IF NOT EXISTS idx_paket_soal_pembuat ON paket_soal(pembuat_id, status);
CREATE INDEX IF NOT EXISTS idx_paket_soal_subtes_status ON paket_soal(subtes_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_paket_soal_satu_terbit ON paket_soal(keluarga_id) WHERE status = 'terpublikasi';
CREATE UNIQUE INDEX IF NOT EXISTS idx_paket_soal_satu_terbuka ON paket_soal(keluarga_id) WHERE status IN ('draf', 'menunggu_soal');

CREATE INDEX IF NOT EXISTS idx_paket_soal_item_soal ON paket_soal_item(soal_id);

CREATE INDEX IF NOT EXISTS idx_soal_tinjauan_log_objek ON soal_tinjauan_log(objek_jenis, objek_id, created_at);

-- ============================================================================
-- 4. FUNGSI BANTU
-- ============================================================================

-- Tahap 1 hanya subtes SNBT. Tidak ada kolom "snbt" di subtes; definisinya
-- kategori TPS + Literasi (Penalaran Matematika termasuk literasi, lihat
-- db/seed_subtes.sql). Saat TKA dibuka, cukup ganti fungsi ini.
CREATE OR REPLACE FUNCTION studio_soal_subtes_snbt(p_subtes_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM subtes WHERE id = p_subtes_id AND kategori IN ('tps', 'literasi')
    );
$$;

-- VERSI AWAL fungsi izin (K2 lama: mentor_subtes_diampu). Sejak
-- db/add_studio_soal_penugasan.sql (revisi K2), kedua fungsi ini didefinisikan
-- ulang di sana dan membaca studio_soal_penugasan. Supaya menjalankan ulang
-- file ini TIDAK mengembalikan versi lama, blok ini dilewati bila tabel
-- studio_soal_penugasan sudah ada.
DO $penugasan$
BEGIN
    IF to_regclass('public.studio_soal_penugasan') IS NOT NULL THEN
        RAISE NOTICE 'studio_soal: fungsi izin dari add_studio_soal_penugasan.sql dipertahankan';
        RETURN;
    END IF;
    -- Mentor eligible untuk subtes = role mentor ACTIVE + mentor_subtes_diampu
    -- dengan subtes_id PERSIS (bukan mapel_dasar: PU & PPU ber-mapel_dasar
    -- "Bahasa Indonesia", jadi pencocokan mapel_dasar akan salah).
    EXECUTE $def$
CREATE OR REPLACE FUNCTION studio_soal_mentor_eligible(p_user_id UUID, p_subtes_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = public
AS $fn$
    SELECT EXISTS (
        SELECT 1
        FROM user_roles ur
        JOIN mentor_profiles mp ON mp.user_id = ur.user_id
        JOIN mentor_subtes_diampu msd ON msd.mentor_profile_id = mp.id
        WHERE ur.user_id = p_user_id
          AND ur.role_type = 'mentor'
          AND ur.status = 'active'
          AND msd.subtes_id = p_subtes_id
    );
$fn$;
    $def$;

    -- Jumlah mentor eligible untuk subtes, KECUALI user di p_kecuali (penulis).
    -- Dipakai: peringatan "belum ada peninjau" saat ajukan, dan syarat publikasi
    -- Admin (harus 0).
    EXECUTE $def$
CREATE OR REPLACE FUNCTION studio_soal_hitung_peninjau_eligible(p_subtes_id UUID, p_kecuali UUID[])
RETURNS INT
LANGUAGE sql STABLE
SET search_path = public
AS $fn$
    SELECT count(DISTINCT ur.user_id)::int
    FROM user_roles ur
    JOIN mentor_profiles mp ON mp.user_id = ur.user_id
    JOIN mentor_subtes_diampu msd ON msd.mentor_profile_id = mp.id
    WHERE ur.role_type = 'mentor'
      AND ur.status = 'active'
      AND msd.subtes_id = p_subtes_id
      AND NOT (ur.user_id = ANY (coalesce(p_kecuali, ARRAY[]::UUID[])));
$fn$;
    $def$;
END $penugasan$;

CREATE OR REPLACE FUNCTION studio_soal_admin_aktif(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM user_roles
        WHERE user_id = p_user_id AND role_type = 'admin' AND status = 'active'
    );
$$;

-- Penanda transaksi: hanya fungsi studio_soal_* yang menyalakannya, dan
-- trigger penjaga hanya mengizinkan perubahan status bila menyala. Nilainya
-- lokal per transaksi (set_config(..., true)) dan TETAP menyala sampai
-- transaksi selesai; tiap request PostgREST (.rpc / .from) adalah transaksi
-- sendiri, jadi tidak bocor ke request lain.
CREATE OR REPLACE FUNCTION studio_soal_mulai_rpc()
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    PERFORM set_config('studio_soal.rpc', 'on', true);
END $$;

CREATE OR REPLACE FUNCTION studio_soal_dalam_rpc()
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = public
AS $$
    SELECT coalesce(current_setting('studio_soal.rpc', true), '') = 'on';
$$;

CREATE OR REPLACE FUNCTION studio_soal_tulis_log(
    p_objek_jenis TEXT,
    p_objek_id UUID,
    p_aktor_id UUID,
    p_peran TEXT,
    p_aksi TEXT,
    p_alasan TEXT,
    p_jumlah_eligible INT,
    p_snapshot JSONB
) RETURNS VOID
LANGUAGE sql VOLATILE
SET search_path = public
AS $$
    INSERT INTO soal_tinjauan_log (objek_jenis, objek_id, aktor_id, peran, aksi, alasan,
                                   jumlah_peninjau_eligible, snapshot)
    VALUES (p_objek_jenis, p_objek_id, p_aktor_id, p_peran, p_aksi,
            nullif(btrim(coalesce(p_alasan, ''), E' \t\r\n'), ''),
            p_jumlah_eligible, coalesce(p_snapshot, '{}'::jsonb));
$$;

-- ============================================================================
-- 5. TRIGGER PENJAGA
-- ============================================================================

-- (a) soal_bank / soal_stimulus / paket_soal:
--   INSERT : status wajib 'draf', metadata tinjau kosong.
--   UPDATE : kolom identitas (id, keluarga, versi, penulis/pembuat, created_at)
--            tidak boleh berubah; metadata tinjau/status hanya lewat RPC;
--            isi hanya boleh berubah saat status LAMA 'draf'/'ditolak'.
--   DELETE : hanya 'draf' yang belum pernah DIAJUKAN (tidak ada log aksi
--            'ajukan'). Draf versi baru yang belum diajukan boleh dihapus.
--            Selain itu -> arsipkan.
CREATE OR REPLACE FUNCTION studio_soal_jaga_baris()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_meta TEXT[];
    v_tetap TEXT[];
    v_old JSONB;
    v_new JSONB;
    v_kolom TEXT;
BEGIN
    IF TG_TABLE_NAME = 'paket_soal' THEN
        v_meta := ARRAY['status', 'dipublikasikan_pada', 'updated_at'];
        v_tetap := ARRAY['id', 'keluarga_id', 'versi', 'menggantikan_id', 'pembuat_id', 'created_at'];
    ELSE
        v_meta := ARRAY['status', 'peninjau_id', 'diajukan_pada', 'ditinjau_pada', 'alasan_tolak', 'updated_at'];
        v_tetap := ARRAY['id', 'keluarga_id', 'versi', 'menggantikan_id', 'penulis_id', 'created_at'];
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_new := to_jsonb(NEW);
        IF v_new->>'status' <> 'draf' THEN
            RAISE EXCEPTION 'studio_soal: baris baru % wajib berstatus draf', TG_TABLE_NAME;
        END IF;
        FOREACH v_kolom IN ARRAY v_meta LOOP
            IF v_kolom NOT IN ('status', 'updated_at') AND (v_new->>v_kolom) IS NOT NULL THEN
                RAISE EXCEPTION 'studio_soal: kolom % harus kosong pada baris baru %', v_kolom, TG_TABLE_NAME;
            END IF;
        END LOOP;
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF OLD.status <> 'draf' THEN
            RAISE EXCEPTION 'studio_soal: hanya draf yang boleh dihapus (status %) — gunakan arsipkan', OLD.status;
        END IF;
        IF EXISTS (SELECT 1 FROM soal_tinjauan_log WHERE objek_id = OLD.id AND aksi = 'ajukan') THEN
            RAISE EXCEPTION 'studio_soal: % ini pernah diajukan — gunakan arsipkan, bukan hapus', TG_TABLE_NAME;
        END IF;
        RETURN OLD;
    END IF;

    -- UPDATE
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);

    FOREACH v_kolom IN ARRAY v_tetap LOOP
        IF (v_old->v_kolom) IS DISTINCT FROM (v_new->v_kolom) THEN
            RAISE EXCEPTION 'studio_soal: kolom % pada % tidak boleh diubah', v_kolom, TG_TABLE_NAME;
        END IF;
    END LOOP;

    FOREACH v_kolom IN ARRAY v_meta LOOP
        IF v_kolom <> 'updated_at'
           AND (v_old->v_kolom) IS DISTINCT FROM (v_new->v_kolom)
           AND NOT studio_soal_dalam_rpc() THEN
            RAISE EXCEPTION 'studio_soal: kolom % pada % hanya boleh diubah lewat fungsi studio_soal_*', v_kolom, TG_TABLE_NAME;
        END IF;
    END LOOP;

    IF (v_old - v_meta - v_tetap) IS DISTINCT FROM (v_new - v_meta - v_tetap)
       AND OLD.status NOT IN ('draf', 'ditolak') THEN
        RAISE EXCEPTION 'studio_soal: isi % berstatus % terkunci — buat versi baru', TG_TABLE_NAME, OLD.status;
    END IF;

    NEW.updated_at := now();
    RETURN NEW;
END $$;

-- (b) Relasi & kelayakan untuk soal_bank, soal_stimulus, paket_soal, soal_topik:
--   * subtes wajib SNBT (dicek saat INSERT / subtes berubah)
--   * penulis/pembuat wajib mentor eligible untuk subtes itu (saat INSERT)
--   * soal_bank: topik se-subtes; stimulus se-subtes, penulisnya SAMA
--     dengan penulis soal (satu penulis per stimulus), dan stimulus tidak
--     sedang ditinjau ('diajukan') atau sudah tidak aktif
--   * paket_soal: subtes tidak boleh diganti bila sudah berisi soal
-- OLD dibaca lewat jsonb (NULL saat INSERT) — tidak pernah OLD.kolom langsung.
CREATE OR REPLACE FUNCTION studio_soal_cek_relasi()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_new JSONB := to_jsonb(NEW);
    v_old JSONB;
    v_subtes_berubah BOOLEAN;
    v_pemilik UUID;
    v_stimulus soal_stimulus%ROWTYPE;
    v_topik_subtes UUID;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        v_old := to_jsonb(OLD);
    END IF;
    v_subtes_berubah := TG_OP = 'INSERT' OR (v_old->>'subtes_id') IS DISTINCT FROM (v_new->>'subtes_id');

    IF v_subtes_berubah AND NOT studio_soal_subtes_snbt((v_new->>'subtes_id')::uuid) THEN
        RAISE EXCEPTION 'studio_soal: Tahap 1 hanya menerima subtes SNBT (kategori tps/literasi)';
    END IF;

    IF TG_OP = 'INSERT' AND TG_TABLE_NAME IN ('soal_bank', 'soal_stimulus', 'paket_soal') THEN
        v_pemilik := coalesce(v_new->>'penulis_id', v_new->>'pembuat_id')::uuid;
        IF NOT studio_soal_mentor_eligible(v_pemilik, (v_new->>'subtes_id')::uuid) THEN
            RAISE EXCEPTION 'studio_soal: pembuat bukan mentor aktif yang mengampu subtes ini';
        END IF;
    END IF;

    IF TG_TABLE_NAME = 'paket_soal' AND TG_OP = 'UPDATE' AND v_subtes_berubah
       AND EXISTS (SELECT 1 FROM paket_soal_item WHERE paket_id = NEW.id) THEN
        RAISE EXCEPTION 'studio_soal: subtes paket tidak bisa diganti selama paket berisi soal';
    END IF;

    IF TG_TABLE_NAME = 'soal_bank' THEN
        IF NEW.topik_id IS NOT NULL
           AND (v_subtes_berubah OR (v_old->>'topik_id') IS DISTINCT FROM (v_new->>'topik_id')) THEN
            SELECT subtes_id INTO v_topik_subtes FROM soal_topik WHERE id = NEW.topik_id;
            IF v_topik_subtes IS DISTINCT FROM NEW.subtes_id THEN
                RAISE EXCEPTION 'studio_soal: topik berasal dari subtes lain';
            END IF;
        END IF;

        IF NEW.stimulus_id IS NOT NULL
           AND (v_subtes_berubah OR (v_old->>'stimulus_id') IS DISTINCT FROM (v_new->>'stimulus_id')) THEN
            SELECT * INTO v_stimulus FROM soal_stimulus WHERE id = NEW.stimulus_id;
            IF v_stimulus.subtes_id IS DISTINCT FROM NEW.subtes_id THEN
                RAISE EXCEPTION 'studio_soal: stimulus berasal dari subtes lain';
            END IF;
            IF v_stimulus.penulis_id IS DISTINCT FROM NEW.penulis_id THEN
                RAISE EXCEPTION 'studio_soal: hanya penulis stimulus yang boleh menambah soal ke stimulus itu';
            END IF;
            IF v_stimulus.status IN ('diajukan', 'digantikan', 'diarsipkan') THEN
                RAISE EXCEPTION 'studio_soal: soal tidak bisa ditambahkan ke stimulus berstatus %', v_stimulus.status;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END $$;

-- (c) paket_soal_item: hanya bisa diubah saat paket 'draf'; soal se-subtes.
CREATE OR REPLACE FUNCTION studio_soal_jaga_item_paket()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_paket_id UUID;
    v_paket paket_soal%ROWTYPE;
    v_soal_subtes UUID;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_paket_id := OLD.paket_id;
    ELSE
        v_paket_id := NEW.paket_id;
    END IF;

    SELECT * INTO v_paket FROM paket_soal WHERE id = v_paket_id;
    -- NOT FOUND = paket sedang dihapus (CASCADE) — paket hanya bisa dihapus
    -- saat draf (trigger jaga_baris), jadi aman diizinkan.
    IF FOUND AND v_paket.status <> 'draf' THEN
        RAISE EXCEPTION 'studio_soal: isi paket hanya bisa diubah saat paket berstatus draf (status %)', v_paket.status;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    SELECT subtes_id INTO v_soal_subtes FROM soal_bank WHERE id = NEW.soal_id;
    IF v_soal_subtes IS DISTINCT FROM v_paket.subtes_id THEN
        RAISE EXCEPTION 'studio_soal: soal berasal dari subtes lain dengan paket';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_studio_soal_jaga_soal ON soal_bank;
CREATE TRIGGER trg_studio_soal_jaga_soal
    BEFORE INSERT OR UPDATE OR DELETE ON soal_bank
    FOR EACH ROW EXECUTE FUNCTION studio_soal_jaga_baris();

DROP TRIGGER IF EXISTS trg_studio_soal_jaga_stimulus ON soal_stimulus;
CREATE TRIGGER trg_studio_soal_jaga_stimulus
    BEFORE INSERT OR UPDATE OR DELETE ON soal_stimulus
    FOR EACH ROW EXECUTE FUNCTION studio_soal_jaga_baris();

DROP TRIGGER IF EXISTS trg_studio_soal_jaga_paket ON paket_soal;
CREATE TRIGGER trg_studio_soal_jaga_paket
    BEFORE INSERT OR UPDATE OR DELETE ON paket_soal
    FOR EACH ROW EXECUTE FUNCTION studio_soal_jaga_baris();

DROP TRIGGER IF EXISTS trg_studio_soal_relasi_soal ON soal_bank;
CREATE TRIGGER trg_studio_soal_relasi_soal
    BEFORE INSERT OR UPDATE ON soal_bank
    FOR EACH ROW EXECUTE FUNCTION studio_soal_cek_relasi();

DROP TRIGGER IF EXISTS trg_studio_soal_relasi_stimulus ON soal_stimulus;
CREATE TRIGGER trg_studio_soal_relasi_stimulus
    BEFORE INSERT OR UPDATE ON soal_stimulus
    FOR EACH ROW EXECUTE FUNCTION studio_soal_cek_relasi();

DROP TRIGGER IF EXISTS trg_studio_soal_relasi_paket ON paket_soal;
CREATE TRIGGER trg_studio_soal_relasi_paket
    BEFORE INSERT OR UPDATE ON paket_soal
    FOR EACH ROW EXECUTE FUNCTION studio_soal_cek_relasi();

DROP TRIGGER IF EXISTS trg_studio_soal_relasi_topik ON soal_topik;
CREATE TRIGGER trg_studio_soal_relasi_topik
    BEFORE INSERT OR UPDATE ON soal_topik
    FOR EACH ROW EXECUTE FUNCTION studio_soal_cek_relasi();

DROP TRIGGER IF EXISTS trg_studio_soal_jaga_item ON paket_soal_item;
CREATE TRIGGER trg_studio_soal_jaga_item
    BEFORE INSERT OR UPDATE OR DELETE ON paket_soal_item
    FOR EACH ROW EXECUTE FUNCTION studio_soal_jaga_item_paket();

-- ============================================================================
-- 6. RPC TRANSISI STATUS
-- ============================================================================
-- Dipanggil API route lewat service_role saja. p_aktor_id SELALU dari session
-- server (bukan body request). Peran ('mentor'/'admin') juga dari session.

-- (internal) Sinkronkan paket 'menunggu_soal' yang memuat soal-soal ini:
--   ada item draf/ditolak/diarsipkan -> paket kembali 'draf'
--   semua item terpublikasi/digantikan -> paket terbit
CREATE OR REPLACE FUNCTION studio_soal_sinkron_paket(p_soal_ids UUID[])
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_paket paket_soal%ROWTYPE;
    v_terbit UUID[] := ARRAY[]::UUID[];
    v_kembali UUID[] := ARRAY[]::UUID[];
BEGIN
    PERFORM studio_soal_mulai_rpc();
    FOR v_paket IN
        SELECT p.* FROM paket_soal p
        WHERE p.status = 'menunggu_soal'
          AND EXISTS (SELECT 1 FROM paket_soal_item i WHERE i.paket_id = p.id AND i.soal_id = ANY (p_soal_ids))
        ORDER BY p.id
        FOR UPDATE
    LOOP
        IF EXISTS (
            SELECT 1 FROM paket_soal_item i JOIN soal_bank s ON s.id = i.soal_id
            WHERE i.paket_id = v_paket.id AND s.status IN ('draf', 'ditolak', 'diarsipkan')
        ) THEN
            UPDATE paket_soal SET status = 'draf' WHERE id = v_paket.id;
            v_kembali := v_kembali || v_paket.id;
        ELSIF NOT EXISTS (
            SELECT 1 FROM paket_soal_item i JOIN soal_bank s ON s.id = i.soal_id
            WHERE i.paket_id = v_paket.id AND s.status NOT IN ('terpublikasi', 'digantikan')
        ) THEN
            PERFORM studio_soal_terbitkan_paket(v_paket.id, v_paket.pembuat_id);
            v_terbit := v_terbit || v_paket.id;
        END IF;
    END LOOP;
    RETURN jsonb_build_object('paket_terbit', to_jsonb(v_terbit), 'paket_kembali_draf', to_jsonb(v_kembali));
END $$;

-- (internal) Terbitkan paket (semua item sudah dicek terbit oleh pemanggil).
-- Versi lama keluarga -> 'digantikan' DULU (indeks unik satu-terbit).
CREATE OR REPLACE FUNCTION studio_soal_terbitkan_paket(p_paket_id UUID, p_aktor_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_paket paket_soal%ROWTYPE;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    SELECT * INTO v_paket FROM paket_soal WHERE id = p_paket_id FOR UPDATE;
    IF v_paket.menggantikan_id IS NOT NULL THEN
        UPDATE paket_soal SET status = 'digantikan'
        WHERE id = v_paket.menggantikan_id AND status = 'terpublikasi';
    END IF;
    UPDATE paket_soal SET status = 'terpublikasi', dipublikasikan_pada = now() WHERE id = p_paket_id;
    PERFORM studio_soal_tulis_log('paket', p_paket_id, p_aktor_id, 'mentor', 'publikasi_paket', NULL, NULL,
        jsonb_build_object(
            'paket', to_jsonb(v_paket),
            'item', coalesce((SELECT jsonb_agg(jsonb_build_object('soal_id', soal_id, 'urutan', urutan) ORDER BY urutan)
                              FROM paket_soal_item WHERE paket_id = p_paket_id), '[]'::jsonb)
        ));
END $$;

-- (internal) Terbitkan soal tunggal ATAU kelompok stimulus (stimulus + semua
-- soalnya yang 'diajukan'). Pemanggil sudah mengunci baris & memeriksa hak.
-- Urutan: versi lama -> 'digantikan' dulu, baru versi baru -> 'terpublikasi'.
CREATE OR REPLACE FUNCTION studio_soal_terbitkan(
    p_objek_jenis TEXT,
    p_id UUID,
    p_aktor_id UUID,
    p_peran TEXT,
    p_aksi TEXT,                 -- 'setujui' | 'publikasi_admin'
    p_alasan TEXT,
    p_jumlah_eligible INT
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_soal_ids UUID[];
    v_stimulus soal_stimulus%ROWTYPE;
    v_soal soal_bank%ROWTYPE;
    v_sinkron JSONB;
BEGIN
    PERFORM studio_soal_mulai_rpc();

    IF p_objek_jenis = 'soal' THEN
        v_soal_ids := ARRAY[p_id];
    ELSE
        SELECT * INTO v_stimulus FROM soal_stimulus WHERE id = p_id;
        SELECT coalesce(array_agg(id ORDER BY urutan_dalam_stimulus, id), ARRAY[]::UUID[]) INTO v_soal_ids
        FROM soal_bank WHERE stimulus_id = p_id AND status = 'diajukan';

        IF v_stimulus.menggantikan_id IS NOT NULL THEN
            UPDATE soal_stimulus SET status = 'digantikan'
            WHERE id = v_stimulus.menggantikan_id AND status = 'terpublikasi';
        END IF;
        UPDATE soal_stimulus
        SET status = 'terpublikasi', peninjau_id = p_aktor_id, ditinjau_pada = now(), alasan_tolak = NULL
        WHERE id = p_id;
        PERFORM studio_soal_tulis_log('stimulus', p_id, p_aktor_id, p_peran, p_aksi, p_alasan, p_jumlah_eligible,
                                      to_jsonb(v_stimulus));
    END IF;

    FOR v_soal IN SELECT * FROM soal_bank WHERE id = ANY (v_soal_ids) ORDER BY id LOOP
        IF v_soal.menggantikan_id IS NOT NULL THEN
            UPDATE soal_bank SET status = 'digantikan'
            WHERE id = v_soal.menggantikan_id AND status = 'terpublikasi';
        END IF;
        UPDATE soal_bank
        SET status = 'terpublikasi', peninjau_id = p_aktor_id, ditinjau_pada = now(), alasan_tolak = NULL
        WHERE id = v_soal.id;
        PERFORM studio_soal_tulis_log('soal', v_soal.id, p_aktor_id, p_peran, p_aksi, p_alasan, p_jumlah_eligible,
                                      to_jsonb(v_soal));
    END LOOP;

    v_sinkron := studio_soal_sinkron_paket(v_soal_ids);
    RETURN jsonb_build_object('status', 'terpublikasi', 'soal_ids', to_jsonb(v_soal_ids)) || v_sinkron;
END $$;

-- Ajukan SATU soal (mandiri, atau soal baru di stimulus yang SUDAH terbit).
-- Status draf/ditolak -> diajukan. Soal di stimulus draf/ditolak diajukan
-- lewat studio_soal_ajukan_stimulus (kelompok).
-- Gagal: tidak_ditemukan | bukan_penulis | status_tidak_valid | tidak_eligible
--        | ajukan_lewat_stimulus | stimulus_tidak_aktif
CREATE OR REPLACE FUNCTION studio_soal_ajukan_soal(p_soal_id UUID, p_aktor_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_status_stimulus TEXT;
    v_eligible INT;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    SELECT * INTO v_soal FROM soal_bank WHERE id = p_soal_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_soal.penulis_id <> p_aktor_id THEN RETURN jsonb_build_object('status', 'bukan_penulis'); END IF;
    IF v_soal.status NOT IN ('draf', 'ditolak') THEN
        RETURN jsonb_build_object('status', 'status_tidak_valid', 'status_soal', v_soal.status);
    END IF;
    IF NOT studio_soal_mentor_eligible(p_aktor_id, v_soal.subtes_id) THEN
        RETURN jsonb_build_object('status', 'tidak_eligible');
    END IF;
    IF v_soal.stimulus_id IS NOT NULL THEN
        SELECT status INTO v_status_stimulus FROM soal_stimulus WHERE id = v_soal.stimulus_id;
        IF v_status_stimulus IN ('draf', 'ditolak', 'diajukan') THEN
            RETURN jsonb_build_object('status', 'ajukan_lewat_stimulus', 'stimulus_id', v_soal.stimulus_id);
        END IF;
        IF v_status_stimulus <> 'terpublikasi' THEN
            RETURN jsonb_build_object('status', 'stimulus_tidak_aktif');
        END IF;
    END IF;

    v_eligible := studio_soal_hitung_peninjau_eligible(v_soal.subtes_id, ARRAY[v_soal.penulis_id]);
    UPDATE soal_bank SET status = 'diajukan', diajukan_pada = now() WHERE id = p_soal_id;
    PERFORM studio_soal_tulis_log('soal', p_soal_id, p_aktor_id, 'mentor', 'ajukan', NULL, v_eligible, to_jsonb(v_soal));

    RETURN jsonb_build_object('status', 'diajukan', 'subtes_id', v_soal.subtes_id,
                              'jumlah_peninjau_eligible', v_eligible);
END $$;

-- Ajukan KELOMPOK stimulus: stimulus draf/ditolak + semua soalnya yang
-- draf/ditolak -> diajukan bersama (ditinjau sebagai satu kesatuan).
-- Gagal: tidak_ditemukan | bukan_penulis | status_tidak_valid | tidak_eligible
--        | kelompok_kosong
CREATE OR REPLACE FUNCTION studio_soal_ajukan_stimulus(p_stimulus_id UUID, p_aktor_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_stimulus soal_stimulus%ROWTYPE;
    v_soal soal_bank%ROWTYPE;
    v_jumlah INT := 0;
    v_eligible INT;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    SELECT * INTO v_stimulus FROM soal_stimulus WHERE id = p_stimulus_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_stimulus.penulis_id <> p_aktor_id THEN RETURN jsonb_build_object('status', 'bukan_penulis'); END IF;
    IF v_stimulus.status NOT IN ('draf', 'ditolak') THEN
        RETURN jsonb_build_object('status', 'status_tidak_valid', 'status_stimulus', v_stimulus.status);
    END IF;
    IF NOT studio_soal_mentor_eligible(p_aktor_id, v_stimulus.subtes_id) THEN
        RETURN jsonb_build_object('status', 'tidak_eligible');
    END IF;

    PERFORM 1 FROM soal_bank WHERE stimulus_id = p_stimulus_id AND status IN ('draf', 'ditolak') FOR UPDATE;
    SELECT count(*) INTO v_jumlah FROM soal_bank WHERE stimulus_id = p_stimulus_id AND status IN ('draf', 'ditolak');
    IF v_jumlah = 0 THEN RETURN jsonb_build_object('status', 'kelompok_kosong'); END IF;

    v_eligible := studio_soal_hitung_peninjau_eligible(v_stimulus.subtes_id, ARRAY[v_stimulus.penulis_id]);

    UPDATE soal_stimulus SET status = 'diajukan', diajukan_pada = now() WHERE id = p_stimulus_id;
    PERFORM studio_soal_tulis_log('stimulus', p_stimulus_id, p_aktor_id, 'mentor', 'ajukan', NULL, v_eligible,
                                  to_jsonb(v_stimulus));

    FOR v_soal IN SELECT * FROM soal_bank WHERE stimulus_id = p_stimulus_id AND status NOT IN ('diajukan', 'terpublikasi', 'digantikan') ORDER BY id LOOP
        UPDATE soal_bank SET status = 'diajukan', diajukan_pada = now() WHERE id = v_soal.id;
        PERFORM studio_soal_tulis_log('soal', v_soal.id, p_aktor_id, 'mentor', 'ajukan', NULL, v_eligible, to_jsonb(v_soal));
    END LOOP;

    RETURN jsonb_build_object('status', 'diajukan', 'subtes_id', v_stimulus.subtes_id,
                              'jumlah_soal', v_jumlah, 'jumlah_peninjau_eligible', v_eligible);
END $$;

-- Tarik pengajuan (diajukan -> draf) oleh penulis/pembuat, sebelum ditinjau.
-- p_objek_jenis: 'soal' | 'stimulus' (beserta kelompoknya) | 'paket'
-- (menunggu_soal -> draf; soal di dalamnya tetap diajukan).
-- Gagal: jenis_tidak_valid | tidak_ditemukan | bukan_penulis | bukan_pembuat
--        | status_tidak_valid | tarik_lewat_stimulus
CREATE OR REPLACE FUNCTION studio_soal_tarik(p_objek_jenis TEXT, p_id UUID, p_aktor_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_stimulus soal_stimulus%ROWTYPE;
    v_paket paket_soal%ROWTYPE;
    v_soal_ids UUID[];
    v_status_stimulus TEXT;
BEGIN
    PERFORM studio_soal_mulai_rpc();

    IF p_objek_jenis = 'soal' THEN
        SELECT * INTO v_soal FROM soal_bank WHERE id = p_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
        IF v_soal.penulis_id <> p_aktor_id THEN RETURN jsonb_build_object('status', 'bukan_penulis'); END IF;
        IF v_soal.status <> 'diajukan' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
        IF v_soal.stimulus_id IS NOT NULL THEN
            SELECT status INTO v_status_stimulus FROM soal_stimulus WHERE id = v_soal.stimulus_id;
            IF v_status_stimulus = 'diajukan' THEN
                RETURN jsonb_build_object('status', 'tarik_lewat_stimulus', 'stimulus_id', v_soal.stimulus_id);
            END IF;
        END IF;
        UPDATE soal_bank SET status = 'draf', diajukan_pada = NULL WHERE id = p_id;
        PERFORM studio_soal_tulis_log('soal', p_id, p_aktor_id, 'mentor', 'tarik', NULL, NULL, '{}'::jsonb);
        RETURN jsonb_build_object('status', 'ditarik') || studio_soal_sinkron_paket(ARRAY[p_id]);

    ELSIF p_objek_jenis = 'stimulus' THEN
        SELECT * INTO v_stimulus FROM soal_stimulus WHERE id = p_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
        IF v_stimulus.penulis_id <> p_aktor_id THEN RETURN jsonb_build_object('status', 'bukan_penulis'); END IF;
        IF v_stimulus.status <> 'diajukan' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
        SELECT coalesce(array_agg(id), ARRAY[]::UUID[]) INTO v_soal_ids
        FROM soal_bank WHERE stimulus_id = p_id AND status = 'diajukan';
        PERFORM 1 FROM soal_bank WHERE id = ANY (v_soal_ids) FOR UPDATE;
        UPDATE soal_stimulus SET status = 'draf', diajukan_pada = NULL WHERE id = p_id;
        UPDATE soal_bank SET status = 'draf', diajukan_pada = NULL WHERE id = ANY (v_soal_ids);
        PERFORM studio_soal_tulis_log('stimulus', p_id, p_aktor_id, 'mentor', 'tarik', NULL, NULL, '{}'::jsonb);
        RETURN jsonb_build_object('status', 'ditarik', 'soal_ids', to_jsonb(v_soal_ids))
               || studio_soal_sinkron_paket(v_soal_ids);

    ELSIF p_objek_jenis = 'paket' THEN
        SELECT * INTO v_paket FROM paket_soal WHERE id = p_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
        IF v_paket.pembuat_id <> p_aktor_id THEN RETURN jsonb_build_object('status', 'bukan_pembuat'); END IF;
        IF v_paket.status <> 'menunggu_soal' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
        UPDATE paket_soal SET status = 'draf' WHERE id = p_id;
        PERFORM studio_soal_tulis_log('paket', p_id, p_aktor_id, 'mentor', 'tarik', NULL, NULL, '{}'::jsonb);
        RETURN jsonb_build_object('status', 'ditarik');
    END IF;

    RETURN jsonb_build_object('status', 'jenis_tidak_valid');
END $$;

-- Tinjau soal/kelompok stimulus yang 'diajukan'.
--   p_peran 'mentor': setujui/tolak — wajib eligible untuk subtes & bukan penulis.
--   p_peran 'admin' : HANYA tolak (setujui oleh Admin lewat studio_soal_publikasi_admin).
-- Tolak wajib alasan >= 10 karakter (setelah trim).
-- Gagal: input_tidak_valid | bukan_admin | admin_pakai_publikasi_admin | alasan_kurang
--        | tidak_ditemukan | status_tidak_valid | tinjau_sebagai_kelompok
--        | tinjau_sendiri | tidak_eligible
CREATE OR REPLACE FUNCTION studio_soal_tinjau(
    p_objek_jenis TEXT,
    p_id UUID,
    p_aktor_id UUID,
    p_peran TEXT,
    p_aksi TEXT,
    p_alasan TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_stimulus soal_stimulus%ROWTYPE;
    v_subtes UUID;
    v_penulis UUID[];
    v_soal_ids UUID[];
    v_status_stimulus TEXT;
    v_alasan TEXT := btrim(coalesce(p_alasan, ''), E' \t\r\n');
    v_baris soal_bank%ROWTYPE;
BEGIN
    PERFORM studio_soal_mulai_rpc();

    IF p_objek_jenis NOT IN ('soal', 'stimulus') OR p_peran NOT IN ('mentor', 'admin')
       OR p_aksi NOT IN ('setujui', 'tolak') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF p_peran = 'admin' AND NOT studio_soal_admin_aktif(p_aktor_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_peran = 'admin' AND p_aksi = 'setujui' THEN
        RETURN jsonb_build_object('status', 'admin_pakai_publikasi_admin');
    END IF;
    IF p_aksi = 'tolak' AND length(v_alasan) < 10 THEN
        RETURN jsonb_build_object('status', 'alasan_kurang');
    END IF;

    IF p_objek_jenis = 'soal' THEN
        SELECT * INTO v_soal FROM soal_bank WHERE id = p_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
        IF v_soal.status <> 'diajukan' THEN
            RETURN jsonb_build_object('status', 'status_tidak_valid', 'status_soal', v_soal.status);
        END IF;
        IF v_soal.stimulus_id IS NOT NULL THEN
            SELECT status INTO v_status_stimulus FROM soal_stimulus WHERE id = v_soal.stimulus_id;
            IF v_status_stimulus = 'diajukan' THEN
                RETURN jsonb_build_object('status', 'tinjau_sebagai_kelompok', 'stimulus_id', v_soal.stimulus_id);
            END IF;
        END IF;
        v_subtes := v_soal.subtes_id;
        v_penulis := ARRAY[v_soal.penulis_id];
        v_soal_ids := ARRAY[p_id];
    ELSE
        SELECT * INTO v_stimulus FROM soal_stimulus WHERE id = p_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
        IF v_stimulus.status <> 'diajukan' THEN
            RETURN jsonb_build_object('status', 'status_tidak_valid', 'status_stimulus', v_stimulus.status);
        END IF;
        PERFORM 1 FROM soal_bank WHERE stimulus_id = p_id AND status = 'diajukan' FOR UPDATE;
        SELECT coalesce(array_agg(id), ARRAY[]::UUID[]) INTO v_soal_ids
        FROM soal_bank WHERE stimulus_id = p_id AND status = 'diajukan';
        v_subtes := v_stimulus.subtes_id;
        v_penulis := ARRAY[v_stimulus.penulis_id]
                     || coalesce((SELECT array_agg(DISTINCT penulis_id) FROM soal_bank WHERE id = ANY (v_soal_ids)),
                                 ARRAY[]::UUID[]);
    END IF;

    IF p_aktor_id = ANY (v_penulis) THEN
        RETURN jsonb_build_object('status', 'tinjau_sendiri');
    END IF;
    IF p_peran = 'mentor' AND NOT studio_soal_mentor_eligible(p_aktor_id, v_subtes) THEN
        RETURN jsonb_build_object('status', 'tidak_eligible');
    END IF;

    IF p_aksi = 'setujui' THEN
        RETURN studio_soal_terbitkan(p_objek_jenis, p_id, p_aktor_id, p_peran, 'setujui', NULL, NULL);
    END IF;

    -- Tolak
    IF p_objek_jenis = 'stimulus' THEN
        UPDATE soal_stimulus
        SET status = 'ditolak', peninjau_id = p_aktor_id, ditinjau_pada = now(), alasan_tolak = v_alasan
        WHERE id = p_id;
        PERFORM studio_soal_tulis_log('stimulus', p_id, p_aktor_id, p_peran, 'tolak', v_alasan, NULL, to_jsonb(v_stimulus));
    END IF;
    FOR v_baris IN SELECT * FROM soal_bank WHERE id = ANY (v_soal_ids) ORDER BY id LOOP
        UPDATE soal_bank
        SET status = 'ditolak', peninjau_id = p_aktor_id, ditinjau_pada = now(), alasan_tolak = v_alasan
        WHERE id = v_baris.id;
        PERFORM studio_soal_tulis_log('soal', v_baris.id, p_aktor_id, p_peran, 'tolak', v_alasan, NULL, to_jsonb(v_baris));
    END LOOP;

    RETURN jsonb_build_object('status', 'ditolak', 'soal_ids', to_jsonb(v_soal_ids))
           || studio_soal_sinkron_paket(v_soal_ids);
END $$;

-- Publikasi oleh Admin — HANYA bila tidak ada satu pun mentor eligible selain
-- penulis (dihitung di sini, saat aksi). Admin yang juga penulis ditolak.
-- Admin yang juga mentor eligible terhitung (dia harus meninjau sebagai mentor).
-- Gagal: input_tidak_valid | bukan_admin | alasan_kurang | tidak_ditemukan
--        | status_tidak_valid | tinjau_sebagai_kelompok | tinjau_sendiri
--        | masih_ada_peninjau
CREATE OR REPLACE FUNCTION studio_soal_publikasi_admin(
    p_objek_jenis TEXT,
    p_id UUID,
    p_admin_id UUID,
    p_alasan TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_stimulus soal_stimulus%ROWTYPE;
    v_subtes UUID;
    v_penulis UUID[];
    v_status_stimulus TEXT;
    v_eligible INT;
    v_alasan TEXT := btrim(coalesce(p_alasan, ''), E' \t\r\n');
BEGIN
    PERFORM studio_soal_mulai_rpc();

    IF p_objek_jenis NOT IN ('soal', 'stimulus') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF length(v_alasan) < 10 THEN
        RETURN jsonb_build_object('status', 'alasan_kurang');
    END IF;

    IF p_objek_jenis = 'soal' THEN
        SELECT * INTO v_soal FROM soal_bank WHERE id = p_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
        IF v_soal.status <> 'diajukan' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
        IF v_soal.stimulus_id IS NOT NULL THEN
            SELECT status INTO v_status_stimulus FROM soal_stimulus WHERE id = v_soal.stimulus_id;
            IF v_status_stimulus = 'diajukan' THEN
                RETURN jsonb_build_object('status', 'tinjau_sebagai_kelompok', 'stimulus_id', v_soal.stimulus_id);
            END IF;
        END IF;
        v_subtes := v_soal.subtes_id;
        v_penulis := ARRAY[v_soal.penulis_id];
    ELSE
        SELECT * INTO v_stimulus FROM soal_stimulus WHERE id = p_id FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
        IF v_stimulus.status <> 'diajukan' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
        PERFORM 1 FROM soal_bank WHERE stimulus_id = p_id AND status = 'diajukan' FOR UPDATE;
        v_subtes := v_stimulus.subtes_id;
        v_penulis := ARRAY[v_stimulus.penulis_id]
                     || coalesce((SELECT array_agg(DISTINCT penulis_id) FROM soal_bank
                                  WHERE stimulus_id = p_id AND status = 'diajukan'), ARRAY[]::UUID[]);
    END IF;

    IF p_admin_id = ANY (v_penulis) THEN
        RETURN jsonb_build_object('status', 'tinjau_sendiri');
    END IF;

    v_eligible := studio_soal_hitung_peninjau_eligible(v_subtes, v_penulis);
    IF v_eligible > 0 THEN
        RETURN jsonb_build_object('status', 'masih_ada_peninjau', 'jumlah_peninjau_eligible', v_eligible);
    END IF;

    RETURN studio_soal_terbitkan(p_objek_jenis, p_id, p_admin_id, 'admin', 'publikasi_admin', v_alasan, 0);
END $$;

-- Versi baru dari soal TERBIT (copy-on-write) — hanya penulis (K3). Versi lama
-- tetap terbit sampai versi baru lolos tinjau. Soal di stimulus: versi baru
-- tetap menunjuk stimulus yang sama (yang harus masih terbit).
-- Gagal: tidak_ditemukan | bukan_penulis | status_tidak_valid | ada_versi_terbuka
--        | stimulus_tidak_aktif | tidak_eligible
CREATE OR REPLACE FUNCTION studio_soal_buat_versi_soal(p_soal_id UUID, p_aktor_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_terbuka UUID;
    v_baru UUID;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    SELECT * INTO v_soal FROM soal_bank WHERE id = p_soal_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_soal.penulis_id <> p_aktor_id THEN RETURN jsonb_build_object('status', 'bukan_penulis'); END IF;
    IF v_soal.status <> 'terpublikasi' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;

    SELECT id INTO v_terbuka FROM soal_bank
    WHERE keluarga_id = v_soal.keluarga_id AND status IN ('draf', 'diajukan', 'ditolak');
    IF FOUND THEN RETURN jsonb_build_object('status', 'ada_versi_terbuka', 'soal_id', v_terbuka); END IF;

    IF v_soal.stimulus_id IS NOT NULL
       AND (SELECT status FROM soal_stimulus WHERE id = v_soal.stimulus_id) <> 'terpublikasi' THEN
        RETURN jsonb_build_object('status', 'stimulus_tidak_aktif');
    END IF;
    IF NOT studio_soal_mentor_eligible(p_aktor_id, v_soal.subtes_id) THEN
        RETURN jsonb_build_object('status', 'tidak_eligible');
    END IF;

    INSERT INTO soal_bank (
        keluarga_id, versi, menggantikan_id, subtes_id, topik_id, stimulus_id, urutan_dalam_stimulus,
        tipe, redaksi, konten, kunci, pembahasan, sumber_rujukan, tingkat_kesulitan, level_kognitif,
        estimasi_waktu_detik, aturan_skor, bobot, sumber, penulis_id
    )
    SELECT keluarga_id,
           (SELECT max(versi) + 1 FROM soal_bank WHERE keluarga_id = v_soal.keluarga_id),
           id, subtes_id, topik_id, stimulus_id, urutan_dalam_stimulus,
           tipe, redaksi, konten, kunci, pembahasan, sumber_rujukan, tingkat_kesulitan, level_kognitif,
           estimasi_waktu_detik, aturan_skor, bobot, sumber, penulis_id
    FROM soal_bank WHERE id = p_soal_id
    RETURNING id INTO v_baru;

    PERFORM studio_soal_tulis_log('soal', v_baru, p_aktor_id, 'mentor', 'versi_baru', NULL, NULL,
                                  jsonb_build_object('dari', p_soal_id));
    RETURN jsonb_build_object('status', 'versi_dibuat', 'soal_id', v_baru);
END $$;

-- Versi baru dari stimulus TERBIT: salinan stimulus + salinan SEMUA soal
-- terbitnya (menunjuk stimulus baru), semuanya draf -> diajukan bersama lewat
-- studio_soal_ajukan_stimulus. Hanya penulis.
-- Gagal: tidak_ditemukan | bukan_penulis | status_tidak_valid | ada_versi_terbuka
--        | tidak_eligible
CREATE OR REPLACE FUNCTION studio_soal_buat_versi_stimulus(p_stimulus_id UUID, p_aktor_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_stimulus soal_stimulus%ROWTYPE;
    v_baru UUID;
    v_soal soal_bank%ROWTYPE;
    v_jumlah INT := 0;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    SELECT * INTO v_stimulus FROM soal_stimulus WHERE id = p_stimulus_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_stimulus.penulis_id <> p_aktor_id THEN RETURN jsonb_build_object('status', 'bukan_penulis'); END IF;
    IF v_stimulus.status <> 'terpublikasi' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
    IF NOT studio_soal_mentor_eligible(p_aktor_id, v_stimulus.subtes_id) THEN
        RETURN jsonb_build_object('status', 'tidak_eligible');
    END IF;

    IF EXISTS (SELECT 1 FROM soal_stimulus
               WHERE keluarga_id = v_stimulus.keluarga_id AND status IN ('draf', 'diajukan', 'ditolak'))
       OR EXISTS (SELECT 1 FROM soal_bank s
                  WHERE s.status IN ('draf', 'diajukan', 'ditolak')
                    AND s.keluarga_id IN (SELECT keluarga_id FROM soal_bank
                                          WHERE stimulus_id = p_stimulus_id AND status = 'terpublikasi')) THEN
        RETURN jsonb_build_object('status', 'ada_versi_terbuka');
    END IF;

    PERFORM 1 FROM soal_bank WHERE stimulus_id = p_stimulus_id AND status = 'terpublikasi' FOR UPDATE;

    INSERT INTO soal_stimulus (keluarga_id, versi, menggantikan_id, subtes_id, judul_internal, konten,
                               sumber_rujukan, penulis_id)
    SELECT keluarga_id,
           (SELECT max(versi) + 1 FROM soal_stimulus WHERE keluarga_id = v_stimulus.keluarga_id),
           id, subtes_id, judul_internal, konten, sumber_rujukan, penulis_id
    FROM soal_stimulus WHERE id = p_stimulus_id
    RETURNING id INTO v_baru;

    FOR v_soal IN SELECT * FROM soal_bank WHERE stimulus_id = p_stimulus_id AND status = 'terpublikasi' ORDER BY urutan_dalam_stimulus, id LOOP
        INSERT INTO soal_bank (
            keluarga_id, versi, menggantikan_id, subtes_id, topik_id, stimulus_id, urutan_dalam_stimulus,
            tipe, redaksi, konten, kunci, pembahasan, sumber_rujukan, tingkat_kesulitan, level_kognitif,
            estimasi_waktu_detik, aturan_skor, bobot, sumber, penulis_id
        ) VALUES (
            v_soal.keluarga_id,
            (SELECT max(versi) + 1 FROM soal_bank WHERE keluarga_id = v_soal.keluarga_id),
            v_soal.id, v_soal.subtes_id, v_soal.topik_id, v_baru, v_soal.urutan_dalam_stimulus,
            v_soal.tipe, v_soal.redaksi, v_soal.konten, v_soal.kunci, v_soal.pembahasan, v_soal.sumber_rujukan,
            v_soal.tingkat_kesulitan, v_soal.level_kognitif, v_soal.estimasi_waktu_detik, v_soal.aturan_skor,
            v_soal.bobot, v_soal.sumber, v_soal.penulis_id
        );
        v_jumlah := v_jumlah + 1;
    END LOOP;

    PERFORM studio_soal_tulis_log('stimulus', v_baru, p_aktor_id, 'mentor', 'versi_baru', NULL, NULL,
                                  jsonb_build_object('dari', p_stimulus_id, 'jumlah_soal', v_jumlah));
    RETURN jsonb_build_object('status', 'versi_dibuat', 'stimulus_id', v_baru, 'jumlah_soal', v_jumlah);
END $$;

-- Arsipkan soal (penulis, atau Admin). Soal 'diajukan' harus ditarik dulu.
-- Ditolak bila dipakai paket terbit/menunggu_soal.
-- Gagal: input_tidak_valid | bukan_admin | tidak_ditemukan | bukan_penulis
--        | status_tidak_valid | dipakai_paket
CREATE OR REPLACE FUNCTION studio_soal_arsipkan_soal(p_soal_id UUID, p_aktor_id UUID, p_peran TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_paket UUID[];
BEGIN
    PERFORM studio_soal_mulai_rpc();
    IF p_peran NOT IN ('mentor', 'admin') THEN RETURN jsonb_build_object('status', 'input_tidak_valid'); END IF;
    IF p_peran = 'admin' AND NOT studio_soal_admin_aktif(p_aktor_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    SELECT * INTO v_soal FROM soal_bank WHERE id = p_soal_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF p_peran = 'mentor' AND v_soal.penulis_id <> p_aktor_id THEN
        RETURN jsonb_build_object('status', 'bukan_penulis');
    END IF;
    IF v_soal.status NOT IN ('draf', 'ditolak', 'terpublikasi') THEN
        RETURN jsonb_build_object('status', 'status_tidak_valid');
    END IF;

    SELECT coalesce(array_agg(p.id), ARRAY[]::UUID[]) INTO v_paket
    FROM paket_soal p JOIN paket_soal_item i ON i.paket_id = p.id
    WHERE i.soal_id = p_soal_id AND p.status IN ('terpublikasi', 'menunggu_soal');
    IF cardinality(v_paket) > 0 THEN
        RETURN jsonb_build_object('status', 'dipakai_paket', 'paket_ids', to_jsonb(v_paket));
    END IF;

    UPDATE soal_bank SET status = 'diarsipkan' WHERE id = p_soal_id;
    PERFORM studio_soal_tulis_log('soal', p_soal_id, p_aktor_id, p_peran, 'arsipkan', NULL, NULL, to_jsonb(v_soal));
    RETURN jsonb_build_object('status', 'diarsipkan');
END $$;

-- Ganti SELURUH isi paket draf sekaligus (urutan = urutan array).
-- Aturan: maks. 100 soal, tanpa duplikat, se-subtes; tiap soal terbit, ATAU
-- draf/diajukan/ditolak milik pembuat paket sendiri, ATAU sudah ada di paket
-- ini (mis. versi 'digantikan' hasil salinan versi paket); soal berstimulus
-- yang sama wajib berurutan (satu blok).
-- Gagal: tidak_ditemukan | bukan_pembuat | status_tidak_valid | tidak_eligible
--        | terlalu_banyak | soal_duplikat | soal_tidak_ditemukan | beda_subtes
--        | soal_tidak_boleh | stimulus_tidak_berurutan
CREATE OR REPLACE FUNCTION studio_soal_simpan_item_paket(p_paket_id UUID, p_aktor_id UUID, p_soal_ids UUID[])
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_paket paket_soal%ROWTYPE;
    v_ids UUID[] := coalesce(p_soal_ids, ARRAY[]::UUID[]);
    v_n INT;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    SELECT * INTO v_paket FROM paket_soal WHERE id = p_paket_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_paket.pembuat_id <> p_aktor_id THEN RETURN jsonb_build_object('status', 'bukan_pembuat'); END IF;
    IF v_paket.status <> 'draf' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
    IF NOT studio_soal_mentor_eligible(p_aktor_id, v_paket.subtes_id) THEN
        RETURN jsonb_build_object('status', 'tidak_eligible');
    END IF;

    v_n := cardinality(v_ids);
    IF v_n > 100 THEN RETURN jsonb_build_object('status', 'terlalu_banyak'); END IF;
    IF (SELECT count(DISTINCT x) FROM unnest(v_ids) AS x) <> v_n THEN
        RETURN jsonb_build_object('status', 'soal_duplikat');
    END IF;
    IF (SELECT count(*) FROM soal_bank WHERE id = ANY (v_ids)) <> v_n THEN
        RETURN jsonb_build_object('status', 'soal_tidak_ditemukan');
    END IF;
    IF EXISTS (SELECT 1 FROM soal_bank WHERE id = ANY (v_ids) AND subtes_id <> v_paket.subtes_id) THEN
        RETURN jsonb_build_object('status', 'beda_subtes');
    END IF;
    IF EXISTS (
        SELECT 1 FROM soal_bank s
        WHERE s.id = ANY (v_ids)
          AND NOT (
              s.status = 'terpublikasi'
              OR (s.status IN ('draf', 'diajukan', 'ditolak') AND s.penulis_id = p_aktor_id)
              OR EXISTS (SELECT 1 FROM paket_soal_item i WHERE i.paket_id = p_paket_id AND i.soal_id = s.id
                         AND s.status = 'digantikan')
          )
    ) THEN
        RETURN jsonb_build_object('status', 'soal_tidak_boleh');
    END IF;
    IF EXISTS (
        SELECT 1 FROM (
            SELECT s.stimulus_id, min(t.ord) AS mn, max(t.ord) AS mx, count(*) AS c
            FROM unnest(v_ids) WITH ORDINALITY AS t(soal_id, ord)
            JOIN soal_bank s ON s.id = t.soal_id
            WHERE s.stimulus_id IS NOT NULL
            GROUP BY s.stimulus_id
        ) g WHERE g.mx - g.mn + 1 <> g.c
    ) THEN
        RETURN jsonb_build_object('status', 'stimulus_tidak_berurutan');
    END IF;

    DELETE FROM paket_soal_item WHERE paket_id = p_paket_id;
    INSERT INTO paket_soal_item (paket_id, soal_id, urutan)
    SELECT p_paket_id, t.soal_id, t.ord::smallint
    FROM unnest(v_ids) WITH ORDINALITY AS t(soal_id, ord);

    RETURN jsonb_build_object('status', 'disimpan', 'jumlah_soal', v_n);
END $$;

-- Ajukan/publikasikan paket draf.
--   * semua soal terbit/digantikan            -> paket langsung terpublikasi
--   * ada draf milik pembuat                  -> draf itu ikut diajukan (soal
--     mandiri / di stimulus terbit: per soal; di stimulus draf: sekelompok),
--     paket -> 'menunggu_soal', terbit otomatis saat soal terakhir disetujui
-- Semua syarat dicek DULU; kegagalan sesudahnya = RAISE (semua batal).
-- Gagal: tidak_ditemukan | bukan_pembuat | status_tidak_valid | tidak_eligible
--        | paket_kosong | soal_tidak_boleh | ada_soal_ditolak
CREATE OR REPLACE FUNCTION studio_soal_ajukan_paket(p_paket_id UUID, p_aktor_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_paket paket_soal%ROWTYPE;
    v_soal soal_bank%ROWTYPE;
    v_stimulus_id UUID;
    v_hasil JSONB;
    v_diajukan UUID[] := ARRAY[]::UUID[];
    v_stimulus_diajukan UUID[] := ARRAY[]::UUID[];
BEGIN
    PERFORM studio_soal_mulai_rpc();
    SELECT * INTO v_paket FROM paket_soal WHERE id = p_paket_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_paket.pembuat_id <> p_aktor_id THEN RETURN jsonb_build_object('status', 'bukan_pembuat'); END IF;
    IF v_paket.status <> 'draf' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
    IF NOT studio_soal_mentor_eligible(p_aktor_id, v_paket.subtes_id) THEN
        RETURN jsonb_build_object('status', 'tidak_eligible');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM paket_soal_item WHERE paket_id = p_paket_id) THEN
        RETURN jsonb_build_object('status', 'paket_kosong');
    END IF;

    PERFORM 1 FROM soal_bank s JOIN paket_soal_item i ON i.soal_id = s.id
    WHERE i.paket_id = p_paket_id FOR UPDATE OF s;

    -- Item tidak sah: diarsipkan, atau belum terbit tapi milik orang lain.
    IF EXISTS (
        SELECT 1 FROM paket_soal_item i JOIN soal_bank s ON s.id = i.soal_id
        WHERE i.paket_id = p_paket_id
          AND (s.status = 'diarsipkan'
               OR (s.status IN ('draf', 'diajukan', 'ditolak') AND s.penulis_id <> p_aktor_id))
    ) THEN
        RETURN jsonb_build_object('status', 'soal_tidak_boleh');
    END IF;
    -- Soal (atau stimulusnya) ditolak harus diperbaiki & diajukan ulang dulu.
    IF EXISTS (
        SELECT 1 FROM paket_soal_item i JOIN soal_bank s ON s.id = i.soal_id
        LEFT JOIN soal_stimulus st ON st.id = s.stimulus_id
        WHERE i.paket_id = p_paket_id
          AND (s.status = 'ditolak' OR (s.status = 'draf' AND st.status IN ('ditolak', 'digantikan', 'diarsipkan')))
    ) THEN
        RETURN jsonb_build_object('status', 'ada_soal_ditolak');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM paket_soal_item i JOIN soal_bank s ON s.id = i.soal_id
        WHERE i.paket_id = p_paket_id AND s.status NOT IN ('terpublikasi', 'digantikan')
    ) THEN
        PERFORM studio_soal_terbitkan_paket(p_paket_id, p_aktor_id);
        RETURN jsonb_build_object('status', 'terpublikasi', 'paket_id', p_paket_id);
    END IF;

    -- Kelompok stimulus draf: ajukan sekelompok (sekali per stimulus).
    FOR v_stimulus_id IN
        SELECT DISTINCT s.stimulus_id
        FROM paket_soal_item i JOIN soal_bank s ON s.id = i.soal_id
        JOIN soal_stimulus st ON st.id = s.stimulus_id
        WHERE i.paket_id = p_paket_id AND s.status = 'draf' AND st.status = 'draf'
    LOOP
        v_hasil := studio_soal_ajukan_stimulus(v_stimulus_id, p_aktor_id);
        IF v_hasil->>'status' <> 'diajukan' THEN
            RAISE EXCEPTION 'studio_soal: gagal mengajukan stimulus % (%)', v_stimulus_id, v_hasil->>'status';
        END IF;
        v_stimulus_diajukan := v_stimulus_diajukan || v_stimulus_id;
    END LOOP;

    -- Sisa draf: soal mandiri / di stimulus yang sudah terbit.
    FOR v_soal IN
        SELECT s.* FROM paket_soal_item i JOIN soal_bank s ON s.id = i.soal_id
        WHERE i.paket_id = p_paket_id AND s.status = 'draf'
        ORDER BY i.urutan
    LOOP
        v_hasil := studio_soal_ajukan_soal(v_soal.id, p_aktor_id);
        IF v_hasil->>'status' <> 'diajukan' THEN
            RAISE EXCEPTION 'studio_soal: gagal mengajukan soal % (%)', v_soal.id, v_hasil->>'status';
        END IF;
        v_diajukan := v_diajukan || v_soal.id;
    END LOOP;

    UPDATE paket_soal SET status = 'menunggu_soal' WHERE id = p_paket_id;
    PERFORM studio_soal_tulis_log('paket', p_paket_id, p_aktor_id, 'mentor', 'ajukan', NULL, NULL, to_jsonb(v_paket));
    RETURN jsonb_build_object('status', 'menunggu_soal', 'paket_id', p_paket_id,
                              'soal_diajukan', to_jsonb(v_diajukan),
                              'stimulus_diajukan', to_jsonb(v_stimulus_diajukan));
END $$;

-- Versi baru paket TERBIT (salinan metadata + item, status draf). Hanya pembuat.
-- Gagal: tidak_ditemukan | bukan_pembuat | status_tidak_valid | ada_versi_terbuka
--        | tidak_eligible
CREATE OR REPLACE FUNCTION studio_soal_buat_versi_paket(p_paket_id UUID, p_aktor_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_paket paket_soal%ROWTYPE;
    v_baru UUID;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    SELECT * INTO v_paket FROM paket_soal WHERE id = p_paket_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_paket.pembuat_id <> p_aktor_id THEN RETURN jsonb_build_object('status', 'bukan_pembuat'); END IF;
    IF v_paket.status <> 'terpublikasi' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
    IF EXISTS (SELECT 1 FROM paket_soal WHERE keluarga_id = v_paket.keluarga_id AND status IN ('draf', 'menunggu_soal')) THEN
        RETURN jsonb_build_object('status', 'ada_versi_terbuka');
    END IF;
    IF NOT studio_soal_mentor_eligible(p_aktor_id, v_paket.subtes_id) THEN
        RETURN jsonb_build_object('status', 'tidak_eligible');
    END IF;

    INSERT INTO paket_soal (keluarga_id, versi, menggantikan_id, subtes_id, judul, deskripsi, durasi_menit, pembuat_id)
    SELECT keluarga_id,
           (SELECT max(versi) + 1 FROM paket_soal WHERE keluarga_id = v_paket.keluarga_id),
           id, subtes_id, judul, deskripsi, durasi_menit, pembuat_id
    FROM paket_soal WHERE id = p_paket_id
    RETURNING id INTO v_baru;

    INSERT INTO paket_soal_item (paket_id, soal_id, urutan)
    SELECT v_baru, soal_id, urutan FROM paket_soal_item WHERE paket_id = p_paket_id;

    PERFORM studio_soal_tulis_log('paket', v_baru, p_aktor_id, 'mentor', 'versi_baru', NULL, NULL,
                                  jsonb_build_object('dari', p_paket_id));
    RETURN jsonb_build_object('status', 'versi_dibuat', 'paket_id', v_baru);
END $$;

-- Arsipkan paket (pembuat, atau Admin). Status draf/menunggu_soal/terpublikasi.
-- Gagal: input_tidak_valid | bukan_admin | tidak_ditemukan | bukan_pembuat
--        | status_tidak_valid
CREATE OR REPLACE FUNCTION studio_soal_arsipkan_paket(p_paket_id UUID, p_aktor_id UUID, p_peran TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_paket paket_soal%ROWTYPE;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    IF p_peran NOT IN ('mentor', 'admin') THEN RETURN jsonb_build_object('status', 'input_tidak_valid'); END IF;
    IF p_peran = 'admin' AND NOT studio_soal_admin_aktif(p_aktor_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    SELECT * INTO v_paket FROM paket_soal WHERE id = p_paket_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF p_peran = 'mentor' AND v_paket.pembuat_id <> p_aktor_id THEN
        RETURN jsonb_build_object('status', 'bukan_pembuat');
    END IF;
    IF v_paket.status NOT IN ('draf', 'menunggu_soal', 'terpublikasi') THEN
        RETURN jsonb_build_object('status', 'status_tidak_valid');
    END IF;
    UPDATE paket_soal SET status = 'diarsipkan' WHERE id = p_paket_id;
    PERFORM studio_soal_tulis_log('paket', p_paket_id, p_aktor_id, p_peran, 'arsipkan', NULL, NULL, to_jsonb(v_paket));
    RETURN jsonb_build_object('status', 'diarsipkan');
END $$;

-- ============================================================================
-- 7. RLS & HAK EXECUTE
-- ============================================================================
-- RLS wajib aktif di semua tabel (CLAUDE.md). TANPA policy: tertutup total
-- dari anon/authenticated, akses hanya lewat service_role di API route.
ALTER TABLE soal_topik ENABLE ROW LEVEL SECURITY;
ALTER TABLE soal_stimulus ENABLE ROW LEVEL SECURITY;
ALTER TABLE soal_bank ENABLE ROW LEVEL SECURITY;
ALTER TABLE paket_soal ENABLE ROW LEVEL SECURITY;
ALTER TABLE paket_soal_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE soal_tinjauan_log ENABLE ROW LEVEL SECURITY;

-- Supabase memberi EXECUTE ke anon/authenticated untuk fungsi baru di schema
-- public secara default — cabut semuanya, beri hanya ke service_role.
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname LIKE 'studio_soal_%'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- ============================================================================
-- STUDIO SOAL — PENUGASAN MENTOR KE SUBTES (PR 3a, revisi K2)
-- ============================================================================
-- Disalin APA ADANYA dari db/add_studio_soal_penugasan.sql (bagian 1-5).
-- Mendefinisikan ulang studio_soal_mentor_eligible &
-- studio_soal_hitung_peninjau_eligible: hak menulis/meninjau soal =
-- studio_soal_penugasan (ditetapkan Admin), BUKAN mentor_subtes_diampu.

-- ============================================================================
-- 1. TABEL
-- ============================================================================

-- Satu baris = mentor boleh menulis & meninjau soal subtes itu. PK mencegah
-- penugasan ganda.
CREATE TABLE IF NOT EXISTS studio_soal_penugasan (
    mentor_id UUID NOT NULL REFERENCES users(id),
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    ditugaskan_oleh UUID NOT NULL REFERENCES users(id),   -- Admin
    ditugaskan_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (mentor_id, subtes_id)
);

CREATE INDEX IF NOT EXISTS idx_studio_soal_penugasan_subtes ON studio_soal_penugasan(subtes_id);

-- Log audit: setiap penugasan/pencabutan yang BENAR-BENAR mengubah data.
-- Permintaan yang tidak mengubah apa pun (sudah ditugaskan / memang tidak
-- ditugaskan) tidak dicatat.
CREATE TABLE IF NOT EXISTS studio_soal_penugasan_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NOT NULL REFERENCES users(id),
    mentor_id UUID NOT NULL REFERENCES users(id),
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    aksi TEXT NOT NULL CHECK (aksi IN ('tugaskan', 'cabut')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_studio_soal_penugasan_log_mentor
    ON studio_soal_penugasan_log(mentor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_studio_soal_penugasan_log_subtes
    ON studio_soal_penugasan_log(subtes_id, created_at DESC);

-- ============================================================================
-- 2. TRIGGER PENJAGA
-- ============================================================================
-- Jaring pengaman kalau ada bug di API: tulis langsung (tanpa RPC) ditolak.
-- Penanda RPC = studio_soal_mulai_rpc()/studio_soal_dalam_rpc() dari
-- db/add_studio_soal.sql (lokal per transaksi).

CREATE OR REPLACE FUNCTION studio_soal_jaga_penugasan()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'studio_soal_penugasan tidak bisa diubah; cabut lalu tugaskan ulang lewat studio_soal_atur_penugasan';
    END IF;
    IF NOT studio_soal_dalam_rpc() THEN
        RAISE EXCEPTION 'studio_soal_penugasan hanya bisa diubah lewat studio_soal_atur_penugasan';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION studio_soal_jaga_penugasan_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION 'studio_soal_penugasan_log tidak bisa diubah atau dihapus';
    END IF;
    IF NOT studio_soal_dalam_rpc() THEN
        RAISE EXCEPTION 'studio_soal_penugasan_log hanya diisi lewat studio_soal_atur_penugasan';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_studio_soal_jaga_penugasan ON studio_soal_penugasan;
CREATE TRIGGER trg_studio_soal_jaga_penugasan
    BEFORE INSERT OR UPDATE OR DELETE ON studio_soal_penugasan
    FOR EACH ROW EXECUTE FUNCTION studio_soal_jaga_penugasan();

DROP TRIGGER IF EXISTS trg_studio_soal_jaga_penugasan_log ON studio_soal_penugasan_log;
CREATE TRIGGER trg_studio_soal_jaga_penugasan_log
    BEFORE INSERT OR UPDATE OR DELETE ON studio_soal_penugasan_log
    FOR EACH ROW EXECUTE FUNCTION studio_soal_jaga_penugasan_log();

-- ============================================================================
-- 3. FUNGSI IZIN (menggantikan versi mentor_subtes_diampu)
-- ============================================================================

-- Mentor eligible untuk subtes = role mentor ACTIVE + DITUGASKAN Admin untuk
-- subtes_id PERSIS. Mentor yang nonaktif (pending/rejected) otomatis tidak
-- eligible walau baris penugasannya masih ada.
CREATE OR REPLACE FUNCTION studio_soal_mentor_eligible(p_user_id UUID, p_subtes_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM user_roles ur
        JOIN studio_soal_penugasan sp ON sp.mentor_id = ur.user_id
        WHERE ur.user_id = p_user_id
          AND ur.role_type = 'mentor'
          AND ur.status = 'active'
          AND sp.subtes_id = p_subtes_id
    );
$$;

-- Jumlah mentor eligible untuk subtes, KECUALI user di p_kecuali (penulis).
-- Dipakai RPC ajukan (peringatan "belum ada peninjau") dan syarat publikasi
-- Admin (harus 0).
CREATE OR REPLACE FUNCTION studio_soal_hitung_peninjau_eligible(p_subtes_id UUID, p_kecuali UUID[])
RETURNS INT
LANGUAGE sql STABLE
SET search_path = public
AS $$
    SELECT count(DISTINCT ur.user_id)::int
    FROM user_roles ur
    JOIN studio_soal_penugasan sp ON sp.mentor_id = ur.user_id
    WHERE ur.role_type = 'mentor'
      AND ur.status = 'active'
      AND sp.subtes_id = p_subtes_id
      AND NOT (ur.user_id = ANY (coalesce(p_kecuali, ARRAY[]::UUID[])));
$$;

-- ============================================================================
-- 4. RPC PENUGASAN
-- ============================================================================
-- p_aksi: 'tugaskan' | 'cabut'. Hasil JSONB { status, jumlah_mentor_eligible }.
-- Sukses : 'ditugaskan' | 'dicabut' (data berubah + 1 baris log)
--          'sudah_ditugaskan' | 'tidak_ditugaskan' (tidak ada perubahan, tanpa log)
-- Gagal  : 'input_tidak_valid' | 'bukan_admin' | 'subtes_tidak_valid'
--          | 'bukan_mentor_aktif' (hanya untuk tugaskan; mencabut mentor
--          nonaktif tetap boleh)
CREATE OR REPLACE FUNCTION studio_soal_atur_penugasan(
    p_admin_id UUID,
    p_mentor_id UUID,
    p_subtes_id UUID,
    p_aksi TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_status TEXT;
    v_n INT;
BEGIN
    PERFORM studio_soal_mulai_rpc();

    IF p_admin_id IS NULL OR p_mentor_id IS NULL OR p_subtes_id IS NULL
       OR p_aksi IS NULL OR p_aksi NOT IN ('tugaskan', 'cabut') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF NOT studio_soal_subtes_snbt(p_subtes_id) THEN
        RETURN jsonb_build_object('status', 'subtes_tidak_valid');
    END IF;

    IF p_aksi = 'tugaskan' THEN
        IF NOT EXISTS (
            SELECT 1 FROM user_roles
            WHERE user_id = p_mentor_id AND role_type = 'mentor' AND status = 'active'
        ) THEN
            RETURN jsonb_build_object('status', 'bukan_mentor_aktif');
        END IF;
        INSERT INTO studio_soal_penugasan (mentor_id, subtes_id, ditugaskan_oleh)
        VALUES (p_mentor_id, p_subtes_id, p_admin_id)
        ON CONFLICT (mentor_id, subtes_id) DO NOTHING;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_status := CASE WHEN v_n = 1 THEN 'ditugaskan' ELSE 'sudah_ditugaskan' END;
    ELSE
        DELETE FROM studio_soal_penugasan WHERE mentor_id = p_mentor_id AND subtes_id = p_subtes_id;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_status := CASE WHEN v_n = 1 THEN 'dicabut' ELSE 'tidak_ditugaskan' END;
    END IF;

    IF v_n = 1 THEN
        INSERT INTO studio_soal_penugasan_log (admin_id, mentor_id, subtes_id, aksi)
        VALUES (p_admin_id, p_mentor_id, p_subtes_id, p_aksi);
    END IF;

    RETURN jsonb_build_object(
        'status', v_status,
        'jumlah_mentor_eligible', studio_soal_hitung_peninjau_eligible(p_subtes_id, NULL)
    );
END $$;

-- ============================================================================
-- 5. RLS + HAK EXECUTE
-- ============================================================================
-- RLS wajib aktif di semua tabel (CLAUDE.md) — tanpa policy: cuma service_role.
ALTER TABLE studio_soal_penugasan ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_soal_penugasan_log ENABLE ROW LEVEL SECURITY;

-- Supabase memberi EXECUTE ke anon/authenticated untuk fungsi baru di schema
-- public secara default — cabut semuanya, beri hanya ke service_role.
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname LIKE 'studio_soal_%'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;


-- Sesi PILIHAN siswa — kelas private online (BARU, November 2026, migration
-- db/add_sesi_pilihan.sql; rollback db/rollback_add_sesi_pilihan.sql). Rumus harga:
-- lib/shared/hargaSesi.ts. ADITIF SAJA: semua kolom nullable, tanpa nilai bawaan,
-- semua CHECK meloloskan NULL dan HANYA batas bawah (batas atas ditegakkan
-- aplikasi lewat hitungHargaSesi, supaya tidak menolak pembayaran yang sudah masuk). NULL di enrollments.jumlah_sesi_total = pakai
-- kelas.jumlah_sesi. Hanya DISIAPKAN di sini — dipakai kode PR3 (checkout &
-- pembayaran); jalankan migrasi SEBELUM deploy PR3.
ALTER TABLE payments ADD COLUMN sesi_tambahan INTEGER;                   -- sesi di atas kelas.jumlah_sesi
ALTER TABLE payments ADD COLUMN harga_per_sesi_tambahan DECIMAL(12,2);
ALTER TABLE payments ADD COLUMN biaya_sesi_tambahan DECIMAL(12,2);
ALTER TABLE payments ADD COLUMN jumlah_sesi_dibeli INTEGER;              -- total sesi dibeli (bisa < jumlah_sesi kelas)
ALTER TABLE payment_subtes_pilihan ADD COLUMN jumlah_sesi INTEGER;
ALTER TABLE enrollments ADD COLUMN jumlah_sesi_total INTEGER;            -- NULL = pakai kelas.jumlah_sesi
ALTER TABLE enrollments ADD COLUMN sesi_tambahan INTEGER;
ALTER TABLE enrollment_subtes ADD COLUMN kuota_sesi INTEGER;
ALTER TABLE sesi_kelas ADD COLUMN subtes_id UUID REFERENCES subtes(id);  -- tanpa ON DELETE CASCADE
ALTER TABLE payments ADD CONSTRAINT payments_jumlah_sesi_dibeli_valid
    CHECK (jumlah_sesi_dibeli IS NULL OR jumlah_sesi_dibeli >= 1);
ALTER TABLE payments ADD CONSTRAINT payments_sesi_tambahan_valid
    CHECK (sesi_tambahan IS NULL OR sesi_tambahan >= 0);
ALTER TABLE payment_subtes_pilihan ADD CONSTRAINT payment_subtes_pilihan_jumlah_sesi_valid
    CHECK (jumlah_sesi IS NULL OR jumlah_sesi >= 1);
ALTER TABLE enrollments ADD CONSTRAINT enrollments_jumlah_sesi_total_valid
    CHECK (jumlah_sesi_total IS NULL OR jumlah_sesi_total >= 1);
ALTER TABLE enrollments ADD CONSTRAINT enrollments_sesi_tambahan_valid
    CHECK (sesi_tambahan IS NULL OR sesi_tambahan >= 0);
ALTER TABLE enrollment_subtes ADD CONSTRAINT enrollment_subtes_kuota_sesi_valid
    CHECK (kuota_sesi IS NULL OR kuota_sesi >= 1);

-- ============================================================================
-- ROW LEVEL SECURITY (WAJIB — Supabase mengekspos setiap tabel lewat API publik
-- secara default. Tanpa RLS, siapa pun dengan anon key bisa baca/tulis langsung
-- ke tabel manapun, melewati seluruh business rule di application layer)
-- ============================================================================
-- Aktifkan RLS untuk SEMUA tabel di schema public. Tidak ada policy dibuat di
-- sini secara sengaja — artinya default akses via anon/authenticated key jadi
-- TERTUTUP TOTAL. Backend (Next.js API routes) tetap bisa akses normal selama
-- memakai service_role key di sisi server (key ini melewati RLS sepenuhnya).
-- Jika nanti ada kebutuhan akses langsung dari client (mis. leaderboard publik
-- di Fase 2/3), baru tambahkan policy granular per tabel saat itu terjadi.

DO $$
DECLARE
    t text;
BEGIN
    FOR t IN
        SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    END LOOP;
END $$;

-- Pengecualian sadar: ptn_jurusan dan subtes adalah data referensi PUBLIK
-- (bukan data pribadi), dan wajib bisa dibaca tanpa login karena halaman
-- Assessment sekarang bisa diakses anonim (Bagian 7.4.1b PRD). Beri akses
-- SELECT saja (bukan INSERT/UPDATE/DELETE) untuk anon & authenticated key.
CREATE POLICY "ptn_jurusan_public_read" ON ptn_jurusan
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "subtes_public_read" ON subtes
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- ============================================================================
-- CATATAN IMPLEMENTASI
-- ============================================================================
-- 1. Semua FK ke users(id) untuk "mentor_id"/"dikelola_oleh_admin_id" TIDAK divalidasi
--    di level DB bahwa role user tsb memang mentor/admin — validasi ini WAJIB
--    dilakukan di application layer (RBAC middleware, FR-1.7), karena Postgres
--    tidak bisa cek "role aktif" lintas tabel user_roles lewat FK constraint biasa.
-- 2. Audit log (Bagian 15 PRD) belum dibuat sebagai tabel terpisah di sini —
--    disarankan pakai extension seperti pgAudit atau tabel `audit_logs` generik
--    (actor_id, action, entity, entity_id, before, after, created_at) sebagai
--    langkah berikutnya jika diperlukan lebih detail.
-- 3. Tipe data DECIMAL dipakai untuk uang/skor agar presisi, hindari FLOAT.
-- 4. Sesuaikan lagi index tambahan setelah pola query nyata dari aplikasi terlihat
--    (mis. composite index leaderboard per periode di Fase 2).
-- ============================================================================
-- ============================================================================
-- Studio Soal: unggah soal massal "Buatan Sendiri" + terbit Admin (db/add_impor_soal.sql, disalin apa adanya;
-- harus tetap SESUDAH blok Studio Soal di atas karena menimpa constraint & studio_soal_cek_relasi)
-- ============================================================================
-- Migration: Studio Soal — UNGGAH SOAL MASSAL (sumber buatan_sendiri) + TERBIT OLEH ADMIN.
-- Admin mengunggah CSV (soal teks + rumus LaTeX), simpan sebagai DRAF dalam satu
-- batch, lalu menerbitkan sendiri. Jalur tinjau sejawat mentor TIDAK diubah.
--
-- Isi:
--   1. Tabel soal_impor_batch (RLS aktif, tanpa policy -> hanya service_role)
--   2. Kolom  : soal_bank.impor_batch_id, soal_stimulus.sumber, soal_stimulus.impor_batch_id
--   3. Constraint (DROP IF EXISTS + ADD):
--        soal_bank.sumber IN ('manual','buatan_sendiri'); soal_stimulus.sumber idem;
--        peninjau boleh = penulis HANYA untuk sumber 'buatan_sendiri' (Admin menulis
--        sekaligus menerbitkan); aksi log 'terbit_admin_buatan_sendiri' wajib peran admin
--   4. Penanda transaksi studio_soal.impor + fungsi studio_soal_impor_aktif()
--   5. studio_soal_cek_relasi() — sama seperti add_studio_soal.sql, KECUALI
--      pembuat baris sumber 'buatan_sendiri' cukup Admin aktif (bukan mentor ditugaskan)
--      dan hanya di dalam RPC impor
--   6. RPC studio_soal_impor_admin   (draf stimulus+soal, satu transaksi, maks. 300 soal)
--   7. RPC studio_soal_terbitkan_admin (draf buatan_sendiri -> terpublikasi, maks. 200 id)
--   8. Hak EXECUTE (hanya service_role)
--
-- Urutan: jalankan SETELAH add_studio_soal.sql, add_studio_soal_draf.sql, add_studio_soal_penugasan.sql.
-- PERHATIAN: menjalankan ulang add_studio_soal.sql SESUDAH file ini mengembalikan
-- CHECK sumber/peninjau dan studio_soal_cek_relasi() ke versi lama (unggah soal akan
-- ditolak). Kalau itu terjadi, jalankan ulang file ini.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS,
-- DROP CONSTRAINT IF EXISTS + ADD, CREATE OR REPLACE FUNCTION.
-- TIDAK menyentuh webhook/pembayaran, soal_ai, materi, tryout_attempts, dan alur tinjau sejawat.
--
-- ============================================================================
-- DRY-RUN (SQL Editor Supabase, satu kali eksekusi)
-- ============================================================================
--     BEGIN;
--     <isi file ini>
--     <isi file ini SEKALI LAGI>                    -- bukti idempotent
--     <isi db/test_studio_soal_impor_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "STUDIO SOAL IMPOR DRY-RUN [v1]: SEMUA SKENARIO LULUS".
-- Verifikasi sesudah jalan sungguhan: db/add_impor_soal_verify.sql.
-- Pembatalan: db/add_impor_soal_rollback.sql.
--
-- ============================================================================
-- HASIL RPC: JSONB { "status": "<kode>", ... }
-- ============================================================================
-- studio_soal_impor_admin : 'disimpan' (+ batch_id, jumlah_soal, jumlah_stimulus)
--     gagal: input_tidak_valid | bukan_admin | terlalu_banyak
--            | data_tidak_valid (+ jenis, indeks, detail; SELURUH batch dibatalkan)
-- studio_soal_terbitkan_admin : 'selesai' (+ diterbitkan[], stimulus_diterbitkan[],
--     dilewati[{id, alasan}]; alasan: tidak_ditemukan | bukan_draf | bukan_buatan_sendiri
--     | stimulus_tidak_valid | data_tidak_valid)
--     gagal: input_tidak_valid | bukan_admin | terlalu_banyak

-- ============================================================================
-- 1. TABEL & KOLOM
-- ============================================================================
CREATE TABLE IF NOT EXISTS soal_impor_batch (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NOT NULL REFERENCES users(id),
    nama_berkas VARCHAR(200) NOT NULL DEFAULT '',
    jumlah_baris INT NOT NULL DEFAULT 0,      -- baris data di berkas soal.csv
    jumlah_ok INT NOT NULL DEFAULT 0,         -- soal yang tersimpan sebagai draf
    jumlah_gagal INT NOT NULL DEFAULT 0,      -- baris galat yang dilewati
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE soal_impor_batch DROP CONSTRAINT IF EXISTS soal_impor_batch_angka_valid;
ALTER TABLE soal_impor_batch ADD CONSTRAINT soal_impor_batch_angka_valid
    CHECK (jumlah_baris >= 0 AND jumlah_ok >= 0 AND jumlah_gagal >= 0);

CREATE INDEX IF NOT EXISTS idx_soal_impor_batch_admin ON soal_impor_batch(admin_id, dibuat_pada DESC);

ALTER TABLE soal_bank ADD COLUMN IF NOT EXISTS impor_batch_id UUID REFERENCES soal_impor_batch(id);
ALTER TABLE soal_stimulus ADD COLUMN IF NOT EXISTS sumber TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE soal_stimulus ADD COLUMN IF NOT EXISTS impor_batch_id UUID REFERENCES soal_impor_batch(id);

CREATE INDEX IF NOT EXISTS idx_soal_bank_impor_batch ON soal_bank(impor_batch_id) WHERE impor_batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_soal_stimulus_impor_batch ON soal_stimulus(impor_batch_id) WHERE impor_batch_id IS NOT NULL;

-- ============================================================================
-- 2. CONSTRAINT
-- ============================================================================
ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_sumber_valid;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_sumber_valid CHECK (sumber IN ('manual', 'buatan_sendiri'));

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_sumber_valid;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_sumber_valid CHECK (sumber IN ('manual', 'buatan_sendiri'));

-- Soal/stimulus hasil unggahan Admin ditulis DAN diterbitkan Admin yang sama, jadi
-- peninjau = penulis diizinkan hanya untuk sumber 'buatan_sendiri'. Jejaknya ada di
-- soal_tinjauan_log (aksi 'terbit_admin_buatan_sendiri').
ALTER TABLE soal_bank DROP CONSTRAINT IF EXISTS soal_bank_peninjau_bukan_penulis;
ALTER TABLE soal_bank ADD CONSTRAINT soal_bank_peninjau_bukan_penulis
    CHECK (peninjau_id IS NULL OR peninjau_id <> penulis_id OR sumber = 'buatan_sendiri');

ALTER TABLE soal_stimulus DROP CONSTRAINT IF EXISTS soal_stimulus_peninjau_bukan_penulis;
ALTER TABLE soal_stimulus ADD CONSTRAINT soal_stimulus_peninjau_bukan_penulis
    CHECK (peninjau_id IS NULL OR peninjau_id <> penulis_id OR sumber = 'buatan_sendiri');

ALTER TABLE soal_tinjauan_log DROP CONSTRAINT IF EXISTS soal_tinjauan_log_aksi_valid;
ALTER TABLE soal_tinjauan_log ADD CONSTRAINT soal_tinjauan_log_aksi_valid
    CHECK (aksi IN ('ajukan', 'tarik', 'setujui', 'tolak', 'publikasi_admin', 'arsipkan',
                    'publikasi_paket', 'versi_baru', 'terbit_admin_buatan_sendiri'));

ALTER TABLE soal_tinjauan_log DROP CONSTRAINT IF EXISTS soal_tinjauan_log_terbit_admin_buatan_sendiri;
ALTER TABLE soal_tinjauan_log ADD CONSTRAINT soal_tinjauan_log_terbit_admin_buatan_sendiri
    CHECK (aksi <> 'terbit_admin_buatan_sendiri' OR peran = 'admin');

-- ============================================================================
-- 3. PENANDA TRANSAKSI IMPOR
-- ============================================================================
-- Hanya studio_soal_impor_admin yang menyalakannya (setelah cek Admin aktif),
-- lokal per transaksi, dan dimatikan lagi sebelum fungsi selesai.
CREATE OR REPLACE FUNCTION studio_soal_impor_aktif()
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = public
AS $$
    SELECT coalesce(current_setting('studio_soal.impor', true), '') = 'on';
$$;

-- ============================================================================
-- 4. TRIGGER RELASI — pembuat sumber 'buatan_sendiri' = Admin aktif (di dalam RPC impor)
-- ============================================================================
-- Salinan studio_soal_cek_relasi() dari db/add_studio_soal.sql; satu-satunya
-- perubahan: syarat "mentor eligible" saat INSERT dilewati untuk baris
-- sumber 'buatan_sendiri' yang dibuat Admin aktif DI DALAM studio_soal_impor_admin.
CREATE OR REPLACE FUNCTION studio_soal_cek_relasi()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_new JSONB := to_jsonb(NEW);
    v_old JSONB;
    v_subtes_berubah BOOLEAN;
    v_pemilik UUID;
    v_stimulus soal_stimulus%ROWTYPE;
    v_topik_subtes UUID;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        v_old := to_jsonb(OLD);
    END IF;
    v_subtes_berubah := TG_OP = 'INSERT' OR (v_old->>'subtes_id') IS DISTINCT FROM (v_new->>'subtes_id');

    IF v_subtes_berubah AND NOT studio_soal_subtes_snbt((v_new->>'subtes_id')::uuid) THEN
        RAISE EXCEPTION 'studio_soal: Tahap 1 hanya menerima subtes SNBT (kategori tps/literasi)';
    END IF;

    IF TG_OP = 'INSERT' AND TG_TABLE_NAME IN ('soal_bank', 'soal_stimulus', 'paket_soal') THEN
        v_pemilik := coalesce(v_new->>'penulis_id', v_new->>'pembuat_id')::uuid;
        IF NOT (
               (v_new->>'sumber') = 'buatan_sendiri'
               AND studio_soal_impor_aktif()
               AND studio_soal_admin_aktif(v_pemilik)
           )
           AND NOT studio_soal_mentor_eligible(v_pemilik, (v_new->>'subtes_id')::uuid) THEN
            RAISE EXCEPTION 'studio_soal: pembuat bukan mentor aktif yang mengampu subtes ini';
        END IF;
    END IF;

    IF TG_TABLE_NAME = 'paket_soal' AND TG_OP = 'UPDATE' AND v_subtes_berubah
       AND EXISTS (SELECT 1 FROM paket_soal_item WHERE paket_id = NEW.id) THEN
        RAISE EXCEPTION 'studio_soal: subtes paket tidak bisa diganti selama paket berisi soal';
    END IF;

    IF TG_TABLE_NAME = 'soal_bank' THEN
        IF NEW.topik_id IS NOT NULL
           AND (v_subtes_berubah OR (v_old->>'topik_id') IS DISTINCT FROM (v_new->>'topik_id')) THEN
            SELECT subtes_id INTO v_topik_subtes FROM soal_topik WHERE id = NEW.topik_id;
            IF v_topik_subtes IS DISTINCT FROM NEW.subtes_id THEN
                RAISE EXCEPTION 'studio_soal: topik berasal dari subtes lain';
            END IF;
        END IF;

        IF NEW.stimulus_id IS NOT NULL
           AND (v_subtes_berubah OR (v_old->>'stimulus_id') IS DISTINCT FROM (v_new->>'stimulus_id')) THEN
            SELECT * INTO v_stimulus FROM soal_stimulus WHERE id = NEW.stimulus_id;
            IF v_stimulus.subtes_id IS DISTINCT FROM NEW.subtes_id THEN
                RAISE EXCEPTION 'studio_soal: stimulus berasal dari subtes lain';
            END IF;
            IF v_stimulus.penulis_id IS DISTINCT FROM NEW.penulis_id THEN
                RAISE EXCEPTION 'studio_soal: hanya penulis stimulus yang boleh menambah soal ke stimulus itu';
            END IF;
            IF v_stimulus.status IN ('diajukan', 'digantikan', 'diarsipkan') THEN
                RAISE EXCEPTION 'studio_soal: soal tidak bisa ditambahkan ke stimulus berstatus %', v_stimulus.status;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END $$;

-- ============================================================================
-- 5. RPC IMPOR (DRAF)
-- ============================================================================
-- p_batch (JSONB, dari API — sudah lolos validasi impor di server):
--   nama_berkas, jumlah_baris, jumlah_gagal
--   stimulus: [ { kode, subtes_id, judul_internal, konten, sumber_rujukan } ]
--   soal    : [ { subtes_id, topik_id, stimulus_kode, urutan_dalam_stimulus, tipe, redaksi,
--                 konten, kunci, pembahasan, sumber_rujukan, tingkat_kesulitan,
--                 level_kognitif, estimasi_waktu_detik } ]
-- Semua-atau-tidak: seluruh penyisipan ada di satu sub-transaksi; galat apa pun
-- membatalkan SEMUA baris batch ini (juga batch-nya).
CREATE OR REPLACE FUNCTION studio_soal_impor_admin(p_admin_id UUID, p_batch JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_batch_id UUID := gen_random_uuid();
    v_stimulus JSONB;
    v_soal JSONB;
    v_daftar_stimulus JSONB;
    v_daftar_soal JSONB;
    v_peta JSONB := '{}'::jsonb;
    v_id UUID;
    v_stimulus_id UUID;
    v_kode TEXT;
    v_n_soal INT;
    v_n_stimulus INT;
    v_idx INT := 0;
    v_jenis TEXT := 'batch';
    v_baris INT;
    v_gagal INT;
BEGIN
    PERFORM studio_soal_mulai_rpc();

    IF p_admin_id IS NULL OR p_batch IS NULL OR jsonb_typeof(p_batch) <> 'object' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    v_daftar_soal := p_batch->'soal';
    v_daftar_stimulus := coalesce(p_batch->'stimulus', '[]'::jsonb);
    IF jsonb_typeof(v_daftar_soal) IS DISTINCT FROM 'array' OR jsonb_typeof(v_daftar_stimulus) <> 'array' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;

    v_n_soal := jsonb_array_length(v_daftar_soal);
    v_n_stimulus := jsonb_array_length(v_daftar_stimulus);
    IF v_n_soal = 0 THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF v_n_soal > 300 OR v_n_stimulus > 300 THEN
        RETURN jsonb_build_object('status', 'terlalu_banyak', 'maks', 300);
    END IF;

    PERFORM set_config('studio_soal.impor', 'on', true);

    BEGIN
        v_baris := greatest(coalesce((p_batch->>'jumlah_baris')::int, v_n_soal), v_n_soal);
        v_gagal := greatest(coalesce((p_batch->>'jumlah_gagal')::int, 0), 0);

        INSERT INTO soal_impor_batch (id, admin_id, nama_berkas, jumlah_baris, jumlah_ok, jumlah_gagal)
        VALUES (v_batch_id, p_admin_id, left(coalesce(p_batch->>'nama_berkas', ''), 200), v_baris, v_n_soal, v_gagal);

        v_jenis := 'stimulus';
        FOR v_stimulus IN SELECT * FROM jsonb_array_elements(v_daftar_stimulus) LOOP
            v_idx := v_idx + 1;
            v_kode := nullif(btrim(coalesce(v_stimulus->>'kode', ''), E' \t\r\n'), '');
            IF v_kode IS NULL OR v_peta ? v_kode THEN
                RAISE EXCEPTION 'kode bacaan kosong atau ganda';
            END IF;
            INSERT INTO soal_stimulus (subtes_id, judul_internal, konten, sumber_rujukan, penulis_id,
                                       sumber, impor_batch_id)
            VALUES ((v_stimulus->>'subtes_id')::uuid,
                    left(coalesce(v_stimulus->>'judul_internal', ''), 150),
                    coalesce(v_stimulus->'konten', '{"v": 1, "blok": []}'::jsonb),
                    coalesce(v_stimulus->>'sumber_rujukan', ''),
                    p_admin_id, 'buatan_sendiri', v_batch_id)
            RETURNING id INTO v_id;
            v_peta := v_peta || jsonb_build_object(v_kode, v_id);
        END LOOP;

        v_jenis := 'soal';
        v_idx := 0;
        FOR v_soal IN SELECT * FROM jsonb_array_elements(v_daftar_soal) LOOP
            v_idx := v_idx + 1;
            v_stimulus_id := NULL;
            v_kode := nullif(btrim(coalesce(v_soal->>'stimulus_kode', ''), E' \t\r\n'), '');
            IF v_kode IS NOT NULL THEN
                IF NOT (v_peta ? v_kode) THEN
                    RAISE EXCEPTION 'kode bacaan % tidak ada di batch', v_kode;
                END IF;
                v_stimulus_id := (v_peta->>v_kode)::uuid;
            END IF;
            INSERT INTO soal_bank (subtes_id, topik_id, stimulus_id, urutan_dalam_stimulus, tipe, redaksi,
                                   konten, kunci, pembahasan, sumber_rujukan, tingkat_kesulitan,
                                   level_kognitif, estimasi_waktu_detik, penulis_id, sumber, impor_batch_id)
            VALUES ((v_soal->>'subtes_id')::uuid,
                    (v_soal->>'topik_id')::uuid,
                    v_stimulus_id,
                    CASE WHEN v_stimulus_id IS NULL THEN NULL
                         ELSE (v_soal->>'urutan_dalam_stimulus')::smallint END,
                    v_soal->>'tipe',
                    coalesce(v_soal->>'redaksi', ''),
                    coalesce(v_soal->'konten', '{"v": 1}'::jsonb),
                    coalesce(v_soal->'kunci', '{"v": 1}'::jsonb),
                    coalesce(v_soal->>'pembahasan', ''),
                    nullif(btrim(coalesce(v_soal->>'sumber_rujukan', ''), E' \t\r\n'), ''),
                    coalesce(v_soal->>'tingkat_kesulitan', 'sedang'),
                    (v_soal->>'level_kognitif')::smallint,
                    (v_soal->>'estimasi_waktu_detik')::int,
                    p_admin_id, 'buatan_sendiri', v_batch_id);
        END LOOP;
    EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('studio_soal.impor', 'off', true);
        RETURN jsonb_build_object('status', 'data_tidak_valid', 'jenis', v_jenis, 'indeks', v_idx,
                                  'detail', SQLERRM);
    END;

    PERFORM set_config('studio_soal.impor', 'off', true);
    RETURN jsonb_build_object('status', 'disimpan', 'batch_id', v_batch_id,
                              'jumlah_soal', v_n_soal, 'jumlah_stimulus', v_n_stimulus);
END $$;

-- ============================================================================
-- 6. RPC TERBIT OLEH ADMIN
-- ============================================================================
-- Draf sumber 'buatan_sendiri' -> terpublikasi. Bacaan (stimulus) draf milik soal itu ikut
-- terbit. Soal lain dilewati dan dilaporkan; satu soal bermasalah tidak
-- menggagalkan yang lain (tiap soal = sub-transaksi sendiri).
CREATE OR REPLACE FUNCTION studio_soal_terbitkan_admin(p_admin_id UUID, p_ids UUID[], p_catatan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_ids UUID[];
    v_id UUID;
    v_soal soal_bank%ROWTYPE;
    v_stimulus soal_stimulus%ROWTYPE;
    v_ok UUID[] := ARRAY[]::UUID[];
    v_stimulus_ok UUID[];
    v_dilewati JSONB := '[]'::jsonb;
    v_alasan TEXT;
    v_detail TEXT;
    v_catatan TEXT;
BEGIN
    PERFORM studio_soal_mulai_rpc();

    IF p_admin_id IS NULL OR p_ids IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    SELECT coalesce(array_agg(DISTINCT x ORDER BY x), ARRAY[]::UUID[]) INTO v_ids
    FROM unnest(p_ids) AS x WHERE x IS NOT NULL;
    IF cardinality(v_ids) = 0 THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF cardinality(v_ids) > 200 THEN
        RETURN jsonb_build_object('status', 'terlalu_banyak', 'maks', 200);
    END IF;
    v_catatan := nullif(btrim(coalesce(p_catatan, ''), E' \t\r\n'), '');

    FOREACH v_id IN ARRAY v_ids LOOP
        v_alasan := NULL;
        v_detail := NULL;
        BEGIN
            SELECT * INTO v_soal FROM soal_bank WHERE id = v_id FOR UPDATE;
            IF NOT FOUND THEN
                v_alasan := 'tidak_ditemukan';
            ELSIF v_soal.status <> 'draf' THEN
                v_alasan := 'bukan_draf';
            ELSIF v_soal.sumber <> 'buatan_sendiri' THEN
                v_alasan := 'bukan_buatan_sendiri';
            ELSE
                IF v_soal.stimulus_id IS NOT NULL THEN
                    SELECT * INTO v_stimulus FROM soal_stimulus WHERE id = v_soal.stimulus_id FOR UPDATE;
                    IF v_stimulus.status = 'draf' AND v_stimulus.sumber = 'buatan_sendiri' THEN
                        UPDATE soal_stimulus
                        SET status = 'terpublikasi', peninjau_id = p_admin_id, ditinjau_pada = now(), alasan_tolak = NULL
                        WHERE id = v_stimulus.id;
                        PERFORM studio_soal_tulis_log('stimulus', v_stimulus.id, p_admin_id, 'admin',
                                                      'terbit_admin_buatan_sendiri', v_catatan, NULL, to_jsonb(v_stimulus));
                    ELSIF v_stimulus.status <> 'terpublikasi' THEN
                        v_alasan := 'stimulus_tidak_valid';
                    END IF;
                END IF;
                IF v_alasan IS NULL THEN
                    UPDATE soal_bank
                    SET status = 'terpublikasi', peninjau_id = p_admin_id, ditinjau_pada = now(), alasan_tolak = NULL
                    WHERE id = v_soal.id;
                    PERFORM studio_soal_tulis_log('soal', v_soal.id, p_admin_id, 'admin',
                                                  'terbit_admin_buatan_sendiri', v_catatan, NULL, to_jsonb(v_soal));
                    v_ok := v_ok || v_soal.id;
                END IF;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            -- Sub-transaksi dibatalkan: stimulus yang sempat terbit untuk soal ini ikut batal.
            v_alasan := 'data_tidak_valid';
            v_detail := SQLERRM;
        END;
        IF v_alasan IS NOT NULL THEN
            v_dilewati := v_dilewati || jsonb_build_array(
                jsonb_strip_nulls(jsonb_build_object('id', v_id, 'alasan', v_alasan, 'detail', v_detail)));
        END IF;
    END LOOP;

    SELECT coalesce(array_agg(id), ARRAY[]::UUID[]) INTO v_stimulus_ok
    FROM soal_stimulus
    WHERE id IN (SELECT stimulus_id FROM soal_bank WHERE id = ANY (v_ok) AND stimulus_id IS NOT NULL)
      AND peninjau_id = p_admin_id AND ditinjau_pada = now();

    RETURN jsonb_build_object('status', 'selesai', 'diterbitkan', to_jsonb(v_ok),
                              'stimulus_diterbitkan', to_jsonb(v_stimulus_ok), 'dilewati', v_dilewati);
END $$;

-- ============================================================================
-- 7. RLS & HAK EXECUTE
-- ============================================================================
ALTER TABLE soal_impor_batch ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname LIKE 'studio_soal_%'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- >>> db/add_impor_perawatan.sql (salinan; sumber kebenaran = berkas migrasi)
-- Migration: Studio Soal — PERAWATAN SOAL "BUATAN SENDIRI" OLEH ADMIN.
-- Additive: tidak mengubah tabel/kolom/data. Hanya fungsi dan daftar aksi log.
--
-- Isi:
--   1. Aksi log baru 'ubah_admin', 'hapus_draf_admin' (wajib peran admin)
--   2. RPC studio_soal_admin_hapus_batch_draf (hapus draf satu batch impor + bacaan draf
--      yang jadi tidak punya soal; soal bukan draf dipertahankan)
--   3. Perubahan kecil studio_soal_cek_relasi() dan studio_soal_jaga_penulis_eligible()
--   4-8. RPC studio_soal_admin_simpan | _versi_baru | _terbitkan_versi | _arsipkan | _hapus_draf
--   9. Hak EXECUTE (hanya service_role)
--
-- Semua RPC: SECURITY DEFINER + search_path dikunci, cek Admin aktif di database,
-- hanya baris sumber 'buatan_sendiri', mencatat soal_tinjauan_log.
--
-- Urutan: jalankan SETELAH add_studio_soal_draf.sql dan add_impor_soal.sql.
-- PERHATIAN: menjalankan ulang add_studio_soal.sql, add_studio_soal_draf.sql, atau
-- add_impor_soal.sql SESUDAH file ini mengembalikan fungsi trigger & daftar aksi log
-- ke versi lama (edit Admin ditolak). Kalau terjadi, jalankan ulang file ini.
--
-- Idempotent: DROP CONSTRAINT IF EXISTS + ADD, CREATE OR REPLACE FUNCTION.
-- TIDAK menyentuh webhook/pembayaran, soal_ai, materi, tryout_attempts, dan alur tinjau mentor.
--
-- DRY-RUN (SQL Editor Supabase, satu kali eksekusi):
--     BEGIN;
--     <isi file ini>
--     <isi file ini SEKALI LAGI>                    -- bukti idempotent
--     <isi db/test_studio_soal_impor_perawatan_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "STUDIO SOAL PERAWATAN DRY-RUN [v1]: SEMUA SKENARIO LULUS".
-- Verifikasi sesudah jalan sungguhan: db/add_impor_perawatan_verify.sql.
-- Pembatalan: db/add_impor_perawatan_rollback.sql.
--
-- HASIL RPC: JSONB { "status": "<kode>", ... }
-- studio_soal_admin_hapus_batch_draf : 'dihapus' (+ jumlah_soal, jumlah_bacaan, dipertahankan)
--     gagal: input_tidak_valid | bukan_admin | tidak_ditemukan
-- studio_soal_admin_simpan          : 'disimpan' (+ soal_id, updated_at)
--     gagal: bukan_buatan_sendiri | terkunci | sudah_berubah | identitas_berubah | data_tidak_valid
-- studio_soal_admin_versi_baru      : 'versi_dibuat' (+ soal_id)
--     gagal: status_tidak_valid | ada_versi_terbuka (+ soal_id) | stimulus_tidak_aktif
-- studio_soal_admin_terbitkan_versi : 'versi_terbit' | semua kegagalan simpan
--     | status_tidak_valid | bukan_versi_baru | versi_lama_tidak_aktif | stimulus_tidak_aktif
-- studio_soal_admin_arsipkan        : 'diarsipkan'
--     gagal: status_tidak_valid | ada_versi_terbuka | dipakai_paket
-- studio_soal_admin_hapus_draf      : 'dihapus' (+ jumlah_bacaan)
--     gagal: status_tidak_valid | pernah_diajukan | dipakai_paket

-- ============================================================================
-- 1. AKSI LOG
-- ============================================================================
ALTER TABLE soal_tinjauan_log DROP CONSTRAINT IF EXISTS soal_tinjauan_log_aksi_valid;
ALTER TABLE soal_tinjauan_log ADD CONSTRAINT soal_tinjauan_log_aksi_valid
    CHECK (aksi IN ('ajukan', 'tarik', 'setujui', 'tolak', 'publikasi_admin', 'arsipkan',
                    'publikasi_paket', 'versi_baru', 'terbit_admin_buatan_sendiri',
                    'ubah_admin', 'hapus_draf_admin'));

ALTER TABLE soal_tinjauan_log DROP CONSTRAINT IF EXISTS soal_tinjauan_log_aksi_khusus_admin;
ALTER TABLE soal_tinjauan_log ADD CONSTRAINT soal_tinjauan_log_aksi_khusus_admin
    CHECK (aksi NOT IN ('ubah_admin', 'hapus_draf_admin') OR peran = 'admin');

-- ============================================================================
-- 2. HAPUS DRAF SATU BATCH IMPOR
-- ============================================================================
-- Dipertahankan: soal bukan draf, serta draf yang pernah diajukan atau dipakai
-- paket (tidak terjadi lewat jalur Admin; jaring pengaman). Baris batch tetap ada
-- sebagai riwayat unggahan.
CREATE OR REPLACE FUNCTION studio_soal_admin_hapus_batch_draf(p_admin_id UUID, p_batch_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_stimulus soal_stimulus%ROWTYPE;
    v_n_soal INT := 0;
    v_n_bacaan INT := 0;
    v_tahan INT;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    IF p_admin_id IS NULL OR p_batch_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    PERFORM 1 FROM soal_impor_batch WHERE id = p_batch_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;

    FOR v_soal IN
        SELECT * FROM soal_bank
        WHERE impor_batch_id = p_batch_id AND sumber = 'buatan_sendiri' AND status = 'draf'
        ORDER BY id
        FOR UPDATE
    LOOP
        IF EXISTS (SELECT 1 FROM soal_tinjauan_log WHERE objek_id = v_soal.id AND aksi = 'ajukan')
           OR EXISTS (SELECT 1 FROM paket_soal_item WHERE soal_id = v_soal.id) THEN
            CONTINUE;
        END IF;
        DELETE FROM soal_bank WHERE id = v_soal.id;
        PERFORM studio_soal_tulis_log('soal', v_soal.id, p_admin_id, 'admin', 'hapus_draf_admin', NULL, NULL,
                                      to_jsonb(v_soal));
        v_n_soal := v_n_soal + 1;
    END LOOP;

    SELECT count(*) INTO v_tahan FROM soal_bank WHERE impor_batch_id = p_batch_id;

    FOR v_stimulus IN
        SELECT s.* FROM soal_stimulus s
        WHERE s.impor_batch_id = p_batch_id AND s.sumber = 'buatan_sendiri' AND s.status = 'draf'
          AND NOT EXISTS (SELECT 1 FROM soal_bank b WHERE b.stimulus_id = s.id)
          AND NOT EXISTS (SELECT 1 FROM soal_stimulus n WHERE n.menggantikan_id = s.id)
          AND NOT EXISTS (SELECT 1 FROM soal_tinjauan_log l WHERE l.objek_id = s.id AND l.aksi = 'ajukan')
        ORDER BY s.id
        FOR UPDATE
    LOOP
        DELETE FROM soal_stimulus WHERE id = v_stimulus.id;
        PERFORM studio_soal_tulis_log('stimulus', v_stimulus.id, p_admin_id, 'admin', 'hapus_draf_admin', NULL, NULL,
                                      to_jsonb(v_stimulus));
        v_n_bacaan := v_n_bacaan + 1;
    END LOOP;

    RETURN jsonb_build_object('status', 'dihapus', 'jumlah_soal', v_n_soal, 'jumlah_bacaan', v_n_bacaan,
                              'dipertahankan', v_tahan);
END $$;

-- ============================================================================
-- 3. TRIGGER: perubahan kecil supaya Admin bisa menyunting soal Buatan Sendiri
-- ============================================================================
-- Penanda studio_soal.impor hanya dinyalakan di dalam RPC yang SUDAH memeriksa Admin
-- aktif (studio_soal_impor_admin, studio_soal_admin_*), lokal per transaksi.

-- Salinan versi db/add_impor_soal.sql; satu-satunya perubahan: draf VERSI BARU
-- (menggantikan_id terisi) tetap boleh dibuat walau penulis aslinya bukan Admin
-- aktif lagi. Penulis dipertahankan karena wajib sama dengan penulis bacaannya.
CREATE OR REPLACE FUNCTION studio_soal_cek_relasi()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_new JSONB := to_jsonb(NEW);
    v_old JSONB;
    v_subtes_berubah BOOLEAN;
    v_pemilik UUID;
    v_stimulus soal_stimulus%ROWTYPE;
    v_topik_subtes UUID;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        v_old := to_jsonb(OLD);
    END IF;
    v_subtes_berubah := TG_OP = 'INSERT' OR (v_old->>'subtes_id') IS DISTINCT FROM (v_new->>'subtes_id');

    IF v_subtes_berubah AND NOT studio_soal_subtes_snbt((v_new->>'subtes_id')::uuid) THEN
        RAISE EXCEPTION 'studio_soal: Tahap 1 hanya menerima subtes SNBT (kategori tps/literasi)';
    END IF;

    IF TG_OP = 'INSERT' AND TG_TABLE_NAME IN ('soal_bank', 'soal_stimulus', 'paket_soal') THEN
        v_pemilik := coalesce(v_new->>'penulis_id', v_new->>'pembuat_id')::uuid;
        IF NOT (
               (v_new->>'sumber') = 'buatan_sendiri'
               AND studio_soal_impor_aktif()
               AND (studio_soal_admin_aktif(v_pemilik) OR (v_new->>'menggantikan_id') IS NOT NULL)
           )
           AND NOT studio_soal_mentor_eligible(v_pemilik, (v_new->>'subtes_id')::uuid) THEN
            RAISE EXCEPTION 'studio_soal: pembuat bukan mentor aktif yang mengampu subtes ini';
        END IF;
    END IF;

    IF TG_TABLE_NAME = 'paket_soal' AND TG_OP = 'UPDATE' AND v_subtes_berubah
       AND EXISTS (SELECT 1 FROM paket_soal_item WHERE paket_id = NEW.id) THEN
        RAISE EXCEPTION 'studio_soal: subtes paket tidak bisa diganti selama paket berisi soal';
    END IF;

    IF TG_TABLE_NAME = 'soal_bank' THEN
        IF NEW.topik_id IS NOT NULL
           AND (v_subtes_berubah OR (v_old->>'topik_id') IS DISTINCT FROM (v_new->>'topik_id')) THEN
            SELECT subtes_id INTO v_topik_subtes FROM soal_topik WHERE id = NEW.topik_id;
            IF v_topik_subtes IS DISTINCT FROM NEW.subtes_id THEN
                RAISE EXCEPTION 'studio_soal: topik berasal dari subtes lain';
            END IF;
        END IF;

        IF NEW.stimulus_id IS NOT NULL
           AND (v_subtes_berubah OR (v_old->>'stimulus_id') IS DISTINCT FROM (v_new->>'stimulus_id')) THEN
            SELECT * INTO v_stimulus FROM soal_stimulus WHERE id = NEW.stimulus_id;
            IF v_stimulus.subtes_id IS DISTINCT FROM NEW.subtes_id THEN
                RAISE EXCEPTION 'studio_soal: stimulus berasal dari subtes lain';
            END IF;
            IF v_stimulus.penulis_id IS DISTINCT FROM NEW.penulis_id THEN
                RAISE EXCEPTION 'studio_soal: hanya penulis stimulus yang boleh menambah soal ke stimulus itu';
            END IF;
            IF v_stimulus.status IN ('diajukan', 'digantikan', 'diarsipkan') THEN
                RAISE EXCEPTION 'studio_soal: soal tidak bisa ditambahkan ke stimulus berstatus %', v_stimulus.status;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END $$;

-- Salinan versi db/add_studio_soal_draf.sql; tambahan: Admin menyunting baris Buatan
-- Sendiri lewat RPC (penanda transaksi) tidak butuh penugasan mentor.
CREATE OR REPLACE FUNCTION studio_soal_jaga_penulis_eligible()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_abaikan CONSTANT TEXT[] := ARRAY[
        'status', 'peninjau_id', 'diajukan_pada', 'ditinjau_pada', 'alasan_tolak', 'updated_at',
        'id', 'keluarga_id', 'versi', 'menggantikan_id', 'penulis_id', 'created_at', 'topik_id'
    ];
BEGIN
    IF (to_jsonb(OLD) - v_abaikan) IS DISTINCT FROM (to_jsonb(NEW) - v_abaikan)
       AND NOT (studio_soal_impor_aktif() AND OLD.sumber = 'buatan_sendiri' AND NEW.sumber = 'buatan_sendiri')
       AND NOT studio_soal_mentor_eligible(NEW.penulis_id, NEW.subtes_id) THEN
        RAISE EXCEPTION 'studio_soal: penulis tidak (lagi) ditugaskan ke subtes ini — isi % tidak bisa diubah', TG_TABLE_NAME;
    END IF;
    RETURN NEW;
END $$;

-- ============================================================================
-- 4. SIMPAN DRAF
-- ============================================================================
-- p_updated_at = updated_at yang dibaca layar; berbeda = soal sudah diubah di tempat lain.
-- p_data sama bentuknya dengan studio_soal_simpan_soal (sudah divalidasi API).
CREATE OR REPLACE FUNCTION studio_soal_admin_simpan(p_admin_id UUID, p_soal_id UUID, p_updated_at TIMESTAMPTZ, p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    IF p_admin_id IS NULL OR p_soal_id IS NULL OR p_updated_at IS NULL
       OR p_data IS NULL OR jsonb_typeof(p_data) <> 'object'
       OR coalesce(jsonb_typeof(p_data->'konten'), '') <> 'object'
       OR coalesce(jsonb_typeof(p_data->'kunci'), '') <> 'object'
       OR coalesce(jsonb_typeof(p_data->'level_kognitif'), 'null') NOT IN ('number', 'null')
       OR coalesce(jsonb_typeof(p_data->'estimasi_waktu_detik'), 'null') NOT IN ('number', 'null') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    SELECT * INTO v_soal FROM soal_bank WHERE id = p_soal_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_soal.sumber <> 'buatan_sendiri' THEN RETURN jsonb_build_object('status', 'bukan_buatan_sendiri'); END IF;
    IF v_soal.status <> 'draf' THEN
        RETURN jsonb_build_object('status', 'terkunci', 'status_soal', v_soal.status);
    END IF;
    IF v_soal.updated_at IS DISTINCT FROM p_updated_at THEN
        RETURN jsonb_build_object('status', 'sudah_berubah');
    END IF;
    IF (p_data ? 'subtes_id' AND p_data->>'subtes_id' IS DISTINCT FROM v_soal.subtes_id::text)
       OR (p_data ? 'tipe' AND p_data->>'tipe' IS DISTINCT FROM v_soal.tipe)
       OR (p_data ? 'stimulus_id' AND p_data->>'stimulus_id' IS DISTINCT FROM v_soal.stimulus_id::text) THEN
        RETURN jsonb_build_object('status', 'identitas_berubah');
    END IF;

    BEGIN
        PERFORM set_config('studio_soal.impor', 'on', true);
        UPDATE soal_bank
        SET redaksi = coalesce(p_data->>'redaksi', ''),
            konten = p_data->'konten',
            kunci = p_data->'kunci',
            pembahasan = coalesce(p_data->>'pembahasan', ''),
            sumber_rujukan = nullif(btrim(coalesce(p_data->>'sumber_rujukan', ''), E' \t\r\n'), ''),
            tingkat_kesulitan = coalesce(p_data->>'tingkat_kesulitan', 'sedang'),
            level_kognitif = (p_data->>'level_kognitif')::smallint,
            estimasi_waktu_detik = (p_data->>'estimasi_waktu_detik')::int
        WHERE id = p_soal_id;
        PERFORM studio_soal_tulis_log('soal', p_soal_id, p_admin_id, 'admin', 'ubah_admin', NULL, NULL, to_jsonb(v_soal));
        PERFORM set_config('studio_soal.impor', 'off', true);
    EXCEPTION WHEN check_violation OR invalid_text_representation OR numeric_value_out_of_range
                   OR not_null_violation OR raise_exception THEN
        -- Sub-transaksi dibatalkan, termasuk penandanya.
        RETURN jsonb_build_object('status', 'data_tidak_valid', 'detail', SQLERRM);
    END;

    RETURN jsonb_build_object('status', 'disimpan', 'soal_id', p_soal_id,
                              'updated_at', (SELECT updated_at FROM soal_bank WHERE id = p_soal_id));
END $$;

-- ============================================================================
-- 5. VERSI BARU DARI SOAL TERBIT
-- ============================================================================
-- Pola studio_soal_buat_versi_soal: keluarga sama, versi+1, menggantikan_id = versi
-- lama; versi lama tetap terbit. impor_batch_id ikut disalin (asal-usul soal).
CREATE OR REPLACE FUNCTION studio_soal_admin_versi_baru(p_admin_id UUID, p_soal_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_terbuka UUID;
    v_baru UUID;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    IF p_admin_id IS NULL OR p_soal_id IS NULL THEN RETURN jsonb_build_object('status', 'input_tidak_valid'); END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN RETURN jsonb_build_object('status', 'bukan_admin'); END IF;
    SELECT * INTO v_soal FROM soal_bank WHERE id = p_soal_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_soal.sumber <> 'buatan_sendiri' THEN RETURN jsonb_build_object('status', 'bukan_buatan_sendiri'); END IF;
    IF v_soal.status <> 'terpublikasi' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;

    SELECT id INTO v_terbuka FROM soal_bank
    WHERE keluarga_id = v_soal.keluarga_id AND status IN ('draf', 'diajukan', 'ditolak');
    IF FOUND THEN RETURN jsonb_build_object('status', 'ada_versi_terbuka', 'soal_id', v_terbuka); END IF;
    IF v_soal.stimulus_id IS NOT NULL
       AND (SELECT status FROM soal_stimulus WHERE id = v_soal.stimulus_id) <> 'terpublikasi' THEN
        RETURN jsonb_build_object('status', 'stimulus_tidak_aktif');
    END IF;

    BEGIN
        PERFORM set_config('studio_soal.impor', 'on', true);
        INSERT INTO soal_bank (
            keluarga_id, versi, menggantikan_id, subtes_id, topik_id, stimulus_id, urutan_dalam_stimulus,
            tipe, redaksi, konten, kunci, pembahasan, sumber_rujukan, tingkat_kesulitan, level_kognitif,
            estimasi_waktu_detik, aturan_skor, bobot, sumber, penulis_id, impor_batch_id
        )
        SELECT keluarga_id,
               (SELECT max(versi) + 1 FROM soal_bank WHERE keluarga_id = v_soal.keluarga_id),
               id, subtes_id, topik_id, stimulus_id, urutan_dalam_stimulus,
               tipe, redaksi, konten, kunci, pembahasan, sumber_rujukan, tingkat_kesulitan, level_kognitif,
               estimasi_waktu_detik, aturan_skor, bobot, sumber, penulis_id, impor_batch_id
        FROM soal_bank WHERE id = p_soal_id
        RETURNING id INTO v_baru;
        PERFORM studio_soal_tulis_log('soal', v_baru, p_admin_id, 'admin', 'versi_baru', NULL, NULL,
                                      jsonb_build_object('dari', p_soal_id));
        PERFORM set_config('studio_soal.impor', 'off', true);
    EXCEPTION WHEN check_violation OR unique_violation OR raise_exception THEN
        RETURN jsonb_build_object('status', 'data_tidak_valid', 'detail', SQLERRM);
    END;

    RETURN jsonb_build_object('status', 'versi_dibuat', 'soal_id', v_baru);
END $$;

-- ============================================================================
-- 6. SIMPAN + TERBITKAN VERSI BARU (satu transaksi)
-- ============================================================================
-- Simpan isi, versi lama -> 'digantikan' (dulu, karena indeks satu-terbit), versi baru
-- -> 'terpublikasi'. Gagal di langkah mana pun = tidak ada yang berubah.
CREATE OR REPLACE FUNCTION studio_soal_admin_terbitkan_versi(p_admin_id UUID, p_soal_id UUID, p_updated_at TIMESTAMPTZ, p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_lama soal_bank%ROWTYPE;
    v_simpan JSONB;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    IF p_admin_id IS NULL OR p_soal_id IS NULL THEN RETURN jsonb_build_object('status', 'input_tidak_valid'); END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN RETURN jsonb_build_object('status', 'bukan_admin'); END IF;
    SELECT * INTO v_soal FROM soal_bank WHERE id = p_soal_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_soal.sumber <> 'buatan_sendiri' THEN RETURN jsonb_build_object('status', 'bukan_buatan_sendiri'); END IF;
    IF v_soal.status <> 'draf' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
    IF v_soal.menggantikan_id IS NULL THEN RETURN jsonb_build_object('status', 'bukan_versi_baru'); END IF;
    SELECT * INTO v_lama FROM soal_bank WHERE id = v_soal.menggantikan_id FOR UPDATE;
    IF v_lama.status IS DISTINCT FROM 'terpublikasi' THEN
        RETURN jsonb_build_object('status', 'versi_lama_tidak_aktif');
    END IF;
    IF v_soal.stimulus_id IS NOT NULL
       AND (SELECT status FROM soal_stimulus WHERE id = v_soal.stimulus_id) <> 'terpublikasi' THEN
        RETURN jsonb_build_object('status', 'stimulus_tidak_aktif');
    END IF;

    BEGIN
        v_simpan := studio_soal_admin_simpan(p_admin_id, p_soal_id, p_updated_at, p_data);
        IF v_simpan->>'status' <> 'disimpan' THEN
            RETURN v_simpan;
        END IF;
        SELECT * INTO v_soal FROM soal_bank WHERE id = p_soal_id;
        UPDATE soal_bank SET status = 'digantikan' WHERE id = v_lama.id;
        UPDATE soal_bank
        SET status = 'terpublikasi', peninjau_id = p_admin_id, ditinjau_pada = now(), alasan_tolak = NULL
        WHERE id = p_soal_id;
        PERFORM studio_soal_tulis_log('soal', p_soal_id, p_admin_id, 'admin', 'terbit_admin_buatan_sendiri', NULL, NULL,
                                      to_jsonb(v_soal) || jsonb_build_object('menggantikan', v_lama.id));
        PERFORM studio_soal_sinkron_paket(ARRAY[p_soal_id]);
    EXCEPTION WHEN check_violation OR unique_violation OR not_null_violation OR raise_exception THEN
        RETURN jsonb_build_object('status', 'data_tidak_valid', 'detail', SQLERRM);
    END;

    RETURN jsonb_build_object('status', 'versi_terbit', 'soal_id', p_soal_id, 'menggantikan_id', v_lama.id);
END $$;

-- ============================================================================
-- 7. ARSIPKAN SOAL TERBIT
-- ============================================================================
-- Pemeriksaan tambahan Admin (sumber, status, versi terbuka), lalu memakai ulang
-- studio_soal_arsipkan_soal (cek paket + log).
CREATE OR REPLACE FUNCTION studio_soal_admin_arsipkan(p_admin_id UUID, p_soal_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_terbuka UUID;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    IF p_admin_id IS NULL OR p_soal_id IS NULL THEN RETURN jsonb_build_object('status', 'input_tidak_valid'); END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN RETURN jsonb_build_object('status', 'bukan_admin'); END IF;
    SELECT * INTO v_soal FROM soal_bank WHERE id = p_soal_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_soal.sumber <> 'buatan_sendiri' THEN RETURN jsonb_build_object('status', 'bukan_buatan_sendiri'); END IF;
    IF v_soal.status <> 'terpublikasi' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
    SELECT id INTO v_terbuka FROM soal_bank
    WHERE keluarga_id = v_soal.keluarga_id AND status IN ('draf', 'diajukan', 'ditolak');
    IF FOUND THEN RETURN jsonb_build_object('status', 'ada_versi_terbuka', 'soal_id', v_terbuka); END IF;
    RETURN studio_soal_arsipkan_soal(p_soal_id, p_admin_id, 'admin');
END $$;

-- ============================================================================
-- 8. HAPUS SATU DRAF
-- ============================================================================
-- Hanya draf. Bacaan draf Buatan Sendiri yang jadi tidak punya soal ikut dihapus.
CREATE OR REPLACE FUNCTION studio_soal_admin_hapus_draf(p_admin_id UUID, p_soal_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
    v_stimulus soal_stimulus%ROWTYPE;
    v_n_bacaan INT := 0;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    IF p_admin_id IS NULL OR p_soal_id IS NULL THEN RETURN jsonb_build_object('status', 'input_tidak_valid'); END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN RETURN jsonb_build_object('status', 'bukan_admin'); END IF;
    SELECT * INTO v_soal FROM soal_bank WHERE id = p_soal_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_soal.sumber <> 'buatan_sendiri' THEN RETURN jsonb_build_object('status', 'bukan_buatan_sendiri'); END IF;
    IF v_soal.status <> 'draf' THEN RETURN jsonb_build_object('status', 'status_tidak_valid'); END IF;
    IF EXISTS (SELECT 1 FROM soal_tinjauan_log WHERE objek_id = p_soal_id AND aksi = 'ajukan') THEN
        RETURN jsonb_build_object('status', 'pernah_diajukan');
    END IF;
    IF EXISTS (SELECT 1 FROM paket_soal_item WHERE soal_id = p_soal_id) THEN
        RETURN jsonb_build_object('status', 'dipakai_paket');
    END IF;

    DELETE FROM soal_bank WHERE id = p_soal_id;
    PERFORM studio_soal_tulis_log('soal', p_soal_id, p_admin_id, 'admin', 'hapus_draf_admin', NULL, NULL, to_jsonb(v_soal));

    SELECT s.* INTO v_stimulus FROM soal_stimulus s
    WHERE s.id = v_soal.stimulus_id AND s.sumber = 'buatan_sendiri' AND s.status = 'draf'
      AND NOT EXISTS (SELECT 1 FROM soal_bank b WHERE b.stimulus_id = s.id)
      AND NOT EXISTS (SELECT 1 FROM soal_stimulus n WHERE n.menggantikan_id = s.id)
      AND NOT EXISTS (SELECT 1 FROM soal_tinjauan_log l WHERE l.objek_id = s.id AND l.aksi = 'ajukan')
    FOR UPDATE;
    IF FOUND THEN
        DELETE FROM soal_stimulus WHERE id = v_stimulus.id;
        PERFORM studio_soal_tulis_log('stimulus', v_stimulus.id, p_admin_id, 'admin', 'hapus_draf_admin', NULL, NULL,
                                      to_jsonb(v_stimulus));
        v_n_bacaan := 1;
    END IF;

    RETURN jsonb_build_object('status', 'dihapus', 'jumlah_bacaan', v_n_bacaan);
END $$;

-- ============================================================================
-- 9. HAK EXECUTE
-- ============================================================================
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname LIKE 'studio_soal_%'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- >>> db/add_soal_media.sql (salinan; sumber kebenaran = berkas migrasi)
-- Migration: Studio Soal — GAMBAR pada soal, pembahasan, dan bacaan (unggah Word Admin).
-- Additive: tabel baru, dua bucket Storage privat, fungsi & trigger. Bentuk konten v:1
-- tidak berubah artinya; hanya boleh memuat konten.gambar / blok {jenis:"gambar"}.
--
-- Isi:
--   1. Bucket privat soal-media (gambar) & impor-staging (Word sementara), TANPA policy
--      -> hanya service_role
--   2. Tabel soal_media (RLS aktif, tanpa policy)
--   3. studio_soal_media_ref() + trigger studio_soal_jaga_media: tiap media_id harus
--      ada, dan gambar hanya untuk baris sumber 'buatan_sendiri' (jalur mentor ditolak)
--   4. studio_soal_impor_admin: menerima p_batch.media (menggantikan versi add_impor_soal.sql)
--   5. studio_soal_admin_simpan: menolak media_id yang belum terkait soal itu
--      (menggantikan versi add_impor_perawatan.sql)
--   6. RPC studio_soal_admin_media_yatim & _hapus_media (pembersihan gambar tak terpakai)
--   7. Hak EXECUTE (hanya service_role)
--
-- Versi baru (studio_soal_admin_versi_baru) menyalin konten apa adanya: media_id yang
-- sama dipakai bersama, berkas tidak digandakan.
--
-- Urutan: jalankan SETELAH add_impor_perawatan.sql.
-- PERHATIAN: menjalankan ulang add_impor_soal.sql atau add_impor_perawatan.sql SESUDAH
-- file ini mengembalikan dua fungsi di butir 4-5 ke versi tanpa gambar. Kalau terjadi,
-- jalankan ulang file ini.
--
-- Idempotent: ON CONFLICT, IF NOT EXISTS, DROP ... IF EXISTS, CREATE OR REPLACE.
-- TIDAK menyentuh webhook/pembayaran.
--
-- DRY-RUN (SQL Editor Supabase, satu kali eksekusi):
--     BEGIN;
--     <isi file ini>
--     <isi file ini SEKALI LAGI>                    -- bukti idempotent
--     <isi db/test_studio_soal_media_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "STUDIO SOAL MEDIA DRY-RUN [v1]: SEMUA SKENARIO LULUS".
-- Verifikasi sesudah jalan sungguhan: db/add_soal_media_verify.sql.
-- Pembatalan: db/add_soal_media_rollback.sql.

-- ============================================================================
-- 1. BUCKET STORAGE (privat)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    ('soal-media', 'soal-media', false, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp']),
    ('impor-staging', 'impor-staging', false, 26214400,
     ARRAY['application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ============================================================================
-- 2. TABEL
-- ============================================================================
CREATE TABLE IF NOT EXISTS soal_media (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    impor_batch_id UUID REFERENCES soal_impor_batch(id) ON DELETE SET NULL,
    path TEXT NOT NULL UNIQUE,                 -- lokasi di bucket soal-media
    mime TEXT NOT NULL,
    ukuran_byte INT NOT NULL,
    lebar INT NOT NULL,
    tinggi INT NOT NULL,
    teks_alternatif TEXT NOT NULL DEFAULT '',
    dibuat_oleh UUID NOT NULL REFERENCES users(id),
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE soal_media DROP CONSTRAINT IF EXISTS soal_media_isi_valid;
ALTER TABLE soal_media ADD CONSTRAINT soal_media_isi_valid CHECK (
    mime IN ('image/png', 'image/jpeg', 'image/webp')
    AND ukuran_byte BETWEEN 1 AND 2097152
    AND lebar BETWEEN 1 AND 2400
    AND tinggi BETWEEN 1 AND 2400
    AND length(path) BETWEEN 1 AND 200
    AND length(teks_alternatif) <= 300
);

CREATE INDEX IF NOT EXISTS idx_soal_media_batch ON soal_media(impor_batch_id) WHERE impor_batch_id IS NOT NULL;

ALTER TABLE soal_media ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 3. RUJUKAN & PENJAGA
-- ============================================================================
-- media_id yang dirujuk konten soal (konten.gambar) atau bacaan (blok gambar).
-- Hasil NULL = entri gambar tanpa media_id.
CREATE OR REPLACE FUNCTION studio_soal_media_ref(p_konten JSONB)
RETURNS SETOF TEXT
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
    SELECT lower(g->>'media_id')
    FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(p_konten->'gambar') = 'array' THEN p_konten->'gambar' ELSE '[]'::jsonb END) AS g
    UNION ALL
    SELECT lower(b->>'media_id')
    FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(p_konten->'blok') = 'array' THEN p_konten->'blok' ELSE '[]'::jsonb END) AS b
    WHERE b->>'jenis' = 'gambar';
$$;

-- Diperiksa saat konten ditulis dan saat baris diterbitkan.
CREATE OR REPLACE FUNCTION studio_soal_jaga_media()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_ref TEXT;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.konten IS NOT DISTINCT FROM OLD.konten
       AND NOT (NEW.status = 'terpublikasi' AND OLD.status IS DISTINCT FROM NEW.status) THEN
        RETURN NEW;
    END IF;
    FOR v_ref IN SELECT * FROM studio_soal_media_ref(NEW.konten) LOOP
        IF NEW.sumber <> 'buatan_sendiri' THEN
            RAISE EXCEPTION 'studio_soal: gambar hanya untuk soal Buatan Sendiri';
        END IF;
        IF v_ref IS NULL OR NOT EXISTS (SELECT 1 FROM soal_media m WHERE m.id::text = v_ref) THEN
            RAISE EXCEPTION 'studio_soal: gambar % tidak ditemukan', coalesce(v_ref, '(tanpa id)');
        END IF;
    END LOOP;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_studio_soal_jaga_media_soal ON soal_bank;
CREATE TRIGGER trg_studio_soal_jaga_media_soal
    BEFORE INSERT OR UPDATE ON soal_bank
    FOR EACH ROW EXECUTE FUNCTION studio_soal_jaga_media();

DROP TRIGGER IF EXISTS trg_studio_soal_jaga_media_stimulus ON soal_stimulus;
CREATE TRIGGER trg_studio_soal_jaga_media_stimulus
    BEFORE INSERT OR UPDATE ON soal_stimulus
    FOR EACH ROW EXECUTE FUNCTION studio_soal_jaga_media();

-- ============================================================================
-- 4. RPC IMPOR (DRAF) — tambahan p_batch.media: [{ id, path, mime, ukuran_byte, lebar, tinggi, teks_alternatif }]
-- ============================================================================
CREATE OR REPLACE FUNCTION studio_soal_impor_admin(p_admin_id UUID, p_batch JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_batch_id UUID := gen_random_uuid();
    v_stimulus JSONB;
    v_soal JSONB;
    v_daftar_stimulus JSONB;
    v_daftar_soal JSONB;
    v_daftar_media JSONB;
    v_media JSONB;
    v_peta JSONB := '{}'::jsonb;
    v_id UUID;
    v_stimulus_id UUID;
    v_kode TEXT;
    v_n_soal INT;
    v_n_stimulus INT;
    v_idx INT := 0;
    v_jenis TEXT := 'batch';
    v_baris INT;
    v_gagal INT;
BEGIN
    PERFORM studio_soal_mulai_rpc();

    IF p_admin_id IS NULL OR p_batch IS NULL OR jsonb_typeof(p_batch) <> 'object' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    v_daftar_soal := p_batch->'soal';
    v_daftar_stimulus := coalesce(p_batch->'stimulus', '[]'::jsonb);
    v_daftar_media := coalesce(p_batch->'media', '[]'::jsonb);
    IF jsonb_typeof(v_daftar_soal) IS DISTINCT FROM 'array' OR jsonb_typeof(v_daftar_stimulus) <> 'array'
       OR jsonb_typeof(v_daftar_media) <> 'array' OR jsonb_array_length(v_daftar_media) > 60 THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;

    v_n_soal := jsonb_array_length(v_daftar_soal);
    v_n_stimulus := jsonb_array_length(v_daftar_stimulus);
    IF v_n_soal = 0 THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF v_n_soal > 300 OR v_n_stimulus > 300 THEN
        RETURN jsonb_build_object('status', 'terlalu_banyak', 'maks', 300);
    END IF;

    PERFORM set_config('studio_soal.impor', 'on', true);

    BEGIN
        v_baris := greatest(coalesce((p_batch->>'jumlah_baris')::int, v_n_soal), v_n_soal);
        v_gagal := greatest(coalesce((p_batch->>'jumlah_gagal')::int, 0), 0);

        INSERT INTO soal_impor_batch (id, admin_id, nama_berkas, jumlah_baris, jumlah_ok, jumlah_gagal)
        VALUES (v_batch_id, p_admin_id, left(coalesce(p_batch->>'nama_berkas', ''), 200), v_baris, v_n_soal, v_gagal);

        -- Baris gambar lebih dulu: trigger studio_soal_jaga_media memeriksanya saat soal/bacaan disisipkan.
        v_jenis := 'media';
        FOR v_media IN SELECT * FROM jsonb_array_elements(v_daftar_media) LOOP
            v_idx := v_idx + 1;
            INSERT INTO soal_media (id, impor_batch_id, path, mime, ukuran_byte, lebar, tinggi, teks_alternatif, dibuat_oleh)
            VALUES ((v_media->>'id')::uuid, v_batch_id, v_media->>'path', v_media->>'mime',
                    (v_media->>'ukuran_byte')::int, (v_media->>'lebar')::int, (v_media->>'tinggi')::int,
                    left(coalesce(v_media->>'teks_alternatif', ''), 300), p_admin_id);
        END LOOP;

        v_jenis := 'stimulus';
        v_idx := 0;
        FOR v_stimulus IN SELECT * FROM jsonb_array_elements(v_daftar_stimulus) LOOP
            v_idx := v_idx + 1;
            v_kode := nullif(btrim(coalesce(v_stimulus->>'kode', ''), E' \t\r\n'), '');
            IF v_kode IS NULL OR v_peta ? v_kode THEN
                RAISE EXCEPTION 'kode bacaan kosong atau ganda';
            END IF;
            INSERT INTO soal_stimulus (subtes_id, judul_internal, konten, sumber_rujukan, penulis_id,
                                       sumber, impor_batch_id)
            VALUES ((v_stimulus->>'subtes_id')::uuid,
                    left(coalesce(v_stimulus->>'judul_internal', ''), 150),
                    coalesce(v_stimulus->'konten', '{"v": 1, "blok": []}'::jsonb),
                    coalesce(v_stimulus->>'sumber_rujukan', ''),
                    p_admin_id, 'buatan_sendiri', v_batch_id)
            RETURNING id INTO v_id;
            v_peta := v_peta || jsonb_build_object(v_kode, v_id);
        END LOOP;

        v_jenis := 'soal';
        v_idx := 0;
        FOR v_soal IN SELECT * FROM jsonb_array_elements(v_daftar_soal) LOOP
            v_idx := v_idx + 1;
            v_stimulus_id := NULL;
            v_kode := nullif(btrim(coalesce(v_soal->>'stimulus_kode', ''), E' \t\r\n'), '');
            IF v_kode IS NOT NULL THEN
                IF NOT (v_peta ? v_kode) THEN
                    RAISE EXCEPTION 'kode bacaan % tidak ada di batch', v_kode;
                END IF;
                v_stimulus_id := (v_peta->>v_kode)::uuid;
            END IF;
            INSERT INTO soal_bank (subtes_id, topik_id, stimulus_id, urutan_dalam_stimulus, tipe, redaksi,
                                   konten, kunci, pembahasan, sumber_rujukan, tingkat_kesulitan,
                                   level_kognitif, estimasi_waktu_detik, penulis_id, sumber, impor_batch_id)
            VALUES ((v_soal->>'subtes_id')::uuid,
                    (v_soal->>'topik_id')::uuid,
                    v_stimulus_id,
                    CASE WHEN v_stimulus_id IS NULL THEN NULL
                         ELSE (v_soal->>'urutan_dalam_stimulus')::smallint END,
                    v_soal->>'tipe',
                    coalesce(v_soal->>'redaksi', ''),
                    coalesce(v_soal->'konten', '{"v": 1}'::jsonb),
                    coalesce(v_soal->'kunci', '{"v": 1}'::jsonb),
                    coalesce(v_soal->>'pembahasan', ''),
                    nullif(btrim(coalesce(v_soal->>'sumber_rujukan', ''), E' \t\r\n'), ''),
                    coalesce(v_soal->>'tingkat_kesulitan', 'sedang'),
                    (v_soal->>'level_kognitif')::smallint,
                    (v_soal->>'estimasi_waktu_detik')::int,
                    p_admin_id, 'buatan_sendiri', v_batch_id);
        END LOOP;
    EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('studio_soal.impor', 'off', true);
        RETURN jsonb_build_object('status', 'data_tidak_valid', 'jenis', v_jenis, 'indeks', v_idx,
                                  'detail', SQLERRM);
    END;

    PERFORM set_config('studio_soal.impor', 'off', true);
    RETURN jsonb_build_object('status', 'disimpan', 'batch_id', v_batch_id,
                              'jumlah_soal', v_n_soal, 'jumlah_stimulus', v_n_stimulus);
END $$;

-- ============================================================================
-- 5. SIMPAN DRAF ADMIN — tambahan hasil 'media_asing'
-- ============================================================================
CREATE OR REPLACE FUNCTION studio_soal_admin_simpan(p_admin_id UUID, p_soal_id UUID, p_updated_at TIMESTAMPTZ, p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_soal soal_bank%ROWTYPE;
BEGIN
    PERFORM studio_soal_mulai_rpc();
    IF p_admin_id IS NULL OR p_soal_id IS NULL OR p_updated_at IS NULL
       OR p_data IS NULL OR jsonb_typeof(p_data) <> 'object'
       OR coalesce(jsonb_typeof(p_data->'konten'), '') <> 'object'
       OR coalesce(jsonb_typeof(p_data->'kunci'), '') <> 'object'
       OR coalesce(jsonb_typeof(p_data->'level_kognitif'), 'null') NOT IN ('number', 'null')
       OR coalesce(jsonb_typeof(p_data->'estimasi_waktu_detik'), 'null') NOT IN ('number', 'null') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    SELECT * INTO v_soal FROM soal_bank WHERE id = p_soal_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'tidak_ditemukan'); END IF;
    IF v_soal.sumber <> 'buatan_sendiri' THEN RETURN jsonb_build_object('status', 'bukan_buatan_sendiri'); END IF;
    IF v_soal.status <> 'draf' THEN
        RETURN jsonb_build_object('status', 'terkunci', 'status_soal', v_soal.status);
    END IF;
    IF v_soal.updated_at IS DISTINCT FROM p_updated_at THEN
        RETURN jsonb_build_object('status', 'sudah_berubah');
    END IF;
    IF (p_data ? 'subtes_id' AND p_data->>'subtes_id' IS DISTINCT FROM v_soal.subtes_id::text)
       OR (p_data ? 'tipe' AND p_data->>'tipe' IS DISTINCT FROM v_soal.tipe)
       OR (p_data ? 'stimulus_id' AND p_data->>'stimulus_id' IS DISTINCT FROM v_soal.stimulus_id::text) THEN
        RETURN jsonb_build_object('status', 'identitas_berubah');
    END IF;

    -- Form tidak menambah gambar: hanya gambar yang sudah terkait dengan soal ini.
    IF EXISTS (SELECT 1 FROM studio_soal_media_ref(p_data->'konten') AS baru
               WHERE baru IS NULL OR NOT EXISTS (SELECT 1 FROM studio_soal_media_ref(v_soal.konten) AS lama WHERE lama = baru)) THEN
        RETURN jsonb_build_object('status', 'media_asing');
    END IF;

    BEGIN
        PERFORM set_config('studio_soal.impor', 'on', true);
        UPDATE soal_bank
        SET redaksi = coalesce(p_data->>'redaksi', ''),
            konten = p_data->'konten',
            kunci = p_data->'kunci',
            pembahasan = coalesce(p_data->>'pembahasan', ''),
            sumber_rujukan = nullif(btrim(coalesce(p_data->>'sumber_rujukan', ''), E' \t\r\n'), ''),
            tingkat_kesulitan = coalesce(p_data->>'tingkat_kesulitan', 'sedang'),
            level_kognitif = (p_data->>'level_kognitif')::smallint,
            estimasi_waktu_detik = (p_data->>'estimasi_waktu_detik')::int
        WHERE id = p_soal_id;
        PERFORM studio_soal_tulis_log('soal', p_soal_id, p_admin_id, 'admin', 'ubah_admin', NULL, NULL, to_jsonb(v_soal));
        PERFORM set_config('studio_soal.impor', 'off', true);
    EXCEPTION WHEN check_violation OR invalid_text_representation OR numeric_value_out_of_range
                   OR not_null_violation OR raise_exception THEN
        -- Sub-transaksi dibatalkan, termasuk penandanya.
        RETURN jsonb_build_object('status', 'data_tidak_valid', 'detail', SQLERRM);
    END;

    RETURN jsonb_build_object('status', 'disimpan', 'soal_id', p_soal_id,
                              'updated_at', (SELECT updated_at FROM soal_bank WHERE id = p_soal_id));
END $$;

-- ============================================================================
-- 6. PEMBERSIHAN GAMBAR TAK TERPAKAI
-- ============================================================================
-- Gambar yatim = tidak dirujuk soal_bank maupun soal_stimulus mana pun (semua status
-- dan versi). API menghapus berkasnya di Storage dulu, baru barisnya; baris yang
-- berkasnya gagal dihapus tetap ada dan dicoba lagi pada pembersihan berikutnya.
-- Gambar yatim tidak bisa dirujuk lagi: simpan Admin hanya boleh memakai gambar yang
-- sudah terkait dengan soal itu, dan impor selalu membuat gambar baru.
CREATE OR REPLACE FUNCTION studio_soal_admin_media_yatim(p_admin_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hasil JSONB;
BEGIN
    IF p_admin_id IS NULL THEN RETURN jsonb_build_object('status', 'input_tidak_valid'); END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN RETURN jsonb_build_object('status', 'bukan_admin'); END IF;
    WITH dipakai AS (
        SELECT r AS id FROM soal_bank s, LATERAL studio_soal_media_ref(s.konten) AS r
        UNION
        SELECT r FROM soal_stimulus t, LATERAL studio_soal_media_ref(t.konten) AS r
    ), yatim AS (
        SELECT m.id, m.path FROM soal_media m
        WHERE NOT EXISTS (SELECT 1 FROM dipakai d WHERE d.id = m.id::text)
        ORDER BY m.dibuat_pada, m.id
        LIMIT 200
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'path', path)), '[]'::jsonb) INTO v_hasil FROM yatim;
    RETURN jsonb_build_object('status', 'ok', 'media', v_hasil);
END $$;

CREATE OR REPLACE FUNCTION studio_soal_admin_hapus_media(p_admin_id UUID, p_ids UUID[])
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_jumlah INT;
BEGIN
    IF p_admin_id IS NULL OR p_ids IS NULL THEN RETURN jsonb_build_object('status', 'input_tidak_valid'); END IF;
    IF NOT studio_soal_admin_aktif(p_admin_id) THEN RETURN jsonb_build_object('status', 'bukan_admin'); END IF;
    WITH dipakai AS (
        SELECT r AS id FROM soal_bank s, LATERAL studio_soal_media_ref(s.konten) AS r
        UNION
        SELECT r FROM soal_stimulus t, LATERAL studio_soal_media_ref(t.konten) AS r
    )
    DELETE FROM soal_media m
    WHERE m.id = ANY (p_ids) AND NOT EXISTS (SELECT 1 FROM dipakai d WHERE d.id = m.id::text);
    GET DIAGNOSTICS v_jumlah = ROW_COUNT;
    RETURN jsonb_build_object('status', 'dihapus', 'jumlah', v_jumlah);
END $$;

-- ============================================================================
-- 7. HAK EXECUTE
-- ============================================================================
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname LIKE 'studio_soal_%'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- Migration: Latihan Siswa (B1) — latihan soal acak dari soal TERPUBLIKASI, untuk
-- siswa anonim atau login. Additive: 3 tabel baru, 1 trigger, 5 RPC, 1 indeks.
--
-- Isi:
--   1. Tabel latihan_sesi, latihan_jawaban, latihan_laju (RLS aktif, tanpa policy; hak anon/authenticated
--      dicabut) + indeks lead_rate_limit(created_at)
--   2. Trigger latihan_jawaban_terkunci: jawaban yang sudah terisi tidak bisa diubah
--   3. RPC latihan_mulai, latihan_catat_jawaban, latihan_klaim_anon, latihan_baca_sesi,
--      latihan_batas_laju
--   4. Hak EXECUTE (hanya service_role)
--
-- Penilaian TIDAK dilakukan di database: server menilai dengan nilaiJawaban
-- (lib/shared/studio-soal/nilaiJawaban.ts) lalu mengirim hasilnya ke latihan_catat_jawaban.
-- Angka kuota (anonim 1, total 7; 1 latihan = 5 soal) TIDAK ditanam di sini: dikirim server dari
-- lib/shared/latihan/kuota.ts.
--
-- Urutan: jalankan SETELAH add_soal_media.sql (butuh soal_bank & subtes) dan add_leads.sql
-- (butuh lead_rate_limit untuk indeksnya).
-- Idempotent: IF NOT EXISTS, DROP ... IF EXISTS, CREATE OR REPLACE.
-- TIDAK menyentuh webhook/pembayaran.
--
-- DRY-RUN (SQL Editor Supabase, satu kali eksekusi):
--     BEGIN;
--     <isi file ini>
--     <isi file ini SEKALI LAGI>                    -- bukti idempotent
--     <isi db/test_latihan_siswa_DRYRUN.sql>
--     ROLLBACK;
--   Harapan: NOTICE "LATIHAN SISWA DRY-RUN [v1]: SEMUA SKENARIO LULUS".
-- Verifikasi sesudah jalan sungguhan: db/add_latihan_siswa_verify.sql.
-- Pembatalan: db/add_latihan_siswa_rollback.sql.

-- ============================================================================
-- 1. TABEL
-- ============================================================================
CREATE TABLE IF NOT EXISTS latihan_sesi (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pemilik_tipe TEXT NOT NULL,                   -- 'anon' | 'siswa'
    pemilik_id UUID NOT NULL,                     -- id anonim (cookie) atau users.id; tanpa FK (dua jenis)
    -- Terisi saat sesi anonim diklaim ke akun. Sesi itu TETAP dihitung pada kuota anonim
    -- asalnya, supaya klaim tidak mengembalikan jatah anonim browser yang sama.
    asal_anon_id UUID,
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    status TEXT NOT NULL DEFAULT 'berjalan',
    jumlah_soal SMALLINT NOT NULL,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    selesai_pada TIMESTAMPTZ
);

ALTER TABLE latihan_sesi DROP CONSTRAINT IF EXISTS latihan_sesi_isi_valid;
ALTER TABLE latihan_sesi ADD CONSTRAINT latihan_sesi_isi_valid CHECK (
    pemilik_tipe IN ('anon', 'siswa')
    AND status IN ('berjalan', 'selesai')
    AND jumlah_soal BETWEEN 1 AND 50
    AND (status = 'selesai') = (selesai_pada IS NOT NULL)
    AND (asal_anon_id IS NULL OR pemilik_tipe = 'siswa')
);

CREATE INDEX IF NOT EXISTS idx_latihan_sesi_pemilik ON latihan_sesi(pemilik_tipe, pemilik_id);
CREATE INDEX IF NOT EXISTS idx_latihan_sesi_asal_anon ON latihan_sesi(asal_anon_id) WHERE asal_anon_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS latihan_jawaban (
    sesi_id UUID NOT NULL REFERENCES latihan_sesi(id) ON DELETE CASCADE,
    soal_id UUID NOT NULL REFERENCES soal_bank(id) ON DELETE RESTRICT,   -- VERSI persis yang ditampilkan
    urutan SMALLINT NOT NULL,
    jawaban JSONB,
    benar BOOLEAN,
    dijawab_pada TIMESTAMPTZ,
    CONSTRAINT latihan_jawaban_sesi_soal_unik PRIMARY KEY (sesi_id, soal_id),
    CONSTRAINT latihan_jawaban_sesi_urutan_unik UNIQUE (sesi_id, urutan)
);

ALTER TABLE latihan_jawaban DROP CONSTRAINT IF EXISTS latihan_jawaban_isi_valid;
ALTER TABLE latihan_jawaban ADD CONSTRAINT latihan_jawaban_isi_valid CHECK (
    urutan >= 1
    AND (jawaban IS NULL) = (dijawab_pada IS NULL)
    AND (benar IS NULL) = (dijawab_pada IS NULL)
);

CREATE INDEX IF NOT EXISTS idx_latihan_jawaban_soal ON latihan_jawaban(soal_id);

-- Penghitung batas laju /api/latihan/* (satu baris per kunci, jendela waktu tetap).
CREATE TABLE IF NOT EXISTS latihan_laju (
    kunci TEXT PRIMARY KEY,                       -- awalan latihan-*; IP hanya sebagai HMAC
    jumlah INT NOT NULL,
    berakhir_pada TIMESTAMPTZ NOT NULL            -- akhir jendela berjalan
);

CREATE INDEX IF NOT EXISTS idx_latihan_laju_berakhir ON latihan_laju(berakhir_pada);

-- Untuk pembersihan POST /api/leads (hapus berdasarkan created_at). Aditif.
CREATE INDEX IF NOT EXISTS idx_lead_rate_limit_created_at ON lead_rate_limit(created_at);

ALTER TABLE latihan_sesi ENABLE ROW LEVEL SECURITY;
ALTER TABLE latihan_jawaban ENABLE ROW LEVEL SECURITY;
ALTER TABLE latihan_laju ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON latihan_sesi, latihan_jawaban, latihan_laju FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 2. TRIGGER: jawaban terkunci
-- ============================================================================
CREATE OR REPLACE FUNCTION latihan_jawaban_terkunci()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.dijawab_pada IS NOT NULL
       OR NEW.sesi_id IS DISTINCT FROM OLD.sesi_id
       OR NEW.soal_id IS DISTINCT FROM OLD.soal_id
       OR NEW.urutan IS DISTINCT FROM OLD.urutan THEN
        RAISE EXCEPTION 'latihan_jawaban: jawaban yang sudah terisi dan susunan soal tidak boleh diubah';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_latihan_jawaban_terkunci ON latihan_jawaban;
CREATE TRIGGER trg_latihan_jawaban_terkunci
    BEFORE UPDATE ON latihan_jawaban
    FOR EACH ROW EXECUTE FUNCTION latihan_jawaban_terkunci();

-- ============================================================================
-- 3. RPC
-- ============================================================================

-- Mulai (atau lanjutkan) latihan. Status: dimulai | dilanjutkan | kuota_habis |
-- soal_belum_tersedia | input_tidak_valid. Satu transaksi, dikunci per pemilik.
CREATE OR REPLACE FUNCTION latihan_mulai(
    p_pemilik_tipe TEXT,
    p_pemilik_id UUID,
    p_subtes_id UUID,
    p_jumlah INT DEFAULT 5,
    p_batas_total INT DEFAULT NULL,
    -- {"mudah": a, "sedang": b, "hots": c}; jumlahnya <= p_jumlah. NULL = tanpa aturan kesulitan.
    p_komposisi JSONB DEFAULT NULL,
    -- 'reguler' | 'hots' = wajib punya akses berbayar tingkat itu. NULL = pakai akses bila ada, selain itu gratis.
    p_tingkat TEXT DEFAULT NULL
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
    v_akses TEXT;                      -- tingkat akses berbayar yang dipakai; NULL = gratis
    v_bonus BOOLEAN := false;          -- sesi ini memakai kuota bonus kelas
    v_bonus_ada BOOLEAN := false;      -- punya bonus sah (walau kuotanya habis)
    v_sisa INT;
    v_masa TIMESTAMPTZ;                -- awal masa bonus, dihitung SEKALI per panggilan (v_masa_ada = sudah dihitung)
    v_masa_ada BOOLEAN := false;
    v_sumber TEXT;
    v_tingkat RECORD;
    v_sesi_bonus BOOLEAN;
    v_jumlah INT := p_jumlah;
    v_komposisi JSONB := p_komposisi;
BEGIN
    IF p_pemilik_tipe IS NULL OR p_pemilik_tipe NOT IN ('anon', 'siswa') OR p_pemilik_id IS NULL
       OR p_subtes_id IS NULL OR p_jumlah IS NULL OR p_jumlah NOT BETWEEN 1 AND 50
       OR p_batas_total IS NULL OR p_batas_total < 0
       OR (p_tingkat IS NOT NULL AND p_tingkat NOT IN ('reguler', 'hots')) THEN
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

    -- Kuota GRATIS per pemilik, lintas semua subtes (termasuk yang tidak diselesaikan).
    SELECT count(*) INTO v_terpakai FROM latihan_sesi s
    WHERE s.sumber_akses = 'gratis'
      AND ((s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
        OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id));

    -- (a) lanjutkan sesi berjalan di subtes yang sama: tidak memakai kuota (gratis maupun bonus).
    SELECT s.id, s.memakai_bonus_kelas INTO v_sesi_id, v_sesi_bonus FROM latihan_sesi s
    WHERE s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id
      AND s.subtes_id = p_subtes_id AND s.status = 'berjalan'
    ORDER BY s.dibuat_pada DESC, s.id
    LIMIT 1;
    IF FOUND THEN
        IF v_sesi_bonus THEN
            v_masa := latihan_masa_bonus(p_pemilik_id);
            v_masa_ada := true;
        END IF;
        RETURN jsonb_build_object('status', 'dilanjutkan', 'sesi_id', v_sesi_id,
                                  'stok_menipis', false, 'terpakai', v_terpakai)
               || CASE WHEN v_sesi_bonus THEN jsonb_build_object(
                          'bonus_kuota', latihan_bonus_kuota(),
                          'bonus_sisa', CASE WHEN v_masa IS NULL THEN 0
                                             ELSE greatest(latihan_bonus_kuota()
                                                           - latihan_bonus_terpakai_sejak(p_pemilik_id, p_subtes_id, v_masa), 0) END)
                       ELSE '{}'::jsonb END;
    END IF;

    -- (b) akses berbayar/admin melewati kuota; bonus kelas dibatasi kuota soal berbeda; tanpa akses, kuota gratis.
    --     Urutan: reguler berbayar, reguler bonus (bila sisa > 0), hots berbayar.
    IF p_pemilik_tipe = 'siswa' THEN
        FOR v_tingkat IN
            SELECT t.tingkat FROM (VALUES ('reguler', 1), ('hots', 2)) AS t(tingkat, urut)
            WHERE (p_tingkat IS NULL OR t.tingkat = p_tingkat)
            ORDER BY t.urut
        LOOP
            v_sumber := latihan_sumber_akses(p_pemilik_id, p_subtes_id, v_tingkat.tingkat);
            IF v_sumber = 'berbayar' THEN
                v_akses := v_tingkat.tingkat;
                EXIT;
            ELSIF v_sumber = 'bonus_kelas' THEN
                v_bonus_ada := true;
                IF NOT v_masa_ada THEN
                    v_masa := latihan_masa_bonus(p_pemilik_id);
                    v_masa_ada := true;
                END IF;
                -- Sama dengan latihan_bonus_sisa(), tetapi memakai masa bonus yang sudah dihitung (NULL = tanpa bonus sah).
                v_sisa := CASE WHEN v_masa IS NULL THEN NULL
                               ELSE greatest(latihan_bonus_kuota()
                                             - latihan_bonus_terpakai_sejak(p_pemilik_id, p_subtes_id, v_masa), 0) END;
                IF v_sisa > 0 THEN
                    v_akses := v_tingkat.tingkat;
                    v_bonus := true;
                    EXIT;
                END IF;
            END IF;
        END LOOP;
    END IF;
    IF v_akses IS NOT NULL THEN
        v_jumlah := coalesce((SELECT g.jumlah_soal_paket FROM pengaturan_latihan_subtes g
                              WHERE g.subtes_id = p_subtes_id), 20);
        IF v_bonus THEN
            v_jumlah := least(v_jumlah, v_sisa);
        END IF;
        v_komposisi := CASE v_akses
            WHEN 'reguler' THEN jsonb_build_object('mudah', (v_jumlah + 1) / 2, 'sedang', v_jumlah / 2)
        END;
    ELSIF v_bonus_ada AND (p_tingkat IS NOT NULL OR v_terpakai >= p_batas_total) THEN
        -- Bonus kelas habis, tanpa akses bayar/admin: tingkat diminta eksplisit atau jatah gratis habis = kuota_bonus_habis.
        -- Selain itu (jatah gratis 7 latihan masih ada) jatuh ke latihan gratis seperti siswa tanpa kelas.
        RETURN jsonb_build_object('status', 'kuota_bonus_habis', 'terpakai', v_terpakai,
                                  'bonus_kuota', latihan_bonus_kuota(), 'bonus_sisa', 0);
    ELSIF p_tingkat IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'tanpa_akses', 'terpakai', v_terpakai);
    ELSIF v_terpakai >= p_batas_total THEN
        RETURN jsonb_build_object('status', 'kuota_habis', 'terpakai', v_terpakai);
    END IF;

    -- (c) soal terbit; prioritas: belum pernah muncul -> jawaban TERAKHIR salah (atau muncul tanpa
    --     dijawab) -> pernah dijawab benar; acak di tiap kelompok. Per keluarga: revisi soal = soal yang sama.
    --     Akses reguler hanya soal mudah+sedang, akses hots hanya soal hots.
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
          AND (v_akses IS NULL OR (b.tingkat_kesulitan = 'hots') = (v_akses = 'hots'))
    ), bertingkat AS (
        SELECT k.*, row_number() OVER (PARTITION BY k.tingkat_kesulitan ORDER BY k.kelompok, k.acak) AS ke
        FROM kandidat k
    ), pilih AS (
        -- Soal yang belum pernah muncul (kelompok 0) SELALU didahulukan, baru jatah komposisi tiap tingkat; sisanya dari
        -- tingkat mana pun menurut prioritas. Komposisi bergeser bila soal baru satu tingkat habis.
        SELECT t.id, t.kelompok FROM bertingkat t
        ORDER BY (t.kelompok = 0) DESC, coalesce(t.ke <= (v_komposisi->>t.tingkat_kesulitan)::int, false) DESC, t.kelompok, t.acak
        LIMIT v_jumlah
    )
    SELECT array_agg(p.id ORDER BY random()), count(*) FILTER (WHERE p.kelompok = 0)
    INTO v_soal, v_baru
    FROM pilih p;

    IF v_soal IS NULL THEN
        RETURN jsonb_build_object('status', 'soal_belum_tersedia', 'terpakai', v_terpakai);
    END IF;

    -- (d) sesi + baris jawaban. Sesi bonus ditandai (sumber_akses tetap 'berbayar': tidak memakan jatah gratis).
    INSERT INTO latihan_sesi (pemilik_tipe, pemilik_id, subtes_id, jumlah_soal, sumber_akses, memakai_bonus_kelas)
    VALUES (p_pemilik_tipe, p_pemilik_id, p_subtes_id, array_length(v_soal, 1),
            CASE WHEN v_akses IS NULL THEN 'gratis' ELSE 'berbayar' END, v_bonus)
    RETURNING id INTO v_sesi_id;

    INSERT INTO latihan_jawaban (sesi_id, soal_id, urutan)
    SELECT v_sesi_id, u.soal_id, u.urutan FROM unnest(v_soal) WITH ORDINALITY AS u(soal_id, urutan);

    RETURN jsonb_build_object('status', 'dimulai', 'sesi_id', v_sesi_id,
                              'stok_menipis', v_baru < v_jumlah,
                              'terpakai', v_terpakai + CASE WHEN v_akses IS NULL THEN 1 ELSE 0 END)
           || CASE WHEN v_bonus THEN jsonb_build_object(
                      'bonus_kuota', latihan_bonus_kuota(),
                      'bonus_sisa', CASE WHEN v_masa IS NULL THEN 0
                                         ELSE greatest(latihan_bonus_kuota()
                                                       - latihan_bonus_terpakai_sejak(p_pemilik_id, p_subtes_id, v_masa), 0) END)
                   ELSE '{}'::jsonb END;
END $$;

-- Simpan satu jawaban yang SUDAH dinilai server. Status: dicatat | sudah_dijawab |
-- tidak_ditemukan (sesi bukan milik pemanggil / soal bukan bagian sesi) | input_tidak_valid.
CREATE OR REPLACE FUNCTION latihan_catat_jawaban(
    p_sesi_id UUID,
    p_pemilik_tipe TEXT,
    p_pemilik_id UUID,
    p_soal_id UUID,
    p_jawaban JSONB,
    p_benar BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_dijawab TIMESTAMPTZ;
    v_selesai BOOLEAN;
BEGIN
    IF p_sesi_id IS NULL OR p_pemilik_tipe IS NULL OR p_pemilik_id IS NULL OR p_soal_id IS NULL
       OR p_benar IS NULL OR coalesce(jsonb_typeof(p_jawaban), '') <> 'object' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;

    -- Kunci baris sesi: dua jawaban bersamaan diproses bergantian, sehingga sesi pasti ditandai selesai.
    PERFORM 1 FROM latihan_sesi
    WHERE id = p_sesi_id AND pemilik_tipe = p_pemilik_tipe AND pemilik_id = p_pemilik_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;

    SELECT dijawab_pada INTO v_dijawab FROM latihan_jawaban WHERE sesi_id = p_sesi_id AND soal_id = p_soal_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_dijawab IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'sudah_dijawab');
    END IF;

    UPDATE latihan_jawaban
    SET jawaban = p_jawaban, benar = p_benar, dijawab_pada = clock_timestamp()
    WHERE sesi_id = p_sesi_id AND soal_id = p_soal_id;

    v_selesai := NOT EXISTS (SELECT 1 FROM latihan_jawaban WHERE sesi_id = p_sesi_id AND dijawab_pada IS NULL);
    IF v_selesai THEN
        UPDATE latihan_sesi SET status = 'selesai', selesai_pada = clock_timestamp() WHERE id = p_sesi_id;
    END IF;

    RETURN jsonb_build_object('status', 'dicatat', 'selesai', v_selesai);
END $$;

-- Pindahkan sesi anonim ke akun siswa tanpa melewati p_batas_total (tertua dulu; sisanya
-- tetap milik anonim). Idempotent. Pemanggil (server) sudah memastikan p_user_id siswa aktif.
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

    SELECT count(*) INTO v_punya FROM latihan_sesi
    WHERE pemilik_tipe = 'siswa' AND pemilik_id = p_user_id AND sumber_akses = 'gratis';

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

-- Baca sesi MILIK pemanggil (tanpa isi soal/kunci). Status: ok | tidak_ditemukan.
CREATE OR REPLACE FUNCTION latihan_baca_sesi(p_sesi_id UUID, p_pemilik_tipe TEXT, p_pemilik_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_hasil JSONB;
BEGIN
    SELECT jsonb_build_object(
        'status', 'ok',
        'sesi', jsonb_build_object('id', s.id, 'subtes_id', s.subtes_id, 'subtes_nama', t.nama,
                                   'status', s.status, 'jumlah_soal', s.jumlah_soal),
        'jawaban', (SELECT jsonb_agg(jsonb_build_object('soal_id', j.soal_id, 'urutan', j.urutan,
                                      'jawaban', j.jawaban, 'benar', j.benar,
                                      'dijawab', j.dijawab_pada IS NOT NULL) ORDER BY j.urutan)
                    FROM latihan_jawaban j WHERE j.sesi_id = s.id))
    INTO v_hasil
    FROM latihan_sesi s
    JOIN subtes t ON t.id = s.subtes_id
    WHERE s.id = p_sesi_id AND s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id;

    RETURN coalesce(v_hasil, jsonb_build_object('status', 'tidak_ditemukan'));
END $$;

-- Catat satu percobaan dan jawab boleh/tidak. ATOMIK: hitung & catat dalam satu
-- INSERT ... ON CONFLICT DO UPDATE (baris kunci terkunci, permintaan serentak antre).
-- Jendela tetap: mulai pada percobaan pertama, tidak memanjang; penghitung berhenti di batas+1.
CREATE OR REPLACE FUNCTION latihan_batas_laju(
    p_kunci TEXT,
    p_batas INT,
    p_jendela_detik INT,
    p_peluang_bersih DOUBLE PRECISION DEFAULT 0.01
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_jumlah INT;
BEGIN
    IF p_kunci IS NULL OR length(p_kunci) NOT BETWEEN 1 AND 200 OR p_batas IS NULL OR p_batas < 1
       OR p_jendela_detik IS NULL OR p_jendela_detik < 1 THEN
        RAISE EXCEPTION 'latihan_batas_laju: input tidak valid';
    END IF;

    INSERT INTO latihan_laju AS l (kunci, jumlah, berakhir_pada)
    VALUES (p_kunci, 1, now() + make_interval(secs => p_jendela_detik))
    ON CONFLICT (kunci) DO UPDATE
    SET jumlah = CASE WHEN l.berakhir_pada <= now() THEN 1 ELSE least(l.jumlah, p_batas) + 1 END,
        berakhir_pada = CASE WHEN l.berakhir_pada <= now() THEN excluded.berakhir_pada ELSE l.berakhir_pada END
    RETURNING l.jumlah INTO v_jumlah;

    -- Sesekali buang baris kedaluwarsa. SKIP LOCKED: tidak menunggu (dan tidak deadlock).
    IF random() < p_peluang_bersih THEN
        DELETE FROM latihan_laju WHERE kunci IN (
            SELECT kunci FROM latihan_laju WHERE berakhir_pada <= now() LIMIT 500 FOR UPDATE SKIP LOCKED
        );
    END IF;

    RETURN v_jumlah <= p_batas;
END $$;

-- ============================================================================
-- 4. HAK EXECUTE: hanya service_role
-- ============================================================================
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('latihan_mulai', 'latihan_catat_jawaban', 'latihan_klaim_anon', 'latihan_baca_sesi',
                            'latihan_batas_laju', 'latihan_jawaban_terkunci')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- ============================================================================
-- ASSESSMENT SNBT TAHAP 1 (db/add_assessment_snbt_a1.sql)
-- ============================================================================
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
    status_peserta TEXT CHECK (status_peserta IN ('siswa_akhir', 'lulusan_3_tahun', 'di_luar')),  -- NULL: tidak ditanyakan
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
      {"kode": "lbi", "nama": "Literasi Ilmu Pengetahuan", "urutan": 5},
      {"kode": "lbe", "nama": "Literasi Bahasa Inggris", "urutan": 6},
      {"kode": "pm",  "nama": "Penalaran Matematika", "urutan": 7}
    ]$j$::jsonb,
    -- Skala resmi tidak dipublikasikan (maksimum 2025 tercatat 819,85): batas sengaja longgar.
    0, 1000,
    $j${
      "info_pendaftaran": "Pada SNBT 2026, kamu memilih prodi di awal, saat mendaftar UTBK, sebelum tes dan sebelum skor diketahui. Pilihan terkunci setelah \"simpan permanen\".",
      "penjelasan_snbp": "Lulusan SNBP tidak boleh ikut SNBT (aturan resmi 2026).",
      "syarat_peserta": "SNBT diikuti siswa tahun terakhir atau lulusan paling lama 3 tahun terakhir.",
      "kip": {"pesan": "Pendaftar KIP Kuliah tidak boleh memilih PTN atau prodi di bawah Kementerian Agama, misalnya UIN."},
      "pola_uin": "^(UIN|IAIN|STAIN|Universitas Islam Negeri|Institut Agama Islam Negeri|Sekolah Tinggi Agama Islam Negeri)\\b",
      "maks_sarjana": 2,
      "pola_portofolio": {"seni": "\\b(seni|senirupa|musik|musikologi|etnomusikologi|tari|teater|karawitan|pedalangan|kriya)\\b|desain (dan )?(komunikasi visual|grafis|interior|produk|mode)", "olahraga": "olahraga|keolahragaan|jasmani|kepelatihan|pjkr"}
    }$j$::jsonb,
    'Keketatan dihitung dari peminat tahun lalu dibanding daya tampung. Ini perkiraan Dimentoring, bukan jaminan hasil seleksi.',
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

-- ============================================================================
-- REFERRAL: penukaran & konversi atomik (db/add_referral_penguatan.sql)
-- ============================================================================
-- Hasil: {status: ok | reward_tidak_ada | stok_habis | poin_kurang, nama_reward}
CREATE OR REPLACE FUNCTION tukar_poin(p_user_id UUID, p_reward_id UUID) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_saldo INT;
    v_reward reward_catalog%ROWTYPE;
BEGIN
    -- Urutan kunci tetap: profil poin dulu, lalu reward.
    SELECT total_poin INTO v_saldo FROM gamifikasi_profiles WHERE user_id = p_user_id FOR UPDATE;
    SELECT * INTO v_reward FROM reward_catalog WHERE id = p_reward_id FOR UPDATE;
    IF v_reward.id IS NULL THEN
        RETURN jsonb_build_object('status', 'reward_tidak_ada');
    END IF;
    IF v_reward.stok_atau_anggaran_tersisa <= 0 THEN
        RETURN jsonb_build_object('status', 'stok_habis');
    END IF;
    IF v_saldo IS NULL OR v_reward.biaya_poin <= 0 OR v_saldo < v_reward.biaya_poin THEN
        RETURN jsonb_build_object('status', 'poin_kurang');
    END IF;

    UPDATE gamifikasi_profiles SET total_poin = total_poin - v_reward.biaya_poin WHERE user_id = p_user_id;
    UPDATE reward_catalog SET stok_atau_anggaran_tersisa = stok_atau_anggaran_tersisa - 1 WHERE id = p_reward_id;
    INSERT INTO reward_redemptions (user_id, reward_catalog_id, poin_terpakai, status)
    VALUES (p_user_id, p_reward_id, v_reward.biaya_poin, 'diproses');

    RETURN jsonb_build_object('status', 'ok', 'nama_reward', v_reward.nama_reward);
END $$;

-- Keputusan Admin atas penukaran; 'gagal' mengembalikan poin dalam transaksi yang sama, sekali saja.
-- Hasil: {status: ok | sudah_diproses, user_id}
CREATE OR REPLACE FUNCTION putuskan_penukaran(p_redemption_id UUID, p_status TEXT) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tukar reward_redemptions%ROWTYPE;
BEGIN
    IF p_status IS NULL OR p_status NOT IN ('selesai', 'gagal') THEN
        RAISE EXCEPTION 'status penukaran tidak valid: %', p_status;
    END IF;
    SELECT * INTO v_tukar FROM reward_redemptions WHERE id = p_redemption_id FOR UPDATE;
    IF v_tukar.id IS NULL OR v_tukar.status <> 'diproses' THEN
        RETURN jsonb_build_object('status', 'sudah_diproses');
    END IF;

    UPDATE reward_redemptions SET status = p_status::redemption_status WHERE id = v_tukar.id;
    IF p_status = 'gagal' THEN
        -- Penambahan relatif pada baris yang dikunci upsert: tidak menimpa perubahan saldo lain.
        INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_tukar.user_id, v_tukar.poin_terpakai)
        ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
    END IF;

    RETURN jsonb_build_object('status', 'ok', 'user_id', v_tukar.user_id);
END $$;

REVOKE ALL ON FUNCTION tukar_poin(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tukar_poin(UUID, UUID) TO service_role;
REVOKE ALL ON FUNCTION putuskan_penukaran(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION putuskan_penukaran(UUID, TEXT) TO service_role;

-- Hasil: {status: cair | tertunda | dibatalkan | bukan_rekrut | perekrut_sama | ditahan | tidak_ada, ...}
-- "Sesi confirmed" = dikonfirmasi siswa, atau ditandai mentor dan 24 jam tanpa jawaban (lib/shared/statusSesi.ts).
CREATE OR REPLACE FUNCTION proses_rekrut_mentor(p_mentor_user_id UUID) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ref referrals%ROWTYPE;
    v_cfg referral_reward_config%ROWTYPE;
    v_pertemuan INT;
    v_poin INT;
BEGIN
    SELECT * INTO v_ref FROM referrals
     WHERE referee_id = p_mentor_user_id AND status IN ('terdaftar', 'dalam_proses') FOR UPDATE;
    IF v_ref.id IS NULL THEN
        RETURN jsonb_build_object('status', 'tidak_ada');
    END IF;
    IF v_ref.referrer_id = v_ref.referee_id THEN
        RETURN jsonb_build_object('status', 'perekrut_sama');
    END IF;
    -- Ditolak Admin: poin tertunda dibuang, referral kembali menjadi referral siswa biasa.
    IF v_ref.jenis = 'rekrut_mentor'
       AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = v_ref.referee_id AND role_type = 'mentor' AND status IN ('pending', 'active'))
       AND NOT EXISTS (SELECT 1 FROM referral_rewards WHERE referral_id = v_ref.id AND status_pencairan <> 'tertunda') THEN
        DELETE FROM referral_rewards WHERE referral_id = v_ref.id AND status_pencairan = 'tertunda';
        UPDATE referrals SET jenis = 'siswa', status = 'terdaftar' WHERE id = v_ref.id;
        RETURN jsonb_build_object('status', 'dibatalkan');
    END IF;
    SELECT * INTO v_cfg FROM referral_reward_config WHERE id = 1;
    IF v_cfg.id IS NULL THEN
        RAISE EXCEPTION 'referral_reward_config kosong';
    END IF;

    IF v_ref.jenis <> 'rekrut_mentor' THEN
        IF NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = v_ref.referee_id AND role_type = 'mentor' AND status IN ('pending', 'active'))
           OR NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = v_ref.referrer_id AND role_type = 'mentor' AND status = 'active') THEN
            RETURN jsonb_build_object('status', 'bukan_rekrut');
        END IF;
        UPDATE referrals SET jenis = 'rekrut_mentor', status = 'dalam_proses' WHERE id = v_ref.id;
    END IF;

    INSERT INTO referral_rewards (referral_id, penerima, jenis_reward, nominal_atau_poin, status_pencairan, sumber)
    VALUES (v_ref.id, 'referrer', 'poin', v_cfg.poin_rekrut_mentor, 'tertunda', 'mentor_direkrut')
    ON CONFLICT (referral_id, penerima) DO NOTHING;

    -- Pertemuan unik (kelas, tanggal) mentor ini, bukan baris: satu pertemuan grup punya satu baris per siswa.
    SELECT count(DISTINCT (e.kelas_id, s.tanggal_dilaksanakan)) INTO v_pertemuan
      FROM sesi_kelas s JOIN enrollments e ON e.id = s.enrollment_id
     WHERE s.mentor_id = p_mentor_user_id AND s.dikonfirmasi_mentor AND s.tanggal_dilaksanakan IS NOT NULL
       AND (s.status_siswa = 'dikonfirmasi'
            OR (s.status_siswa = 'belum' AND s.dikonfirmasi_mentor_pada <= now() - interval '24 hours'));
    IF v_pertemuan < v_cfg.sesi_minimum_rekrut_mentor
       OR NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_mentor_user_id AND role_type = 'mentor' AND status = 'active') THEN
        RETURN jsonb_build_object('status', 'tertunda', 'pertemuan', v_pertemuan, 'minimum', v_cfg.sesi_minimum_rekrut_mentor);
    END IF;

    UPDATE referral_rewards SET status_pencairan = 'cair', tanggal = now()
     WHERE referral_id = v_ref.id AND penerima = 'referrer' AND status_pencairan = 'tertunda'
    RETURNING nominal_atau_poin INTO v_poin;
    IF v_poin IS NULL THEN
        RETURN jsonb_build_object('status', 'ditahan');
    END IF;
    INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_ref.referrer_id, v_poin)
    ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
    UPDATE referrals SET status = 'terkonversi', tanggal_konversi = now() WHERE id = v_ref.id;

    RETURN jsonb_build_object('status', 'cair', 'referrer_id', v_ref.referrer_id, 'poin', v_poin);
END $$;

REVOKE ALL ON FUNCTION proses_rekrut_mentor(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION proses_rekrut_mentor(UUID) TO service_role;

-- Akun ganda, tinjauan Admin, dan penarikan poin (db/add_referral_anti_curang.sql).
-- Satu pintu notifikasi poin referral; dipanggil dari fungsi di bawah (satu transaksi, satu kali per kejadian).
CREATE OR REPLACE FUNCTION kabari_poin_referral(p_user_id UUID, p_pesan TEXT) RETURNS VOID
LANGUAGE sql
SET search_path = public, pg_temp
AS $$
    INSERT INTO notifikasi (user_id, tipe, judul, pesan, link_tujuan)
    VALUES (p_user_id, 'sistem', 'Poin referral', p_pesan,
            CASE WHEN EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_user_id AND role_type = 'mentor' AND status = 'active')
                 THEN '/honor' ELSE '/referral' END);
$$;

-- Poin bertingkat menurut sesi yang dibeli (db/ubah_poin_referral_bertingkat.sql).
ALTER TABLE referral_rewards ADD COLUMN IF NOT EXISTS sesi_dibeli INT;   -- sesi yang dipakai menghitung poin; NULL = baris lama / rekrut mentor

CREATE OR REPLACE FUNCTION hitung_poin_referral(p_sesi INT, OUT poin_referrer INT, OUT poin_referee INT)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_sesi IS NULL OR p_sesi < 1 THEN
        RAISE EXCEPTION 'jumlah sesi dibeli tidak valid: %', coalesce(p_sesi::text, 'kosong');
    END IF;
    -- Sama dengan hitungPoinReferral (lib/shared/poinReferral.ts). Kali dulu baru bagi: selalu bulat tepat.
    poin_referrer := 500 * LEAST(p_sesi, 10) / 10;
    poin_referee := 200 * LEAST(p_sesi, 10) / 10;
END $$;
REVOKE ALL ON FUNCTION hitung_poin_referral(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hitung_poin_referral(INT) TO service_role;

CREATE OR REPLACE FUNCTION konversi_referral(p_payment_id UUID) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_bayar payments%ROWTYPE;
    v_ref referrals%ROWTYPE;
    v_sesi INT;
    v_poin_pemberi INT;
    v_poin_diajak INT;
    v_pemberi_mentor BOOLEAN;
    v_pemberi_hapus BOOLEAN;
    v_diajak_hapus BOOLEAN;
    v_alasan TEXT;
    v_status reward_pencairan_status := 'cair';
BEGIN
    -- FOR SHARE: perubahan status (refund) atas pembayaran ini tidak bisa menyalip konversi.
    SELECT * INTO v_bayar FROM payments WHERE id = p_payment_id FOR SHARE;
    IF v_bayar.id IS NULL OR v_bayar.status <> 'berhasil' THEN
        RETURN jsonb_build_object('status', 'bukan_lunas');
    END IF;
    IF v_bayar.item_type <> 'kelas' THEN
        RETURN jsonb_build_object('status', 'bukan_kelas');
    END IF;

    -- Kunci baris referral: pemanggil kedua menunggu, lalu tidak lagi menemukan 'terdaftar'.
    SELECT * INTO v_ref FROM referrals
     WHERE referee_id = v_bayar.user_id AND status = 'terdaftar' AND jenis = 'siswa' FOR UPDATE;
    IF v_ref.id IS NULL THEN
        RETURN jsonb_build_object('status', 'tidak_ada');
    END IF;

    v_pemberi_hapus := EXISTS (SELECT 1 FROM users WHERE id = v_ref.referrer_id AND dianonimkan_pada IS NOT NULL);
    v_diajak_hapus := EXISTS (SELECT 1 FROM users WHERE id = v_ref.referee_id AND dianonimkan_pada IS NOT NULL);

    v_pemberi_mentor := EXISTS (SELECT 1 FROM user_roles WHERE user_id = v_ref.referrer_id AND role_type = 'mentor' AND status = 'active');
    -- Rekrutan mentor yang belum sempat ditandai: bukan "siswa yang diajak".
    IF v_pemberi_mentor AND EXISTS (
        SELECT 1 FROM user_roles WHERE user_id = v_ref.referee_id AND role_type = 'mentor' AND status IN ('pending', 'active')
    ) THEN
        RETURN jsonb_build_object('status', 'rekrut_mentor');
    END IF;

    -- "Pertama" = tidak ada pembelian kelas sukses yang lebih awal, jadi pengulangan belakangan tetap sah.
    IF EXISTS (
        SELECT 1 FROM payments p
         WHERE p.user_id = v_bayar.user_id AND p.status = 'berhasil' AND p.item_type = 'kelas' AND p.id <> v_bayar.id
           AND (COALESCE(p.tanggal_lunas, p.dibuat_pada), p.id) < (COALESCE(v_bayar.tanggal_lunas, v_bayar.dibuat_pada), v_bayar.id)
    ) THEN
        RETURN jsonb_build_object('status', 'bukan_pertama');
    END IF;

    -- Sesi yang DIBELI: pilihan siswa (private online) tercatat di pembayaran; kelas tanpa sesi pilihan memakai
    -- jumlah sesi kelasnya. Nilai tidak valid ditolak hitung_poin_referral: tidak ada yang tertulis.
    v_sesi := COALESCE(v_bayar.jumlah_sesi_dibeli, (SELECT jumlah_sesi FROM kelas WHERE id = v_bayar.item_id));
    SELECT h.poin_referrer, h.poin_referee INTO v_poin_pemberi, v_poin_diajak FROM hitung_poin_referral(v_sesi) h;

    -- Data pengajak mirip dengan yang diajak: poin ditahan sampai diputuskan Admin.
    SELECT concat_ws(', ',
               CASE WHEN lower(btrim(regexp_replace(a.nama, '\s+', ' ', 'g')))
                       = lower(btrim(regexp_replace(b.nama, '\s+', ' ', 'g'))) THEN 'nama sama' END,
               -- HP: hanya angka, awalan 0 -> 62, lalu 620 -> 62.
               CASE WHEN NULLIF(regexp_replace(regexp_replace(regexp_replace(a.no_wa, '[^0-9]', '', 'g'), '^0', '62'), '^620', '62'), '')
                       = regexp_replace(regexp_replace(regexp_replace(b.no_wa, '[^0-9]', '', 'g'), '^0', '62'), '^620', '62') THEN 'nomor HP sama' END,
               CASE WHEN EXISTS (SELECT 1 FROM user_login_ips i
                                  WHERE i.user_id = a.id AND i.ip_hash = v_ref.referee_ip_hash) THEN 'jaringan internet sama' END)
      INTO v_alasan
      FROM users a, users b
     WHERE a.id = v_ref.referrer_id AND b.id = v_ref.referee_id;
    IF v_alasan <> '' AND NOT v_pemberi_hapus AND NOT v_diajak_hapus THEN
        v_status := 'ditahan';
    END IF;

    INSERT INTO referral_rewards (referral_id, penerima, jenis_reward, nominal_atau_poin, status_pencairan, sumber, payment_id, sesi_dibeli)
    SELECT v_ref.id, x.penerima, 'poin', x.poin, v_status, x.sumber, v_bayar.id, v_sesi
      FROM (VALUES
              ('referrer', v_poin_pemberi, CASE WHEN v_pemberi_mentor THEN 'mentor_bawa_siswa' ELSE 'siswa_diajak' END, v_pemberi_hapus),
              ('referee', v_poin_diajak, 'diajak', v_diajak_hapus)
           ) AS x(penerima, poin, sumber, hapus)
     WHERE NOT x.hapus;

    UPDATE referrals
       SET status = 'terkonversi', tanggal_konversi = now(),
           ditandai_tinjau = (v_status = 'ditahan'), alasan_tinjau = CASE WHEN v_status = 'ditahan' THEN v_alasan END
     WHERE id = v_ref.id;

    IF v_status = 'ditahan' THEN
        PERFORM kabari_poin_referral(u, 'Poin referral kamu sedang kami periksa. Biasanya selesai dalam beberapa hari.')
           FROM unnest(ARRAY[v_ref.referrer_id, v_ref.referee_id]) AS u;
        RETURN jsonb_build_object('status', 'ditahan', 'referrer_id', v_ref.referrer_id, 'referee_id', v_ref.referee_id);
    END IF;

    IF NOT v_pemberi_hapus THEN
        INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_ref.referrer_id, v_poin_pemberi)
        ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
    END IF;
    IF NOT v_diajak_hapus THEN
        INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES (v_ref.referee_id, v_poin_diajak)
        ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
    END IF;

    -- id yang dianonimkan dikirim NULL supaya aplikasi tidak memperbarui level atau memberi tahu akun itu.
    RETURN jsonb_build_object('status', 'dikonversi',
                              'referrer_id', CASE WHEN NOT v_pemberi_hapus THEN v_ref.referrer_id END,
                              'referee_id', CASE WHEN NOT v_diajak_hapus THEN v_ref.referee_id END,
                              'poin_referrer', CASE WHEN v_pemberi_hapus THEN 0 ELSE v_poin_pemberi END,
                              'poin_referee', CASE WHEN v_diajak_hapus THEN 0 ELSE v_poin_diajak END, 'sesi_dibeli', v_sesi);
END $$;

-- Keputusan Admin atas poin yang ditahan.
-- Hasil: {status: ok | sudah_diputuskan | sudah_dikembalikan, referrer_id, referee_id}
CREATE OR REPLACE FUNCTION putuskan_tinjauan_referral(p_referral_id UUID, p_keputusan TEXT) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ref referrals%ROWTYPE;
    v_reward RECORD;
    v_pesan TEXT;
BEGIN
    IF p_keputusan IS NULL OR p_keputusan NOT IN ('setujui', 'tolak') THEN
        RAISE EXCEPTION 'keputusan tinjauan tidak valid: %', p_keputusan;
    END IF;
    SELECT * INTO v_ref FROM referrals WHERE id = p_referral_id FOR UPDATE;
    IF v_ref.id IS NULL OR NOT v_ref.ditandai_tinjau THEN
        RETURN jsonb_build_object('status', 'sudah_diputuskan');
    END IF;
    PERFORM 1 FROM payments p JOIN referral_rewards rr ON rr.payment_id = p.id
      WHERE rr.referral_id = v_ref.id FOR SHARE OF p;
    IF NOT EXISTS (SELECT 1 FROM referral_rewards WHERE referral_id = v_ref.id AND status_pencairan = 'ditahan') THEN
        RETURN jsonb_build_object('status', 'sudah_diputuskan');
    END IF;

    IF p_keputusan = 'setujui' THEN
        IF EXISTS (SELECT 1 FROM referral_rewards rr JOIN payments p ON p.id = rr.payment_id
                    WHERE rr.referral_id = v_ref.id AND p.status = 'refunded') THEN
            RETURN jsonb_build_object('status', 'sudah_dikembalikan');
        END IF;
        FOR v_reward IN
            UPDATE referral_rewards SET status_pencairan = 'cair', tanggal = now()
             WHERE referral_id = v_ref.id AND status_pencairan = 'ditahan'
            RETURNING penerima, nominal_atau_poin::INT AS poin
        LOOP
            INSERT INTO gamifikasi_profiles (user_id, total_poin)
            VALUES (CASE WHEN v_reward.penerima = 'referee' THEN v_ref.referee_id ELSE v_ref.referrer_id END, v_reward.poin)
            ON CONFLICT (user_id) DO UPDATE SET total_poin = gamifikasi_profiles.total_poin + EXCLUDED.total_poin;
        END LOOP;
        v_pesan := 'Poin referral kamu sudah aktif.';
    ELSE
        DELETE FROM referral_rewards WHERE referral_id = v_ref.id AND status_pencairan = 'ditahan';
        UPDATE referrals SET status = 'tidak_valid', tanggal_konversi = NULL WHERE id = v_ref.id;
        v_pesan := 'Poin referral ini tidak bisa kami berikan.';
    END IF;

    PERFORM kabari_poin_referral(u, v_pesan) FROM unnest(ARRAY[v_ref.referrer_id, v_ref.referee_id]) AS u;
    RETURN jsonb_build_object('status', 'ok', 'referrer_id', v_ref.referrer_id, 'referee_id', v_ref.referee_id);
END $$;

-- Tarik poin referral dari satu pembayaran yang SUDAH berstatus refunded. Saldo tidak pernah di bawah 0;
-- sisa yang tidak bisa ditarik dicatat di poin_tak_tertarik. Aman dipanggil ulang.
-- Hasil: {status: ok | tidak_ada | bukan_refund, user_ids}
CREATE OR REPLACE FUNCTION tarik_poin_refund(p_payment_id UUID) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_bayar payments%ROWTYPE;
    v_kelas TEXT;
    v_reward RECORD;
    v_saldo INT;
    v_sisa INT;
    v_users UUID[] := '{}';
BEGIN
    SELECT * INTO v_bayar FROM payments WHERE id = p_payment_id FOR UPDATE;
    IF v_bayar.id IS NULL OR v_bayar.status <> 'refunded' THEN
        RETURN jsonb_build_object('status', 'bukan_refund');
    END IF;
    SELECT nama INTO v_kelas FROM kelas WHERE id = v_bayar.item_id;

    -- Urut per pengguna supaya dua refund serentak mengunci profil poin dengan urutan yang sama.
    FOR v_reward IN
        SELECT rr.id, rr.status_pencairan AS status_lama, rr.nominal_atau_poin::INT AS poin,
               CASE WHEN rr.penerima = 'referee' THEN r.referee_id ELSE r.referrer_id END AS user_id
          FROM referral_rewards rr JOIN referrals r ON r.id = rr.referral_id
         WHERE rr.payment_id = v_bayar.id AND rr.status_pencairan <> 'ditarik'
         ORDER BY 4
           FOR UPDATE OF rr
    LOOP
        v_sisa := 0;
        IF v_reward.status_lama = 'cair' THEN
            v_saldo := NULL;
            SELECT total_poin INTO v_saldo FROM gamifikasi_profiles WHERE user_id = v_reward.user_id FOR UPDATE;
            v_sisa := v_reward.poin - LEAST(GREATEST(COALESCE(v_saldo, 0), 0), v_reward.poin);
            UPDATE gamifikasi_profiles SET total_poin = GREATEST(total_poin - v_reward.poin, 0)
             WHERE user_id = v_reward.user_id;
            -- Level turunan dari total_poin (sama dengan lib/gamifikasi/hitungLevel.ts).
            UPDATE gamifikasi_profiles g
               SET level = COALESCE((SELECT t.nama_level FROM gamifikasi_level_tier t
                                      WHERE t.poin_minimum <= g.total_poin ORDER BY t.poin_minimum DESC LIMIT 1), g.level)
             WHERE g.user_id = v_reward.user_id;
        END IF;
        UPDATE referral_rewards SET status_pencairan = 'ditarik', poin_tak_tertarik = v_sisa WHERE id = v_reward.id;
        PERFORM kabari_poin_referral(v_reward.user_id,
            'Pembelian ' || COALESCE(v_kelas, 'kelas') || ' dikembalikan, jadi poin referral dari pembelian itu ikut ditarik.'
            || CASE WHEN v_sisa > 0
                    THEN ' Sebagian poinnya sudah kamu pakai, jadi yang ditarik hanya sisa poin yang ada. Saldo poinmu sekarang 0.'
                    ELSE '' END);
        v_users := v_users || v_reward.user_id;
    END LOOP;

    IF cardinality(v_users) = 0 THEN
        RETURN jsonb_build_object('status', 'tidak_ada');
    END IF;
    RETURN jsonb_build_object('status', 'ok', 'user_ids', to_jsonb(v_users));
END $$;

REVOKE ALL ON FUNCTION kabari_poin_referral(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION kabari_poin_referral(UUID, TEXT) TO service_role;
REVOKE ALL ON FUNCTION konversi_referral(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION konversi_referral(UUID) TO service_role;
REVOKE ALL ON FUNCTION putuskan_tinjauan_referral(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION putuskan_tinjauan_referral(UUID, TEXT) TO service_role;
REVOKE ALL ON FUNCTION tarik_poin_refund(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tarik_poin_refund(UUID) TO service_role;

-- ============================================================================
-- AKSES PAKET LATIHAN (db/add_latihan_akses.sql)
-- ============================================================================
-- ---------------------------------------------------------------- tabel
CREATE TABLE IF NOT EXISTS paket_latihan_produk (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama TEXT NOT NULL,
    cakupan TEXT NOT NULL,                        -- 'subtes' | 'pilihan' (2..6 subtes, tabel paket_latihan_produk_subtes) | 'semua'
    subtes_id UUID REFERENCES subtes(id),         -- hanya untuk 'subtes'
    tingkat TEXT NOT NULL DEFAULT 'reguler',      -- 'reguler' | 'hots'
    harga_normal INTEGER,                         -- rupiah; NULL = belum diisi
    harga_diskon INTEGER,
    berlaku_sampai DATE,                          -- OPSIONAL; NULL = akses yang dibeli tanpa batas waktu; terisi = berakhir di akhir tanggal ini (WIB)
    dijual_sampai DATE,
    durasi_minimum_hari INTEGER,                  -- jaminan minimal N hari sejak beli
    aktif BOOLEAN NOT NULL DEFAULT false,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    diubah_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    dijual_mulai DATE,                            -- OPSIONAL; jendela jual = [dijual_mulai, dijual_sampai] inklusif (WIB), NULL = terbuka
    diarsipkan_pada TIMESTAMPTZ,                  -- soft delete: terisi = hilang dari daftar dan penjualan, riwayat tetap utuh
    CONSTRAINT paket_latihan_produk_isi_valid CHECK (
        cakupan IN ('subtes', 'pilihan', 'semua')
        AND (cakupan = 'subtes') = (subtes_id IS NOT NULL)
        AND btrim(nama) <> ''
        AND tingkat IN ('reguler', 'hots')
        AND (harga_normal IS NULL OR harga_normal > 0)
        AND (harga_diskon IS NULL OR (harga_normal IS NOT NULL AND harga_diskon > 0 AND harga_diskon < harga_normal))
        AND (durasi_minimum_hari IS NULL OR durasi_minimum_hari BETWEEN 1 AND 3650)
        AND (NOT aktif OR harga_normal IS NOT NULL)
        AND (dijual_mulai IS NULL OR dijual_sampai IS NULL OR dijual_mulai <= dijual_sampai)
        AND (diarsipkan_pada IS NULL OR NOT aktif)
    )
);
-- Beberapa paket aktif per kunci cakupan boleh selama jendela jualnya tidak tumpang tindih (trigger paket_latihan_jaga_bentrok).

CREATE TABLE IF NOT EXISTS paket_latihan_produk_subtes (
    produk_id UUID NOT NULL REFERENCES paket_latihan_produk(id) ON DELETE CASCADE,
    subtes_id UUID NOT NULL REFERENCES subtes(id),
    PRIMARY KEY (produk_id, subtes_id)
);
CREATE INDEX IF NOT EXISTS idx_paket_latihan_produk_subtes_subtes ON paket_latihan_produk_subtes(subtes_id);

CREATE TABLE IF NOT EXISTS latihan_akses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    produk_id UUID REFERENCES paket_latihan_produk(id),
    cakupan TEXT NOT NULL,
    subtes_id UUID REFERENCES subtes(id),         -- NULL = semua subtes
    tingkat TEXT NOT NULL DEFAULT 'reguler',
    sumber TEXT NOT NULL,                         -- 'bayar' | 'bonus_kelas' | 'admin'
    payment_id UUID REFERENCES payments(id),      -- satu pembayaran boleh banyak baris (paket 'pilihan'), unik per subtes
    enrollment_id UUID REFERENCES enrollments(id) ON DELETE CASCADE,
    mulai_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    berakhir_pada TIMESTAMPTZ,                    -- NULL: bayar = tanpa batas waktu; bonus_kelas = mengikuti kelas; admin tidak boleh NULL
    dicabut_pada TIMESTAMPTZ,
    dicabut_alasan TEXT,
    dibuat_oleh UUID REFERENCES users(id) ON DELETE SET NULL,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    grup_id UUID,                                 -- baris yang diberikan bersama untuk satu paket 'pilihan'; dicabut sekaligus
    CONSTRAINT latihan_akses_isi_valid CHECK (
        cakupan IN ('subtes', 'semua')
        AND (cakupan = 'subtes') = (subtes_id IS NOT NULL)
        AND tingkat IN ('reguler', 'hots')
        AND sumber IN ('bayar', 'bonus_kelas', 'admin')
        AND (sumber = 'bayar') = (payment_id IS NOT NULL)
        AND (sumber = 'bonus_kelas') = (enrollment_id IS NOT NULL)
        AND (sumber IN ('bayar', 'bonus_kelas') OR berakhir_pada IS NOT NULL)
        AND (dicabut_pada IS NULL) = (dicabut_alasan IS NULL)
    )
);
CREATE INDEX IF NOT EXISTS idx_latihan_akses_user ON latihan_akses(user_id);
CREATE INDEX IF NOT EXISTS idx_latihan_akses_grup ON latihan_akses(grup_id) WHERE grup_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_latihan_akses_payment_subtes
    ON latihan_akses (payment_id, coalesce(subtes_id, '00000000-0000-0000-0000-000000000000'::uuid))
    WHERE payment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_latihan_akses_bonus
    ON latihan_akses (enrollment_id) WHERE sumber = 'bonus_kelas';

CREATE TABLE IF NOT EXISTS pengaturan_latihan (
    satu BOOLEAN PRIMARY KEY DEFAULT true CHECK (satu),
    penjualan_aktif BOOLEAN NOT NULL DEFAULT false,
    ambang_sesi_bonus INT NOT NULL DEFAULT 7 CHECK (ambang_sesi_bonus >= 1),
    bonus_hari_setelah_kelas INT NOT NULL DEFAULT 30 CHECK (bonus_hari_setelah_kelas >= 0)
);
INSERT INTO pengaturan_latihan (satu) VALUES (true) ON CONFLICT (satu) DO NOTHING;

CREATE TABLE IF NOT EXISTS pengaturan_latihan_subtes (
    subtes_id UUID PRIMARY KEY REFERENCES subtes(id) ON DELETE CASCADE,
    jumlah_soal_paket INT NOT NULL CHECK (jumlah_soal_paket BETWEEN 1 AND 50)
);

CREATE TABLE IF NOT EXISTS log_paket_latihan (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    oleh UUID REFERENCES users(id) ON DELETE SET NULL,   -- NULL = sistem (bonus kelas)
    pada TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    aksi TEXT NOT NULL,
    nilai_lama JSONB,
    nilai_baru JSONB
);

ALTER TABLE paket_latihan_produk ENABLE ROW LEVEL SECURITY;
ALTER TABLE latihan_akses ENABLE ROW LEVEL SECURITY;
ALTER TABLE pengaturan_latihan ENABLE ROW LEVEL SECURITY;
ALTER TABLE pengaturan_latihan_subtes ENABLE ROW LEVEL SECURITY;
ALTER TABLE log_paket_latihan ENABLE ROW LEVEL SECURITY;
ALTER TABLE paket_latihan_produk_subtes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON paket_latihan_produk, paket_latihan_produk_subtes, latihan_akses, pengaturan_latihan, pengaturan_latihan_subtes, log_paket_latihan
    FROM PUBLIC, anon, authenticated;
GRANT SELECT ON paket_latihan_produk, paket_latihan_produk_subtes, latihan_akses, pengaturan_latihan, pengaturan_latihan_subtes, log_paket_latihan
    TO service_role;

ALTER TABLE latihan_sesi ADD COLUMN IF NOT EXISTS sumber_akses TEXT NOT NULL DEFAULT 'gratis';
ALTER TABLE latihan_sesi DROP CONSTRAINT IF EXISTS latihan_sesi_sumber_valid;
ALTER TABLE latihan_sesi ADD CONSTRAINT latihan_sesi_sumber_valid CHECK (sumber_akses IN ('gratis', 'berbayar'));

-- ---------------------------------------------------------------- penjaga harga
-- Kunci cakupan paket: cakupan + tingkat + himpunan subtes. NULL bila paket 'pilihan' belum punya himpunan
-- (sementara, saat baris produk sudah masuk tetapi daftar subtesnya belum).
CREATE OR REPLACE FUNCTION latihan_kunci_paket(p_produk_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT CASE p.cakupan
               WHEN 'subtes' THEN 'subtes:' || p.tingkat || ':' || p.subtes_id::text
               WHEN 'semua' THEN 'semua:' || p.tingkat
               ELSE (SELECT 'pilihan:' || p.tingkat || ':' || string_agg(l.subtes_id::text, ',' ORDER BY l.subtes_id::text)
                     FROM paket_latihan_produk_subtes l WHERE l.produk_id = p.id)
           END
    FROM paket_latihan_produk p WHERE p.id = p_produk_id;
$$;

-- Dipanggil trigger baris pada paket_latihan_produk DAN trigger pernyataan pada paket_latihan_produk_subtes
-- (nama fungsi lama dipertahankan supaya trigger yang sudah ada tetap memakainya).
--   LP003 = dua paket aktif berkunci sama dengan jendela jual beririsan.
--   LP001 = harga paket gabungan tidak lebih murah daripada jumlah harga satuan yang berlaku bersamaan.
CREATE OR REPLACE FUNCTION paket_latihan_jaga_bentrok()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_a TEXT;
    v_b TEXT;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('paket_latihan_harga', 0));

    SELECT a.nama, b.nama INTO v_a, v_b
    FROM paket_latihan_produk a
    JOIN paket_latihan_produk b ON a.id < b.id
    WHERE a.aktif AND b.aktif
      AND latihan_kunci_paket(a.id) = latihan_kunci_paket(b.id)
      AND coalesce(a.dijual_mulai, '-infinity'::date) <= coalesce(b.dijual_sampai, 'infinity'::date)
      AND coalesce(b.dijual_mulai, '-infinity'::date) <= coalesce(a.dijual_sampai, 'infinity'::date)
    ORDER BY a.dibuat_pada, a.id
    LIMIT 1;
    IF v_a IS NOT NULL THEN
        RAISE EXCEPTION 'Paket "%" bentrok dengan paket "%": keduanya aktif untuk cakupan dan tingkat yang sama dan jendela penjualannya tumpang tindih. Ubah tanggal penjualan salah satunya atau nonaktifkan salah satunya.', v_a, v_b
            USING ERRCODE = 'LP003';
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_bentrok ON paket_latihan_produk;
CREATE TRIGGER trg_paket_latihan_jaga_bentrok
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_bentrok();

-- Himpunan subtes paket 'pilihan' diisi dalam SATU pernyataan, jadi penjaga dijalankan sekali pada himpunan lengkap.
DROP TRIGGER IF EXISTS trg_paket_latihan_subtes_jaga ON paket_latihan_produk_subtes;
CREATE TRIGGER trg_paket_latihan_subtes_jaga
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk_subtes
    FOR EACH STATEMENT EXECUTE FUNCTION paket_latihan_jaga_bentrok();

-- Himpunan subtes sah (LP004): 'pilihan' = 2..6 subtes kategori latihan; cakupan lain = tanpa baris. Dicek DITUNDA
-- (sampai COMMIT, atau saat latihan_simpan_produk memaksanya) karena baris produk dan himpunannya masuk bertahap.
CREATE OR REPLACE FUNCTION paket_latihan_jaga_himpunan()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    -- to_jsonb(): kolom NEW/OLD yang berbeda antar tabel tidak boleh dirujuk langsung (rencana plpgsql memeriksa semua cabang).
    v_id UUID := (CASE WHEN TG_TABLE_NAME = 'paket_latihan_produk' THEN to_jsonb(NEW)->>'id'
                       WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD)->>'produk_id' ELSE to_jsonb(NEW)->>'produk_id' END)::uuid;
    v_cakupan TEXT;
    v_n INT;
    v_salah INT;
BEGIN
    SELECT p.cakupan INTO v_cakupan FROM paket_latihan_produk p WHERE p.id = v_id;
    IF NOT FOUND THEN
        RETURN NULL;   -- produk sudah dihapus (himpunan ikut terhapus)
    END IF;
    SELECT count(*), count(*) FILTER (WHERE s.id IS NULL OR s.kategori::text NOT IN ('tps', 'literasi'))
    INTO v_n, v_salah
    FROM paket_latihan_produk_subtes l LEFT JOIN subtes s ON s.id = l.subtes_id
    WHERE l.produk_id = v_id;
    IF v_cakupan = 'pilihan' AND (v_n NOT BETWEEN 2 AND 6 OR v_salah > 0) THEN
        RAISE EXCEPTION 'Paket pilihan harus berisi 2 sampai 6 subtes latihan.' USING ERRCODE = 'LP004';
    END IF;
    IF v_cakupan <> 'pilihan' AND v_n > 0 THEN
        RAISE EXCEPTION 'Hanya paket pilihan yang punya daftar subtes.' USING ERRCODE = 'LP004';
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_paket_latihan_himpunan ON paket_latihan_produk;
CREATE CONSTRAINT TRIGGER trg_paket_latihan_himpunan
    AFTER INSERT OR UPDATE ON paket_latihan_produk
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_himpunan();
DROP TRIGGER IF EXISTS trg_paket_latihan_himpunan ON paket_latihan_produk_subtes;
CREATE CONSTRAINT TRIGGER trg_paket_latihan_himpunan
    AFTER INSERT OR UPDATE OR DELETE ON paket_latihan_produk_subtes
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_himpunan();

-- Produk aktif tidak boleh bertanggal akhir lampau (WIB). Produk nonaktif bebas.
CREATE OR REPLACE FUNCTION paket_latihan_jaga_tanggal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.aktif AND NEW.berlaku_sampai IS NOT NULL
       AND NEW.berlaku_sampai < (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date THEN
        RAISE EXCEPTION 'Tanggal berakhir akses sudah lewat. Ganti tanggalnya, kosongkan, atau simpan produk ini dalam keadaan nonaktif.'
            USING ERRCODE = 'LP002';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_paket_latihan_jaga_tanggal ON paket_latihan_produk;
CREATE TRIGGER trg_paket_latihan_jaga_tanggal
    BEFORE INSERT OR UPDATE ON paket_latihan_produk
    FOR EACH ROW EXECUTE FUNCTION paket_latihan_jaga_tanggal();

-- ---------------------------------------------------------------- hak akses
-- Akhir akses pembelian: yang lebih lambat dari akhir tanggal produk (WIB) dan beli + durasi minimum.
-- NULL (produk tanpa berlaku_sampai) = tanpa batas waktu.
CREATE OR REPLACE FUNCTION latihan_akhir_akses(p_berlaku_sampai DATE, p_durasi_minimum_hari INT, p_dibeli_pada TIMESTAMPTZ)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
    SELECT CASE
        WHEN p_berlaku_sampai IS NULL THEN NULL
        ELSE greatest((p_berlaku_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta',
                      p_dibeli_pada + make_interval(days => p_durasi_minimum_hari))
    END;
$$;

-- Batas keras bonus kelas (konstanta): tidak pernah lewat sekian hari sejak pendaftaran pertama
-- pemicunya, walau sesinya tidak pernah ditandai mentor.
CREATE OR REPLACE FUNCTION latihan_bonus_maks_hari()
RETURNS INT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$ SELECT 120 $$;

-- Refund menurut pendaftaran atau pembayaran KELAS-nya. Hanya item_type 'kelas' yang dihitung:
-- pembayaran lain (mis. Paket Latihan) tidak bisa menjadi dasar maupun menutupi refund.
CREATE OR REPLACE FUNCTION latihan_enrollment_direfund(p_enrollment_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM enrollments e
        WHERE e.id = p_enrollment_id
          AND (e.alasan_keluar IS NOT DISTINCT FROM 'refund'
               OR (EXISTS (SELECT 1 FROM payments p WHERE p.user_id = e.user_id AND p.item_type = 'kelas'
                             AND p.item_id = e.kelas_id AND p.status = 'refunded')
                   AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.user_id = e.user_id AND p.item_type = 'kelas'
                             AND p.item_id = e.kelas_id AND p.status = 'berhasil')))
    );
$$;

-- Dasar bonus kelas: pendaftaran lunas yang tidak di-refund.
CREATE OR REPLACE FUNCTION latihan_enrollment_sah(p_enrollment_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (SELECT 1 FROM enrollments e WHERE e.id = p_enrollment_id AND e.status_pembayaran = 'lunas')
       AND NOT latihan_enrollment_direfund(p_enrollment_id);
$$;

-- Aturan bonus kelas (konstanta bisnis bila baris pengaturan_latihan hilang: 7 sesi, 30 hari — tetap
-- dibatasi 120 hari, jadi baris yang terhapus TIDAK pernah membuat bonus tak berujung).
CREATE OR REPLACE FUNCTION latihan_ambang_sesi()
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT coalesce((SELECT g.ambang_sesi_bonus FROM pengaturan_latihan g LIMIT 1), 7) $$;

CREATE OR REPLACE FUNCTION latihan_bonus_hari()
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT coalesce((SELECT g.bonus_hari_setelah_kelas FROM pengaturan_latihan g LIMIT 1), 30) $$;

-- Pendaftaran yang tersambung: pendaftaran lama keluar dengan alasan pindah_kelas/pindah_mode, dan pendaftaran
-- baru siswa yang sama dibuat paling lambat bonus_hari sesudah tanggal_keluar-nya. Satu-satunya sumber aturan penerus.
CREATE OR REPLACE FUNCTION latihan_sambungan(p_user_id UUID)
RETURNS TABLE (lama UUID, baru UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT l.id, b.id
    FROM enrollments l
    JOIN enrollments b ON b.user_id = l.user_id AND b.id <> l.id AND b.tanggal_daftar >= l.tanggal_daftar
    WHERE l.user_id = p_user_id
      AND l.alasan_keluar IN ('pindah_kelas', 'pindah_mode') AND l.tanggal_keluar IS NOT NULL
      AND b.tanggal_daftar <= l.tanggal_keluar + make_interval(days => latihan_bonus_hari());
$$;

-- Rangkaian = semua pendaftaran yang tersambung (ke arah mana pun) dengan p_enrollment_id, termasuk dirinya.
CREATE OR REPLACE FUNCTION latihan_rangkaian(p_enrollment_id UUID)
RETURNS TABLE (enrollment_id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH RECURSIVE r AS (
        SELECT e.id FROM enrollments e WHERE e.id = p_enrollment_id
        UNION
        SELECT CASE WHEN n.lama = r.id THEN n.baru ELSE n.lama END
        FROM r
        JOIN latihan_sambungan((SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)) n
          ON r.id IN (n.lama, n.baru)
    )
    SELECT r.id FROM r;
$$;

-- Akhir bonus (eksklusif) untuk RANGKAIAN kelas yang memuat p_enrollment_id:
--   NULL      = masih ada kelas berjalan di rangkaian itu (dan belum lewat batas keras)
--   -infinity = tidak ada dasar (rangkaian tidak layak, ada refund/batal di mana pun dalam rangkaian)
--   selainnya = bonus_hari kelas terakhir berakhir, paling lambat 120 hari dari pendaftaran PERTAMA rangkaian.
-- Rangkaian = pendaftaran pemicu + penerusnya. Penerus sah hanya bila pendaftaran lama keluar dengan alasan
-- pindah_kelas/pindah_mode DAN pendaftaran baru dibuat paling lambat bonus_hari sesudah tanggal_keluar-nya.
-- Kelas yang dibeli terpisah = rangkaian sendiri (ambang, batas 120 hari, dan refund-nya tidak bercampur).
CREATE OR REPLACE FUNCTION latihan_akhir_bonus(p_enrollment_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH milik AS (
        SELECT e.id, e.tanggal_daftar, e.tanggal_keluar, e.status_pembayaran,
               coalesce(e.jumlah_sesi_total, k.jumlah_sesi) AS total,
               latihan_enrollment_direfund(e.id) AS direfund
        FROM enrollments e
        JOIN kelas k ON k.id = e.kelas_id
        WHERE e.user_id = (SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)
    ), sambungan AS (
        SELECT s.lama, s.baru FROM latihan_sambungan((SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)) s
    ), rangkaian AS (
        SELECT r.enrollment_id AS id FROM latihan_rangkaian(p_enrollment_id) r
    ), anggota AS (
        SELECT m.* FROM milik m JOIN rangkaian r ON r.id = m.id
    ), seri AS (
        SELECT min(a.tanggal_daftar) AS mulai,
               bool_or(a.total >= latihan_ambang_sesi()) AS layak,
               bool_or(a.direfund) AS direfund
        FROM anggota a
    ), dasar AS (
        SELECT CASE
                   WHEN m.tanggal_keluar IS NOT NULL THEN m.tanggal_keluar + make_interval(days => latihan_bonus_hari())
                   WHEN t.terlaksana >= m.total THEN
                       (coalesce(t.terakhir, (m.tanggal_daftar AT TIME ZONE 'Asia/Jakarta')::date) + latihan_bonus_hari() + 1)
                           ::timestamp AT TIME ZONE 'Asia/Jakarta'
               END AS akhir
        FROM anggota m
        CROSS JOIN LATERAL (
            SELECT count(*) AS terlaksana,
                   max(coalesce(x.tanggal_dilaksanakan, (x.dikonfirmasi_mentor_pada AT TIME ZONE 'Asia/Jakarta')::date)) AS terakhir
            FROM sesi_kelas x
            WHERE x.enrollment_id = m.id AND x.dikonfirmasi_mentor AND x.status_siswa <> 'disangkal'
        ) t
        WHERE m.status_pembayaran = 'lunas'
          AND NOT EXISTS (SELECT 1 FROM sambungan n JOIN milik b ON b.id = n.baru
                          WHERE n.lama = m.id AND b.status_pembayaran = 'lunas')
    )
    SELECT CASE
               WHEN s.mulai IS NULL OR NOT s.layak OR s.direfund OR NOT EXISTS (SELECT 1 FROM dasar) THEN '-infinity'::timestamptz
               WHEN EXISTS (SELECT 1 FROM dasar d WHERE d.akhir IS NULL) THEN
                   CASE WHEN b.pada > clock_timestamp() THEN NULL ELSE b.pada END
               ELSE least((SELECT max(d.akhir) FROM dasar d), b.pada)
           END
    FROM seri s
    CROSS JOIN LATERAL (SELECT s.mulai + make_interval(days => latihan_bonus_maks_hari()) AS pada) b;
$$;

-- Semua akses yang SAH saat ini milik satu siswa. berakhir_pada NULL menurut SUMBER: bayar = tanpa batas waktu,
-- bonus_kelas = mengikuti kelas, admin = tidak pernah berlaku.
CREATE OR REPLACE FUNCTION latihan_akses_berlaku(p_user_id UUID)
RETURNS TABLE (akses_id UUID, cakupan TEXT, subtes_id UUID, tingkat TEXT, sumber TEXT, berakhir_pada TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT a.id, a.cakupan, a.subtes_id, a.tingkat, a.sumber, h.akhir
    FROM latihan_akses a
    CROSS JOIN LATERAL (
        SELECT CASE WHEN a.sumber = 'bonus_kelas' THEN latihan_akhir_bonus(a.enrollment_id) ELSE a.berakhir_pada END AS akhir
    ) h
    WHERE a.user_id = p_user_id AND a.dicabut_pada IS NULL AND a.mulai_pada <= clock_timestamp()
      AND ((h.akhir IS NULL AND a.sumber IN ('bayar', 'bonus_kelas')) OR h.akhir > clock_timestamp())
      -- bonus_kelas: refund/batal sudah tercermin di latihan_akhir_bonus (-infinity).
      AND (a.sumber <> 'bayar' OR EXISTS (
            SELECT 1 FROM payments p WHERE p.id = a.payment_id AND p.user_id = a.user_id AND p.status = 'berhasil'))
      AND (a.sumber <> 'bonus_kelas' OR EXISTS (
            SELECT 1 FROM enrollments e WHERE e.id = a.enrollment_id AND e.user_id = a.user_id));
$$;

-- true = siswa ini boleh latihan berbayar di subtes (kategori latihan) pada tingkat itu.
CREATE OR REPLACE FUNCTION akses_latihan_aktif(p_user_id UUID, p_subtes_id UUID, p_tingkat TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (SELECT 1 FROM subtes s WHERE s.id = p_subtes_id AND s.kategori::text IN ('tps', 'literasi'))
       AND EXISTS (SELECT 1 FROM latihan_akses_berlaku(p_user_id) a
                   WHERE a.tingkat = p_tingkat AND (a.cakupan = 'semua' OR a.subtes_id = p_subtes_id));
$$;

-- ---------------------------------------------------------------- latihan

-- Mulai (atau lanjutkan) latihan. Status: dimulai | dilanjutkan | kuota_habis |
-- soal_belum_tersedia | tanpa_akses | input_tidak_valid. Satu transaksi, dikunci per pemilik.
-- latihan_mulai: definisinya di bagian Latihan Siswa di atas.

-- Pindahkan sesi anonim ke akun siswa tanpa melewati p_batas_total (tertua dulu; sisanya
-- tetap milik anonim). Idempotent. Pemanggil (server) sudah memastikan p_user_id siswa aktif.
-- latihan_klaim_anon: definisinya di bagian Latihan Siswa di atas.

-- ---------------------------------------------------------------- RPC admin
CREATE OR REPLACE FUNCTION latihan_admin_sah(p_admin_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (SELECT 1 FROM user_roles r
                   WHERE r.user_id = p_admin_id AND r.role_type::text = 'admin' AND r.status::text = 'active');
$$;

-- p_produk_id NULL = produk baru. Kunci p_data: nama, cakupan, subtes_id ('subtes'), subtes_ids (array, 'pilihan'), tingkat,
-- harga_normal, harga_diskon, berlaku_sampai, dijual_mulai, dijual_sampai, durasi_minimum_hari, aktif.
-- Produk baru: kunci yang tidak ada = kosong (aktif = false). Produk yang ada: hanya kunci yang ada di p_data yang
-- diubah (null = dikosongkan); cakupan/subtes/tingkat tidak bisa diubah. Status: ok | tidak_berubah | bukan_admin |
-- tidak_ditemukan | input_tidak_valid | harga_melanggar | tanggal_lampau | bentrok (galat spesifik ada di 'pesan').
CREATE OR REPLACE FUNCTION latihan_simpan_produk(p_admin_id UUID, p_produk_id UUID, p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama paket_latihan_produk;
    v_baru paket_latihan_produk;
    v_cakupan TEXT;
    v_ids UUID[];
    v_ids_lama UUID[];
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('paket_latihan_harga', 0));
    BEGIN
        IF p_produk_id IS NULL THEN
            IF coalesce(btrim(p_data->>'nama'), '') = '' THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Nama paket wajib diisi.');
            END IF;
            v_cakupan := p_data->>'cakupan';
            IF v_cakupan IS NULL OR v_cakupan NOT IN ('subtes', 'pilihan', 'semua') THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Pilih jenis cakupan paket.');
            END IF;
            IF coalesce(p_data->>'tingkat', 'reguler') NOT IN ('reguler', 'hots') THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Tingkat harus reguler atau HOTS.');
            END IF;
            IF v_cakupan = 'subtes' THEN
                v_ids := ARRAY[(p_data->>'subtes_id')::uuid];
            ELSIF v_cakupan = 'pilihan' THEN
                v_ids := ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(p_data->'subtes_ids') x);
                IF cardinality(v_ids) <> (SELECT count(DISTINCT u) FROM unnest(v_ids) u) THEN
                    RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Subtes tidak boleh dipilih dua kali.');
                END IF;
                IF cardinality(v_ids) NOT BETWEEN 2 AND 6 THEN
                    RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Paket gabungan berisi 2 sampai 6 subtes.');
                END IF;
            ELSE
                v_ids := ARRAY[]::uuid[];
            END IF;
            IF v_cakupan <> 'semua' AND (SELECT count(*) FROM subtes s WHERE s.id = ANY (v_ids) AND s.kategori::text IN ('tps', 'literasi'))
                                        <> cardinality(v_ids) THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Subtes tidak sah untuk paket latihan.');
            END IF;

            INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, harga_diskon,
                                              berlaku_sampai, dijual_mulai, dijual_sampai, durasi_minimum_hari, aktif)
            VALUES (btrim(p_data->>'nama'), v_cakupan, CASE WHEN v_cakupan = 'subtes' THEN v_ids[1] END,
                    coalesce(p_data->>'tingkat', 'reguler'), (p_data->>'harga_normal')::int, (p_data->>'harga_diskon')::int,
                    (p_data->>'berlaku_sampai')::date, (p_data->>'dijual_mulai')::date, (p_data->>'dijual_sampai')::date,
                    (p_data->>'durasi_minimum_hari')::int, coalesce((p_data->>'aktif')::boolean, false))
            RETURNING * INTO v_baru;
            IF v_cakupan = 'pilihan' THEN
                INSERT INTO paket_latihan_produk_subtes (produk_id, subtes_id) SELECT v_baru.id, u FROM unnest(v_ids) u;
            END IF;
        ELSE
            SELECT * INTO v_lama FROM paket_latihan_produk WHERE id = p_produk_id AND diarsipkan_pada IS NULL FOR UPDATE;
            IF NOT FOUND THEN
                RETURN jsonb_build_object('status', 'tidak_ditemukan');
            END IF;
            v_ids_lama := ARRAY(SELECT l.subtes_id FROM paket_latihan_produk_subtes l WHERE l.produk_id = p_produk_id ORDER BY l.subtes_id);
            IF (p_data ? 'cakupan' AND p_data->>'cakupan' IS DISTINCT FROM v_lama.cakupan)
               OR (p_data ? 'tingkat' AND p_data->>'tingkat' IS DISTINCT FROM v_lama.tingkat)
               OR (p_data ? 'subtes_id' AND (p_data->>'subtes_id')::uuid IS DISTINCT FROM v_lama.subtes_id)
               OR (p_data ? 'subtes_ids' AND ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(p_data->'subtes_ids') x ORDER BY 1) IS DISTINCT FROM v_ids_lama) THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid',
                    'pesan', 'Jenis cakupan, subtes, dan tingkat paket tidak bisa diubah. Buat paket baru.');
            END IF;
            v_baru := v_lama;
            IF p_data ? 'nama' THEN
                IF coalesce(btrim(p_data->>'nama'), '') = '' THEN
                    RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Nama paket wajib diisi.');
                END IF;
                v_baru.nama := btrim(p_data->>'nama');
            END IF;
            -- Kunci yang tidak dikirim = tetap; null yang dikirim = dikosongkan.
            IF p_data ? 'harga_normal' THEN v_baru.harga_normal := (p_data->>'harga_normal')::int; END IF;
            IF p_data ? 'harga_diskon' THEN v_baru.harga_diskon := (p_data->>'harga_diskon')::int; END IF;
            IF p_data ? 'berlaku_sampai' THEN v_baru.berlaku_sampai := (p_data->>'berlaku_sampai')::date; END IF;
            IF p_data ? 'dijual_mulai' THEN v_baru.dijual_mulai := (p_data->>'dijual_mulai')::date; END IF;
            IF p_data ? 'dijual_sampai' THEN v_baru.dijual_sampai := (p_data->>'dijual_sampai')::date; END IF;
            IF p_data ? 'durasi_minimum_hari' THEN v_baru.durasi_minimum_hari := (p_data->>'durasi_minimum_hari')::int; END IF;
            IF p_data ? 'aktif' THEN v_baru.aktif := coalesce((p_data->>'aktif')::boolean, false); END IF;
            IF to_jsonb(v_baru) = to_jsonb(v_lama) THEN
                RETURN jsonb_build_object('status', 'tidak_berubah', 'produk_id', v_lama.id);
            END IF;
            UPDATE paket_latihan_produk SET
                nama = v_baru.nama, harga_normal = v_baru.harga_normal, harga_diskon = v_baru.harga_diskon,
                berlaku_sampai = v_baru.berlaku_sampai, dijual_mulai = v_baru.dijual_mulai, dijual_sampai = v_baru.dijual_sampai,
                durasi_minimum_hari = v_baru.durasi_minimum_hari, aktif = v_baru.aktif, diubah_pada = clock_timestamp()
            WHERE id = p_produk_id
            RETURNING * INTO v_baru;
            v_ids := v_ids_lama;
        END IF;
        -- Himpunan subtes dicek sekarang (bukan menunggu COMMIT) supaya galatnya dilaporkan di sini.
        SET CONSTRAINTS trg_paket_latihan_himpunan IMMEDIATE;
        SET CONSTRAINTS trg_paket_latihan_himpunan DEFERRED;
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
        VALUES (p_admin_id, 'simpan_produk',
                CASE WHEN p_produk_id IS NULL THEN NULL ELSE to_jsonb(v_lama) || jsonb_build_object('subtes_ids', to_jsonb(v_ids_lama)) END,
                to_jsonb(v_baru) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)));
    EXCEPTION
        WHEN SQLSTATE 'LP002' THEN
            RETURN jsonb_build_object('status', 'tanggal_lampau');
        WHEN SQLSTATE 'LP003' THEN
            RETURN jsonb_build_object('status', 'bentrok', 'pesan', SQLERRM);
        WHEN SQLSTATE 'LP004' THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', SQLERRM);
        WHEN unique_violation THEN
            RETURN jsonb_build_object('status', 'bentrok');
        WHEN check_violation OR not_null_violation OR foreign_key_violation OR data_exception THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
    END;
    RETURN jsonb_build_object('status', 'ok', 'produk_id', v_baru.id);
END $$;

-- ---------------------------------------------------------------- 5. hapus (permanen atau arsip)
-- Hasil 'dihapus' (tanpa rujukan nyata) atau 'diarsipkan' (sudah pernah dipakai). Alasan tidak wajib.
CREATE OR REPLACE FUNCTION latihan_hapus_produk(p_admin_id UUID, p_produk_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama paket_latihan_produk;
    v_baru paket_latihan_produk;
    v_ids UUID[];
    v_dipakai BOOLEAN;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_produk_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('paket_latihan_harga', 0));
    BEGIN
        SELECT * INTO v_lama FROM paket_latihan_produk WHERE id = p_produk_id AND diarsipkan_pada IS NULL FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('status', 'tidak_ditemukan');
        END IF;
        v_ids := ARRAY(SELECT l.subtes_id FROM paket_latihan_produk_subtes l WHERE l.produk_id = p_produk_id ORDER BY l.subtes_id);
        v_dipakai := EXISTS (SELECT 1 FROM latihan_akses a WHERE a.produk_id = p_produk_id)
                  OR EXISTS (SELECT 1 FROM payments y WHERE y.item_type::text = 'lainnya' AND y.item_id = p_produk_id)
                  OR EXISTS (SELECT 1 FROM log_paket_latihan g
                             WHERE g.aksi NOT IN ('simpan_produk', 'hapus_produk', 'arsip_produk')
                               AND (g.nilai_baru->>'produk_id' = p_produk_id::text OR g.nilai_lama->>'produk_id' = p_produk_id::text));
        IF v_dipakai THEN
            UPDATE paket_latihan_produk SET aktif = false, diarsipkan_pada = clock_timestamp(), diubah_pada = clock_timestamp()
            WHERE id = p_produk_id RETURNING * INTO v_baru;
            INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
            VALUES (p_admin_id, 'arsip_produk', to_jsonb(v_lama) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)),
                    to_jsonb(v_baru) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)));
        ELSE
            DELETE FROM paket_latihan_produk WHERE id = p_produk_id;
            INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama)
            VALUES (p_admin_id, 'hapus_produk', to_jsonb(v_lama) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)));
        END IF;
    END;
    RETURN jsonb_build_object('status', 'ok', 'hasil', CASE WHEN v_dipakai THEN 'diarsipkan' ELSE 'dihapus' END);
END $$;

-- ---------------------------------------------------------------- 6. beri/cabut akses (grup untuk paket 'pilihan')
-- Produk 'pilihan': p_subtes_id harus NULL dan p_tingkat harus sama dengan tingkat produk; akses dibuat per subtes dalam
-- himpunannya, semuanya satu grup_id. Produk 'subtes'/'semua' dan tanpa produk: perilaku lama.
CREATE OR REPLACE FUNCTION latihan_beri_akses_admin(
    p_admin_id UUID, p_user_id UUID, p_subtes_id UUID, p_tingkat TEXT, p_berakhir_pada TIMESTAMPTZ,
    p_alasan TEXT, p_produk_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_akses latihan_akses;
    v_produk paket_latihan_produk;
    v_grup UUID;
    v_ids UUID[];
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF coalesce(btrim(p_alasan), '') = '' THEN
        RETURN jsonb_build_object('status', 'alasan_wajib');
    END IF;
    IF p_tingkat IS NULL OR p_tingkat NOT IN ('reguler', 'hots') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF p_berakhir_pada IS NULL OR p_berakhir_pada <= clock_timestamp() THEN
        RETURN jsonb_build_object('status', 'berakhir_lampau');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM user_roles r
                   WHERE r.user_id = p_user_id AND r.role_type::text = 'student' AND r.status::text = 'active') THEN
        RETURN jsonb_build_object('status', 'bukan_siswa');
    END IF;
    IF p_subtes_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM subtes s WHERE s.id = p_subtes_id AND s.kategori::text IN ('tps', 'literasi')) THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF p_produk_id IS NOT NULL THEN
        SELECT * INTO v_produk FROM paket_latihan_produk WHERE id = p_produk_id AND diarsipkan_pada IS NULL;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('status', 'tidak_ditemukan');
        END IF;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || p_user_id::text, 0));

    IF p_produk_id IS NOT NULL AND v_produk.cakupan = 'pilihan' THEN
        IF p_subtes_id IS NOT NULL OR p_tingkat <> v_produk.tingkat THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
        SELECT a.grup_id INTO v_grup FROM latihan_akses a
        WHERE a.user_id = p_user_id AND a.sumber = 'admin' AND a.produk_id = p_produk_id AND a.grup_id IS NOT NULL
          AND a.tingkat = p_tingkat AND a.berakhir_pada = p_berakhir_pada AND a.dicabut_pada IS NULL
        LIMIT 1;
        IF FOUND THEN
            RETURN jsonb_build_object('status', 'sudah_ada', 'grup_id', v_grup);
        END IF;
        v_grup := gen_random_uuid();
        v_ids := ARRAY(SELECT l.subtes_id FROM paket_latihan_produk_subtes l WHERE l.produk_id = p_produk_id ORDER BY l.subtes_id);
        IF cardinality(v_ids) NOT BETWEEN 2 AND 6 THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid');
        END IF;
        INSERT INTO latihan_akses (user_id, produk_id, cakupan, subtes_id, tingkat, sumber, berakhir_pada, dibuat_oleh, grup_id)
        SELECT p_user_id, p_produk_id, 'subtes', u, p_tingkat, 'admin', p_berakhir_pada, p_admin_id, v_grup FROM unnest(v_ids) u;
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
        VALUES (p_admin_id, 'beri_akses', jsonb_build_object(
            'user_id', p_user_id, 'produk_id', p_produk_id, 'grup_id', v_grup, 'subtes_ids', to_jsonb(v_ids),
            'tingkat', p_tingkat, 'sumber', 'admin', 'berakhir_pada', p_berakhir_pada, 'alasan', btrim(p_alasan)));
        RETURN jsonb_build_object('status', 'ok', 'grup_id', v_grup, 'jumlah', cardinality(v_ids));
    END IF;

    SELECT * INTO v_akses FROM latihan_akses a
    WHERE a.user_id = p_user_id AND a.sumber = 'admin' AND a.subtes_id IS NOT DISTINCT FROM p_subtes_id
      AND a.tingkat = p_tingkat AND a.berakhir_pada = p_berakhir_pada AND a.dicabut_pada IS NULL AND a.grup_id IS NULL;
    IF FOUND THEN
        RETURN jsonb_build_object('status', 'sudah_ada', 'akses_id', v_akses.id);
    END IF;

    INSERT INTO latihan_akses (user_id, produk_id, cakupan, subtes_id, tingkat, sumber, berakhir_pada, dibuat_oleh)
    VALUES (p_user_id, p_produk_id, CASE WHEN p_subtes_id IS NULL THEN 'semua' ELSE 'subtes' END,
            p_subtes_id, p_tingkat, 'admin', p_berakhir_pada, p_admin_id)
    RETURNING * INTO v_akses;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (p_admin_id, 'beri_akses', to_jsonb(v_akses) || jsonb_build_object('alasan', btrim(p_alasan)));
    RETURN jsonb_build_object('status', 'ok', 'akses_id', v_akses.id);
END $$;

-- Akses yang bergrup dicabut SELURUH grupnya (semua baris yang belum dicabut), satu entri log per baris.
CREATE OR REPLACE FUNCTION latihan_cabut_akses(p_admin_id UUID, p_akses_id UUID, p_alasan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama latihan_akses;
    v_baris latihan_akses;
    v_baru latihan_akses;
    v_n INT := 0;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF coalesce(btrim(p_alasan), '') = '' THEN
        RETURN jsonb_build_object('status', 'alasan_wajib');
    END IF;
    SELECT * INTO v_lama FROM latihan_akses WHERE id = p_akses_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_lama.dicabut_pada IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'sudah_dicabut');
    END IF;
    FOR v_baris IN
        SELECT * FROM latihan_akses a
        WHERE (a.id = p_akses_id OR (v_lama.grup_id IS NOT NULL AND a.grup_id = v_lama.grup_id)) AND a.dicabut_pada IS NULL
        ORDER BY a.id FOR UPDATE
    LOOP
        UPDATE latihan_akses SET dicabut_pada = clock_timestamp(), dicabut_alasan = btrim(p_alasan)
        WHERE id = v_baris.id
        RETURNING * INTO v_baru;
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
        VALUES (p_admin_id, 'cabut_akses', to_jsonb(v_baris), to_jsonb(v_baru));
        v_n := v_n + 1;
    END LOOP;
    RETURN jsonb_build_object('status', 'ok', 'akses_id', p_akses_id, 'dicabut', v_n);
END $$;

-- ---------------------------------------------------------------- 7. paket yang sedang dijual
-- Aktif, tidak diarsipkan, dan p_tanggal (bawaan: hari ini WIB) di dalam jendela jual inklusif. Tidak memeriksa
-- pengaturan_latihan.penjualan_aktif (saklar itu dibaca halaman pembayaran).
CREATE OR REPLACE FUNCTION latihan_produk_dijual(p_tanggal DATE DEFAULT NULL)
RETURNS TABLE (produk_id UUID, nama TEXT, cakupan TEXT, subtes_id UUID, tingkat TEXT, harga_efektif INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT p.id, p.nama, p.cakupan, p.subtes_id, p.tingkat, coalesce(p.harga_diskon, p.harga_normal)
    FROM paket_latihan_produk p
    CROSS JOIN LATERAL (SELECT coalesce(p_tanggal, (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date) AS hari) h
    WHERE p.aktif AND p.diarsipkan_pada IS NULL AND p.harga_normal IS NOT NULL
      AND coalesce(p.dijual_mulai, '-infinity'::date) <= h.hari
      AND h.hari <= coalesce(p.dijual_sampai, 'infinity'::date);
$$;

-- Dipanggil jalur pembayaran kelas (PR 3). Akses semua subtes reguler; akhirnya mengikuti kelas.
CREATE OR REPLACE FUNCTION latihan_beri_akses_bonus_kelas(p_enrollment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID;
    v_sesi INT;
    v_akses latihan_akses;
BEGIN
    SELECT e.user_id, coalesce(e.jumlah_sesi_total, k.jumlah_sesi) INTO v_user, v_sesi
    FROM enrollments e JOIN kelas k ON k.id = e.kelas_id
    WHERE e.id = p_enrollment_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF NOT latihan_enrollment_sah(p_enrollment_id)
       OR v_sesi < latihan_ambang_sesi() THEN
        RETURN jsonb_build_object('status', 'tidak_memenuhi');
    END IF;

    -- Satu rangkaian = satu baris bonus (juga yang sudah dicabut Admin): penerus tidak membuat baris kedua.
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || v_user::text, 0));
    IF EXISTS (SELECT 1 FROM latihan_akses a
               WHERE a.sumber = 'bonus_kelas' AND a.enrollment_id <> p_enrollment_id
                 AND a.enrollment_id IN (SELECT r.enrollment_id FROM latihan_rangkaian(p_enrollment_id) r)) THEN
        RETURN jsonb_build_object('status', 'sudah_ada');
    END IF;

    INSERT INTO latihan_akses (user_id, cakupan, tingkat, sumber, enrollment_id)
    VALUES (v_user, 'semua', 'reguler', 'bonus_kelas', p_enrollment_id)
    ON CONFLICT (enrollment_id) WHERE sumber = 'bonus_kelas' DO NOTHING
    RETURNING * INTO v_akses;
    IF v_akses.id IS NULL THEN
        RETURN jsonb_build_object('status', 'sudah_ada');
    END IF;
    INSERT INTO log_paket_latihan (aksi, nilai_baru) VALUES ('bonus_kelas', to_jsonb(v_akses));
    RETURN jsonb_build_object('status', 'ok', 'akses_id', v_akses.id);
END $$;

CREATE OR REPLACE FUNCTION latihan_simpan_penjualan(p_admin_id UUID, p_aktif BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama BOOLEAN;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_aktif IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    SELECT g.penjualan_aktif INTO v_lama FROM pengaturan_latihan g FOR UPDATE;
    IF v_lama = p_aktif THEN
        RETURN jsonb_build_object('status', 'tidak_berubah');
    END IF;
    UPDATE pengaturan_latihan SET penjualan_aktif = p_aktif WHERE satu;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
    VALUES (p_admin_id, 'penjualan_aktif', to_jsonb(v_lama), to_jsonb(p_aktif));
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- p_jumlah NULL = kembali ke bawaan (20).
CREATE OR REPLACE FUNCTION latihan_simpan_jumlah_soal(p_admin_id UUID, p_subtes_id UUID, p_jumlah INT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama INT;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF (p_jumlah IS NOT NULL AND p_jumlah NOT BETWEEN 1 AND 50) OR NOT EXISTS (
        SELECT 1 FROM subtes s WHERE s.id = p_subtes_id AND s.kategori::text IN ('tps', 'literasi')) THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:jumlah:' || p_subtes_id::text, 0));
    SELECT g.jumlah_soal_paket INTO v_lama FROM pengaturan_latihan_subtes g WHERE g.subtes_id = p_subtes_id;
    IF v_lama IS NOT DISTINCT FROM p_jumlah THEN
        RETURN jsonb_build_object('status', 'tidak_berubah');
    END IF;
    IF p_jumlah IS NULL THEN
        DELETE FROM pengaturan_latihan_subtes WHERE subtes_id = p_subtes_id;
    ELSE
        INSERT INTO pengaturan_latihan_subtes (subtes_id, jumlah_soal_paket) VALUES (p_subtes_id, p_jumlah)
        ON CONFLICT (subtes_id) DO UPDATE SET jumlah_soal_paket = EXCLUDED.jumlah_soal_paket;
    END IF;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
    VALUES (p_admin_id, 'jumlah_soal',
            jsonb_build_object('subtes_id', p_subtes_id, 'jumlah_soal_paket', v_lama),
            jsonb_build_object('subtes_id', p_subtes_id, 'jumlah_soal_paket', p_jumlah));
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- ---------------------------------------------------------------- hak eksekusi
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'paket_latihan_jaga_bentrok', 'paket_latihan_jaga_tanggal', 'latihan_akhir_akses',
            'latihan_bonus_maks_hari', 'latihan_ambang_sesi', 'latihan_bonus_hari', 'latihan_sambungan', 'latihan_rangkaian', 'latihan_enrollment_direfund', 'latihan_enrollment_sah', 'latihan_akhir_bonus',
            'latihan_akses_berlaku', 'akses_latihan_aktif', 'latihan_mulai', 'latihan_klaim_anon',
            'latihan_admin_sah', 'latihan_simpan_produk', 'latihan_beri_akses_admin', 'latihan_cabut_akses',
            'latihan_beri_akses_bonus_kelas', 'latihan_simpan_penjualan', 'latihan_simpan_jumlah_soal',
            'latihan_kunci_paket', 'paket_latihan_jaga_himpunan', 'latihan_hapus_produk', 'latihan_produk_dijual')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- ---------------------------------------------------------------- seed (nonaktif, tanpa harga)
INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat)
SELECT 'Latihan ' || s.nama, 'subtes', s.id, 'reguler' FROM subtes s
WHERE s.kategori::text IN ('tps', 'literasi')
  AND NOT EXISTS (SELECT 1 FROM paket_latihan_produk p
                  WHERE p.cakupan = 'subtes' AND p.subtes_id = s.id AND p.tingkat = 'reguler');
INSERT INTO paket_latihan_produk (nama, cakupan, tingkat)
SELECT 'Latihan Semua Subtes', 'semua', 'reguler'
WHERE NOT EXISTS (SELECT 1 FROM paket_latihan_produk p WHERE p.cakupan = 'semua' AND p.tingkat = 'reguler');

-- Migration: anonimkan data Latihan Siswa saat baris users dihapus (dari mana pun: Table Editor
-- Supabase, SQL, kode). Data latihan TIDAK dihapus; hubungan ke akun diputus dan tidak ada
-- pengenal pribadi yang tersisa, supaya statistik soal tetap bisa dipakai untuk kalibrasi.
-- Additive: 2 fungsi, 1 trigger BEFORE DELETE pada users, CHECK latihan_sesi diperluas.
--
-- Isi:
--   1. CHECK latihan_sesi_isi_valid menerima pemilik_tipe 'dihapus'
--   2. latihan_anonimkan_akun(user_id): satu sumber kebenaran anonimisasi (dipanggil trigger DAN
--      app/api/pengaturan/hapus-akun lewat RPC). Idempotent, aman dipanggil berulang.
--   3. Trigger BEFORE DELETE ON users FOR EACH ROW -> fungsi di atas
--   4. Hak EXECUTE: fungsi RPC hanya service_role; fungsi trigger tidak bisa dipanggil siapa pun
--
-- Yang dianonimkan (latihan_sesi) untuk akun yang dihapus:
--   * sesi milik akun (pemilik_tipe 'siswa', pemilik_id = users.id) DAN
--   * sisa sesi anonim dari browser yang pernah diklaim akun itu (asal_anon_id), yang tidak ikut
--     terklaim karena batas kuota. Keduanya: pemilik_tipe = 'dihapus', pemilik_id = UUID acak BARU
--     per baris (tidak ada dua baris yang bisa dihubungkan satu sama lain), asal_anon_id = NULL.
-- latihan_jawaban tidak menyimpan pengenal (hanya sesi_id/soal_id/jawaban), jadi tidak diubah.
-- Baris latihan_laju yang kuncinya memuat id akun / id anonim yang diklaim dihapus. Kunci yang hanya
-- berisi HMAC IP / HMAC email tidak bisa ditautkan ke akun dari SQL dan kedaluwarsa sendiri.
--
-- Baris 'dihapus' TIDAK pernah cocok dengan pemilik hidup mana pun: latihan_mulai / latihan_catat_jawaban
-- / latihan_baca_sesi menolak p_pemilik_tipe di luar ('anon','siswa'), kuota dan pemilihan soal
-- memfilter pemilik_tipe + pemilik_id (UUID acak, tidak dikenal siapa pun) atau asal_anon_id (NULL).
--
-- Urutan: jalankan SESUDAH db/add_latihan_siswa.sql. Bila tabel latihan belum ada, migrasi ini
-- GAGAL dengan pesan jelas (bagian 0) dan tidak mengubah apa pun.
-- CATATAN: menjalankan ulang add_latihan_siswa.sql sesudah ada baris 'dihapus' membuat CHECK-nya
-- gagal ditambahkan (transaksi batal, tidak ada data rusak); jalankan migrasi ini lagi sesudahnya.
-- Idempotent: DROP ... IF EXISTS, CREATE OR REPLACE. TIDAK menyentuh webhook/pembayaran.
--
-- DRY-RUN (SQL Editor Supabase, satu kali eksekusi):
--     BEGIN;
--     <isi file ini>
--     <isi file ini SEKALI LAGI>                    -- bukti idempotent
--     ROLLBACK;
-- Verifikasi (termasuk uji transaksi yang dibatalkan): db/add_trigger_anonim_data_latihan_verify.sql.
-- Pembatalan: db/add_trigger_anonim_data_latihan_rollback.sql.

-- ============================================================================
-- 0. PRASYARAT
-- ============================================================================
DO $$
BEGIN
    IF to_regclass('public.latihan_sesi') IS NULL
       OR to_regclass('public.latihan_jawaban') IS NULL
       OR to_regclass('public.latihan_laju') IS NULL THEN
        RAISE EXCEPTION 'Tabel latihan_* belum ada: jalankan db/add_latihan_siswa.sql lebih dulu, baru migrasi ini.';
    END IF;
    IF to_regclass('public.users') IS NULL THEN
        RAISE EXCEPTION 'Tabel users belum ada.';
    END IF;
END $$;

-- ============================================================================
-- 1. CHECK: pemilik_tipe boleh 'dihapus'
-- ============================================================================
ALTER TABLE latihan_sesi DROP CONSTRAINT IF EXISTS latihan_sesi_isi_valid;
ALTER TABLE latihan_sesi ADD CONSTRAINT latihan_sesi_isi_valid CHECK (
    pemilik_tipe IN ('anon', 'siswa', 'dihapus')
    AND status IN ('berjalan', 'selesai')
    AND jumlah_soal BETWEEN 1 AND 50
    AND (status = 'selesai') = (selesai_pada IS NOT NULL)
    AND (asal_anon_id IS NULL OR pemilik_tipe = 'siswa')
);

-- ============================================================================
-- 2. FUNGSI ANONIMISASI (satu sumber kebenaran)
-- ============================================================================
-- Mengembalikan jumlah sesi yang dianonimkan. Kunci advisory mengikuti urutan latihan_klaim_anon
-- (anon dulu, siswa kemudian) supaya tidak deadlock dengan klaim / mulai yang berjalan bersamaan.
CREATE OR REPLACE FUNCTION latihan_anonimkan_akun(p_user_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_anon UUID[];
    v_a UUID;
    v_sesi INT;
    v_sisa INT;
BEGIN
    IF p_user_id IS NULL THEN
        RETURN 0;
    END IF;

    SELECT coalesce(array_agg(DISTINCT s.asal_anon_id ORDER BY s.asal_anon_id), ARRAY[]::UUID[]) INTO v_anon
    FROM latihan_sesi s
    WHERE s.pemilik_tipe = 'siswa' AND s.pemilik_id = p_user_id AND s.asal_anon_id IS NOT NULL;

    FOREACH v_a IN ARRAY v_anon LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended('latihan:anon:' || v_a::text, 0));
    END LOOP;
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:siswa:' || p_user_id::text, 0));

    -- Baca ulang sesudah kunci: klaim yang selesai selagi menunggu ikut terhitung.
    SELECT coalesce(array_agg(DISTINCT s.asal_anon_id ORDER BY s.asal_anon_id), ARRAY[]::UUID[]) INTO v_anon
    FROM latihan_sesi s
    WHERE s.pemilik_tipe = 'siswa' AND s.pemilik_id = p_user_id AND s.asal_anon_id IS NOT NULL;

    -- Sisa sesi anonim dari browser yang pernah diklaim (harus lebih dulu: asal_anon_id masih terisi).
    UPDATE latihan_sesi
    SET pemilik_tipe = 'dihapus', pemilik_id = gen_random_uuid(), asal_anon_id = NULL
    WHERE pemilik_tipe = 'anon' AND pemilik_id = ANY (v_anon);
    GET DIAGNOSTICS v_sisa = ROW_COUNT;

    -- Sesi milik akun. gen_random_uuid() dievaluasi per baris.
    UPDATE latihan_sesi
    SET pemilik_tipe = 'dihapus', pemilik_id = gen_random_uuid(), asal_anon_id = NULL
    WHERE pemilik_tipe = 'siswa' AND pemilik_id = p_user_id;
    GET DIAGNOSTICS v_sesi = ROW_COUNT;

    -- Penghitung batas laju yang kuncinya memuat id akun / id anonim yang diklaim.
    DELETE FROM latihan_laju l
    WHERE l.kunci LIKE 'latihan-%:siswa:' || p_user_id::text
       OR l.kunci IN ('ganti-password:akun:' || p_user_id::text, 'buat-password:akun:' || p_user_id::text)
       OR EXISTS (SELECT 1 FROM unnest(v_anon) AS a(id) WHERE l.kunci LIKE 'latihan-%:anon:' || a.id::text);

    -- Log Paket Latihan (beri_akses / cabut_akses / bonus_kelas) memuat user_id dan teks alasan Admin di JSON-nya.
    UPDATE log_paket_latihan g
    SET nilai_lama = latihan_log_anonim(g.nilai_lama, p_user_id),
        nilai_baru = latihan_log_anonim(g.nilai_baru, p_user_id)
    WHERE g.nilai_lama->>'user_id' = p_user_id::text OR g.nilai_baru->>'user_id' = p_user_id::text
       OR g.nilai_lama->>'dibuat_oleh' = p_user_id::text OR g.nilai_baru->>'dibuat_oleh' = p_user_id::text;

    RETURN v_sesi + v_sisa;
END $$;

-- Fungsi trigger: dipanggil sebelum baris users terhapus. Galat di sini membatalkan penghapusan
-- akun (sengaja: lebih baik gagal keras daripada meninggalkan data latihan yang masih menunjuk akun).
CREATE OR REPLACE FUNCTION latihan_anonimkan_saat_akun_dihapus()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM latihan_anonimkan_akun(OLD.id);
    RETURN OLD;
END $$;

-- ============================================================================
-- 3. TRIGGER
-- ============================================================================
DROP TRIGGER IF EXISTS trg_latihan_anonimkan_akun ON users;
CREATE TRIGGER trg_latihan_anonimkan_akun
    BEFORE DELETE ON users
    FOR EACH ROW EXECUTE FUNCTION latihan_anonimkan_saat_akun_dihapus();

-- ============================================================================
-- 4. HAK EXECUTE
-- ============================================================================
REVOKE ALL ON FUNCTION latihan_anonimkan_akun(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION latihan_anonimkan_akun(UUID) TO service_role;
REVOKE ALL ON FUNCTION latihan_anonimkan_saat_akun_dihapus() FROM PUBLIC, anon, authenticated;

-- ============================== PR 3a Paket Latihan (db/add_latihan_3a.sql) ==============================
-- Penjaga harga dihapus (harga bebas, hanya saran di layar Admin); kuota bonus kelas 30 soal berbeda per subtes; log dianonimkan.
-- ---------------------------------------------------------------- 3. pengaturan dan penanda sesi bonus
ALTER TABLE pengaturan_latihan ADD COLUMN IF NOT EXISTS bonus_kuota_soal INT NOT NULL DEFAULT 30;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_bonus_kuota_soal_check;
ALTER TABLE pengaturan_latihan ADD CONSTRAINT pengaturan_latihan_bonus_kuota_soal_check CHECK (bonus_kuota_soal >= 1);
COMMENT ON COLUMN pengaturan_latihan.bonus_kuota_soal IS
    'Kuota bonus kelas: jumlah soal BERBEDA per subtes selama masa bonus. Baris hilang = 30 (latihan_bonus_kuota()).';

ALTER TABLE latihan_sesi ADD COLUMN IF NOT EXISTS memakai_bonus_kelas BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN latihan_sesi.memakai_bonus_kelas IS
    'true = sesi ini dibuat lewat akses bonus kelas dan memakai kuota bonus (sumber_akses tetap berbayar).';

-- Konstanta bisnis bila baris pengaturan_latihan hilang: 30 soal (sama dengan pola latihan_bonus_hari).
CREATE OR REPLACE FUNCTION latihan_bonus_kuota()
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT coalesce((SELECT g.bonus_kuota_soal FROM pengaturan_latihan g LIMIT 1), 30) $$;

-- ---------------------------------------------------------------- 4. fungsi bonus
-- Akhir bonus ASLI (eksklusif) rangkaian kelas p_enrollment_id: persis latihan_akhir_bonus() KECUALI refund/pembatalan DIABAIKAN
-- (jendela yang pernah berlaku sebelum dibatalkan). Hanya untuk menghitung MASA BONUS; keabsahan akses tetap latihan_akhir_bonus().
--   NULL = rangkaian masih berjalan (belum lewat batas keras); -infinity = tidak pernah punya dasar bonus.
CREATE OR REPLACE FUNCTION latihan_akhir_bonus_asli(p_enrollment_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH milik AS (
        SELECT e.id, e.tanggal_daftar, e.tanggal_keluar, e.status_pembayaran,
               coalesce(e.jumlah_sesi_total, k.jumlah_sesi) AS total,
               latihan_enrollment_direfund(e.id) AS direfund
        FROM enrollments e
        JOIN kelas k ON k.id = e.kelas_id
        WHERE e.user_id = (SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)
    ), sambungan AS (
        SELECT s.lama, s.baru FROM latihan_sambungan((SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)) s
    ), rangkaian AS (
        SELECT r.enrollment_id AS id FROM latihan_rangkaian(p_enrollment_id) r
    ), anggota AS (
        SELECT m.* FROM milik m JOIN rangkaian r ON r.id = m.id
    ), seri AS (
        SELECT min(a.tanggal_daftar) AS mulai,
               bool_or(a.total >= latihan_ambang_sesi()) AS layak
        FROM anggota a
    ), dasar AS (
        SELECT CASE
                   -- Keluar karena REFUND: tanggal_keluar TIDAK dipakai (refund tidak memperpendek masa); diperlakukan seperti
                   -- pendaftaran yang masih berjalan, jadi jendelanya sampai sekarang / batas keras (sama dengan jalur
                   -- payments.refunded dan alasan refund tanpa tanggal).
                   WHEN m.direfund THEN NULL
                   WHEN m.tanggal_keluar IS NOT NULL THEN m.tanggal_keluar + make_interval(days => latihan_bonus_hari())
                   WHEN t.terlaksana >= m.total THEN
                       (coalesce(t.terakhir, (m.tanggal_daftar AT TIME ZONE 'Asia/Jakarta')::date) + latihan_bonus_hari() + 1)
                           ::timestamp AT TIME ZONE 'Asia/Jakarta'
               END AS akhir
        FROM anggota m
        CROSS JOIN LATERAL (
            SELECT count(*) AS terlaksana,
                   max(coalesce(x.tanggal_dilaksanakan, (x.dikonfirmasi_mentor_pada AT TIME ZONE 'Asia/Jakarta')::date)) AS terakhir
            FROM sesi_kelas x
            WHERE x.enrollment_id = m.id AND x.dikonfirmasi_mentor AND x.status_siswa <> 'disangkal'
        ) t
        WHERE m.status_pembayaran = 'lunas'
          AND NOT EXISTS (SELECT 1 FROM sambungan n JOIN milik b ON b.id = n.baru
                          WHERE n.lama = m.id AND b.status_pembayaran = 'lunas')
    )
    SELECT CASE
               WHEN s.mulai IS NULL OR NOT s.layak OR NOT EXISTS (SELECT 1 FROM dasar) THEN '-infinity'::timestamptz
               WHEN EXISTS (SELECT 1 FROM dasar d WHERE d.akhir IS NULL) THEN
                   CASE WHEN b.pada > clock_timestamp() THEN NULL ELSE b.pada END
               ELSE least((SELECT max(d.akhir) FROM dasar d), b.pada)
           END
    FROM seri s
    CROSS JOIN LATERAL (SELECT s.mulai + make_interval(days => latihan_bonus_maks_hari()) AS pada) b;
$$;

-- MASA BONUS (per siswa, berlaku untuk semua subtes). Jendela bonus = [mulai_pada, akhir ASLI] tiap baris latihan_akses
-- bonus_kelas milik siswa, TERMASUK baris yang kini sudah dicabut Admin, di-refund, atau kedaluwarsa. Jendela yang bertumpuk
-- ATAU bersinggungan (mulai <= akhir jendela sebelumnya) digabung menjadi satu masa. Awal masa = mulai_pada paling awal dalam
-- gabungan TERAKHIR (yang berisi saat ini; bila tidak ada yang berjalan, masa terakhir). Masa baru HANYA terbentuk bila ada JEDA
-- tanpa satu pun jendela bonus. Penafsiran konservatif: refund/pencabutan tidak memperpendek jendela (jadi beli-refund-beli atau
-- kelas B yang menyambung kelas A tidak mengembalikan kuota); akhir jendela memakai latihan_akhir_bonus_asli (refund diabaikan,
-- batas 120 hari tetap); rangkaian yang masih berjalan dihitung sampai sekarang; baris yang kini tanpa dasar sama sekali
-- (mis. status pembayaran pendaftaran berubah) dihitung selama sisa jendela maksimum (mulai_pada + latihan_bonus_maks_hari(), paling
-- lama sampai sekarang) supaya tidak pernah lebih pendek dari yang mungkin dipakai. NULL = TIDAK punya bonus sah sekarang
-- (latihan_akses_berlaku): kuota hanya berlaku bagi pemegang bonus sah, pencabutan Admin/refund tunggal tetap mencabut bonus.
CREATE OR REPLACE FUNCTION latihan_masa_bonus(p_user_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH w AS (
        SELECT a.mulai_pada AS m,
               greatest(a.mulai_pada, CASE
                   WHEN h.akhir IS NULL THEN clock_timestamp()
                   WHEN h.akhir = '-infinity'::timestamptz THEN
                       least(clock_timestamp(), a.mulai_pada + make_interval(days => latihan_bonus_maks_hari()))
                   ELSE h.akhir END) AS e
        FROM latihan_akses a
        CROSS JOIN LATERAL (SELECT latihan_akhir_bonus_asli(a.enrollment_id) AS akhir) h
        WHERE a.user_id = p_user_id AND a.sumber = 'bonus_kelas' AND a.mulai_pada <= clock_timestamp()
    ), x AS (
        SELECT m, e, max(e) OVER (ORDER BY m, e ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS pe FROM w
    ), y AS (
        SELECT m, sum(CASE WHEN pe IS NULL OR m > pe THEN 1 ELSE 0 END) OVER (ORDER BY m, e) AS g FROM x
    )
    SELECT CASE WHEN EXISTS (SELECT 1 FROM latihan_akses_berlaku(p_user_id) v WHERE v.sumber = 'bonus_kelas')
                THEN (SELECT min(y.m) FROM y GROUP BY y.g ORDER BY y.g DESC LIMIT 1)
           END;
$$;

-- Soal BERBEDA (per keluarga soal) yang ditetapkan ke sesi bonus siswa pada subtes ini sejak p_sejak (awal masa bonus).
CREATE OR REPLACE FUNCTION latihan_bonus_terpakai_sejak(p_user_id UUID, p_subtes_id UUID, p_sejak TIMESTAMPTZ)
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT count(DISTINCT coalesce(b.keluarga_id, b.id))::int
    FROM latihan_sesi s
    JOIN latihan_jawaban j ON j.sesi_id = s.id
    JOIN soal_bank b ON b.id = j.soal_id
    WHERE s.pemilik_tipe = 'siswa' AND s.pemilik_id = p_user_id AND s.subtes_id = p_subtes_id
      AND s.memakai_bonus_kelas AND s.dibuat_pada >= p_sejak;
$$;

-- Soal BERBEDA yang sudah ditetapkan ke sesi bonus siswa pada subtes ini sejak awal masa bonus.
CREATE OR REPLACE FUNCTION latihan_bonus_terpakai(p_user_id UUID, p_subtes_id UUID)
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT latihan_bonus_terpakai_sejak(p_user_id, p_subtes_id, latihan_masa_bonus(p_user_id));
$$;

-- Sisa kuota bonus (>= 0). NULL = tidak punya bonus sah.
CREATE OR REPLACE FUNCTION latihan_bonus_sisa(p_user_id UUID, p_subtes_id UUID)
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT CASE WHEN latihan_masa_bonus(p_user_id) IS NULL THEN NULL
                ELSE greatest(latihan_bonus_kuota() - latihan_bonus_terpakai(p_user_id, p_subtes_id), 0) END;
$$;

-- Ringkasan kuota bonus per subtes latihan untuk kartu subtes. Tanpa bonus sah = tanpa baris.
CREATE OR REPLACE FUNCTION latihan_bonus_ringkas(p_user_id UUID)
RETURNS TABLE (subtes_id UUID, terpakai INT, kuota INT, sisa INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    -- MATERIALIZED: masa bonus dihitung SEKALI per panggilan (tanpa ini subquery di-inline dan dihitung ulang per subtes).
    WITH m AS MATERIALIZED (
        SELECT latihan_masa_bonus(p_user_id) AS awal, latihan_bonus_kuota() AS kuota
    )
    SELECT s.id, t.terpakai, m.kuota, greatest(m.kuota - t.terpakai, 0)
    FROM m
    CROSS JOIN subtes s
    CROSS JOIN LATERAL (SELECT latihan_bonus_terpakai_sejak(p_user_id, s.id, m.awal) AS terpakai) t
    WHERE s.kategori::text IN ('tps', 'literasi') AND m.awal IS NOT NULL;
$$;

-- Sumber akses terbaik siswa untuk subtes + tingkat: 'berbayar' (bayar/admin, tanpa kuota) mengalahkan 'bonus_kelas'.
-- NULL = tanpa akses (atau bukan subtes latihan).
CREATE OR REPLACE FUNCTION latihan_sumber_akses(p_user_id UUID, p_subtes_id UUID, p_tingkat TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT CASE
        WHEN NOT EXISTS (SELECT 1 FROM subtes s WHERE s.id = p_subtes_id AND s.kategori::text IN ('tps', 'literasi')) THEN NULL
        WHEN EXISTS (SELECT 1 FROM latihan_akses_berlaku(p_user_id) a
                     WHERE a.tingkat = p_tingkat AND (a.cakupan = 'semua' OR a.subtes_id = p_subtes_id)
                       AND a.sumber IN ('bayar', 'admin')) THEN 'berbayar'
        WHEN EXISTS (SELECT 1 FROM latihan_akses_berlaku(p_user_id) a
                     WHERE a.tingkat = p_tingkat AND (a.cakupan = 'semua' OR a.subtes_id = p_subtes_id)
                       AND a.sumber = 'bonus_kelas') THEN 'bonus_kelas'
    END;
$$;

-- Pembersih JSON log saat akun dihapus (dipakai latihan_anonimkan_akun).
CREATE OR REPLACE FUNCTION latihan_log_anonim(p_nilai JSONB, p_user_id UUID)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT CASE WHEN p_nilai IS NULL OR jsonb_typeof(p_nilai) <> 'object' THEN p_nilai
           ELSE p_nilai
               || CASE WHEN p_nilai->>'user_id' = p_user_id::text THEN jsonb_build_object('user_id', NULL::text) ELSE '{}'::jsonb END
               || CASE WHEN p_nilai->>'user_id' = p_user_id::text AND p_nilai ? 'enrollment_id'
                       THEN jsonb_build_object('enrollment_id', NULL::text) ELSE '{}'::jsonb END
               || CASE WHEN p_nilai->>'dibuat_oleh' = p_user_id::text THEN jsonb_build_object('dibuat_oleh', NULL::text) ELSE '{}'::jsonb END
               || CASE WHEN p_nilai->>'user_id' = p_user_id::text AND jsonb_typeof(p_nilai->'alasan') = 'string'
                       THEN jsonb_build_object('alasan', '[dianonimkan]') ELSE '{}'::jsonb END
               || CASE WHEN p_nilai->>'user_id' = p_user_id::text AND jsonb_typeof(p_nilai->'dicabut_alasan') = 'string'
                       THEN jsonb_build_object('dicabut_alasan', '[dianonimkan]') ELSE '{}'::jsonb END
           END;
$$;

DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'paket_latihan_jaga_bentrok', 'latihan_simpan_produk', 'latihan_hapus_produk', 'latihan_bonus_kuota',
            'latihan_akhir_bonus_asli', 'latihan_masa_bonus', 'latihan_bonus_terpakai_sejak', 'latihan_bonus_terpakai',
            'latihan_bonus_sisa', 'latihan_bonus_ringkas',
            'latihan_sumber_akses', 'latihan_mulai', 'latihan_log_anonim', 'latihan_anonimkan_akun')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- ============================== PR 3b-1 Paket Latihan (db/add_latihan_3b1.sql) ==============================

-- ---------------------------------------------------------------- 1. kolom dan tabel
ALTER TABLE payments ADD COLUMN IF NOT EXISTS item_snapshot JSONB;
COMMENT ON COLUMN payments.item_snapshot IS
    'Paket Latihan: isi pembelian saat tagihan dibuat (fulfillment memakai ini, bukan produk saat dibayar). NULL untuk kelas.';
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_paket_latihan_snapshot;
ALTER TABLE payments ADD CONSTRAINT payments_paket_latihan_snapshot CHECK (
    item_type::text <> 'paket_latihan' OR (item_snapshot IS NOT NULL AND jsonb_typeof(item_snapshot) = 'object'));

ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS tanggal_daftar_awal TIMESTAMPTZ;
COMMENT ON COLUMN enrollments.tanggal_daftar_awal IS
    'Tanggal daftar ASLI sebelum direset karena beli ulang setelah refund (enrollment_aktifkan_ulang). NULL = tidak pernah direset.';

ALTER TABLE kode_promo ADD COLUMN IF NOT EXISTS berlaku_paket_latihan BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN kode_promo.berlaku_paket_latihan IS
    'true = kode boleh dipakai untuk Paket Latihan. Tanpa baris di kode_promo_paket_produk = semua paket; dengan baris = hanya produk itu.';

CREATE TABLE IF NOT EXISTS kode_promo_paket_produk (
    kode_promo_id UUID NOT NULL REFERENCES kode_promo(id) ON DELETE CASCADE,
    produk_id UUID NOT NULL REFERENCES paket_latihan_produk(id) ON DELETE CASCADE,
    PRIMARY KEY (kode_promo_id, produk_id)
);

CREATE TABLE IF NOT EXISTS pemakaian_kode_promo (
    payment_id UUID PRIMARY KEY REFERENCES payments(id) ON DELETE CASCADE,
    kode_promo_id UUID NOT NULL REFERENCES kode_promo(id),
    dihitung BOOLEAN NOT NULL,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS pembayaran_anomali (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    jenis TEXT NOT NULL,
    catatan TEXT,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    selesai_pada TIMESTAMPTZ,
    selesai_oleh UUID REFERENCES users(id) ON DELETE SET NULL,
    catatan_selesai TEXT,
    CONSTRAINT pembayaran_anomali_jenis_valid CHECK (jenis IN (
        'lunas_setelah_gagal', 'lunas_setelah_refund', 'lunas_setelah_kedaluwarsa', 'bayar_ganda',
        'nominal_beda', 'fulfillment_gagal', 'promo_melebihi_batas', 'lainnya'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pembayaran_anomali_terbuka ON pembayaran_anomali (payment_id, jenis) WHERE selesai_pada IS NULL;
CREATE INDEX IF NOT EXISTS idx_pembayaran_anomali_daftar ON pembayaran_anomali (selesai_pada, dibuat_pada DESC);

CREATE TABLE IF NOT EXISTS permintaan_refund (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL,
    alasan_siswa TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'diajukan',
    jenis_refund TEXT,
    jumlah_dana NUMERIC(12,2),
    alasan_admin TEXT,
    eksekusi_manual_diperlukan BOOLEAN NOT NULL DEFAULT false,
    diputuskan_oleh UUID REFERENCES users(id) ON DELETE SET NULL,
    diputuskan_pada TIMESTAMPTZ,
    transfer_selesai_pada TIMESTAMPTZ,
    transfer_catatan TEXT,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT permintaan_refund_isi_valid CHECK (
        item_type IN ('kelas', 'paket_latihan')
        AND char_length(btrim(alasan_siswa)) BETWEEN 1 AND 500
        AND status IN ('diajukan', 'disetujui', 'ditolak', 'selesai')
        AND (jenis_refund IS NULL OR jenis_refund IN ('kesalahan_kami', 'lainnya'))
        AND (jumlah_dana IS NULL OR jumlah_dana > 0)
        AND (status NOT IN ('disetujui', 'selesai') OR (jenis_refund IS NOT NULL AND jumlah_dana IS NOT NULL))
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_permintaan_refund_aktif ON permintaan_refund (payment_id) WHERE status IN ('diajukan', 'disetujui');
CREATE INDEX IF NOT EXISTS idx_permintaan_refund_user ON permintaan_refund (user_id, dibuat_pada DESC);
CREATE INDEX IF NOT EXISTS idx_permintaan_refund_status ON permintaan_refund (status, dibuat_pada DESC);

ALTER TABLE kode_promo_paket_produk ENABLE ROW LEVEL SECURITY;
ALTER TABLE pemakaian_kode_promo ENABLE ROW LEVEL SECURITY;
ALTER TABLE pembayaran_anomali ENABLE ROW LEVEL SECURITY;
ALTER TABLE permintaan_refund ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kode_promo_paket_produk, pemakaian_kode_promo, pembayaran_anomali, permintaan_refund FROM PUBLIC, anon, authenticated;
GRANT SELECT ON kode_promo_paket_produk, pemakaian_kode_promo, pembayaran_anomali, permintaan_refund TO service_role;

-- ---------------------------------------------------------------- 2. anomali pembayaran
CREATE OR REPLACE FUNCTION catat_pembayaran_anomali(p_payment_id UUID, p_jenis TEXT, p_catatan TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id UUID;
BEGIN
    IF p_payment_id IS NULL OR p_jenis IS NULL OR p_jenis NOT IN (
        'lunas_setelah_gagal', 'lunas_setelah_refund', 'lunas_setelah_kedaluwarsa', 'bayar_ganda',
        'nominal_beda', 'fulfillment_gagal', 'promo_melebihi_batas', 'lainnya') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM payments p WHERE p.id = p_payment_id) THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    INSERT INTO pembayaran_anomali (payment_id, jenis, catatan)
    VALUES (p_payment_id, p_jenis, nullif(left(btrim(coalesce(p_catatan, '')), 500), ''))
    ON CONFLICT (payment_id, jenis) WHERE selesai_pada IS NULL DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
        SELECT a.id INTO v_id FROM pembayaran_anomali a
        WHERE a.payment_id = p_payment_id AND a.jenis = p_jenis AND a.selesai_pada IS NULL;
        RETURN jsonb_build_object('status', 'sudah_ada', 'anomali_id', v_id);
    END IF;
    RETURN jsonb_build_object('status', 'ok', 'anomali_id', v_id);
END $$;

-- Penutupan OTOMATIS oleh sistem, hanya untuk dua jenis yang selesai dengan sendirinya (masalahnya hilang): 'fulfillment_gagal' (akses
-- akhirnya diberikan) dan 'nominal_beda' (pembayaran akhirnya lunas dengan nominal cocok). Hanya bila payment 'berhasil'. Jenis lain
-- (bayar_ganda, lunas_setelah_refund, promo_melebihi_batas, ...) butuh keputusan manusia dan DITOLAK di sini. selesai_oleh NULL = sistem.
CREATE OR REPLACE FUNCTION tutup_anomali_otomatis(p_payment_id UUID, p_jenis TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_n INT;
BEGIN
    IF p_payment_id IS NULL OR p_jenis IS NULL OR p_jenis NOT IN ('fulfillment_gagal', 'nominal_beda') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    UPDATE pembayaran_anomali a
    SET selesai_pada = clock_timestamp(), selesai_oleh = NULL,
        catatan_selesai = 'Ditutup otomatis oleh sistem: masalahnya sudah teratasi.'
    WHERE a.payment_id = p_payment_id AND a.jenis = p_jenis AND a.selesai_pada IS NULL
      AND EXISTS (SELECT 1 FROM payments p WHERE p.id = p_payment_id AND p.status::text = 'berhasil');
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN jsonb_build_object('status', 'ok', 'ditutup', v_n);
END $$;

CREATE OR REPLACE FUNCTION pembayaran_anomali_selesai(p_anomali_id UUID, p_oleh UUID, p_catatan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_a pembayaran_anomali;
BEGIN
    IF NOT latihan_admin_sah(p_oleh) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    SELECT * INTO v_a FROM pembayaran_anomali WHERE id = p_anomali_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_a.selesai_pada IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'sudah_selesai');
    END IF;
    UPDATE pembayaran_anomali
    SET selesai_pada = clock_timestamp(), selesai_oleh = p_oleh,
        catatan_selesai = nullif(left(btrim(coalesce(p_catatan, '')), 500), '')
    WHERE id = p_anomali_id;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (p_oleh, 'anomali_selesai', jsonb_build_object('anomali_id', p_anomali_id, 'payment_id', v_a.payment_id, 'jenis', v_a.jenis));
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- ---------------------------------------------------------------- 3. promo: atomik dan cakupan paket
CREATE OR REPLACE FUNCTION pakai_kode_promo(p_kode_promo_id UUID, p_payment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pay payments;
    v_baru BOOLEAN;
    v_terhitung UUID;
BEGIN
    IF p_kode_promo_id IS NULL THEN
        RETURN jsonb_build_object('status', 'tanpa_promo');
    END IF;
    IF p_payment_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    SELECT * INTO v_pay FROM payments WHERE id = p_payment_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_pay.kode_promo_id IS DISTINCT FROM p_kode_promo_id THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF v_pay.status::text <> 'berhasil' THEN
        RETURN jsonb_build_object('status', 'belum_lunas');
    END IF;

    -- Idempoten per pembayaran: hanya pemanggil yang berhasil memasukkan baris ini yang menghitung.
    INSERT INTO pemakaian_kode_promo (payment_id, kode_promo_id, dihitung)
    VALUES (p_payment_id, p_kode_promo_id, false)
    ON CONFLICT (payment_id) DO NOTHING
    RETURNING true INTO v_baru;
    IF v_baru IS NULL THEN
        RETURN jsonb_build_object('status', 'sudah_dihitung');
    END IF;

    UPDATE kode_promo
    SET jumlah_terpakai = jumlah_terpakai + 1
    WHERE id = p_kode_promo_id AND (kuota_pemakaian IS NULL OR jumlah_terpakai < kuota_pemakaian)
    RETURNING id INTO v_terhitung;
    IF v_terhitung IS NOT NULL THEN
        UPDATE pemakaian_kode_promo SET dihitung = true WHERE payment_id = p_payment_id;
        RETURN jsonb_build_object('status', 'dihitung');
    END IF;

    PERFORM catat_pembayaran_anomali(p_payment_id, 'promo_melebihi_batas',
        'Kuota kode promo sudah penuh saat pembayaran ini lunas. Pembeli tetap menerima akses/kelas; pemakaian tidak dihitung.');
    RETURN jsonb_build_object('status', 'melebihi_batas');
END $$;

-- Cakupan saja: berlaku_paket_latihan, dan (bila ada baris) produknya cocok. Tanpa baris = semua paket.
CREATE OR REPLACE FUNCTION latihan_promo_berlaku(p_kode_promo_id UUID, p_produk_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT coalesce((
        SELECT k.berlaku_paket_latihan
               AND (NOT EXISTS (SELECT 1 FROM kode_promo_paket_produk x WHERE x.kode_promo_id = k.id)
                    OR EXISTS (SELECT 1 FROM kode_promo_paket_produk x WHERE x.kode_promo_id = k.id AND x.produk_id = p_produk_id))
        FROM kode_promo k WHERE k.id = p_kode_promo_id), false);
$$;

-- ---------------------------------------------------------------- 4. fulfillment pembelian Paket Latihan
CREATE OR REPLACE FUNCTION latihan_fulfill_pembayaran(p_payment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID;
    v_pay payments;
    v_snap JSONB;
    v_cakupan TEXT;
    v_tingkat TEXT;
    v_produk UUID;
    v_targets UUID[];
    v_t UUID;
    v_grup UUID;
    v_id UUID;
    v_beri UUID[] := ARRAY[]::UUID[];
    v_ada INT := 0;
    v_lewat UUID[] := ARRAY[]::UUID[];
    v_lewat_semua BOOLEAN := false;
    v_valid BOOLEAN := true;
BEGIN
    SELECT p.user_id INTO v_user FROM payments p WHERE p.id = p_payment_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || v_user::text, 0));
    SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;

    IF v_pay.item_type::text <> 'paket_latihan' THEN
        RETURN jsonb_build_object('status', 'bukan_paket_latihan');
    END IF;
    IF v_pay.status::text = 'refunded' THEN
        PERFORM catat_pembayaran_anomali(p_payment_id, 'lunas_setelah_refund',
            'Fulfillment diminta untuk pembayaran yang sudah refunded. Tidak ada akses diberikan.');
        RETURN jsonb_build_object('status', 'refunded', 'anomali', 'lunas_setelah_refund');
    END IF;
    IF v_pay.status::text <> 'berhasil' THEN
        RETURN jsonb_build_object('status', 'belum_lunas');
    END IF;

    -- Snapshot: satu-satunya sumber isi pembelian.
    v_snap := v_pay.item_snapshot;
    IF v_snap IS NULL OR jsonb_typeof(v_snap) <> 'object' THEN
        v_valid := false;
    ELSE
        v_cakupan := v_snap->>'cakupan';
        v_tingkat := v_snap->>'tingkat';
        IF v_cakupan IS NULL OR v_cakupan NOT IN ('subtes', 'pilihan', 'semua')
           OR v_tingkat IS NULL OR v_tingkat NOT IN ('reguler', 'hots') THEN
            v_valid := false;
        END IF;
    END IF;
    IF v_valid THEN
        BEGIN
            v_produk := nullif(v_snap->>'produk_id', '')::uuid;
            IF v_cakupan = 'semua' THEN
                v_targets := ARRAY[NULL]::UUID[];
            ELSE
                IF jsonb_typeof(v_snap->'subtes_ids') IS DISTINCT FROM 'array' THEN
                    v_valid := false;
                ELSE
                    v_targets := ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(v_snap->'subtes_ids') AS x ORDER BY x::uuid);
                END IF;
            END IF;
        EXCEPTION WHEN invalid_text_representation OR data_exception THEN
            v_valid := false;
        END;
    END IF;
    IF v_valid AND v_cakupan <> 'semua' THEN
        IF (v_cakupan = 'subtes' AND cardinality(v_targets) <> 1)
           OR (v_cakupan = 'pilihan' AND cardinality(v_targets) NOT BETWEEN 2 AND 6)
           OR (SELECT count(DISTINCT t) FROM unnest(v_targets) AS t) <> cardinality(v_targets)
           OR (SELECT count(*) FROM subtes s WHERE s.id = ANY (v_targets)) <> cardinality(v_targets) THEN
            v_valid := false;
        END IF;
    END IF;
    IF v_valid AND v_produk IS NOT NULL AND v_pay.item_id <> v_produk THEN
        v_valid := false;
    END IF;
    IF NOT v_valid THEN
        PERFORM catat_pembayaran_anomali(p_payment_id, 'fulfillment_gagal',
            'Snapshot pembelian (payments.item_snapshot) tidak valid; akses tidak diberikan. Periksa pembayaran ini.');
        RETURN jsonb_build_object('status', 'snapshot_tidak_valid');
    END IF;
    IF v_produk IS NOT NULL AND NOT EXISTS (SELECT 1 FROM paket_latihan_produk q WHERE q.id = v_produk) THEN
        v_produk := NULL;  -- produk sudah tidak ada: akses tetap diberikan menurut snapshot.
    END IF;

    v_grup := coalesce((SELECT a.grup_id FROM latihan_akses a WHERE a.payment_id = p_payment_id AND a.grup_id IS NOT NULL LIMIT 1),
                       CASE WHEN v_cakupan = 'pilihan' THEN gen_random_uuid() END);

    FOREACH v_t IN ARRAY v_targets LOOP
        IF EXISTS (SELECT 1 FROM latihan_akses a WHERE a.payment_id = p_payment_id AND a.subtes_id IS NOT DISTINCT FROM v_t) THEN
            v_ada := v_ada + 1;
            CONTINUE;
        END IF;
        -- Sudah tercakup akses bayar TANPA BATAS dari pembayaran lain yang masih berhasil -> bayar ganda.
        IF EXISTS (
            SELECT 1 FROM latihan_akses a JOIN payments q ON q.id = a.payment_id
            WHERE a.user_id = v_user AND a.sumber = 'bayar' AND a.berakhir_pada IS NULL AND a.dicabut_pada IS NULL
              AND a.payment_id <> p_payment_id AND q.status::text = 'berhasil' AND q.user_id = a.user_id
              AND a.tingkat = v_tingkat AND (a.subtes_id IS NULL OR a.subtes_id = v_t)) THEN
            IF v_t IS NULL THEN v_lewat_semua := true; ELSE v_lewat := v_lewat || v_t; END IF;
            CONTINUE;
        END IF;
        v_id := NULL;
        INSERT INTO latihan_akses (user_id, produk_id, cakupan, subtes_id, tingkat, sumber, payment_id, grup_id)
        VALUES (v_user, v_produk, CASE WHEN v_t IS NULL THEN 'semua' ELSE 'subtes' END, v_t, v_tingkat, 'bayar', p_payment_id, v_grup)
        ON CONFLICT (payment_id, coalesce(subtes_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE payment_id IS NOT NULL DO NOTHING
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            v_ada := v_ada + 1;
        ELSE
            v_beri := v_beri || v_id;
        END IF;
    END LOOP;

    IF cardinality(v_beri) > 0 THEN
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
        VALUES (NULL, 'beri_akses_bayar', jsonb_build_object(
            'user_id', v_user, 'payment_id', p_payment_id, 'produk_id', v_produk, 'grup_id', v_grup, 'cakupan', v_cakupan,
            'tingkat', v_tingkat, 'sumber', 'bayar', 'akses_ids', to_jsonb(v_beri)));
    END IF;
    IF cardinality(v_lewat) > 0 OR v_lewat_semua THEN
        PERFORM catat_pembayaran_anomali(p_payment_id, 'bayar_ganda',
            'Pembeli sudah punya akses bayar tanpa batas dari pembayaran lain untuk ' ||
            CASE WHEN v_lewat_semua THEN 'semua subtes' ELSE cardinality(v_lewat)::text || ' subtes' END ||
            ' (' || v_tingkat || '). Tidak ada akses ganda dibuat. Pertimbangkan refund dana penuh untuk pembayaran ini.');
    END IF;
    -- Fulfillment berhasil (akses baru atau sudah ada): anomali 'fulfillment_gagal' yang terbuka untuk payment ini sudah teratasi.
    IF cardinality(v_beri) + v_ada > 0 THEN
        PERFORM tutup_anomali_otomatis(p_payment_id, 'fulfillment_gagal');
    END IF;
    RETURN jsonb_build_object('status', 'ok', 'diberikan', cardinality(v_beri), 'sudah_ada', v_ada,
                              'dilewati', cardinality(v_lewat) + CASE WHEN v_lewat_semua THEN 1 ELSE 0 END, 'grup_id', v_grup);
END $$;

-- ---------------------------------------------------------------- 5. antrean refund
CREATE OR REPLACE FUNCTION refund_ajukan(p_payment_id UUID, p_user_id UUID, p_alasan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pay payments;
    v_ada permintaan_refund;
    v_alasan TEXT;
    v_id UUID;
BEGIN
    IF p_payment_id IS NULL OR p_user_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    v_alasan := btrim(coalesce(p_alasan, ''));
    IF char_length(v_alasan) NOT BETWEEN 1 AND 500 THEN
        RETURN jsonb_build_object('status', 'alasan_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('refund:' || p_payment_id::text, 0));
    -- Milik orang lain dan tidak ada tampil sama (tidak membocorkan keberadaan pembayaran).
    SELECT * INTO v_pay FROM payments WHERE id = p_payment_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_pay.item_type::text NOT IN ('kelas', 'paket_latihan') THEN
        RETURN jsonb_build_object('status', 'jenis_tidak_didukung');
    END IF;
    SELECT * INTO v_ada FROM permintaan_refund WHERE payment_id = p_payment_id AND status IN ('diajukan', 'disetujui');
    IF FOUND THEN
        RETURN jsonb_build_object('status', 'sudah_ada', 'permintaan_id', v_ada.id, 'status_permintaan', v_ada.status);
    END IF;
    IF EXISTS (SELECT 1 FROM permintaan_refund WHERE payment_id = p_payment_id AND status = 'selesai') THEN
        RETURN jsonb_build_object('status', 'sudah_selesai');
    END IF;
    IF v_pay.status::text <> 'berhasil' THEN
        RETURN jsonb_build_object('status', 'status_pembayaran_tidak_valid');
    END IF;
    INSERT INTO permintaan_refund (payment_id, user_id, item_type, alasan_siswa)
    VALUES (p_payment_id, p_user_id, v_pay.item_type::text, v_alasan)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('status', 'ok', 'permintaan_id', v_id, 'item_type', v_pay.item_type::text);
END $$;

CREATE OR REPLACE FUNCTION refund_putuskan(
    p_permintaan_id UUID, p_oleh UUID, p_setujui BOOLEAN, p_jenis TEXT, p_jumlah_dana NUMERIC, p_catatan TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pid UUID;
    v_user UUID;
    v_lain UUID;
    v_r JSONB;
    v_hidup JSONB := '[]'::jsonb;
    v_pay payments;
    v_req permintaan_refund;
    v_cat TEXT;
    v_dicabut UUID[];
BEGIN
    IF NOT latihan_admin_sah(p_oleh) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_permintaan_id IS NULL OR p_setujui IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    SELECT r.payment_id INTO v_pid FROM permintaan_refund r WHERE r.id = p_permintaan_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    SELECT r.user_id INTO v_user FROM permintaan_refund r WHERE r.id = p_permintaan_id;
    -- Urutan kunci sama dengan latihan_fulfill_pembayaran (kunci user dulu, baru baris payments), karena persetujuan paket menjalankan
    -- fulfillment untuk payment lain milik user ini; tanpa ini dua persetujuan serempak bisa saling menunggu.
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || v_user::text, 0));
    PERFORM pg_advisory_xact_lock(hashtextextended('refund:' || v_pid::text, 0));
    SELECT * INTO v_pay FROM payments WHERE id = v_pid FOR UPDATE;
    SELECT * INTO v_req FROM permintaan_refund WHERE id = p_permintaan_id FOR UPDATE;
    v_cat := nullif(left(btrim(coalesce(p_catatan, '')), 500), '');

    IF v_req.status <> 'diajukan' THEN
        IF p_setujui AND v_req.status IN ('disetujui', 'selesai') THEN
            RETURN jsonb_build_object('status', 'sudah_disetujui', 'permintaan_id', p_permintaan_id);
        ELSIF NOT p_setujui AND v_req.status = 'ditolak' THEN
            RETURN jsonb_build_object('status', 'sudah_ditolak', 'permintaan_id', p_permintaan_id);
        END IF;
        RETURN jsonb_build_object('status', 'sudah_diputuskan', 'status_permintaan', v_req.status);
    END IF;

    IF NOT p_setujui THEN
        IF v_cat IS NULL THEN
            RETURN jsonb_build_object('status', 'alasan_wajib');
        END IF;
        UPDATE permintaan_refund
        SET status = 'ditolak', alasan_admin = v_cat, diputuskan_oleh = p_oleh, diputuskan_pada = clock_timestamp()
        WHERE id = p_permintaan_id;
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
        VALUES (p_oleh, 'refund_ditolak', jsonb_build_object('user_id', v_req.user_id, 'payment_id', v_pid,
                'permintaan_id', p_permintaan_id, 'item_type', v_req.item_type, 'alasan', v_cat));
        RETURN jsonb_build_object('status', 'ok', 'hasil', 'ditolak', 'permintaan_id', p_permintaan_id);
    END IF;

    IF p_jenis IS NULL OR p_jenis NOT IN ('kesalahan_kami', 'lainnya') THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF p_jumlah_dana IS NULL OR round(p_jumlah_dana, 2) < 1 OR round(p_jumlah_dana, 2) > v_pay.jumlah THEN
        RETURN jsonb_build_object('status', 'jumlah_tidak_valid');
    END IF;

    IF v_req.item_type = 'paket_latihan' THEN
        IF v_pay.status::text <> 'berhasil' THEN
            RETURN jsonb_build_object('status', 'status_pembayaran_tidak_valid');
        END IF;
        UPDATE payments SET status = 'refunded' WHERE id = v_pid;
        WITH dicabut AS (
            UPDATE latihan_akses
            SET dicabut_pada = clock_timestamp(), dicabut_alasan = 'Refund disetujui (permintaan ' || p_permintaan_id::text || ')'
            WHERE payment_id = v_pid AND dicabut_pada IS NULL
            RETURNING id)
        SELECT coalesce(array_agg(id), ARRAY[]::UUID[]) INTO v_dicabut FROM dicabut;

        -- Bayar ganda lalu refund pembayaran PERTAMA: pembayaran lain milik siswa ini yang tadinya dilewati (anomali 'bayar_ganda' terbuka)
        -- dijalankan fulfillment-nya SEKARANG, supaya siswa tidak kehilangan akses. Dilewati: payment yang punya permintaan refund aktif
        -- (diajukan/disetujui) dan yang sudah refunded/belum lunas. Anomali ditutup hanya bila TIDAK ada subtes yang masih dilewati.
        FOR v_lain IN
            SELECT q.id FROM payments q
            WHERE q.user_id = v_req.user_id AND q.id <> v_pid AND q.item_type::text = 'paket_latihan' AND q.status::text = 'berhasil'
              AND EXISTS (SELECT 1 FROM pembayaran_anomali a
                          WHERE a.payment_id = q.id AND a.jenis = 'bayar_ganda' AND a.selesai_pada IS NULL)
              AND NOT EXISTS (SELECT 1 FROM permintaan_refund x
                              WHERE x.payment_id = q.id AND x.status IN ('diajukan', 'disetujui'))
            ORDER BY q.tanggal_lunas NULLS LAST, q.id
        LOOP
            v_r := latihan_fulfill_pembayaran(v_lain);
            IF v_r->>'status' = 'ok' AND coalesce((v_r->>'dilewati')::int, 1) = 0
               AND coalesce((v_r->>'diberikan')::int, 0) + coalesce((v_r->>'sudah_ada')::int, 0) > 0 THEN
                UPDATE pembayaran_anomali a
                SET selesai_pada = clock_timestamp(), selesai_oleh = NULL,
                    catatan_selesai = 'Ditutup otomatis oleh sistem: akses diberikan setelah pembayaran lain di-refund.'
                WHERE a.payment_id = v_lain AND a.jenis = 'bayar_ganda' AND a.selesai_pada IS NULL;
                v_hidup := v_hidup || to_jsonb(v_lain);
            END IF;
        END LOOP;
    END IF;

    UPDATE permintaan_refund
    SET status = 'disetujui', jenis_refund = p_jenis, jumlah_dana = round(p_jumlah_dana, 2), alasan_admin = v_cat,
        eksekusi_manual_diperlukan = (v_req.item_type = 'kelas'), diputuskan_oleh = p_oleh, diputuskan_pada = clock_timestamp()
    WHERE id = p_permintaan_id;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (p_oleh, 'refund_disetujui', jsonb_build_object('user_id', v_req.user_id, 'payment_id', v_pid,
            'permintaan_id', p_permintaan_id, 'item_type', v_req.item_type, 'jenis_refund', p_jenis, 'jumlah_dana', round(p_jumlah_dana, 2),
            'akses_dicabut', to_jsonb(coalesce(v_dicabut, ARRAY[]::UUID[])), 'payment_dihidupkan_ulang', v_hidup, 'alasan', v_cat));
    RETURN jsonb_build_object('status', 'ok', 'hasil', 'disetujui', 'permintaan_id', p_permintaan_id,
                              'akses_dicabut', cardinality(coalesce(v_dicabut, ARRAY[]::UUID[])), 'payment_dihidupkan_ulang', v_hidup,
                              'eksekusi_manual_diperlukan', v_req.item_type = 'kelas');
END $$;

CREATE OR REPLACE FUNCTION refund_tandai_selesai(p_permintaan_id UUID, p_oleh UUID, p_catatan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pid UUID;
    v_req permintaan_refund;
    v_cat TEXT;
BEGIN
    IF NOT latihan_admin_sah(p_oleh) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    SELECT r.payment_id INTO v_pid FROM permintaan_refund r WHERE r.id = p_permintaan_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('refund:' || v_pid::text, 0));
    SELECT * INTO v_req FROM permintaan_refund WHERE id = p_permintaan_id FOR UPDATE;
    IF v_req.status = 'selesai' THEN
        RETURN jsonb_build_object('status', 'sudah_selesai');
    END IF;
    IF v_req.status <> 'disetujui' THEN
        RETURN jsonb_build_object('status', 'belum_disetujui', 'status_permintaan', v_req.status);
    END IF;
    v_cat := nullif(left(btrim(coalesce(p_catatan, '')), 500), '');
    UPDATE permintaan_refund
    SET status = 'selesai', transfer_selesai_pada = clock_timestamp(), transfer_catatan = v_cat
    WHERE id = p_permintaan_id;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (p_oleh, 'refund_selesai', jsonb_build_object('user_id', v_req.user_id, 'payment_id', v_pid,
            'permintaan_id', p_permintaan_id, 'item_type', v_req.item_type, 'jumlah_dana', v_req.jumlah_dana, 'alasan', v_cat));
    RETURN jsonb_build_object('status', 'ok', 'permintaan_id', p_permintaan_id);
END $$;

-- ---------------------------------------------------------------- 6. pemeriksaan "produk pernah dipakai" (paket_latihan + 'lainnya' lama)
-- Sama dengan versi db/add_latihan_3a.sql; satu-satunya perubahan: pembayaran 'paket_latihan' ikut dihitung (selain 'lainnya' lama).
CREATE OR REPLACE FUNCTION latihan_hapus_produk(p_admin_id UUID, p_produk_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama paket_latihan_produk;
    v_baru paket_latihan_produk;
    v_ids UUID[];
    v_dipakai BOOLEAN;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_produk_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('paket_latihan_harga', 0));
    BEGIN
        SELECT * INTO v_lama FROM paket_latihan_produk WHERE id = p_produk_id AND diarsipkan_pada IS NULL FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('status', 'tidak_ditemukan');
        END IF;
        v_ids := ARRAY(SELECT l.subtes_id FROM paket_latihan_produk_subtes l WHERE l.produk_id = p_produk_id ORDER BY l.subtes_id);
        v_dipakai := EXISTS (SELECT 1 FROM latihan_akses a WHERE a.produk_id = p_produk_id)
                  OR EXISTS (SELECT 1 FROM payments y WHERE y.item_type::text IN ('paket_latihan', 'lainnya') AND y.item_id = p_produk_id)
                  OR EXISTS (SELECT 1 FROM log_paket_latihan g
                             WHERE g.aksi NOT IN ('simpan_produk', 'hapus_produk', 'arsip_produk')
                               AND (g.nilai_baru->>'produk_id' = p_produk_id::text OR g.nilai_lama->>'produk_id' = p_produk_id::text));
        IF v_dipakai THEN
            UPDATE paket_latihan_produk SET aktif = false, diarsipkan_pada = clock_timestamp(), diubah_pada = clock_timestamp()
            WHERE id = p_produk_id RETURNING * INTO v_baru;
            INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
            VALUES (p_admin_id, 'arsip_produk', to_jsonb(v_lama) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)),
                    to_jsonb(v_baru) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)));
        ELSE
            DELETE FROM paket_latihan_produk WHERE id = p_produk_id;
            INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama)
            VALUES (p_admin_id, 'hapus_produk', to_jsonb(v_lama) || jsonb_build_object('subtes_ids', to_jsonb(v_ids)));
        END IF;
    END;
    RETURN jsonb_build_object('status', 'ok', 'hasil', CASE WHEN v_dipakai THEN 'diarsipkan' ELSE 'dihapus' END);
END $$;

-- ---------------------------------------------------------------- 7. beli ulang kelas setelah refund
CREATE OR REPLACE FUNCTION enrollment_aktifkan_ulang(p_user_id UUID, p_kelas_id UUID, p_payment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_e enrollments;
    v_lunas TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL OR p_kelas_id IS NULL OR p_payment_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:akses:' || p_user_id::text, 0));
    SELECT p.tanggal_lunas INTO v_lunas FROM payments p
    WHERE p.id = p_payment_id AND p.user_id = p_user_id AND p.item_type::text = 'kelas' AND p.item_id = p_kelas_id
      AND p.status::text = 'berhasil';
    IF NOT FOUND OR v_lunas IS NULL THEN
        RETURN jsonb_build_object('status', 'tidak_perlu');
    END IF;
    SELECT * INTO v_e FROM enrollments WHERE user_id = p_user_id AND kelas_id = p_kelas_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_perlu');
    END IF;
    -- Hanya pendaftaran yang keluar karena refund, dan hanya untuk pembayaran yang lunas SESUDAH keluar/pendaftarannya.
    IF v_e.alasan_keluar IS DISTINCT FROM 'refund' OR v_lunas <= coalesce(v_e.tanggal_keluar, v_e.tanggal_daftar) THEN
        RETURN jsonb_build_object('status', 'tidak_perlu');
    END IF;
    UPDATE enrollments
    SET tanggal_daftar_awal = coalesce(tanggal_daftar_awal, tanggal_daftar), tanggal_daftar = clock_timestamp(),
        alasan_keluar = NULL, tanggal_keluar = NULL
    WHERE id = v_e.id;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
    VALUES (NULL, 'enrollment_aktif_ulang',
            jsonb_build_object('user_id', p_user_id, 'enrollment_id', v_e.id, 'tanggal_daftar', v_e.tanggal_daftar,
                               'tanggal_keluar', v_e.tanggal_keluar, 'alasan_keluar', v_e.alasan_keluar),
            jsonb_build_object('user_id', p_user_id, 'enrollment_id', v_e.id, 'payment_id', p_payment_id));
    RETURN jsonb_build_object('status', 'ok', 'enrollment_id', v_e.id);
END $$;

-- Tiga fungsi bonus di bawah SAMA dengan versi sebelumnya, kecuali tanggal daftar yang dipakai = coalesce(tanggal_daftar_awal, tanggal_daftar).
CREATE OR REPLACE FUNCTION latihan_sambungan(p_user_id UUID)
RETURNS TABLE (lama UUID, baru UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT l.id, b.id
    FROM enrollments l
    JOIN enrollments b ON b.user_id = l.user_id AND b.id <> l.id AND coalesce(b.tanggal_daftar_awal, b.tanggal_daftar) >= coalesce(l.tanggal_daftar_awal, l.tanggal_daftar)
    WHERE l.user_id = p_user_id
      AND l.alasan_keluar IN ('pindah_kelas', 'pindah_mode') AND l.tanggal_keluar IS NOT NULL
      AND coalesce(b.tanggal_daftar_awal, b.tanggal_daftar) <= l.tanggal_keluar + make_interval(days => latihan_bonus_hari());
$$;

CREATE OR REPLACE FUNCTION latihan_akhir_bonus(p_enrollment_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH milik AS (
        SELECT e.id, coalesce(e.tanggal_daftar_awal, e.tanggal_daftar) AS tanggal_daftar, e.tanggal_keluar, e.status_pembayaran,
               coalesce(e.jumlah_sesi_total, k.jumlah_sesi) AS total,
               latihan_enrollment_direfund(e.id) AS direfund
        FROM enrollments e
        JOIN kelas k ON k.id = e.kelas_id
        WHERE e.user_id = (SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)
    ), sambungan AS (
        SELECT s.lama, s.baru FROM latihan_sambungan((SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)) s
    ), rangkaian AS (
        SELECT r.enrollment_id AS id FROM latihan_rangkaian(p_enrollment_id) r
    ), anggota AS (
        SELECT m.* FROM milik m JOIN rangkaian r ON r.id = m.id
    ), seri AS (
        SELECT min(a.tanggal_daftar) AS mulai,
               bool_or(a.total >= latihan_ambang_sesi()) AS layak,
               bool_or(a.direfund) AS direfund
        FROM anggota a
    ), dasar AS (
        SELECT CASE
                   WHEN m.tanggal_keluar IS NOT NULL THEN m.tanggal_keluar + make_interval(days => latihan_bonus_hari())
                   WHEN t.terlaksana >= m.total THEN
                       (coalesce(t.terakhir, (m.tanggal_daftar AT TIME ZONE 'Asia/Jakarta')::date) + latihan_bonus_hari() + 1)
                           ::timestamp AT TIME ZONE 'Asia/Jakarta'
               END AS akhir
        FROM anggota m
        CROSS JOIN LATERAL (
            SELECT count(*) AS terlaksana,
                   max(coalesce(x.tanggal_dilaksanakan, (x.dikonfirmasi_mentor_pada AT TIME ZONE 'Asia/Jakarta')::date)) AS terakhir
            FROM sesi_kelas x
            WHERE x.enrollment_id = m.id AND x.dikonfirmasi_mentor AND x.status_siswa <> 'disangkal'
        ) t
        WHERE m.status_pembayaran = 'lunas'
          AND NOT EXISTS (SELECT 1 FROM sambungan n JOIN milik b ON b.id = n.baru
                          WHERE n.lama = m.id AND b.status_pembayaran = 'lunas')
    )
    SELECT CASE
               WHEN s.mulai IS NULL OR NOT s.layak OR s.direfund OR NOT EXISTS (SELECT 1 FROM dasar) THEN '-infinity'::timestamptz
               WHEN EXISTS (SELECT 1 FROM dasar d WHERE d.akhir IS NULL) THEN
                   CASE WHEN b.pada > clock_timestamp() THEN NULL ELSE b.pada END
               ELSE least((SELECT max(d.akhir) FROM dasar d), b.pada)
           END
    FROM seri s
    CROSS JOIN LATERAL (SELECT s.mulai + make_interval(days => latihan_bonus_maks_hari()) AS pada) b;
$$;

CREATE OR REPLACE FUNCTION latihan_akhir_bonus_asli(p_enrollment_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH milik AS (
        SELECT e.id, coalesce(e.tanggal_daftar_awal, e.tanggal_daftar) AS tanggal_daftar, e.tanggal_keluar, e.status_pembayaran,
               coalesce(e.jumlah_sesi_total, k.jumlah_sesi) AS total,
               latihan_enrollment_direfund(e.id) AS direfund
        FROM enrollments e
        JOIN kelas k ON k.id = e.kelas_id
        WHERE e.user_id = (SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)
    ), sambungan AS (
        SELECT s.lama, s.baru FROM latihan_sambungan((SELECT x.user_id FROM enrollments x WHERE x.id = p_enrollment_id)) s
    ), rangkaian AS (
        SELECT r.enrollment_id AS id FROM latihan_rangkaian(p_enrollment_id) r
    ), anggota AS (
        SELECT m.* FROM milik m JOIN rangkaian r ON r.id = m.id
    ), seri AS (
        SELECT min(a.tanggal_daftar) AS mulai,
               bool_or(a.total >= latihan_ambang_sesi()) AS layak
        FROM anggota a
    ), dasar AS (
        SELECT CASE
                   -- Keluar karena REFUND: tanggal_keluar TIDAK dipakai (refund tidak memperpendek masa); diperlakukan seperti
                   -- pendaftaran yang masih berjalan, jadi jendelanya sampai sekarang / batas keras (sama dengan jalur
                   -- payments.refunded dan alasan refund tanpa tanggal).
                   WHEN m.direfund THEN NULL
                   WHEN m.tanggal_keluar IS NOT NULL THEN m.tanggal_keluar + make_interval(days => latihan_bonus_hari())
                   WHEN t.terlaksana >= m.total THEN
                       (coalesce(t.terakhir, (m.tanggal_daftar AT TIME ZONE 'Asia/Jakarta')::date) + latihan_bonus_hari() + 1)
                           ::timestamp AT TIME ZONE 'Asia/Jakarta'
               END AS akhir
        FROM anggota m
        CROSS JOIN LATERAL (
            SELECT count(*) AS terlaksana,
                   max(coalesce(x.tanggal_dilaksanakan, (x.dikonfirmasi_mentor_pada AT TIME ZONE 'Asia/Jakarta')::date)) AS terakhir
            FROM sesi_kelas x
            WHERE x.enrollment_id = m.id AND x.dikonfirmasi_mentor AND x.status_siswa <> 'disangkal'
        ) t
        WHERE m.status_pembayaran = 'lunas'
          AND NOT EXISTS (SELECT 1 FROM sambungan n JOIN milik b ON b.id = n.baru
                          WHERE n.lama = m.id AND b.status_pembayaran = 'lunas')
    )
    SELECT CASE
               WHEN s.mulai IS NULL OR NOT s.layak OR NOT EXISTS (SELECT 1 FROM dasar) THEN '-infinity'::timestamptz
               WHEN EXISTS (SELECT 1 FROM dasar d WHERE d.akhir IS NULL) THEN
                   CASE WHEN b.pada > clock_timestamp() THEN NULL ELSE b.pada END
               ELSE least((SELECT max(d.akhir) FROM dasar d), b.pada)
           END
    FROM seri s
    CROSS JOIN LATERAL (SELECT s.mulai + make_interval(days => latihan_bonus_maks_hari()) AS pada) b;
$$;

-- ---------------------------------------------------------------- 8. privasi akun
-- Sama dengan versi db/add_latihan_3a.sql + satu langkah: refund dan catatan anomali milik akun itu dibersihkan.
CREATE OR REPLACE FUNCTION latihan_anonimkan_akun(p_user_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_anon UUID[];
    v_a UUID;
    v_sesi INT;
    v_sisa INT;
BEGIN
    IF p_user_id IS NULL THEN
        RETURN 0;
    END IF;

    SELECT coalesce(array_agg(DISTINCT s.asal_anon_id ORDER BY s.asal_anon_id), ARRAY[]::UUID[]) INTO v_anon
    FROM latihan_sesi s
    WHERE s.pemilik_tipe = 'siswa' AND s.pemilik_id = p_user_id AND s.asal_anon_id IS NOT NULL;

    FOREACH v_a IN ARRAY v_anon LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended('latihan:anon:' || v_a::text, 0));
    END LOOP;
    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:siswa:' || p_user_id::text, 0));

    -- Baca ulang sesudah kunci: klaim yang selesai selagi menunggu ikut terhitung.
    SELECT coalesce(array_agg(DISTINCT s.asal_anon_id ORDER BY s.asal_anon_id), ARRAY[]::UUID[]) INTO v_anon
    FROM latihan_sesi s
    WHERE s.pemilik_tipe = 'siswa' AND s.pemilik_id = p_user_id AND s.asal_anon_id IS NOT NULL;

    -- Sisa sesi anonim dari browser yang pernah diklaim (harus lebih dulu: asal_anon_id masih terisi).
    UPDATE latihan_sesi
    SET pemilik_tipe = 'dihapus', pemilik_id = gen_random_uuid(), asal_anon_id = NULL
    WHERE pemilik_tipe = 'anon' AND pemilik_id = ANY (v_anon);
    GET DIAGNOSTICS v_sisa = ROW_COUNT;

    -- Sesi milik akun. gen_random_uuid() dievaluasi per baris.
    UPDATE latihan_sesi
    SET pemilik_tipe = 'dihapus', pemilik_id = gen_random_uuid(), asal_anon_id = NULL
    WHERE pemilik_tipe = 'siswa' AND pemilik_id = p_user_id;
    GET DIAGNOSTICS v_sesi = ROW_COUNT;

    -- Penghitung batas laju yang kuncinya memuat id akun / id anonim yang diklaim.
    DELETE FROM latihan_laju l
    WHERE l.kunci LIKE 'latihan-%:siswa:' || p_user_id::text
       OR l.kunci IN ('ganti-password:akun:' || p_user_id::text, 'buat-password:akun:' || p_user_id::text)
       OR EXISTS (SELECT 1 FROM unnest(v_anon) AS a(id) WHERE l.kunci LIKE 'latihan-%:anon:' || a.id::text);

    -- Log Paket Latihan (beri_akses / cabut_akses / bonus_kelas) memuat user_id dan teks alasan Admin di JSON-nya.
    UPDATE log_paket_latihan g
    SET nilai_lama = latihan_log_anonim(g.nilai_lama, p_user_id),
        nilai_baru = latihan_log_anonim(g.nilai_baru, p_user_id)
    WHERE g.nilai_lama->>'user_id' = p_user_id::text OR g.nilai_baru->>'user_id' = p_user_id::text
       OR g.nilai_lama->>'dibuat_oleh' = p_user_id::text OR g.nilai_baru->>'dibuat_oleh' = p_user_id::text;

    -- Permintaan refund: alasan siswa dan catatan Admin (teks bebas) milik akun ini.
    UPDATE permintaan_refund r
    SET alasan_siswa = '[dianonimkan]',
        alasan_admin = CASE WHEN r.alasan_admin IS NULL THEN NULL ELSE '[dianonimkan]' END,
        transfer_catatan = CASE WHEN r.transfer_catatan IS NULL THEN NULL ELSE '[dianonimkan]' END
    WHERE r.user_id = p_user_id;
    UPDATE pembayaran_anomali a
    SET catatan_selesai = '[dianonimkan]'
    WHERE a.catatan_selesai IS NOT NULL AND a.payment_id IN (SELECT p.id FROM payments p WHERE p.user_id = p_user_id);

    RETURN v_sesi + v_sisa;
END $$;

-- ---------------------------------------------------------------- hak eksekusi (hanya service_role)
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'catat_pembayaran_anomali', 'pembayaran_anomali_selesai', 'tutup_anomali_otomatis', 'pakai_kode_promo', 'latihan_promo_berlaku',
            'latihan_fulfill_pembayaran', 'refund_ajukan', 'refund_putuskan', 'refund_tandai_selesai',
            'latihan_hapus_produk', 'enrollment_aktifkan_ulang', 'latihan_sambungan', 'latihan_akhir_bonus',
            'latihan_akhir_bonus_asli', 'latihan_anonimkan_akun')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- ============================== PR 3b-2 Paket Latihan (db/add_latihan_3b2.sql) ==============================
-- ---------------------------------------------------------------- 1. kolom dan pengaturan
ALTER TABLE pengaturan_latihan ADD COLUMN IF NOT EXISTS harga_bayar_minimum INT NOT NULL DEFAULT 10000;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_harga_bayar_minimum_check;
ALTER TABLE pengaturan_latihan ADD CONSTRAINT pengaturan_latihan_harga_bayar_minimum_check CHECK (harga_bayar_minimum BETWEEN 1 AND 10000000);
ALTER TABLE pengaturan_latihan ADD COLUMN IF NOT EXISTS ambang_metode_murah INT NOT NULL DEFAULT 50000;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_ambang_metode_murah_check;
ALTER TABLE pengaturan_latihan ADD CONSTRAINT pengaturan_latihan_ambang_metode_murah_check CHECK (ambang_metode_murah BETWEEN 0 AND 100000000);
ALTER TABLE pengaturan_latihan ADD COLUMN IF NOT EXISTS batasi_metode_murah BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE pengaturan_latihan ADD COLUMN IF NOT EXISTS maks_tagihan_menunggu INT NOT NULL DEFAULT 3;
ALTER TABLE pengaturan_latihan DROP CONSTRAINT IF EXISTS pengaturan_latihan_maks_tagihan_menunggu_check;
ALTER TABLE pengaturan_latihan ADD CONSTRAINT pengaturan_latihan_maks_tagihan_menunggu_check CHECK (maks_tagihan_menunggu BETWEEN 1 AND 20);
COMMENT ON COLUMN pengaturan_latihan.harga_bayar_minimum IS 'Harga akhir Paket Latihan (setelah diskon) tidak boleh di bawah ini (rupiah).';
COMMENT ON COLUMN pengaturan_latihan.ambang_metode_murah IS 'Tagihan di bawah ini dibatasi ke QRIS + e-wallet bila batasi_metode_murah = true.';
COMMENT ON COLUMN pengaturan_latihan.batasi_metode_murah IS 'Bawaan false: aktifkan hanya setelah pembelian kecil sungguhan terbukti di Mayar.';
COMMENT ON COLUMN pengaturan_latihan.maks_tagihan_menunggu IS 'Jumlah maksimum tagihan Paket Latihan berstatus menunggu (belum kedaluwarsa) per siswa.';
INSERT INTO pengaturan_latihan (satu) VALUES (true) ON CONFLICT (satu) DO NOTHING;

ALTER TABLE payments ADD COLUMN IF NOT EXISTS tautan_bayar TEXT;
COMMENT ON COLUMN payments.tautan_bayar IS 'Paket Latihan: tautan halaman bayar gateway, disimpan supaya tagihan menunggu bisa dilanjutkan tanpa membuat tagihan ganda. NULL untuk kelas.';

-- ---------------------------------------------------------------- 2. harga + promo (satu perhitungan)
-- Status: ok | produk_tidak_ditemukan | harga_belum_diisi | kode_tidak_valid | kode_tidak_aktif | kode_belum_berlaku | kode_kedaluwarsa |
-- kode_kuota_habis | kode_tidak_berlaku_paket | harga_di_bawah_minimum. Selalu memuat harga_sebelum_diskon bila produk ada.
CREATE OR REPLACE FUNCTION latihan_hitung_harga(p_produk_id UUID, p_kode_promo TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_produk paket_latihan_produk;
    v_harga INT;
    v_kode TEXT := upper(btrim(coalesce(p_kode_promo, '')));
    v_promo kode_promo;
    v_hari DATE := (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date;
    v_diskon INT := 0;
    v_akhir INT;
    v_min INT;
BEGIN
    SELECT * INTO v_produk FROM paket_latihan_produk WHERE id = p_produk_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'produk_tidak_ditemukan');
    END IF;
    IF v_produk.harga_normal IS NULL THEN
        RETURN jsonb_build_object('status', 'harga_belum_diisi');
    END IF;
    -- Hanya produk yang sedang dijual (aktif, tidak diarsipkan, dalam jendela jual): produk lain diperlakukan seperti tidak ada,
    -- supaya pratinjau tidak membocorkan harga produk yang belum/tidak dijual.
    IF NOT EXISTS (SELECT 1 FROM latihan_produk_dijual() d WHERE d.produk_id = v_produk.id) THEN
        RETURN jsonb_build_object('status', 'produk_tidak_ditemukan');
    END IF;
    v_harga := coalesce(v_produk.harga_diskon, v_produk.harga_normal);
    v_min := coalesce((SELECT g.harga_bayar_minimum FROM pengaturan_latihan g LIMIT 1), 10000);

    IF v_kode <> '' THEN
        SELECT * INTO v_promo FROM kode_promo WHERE kode = v_kode;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('status', 'kode_tidak_valid', 'harga_sebelum_diskon', v_harga);
        END IF;
        IF v_promo.status::text <> 'aktif' THEN
            RETURN jsonb_build_object('status', 'kode_tidak_aktif', 'harga_sebelum_diskon', v_harga);
        END IF;
        IF v_promo.tanggal_mulai IS NOT NULL AND v_hari < v_promo.tanggal_mulai THEN
            RETURN jsonb_build_object('status', 'kode_belum_berlaku', 'harga_sebelum_diskon', v_harga);
        END IF;
        IF v_promo.tanggal_selesai IS NOT NULL AND v_hari > v_promo.tanggal_selesai THEN
            RETURN jsonb_build_object('status', 'kode_kedaluwarsa', 'harga_sebelum_diskon', v_harga);
        END IF;
        IF v_promo.kuota_pemakaian IS NOT NULL AND v_promo.jumlah_terpakai >= v_promo.kuota_pemakaian THEN
            RETURN jsonb_build_object('status', 'kode_kuota_habis', 'harga_sebelum_diskon', v_harga);
        END IF;
        IF NOT latihan_promo_berlaku(v_promo.id, p_produk_id) THEN
            RETURN jsonb_build_object('status', 'kode_tidak_berlaku_paket', 'harga_sebelum_diskon', v_harga);
        END IF;
        v_diskon := least(round(CASE WHEN v_promo.tipe_diskon::text = 'persen' THEN v_harga * v_promo.nilai_diskon / 100
                                     ELSE v_promo.nilai_diskon END)::int, v_harga);
    END IF;

    v_akhir := v_harga - v_diskon;
    IF v_akhir < v_min THEN
        RETURN jsonb_build_object('status', 'harga_di_bawah_minimum', 'harga_sebelum_diskon', v_harga, 'diskon', v_diskon,
                                  'harga_akhir', v_akhir, 'harga_minimum', v_min);
    END IF;
    RETURN jsonb_build_object('status', 'ok', 'harga_sebelum_diskon', v_harga, 'diskon', v_diskon, 'harga_akhir', v_akhir,
                              'kode_promo_id', v_promo.id, 'kode', nullif(v_promo.kode, ''));
END $$;

-- ---------------------------------------------------------------- 3a. sudah punya (satu logika: tagihan DAN katalog)
-- true = akses bayar tanpa batas yang masih berhasil sudah mencakup SELURUH isi produk (logika sama dengan fulfillment: sumber 'bayar',
-- tanpa batas waktu, tidak dicabut, pembayaran berhasil, tingkat sama, subtes sama atau 'semua'). Bonus kelas dan akses Admin
-- (berbatas) tidak dihitung. Produk tidak ada / isi rusak = false.
CREATE OR REPLACE FUNCTION latihan_sudah_punya(p_user_id UUID, p_produk_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_produk paket_latihan_produk;
    v_targets UUID[];
BEGIN
    SELECT * INTO v_produk FROM paket_latihan_produk WHERE id = p_produk_id;
    IF NOT FOUND OR p_user_id IS NULL THEN
        RETURN false;
    END IF;
    IF v_produk.cakupan = 'semua' THEN
        RETURN EXISTS (SELECT 1 FROM latihan_akses a JOIN payments q ON q.id = a.payment_id
                       WHERE a.user_id = p_user_id AND a.sumber = 'bayar' AND a.berakhir_pada IS NULL AND a.dicabut_pada IS NULL
                         AND q.status::text = 'berhasil' AND q.user_id = a.user_id AND a.tingkat = v_produk.tingkat AND a.subtes_id IS NULL);
    END IF;
    IF v_produk.cakupan = 'subtes' THEN
        v_targets := ARRAY[v_produk.subtes_id];
    ELSE
        v_targets := ARRAY(SELECT x.subtes_id FROM paket_latihan_produk_subtes x WHERE x.produk_id = v_produk.id);
    END IF;
    IF cardinality(v_targets) = 0 THEN
        RETURN false;
    END IF;
    RETURN NOT EXISTS (
        SELECT 1 FROM unnest(v_targets) AS t
        WHERE NOT EXISTS (SELECT 1 FROM latihan_akses a JOIN payments q ON q.id = a.payment_id
                          WHERE a.user_id = p_user_id AND a.sumber = 'bayar' AND a.berakhir_pada IS NULL AND a.dicabut_pada IS NULL
                            AND q.status::text = 'berhasil' AND q.user_id = a.user_id AND a.tingkat = v_produk.tingkat
                            AND (a.subtes_id IS NULL OR a.subtes_id = t)));
END $$;

-- Produk yang masih dijual dan sudah dimiliki siswa (untuk lencana "Sudah kamu miliki" di katalog).
CREATE OR REPLACE FUNCTION latihan_produk_dimiliki(p_user_id UUID)
RETURNS TABLE (produk_id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT p.id FROM paket_latihan_produk p
    WHERE p.aktif AND p.diarsipkan_pada IS NULL AND latihan_sudah_punya(p_user_id, p.id);
$$;

-- ---------------------------------------------------------------- 3. siapkan tagihan
-- ok memuat metode_dibatasi + batasi_metode_murah + ambang_metode_murah (route memutuskan whitelist metode dari angka ini).
-- Status: ok | input_tidak_valid | akun_tidak_ditemukan | penjualan_nonaktif | produk_tidak_ditemukan | produk_tidak_aktif | harga_belum_diisi |
-- di_luar_jendela_jual | produk_tidak_valid | sudah_punya | tagihan_menunggu | terlalu_banyak_tagihan | kode_* | harga_di_bawah_minimum.
-- Tanda tangan lama (4 argumen, sebelum persetujuan wajib) dibuang bila ada.
DROP FUNCTION IF EXISTS latihan_siapkan_tagihan(uuid, uuid, text, boolean);
CREATE OR REPLACE FUNCTION latihan_siapkan_tagihan(p_user_id UUID, p_produk_id UUID, p_kode_promo TEXT, p_admin_uji BOOLEAN, p_persetujuan_versi TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_produk paket_latihan_produk;
    v_aktif BOOLEAN;
    v_uji BOOLEAN := false;
    v_targets UUID[];
    v_h JSONB;
    v_lama payments;
    v_maks INT;
    v_menunggu INT;
    v_pay payments;
    v_order TEXT;
    v_nama_isi TEXT[];
    v_batasi BOOLEAN;
    v_bendera BOOLEAN;
    v_ambang INT;
    v_akhir INT;
    v_kode_in TEXT := upper(btrim(coalesce(p_kode_promo, '')));
    v_kode_lama TEXT;
BEGIN
    IF p_user_id IS NULL OR p_produk_id IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id) THEN
        RETURN jsonb_build_object('status', 'akun_tidak_ditemukan');
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('latihan:tagihan:' || p_user_id::text, 0));

    SELECT coalesce((SELECT g.penjualan_aktif FROM pengaturan_latihan g LIMIT 1), false) INTO v_aktif;
    IF NOT v_aktif THEN
        -- Bendera parameter saja tidak cukup: peran admin dicek di sini.
        IF coalesce(p_admin_uji, false) AND latihan_admin_sah(p_user_id) THEN
            v_uji := true;
        ELSE
            RETURN jsonb_build_object('status', 'penjualan_nonaktif');
        END IF;
    END IF;

    -- Persetujuan produk digital wajib (versi teks dicatat di snapshot bersama waktu server). Tanpa itu tidak ada tagihan.
    IF p_persetujuan_versi IS NULL OR btrim(p_persetujuan_versi) = '' OR length(p_persetujuan_versi) > 40 THEN
        RETURN jsonb_build_object('status', 'persetujuan_diperlukan');
    END IF;

    SELECT * INTO v_produk FROM paket_latihan_produk WHERE id = p_produk_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'produk_tidak_ditemukan');
    END IF;
    IF v_produk.diarsipkan_pada IS NOT NULL OR NOT v_produk.aktif THEN
        RETURN jsonb_build_object('status', 'produk_tidak_aktif');
    END IF;
    IF v_produk.harga_normal IS NULL THEN
        RETURN jsonb_build_object('status', 'harga_belum_diisi');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM latihan_produk_dijual() d WHERE d.produk_id = v_produk.id) THEN
        RETURN jsonb_build_object('status', 'di_luar_jendela_jual');
    END IF;

    -- Isi produk: sama dengan yang diharapkan fulfillment (subtes 1, pilihan 2..6, semua tanpa daftar).
    IF v_produk.cakupan = 'subtes' THEN
        v_targets := ARRAY[v_produk.subtes_id];
    ELSIF v_produk.cakupan = 'pilihan' THEN
        v_targets := ARRAY(SELECT x.subtes_id FROM paket_latihan_produk_subtes x WHERE x.produk_id = v_produk.id ORDER BY x.subtes_id);
        IF cardinality(v_targets) NOT BETWEEN 2 AND 6 THEN
            RETURN jsonb_build_object('status', 'produk_tidak_valid');
        END IF;
    ELSE
        v_targets := ARRAY[]::UUID[];
    END IF;

    -- Tagihan yatim (route berhenti sebelum Mayar membalas): gagalkan, supaya tidak menghalangi pembelian ini.
    WITH yatim AS (
        UPDATE payments SET status = 'gagal'
        WHERE user_id = p_user_id AND item_type::text = 'paket_latihan' AND status::text = 'menunggu'
          AND gateway_reference IS NULL AND dibuat_pada < clock_timestamp() - interval '2 minutes'
        RETURNING id)
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    SELECT NULL, 'tagihan_yatim_digagalkan', jsonb_build_object('payment_id', y.id, 'user_id', p_user_id) FROM yatim y;

    -- sudah_punya: logika yang sama dengan katalog (latihan_sudah_punya).
    IF latihan_sudah_punya(p_user_id, v_produk.id) THEN
        RETURN jsonb_build_object('status', 'sudah_punya');
    END IF;

    -- Tagihan menunggu (belum kedaluwarsa) untuk produk yang sama: kembalikan yang lama.
    SELECT * INTO v_lama FROM payments
    WHERE user_id = p_user_id AND item_type::text = 'paket_latihan' AND status::text = 'menunggu' AND item_id = v_produk.id
      AND dibuat_pada > clock_timestamp() - interval '24 hours'
    ORDER BY dibuat_pada DESC LIMIT 1;
    IF FOUND THEN
        -- kode_diabaikan: siswa mengirim kode, tetapi tagihan lama dibuat tanpa kode itu (harga lama tetap berlaku).
        v_kode_lama := (SELECT k.kode FROM kode_promo k WHERE k.id = v_lama.kode_promo_id);
        RETURN jsonb_build_object('status', 'tagihan_menunggu', 'payment_id', v_lama.id, 'order_id', v_lama.order_id,
                                  'jumlah', v_lama.jumlah::int, 'tautan_bayar', v_lama.tautan_bayar,
                                  'kode_diabaikan', (v_kode_in <> '' AND v_kode_in IS DISTINCT FROM upper(coalesce(v_kode_lama, ''))));
    END IF;

    v_maks := coalesce((SELECT g.maks_tagihan_menunggu FROM pengaturan_latihan g LIMIT 1), 3);
    SELECT count(*) INTO v_menunggu FROM payments
    WHERE user_id = p_user_id AND item_type::text = 'paket_latihan' AND status::text = 'menunggu'
      AND dibuat_pada > clock_timestamp() - interval '24 hours';
    IF v_menunggu >= v_maks THEN
        RETURN jsonb_build_object('status', 'terlalu_banyak_tagihan', 'maksimum', v_maks);
    END IF;

    v_h := latihan_hitung_harga(v_produk.id, p_kode_promo);
    IF v_h->>'status' <> 'ok' THEN
        RETURN v_h;
    END IF;
    v_akhir := (v_h->>'harga_akhir')::int;

    v_order := 'DMT-' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text || '-'
               || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, kode_promo_id, order_id, item_snapshot)
    VALUES (p_user_id, 'paket_latihan', v_produk.id, (v_h->>'harga_sebelum_diskon')::int, v_akhir, 'menunggu',
            nullif(v_h->>'kode_promo_id', '')::uuid, v_order,
            jsonb_build_object('versi', 1, 'produk_id', v_produk.id, 'nama_paket', v_produk.nama, 'cakupan', v_produk.cakupan,
                               'tingkat', v_produk.tingkat, 'subtes_ids', to_jsonb(v_targets),
                               'kode_promo_id', nullif(v_h->>'kode_promo_id', '')::uuid,
                               'harga_sebelum_diskon', (v_h->>'harga_sebelum_diskon')::int, 'harga_akhir', v_akhir,
                               'persetujuan', jsonb_build_object('versi', btrim(p_persetujuan_versi), 'waktu', to_jsonb(clock_timestamp())))
                || CASE WHEN v_uji THEN jsonb_build_object('uji_admin', true) ELSE '{}'::jsonb END)
    RETURNING * INTO v_pay;
    IF v_uji THEN
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
        VALUES (p_user_id, 'tagihan_uji_admin', jsonb_build_object('payment_id', v_pay.id, 'produk_id', v_produk.id, 'jumlah', v_akhir));
    END IF;

    v_nama_isi := ARRAY(SELECT s.nama FROM subtes s WHERE s.id = ANY (v_targets) ORDER BY s.nama);
    v_ambang := coalesce((SELECT g.ambang_metode_murah FROM pengaturan_latihan g LIMIT 1), 50000);
    v_bendera := coalesce((SELECT g.batasi_metode_murah FROM pengaturan_latihan g LIMIT 1), false);
    v_batasi := v_bendera AND v_akhir < v_ambang;

    RETURN jsonb_build_object(
        'status', 'ok', 'payment_id', v_pay.id, 'order_id', v_pay.order_id, 'jumlah', v_akhir, 'metode_dibatasi', v_batasi,
        'batasi_metode_murah', v_bendera, 'ambang_metode_murah', v_ambang,
        'ringkasan', jsonb_build_object('nama_paket', v_produk.nama, 'cakupan', v_produk.cakupan, 'tingkat', v_produk.tingkat,
                                        'isi', to_jsonb(v_nama_isi), 'harga_sebelum_diskon', (v_h->>'harga_sebelum_diskon')::int,
                                        'diskon', (v_h->>'diskon')::int, 'harga_akhir', v_akhir, 'kode', v_h->>'kode'));
END $$;

-- ---------------------------------------------------------------- 4. tautan gateway dan gagalkan tagihan
-- Status: ok | sudah_dicatat | tidak_ditemukan | bukan_paket_latihan | tidak_menunggu | input_tidak_valid | referensi_dobel.
CREATE OR REPLACE FUNCTION latihan_catat_tagihan_gateway(p_payment_id UUID, p_gateway_reference TEXT, p_tautan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pay payments;
BEGIN
    IF p_payment_id IS NULL OR p_gateway_reference IS NULL OR btrim(p_gateway_reference) = '' OR p_tautan IS NULL OR btrim(p_tautan) = '' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_pay.item_type::text <> 'paket_latihan' THEN
        RETURN jsonb_build_object('status', 'bukan_paket_latihan');
    END IF;
    IF v_pay.gateway_reference IS NOT DISTINCT FROM p_gateway_reference THEN
        RETURN jsonb_build_object('status', 'sudah_dicatat');
    END IF;
    IF v_pay.status::text <> 'menunggu' OR v_pay.gateway_reference IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'tidak_menunggu');
    END IF;
    BEGIN
        UPDATE payments SET gateway_reference = p_gateway_reference, tautan_bayar = p_tautan WHERE id = p_payment_id;
    EXCEPTION WHEN unique_violation THEN
        RETURN jsonb_build_object('status', 'referensi_dobel');
    END;
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- Status: ok | sudah_gagal | tidak_diubah (berhasil/refunded: tidak disentuh) | tidak_ditemukan | bukan_paket_latihan.
CREATE OR REPLACE FUNCTION latihan_gagalkan_tagihan(p_payment_id UUID, p_alasan TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pay payments;
BEGIN
    IF p_payment_id IS NULL THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'tidak_ditemukan');
    END IF;
    IF v_pay.item_type::text <> 'paket_latihan' THEN
        RETURN jsonb_build_object('status', 'bukan_paket_latihan');
    END IF;
    IF v_pay.status::text = 'gagal' THEN
        RETURN jsonb_build_object('status', 'sudah_gagal');
    END IF;
    IF v_pay.status::text <> 'menunggu' THEN
        RETURN jsonb_build_object('status', 'tidak_diubah', 'status_pembayaran', v_pay.status::text);
    END IF;
    UPDATE payments SET status = 'gagal' WHERE id = p_payment_id;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
    VALUES (NULL, 'tagihan_digagalkan', jsonb_build_object('payment_id', p_payment_id, 'alasan', left(coalesce(p_alasan, ''), 200)));
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- ---------------------------------------------------------------- 5. admin: pengaturan penjualan dan cakupan promo
-- p_data: kunci opsional harga_bayar_minimum (1..10000000), ambang_metode_murah (0..100000000), batasi_metode_murah (boolean),
-- maks_tagihan_menunggu (1..20). Hanya kunci yang ada diubah. Status: ok | tidak_berubah | bukan_admin | input_tidak_valid.
CREATE OR REPLACE FUNCTION latihan_simpan_pengaturan_bayar(p_admin_id UUID, p_data JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_g pengaturan_latihan;
    v_k TEXT;
    v_n NUMERIC;
    v_ubah JSONB := '{}'::jsonb;
    v_lama JSONB := '{}'::jsonb;
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' OR p_data = '{}'::jsonb THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Tidak ada pengaturan yang dikirim.');
    END IF;
    FOR v_k IN SELECT jsonb_object_keys(p_data) LOOP
        IF v_k NOT IN ('harga_bayar_minimum', 'ambang_metode_murah', 'batasi_metode_murah', 'maks_tagihan_menunggu') THEN
            RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Pengaturan tidak dikenal: ' || left(v_k, 40));
        END IF;
    END LOOP;
    IF p_data ? 'batasi_metode_murah' AND jsonb_typeof(p_data->'batasi_metode_murah') <> 'boolean' THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Pembatasan metode harus ya atau tidak.');
    END IF;
    FOREACH v_k IN ARRAY ARRAY['harga_bayar_minimum', 'ambang_metode_murah', 'maks_tagihan_menunggu'] LOOP
        IF p_data ? v_k THEN
            IF jsonb_typeof(p_data->v_k) <> 'number' THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Nilai ' || v_k || ' harus angka.');
            END IF;
            v_n := (p_data->>v_k)::numeric;
            IF v_n <> trunc(v_n)
               OR (v_k = 'harga_bayar_minimum' AND v_n NOT BETWEEN 1 AND 10000000)
               OR (v_k = 'ambang_metode_murah' AND v_n NOT BETWEEN 0 AND 100000000)
               OR (v_k = 'maks_tagihan_menunggu' AND v_n NOT BETWEEN 1 AND 20) THEN
                RETURN jsonb_build_object('status', 'input_tidak_valid', 'pesan', 'Nilai ' || v_k || ' di luar batas yang diizinkan.');
            END IF;
        END IF;
    END LOOP;

    INSERT INTO pengaturan_latihan (satu) VALUES (true) ON CONFLICT (satu) DO NOTHING;
    SELECT * INTO v_g FROM pengaturan_latihan WHERE satu FOR UPDATE;
    IF p_data ? 'harga_bayar_minimum' AND (p_data->>'harga_bayar_minimum')::int <> v_g.harga_bayar_minimum THEN
        v_lama := v_lama || jsonb_build_object('harga_bayar_minimum', v_g.harga_bayar_minimum);
        v_ubah := v_ubah || jsonb_build_object('harga_bayar_minimum', (p_data->>'harga_bayar_minimum')::int);
    END IF;
    IF p_data ? 'ambang_metode_murah' AND (p_data->>'ambang_metode_murah')::int <> v_g.ambang_metode_murah THEN
        v_lama := v_lama || jsonb_build_object('ambang_metode_murah', v_g.ambang_metode_murah);
        v_ubah := v_ubah || jsonb_build_object('ambang_metode_murah', (p_data->>'ambang_metode_murah')::int);
    END IF;
    IF p_data ? 'batasi_metode_murah' AND (p_data->>'batasi_metode_murah')::boolean <> v_g.batasi_metode_murah THEN
        v_lama := v_lama || jsonb_build_object('batasi_metode_murah', v_g.batasi_metode_murah);
        v_ubah := v_ubah || jsonb_build_object('batasi_metode_murah', (p_data->>'batasi_metode_murah')::boolean);
    END IF;
    IF p_data ? 'maks_tagihan_menunggu' AND (p_data->>'maks_tagihan_menunggu')::int <> v_g.maks_tagihan_menunggu THEN
        v_lama := v_lama || jsonb_build_object('maks_tagihan_menunggu', v_g.maks_tagihan_menunggu);
        v_ubah := v_ubah || jsonb_build_object('maks_tagihan_menunggu', (p_data->>'maks_tagihan_menunggu')::int);
    END IF;
    IF v_ubah = '{}'::jsonb THEN
        RETURN jsonb_build_object('status', 'tidak_berubah');
    END IF;
    UPDATE pengaturan_latihan SET
        harga_bayar_minimum = coalesce((v_ubah->>'harga_bayar_minimum')::int, harga_bayar_minimum),
        ambang_metode_murah = coalesce((v_ubah->>'ambang_metode_murah')::int, ambang_metode_murah),
        batasi_metode_murah = coalesce((v_ubah->>'batasi_metode_murah')::boolean, batasi_metode_murah),
        maks_tagihan_menunggu = coalesce((v_ubah->>'maks_tagihan_menunggu')::int, maks_tagihan_menunggu)
    WHERE satu;
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru) VALUES (p_admin_id, 'pengaturan_bayar', v_lama, v_ubah);
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- p_berlaku false: flag dimatikan dan cakupan produk dikosongkan. p_produk_ids kosong/NULL (saat berlaku) = semua paket.
-- Status: ok | tidak_berubah | bukan_admin | kode_tidak_ditemukan | produk_tidak_ditemukan | input_tidak_valid.
CREATE OR REPLACE FUNCTION latihan_atur_promo_paket(p_admin_id UUID, p_kode_promo_id UUID, p_berlaku BOOLEAN, p_produk_ids UUID[])
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lama_berlaku BOOLEAN;
    v_lama_produk UUID[];
    v_baru UUID[];
BEGIN
    IF NOT latihan_admin_sah(p_admin_id) THEN
        RETURN jsonb_build_object('status', 'bukan_admin');
    END IF;
    IF p_kode_promo_id IS NULL OR p_berlaku IS NULL THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    SELECT k.berlaku_paket_latihan INTO v_lama_berlaku FROM kode_promo k WHERE k.id = p_kode_promo_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'kode_tidak_ditemukan');
    END IF;
    v_baru := CASE WHEN p_berlaku THEN ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_produk_ids, ARRAY[]::uuid[])) AS x WHERE x IS NOT NULL ORDER BY x)
                   ELSE ARRAY[]::UUID[] END;
    IF cardinality(v_baru) > 200 THEN
        RETURN jsonb_build_object('status', 'input_tidak_valid');
    END IF;
    IF (SELECT count(*) FROM paket_latihan_produk q WHERE q.id = ANY (v_baru)) <> cardinality(v_baru) THEN
        RETURN jsonb_build_object('status', 'produk_tidak_ditemukan');
    END IF;
    v_lama_produk := ARRAY(SELECT x.produk_id FROM kode_promo_paket_produk x WHERE x.kode_promo_id = p_kode_promo_id ORDER BY x.produk_id);
    IF v_lama_berlaku = p_berlaku AND v_lama_produk = v_baru THEN
        RETURN jsonb_build_object('status', 'tidak_berubah');
    END IF;
    UPDATE kode_promo SET berlaku_paket_latihan = p_berlaku WHERE id = p_kode_promo_id;
    -- Penggantian cakupan oleh Admin: penjaga cakupan (trigger di bawah) tidak boleh mematikan flag selama baris diganti.
    PERFORM set_config('latihan.atur_promo', '1', true);
    DELETE FROM kode_promo_paket_produk WHERE kode_promo_id = p_kode_promo_id;
    INSERT INTO kode_promo_paket_produk (kode_promo_id, produk_id) SELECT p_kode_promo_id, x FROM unnest(v_baru) AS x;
    PERFORM set_config('latihan.atur_promo', '', true);
    INSERT INTO log_paket_latihan (oleh, aksi, nilai_lama, nilai_baru)
    VALUES (p_admin_id, 'promo_paket', jsonb_build_object('kode_promo_id', p_kode_promo_id, 'berlaku', v_lama_berlaku, 'produk_ids', to_jsonb(v_lama_produk)),
            jsonb_build_object('kode_promo_id', p_kode_promo_id, 'berlaku', p_berlaku, 'produk_ids', to_jsonb(v_baru)));
    RETURN jsonb_build_object('status', 'ok');
END $$;

-- ---------------------------------------------------------------- 6. penjaga cakupan promo
-- Tanpa baris di kode_promo_paket_produk berarti "semua paket". Bila baris cakupan TERAKHIR suatu kode hilang karena produknya dihapus
-- (ON DELETE CASCADE), kode itu tidak boleh melebar ke semua paket: flag berlaku_paket_latihan dimatikan dan dicatat di log.
-- Penggantian cakupan oleh Admin (latihan_atur_promo_paket) dikecualikan lewat setelan transaksi 'latihan.atur_promo'.
CREATE OR REPLACE FUNCTION kode_promo_paket_jaga_cakupan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF coalesce(current_setting('latihan.atur_promo', true), '') = '1' THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM kode_promo_paket_produk x WHERE x.kode_promo_id = OLD.kode_promo_id) THEN
        WITH mati AS (
            UPDATE kode_promo SET berlaku_paket_latihan = false WHERE id = OLD.kode_promo_id AND berlaku_paket_latihan RETURNING id)
        INSERT INTO log_paket_latihan (oleh, aksi, nilai_baru)
        SELECT NULL, 'promo_paket_dimatikan', jsonb_build_object('kode_promo_id', m.id, 'alasan', 'cakupan_produk_habis') FROM mati m;
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_kode_promo_paket_jaga_cakupan ON kode_promo_paket_produk;
CREATE TRIGGER trg_kode_promo_paket_jaga_cakupan
    AFTER DELETE ON kode_promo_paket_produk
    FOR EACH ROW EXECUTE FUNCTION kode_promo_paket_jaga_cakupan();

-- ---------------------------------------------------------------- hak eksekusi (hanya service_role)
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'latihan_hitung_harga', 'latihan_sudah_punya', 'latihan_produk_dimiliki', 'latihan_siapkan_tagihan', 'latihan_catat_tagihan_gateway',
            'latihan_gagalkan_tagihan', 'latihan_simpan_pengaturan_bayar', 'latihan_atur_promo_paket', 'kode_promo_paket_jaga_cakupan')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
END $$;

-- ============================== Soal baru dulu (db/fix_latihan_soal_baru_dulu.sql) ==============================
-- ---------------------------------------------------------------- 2. latihan_soal_baru (hanya baca)
-- Untuk SATU pemilik: subtes yang latihan BERIKUTNYA akan memuat soal ulang, beserta sisa soal barunya. Baris hanya ada
-- bila soal baru (per keluarga_id) < jumlah soal per latihan DAN ada soal yang sudah pernah muncul di kumpulan itu.
-- Sumber akses mengikuti latihan_mulai tanpa p_tingkat: reguler (bayar/admin, lalu bonus bila sisa > 0), hots, gratis.
-- Kuota gratis tidak diperiksa di sini (kartu yang jatahnya habis tidak menampilkan pesan).
CREATE OR REPLACE FUNCTION latihan_soal_baru(p_pemilik_tipe TEXT, p_pemilik_id UUID, p_jumlah_gratis INT DEFAULT 5)
RETURNS TABLE (subtes_id UUID, baru INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH akses AS MATERIALIZED (
        SELECT a.tingkat, a.cakupan, a.subtes_id, a.sumber
        FROM latihan_akses_berlaku(p_pemilik_id) a
        WHERE p_pemilik_tipe = 'siswa'
    ), masa AS MATERIALIZED (
        SELECT latihan_masa_bonus(p_pemilik_id) AS awal
        WHERE EXISTS (SELECT 1 FROM akses a WHERE a.sumber = 'bonus_kelas')
    ), pernah AS MATERIALIZED (
        SELECT DISTINCT b.keluarga_id
        FROM latihan_sesi s
        JOIN latihan_jawaban j ON j.sesi_id = s.id
        JOIN soal_bank b ON b.id = j.soal_id
        WHERE (s.pemilik_tipe = p_pemilik_tipe AND s.pemilik_id = p_pemilik_id)
           OR (p_pemilik_tipe = 'anon' AND s.asal_anon_id = p_pemilik_id)
    ), rencana AS (
        SELECT s.id AS subtes_id, p.tingkat, p.sisa
        FROM subtes s
        LEFT JOIN LATERAL (
            SELECT t.tingkat, k.sisa
            FROM (VALUES ('reguler', 1), ('hots', 2)) AS t(tingkat, urut)
            CROSS JOIN LATERAL (
                SELECT coalesce(bool_or(a.sumber IN ('bayar', 'admin')), false) AS bayar,
                       coalesce(bool_or(a.sumber = 'bonus_kelas'), false) AS bonus
                FROM akses a
                WHERE a.tingkat = t.tingkat AND (a.cakupan = 'semua' OR a.subtes_id = s.id)
            ) x
            CROSS JOIN LATERAL (
                SELECT CASE WHEN x.bonus AND NOT x.bayar THEN
                           (SELECT greatest(latihan_bonus_kuota()
                                            - latihan_bonus_terpakai_sejak(p_pemilik_id, s.id, m.awal), 0)
                            FROM masa m WHERE m.awal IS NOT NULL)
                       END AS sisa
            ) k
            WHERE x.bayar OR k.sisa > 0
            ORDER BY t.urut
            LIMIT 1
        ) p ON true
        WHERE s.kategori::text IN ('tps', 'literasi')
    ), hitung AS (
        SELECT r.subtes_id,
               -- least() mengabaikan NULL: sisa hanya terisi untuk bonus kelas.
               CASE WHEN r.tingkat IS NULL THEN p_jumlah_gratis
                    ELSE least(coalesce((SELECT g.jumlah_soal_paket FROM pengaturan_latihan_subtes g
                                         WHERE g.subtes_id = r.subtes_id), 20), r.sisa)
               END AS per_sesi,
               count(*) FILTER (WHERE p.keluarga_id IS NULL)::int AS baru,
               count(*)::int AS stok
        FROM rencana r
        JOIN soal_bank b ON b.subtes_id = r.subtes_id AND b.status = 'terpublikasi'
             AND (r.tingkat IS NULL OR (b.tingkat_kesulitan = 'hots') = (r.tingkat = 'hots'))
        LEFT JOIN pernah p ON p.keluarga_id = b.keluarga_id
        GROUP BY r.subtes_id, r.tingkat, r.sisa
    )
    SELECT h.subtes_id, h.baru FROM hitung h WHERE h.baru < h.per_sesi AND h.baru < h.stok;
$$;

-- ---------------------------------------------------------------- hak eksekusi (hanya service_role)
REVOKE ALL ON FUNCTION latihan_soal_baru(TEXT, UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION latihan_soal_baru(TEXT, UUID, INT) TO service_role;

-- ============================================================================
-- CEGAH SOAL KEMBAR SAAT IMPOR (db/impor_tolak_kembar.sql)
-- ============================================================================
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

-- ============================================================================
-- ADMIN: Rekap Ambassador, baca-saja (db/rekap_ambassador.sql)
-- ============================================================================
CREATE OR REPLACE FUNCTION rekap_ambassador(p_dari DATE, p_sampai DATE, p_cari TEXT, p_limit INT, p_offset INT) RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH r AS (
        SELECT id, referrer_id, referee_id, status, ditandai_tinjau, tanggal_daftar
          FROM referrals
         WHERE (p_dari IS NULL OR tanggal_daftar >= p_dari::timestamp AT TIME ZONE 'Asia/Jakarta')
           AND (p_sampai IS NULL OR tanggal_daftar < (p_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
    ),
    ajak AS (
        -- 'tidak_valid' (perangkat sama atau ditolak Admin) tidak dihitung sebagai pendaftar maupun pembeli.
        SELECT r.referrer_id,
               count(*) FILTER (WHERE r.status <> 'tidak_valid') AS pendaftar,
               count(*) FILTER (WHERE r.status <> 'tidak_valid'
                   AND EXISTS (SELECT 1 FROM assessments a WHERE a.user_id = r.referee_id)) AS cek_peluang,
               count(*) FILTER (WHERE r.status <> 'tidak_valid'
                   AND EXISTS (SELECT 1 FROM payments p WHERE p.user_id = r.referee_id AND p.item_type = 'kelas' AND p.status = 'berhasil')) AS pembeli,
               count(*) FILTER (WHERE r.ditandai_tinjau
                   AND EXISTS (SELECT 1 FROM referral_rewards w WHERE w.referral_id = r.id AND w.status_pencairan = 'ditahan')) AS tinjauan,
               max(r.tanggal_daftar) AS terakhir
          FROM r GROUP BY r.referrer_id
    ),
    poin AS (
        SELECT r.referrer_id,
               sum(w.nominal_atau_poin) FILTER (WHERE w.status_pencairan IN ('tertunda', 'ditahan')) AS pending,
               sum(w.nominal_atau_poin) FILTER (WHERE w.status_pencairan = 'cair') AS aktif
          FROM r JOIN referral_rewards w ON w.referral_id = r.id AND w.penerima = 'referrer'
         GROUP BY r.referrer_id
    ),
    tukar AS (
        -- Penukaran tidak terikat ke referral: dihitung per akun menurut tanggal penukaran.
        SELECT user_id, sum(poin_terpakai) AS dicairkan
          FROM reward_redemptions
         WHERE status = 'selesai'
           AND (p_dari IS NULL OR tanggal >= p_dari::timestamp AT TIME ZONE 'Asia/Jakarta')
           AND (p_sampai IS NULL OR tanggal < (p_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
         GROUP BY user_id
    ),
    semua AS (
        SELECT u.id, u.nama, u.kode_referral AS kode, u.referral_click_count AS klik,
               coalesce(j.pendaftar, 0) AS pendaftar, coalesce(j.cek_peluang, 0) AS cek_peluang,
               coalesce(j.pembeli, 0) AS pembeli, coalesce(j.tinjauan, 0) AS tinjauan,
               coalesce(n.pending, 0) AS poin_pending, coalesce(n.aktif, 0) AS poin_aktif,
               coalesce(t.dicairkan, 0) AS poin_dicairkan, j.terakhir
          FROM users u
          LEFT JOIN ajak j ON j.referrer_id = u.id
          LEFT JOIN poin n ON n.referrer_id = u.id
          LEFT JOIN tukar t ON t.user_id = u.id
         -- Klik tidak bertanggal: akun yang hanya punya klik muncul bila periode kosong.
         WHERE j.referrer_id IS NOT NULL OR (p_dari IS NULL AND p_sampai IS NULL AND u.referral_click_count > 0)
    ),
    cocok AS (
        SELECT * FROM semua
         WHERE coalesce(btrim(p_cari), '') = ''
            OR strpos(lower(nama), lower(btrim(p_cari))) > 0
            OR strpos(lower(coalesce(kode, '')), lower(btrim(p_cari))) > 0
    ),
    halaman AS (
        SELECT * FROM cocok
         ORDER BY pembeli DESC, pendaftar DESC, klik DESC, nama, id
         LIMIT least(greatest(coalesce(p_limit, 25), 1), 100) OFFSET greatest(coalesce(p_offset, 0), 0)
    )
    SELECT jsonb_build_object(
        'total', (SELECT count(*) FROM cocok),
        'ringkasan', (SELECT jsonb_build_object(
                          'pengajak', count(*), 'pendaftar', coalesce(sum(pendaftar), 0), 'pembeli', coalesce(sum(pembeli), 0),
                          'poin_pending', coalesce(sum(poin_pending), 0), 'poin_aktif', coalesce(sum(poin_aktif), 0),
                          'poin_dicairkan', coalesce(sum(poin_dicairkan), 0))
                        FROM semua),
        'baris', (SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.pembeli DESC, h.pendaftar DESC, h.klik DESC, h.nama, h.id), '[]'::jsonb)
                    FROM halaman h));
$$;

CREATE OR REPLACE FUNCTION rekap_ambassador_diajak(p_referrer UUID, p_dari DATE, p_sampai DATE) RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.tanggal_daftar DESC, x.id), '[]'::jsonb)
      FROM (
        SELECT r.id, u.nama, u.nama_panggilan, r.status, r.tanggal_daftar,
               EXISTS (SELECT 1 FROM assessments a WHERE a.user_id = r.referee_id) AS cek_peluang,
               EXISTS (SELECT 1 FROM payments p WHERE p.user_id = r.referee_id AND p.item_type = 'kelas' AND p.status = 'berhasil') AS beli,
               w.nominal_atau_poin AS poin, w.status_pencairan AS status_poin
          FROM referrals r
          JOIN users u ON u.id = r.referee_id
          LEFT JOIN referral_rewards w ON w.referral_id = r.id AND w.penerima = 'referrer'
         WHERE r.referrer_id = p_referrer
           AND (p_dari IS NULL OR r.tanggal_daftar >= p_dari::timestamp AT TIME ZONE 'Asia/Jakarta')
           AND (p_sampai IS NULL OR r.tanggal_daftar < (p_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
         ORDER BY r.tanggal_daftar DESC, r.id
         LIMIT 500
      ) x;
$$;

REVOKE ALL ON FUNCTION rekap_ambassador(DATE, DATE, TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION rekap_ambassador(DATE, DATE, TEXT, INT, INT) TO service_role;
REVOKE ALL ON FUNCTION rekap_ambassador_diajak(UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION rekap_ambassador_diajak(UUID, DATE, DATE) TO service_role;

-- ============================== Hapus akun dengan anonimisasi (db/hapus_akun_anonimkan.sql) ==============================
ALTER TABLE users ADD COLUMN IF NOT EXISTS dianonimkan_pada TIMESTAMPTZ;   -- NULL = akun biasa

CREATE TABLE IF NOT EXISTS akun_hapus_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id UUID NOT NULL,
    waktu TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    ringkasan JSONB NOT NULL          -- jumlah baris per tabel, TANPA data pribadi
);

ALTER TABLE akun_hapus_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE akun_hapus_log FROM anon, authenticated;

CREATE OR REPLACE FUNCTION akun_hapus_pratinjau(p_user UUID) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user users%ROWTYPE;
    v_halang JSONB := '[]'::jsonb;
    v_n BIGINT;
    v_saldo INT;
BEGIN
    SELECT * INTO v_user FROM users WHERE id = p_user;
    IF v_user.id IS NULL THEN
        RAISE EXCEPTION 'Akun % tidak ditemukan.', p_user;
    END IF;
    IF v_user.dianonimkan_pada IS NOT NULL THEN
        RETURN jsonb_build_object('sudah_dianonimkan', true, 'penghalang', '[]'::jsonb, 'baris', '{}'::jsonb);
    END IF;

    -- Kelas aktif: kelas yang masih dipegang (tampil di katalog) atau siswa lunas yang sesinya belum habis.
    SELECT count(DISTINCT k.id) INTO v_n
      FROM kelas k
      LEFT JOIN enrollments e ON e.kelas_id = k.id AND e.status_pembayaran = 'lunas' AND e.tanggal_keluar IS NULL
           AND (SELECT count(*) FROM sesi_kelas s WHERE s.enrollment_id = e.id AND s.dikonfirmasi_mentor AND s.status_siswa <> 'disangkal')
               < coalesce(e.jumlah_sesi_total, k.jumlah_sesi)
     WHERE ((k.mentor_id = p_user
             OR EXISTS (SELECT 1 FROM kelas_mentor m WHERE m.kelas_id = k.id AND m.mentor_id = p_user)
             OR EXISTS (SELECT 1 FROM kelas_subtes_mentor m WHERE m.kelas_id = k.id AND m.mentor_id = p_user))
            AND (k.tampil_di_katalog OR e.id IS NOT NULL))
        OR (e.id IS NOT NULL
            AND (e.mentor_offline_id = p_user
                 OR EXISTS (SELECT 1 FROM enrollment_subtes es WHERE es.enrollment_id = e.id AND to_jsonb(es)->>'mentor_id' = p_user::text)));
    IF v_n > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'kelas_aktif',
            'alasan', format('Masih memegang %s kelas aktif. Alihkan atau tutup kelasnya dulu.', v_n));
    END IF;

    SELECT count(*) INTO v_n FROM sesi_kelas
     WHERE mentor_id = p_user AND dikonfirmasi_mentor AND dibayar_pada IS NULL AND status_siswa <> 'disangkal';
    IF v_n > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'honor_belum_dibayar',
            'alasan', format('%s sesi mengajar belum ditandai dibayar (sesi_kelas.dibayar_pada).', v_n));
    END IF;

    SELECT count(*) INTO v_n FROM payments WHERE (user_id = p_user OR mentor_offline_id = p_user) AND status = 'menunggu';
    IF v_n > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'tagihan_menunggu',
            'alasan', format('%s tagihan masih menunggu pembayaran.', v_n));
    END IF;

    SELECT count(*) INTO v_n FROM permintaan_refund WHERE user_id = p_user AND status IN ('diajukan', 'disetujui');
    IF v_n > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'refund_berjalan',
            'alasan', format('%s permintaan refund belum selesai.', v_n));
    END IF;

    SELECT count(*) INTO v_n FROM reward_redemptions WHERE user_id = p_user AND status = 'diproses';
    IF v_n > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'penukaran_berjalan',
            'alasan', format('%s penukaran poin masih diproses.', v_n));
    END IF;

    IF EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_user AND role_type = 'admin' AND status = 'active')
       AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id <> p_user AND role_type = 'admin' AND status = 'active') THEN
        v_halang := v_halang || jsonb_build_object('kode', 'admin_terakhir', 'alasan', 'Satu-satunya Admin aktif.');
    END IF;

    SELECT coalesce(max(total_poin), 0) INTO v_saldo FROM gamifikasi_profiles WHERE user_id = p_user;
    IF v_saldo > 0 THEN
        v_halang := v_halang || jsonb_build_object('kode', 'saldo_poin',
            'alasan', format('Masih punya %s poin. Jalankan dengan p_poin_hangus := true bila pemiliknya setuju hangus.', v_saldo));
    END IF;

    RETURN jsonb_build_object(
        'sudah_dianonimkan', false,
        'email', v_user.email,
        'berkas_foto', to_jsonb(array_remove(ARRAY[to_jsonb(v_user)->>'avatar_url', to_jsonb(v_user)->>'avatar_transparent_url',
                          (SELECT to_jsonb(m)->>'foto_landing_url' FROM mentor_profiles m WHERE m.user_id = p_user)], NULL)),
        'saldo_poin', v_saldo,
        'penghalang', v_halang,
        'baris', jsonb_build_object(
            'dihapus', jsonb_build_object(
                'assessments', (SELECT count(*) FROM assessments WHERE user_id = p_user),
                'gamifikasi_profiles', (SELECT count(*) FROM gamifikasi_profiles WHERE user_id = p_user),
                'notifikasi', (SELECT count(*) FROM notifikasi WHERE user_id = p_user),
                'user_devices', (SELECT count(*) FROM user_devices WHERE user_id = p_user),
                'user_login_ips', (SELECT count(*) FROM user_login_ips WHERE user_id = p_user)),
            'dipertahankan', jsonb_build_object(
                'payments', (SELECT count(*) FROM payments WHERE user_id = p_user),
                'permintaan_refund', (SELECT count(*) FROM permintaan_refund WHERE user_id = p_user),
                'enrollments', (SELECT count(*) FROM enrollments WHERE user_id = p_user),
                'latihan_akses', (SELECT count(*) FROM latihan_akses WHERE user_id = p_user),
                'reward_redemptions', (SELECT count(*) FROM reward_redemptions WHERE user_id = p_user),
                'referrals', (SELECT count(*) FROM referrals WHERE referrer_id = p_user OR referee_id = p_user))));
END $$;

CREATE OR REPLACE FUNCTION akun_hapus_eksekusi(p_user UUID, p_poin_hangus BOOLEAN DEFAULT false) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user users%ROWTYPE;
    v_alasan TEXT;
    v_email TEXT;
    v_ringkas JSONB := '{"leads_dikosongkan": 0}'::jsonb;
    v_ubah RECORD;
    v_leads TEXT;
    v_milik TEXT;
    v_n BIGINT;
    v_tabel TEXT;
BEGIN
    -- FOR UPDATE menahan baris baru yang menunjuk akun ini (FK) sampai transaksi selesai.
    SELECT * INTO v_user FROM users WHERE id = p_user FOR UPDATE;
    IF v_user.id IS NULL THEN
        RAISE EXCEPTION 'Akun % tidak ditemukan.', p_user;
    END IF;
    IF v_user.dianonimkan_pada IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'sudah_dianonimkan', 'dianonimkan_pada', v_user.dianonimkan_pada);
    END IF;
    PERFORM 1 FROM gamifikasi_profiles WHERE user_id = p_user FOR UPDATE;

    SELECT string_agg(h->>'alasan', ' | ') INTO v_alasan
      FROM jsonb_array_elements(akun_hapus_pratinjau(p_user)->'penghalang') h
     WHERE NOT (coalesce(p_poin_hangus, false) AND h->>'kode' = 'saldo_poin');
    IF v_alasan IS NOT NULL THEN
        RAISE EXCEPTION 'Penghapusan akun ditolak: %', v_alasan;
    END IF;

    v_email := 'dihapus+' || p_user::text || '@anonim.invalid';

    v_milik := format('user_id = %L', p_user);
    v_leads := format('user_id = %L OR assessment_id IN (SELECT id FROM assessments WHERE user_id = %L) OR no_wa = %L',
        p_user, p_user, regexp_replace(regexp_replace(coalesce(v_user.no_wa, ''), '[^0-9]', '', 'g'), '^0', '62'));

    -- UPDATE anonimisasi disusun dari information_schema: kolom yang tidak ada di database dilewati (tidak ada datanya).
    -- Harus sebelum assessments dihapus (tautan leads menjadi NULL).
    -- Leads: kontak dikosongkan, sumber/UTM tetap. no_wa wajib dan unik, jadi diganti nomor palsu (awalan 628000 tidak dipakai operator).
    -- 'Akun dihapus' = NAMA_AKUN_DIHAPUS (lib/shared/akunDihapus.ts).
    FOR v_ubah IN
        SELECT d.tabel, d.syarat, string_agg(format('%I = %s', d.kolom, d.nilai), ', ') AS isi
          FROM (VALUES
              ('leads', 'nama', quote_literal('Akun dihapus'), v_leads),
              ('leads', 'no_wa', $e$'628000' || lpad((('x' || substr(md5(id::text), 1, 8))::bit(32)::bigint % 1000000000)::text, 9, '0')$e$, v_leads),
              ('leads', 'catatan', 'NULL', v_leads),
              ('leads', 'fbclid', 'NULL', v_leads),
              ('leads', 'anonymous_trial_id', 'NULL', v_leads),
              ('leads', 'updated_at', 'now()', v_leads),
              ('referrals', 'referee_device_hash', 'NULL', format('referee_id = %L', p_user)),
              ('referrals', 'referee_ip_hash', 'NULL', format('referee_id = %L', p_user)),
              ('payments', 'lokasi_siswa_lat', 'NULL', v_milik),
              ('payments', 'lokasi_siswa_lng', 'NULL', v_milik),
              ('enrollments', 'lokasi_siswa_lat', 'NULL', v_milik),
              ('enrollments', 'lokasi_siswa_lng', 'NULL', v_milik),
              ('enrollment_manual_log', 'alasan', quote_literal('[dianonimkan]'), format('siswa_id = %L', p_user)),
              ('admin_invitations', 'email_target', quote_literal(v_email),
                  format('used_by_id = %L OR lower(email_target) = lower(%L)', p_user, v_user.email)),
              ('mentor_profiles', 'asal_ptn', quote_literal('-'), v_milik),
              ('mentor_profiles', 'jurusan', quote_literal('-'), v_milik),
              ('mentor_profiles', 'semester', '0', v_milik),
              ('mentor_profiles', 'foto_landing_url', 'NULL', v_milik),
              ('mentor_profiles', 'tampil_di_landing', 'false', v_milik),
              ('mentor_profiles', 'bisa_offline', 'false', v_milik),
              ('mentor_profiles', 'lokasi_lat', 'NULL', v_milik),
              ('mentor_profiles', 'lokasi_lng', 'NULL', v_milik),
              ('user_roles', 'status', quote_literal('rejected'), v_milik || $e$ AND role_type IN ('mentor', 'admin')$e$),
              ('user_roles', 'alasan_tolak', quote_literal('Akun dihapus'), v_milik || $e$ AND role_type IN ('mentor', 'admin')$e$),
              ('users', 'nama', quote_literal('Akun dihapus'), format('id = %L', p_user)),
              ('users', 'email', quote_literal(v_email), format('id = %L', p_user)),
              ('users', 'no_wa', 'NULL', format('id = %L', p_user)),
              ('users', 'password_hash', 'NULL', format('id = %L', p_user)),
              ('users', 'sub_status', 'NULL', format('id = %L', p_user)),
              ('users', 'tingkat_kelas', 'NULL', format('id = %L', p_user)),
              ('users', 'nama_sekolah', 'NULL', format('id = %L', p_user)),
              ('users', 'kota_id', 'NULL', format('id = %L', p_user)),
              ('users', 'provinsi_id', 'NULL', format('id = %L', p_user)),
              ('users', 'nama_panggilan', 'NULL', format('id = %L', p_user)),
              ('users', 'kode_referral', 'NULL', format('id = %L', p_user)),
              ('users', 'avatar_url', 'NULL', format('id = %L', p_user)),
              ('users', 'avatar_transparent_url', 'NULL', format('id = %L', p_user)),
              ('users', 'consent_leaderboard_lokasi', 'false', format('id = %L', p_user)),
              ('users', 'opt_out_leaderboard', 'true', format('id = %L', p_user)),
              ('users', 'notif_email', 'false', format('id = %L', p_user)),
              ('users', 'notif_wa', 'false', format('id = %L', p_user)),
              ('users', 'alasan_hapus_akun', 'NULL', format('id = %L', p_user)),
              ('users', 'sesi_valid_sejak', 'now()', format('id = %L', p_user)),
              ('users', 'dianonimkan_pada', 'now()', format('id = %L', p_user))
          ) AS d(tabel, kolom, nilai, syarat)
          JOIN information_schema.columns c
            ON c.table_schema = 'public' AND c.table_name = d.tabel AND c.column_name = d.kolom
         GROUP BY d.tabel, d.syarat
    LOOP
        EXECUTE format('UPDATE %I SET %s WHERE %s', v_ubah.tabel, v_ubah.isi, v_ubah.syarat);
        IF v_ubah.tabel = 'leads' THEN
            GET DIAGNOSTICS v_n = ROW_COUNT;
            v_ringkas := v_ringkas || jsonb_build_object('leads_dikosongkan', v_n);
        END IF;
    END LOOP;

    v_ringkas := v_ringkas || jsonb_build_object('latihan_sesi_dianonimkan', latihan_anonimkan_akun(p_user));

    FOREACH v_tabel IN ARRAY ARRAY[
        'assessments', 'gamifikasi_profiles', 'notifikasi', 'notifikasi_wa_log', 'user_devices', 'user_login_ips',
        'verification_tokens', 'password_reset_tokens', 'sso_token_eksternal', 'ai_mentor_logs', 'user_mapel_tersulit',
        'konten_info_interactions', 'mentor_agensoal_mapping'
    ] LOOP
        CONTINUE WHEN to_regclass('public.' || v_tabel) IS NULL;   -- mis. log WA yang belum dipasang
        EXECUTE format('DELETE FROM %I WHERE user_id = $1', v_tabel) USING p_user;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_ringkas := v_ringkas || jsonb_build_object(v_tabel, v_n);
    END LOOP;

    -- Poin akun ini yang belum cair hangus. Baris milik pihak lain tidak disentuh.
    UPDATE referral_rewards w
       SET status_pencairan = 'ditarik'
      FROM referrals r
     WHERE r.id = w.referral_id AND w.status_pencairan IN ('tertunda', 'ditahan')
       AND CASE WHEN w.penerima = 'referee' THEN r.referee_id ELSE r.referrer_id END = p_user;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_ringkas := v_ringkas || jsonb_build_object('referral_rewards_hangus', v_n);
    UPDATE referrals r SET ditandai_tinjau = false
     WHERE (r.referrer_id = p_user OR r.referee_id = p_user) AND r.ditandai_tinjau
       AND NOT EXISTS (SELECT 1 FROM referral_rewards w WHERE w.referral_id = r.id AND w.status_pencairan = 'ditahan');

    IF to_regclass('public.mentor_subtes_diampu') IS NOT NULL THEN
        DELETE FROM mentor_subtes_diampu WHERE mentor_profile_id IN (SELECT id FROM mentor_profiles WHERE user_id = p_user);
    END IF;

    INSERT INTO akun_hapus_log (user_id, ringkasan)
    VALUES (p_user, v_ringkas || jsonb_build_object('poin_hangus', coalesce(p_poin_hangus, false)));

    RETURN jsonb_build_object('status', 'dianonimkan', 'ringkasan', v_ringkas);
END $$;

REVOKE ALL ON FUNCTION akun_hapus_pratinjau(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION akun_hapus_pratinjau(UUID) TO service_role;
REVOKE ALL ON FUNCTION akun_hapus_eksekusi(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION akun_hapus_eksekusi(UUID, BOOLEAN) TO service_role;

-- ---- Log akses hasil Assessment oleh Admin/Mentor (db/akses_assessment_log.sql) ----
CREATE TABLE IF NOT EXISTS assessment_akses_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pembuka_user_id UUID NOT NULL,
    pembuka_peran TEXT NOT NULL CHECK (pembuka_peran IN ('admin', 'mentor')),
    siswa_user_id UUID NOT NULL,
    assessment_id UUID,              -- NULL: siswa belum punya Assessment saat dibuka
    jalur TEXT,
    dibuka_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_assessment_akses_log_siswa ON assessment_akses_log (siswa_user_id, dibuka_pada);
CREATE INDEX IF NOT EXISTS idx_assessment_akses_log_pembuka ON assessment_akses_log (pembuka_user_id, dibuka_pada);
ALTER TABLE assessment_akses_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE assessment_akses_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE assessment_akses_log TO service_role;

-- ============================================================================
-- RUANG MENTOR (db/ruang_mentor.sql)
-- ============================================================================
CREATE TABLE IF NOT EXISTS materi_subtes (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subtes_id      UUID NOT NULL REFERENCES subtes(id),
    judul          VARCHAR(150) NOT NULL,
    deskripsi      TEXT,
    urutan         INT NOT NULL DEFAULT 0,
    path_storage   TEXT NOT NULL UNIQUE,
    ukuran_bytes   BIGINT NOT NULL CHECK (ukuran_bytes > 0 AND ukuran_bytes <= 10485760),
    status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'terbit')),
    diunggah_oleh  UUID REFERENCES users(id) ON DELETE SET NULL,
    dibuat_pada    TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    diarsipkan_pada TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_materi_subtes_subtes ON materi_subtes (subtes_id, urutan);

-- Tanpa FK ke akun/objek supaya log tetap ada walau akun atau materinya dihapus. Tanpa isi soal/materi.
CREATE TABLE IF NOT EXISTS ruang_mentor_log (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pembuka_user_id UUID NOT NULL,
    pembuka_peran   TEXT NOT NULL CHECK (pembuka_peran IN ('mentor', 'admin')),
    jenis           TEXT NOT NULL CHECK (jenis IN ('materi', 'pembahasan', 'soal_daftar')),
    objek_id        UUID NOT NULL,
    subtes_id       UUID NOT NULL,
    dibuka_pada     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ruang_mentor_log_pembuka ON ruang_mentor_log (pembuka_user_id, dibuka_pada);
CREATE INDEX IF NOT EXISTS idx_ruang_mentor_log_subtes ON ruang_mentor_log (subtes_id, dibuka_pada);

ALTER TABLE materi_subtes ENABLE ROW LEVEL SECURITY;
ALTER TABLE ruang_mentor_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON materi_subtes, ruang_mentor_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON materi_subtes, ruang_mentor_log FROM service_role;
GRANT SELECT, INSERT, UPDATE ON materi_subtes TO service_role;
GRANT SELECT, INSERT ON ruang_mentor_log TO service_role;

-- Bucket privat, tanpa policy storage (hanya service_role). Dilewati bila skema storage tidak ada (PGlite).
DO $$
BEGIN
    IF to_regclass('storage.buckets') IS NOT NULL THEN
        EXECUTE $q$
            INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
            VALUES ('materi-subtes', 'materi-subtes', false, 10485760, ARRAY['application/pdf'])
            ON CONFLICT (id) DO NOTHING
        $q$;
    END IF;
EXCEPTION WHEN undefined_column THEN
    -- Tiruan storage lokal (PGlite) tanpa kolom batas berkas.
    INSERT INTO storage.buckets (id, name, public) VALUES ('materi-subtes', 'materi-subtes', false) ON CONFLICT (id) DO NOTHING;
END $$;

-- Cadangan hitung ulang nilai SNBP v1 -> v2 (db/hitung_ulang_nilai_snbp.sql).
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

-- Kelompok prodi SNBP & pemetaan nama prodi (db/kelompok_prodi_snbp.sql; isi 59 baris ada di berkas itu).
CREATE TABLE IF NOT EXISTS ref_kelompok_prodi (
    id                    SMALLINT PRIMARY KEY CHECK (id BETWEEN 1 AND 59), -- nomor di Lampiran Kepmen
    rumpun                TEXT NOT NULL,
    nama                  TEXT NOT NULL,
    mapel_merdeka_teks    TEXT NOT NULL,
    mapel_k13_ipa_teks    TEXT NOT NULL,
    mapel_k13_ips_teks    TEXT NOT NULL,
    mapel_k13_bahasa_teks TEXT NOT NULL,
    mapel_calon_merdeka    TEXT[] NOT NULL,
    mapel_calon_k13_ipa    TEXT[] NOT NULL,
    mapel_calon_k13_ips    TEXT[] NOT NULL,
    mapel_calon_k13_bahasa TEXT[] NOT NULL,
    maks_mapel            SMALLINT NOT NULL DEFAULT 2 CHECK (maks_mapel BETWEEN 1 AND 2),
    bebas                 BOOLEAN NOT NULL DEFAULT false,
    perlu_tinjau          BOOLEAN NOT NULL DEFAULT false,
    diverifikasi_manusia  BOOLEAN NOT NULL DEFAULT false,
    sumber                TEXT NOT NULL DEFAULT 'Kepmendikdasmen 102/M/2025'
);

CREATE TABLE IF NOT EXISTS pemetaan_prodi_kelompok (
    nama_normal     TEXT PRIMARY KEY,
    kelompok_id     SMALLINT REFERENCES ref_kelompok_prodi(id), -- NULL = belum
    status          TEXT NOT NULL CHECK (status IN ('otomatis', 'tinjau', 'manual', 'tanpa_kelompok')),
    diperbarui_oleh UUID,
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE ref_kelompok_prodi ENABLE ROW LEVEL SECURITY;
ALTER TABLE pemetaan_prodi_kelompok ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ref_kelompok_prodi, pemetaan_prodi_kelompok FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE ON TABLE ref_kelompok_prodi TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE pemetaan_prodi_kelompok TO service_role;

-- Nilai mapel pendukung per pilihan (db/mapel_pendukung_pilihan.sql; isi grup diisi berkas itu).
ALTER TABLE assessment_pilihan
    ADD COLUMN IF NOT EXISTS nilai_akhir NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS nilai_akhir_w70 NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS p_nilai NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS p_sumber TEXT CHECK (p_sumber IN ('mapel_pendukung', 'smk', 'asumsi_sama_dengan_rapor')),
    ADD COLUMN IF NOT EXISTS p_mapel JSONB;
ALTER TABLE ref_kelompok_prodi
    ADD COLUMN IF NOT EXISTS mapel_grup_merdeka JSONB,
    ADD COLUMN IF NOT EXISTS mapel_grup_k13_ipa JSONB,
    ADD COLUMN IF NOT EXISTS mapel_grup_k13_ips JSONB,
    ADD COLUMN IF NOT EXISTS mapel_grup_k13_bahasa JSONB;

-- Cadangan hitung ulang nilai SNBP v1/v2 -> v4 (db/hitung_ulang_bonus_prestasi.sql).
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

-- CRM ringan Leads (PRD 7.4.6) — salinan db/leads_crm.sql.

CREATE TABLE IF NOT EXISTS kontak_lead (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    lead_id            UUID UNIQUE REFERENCES leads(id) ON DELETE CASCADE,
    status_kontak      TEXT NOT NULL DEFAULT 'belum_dihubungi' CHECK (status_kontak IN
                       ('belum_dihubungi', 'sudah_dihubungi', 'belum_balas', 'tertarik', 'tidak_tertarik', 'sudah_beli', 'minta_berhenti')),
    catatan            TEXT CHECK (char_length(catatan) <= 300),
    dihubungi_terakhir TIMESTAMPTZ,
    diubah_oleh        UUID REFERENCES users(id) ON DELETE SET NULL,
    diubah_pada        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(user_id, lead_id) = 1)
);

-- Hanya tambah baris. Isi pesan dan isi catatan tidak disimpan di sini.
CREATE TABLE IF NOT EXISTS kontak_lead_log (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kontak_id      UUID NOT NULL REFERENCES kontak_lead(id) ON DELETE CASCADE,
    admin_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    aksi           TEXT NOT NULL CHECK (aksi IN ('hubungi', 'ubah')),
    status_lama    TEXT NOT NULL,
    status_baru    TEXT NOT NULL,
    catatan_diubah BOOLEAN NOT NULL DEFAULT false,
    dibuat_pada    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS templat_wa (
    kode        TEXT PRIMARY KEY CHECK (kode ~ '^[a-z0-9_]{2,40}$'),
    nama        TEXT NOT NULL CHECK (char_length(nama) BETWEEN 1 AND 80),
    isi         TEXT NOT NULL CHECK (char_length(isi) BETWEEN 1 AND 1000),
    aktif       BOOLEAN NOT NULL DEFAULT true,
    urutan      INT NOT NULL DEFAULT 0,
    diubah_oleh UUID REFERENCES users(id) ON DELETE SET NULL,
    diubah_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE kontak_lead ENABLE ROW LEVEL SECURITY;
ALTER TABLE kontak_lead_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE templat_wa ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE kontak_lead, kontak_lead_log, templat_wa FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE kontak_lead, kontak_lead_log, templat_wa TO service_role;

-- aksi 'hubungi': belum_dihubungi -> sudah_dihubungi, ditolak bila siswa minta berhenti / mematikan notifikasi WA.
-- aksi 'ubah'   : p_status dan/atau p_catatan (NULL = tidak diubah, '' = catatan dikosongkan).
-- Orang yang sama (akun dan lead dengan nomor/akun sama) diperlakukan satu orang untuk minta_berhenti.
CREATE OR REPLACE FUNCTION kontak_lead_ubah(
    p_admin UUID, p_aksi TEXT, p_user UUID, p_lead UUID, p_status TEXT, p_catatan TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_nomor   TEXT;
    v_saudara UUID[];
    v_baris   kontak_lead;
    v_awal    TEXT;
    v_baru    TEXT;
    v_berhenti BOOLEAN;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_admin AND role_type = 'admin' AND status = 'active') THEN
        RAISE EXCEPTION 'crm_bukan_admin' USING ERRCODE = '42501';
    END IF;
    IF p_aksi NOT IN ('hubungi', 'ubah') OR num_nonnulls(p_user, p_lead) <> 1 THEN
        RETURN jsonb_build_object('hasil', 'tidak_sah');
    END IF;

    -- Nomor dalam bentuk 62xx, apa pun cara penulisannya.
    SELECT regexp_replace(regexp_replace(x.no_wa, '[^0-9]', '', 'g'), '^0', '62') INTO v_nomor
      FROM (SELECT no_wa FROM users WHERE id = p_user UNION ALL SELECT no_wa FROM leads WHERE id = p_lead) x;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('hasil', 'tidak_ada');
    END IF;

    SELECT coalesce(array_agg(k.id), '{}') INTO v_saudara
      FROM kontak_lead k
      LEFT JOIN users u ON u.id = k.user_id
      LEFT JOIN leads l ON l.id = k.lead_id
     WHERE k.user_id = p_user OR k.lead_id = p_lead OR l.user_id = p_user
        OR regexp_replace(regexp_replace(coalesce(u.no_wa, l.no_wa), '[^0-9]', '', 'g'), '^0', '62') = v_nomor;

    v_berhenti := EXISTS (SELECT 1 FROM kontak_lead WHERE id = ANY (v_saudara) AND status_kontak = 'minta_berhenti');
    IF p_aksi = 'hubungi' AND (v_berhenti OR EXISTS (SELECT 1 FROM users WHERE id = p_user AND NOT notif_wa)) THEN
        RETURN jsonb_build_object('hasil', 'berhenti');
    END IF;

    -- Baris baru mewarisi status orang yang sama, atau status di tabel leads lama.
    SELECT status_kontak INTO v_awal FROM kontak_lead WHERE id = ANY (v_saudara) ORDER BY diubah_pada DESC LIMIT 1;
    IF v_awal IS NULL THEN
        SELECT CASE status WHEN 'dihubungi' THEN 'sudah_dihubungi' WHEN 'tidak_tertarik' THEN 'tidak_tertarik' END
          INTO v_awal FROM leads
         WHERE id = p_lead OR user_id = p_user OR no_wa = v_nomor
         ORDER BY updated_at DESC LIMIT 1;
    END IF;
    INSERT INTO kontak_lead (user_id, lead_id, status_kontak)
    VALUES (p_user, p_lead, coalesce(v_awal, 'belum_dihubungi'))
    ON CONFLICT DO NOTHING;
    SELECT * INTO v_baris FROM kontak_lead WHERE user_id = p_user OR lead_id = p_lead FOR UPDATE;

    v_baru := CASE
        WHEN p_aksi = 'ubah' THEN coalesce(p_status, v_baris.status_kontak)
        WHEN v_baris.status_kontak = 'belum_dihubungi' THEN 'sudah_dihubungi'
        ELSE v_baris.status_kontak END;

    UPDATE kontak_lead SET
        status_kontak      = v_baru,
        catatan            = CASE WHEN p_aksi = 'ubah' AND p_catatan IS NOT NULL THEN nullif(btrim(p_catatan), '') ELSE catatan END,
        dihubungi_terakhir = CASE WHEN p_aksi = 'hubungi' THEN now() ELSE dihubungi_terakhir END,
        diubah_oleh        = p_admin,
        diubah_pada        = now()
     WHERE id = v_baris.id;
    INSERT INTO kontak_lead_log (kontak_id, admin_id, aksi, status_lama, status_baru, catatan_diubah)
    VALUES (v_baris.id, p_admin, p_aksi, v_baris.status_kontak, v_baru, p_aksi = 'ubah' AND p_catatan IS NOT NULL);

    -- Admin sengaja mencabut minta_berhenti: berlaku untuk semua baris orang itu.
    IF p_aksi = 'ubah' AND p_status IS NOT NULL AND p_status <> 'minta_berhenti' THEN
        WITH lain AS (
            UPDATE kontak_lead SET status_kontak = p_status, diubah_oleh = p_admin, diubah_pada = now()
             WHERE id = ANY (v_saudara) AND id <> v_baris.id AND status_kontak = 'minta_berhenti'
            RETURNING id
        )
        INSERT INTO kontak_lead_log (kontak_id, admin_id, aksi, status_lama, status_baru)
        SELECT id, p_admin, 'ubah', 'minta_berhenti', p_status FROM lain;
    END IF;

    RETURN jsonb_build_object('hasil', 'ok', 'status', v_baru);
END $$;

CREATE OR REPLACE FUNCTION templat_wa_simpan(
    p_admin UUID, p_kode TEXT, p_nama TEXT, p_isi TEXT, p_aktif BOOLEAN, p_urutan INT
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_admin AND role_type = 'admin' AND status = 'active') THEN
        RAISE EXCEPTION 'crm_bukan_admin' USING ERRCODE = '42501';
    END IF;
    INSERT INTO templat_wa (kode, nama, isi, aktif, urutan, diubah_oleh)
    VALUES (p_kode, p_nama, p_isi, p_aktif, p_urutan, p_admin)
    ON CONFLICT (kode) DO UPDATE SET nama = EXCLUDED.nama, isi = EXCLUDED.isi, aktif = EXCLUDED.aktif,
        urutan = EXCLUDED.urutan, diubah_oleh = EXCLUDED.diubah_oleh, diubah_pada = now();
END $$;

-- Akun/lead dianonimkan (akun_hapus_eksekusi menulis nama 'Akun dihapus'): catatan bebas ikut dikosongkan.
CREATE OR REPLACE FUNCTION kontak_lead_kosongkan_catatan() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF TG_TABLE_NAME = 'users' THEN
        UPDATE kontak_lead SET catatan = NULL WHERE user_id = NEW.id;
    ELSE
        UPDATE kontak_lead SET catatan = NULL WHERE lead_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS kontak_lead_anonim_users ON users;
CREATE TRIGGER kontak_lead_anonim_users AFTER UPDATE OF nama ON users
    FOR EACH ROW WHEN (NEW.nama = 'Akun dihapus') EXECUTE FUNCTION kontak_lead_kosongkan_catatan();
DROP TRIGGER IF EXISTS kontak_lead_anonim_leads ON leads;
CREATE TRIGGER kontak_lead_anonim_leads AFTER UPDATE OF nama ON leads
    FOR EACH ROW WHEN (NEW.nama = 'Akun dihapus') EXECUTE FUNCTION kontak_lead_kosongkan_catatan();

REVOKE ALL ON FUNCTION kontak_lead_ubah(UUID, TEXT, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION templat_wa_simpan(UUID, TEXT, TEXT, TEXT, BOOLEAN, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION kontak_lead_kosongkan_catatan() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION kontak_lead_ubah(UUID, TEXT, UUID, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION templat_wa_simpan(UUID, TEXT, TEXT, TEXT, BOOLEAN, INT) TO service_role;

-- Templat awal. DO NOTHING: suntingan Admin tidak ditimpa saat file dijalankan ulang.
INSERT INTO templat_wa (kode, nama, isi, urutan) VALUES
('setelah_asesmen', 'Setelah asesmen',
 E'Halo {nama}, ini tim Dimentoring. Makasih ya sudah coba Assessment di Dimentoring. Kalau ada bagian hasil yang bikin kamu bingung, boleh tanya di sini. Info belajarnya bisa kamu lihat di {tautan}\n\nKalau kamu tidak ingin dihubungi, balas BERHENTI.', 1),
('belum_bayar', 'Belum bayar',
 E'Halo {nama}, ini tim Dimentoring. Pendaftaran kamu untuk {kelas} belum selesai dibayar. Kalau ada kendala atau pertanyaan, balas saja pesan ini. Detail kelasnya ada di {tautan}\n\nKalau kamu tidak ingin dihubungi, balas BERHENTI.', 2),
('belum_lengkap', 'Belum lengkap',
 E'Halo {nama}, ini tim Dimentoring. Profil kamu di Dimentoring belum lengkap. Kalau berkenan, kamu bisa melengkapinya di {tautan}\n\nKalau kamu tidak ingin dihubungi, balas BERHENTI.', 3)
ON CONFLICT (kode) DO NOTHING;


-- Pop-up campaign: brosur gambar + tautan tujuan (PRD 7.5.7; db/campaign_brosur.sql).
-- Aditif dan idempoten: database Preview dan Production SATU, aman dijalankan sebelum kode baru.
-- link_tujuan sudah ada (NOT NULL); "tanpa tautan" disimpan sebagai string kosong, jadi tidak diubah.
ALTER TABLE landing_campaign ADD COLUMN IF NOT EXISTS link_tujuan TEXT;
ALTER TABLE landing_campaign ADD COLUMN IF NOT EXISTS brosur_path TEXT;  -- nama berkas di bucket campaign-brosur
ALTER TABLE landing_campaign ADD COLUMN IF NOT EXISTS brosur_alt TEXT;   -- NULL = teks bawaan aplikasi

-- Bucket PUBLIK: isinya materi promosi yang dilihat pengunjung tanpa login, tanpa data pribadi; gambar
-- diambil lewat URL publik. SENGAJA tanpa policy apa pun di storage.objects (termasuk SELECT), supaya isi
-- bucket tidak bisa didaftar lewat API dan brosur yang belum tayang tidak ketahuan.
-- TULIS hanya lewat rute server (service_role).
-- Dilewati bila skema storage tidak ada atau hanya tiruan (PGlite).
DO $$
BEGIN
    IF to_regclass('storage.buckets') IS NOT NULL THEN
        BEGIN
            EXECUTE $q$
                INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
                VALUES ('campaign-brosur', 'campaign-brosur', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
                ON CONFLICT (id) DO NOTHING
            $q$;
        EXCEPTION WHEN undefined_column THEN
            INSERT INTO storage.buckets (id, name, public) VALUES ('campaign-brosur', 'campaign-brosur', true) ON CONFLICT (id) DO NOTHING;
        END;
    END IF;
END $$;

-- Klik menu (Analytics; db/klik_menu.sql): penghitung harian agregat. TANPA user id, IP, user agent, atau isi jawaban.
-- Aditif dan idempoten: database Preview dan Production SATU, aman dijalankan sebelum kode baru.
CREATE TABLE IF NOT EXISTS klik_menu_harian (
    tanggal  DATE    NOT NULL,   -- hari WIB
    menu_key TEXT    NOT NULL CHECK (menu_key ~ '^[a-z0-9_.-]{1,80}$'),
    peran    TEXT    NOT NULL CHECK (peran IN ('siswa', 'pengunjung')),
    jumlah   INTEGER NOT NULL CHECK (jumlah > 0),
    PRIMARY KEY (tanggal, menu_key, peran)
);
-- RLS aktif TANPA policy: hanya service_role (lewat fungsi di bawah) yang menyentuh tabel.
ALTER TABLE klik_menu_harian ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON klik_menu_harian FROM PUBLIC, anon, authenticated;

-- p_klik: {"<menu_key>": <jumlah 1..5>, ...}; daftar putih kunci ada di aplikasi.
CREATE OR REPLACE FUNCTION klik_menu_tambah(p_peran TEXT, p_klik JSONB)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    INSERT INTO klik_menu_harian AS k (tanggal, menu_key, peran, jumlah)
    SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date, e.key, p_peran, LEAST(e.value::int, 5)
    FROM jsonb_each_text(p_klik) AS e
    WHERE e.key ~ '^[a-z0-9_.-]{1,80}$' AND e.value ~ '^[1-9][0-9]{0,3}$'
    ORDER BY e.key
    LIMIT 30
    ON CONFLICT (tanggal, menu_key, peran) DO UPDATE SET jumlah = k.jumlah + EXCLUDED.jumlah
$$;

-- Jumlah per kunci dan peran untuk p_hari hari terakhir (termasuk hari ini).
CREATE OR REPLACE FUNCTION klik_menu_rekap(p_hari INT)
RETURNS TABLE (menu_key TEXT, peran TEXT, jumlah BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT k.menu_key, k.peran, sum(k.jumlah)::bigint
    FROM klik_menu_harian k
    WHERE k.tanggal > (now() AT TIME ZONE 'Asia/Jakarta')::date - p_hari
    GROUP BY k.menu_key, k.peran
$$;

-- Rekap harian klik disimpan PERMANEN atas keputusan Rio: fungsi ini tidak menghapus apa pun.
CREATE OR REPLACE FUNCTION klik_menu_bersihkan()
RETURNS INTEGER LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT 0
$$;

REVOKE ALL ON FUNCTION klik_menu_tambah(TEXT, JSONB), klik_menu_rekap(INT), klik_menu_bersihkan() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION klik_menu_tambah(TEXT, JSONB), klik_menu_rekap(INT), klik_menu_bersihkan() TO service_role;

-- Pengunjung unik harian (db/pengunjung_harian.sql).
-- SEMENTARA: sidik harian, dibuang sesudah 1-2 hari. PERMANEN: hanya angka agregat.
CREATE TABLE IF NOT EXISTS pengunjung_sidik_sementara (
    tanggal   DATE    NOT NULL,   -- hari WIB, sama dengan klik_menu_harian
    sidik     TEXT    NOT NULL CHECK (sidik ~ '^[0-9a-f]{64}$'),
    peran     TEXT    NOT NULL CHECK (peran IN ('siswa', 'pengunjung')),
    kunjungan INTEGER NOT NULL CHECK (kunjungan > 0),
    PRIMARY KEY (tanggal, sidik)
);
CREATE TABLE IF NOT EXISTS pengunjung_harian (
    tanggal         DATE    NOT NULL,
    peran           TEXT    NOT NULL CHECK (peran IN ('siswa', 'pengunjung')),
    pengunjung_unik INTEGER NOT NULL DEFAULT 0 CHECK (pengunjung_unik >= 0),
    total_kunjungan INTEGER NOT NULL DEFAULT 0 CHECK (total_kunjungan >= 0),
    kunjungan_1     INTEGER NOT NULL DEFAULT 0 CHECK (kunjungan_1 >= 0),
    kunjungan_2     INTEGER NOT NULL DEFAULT 0 CHECK (kunjungan_2 >= 0),
    kunjungan_3     INTEGER NOT NULL DEFAULT 0 CHECK (kunjungan_3 >= 0),
    kunjungan_4plus INTEGER NOT NULL DEFAULT 0 CHECK (kunjungan_4plus >= 0),
    PRIMARY KEY (tanggal, peran)
);
-- RLS aktif TANPA policy: hanya service_role yang menyentuh tabel.
ALTER TABLE pengunjung_sidik_sementara ENABLE ROW LEVEL SECURITY;
ALTER TABLE pengunjung_harian ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pengunjung_sidik_sementara, pengunjung_harian FROM PUBLIC, anon, authenticated;
GRANT SELECT ON pengunjung_harian, klik_menu_harian TO service_role;

CREATE OR REPLACE FUNCTION pengunjung_bersihkan_sementara()
RETURNS INTEGER LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    WITH hapus AS (
        DELETE FROM pengunjung_sidik_sementara WHERE tanggal < (now() AT TIME ZONE 'Asia/Jakarta')::date - 1 RETURNING 1
    )
    SELECT count(*)::int FROM hapus
$$;

-- Atomik: upsert sidik mengunci barisnya, jadi kiriman bersamaan mendapat urutan 1, 2, 3, ...
-- Peran mengikuti kunjungan pertama sidik itu pada hari tersebut.
CREATE OR REPLACE FUNCTION pengunjung_catat(p_tanggal DATE, p_sidik TEXT, p_peran TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    n INTEGER;
    r TEXT;
    hari_baru INTEGER;
BEGIN
    INSERT INTO pengunjung_sidik_sementara AS s (tanggal, sidik, peran, kunjungan)
    VALUES (p_tanggal, p_sidik, p_peran, 1)
    ON CONFLICT (tanggal, sidik) DO UPDATE SET kunjungan = s.kunjungan + 1
    RETURNING s.kunjungan, s.peran INTO n, r;

    INSERT INTO pengunjung_harian (tanggal, peran) VALUES (p_tanggal, r) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS hari_baru = ROW_COUNT;

    UPDATE pengunjung_harian SET
        pengunjung_unik = pengunjung_unik + (n = 1)::int,
        total_kunjungan = total_kunjungan + 1,
        kunjungan_1     = kunjungan_1 + (n = 1)::int - (n = 2)::int,
        kunjungan_2     = kunjungan_2 + (n = 2)::int - (n = 3)::int,
        kunjungan_3     = kunjungan_3 + (n = 3)::int - (n = 4)::int,
        kunjungan_4plus = kunjungan_4plus + (n = 4)::int
    WHERE tanggal = p_tanggal AND peran = r;

    -- Sekali per hari per peran (saat baris harian baru dibuat): buang sidik lama, tanpa cron.
    IF hari_baru = 1 THEN
        PERFORM pengunjung_bersihkan_sementara();
    END IF;
END $$;

CREATE OR REPLACE FUNCTION pengunjung_bulan()
RETURNS TABLE (bulan TEXT) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT DISTINCT to_char(tanggal, 'YYYY-MM') FROM pengunjung_harian
$$;

CREATE OR REPLACE FUNCTION klik_menu_bulan()
RETURNS TABLE (bulan TEXT) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT DISTINCT to_char(tanggal, 'YYYY-MM') FROM klik_menu_harian
$$;

REVOKE ALL ON FUNCTION pengunjung_bersihkan_sementara(), pengunjung_catat(DATE, TEXT, TEXT), pengunjung_bulan(), klik_menu_bulan() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pengunjung_bersihkan_sementara(), pengunjung_catat(DATE, TEXT, TEXT), pengunjung_bulan(), klik_menu_bulan() TO service_role;

-- Harga coret kelas (db/harga_coret_kelas.sql): tampilan pemasaran saja.
ALTER TABLE kelas ADD COLUMN IF NOT EXISTS harga_coret INTEGER;
DO $$ BEGIN
    ALTER TABLE kelas ADD CONSTRAINT kelas_harga_coret_positif CHECK (harga_coret IS NULL OR harga_coret > 0);
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
