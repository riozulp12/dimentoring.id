-- Pembatalan db/impor_pemetaan_prodi.sql. Hanya baris yang ditulis impor DAN belum diubah Admin sesudahnya:
-- yang sebelumnya ada dikembalikan dari cadangan, yang baru disisipkan dihapus. Jalankan dengan "Run without RLS".

BEGIN;

CREATE TEMP TABLE _batal ON COMMIT DROP AS
SELECT p.nama_normal
  FROM pemetaan_prodi_kelompok p JOIN impor_pemetaan_prodi_daftar d USING (nama_normal)
 WHERE p.diperbarui_pada = d.ditulis_pada AND p.status = d.status AND p.kelompok_id IS NOT DISTINCT FROM d.kelompok_id;

UPDATE pemetaan_prodi_kelompok p
   SET kelompok_id = c.kelompok_id, status = c.status, diperbarui_oleh = c.diperbarui_oleh, diperbarui_pada = c.diperbarui_pada
  FROM impor_pemetaan_prodi_cadangan c
 WHERE p.nama_normal = c.nama_normal AND p.nama_normal IN (SELECT nama_normal FROM _batal);

DELETE FROM pemetaan_prodi_kelompok
 WHERE nama_normal IN (SELECT nama_normal FROM _batal)
   AND nama_normal NOT IN (SELECT nama_normal FROM impor_pemetaan_prodi_cadangan);

DROP TABLE impor_pemetaan_prodi_daftar, impor_pemetaan_prodi_cadangan;

COMMIT;
