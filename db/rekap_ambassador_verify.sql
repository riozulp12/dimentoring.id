-- Verifikasi sesudah db/rekap_ambassador.sql di-COMMIT. Hanya baca.

-- KUERI 1. Harapan: 2 baris; definer = true, anon = false, authenticated = false, service_role = true.
SELECT proname, prosecdef AS definer,
       has_function_privilege('anon', oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', oid, 'EXECUTE') AS authenticated,
       has_function_privilege('service_role', oid, 'EXECUTE') AS service_role
  FROM pg_proc
 WHERE proname IN ('rekap_ambassador', 'rekap_ambassador_diajak')
 ORDER BY proname;

-- KUERI 2. Harapan: satu nilai JSON berisi total, ringkasan, dan baris (paling banyak 5).
SELECT rekap_ambassador(NULL, NULL, NULL, 5, 0);
