/**
 * db/add_latihan_akses.sql diuji di Postgres memori (lihat helpers/pgliteSkema). Skenario hak akses,
 * penjaga harga, bonus kelas, dan log ditulis di db/test_latihan_akses_DRYRUN.sql dan dijalankan utuh di sini.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";

const PATCH = "db/add_latihan_akses";
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const fungsi = (sql: string, nama = "latihan_mulai") =>
  new RegExp(`CREATE OR REPLACE FUNCTION ${nama}\\([\\s\\S]*?\\nEND \\$\\$;\\n`).exec(sql)?.[0];

describe("akses latihan: statis", () => {
  it("patch, rollback, dan schema.sql selaras; ROLLBACK bawaan; verify hanya baca", () => {
    for (const n of ["latihan_mulai", "latihan_klaim_anon", "latihan_simpan_produk"]) {
      assert.equal(fungsi(baca("db/schema.sql"), n), fungsi(baca(`${PATCH}.sql`), n), n);
    }
    assert.equal(fungsi(baca(`${PATCH}_rollback.sql`)), fungsi(baca("db/add_latihan_pemilihan.sql")));
    assert.equal(baca("db/schema.sql").match(/FUNCTION latihan_mulai\(/g)?.length, 1);
    for (const b of [`${PATCH}.sql`, `${PATCH}_rollback.sql`]) {
      assert.match(baca(b), /^ROLLBACK;/m, b);
      assert.doesNotMatch(baca(b), /^COMMIT;/m, b);
    }
    assert.doesNotMatch(baca(`${PATCH}_verify.sql`).replace(/^--.*$/gm, ""), /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/);
  });
});

describe("akses latihan: patch di database", { skip: ADA_PGLITE ? false : "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  const satu = async <T>(sql: string) => (await db.query<T>(sql)).rows[0];
  const versi = async () =>
    (await db.query<{ f: string }>("SELECT oid::regprocedure::text AS f FROM pg_proc WHERE proname = 'latihan_mulai'")).rows.map((r) => r.f);

  before(async () => {
    db = await buatDbSkema();
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    await db.exec("INSERT INTO subtes (nama, kategori) SELECT 'Subtes ' || n, 'tps' FROM generate_series(1, 7) n");
  });
  after(async () => db?.close());

  it("dari versi lama: patch dua kali menyisakan satu fungsi dan seed tidak dobel", async () => {
    assert.deepEqual(await versi(), ["latihan_mulai(text,uuid,uuid,integer,integer,jsonb)"]);
    await jalankanPatch(db, `${PATCH}.sql`);
    await jalankanPatch(db, `${PATCH}.sql`);
    assert.deepEqual(await versi(), ["latihan_mulai(text,uuid,uuid,integer,integer,jsonb,text)"]);
    assert.deepEqual(
      await satu("SELECT count(*)::int AS n, count(*) FILTER (WHERE aktif OR harga_normal IS NOT NULL)::int AS terisi FROM paket_latihan_produk"),
      { n: 8, terisi: 0 },
    );
    assert.deepEqual(await satu("SELECT penjualan_aktif, ambang_sesi_bonus, bonus_hari_setelah_kelas FROM pengaturan_latihan"), {
      penjualan_aktif: false,
      ambang_sesi_bonus: 7,
      bonus_hari_setelah_kelas: 30,
    });
  });

  it("migrasi lama menolak dijalankan ulang di atas versi baru", async () => {
    for (const f of ["db/add_latihan_siswa.sql", "db/add_latihan_pemilihan.sql", "db/add_latihan_pemilihan_rollback.sql"]) {
      await assert.rejects(jalankanPatch(db, f), /sudah terpasang/, f);
    }
  });

  it("DRY-RUN akses: hak, kuota, kedaluwarsa, bayar, bonus kelas, penjaga harga, log", async () => {
    await db.exec(`BEGIN; ${baca("db/test_latihan_akses_DRYRUN.sql")} ROLLBACK;`);
  });

  it("DRY-RUN latihan lama tetap lulus (pemanggil lama, tanpa akses)", async () => {
    await db.exec(`BEGIN; ${baca("db/test_latihan_siswa_DRYRUN.sql")} ROLLBACK;`);
  });

  it("rollback mengembalikan versi lama; patch bisa dipasang lagi", async () => {
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    assert.deepEqual(await versi(), ["latihan_mulai(text,uuid,uuid,integer,integer,jsonb)"]);
    assert.deepEqual(await satu("SELECT to_regclass('public.latihan_akses') AS t"), { t: null });
    await jalankanPatch(db, `${PATCH}.sql`);
  });
});
