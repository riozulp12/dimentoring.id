-- Pop-up campaign: brosur gambar + tautan tujuan (PRD 7.5.7).
-- Aditif dan idempoten: database Preview dan Production SATU, aman dijalankan sebelum kode baru.
-- link_tujuan sudah ada (NOT NULL); "tanpa tautan" disimpan sebagai string kosong, jadi tidak diubah.
-- Jalankan di SQL Editor apa adanya (berakhir ROLLBACK = uji coba), lalu ganti baris akhir jadi COMMIT.
-- Verifikasi: db/campaign_brosur_verify.sql. Pembatalan: db/campaign_brosur_rollback.sql.

BEGIN;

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

ROLLBACK; -- ganti jadi COMMIT sesudah uji coba bersih
