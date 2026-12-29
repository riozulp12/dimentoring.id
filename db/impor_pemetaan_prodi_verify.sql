-- Verifikasi sesudah db/impor_pemetaan_prodi.sql di-COMMIT. Hanya baca, satu query. Jalankan sebelum Admin
-- menyunting pemetaan lagi. Harapan: 636 baris impor, 0 belum ada, 0 masih tinjau, true pada cek terakhir.
SELECT 'jumlah baris impor' AS cek, count(*)::text AS hasil FROM impor_pemetaan_prodi_daftar
UNION ALL
SELECT 'dari daftar, belum ada di pemetaan', count(*)::text
  FROM impor_pemetaan_prodi_daftar d LEFT JOIN pemetaan_prodi_kelompok p USING (nama_normal) WHERE p.nama_normal IS NULL
UNION ALL
SELECT 'dari daftar, masih tinjau', count(*)::text
  FROM impor_pemetaan_prodi_daftar d JOIN pemetaan_prodi_kelompok p USING (nama_normal) WHERE p.status = 'tinjau'
UNION ALL
SELECT 'ditulis impor menjadi manual', count(*)::text
  FROM impor_pemetaan_prodi_daftar d JOIN pemetaan_prodi_kelompok p USING (nama_normal)
 WHERE d.ditulis_pada IS NOT NULL AND p.status = 'manual'
UNION ALL
SELECT 'ditulis impor menjadi tanpa_kelompok', count(*)::text
  FROM impor_pemetaan_prodi_daftar d JOIN pemetaan_prodi_kelompok p USING (nama_normal)
 WHERE d.ditulis_pada IS NOT NULL AND p.status = 'tanpa_kelompok'
UNION ALL
SELECT 'baris lama manual/otomatis/tanpa_kelompok tidak berubah', (NOT EXISTS (
    SELECT 1 FROM impor_pemetaan_prodi_cadangan c LEFT JOIN pemetaan_prodi_kelompok p USING (nama_normal)
     WHERE c.status <> 'tinjau'
       AND (p.nama_normal IS NULL OR (p.kelompok_id, p.status, p.diperbarui_oleh, p.diperbarui_pada)
                                     IS DISTINCT FROM (c.kelompok_id, c.status, c.diperbarui_oleh, c.diperbarui_pada))
))::text;
