-- Pembatalan db/rekap_ambassador.sql: buang dua fungsi baca-saja. Tidak ada data yang tersentuh.
-- Halaman "Rekap Ambassador" akan menampilkan galat muat sampai fungsinya dipasang lagi.

BEGIN;

DROP FUNCTION IF EXISTS rekap_ambassador(DATE, DATE, TEXT, INT, INT);
DROP FUNCTION IF EXISTS rekap_ambassador_diajak(UUID, DATE, DATE);

ROLLBACK; -- ganti jadi COMMIT
