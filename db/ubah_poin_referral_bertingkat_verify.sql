-- Verifikasi sesudah db/ubah_poin_referral_bertingkat.sql di-COMMIT. Hanya baca.

-- KUERI 1. Harapan: kolom_ada = 1, rumus_baru = true, anon = false, service_role = true.
SELECT (SELECT count(*) FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'referral_rewards' AND column_name = 'sesi_dibeli') AS kolom_ada,
       position('hitung_poin_referral' IN prosrc) > 0 AS rumus_baru,
       has_function_privilege('anon', oid, 'EXECUTE') AS anon,
       has_function_privilege('service_role', oid, 'EXECUTE') AS service_role
  FROM pg_proc
 WHERE proname = 'konversi_referral';

-- KUERI 2. Harapan: 50/20, 150/60, 500/200, 500/200.
SELECT s AS sesi, h.poin_referrer, h.poin_referee
  FROM unnest(ARRAY[1, 3, 10, 15]) AS s, LATERAL hitung_poin_referral(s) AS h;

-- KUERI 3. Pembelian kelas lunas dalam 30 hari yang referralnya masih 'terdaftar' (konversi gagal / perlu diulang).
-- Harapan: 0 baris. sesi = 0 atau kosong berarti datanya perlu dibetulkan.
SELECT p.id AS payment_id, COALESCE(p.jumlah_sesi_dibeli, k.jumlah_sesi) AS sesi
  FROM referrals r
  JOIN payments p ON p.user_id = r.referee_id AND p.item_type = 'kelas' AND p.status = 'berhasil'
  LEFT JOIN kelas k ON k.id = p.item_id
 WHERE r.status = 'terdaftar' AND r.jenis = 'siswa' AND p.tanggal_lunas > now() - interval '30 days';
