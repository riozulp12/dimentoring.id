-- Verifikasi (hanya baca) sesudah db/add_latihan_akses_selamanya.sql di-COMMIT. Jalankan per blok.

-- 1. Dua aturan CHECK yang baru: produk aktif cukup bertanggal opsional; akses bayar boleh tanpa berakhir_pada.
--    Harapan: produk TIDAK lagi memuat "berlaku_sampai IS NOT NULL"; akses memuat "'bayar'" pada aturan berakhir_pada.
SELECT conrelid::regclass AS tabel, conname, pg_get_constraintdef(oid) AS aturan
  FROM pg_constraint
 WHERE conname IN ('paket_latihan_produk_isi_valid', 'latihan_akses_isi_valid')
 ORDER BY 1;

-- 2. Tiga fungsi yang diganti: anon = false, authenticated = false, service_role = true di setiap baris.
SELECT p.oid::regprocedure AS fungsi,
       has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  AS service_role
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN ('paket_latihan_jaga_tanggal', 'latihan_akhir_akses', 'latihan_akses_berlaku')
 ORDER BY 1;

-- 3. Perilaku: kolom pertama harus NULL (tanpa batas), kolom kedua sebuah tanggal (akhir 2099-12-31 WIB).
SELECT latihan_akhir_akses(NULL, 30, now()) AS tanpa_tanggal_null,
       latihan_akhir_akses('2099-12-31', NULL, now()) AS bertanggal;

-- 4. Data: produk lama tetap bertanggal; jumlah akses bayar tanpa batas (0 sebelum ada pembelian).
SELECT (SELECT count(*) FROM paket_latihan_produk WHERE aktif AND berlaku_sampai IS NULL) AS produk_aktif_tanpa_tanggal,
       (SELECT count(*) FROM latihan_akses WHERE sumber = 'bayar' AND berakhir_pada IS NULL) AS akses_bayar_tanpa_batas,
       (SELECT count(*) FROM latihan_akses WHERE sumber = 'admin' AND berakhir_pada IS NULL) AS admin_tanpa_tanggal_harus_0;
