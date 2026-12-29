-- CRM ringan Leads (PRD 7.4.6, tab Analytics > Leads): status kontak per siswa/lead, log, templat WhatsApp.
-- Aditif dan idempoten. Tabel lama tidak diubah; kode yang sedang jalan tidak terpengaruh.
--
-- PEMASANGAN: (1) file ini (ganti ROLLBACK di baris terakhir jadi COMMIT), (2) db/leads_crm_verify.sql.
-- Pembatalan: db/leads_crm_rollback.sql
--
-- Akses: RLS aktif tanpa policy. service_role hanya boleh SELECT; semua tulisan lewat fungsi di bawah,
-- yang memeriksa sendiri bahwa pelakunya Admin aktif.

BEGIN;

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

ROLLBACK;
