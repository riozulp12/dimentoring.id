/**
 * db/fix_latihan_soal_baru_dulu.sql diuji di Postgres memori (lihat helpers/pgliteSkema). Skenario
 * urutan pemilihan soal dan latihan_soal_baru ditulis di db/test_latihan_soal_baru_dulu_DRYRUN.sql.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";

const PATCH = "db/fix_latihan_soal_baru_dulu";
const DRYRUN = "db/test_latihan_soal_baru_dulu_DRYRUN.sql";
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const fungsi = (berkas: string, nama = "latihan_mulai") =>
  new RegExp(String.raw`CREATE OR REPLACE FUNCTION ${nama}\([\s\S]*?\n(?:END )?\$\$;\n`).exec(baca(berkas))?.[0];

describe("soal baru dulu: statis", () => {
  it("hanya baris urutan yang berbeda dari 3a; rollback = 3a; schema.sql selaras", () => {
    const lama = fungsi("db/add_latihan_3a.sql")!.split("\n");
    const baru = fungsi(`${PATCH}.sql`)!.split("\n");
    const beda = baru.filter((b) => !lama.includes(b)).filter((b) => !b.trim().startsWith("--"));
    assert.equal(beda.length, 1, beda.join("\n"));
    assert.match(beda[0], /ORDER BY \(t\.kelompok = 0\) DESC, coalesce\(t\.ke <=/);
    assert.equal(fungsi(`${PATCH}_rollback.sql`), fungsi("db/add_latihan_3a.sql"));
    assert.equal(fungsi("db/schema.sql"), fungsi(`${PATCH}.sql`));
    assert.ok(fungsi(`${PATCH}.sql`, "latihan_soal_baru"));
    assert.equal(fungsi("db/schema.sql", "latihan_soal_baru"), fungsi(`${PATCH}.sql`, "latihan_soal_baru"));
    for (const b of [`${PATCH}.sql`, `${PATCH}_rollback.sql`]) {
      assert.match(baca(b), /^ROLLBACK;/m, b);
      assert.doesNotMatch(baca(b), /^COMMIT;/m, b);
    }
    assert.doesNotMatch(baca(`${PATCH}_verify.sql`).replace(/^--.*$/gm, ""), /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/);
  });
});

describe("soal baru dulu: di PGlite", { skip: !ADA_PGLITE && "PGLITE_DIR tidak diisi" }, () => {
  let db: Pg;
  const dryrun = () => db.exec(`BEGIN; ${readFileSync(DRYRUN, "utf8")} ROLLBACK;`).catch(async (galat) => {
    await db.exec("ROLLBACK");
    throw galat;
  });
  before(async () => {
    db = await buatDbSkema();
    // Stub PGlite memberi EXECUTE bawaan ke anon; di database asli tiap migrasi mencabutnya.
    await db.exec("REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role");
  });
  after(async () => {
    await db.close();
  });

  it("DRYRUN lulus di skema, sesudah rollback gagal, sesudah patch dijalankan dua kali lulus lagi; verify jalan", async () => {
    await dryrun();
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    await assert.rejects(dryrun(), /DRY-RUN GAGAL|latihan_soal_baru/);
    await jalankanPatch(db, `${PATCH}.sql`);
    await jalankanPatch(db, `${PATCH}.sql`);
    await dryrun();
    await db.exec(baca(`${PATCH}_verify.sql`));
    // Urutan lama (3a) dengan latihan_soal_baru tetap terpasang: skenario komposisi timpang harus gagal.
    await db.exec(fungsi("db/add_latihan_3a.sql")!);
    await assert.rejects(dryrun(), /B1: semua sedang sudah pernah/);
    await jalankanPatch(db, `${PATCH}.sql`);
  });

  // Aturan lain (kuota, akses, bonus, komposisi, klaim) tidak boleh berubah: skenario lama dijalankan di urutan baru.
  for (const lama of ["siswa", "akses", "akses_selamanya", "paket_daftar", "3a", "3b1", "3b2"]) {
    it(`DRY-RUN ${lama} tetap lulus`, async () => {
      await db.exec(`BEGIN; ${baca(`db/test_latihan_${lama}_DRYRUN.sql`)} ROLLBACK;`).catch(async (galat) => {
        await db.exec("ROLLBACK");
        throw galat;
      });
    });
  }
});
