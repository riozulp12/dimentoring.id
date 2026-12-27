/**
 * Membangkitkan SQL referensi kelompok prodi dan grup mapel pendukung (migrasi, verify, DRY-RUN) dari JSON Kepmen.
 * Jalankan: npx tsx scripts/buat-seed-kelompok-prodi.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { uraiMapelKelompok } from "@/lib/shared/kelompokProdi/uraiMapel";

export interface SumberKepmen {
  meta: { mapel_unik: string[] };
  kelompok_prodi: {
    no: number;
    rumpun: string;
    kelompok_prodi: string;
    kurikulum_merdeka: string;
    k13: { IPA: string; IPS: string; BAHASA: string };
  }[];
}

export const BERKAS_SUMBER = "scripts/data/mapel_pendukung_snbp_kepmen102_2025.json";

export function uraiBaris(sumber: SumberKepmen) {
  return sumber.kelompok_prodi.map((k) => {
    const teks = [k.kurikulum_merdeka, k.k13.IPA, k.k13.IPS, k.k13.BAHASA];
    const hasil = teks.map((t) => uraiMapelKelompok(t, sumber.meta.mapel_unik));
    return {
      id: k.no,
      rumpun: k.rumpun,
      nama: k.kelompok_prodi,
      teks,
      calon: hasil.map((h) => h.calon),
      grup: hasil.map((h) => h.grup),
      maks: Math.max(...hasil.map((h) => h.maks)),
      bebas: hasil.some((h) => h.bebas),
      perluTinjau: hasil.some((h) => h.perluTinjau),
    };
  });
}

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const larik = (a: string[]) => (a.length ? `ARRAY[${a.map(q).join(", ")}]::text[]` : "'{}'::text[]");

function isiMigrasi(sumber: SumberKepmen): string {
  const baris = uraiBaris(sumber).map(
    (b) =>
      `    (${b.id}, ${q(b.rumpun)}, ${q(b.nama)}, ${b.teks.map(q).join(", ")}, ${b.calon.map(larik).join(", ")}, ${b.maks}, ${b.bebas}, ${b.perluTinjau})`,
  );
  return `CREATE TABLE IF NOT EXISTS ref_kelompok_prodi (
    id                    SMALLINT PRIMARY KEY CHECK (id BETWEEN 1 AND 59), -- nomor di Lampiran Kepmen
    rumpun                TEXT NOT NULL,
    nama                  TEXT NOT NULL,
    mapel_merdeka_teks    TEXT NOT NULL,
    mapel_k13_ipa_teks    TEXT NOT NULL,
    mapel_k13_ips_teks    TEXT NOT NULL,
    mapel_k13_bahasa_teks TEXT NOT NULL,
    mapel_calon_merdeka    TEXT[] NOT NULL,
    mapel_calon_k13_ipa    TEXT[] NOT NULL,
    mapel_calon_k13_ips    TEXT[] NOT NULL,
    mapel_calon_k13_bahasa TEXT[] NOT NULL,
    maks_mapel            SMALLINT NOT NULL DEFAULT 2 CHECK (maks_mapel BETWEEN 1 AND 2),
    bebas                 BOOLEAN NOT NULL DEFAULT false,
    perlu_tinjau          BOOLEAN NOT NULL DEFAULT false,
    diverifikasi_manusia  BOOLEAN NOT NULL DEFAULT false,
    sumber                TEXT NOT NULL DEFAULT 'Kepmendikdasmen 102/M/2025'
);

CREATE TABLE IF NOT EXISTS pemetaan_prodi_kelompok (
    nama_normal     TEXT PRIMARY KEY,
    kelompok_id     SMALLINT REFERENCES ref_kelompok_prodi(id), -- NULL = belum
    status          TEXT NOT NULL CHECK (status IN ('otomatis', 'tinjau', 'manual', 'tanpa_kelompok')),
    diperbarui_oleh UUID,
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE ref_kelompok_prodi ENABLE ROW LEVEL SECURITY;
ALTER TABLE pemetaan_prodi_kelompok ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ref_kelompok_prodi, pemetaan_prodi_kelompok FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE ON TABLE ref_kelompok_prodi TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE pemetaan_prodi_kelompok TO service_role;

INSERT INTO ref_kelompok_prodi (
    id, rumpun, nama, mapel_merdeka_teks, mapel_k13_ipa_teks, mapel_k13_ips_teks, mapel_k13_bahasa_teks,
    mapel_calon_merdeka, mapel_calon_k13_ipa, mapel_calon_k13_ips, mapel_calon_k13_bahasa,
    maks_mapel, bebas, perlu_tinjau
) VALUES
${baris.join(",\n")}
ON CONFLICT (id) DO NOTHING; -- jangan menimpa suntingan manual`;
}

const KEPALA = "-- DIBANGKITKAN oleh scripts/buat-seed-kelompok-prodi.ts, jangan disunting langsung.";

const KOLOM_GRUP = ["mapel_grup_merdeka", "mapel_grup_k13_ipa", "mapel_grup_k13_ips", "mapel_grup_k13_bahasa"];
const KOLOM_PILIHAN: [string, string][] = [
  ["nilai_akhir", "NUMERIC(5,2)"],
  ["nilai_akhir_w70", "NUMERIC(5,2)"],
  ["p_nilai", "NUMERIC(5,2)"],
  ["p_sumber", "TEXT CHECK (p_sumber IN ('mapel_pendukung', 'smk', 'asumsi_sama_dengan_rapor'))"],
  ["p_mapel", "JSONB"],
];
const tambahKolom = (tabel: string, kolom: [string, string][]) =>
  `ALTER TABLE ${tabel}\n${kolom.map(([n, t]) => `    ADD COLUMN IF NOT EXISTS ${n} ${t}`).join(",\n")};`;

function isiGrupSql(sumber: SumberKepmen): string {
  const baris = uraiBaris(sumber).map(
    (b) => `    (${b.id}, ${b.grup.map((g) => `${q(JSON.stringify(g))}::jsonb`).join(", ")})`,
  );
  return `${tambahKolom("assessment_pilihan", KOLOM_PILIHAN)}

${tambahKolom("ref_kelompok_prodi", KOLOM_GRUP.map((k) => [k, "JSONB"]))}

-- Hanya mengisi kolom grup yang masih kosong (suntingan manual tidak ditimpa).
UPDATE ref_kelompok_prodi AS r SET
${KOLOM_GRUP.map((k) => `    ${k} = COALESCE(r.${k}, v.${k})`).join(",\n")}
FROM (VALUES
${baris.join(",\n")}
) AS v (id, ${KOLOM_GRUP.join(", ")})
WHERE r.id = v.id AND (${KOLOM_GRUP.map((k) => `r.${k} IS NULL`).join(" OR ")});`;
}

export function sqlGrupMigrasi(sumber: SumberKepmen): string {
  return `${KEPALA}
-- Nilai mapel pendukung per pilihan prodi (Tahap 2 PR 2). Aditif, idempoten, kompatibel dengan kode lama.
-- Butuh db/kelompok_prodi_snbp.sql sudah dijalankan. Preview dan Production berbagi satu DB.
-- Urutan: test_mapel_pendukung_pilihan_DRYRUN.sql, file ini (ganti ROLLBACK jadi COMMIT), mapel_pendukung_pilihan_verify.sql.

BEGIN;

${isiGrupSql(sumber)}

ROLLBACK;  -- ganti menjadi COMMIT; setelah DRY-RUN lulus.
`;
}

/** Satu baris per pemeriksaan; dipakai verify dan DRY-RUN. */
function cekSql(sumber: SumberKepmen): string {
  const sel = KOLOM_GRUP.map((k) => `SELECT id, bebas, ${k} AS grup, ${k.replace("grup", "calon")} AS calon FROM ref_kelompok_prodi`);
  return `WITH sel AS (
    ${sel.join("\n    UNION ALL ")}
)
SELECT 'kolom baru ada' AS cek, count(*) = ${KOLOM_PILIHAN.length + KOLOM_GRUP.length} AS lulus FROM information_schema.columns
 WHERE table_schema = 'public' AND (
       (table_name = 'assessment_pilihan' AND column_name IN (${KOLOM_PILIHAN.map(([n]) => q(n)).join(", ")}))
    OR (table_name = 'ref_kelompok_prodi' AND column_name IN (${KOLOM_GRUP.map(q).join(", ")})))
UNION ALL
SELECT '236 sel punya grup (kecuali sel bebas)',
       count(*) = 236 AND bool_and(COALESCE(jsonb_array_length(grup) > 0 OR (bebas AND cardinality(calon) = 0), false)) FROM sel
UNION ALL
SELECT 'nama mapel di grup dikenal', NOT EXISTS (
    SELECT 1 FROM sel, jsonb_array_elements(sel.grup) g, jsonb_array_elements_text(g) m
     WHERE m NOT IN (${sumber.meta.mapel_unik.map(q).join(", ")}))`;
}

const BARIS_LAMA = `SELECT id, md5(ROW(assessment_id, urutan_pilihan, ptn_jurusan_id, keketatan_score, keketatan_label,
    peluang_score, peluang_label, is_rekomendasi)::text) AS sidik FROM assessment_pilihan`;

export function sqlGrupVerify(sumber: SumberKepmen): string {
  return `${KEPALA}
-- Jalankan setelah migrasi di-COMMIT dan SEBELUM saklar SNBP_MAPEL_PENDUKUNG_AKTIF dinyalakan. Semua baris harus true.
${cekSql(sumber)}
UNION ALL
SELECT 'baris lama assessment_pilihan tidak terisi', NOT EXISTS (
    SELECT 1 FROM assessment_pilihan
     WHERE ${KOLOM_PILIHAN.map(([n]) => `${n} IS NOT NULL`).join(" OR ")});
`;
}

export function sqlGrupDryRun(sumber: SumberKepmen): string {
  return `${KEPALA}
-- DRY-RUN db/mapel_pendukung_pilihan.sql: selalu ROLLBACK. Berhasil = "Success. No rows returned".
-- Jalankan dengan Run without RLS (tabel kerja TEMP, jangan ditambahi RLS oleh editor).

BEGIN;

CREATE TEMP TABLE _pilihan_sebelum ON COMMIT DROP AS
${BARIS_LAMA};

${isiGrupSql(sumber)}

CREATE TEMP TABLE _cek_mapel ON COMMIT DROP AS
${cekSql(sumber)}
UNION ALL
SELECT 'baris lama assessment_pilihan tidak berubah', NOT EXISTS (
    (SELECT * FROM _pilihan_sebelum EXCEPT ${BARIS_LAMA})
    UNION ALL (${BARIS_LAMA} EXCEPT SELECT * FROM _pilihan_sebelum));

DO $$
DECLARE gagal TEXT;
BEGIN
    SELECT string_agg(cek, ', ') INTO gagal FROM _cek_mapel WHERE lulus IS NOT TRUE;
    IF gagal IS NOT NULL THEN RAISE EXCEPTION 'DRY-RUN gagal: %', gagal; END IF;
END $$;

ROLLBACK;
`;
}

export function sqlMigrasi(sumber: SumberKepmen): string {
  return `${KEPALA}
-- Referensi kelompok prodi SNBP (Kepmendikdasmen 102/M/2025) dan pemetaan nama prodi. Aditif & idempoten.
-- Preview dan Production berbagi satu DB. Urutan: test_kelompok_prodi_snbp_DRYRUN.sql, file ini (ganti ROLLBACK
-- jadi COMMIT), kelompok_prodi_snbp_verify.sql, lalu seed_pemetaan_prodi.sql.
-- RLS aktif tanpa policy: hanya service_role.

BEGIN;

${isiMigrasi(sumber)}

ROLLBACK;  -- ganti menjadi COMMIT; setelah DRY-RUN lulus.
`;
}

export function sqlDryRun(sumber: SumberKepmen): string {
  return `${KEPALA}
-- DRY-RUN db/kelompok_prodi_snbp.sql: selalu ROLLBACK. Berhasil = "Success. No rows returned".

BEGIN;

${isiMigrasi(sumber)}

CREATE TEMP TABLE _cek_kelompok (cek TEXT, lulus BOOLEAN) ON COMMIT DROP;
INSERT INTO _cek_kelompok
SELECT '59 baris id 1..59', count(*) = 59 AND min(id) = 1 AND max(id) = 59 FROM ref_kelompok_prodi
UNION ALL
SELECT 'RLS aktif', count(*) = 2 FROM pg_class
 WHERE oid IN ('ref_kelompok_prodi'::regclass, 'pemetaan_prodi_kelompok'::regclass) AND relrowsecurity
UNION ALL
SELECT 'tanpa policy', NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename IN ('ref_kelompok_prodi', 'pemetaan_prodi_kelompok'))
UNION ALL
SELECT 'anon/authenticated tanpa hak', NOT has_table_privilege('anon', 'ref_kelompok_prodi', 'SELECT')
   AND NOT has_table_privilege('authenticated', 'pemetaan_prodi_kelompok', 'SELECT');

DO $$
DECLARE gagal TEXT;
BEGIN
    SELECT string_agg(cek, ', ') INTO gagal FROM _cek_kelompok WHERE lulus IS NOT TRUE;
    IF gagal IS NOT NULL THEN RAISE EXCEPTION 'DRY-RUN gagal: %', gagal; END IF;
END $$;

ROLLBACK;
`;
}

if (process.argv[1]?.endsWith("buat-seed-kelompok-prodi.ts")) {
  const sumber = JSON.parse(readFileSync(BERKAS_SUMBER, "utf8")) as SumberKepmen;
  writeFileSync("db/kelompok_prodi_snbp.sql", sqlMigrasi(sumber));
  writeFileSync("db/test_kelompok_prodi_snbp_DRYRUN.sql", sqlDryRun(sumber));

  writeFileSync("db/mapel_pendukung_pilihan.sql", sqlGrupMigrasi(sumber));
  writeFileSync("db/mapel_pendukung_pilihan_verify.sql", sqlGrupVerify(sumber));
  writeFileSync("db/test_mapel_pendukung_pilihan_DRYRUN.sql", sqlGrupDryRun(sumber));
  for (const b of uraiBaris(sumber).filter((x) => x.perluTinjau)) console.log("perluTinjau:", b.id, b.nama, "|", b.teks.join(" | "));
}
