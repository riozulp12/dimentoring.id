-- Verifikasi sesudah db/add_latihan_3b2.sql di-COMMIT (hanya membaca). Satu baris hasil per pemeriksaan; semuanya harus "OK".

SELECT 'kolom ' || c.t || '.' || c.k AS pemeriksaan,
       CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns i
                         WHERE i.table_schema = 'public' AND i.table_name = c.t AND i.column_name = c.k) THEN 'OK' ELSE 'KURANG' END AS hasil
FROM (VALUES ('payments', 'tautan_bayar'), ('pengaturan_latihan', 'harga_bayar_minimum'), ('pengaturan_latihan', 'ambang_metode_murah'),
             ('pengaturan_latihan', 'batasi_metode_murah'), ('pengaturan_latihan', 'maks_tagihan_menunggu')) AS c(t, k)
UNION ALL
SELECT 'baris pengaturan_latihan', CASE WHEN (SELECT count(*) FROM pengaturan_latihan) = 1 THEN 'OK' ELSE 'KURANG/GANDA' END
UNION ALL
SELECT 'fungsi ' || f, CASE WHEN (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                                  WHERE n.nspname = 'public' AND p.proname = f) = 1 THEN 'OK' ELSE 'KURANG/GANDA' END
FROM unnest(ARRAY['latihan_hitung_harga', 'latihan_sudah_punya', 'latihan_produk_dimiliki', 'latihan_siapkan_tagihan', 'latihan_catat_tagihan_gateway', 'latihan_gagalkan_tagihan',
                  'latihan_simpan_pengaturan_bayar', 'latihan_atur_promo_paket', 'kode_promo_paket_jaga_cakupan']) AS f
UNION ALL
SELECT 'EXECUTE tertutup ' || p.proname, CASE WHEN has_function_privilege('anon', p.oid, 'EXECUTE')
                                                   OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                                   OR NOT has_function_privilege('service_role', p.oid, 'EXECUTE') THEN 'TERBUKA/TAK ADA service_role' ELSE 'OK' END
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('latihan_hitung_harga', 'latihan_sudah_punya', 'latihan_produk_dimiliki', 'latihan_siapkan_tagihan', 'latihan_catat_tagihan_gateway',
                                             'latihan_gagalkan_tagihan', 'latihan_simpan_pengaturan_bayar', 'latihan_atur_promo_paket', 'kode_promo_paket_jaga_cakupan')
UNION ALL
SELECT 'trigger penjaga cakupan promo', CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_kode_promo_paket_jaga_cakupan' AND NOT tgisinternal) THEN 'OK' ELSE 'KURANG' END
UNION ALL
SELECT 'bendera aman: ' || b.k, CASE WHEN b.v THEN 'PERIKSA: menyala' ELSE 'OK' END
FROM (SELECT 'penjualan_aktif' AS k, coalesce((SELECT penjualan_aktif FROM pengaturan_latihan LIMIT 1), false) AS v
      UNION ALL SELECT 'batasi_metode_murah', coalesce((SELECT batasi_metode_murah FROM pengaturan_latihan LIMIT 1), false)) b
ORDER BY 1;

-- Informasi (bukan pass/fail).
SELECT (SELECT count(*) FROM payments WHERE item_type::text = 'paket_latihan' AND status::text = 'menunggu') AS tagihan_menunggu,
       (SELECT count(*) FROM payments WHERE item_type::text = 'paket_latihan' AND status::text = 'menunggu' AND gateway_reference IS NULL) AS tagihan_tanpa_gateway;
