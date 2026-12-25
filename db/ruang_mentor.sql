-- Ruang Mentor: materi PDF per subtes + log pembukaan. Aditif & idempoten.
-- Preview dan Production berbagi satu DB. Jalankan test_ruang_mentor_DRYRUN.sql dulu, lalu file ini,
-- lalu ruang_mentor_verify.sql. Jalankan SEBELUM deploy.
-- RLS aktif tanpa policy: hanya service_role.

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
