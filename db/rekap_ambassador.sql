-- Migration: dua fungsi BACA-SAJA untuk halaman Admin "Rekap Ambassador". Tidak ada tabel, kolom, atau data yang diubah.
-- Idempotent (CREATE OR REPLACE) dan kompatibel mundur: kode yang sedang tayang tidak memakainya (Preview & Production, satu database).
-- EXECUTE hanya untuk service_role; peran Admin dicek di rute API.
--
-- URUTAN: (1) db/test_rekap_ambassador_DRYRUN.sql, (2) file ini (ganti ROLLBACK terakhir jadi COMMIT),
--         (3) db/rekap_ambassador_verify.sql, (4) deploy kode. Pembatalan: db/rekap_ambassador_rollback.sql.

BEGIN;

CREATE OR REPLACE FUNCTION rekap_ambassador(p_dari DATE, p_sampai DATE, p_cari TEXT, p_limit INT, p_offset INT) RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH r AS (
        SELECT id, referrer_id, referee_id, status, ditandai_tinjau, tanggal_daftar
          FROM referrals
         WHERE (p_dari IS NULL OR tanggal_daftar >= p_dari::timestamp AT TIME ZONE 'Asia/Jakarta')
           AND (p_sampai IS NULL OR tanggal_daftar < (p_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
    ),
    ajak AS (
        -- 'tidak_valid' (perangkat sama atau ditolak Admin) tidak dihitung sebagai pendaftar maupun pembeli.
        SELECT r.referrer_id,
               count(*) FILTER (WHERE r.status <> 'tidak_valid') AS pendaftar,
               count(*) FILTER (WHERE r.status <> 'tidak_valid'
                   AND EXISTS (SELECT 1 FROM assessments a WHERE a.user_id = r.referee_id)) AS cek_peluang,
               count(*) FILTER (WHERE r.status <> 'tidak_valid'
                   AND EXISTS (SELECT 1 FROM payments p WHERE p.user_id = r.referee_id AND p.item_type = 'kelas' AND p.status = 'berhasil')) AS pembeli,
               count(*) FILTER (WHERE r.ditandai_tinjau
                   AND EXISTS (SELECT 1 FROM referral_rewards w WHERE w.referral_id = r.id AND w.status_pencairan = 'ditahan')) AS tinjauan,
               max(r.tanggal_daftar) AS terakhir
          FROM r GROUP BY r.referrer_id
    ),
    poin AS (
        SELECT r.referrer_id,
               sum(w.nominal_atau_poin) FILTER (WHERE w.status_pencairan IN ('tertunda', 'ditahan')) AS pending,
               sum(w.nominal_atau_poin) FILTER (WHERE w.status_pencairan = 'cair') AS aktif
          FROM r JOIN referral_rewards w ON w.referral_id = r.id AND w.penerima = 'referrer'
         GROUP BY r.referrer_id
    ),
    tukar AS (
        -- Penukaran tidak terikat ke referral: dihitung per akun menurut tanggal penukaran.
        SELECT user_id, sum(poin_terpakai) AS dicairkan
          FROM reward_redemptions
         WHERE status = 'selesai'
           AND (p_dari IS NULL OR tanggal >= p_dari::timestamp AT TIME ZONE 'Asia/Jakarta')
           AND (p_sampai IS NULL OR tanggal < (p_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
         GROUP BY user_id
    ),
    semua AS (
        SELECT u.id, u.nama, u.kode_referral AS kode, u.referral_click_count AS klik,
               coalesce(j.pendaftar, 0) AS pendaftar, coalesce(j.cek_peluang, 0) AS cek_peluang,
               coalesce(j.pembeli, 0) AS pembeli, coalesce(j.tinjauan, 0) AS tinjauan,
               coalesce(n.pending, 0) AS poin_pending, coalesce(n.aktif, 0) AS poin_aktif,
               coalesce(t.dicairkan, 0) AS poin_dicairkan, j.terakhir
          FROM users u
          LEFT JOIN ajak j ON j.referrer_id = u.id
          LEFT JOIN poin n ON n.referrer_id = u.id
          LEFT JOIN tukar t ON t.user_id = u.id
         -- Klik tidak bertanggal: akun yang hanya punya klik muncul bila periode kosong.
         WHERE j.referrer_id IS NOT NULL OR (p_dari IS NULL AND p_sampai IS NULL AND u.referral_click_count > 0)
    ),
    cocok AS (
        SELECT * FROM semua
         WHERE coalesce(btrim(p_cari), '') = ''
            OR strpos(lower(nama), lower(btrim(p_cari))) > 0
            OR strpos(lower(coalesce(kode, '')), lower(btrim(p_cari))) > 0
    ),
    halaman AS (
        SELECT * FROM cocok
         ORDER BY pembeli DESC, pendaftar DESC, klik DESC, nama, id
         LIMIT least(greatest(coalesce(p_limit, 25), 1), 100) OFFSET greatest(coalesce(p_offset, 0), 0)
    )
    SELECT jsonb_build_object(
        'total', (SELECT count(*) FROM cocok),
        'ringkasan', (SELECT jsonb_build_object(
                          'pengajak', count(*), 'pendaftar', coalesce(sum(pendaftar), 0), 'pembeli', coalesce(sum(pembeli), 0),
                          'poin_pending', coalesce(sum(poin_pending), 0), 'poin_aktif', coalesce(sum(poin_aktif), 0),
                          'poin_dicairkan', coalesce(sum(poin_dicairkan), 0))
                        FROM semua),
        'baris', (SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.pembeli DESC, h.pendaftar DESC, h.klik DESC, h.nama, h.id), '[]'::jsonb)
                    FROM halaman h));
$$;

CREATE OR REPLACE FUNCTION rekap_ambassador_diajak(p_referrer UUID, p_dari DATE, p_sampai DATE) RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.tanggal_daftar DESC, x.id), '[]'::jsonb)
      FROM (
        SELECT r.id, u.nama, u.nama_panggilan, r.status, r.tanggal_daftar,
               EXISTS (SELECT 1 FROM assessments a WHERE a.user_id = r.referee_id) AS cek_peluang,
               EXISTS (SELECT 1 FROM payments p WHERE p.user_id = r.referee_id AND p.item_type = 'kelas' AND p.status = 'berhasil') AS beli,
               w.nominal_atau_poin AS poin, w.status_pencairan AS status_poin
          FROM referrals r
          JOIN users u ON u.id = r.referee_id
          LEFT JOIN referral_rewards w ON w.referral_id = r.id AND w.penerima = 'referrer'
         WHERE r.referrer_id = p_referrer
           AND (p_dari IS NULL OR r.tanggal_daftar >= p_dari::timestamp AT TIME ZONE 'Asia/Jakarta')
           AND (p_sampai IS NULL OR r.tanggal_daftar < (p_sampai + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
         ORDER BY r.tanggal_daftar DESC, r.id
         LIMIT 500
      ) x;
$$;

REVOKE ALL ON FUNCTION rekap_ambassador(DATE, DATE, TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION rekap_ambassador(DATE, DATE, TEXT, INT, INT) TO service_role;
REVOKE ALL ON FUNCTION rekap_ambassador_diajak(UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION rekap_ambassador_diajak(UUID, DATE, DATE) TO service_role;

ROLLBACK; -- ganti jadi COMMIT setelah DRY-RUN lulus
