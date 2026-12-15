-- Verifikasi sesudah db/add_latihan_3b1.sql di-COMMIT (hanya membaca). Satu baris hasil per pemeriksaan; semuanya harus "OK".

SELECT 'enum paket_latihan' AS pemeriksaan,
       CASE WHEN EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
                         WHERE t.typname = 'payment_item_type' AND e.enumlabel = 'paket_latihan') THEN 'OK' ELSE 'KURANG' END AS hasil
UNION ALL
SELECT 'kolom ' || c.t || '.' || c.k, CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns i
                                                         WHERE i.table_schema = 'public' AND i.table_name = c.t AND i.column_name = c.k) THEN 'OK' ELSE 'KURANG' END
FROM (VALUES ('payments', 'item_snapshot'), ('enrollments', 'tanggal_daftar_awal'), ('kode_promo', 'berlaku_paket_latihan')) AS c(t, k)
UNION ALL
SELECT 'tabel ' || t, CASE WHEN to_regclass('public.' || t) IS NOT NULL THEN 'OK' ELSE 'KURANG' END
FROM unnest(ARRAY['permintaan_refund', 'pembayaran_anomali', 'pemakaian_kode_promo', 'kode_promo_paket_produk']) AS t
UNION ALL
SELECT 'RLS ' || c.relname, CASE WHEN c.relrowsecurity THEN 'OK' ELSE 'MATI' END
FROM pg_class c WHERE c.relname IN ('permintaan_refund', 'pembayaran_anomali', 'pemakaian_kode_promo', 'kode_promo_paket_produk')
UNION ALL
SELECT 'fungsi ' || f, CASE WHEN (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                                  WHERE n.nspname = 'public' AND p.proname = f) = 1 THEN 'OK' ELSE 'KURANG/GANDA' END
FROM unnest(ARRAY['catat_pembayaran_anomali', 'pembayaran_anomali_selesai', 'tutup_anomali_otomatis', 'pakai_kode_promo', 'latihan_promo_berlaku',
                  'latihan_fulfill_pembayaran', 'refund_ajukan', 'refund_putuskan', 'refund_tandai_selesai',
                  'enrollment_aktifkan_ulang', 'latihan_hapus_produk', 'latihan_sambungan', 'latihan_akhir_bonus',
                  'latihan_akhir_bonus_asli', 'latihan_anonimkan_akun']) AS f
UNION ALL
SELECT 'EXECUTE tertutup ' || p.proname, CASE WHEN has_function_privilege('anon', p.oid, 'EXECUTE')
                                                   OR has_function_privilege('authenticated', p.oid, 'EXECUTE') THEN 'TERBUKA' ELSE 'OK' END
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('latihan_fulfill_pembayaran', 'refund_ajukan', 'refund_putuskan', 'refund_tandai_selesai',
                                             'pakai_kode_promo', 'catat_pembayaran_anomali', 'tutup_anomali_otomatis', 'enrollment_aktifkan_ulang')
UNION ALL
SELECT 'indeks ' || i, CASE WHEN to_regclass('public.' || i) IS NOT NULL THEN 'OK' ELSE 'KURANG' END
FROM unnest(ARRAY['uq_permintaan_refund_aktif', 'uq_pembayaran_anomali_terbuka', 'uq_latihan_akses_payment_subtes']) AS i
ORDER BY 1;

-- Informasi (bukan pass/fail): harapan sesudah rilis awal semuanya 0 sampai PR 3b-2 membuka jalur beli.
SELECT (SELECT count(*) FROM payments WHERE item_type::text = 'paket_latihan') AS pembayaran_paket_latihan,
       (SELECT count(*) FROM permintaan_refund WHERE status IN ('diajukan', 'disetujui')) AS refund_aktif,
       (SELECT count(*) FROM pembayaran_anomali WHERE selesai_pada IS NULL) AS anomali_terbuka,
       (SELECT count(*) FROM enrollments WHERE tanggal_daftar_awal IS NOT NULL) AS pendaftaran_direset;
