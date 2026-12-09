/**
 * db/add_latihan_pemilihan.sql diuji di Postgres memori (lihat helpers/pgliteSkema). Skenario pemilihan
 * soal ditulis di db/test_latihan_siswa_DRYRUN.sql (prioritas, komposisi, revisi, pemanggil lama) dan
 * dijalankan utuh di sini.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, lepasDaftarPaket, type Pg } from "./helpers/pgliteSkema";

const PATCH = "db/add_latihan_pemilihan";
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const fungsi = (sql: string) => /CREATE OR REPLACE FUNCTION latihan_mulai\([\s\S]*?\nEND \$\$;\n/.exec(sql)?.[0];

describe("pemilihan soal: statis", () => {
  it("patch, rollback, dan schema.sql selaras; ROLLBACK bawaan; EXECUTE hanya service_role", () => {
    // schema.sql mengikuti versi terbaru (db/add_latihan_akses.sql, diperiksa di latihan-akses-sql.test.ts).
    assert.equal(fungsi(baca(`${PATCH}_rollback.sql`)), fungsi(baca("db/add_latihan_siswa.sql")));
    assert.equal(baca("db/schema.sql").match(/FUNCTION latihan_mulai\(/g)?.length, 1);
    for (const b of [`${PATCH}.sql`, `${PATCH}_rollback.sql`]) {
      const sql = baca(b);
      assert.match(sql, /^ROLLBACK;/m, b);
      assert.doesNotMatch(sql, /^COMMIT;/m, b);
      assert.match(sql, /^DROP FUNCTION IF EXISTS latihan_mulai\(/m, b);
      assert.match(sql, /^REVOKE ALL ON FUNCTION latihan_mulai\([^)]*\) FROM PUBLIC, anon, authenticated;/m, b);
      assert.match(sql, /^GRANT EXECUTE ON FUNCTION latihan_mulai\([^)]*\) TO service_role;/m, b);
    }
    assert.doesNotMatch(baca(`${PATCH}_verify.sql`).replace(/^--.*$/gm, ""), /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/);
  });
});

describe("pemilihan soal: patch di database", { skip: ADA_PGLITE ? false : "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  const versi = async () =>
    (
      await db.query<{ f: string; anon: boolean; layanan: boolean }>(
        `SELECT oid::regprocedure::text AS f, has_function_privilege('anon', oid, 'EXECUTE') AS anon,
                has_function_privilege('service_role', oid, 'EXECUTE') AS layanan
           FROM pg_proc WHERE proname = 'latihan_mulai'`,
      )
    ).rows.map((r) => [r.f, r.anon, r.layanan]);
  const LAMA = [["latihan_mulai(text,uuid,uuid,integer,integer)", false, true]];
  const BARU = [["latihan_mulai(text,uuid,uuid,integer,integer,jsonb)", false, true]];

  before(async () => {
    db = await buatDbSkema();
    await lepasDaftarPaket(db);
    await jalankanPatch(db, "db/add_latihan_akses_rollback.sql");
  });
  after(async () => db?.close());

  it("dari versi lama: patch dua kali menyisakan satu fungsi; rollback mengembalikan yang lama", async () => {
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    assert.deepEqual(await versi(), LAMA);
    await jalankanPatch(db, `${PATCH}.sql`);
    await jalankanPatch(db, `${PATCH}.sql`);
    assert.deepEqual(await versi(), BARU);
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    assert.deepEqual(await versi(), LAMA);
    await jalankanPatch(db, `${PATCH}.sql`);
  });

  it("file latihan siswa menolak dijalankan ulang di atas versi baru", async () => {
    await assert.rejects(db.exec(`BEGIN; ${baca("db/add_latihan_siswa.sql")}`), /sudah terpasang/);
    await db.exec("ROLLBACK");
    assert.deepEqual(await versi(), BARU);
  });

  it("DRY-RUN: prioritas, komposisi, revisi, pemanggil lama, dan skenario latihan lama lulus", async () => {
    await db.exec(`BEGIN; ${baca("db/test_latihan_siswa_DRYRUN.sql")} ROLLBACK;`);
  });
});
