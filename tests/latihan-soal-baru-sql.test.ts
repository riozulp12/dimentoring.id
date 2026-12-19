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

  it("DRYRUN berdiri sendiri: satu pernyataan DO, memuat salinan persis kedua fungsi, berakhir SIDR2", () => {
    for (const nama of ["latihan_mulai", "latihan_soal_baru"]) assert.equal(fungsi(DRYRUN, nama), fungsi(`${PATCH}.sql`, nama), nama);
    const sql = baca(DRYRUN).replace(/^--.*\n/gm, "").trim();
    assert.match(sql, /^DO \$dryrun\$\n[\s\S]*\nEND \$dryrun\$;$/);
    assert.match(sql, /RAISE EXCEPTION USING ERRCODE = 'SIDR2';\n  EXCEPTION WHEN SQLSTATE 'SIDR2' THEN NULL;\n  END;\nEND \$dryrun\$;$/);
  });
});

describe("soal baru dulu: di PGlite", { skip: !ADA_PGLITE && "PGLITE_DIR tidak diisi" }, () => {
  let db: Pg;
  /** Persis seperti di SQL Editor: isi file apa adanya, tanpa BEGIN/ROLLBACK tambahan. */
  const dryrun = (sql = baca(DRYRUN)) => db.exec(sql);
  /** Definisi fungsi terpasang + jumlah baris: DRYRUN tidak boleh mengubah satu pun. */
  const keadaan = async () =>
    (
      await db.query<{ k: string }>(`SELECT concat_ws('|',
          (SELECT string_agg(oid::regprocedure::text || md5(prosrc), ',' ORDER BY oid::regprocedure::text) FROM pg_proc
            WHERE proname IN ('latihan_mulai', 'latihan_soal_baru') OR proname LIKE 'sb\\_%'),
          (SELECT count(*) FROM users), (SELECT count(*) FROM subtes), (SELECT count(*) FROM soal_bank),
          (SELECT count(*) FROM kelas), (SELECT count(*) FROM latihan_sesi), (SELECT count(*) FROM latihan_akses)) AS k`)
    ).rows[0].k;
  before(async () => {
    db = await buatDbSkema();
    // Stub PGlite memberi EXECUTE bawaan ke anon; di database asli tiap migrasi mencabutnya.
    await db.exec("REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role");
  });
  after(async () => {
    await db.close();
  });

  it("DRYRUN lulus sebelum dan sesudah migrasi, dua kali, tanpa jejak permanen; patch dua kali; verify jalan", async () => {
    for (const siapkan of [`${PATCH}_rollback.sql`, `${PATCH}.sql`, `${PATCH}.sql`]) {
      await jalankanPatch(db, siapkan);
      const sebelum = await keadaan();
      await dryrun();
      await dryrun();
      assert.equal(await keadaan(), sebelum, siapkan);
    }
    await db.exec(baca(`${PATCH}_verify.sql`));
  });

  it("skenario bermakna: urutan lama di dalam DRYRUN gagal di B1 dan tidak meninggalkan apa pun", async () => {
    const lamaDiDalam = baca(DRYRUN).replace("ORDER BY (t.kelompok = 0) DESC, coalesce", "ORDER BY coalesce");
    const sebelum = await keadaan();
    await assert.rejects(dryrun(lamaDiDalam), /B1: semua sedang sudah pernah/);
    assert.equal(await keadaan(), sebelum);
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
