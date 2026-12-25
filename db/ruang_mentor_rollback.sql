-- Pembatalan db/ruang_mentor.sql. MENGHAPUS daftar materi dan seluruh log Ruang Mentor.
-- Bucket 'materi-subtes' beserta berkasnya TIDAK dihapus dari SQL: hapus lewat Dashboard Storage bila perlu.
DROP TABLE IF EXISTS ruang_mentor_log;
DROP TABLE IF EXISTS materi_subtes;
