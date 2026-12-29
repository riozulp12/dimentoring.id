-- Pembatalan db/leads_crm.sql. MENGHAPUS status kontak, log, dan templat. Kembalikan kode lebih dulu.
BEGIN;
DROP TRIGGER IF EXISTS kontak_lead_anonim_users ON users;
DROP TRIGGER IF EXISTS kontak_lead_anonim_leads ON leads;
DROP FUNCTION IF EXISTS kontak_lead_kosongkan_catatan();
DROP FUNCTION IF EXISTS kontak_lead_ubah(UUID, TEXT, UUID, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS templat_wa_simpan(UUID, TEXT, TEXT, TEXT, BOOLEAN, INT);
DROP TABLE IF EXISTS kontak_lead_log, kontak_lead, templat_wa;
COMMIT;
