-- Soal kembar yang SUDAH ada di bank — HANYA BACA, satu SELECT, untuk ditinjau manual. Tidak menghapus apa pun.
-- Kembar = tipe, redaksi, teks bacaan, pilihan/pernyataan berurutan, dan label kolom sama setelah spasi dirapikan
-- (kapital & tanda baca dibedakan). Soal diarsipkan tidak ikut; versi-versi satu soal (keluarga) dihitung sekali.
WITH p(spasi) AS (
    VALUES ('[[:space:]\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+')
),
ciri AS (
    SELECT id::text AS media_id, concat_ws(' ', mime, ukuran_byte, lebar, tinggi) AS ciri FROM soal_media
),
soal AS (
    SELECT b.id, b.keluarga_id, b.versi, b.status, b.created_at, u.nama AS penulis, s.nama AS subtes,
           md5(jsonb_build_array(
               b.tipe,
               btrim(regexp_replace(b.redaksi, p.spasi, ' ', 'g')),
               (SELECT jsonb_agg(m.ciri ORDER BY strpos(b.redaksi, '{{' || (g->>'kode') || '}}'))
                FROM jsonb_array_elements(coalesce(b.konten->'gambar', '[]')) g
                JOIN ciri m ON m.media_id = g->>'media_id'
                WHERE strpos(b.redaksi, '{{' || (g->>'kode') || '}}') > 0),
               (SELECT btrim(regexp_replace(string_agg(
                           coalesce(x->>'teks', m.ciri, (x - 'jenis')::text), ' ' ORDER BY n), p.spasi, ' ', 'g'))
                FROM soal_stimulus st
                CROSS JOIN jsonb_array_elements(st.konten->'blok') WITH ORDINALITY AS t(x, n)
                LEFT JOIN ciri m ON m.media_id = x->>'media_id'
                WHERE st.id = b.stimulus_id),
               (SELECT jsonb_agg(btrim(regexp_replace(o->>'teks', p.spasi, ' ', 'g')) ORDER BY n)
                FROM jsonb_array_elements(coalesce(
                         b.konten->(CASE b.tipe WHEN 'majemuk_kompleks' THEN 'pernyataan' ELSE 'opsi' END), '[]'))
                     WITH ORDINALITY AS t(o, n)),
               (SELECT jsonb_agg(btrim(regexp_replace(l, p.spasi, ' ', 'g')) ORDER BY n)
                FROM jsonb_array_elements_text(coalesce(b.konten->'label_kolom', '[]')) WITH ORDINALITY AS t(l, n)
                WHERE b.tipe = 'majemuk_kompleks')
           )::text) AS sidik
    FROM soal_bank b
    CROSS JOIN p
    JOIN users u ON u.id = b.penulis_id
    JOIN subtes s ON s.id = b.subtes_id
    WHERE b.status <> 'diarsipkan'
),
unik AS (
    SELECT DISTINCT ON (sidik, keluarga_id) * FROM soal ORDER BY sidik, keluarga_id, versi DESC
),
kelompok AS (
    SELECT count(*)::int AS jumlah, min(created_at) AS awal,
           jsonb_agg(jsonb_build_object('id', id, 'status', status, 'penulis', penulis, 'subtes', subtes,
                                        'dibuat', created_at) ORDER BY created_at, id) AS anggota
    FROM unik GROUP BY sidik HAVING count(*) > 1
),
ringkas AS (
    SELECT count(*)::int AS jumlah_kelompok, coalesce(sum(jumlah - 1), 0)::int AS jumlah_soal_berlebih FROM kelompok
)
SELECT r.jumlah_kelompok, r.jumlah_soal_berlebih, k.jumlah, k.anggota
FROM ringkas r
LEFT JOIN LATERAL (SELECT * FROM kelompok ORDER BY jumlah DESC, awal LIMIT 20) k ON true
ORDER BY k.jumlah DESC NULLS LAST, k.awal;
