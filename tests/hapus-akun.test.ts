/**
 * Hapus akun dengan anonimisasi (db/hapus_akun_anonimkan.sql). Data uji dibuat sendiri.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";
import { NAMA_AKUN_DIHAPUS } from "@/lib/shared/akunDihapus";
import { maskNama } from "@/lib/shared/maskNama";

const PATCH = "db/hapus_akun_anonimkan";
const DRY = "db/test_hapus_akun_DRYRUN.sql";
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r/g, "");
const fungsi = (sql: string, nama: string) =>
  sql.match(new RegExp(`CREATE OR REPLACE FUNCTION ${nama}\\([\\s\\S]*?\\nEND \\$\\$;`))?.[0];

describe("hapus akun: berkas dan tampilan", () => {
  it("schema.sql dan DRY-RUN memuat fungsi yang sama persis dengan migrasi", () => {
    for (const nama of ["akun_hapus_pratinjau", "akun_hapus_eksekusi", "konversi_referral"]) {
      const dariPatch = fungsi(baca(`${PATCH}.sql`), nama);
      assert.ok(dariPatch, nama);
      assert.equal(fungsi(baca("db/schema.sql"), nama), dariPatch, `${nama} di schema.sql`);
      assert.equal(fungsi(baca(DRY), nama), dariPatch, `${nama} di DRY-RUN`);
    }
  });

  it("nama akun dihapus tidak disamarkan, dan sama dengan yang ditulis SQL", () => {
    assert.equal(maskNama({ nama: NAMA_AKUN_DIHAPUS, nama_panggilan: null }), "Akun dihapus");
    assert.ok(baca(`${PATCH}.sql`).includes(`('users', 'nama', quote_literal('${NAMA_AKUN_DIHAPUS}')`));
  });
});

describe("hapus akun: di PGlite", { skip: !ADA_PGLITE && "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  const satu = async <T = Record<string, unknown>>(sql: string, p?: unknown[]) => (await db.query<T>(sql, p)).rows[0];
  const adaFungsi = async () =>
    (await satu<{ ada: boolean }>("SELECT to_regprocedure('public.akun_hapus_eksekusi(uuid,boolean)') IS NOT NULL AS ada")).ada;

  before(async () => {
    db = await buatDbSkema();
    // schema.sql sudah memuat hasil akhir: kembali ke keadaan sebelum migrasi.
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    await db.exec("DROP TABLE akun_hapus_log; ALTER TABLE users DROP COLUMN dianonimkan_pada");
  });
  after(async () => db?.close());

  it("DRY-RUN lulus sebelum migrasi dan tidak meninggalkan apa pun", async () => {
    await db.exec(baca(DRY));
    assert.equal(await adaFungsi(), false);
    assert.equal((await satu<{ n: number }>("SELECT count(*)::int AS n FROM users")).n, 0);
  });

  it("migrasi idempoten, verify semua lulus, DRY-RUN lulus sesudahnya", async () => {
    await jalankanPatch(db, `${PATCH}.sql`);
    await jalankanPatch(db, `${PATCH}.sql`);
    const cek = (await db.query<{ cek: string; lulus: boolean }>(baca(`${PATCH}_verify.sql`))).rows;
    assert.equal(cek.length, 5);
    assert.deepEqual(cek.filter((c) => !c.lulus), []);
    await db.exec(baca(DRY));
  });

  it("Admin satu-satunya ditolak; mentor lain dicabut perannya dan profilnya dikosongkan", async () => {
    const akun = async (email: string) =>
      (await satu<{ id: string }>("INSERT INTO users (nama, email) VALUES ('Uji', $1) RETURNING id", [email])).id;
    const admin = await akun("admin@contoh.invalid");
    await db.query("INSERT INTO user_roles (user_id, role_type, status) VALUES ($1, 'admin', 'active')", [admin]);
    await assert.rejects(db.query("SELECT akun_hapus_eksekusi($1)", [admin]), /Admin aktif/);
    const mentor = await akun("mentor@contoh.invalid");
    await db.query("INSERT INTO user_roles (user_id, role_type, status) VALUES ($1, 'mentor', 'active')", [mentor]);
    await db.query(
      "INSERT INTO mentor_profiles (user_id, asal_ptn, semester, jurusan, tampil_di_landing) VALUES ($1, 'PTN', 5, 'Jurusan', true)",
      [mentor],
    );
    await db.query("SELECT akun_hapus_eksekusi($1)", [mentor]);
    assert.deepEqual(
      await satu(
        `SELECT r.status::text AS peran, p.asal_ptn, p.tampil_di_landing AS tampil
           FROM user_roles r JOIN mentor_profiles p ON p.user_id = r.user_id WHERE r.user_id = $1`,
        [mentor],
      ),
      { peran: "rejected", asal_ptn: "-", tampil: false },
    );
  });

  it("kolom opsional hilang: dilaporkan file cek, pratinjau dan eksekusi tetap jalan", async () => {
    const cek = async () =>
      (await db.query<{ tabel: string; kolom: string; status: string }>(baca(`${PATCH}_kolom_cek.sql`))).rows.map((r) => `${r.tabel}.${r.kolom}:${r.status}`);
    const awal = await cek();
    await db.exec(`ALTER TABLE users DROP COLUMN avatar_transparent_url;
      ALTER TABLE leads DROP COLUMN fbclid;
      ALTER TABLE mentor_profiles DROP COLUMN foto_landing_url`);
    assert.deepEqual(
      (await cek()).filter((k) => !awal.includes(k)),
      ["leads.fbclid:HILANG", "mentor_profiles.foto_landing_url:HILANG", "users.avatar_transparent_url:opsional"],
    );
    const { id } = await satu<{ id: string }>(
      "INSERT INTO users (nama, email, no_wa) VALUES ('Uji', 'kolom@contoh.invalid', '081200000009') RETURNING id",
    );
    await db.query("INSERT INTO leads (nama, no_wa, user_id, sumber, consent_wa, consent_versi, consent_at) VALUES ('Uji', '6281200000009', $1, 'assessment_snbp', true, 'v1', now())", [id]);
    await db.query("SELECT akun_hapus_pratinjau($1)", [id]);
    await db.query("SELECT akun_hapus_eksekusi($1)", [id]);
    assert.deepEqual(
      await satu("SELECT u.nama, u.no_wa, l.nama AS lead FROM users u JOIN leads l ON l.user_id = u.id WHERE u.id = $1", [id]),
      { nama: NAMA_AKUN_DIHAPUS, no_wa: null, lead: NAMA_AKUN_DIHAPUS },
    );
  });

  it("tiga tabel opsional: dibersihkan bila ada; tanpa tabelnya DRY-RUN dan eksekusi tetap jalan", async () => {
    const TIGA = ["mentor_agensoal_mapping", "notifikasi_wa_log", "sso_token_eksternal"];
    const akun = async (email: string) =>
      (await satu<{ id: string }>("INSERT INTO users (nama, email) VALUES ('Uji', $1) RETURNING id", [email])).id;
    await jalankanPatch(db, "db/add_notifikasi_wa.sql");
    const ada = await akun("ada@contoh.invalid");
    await db.query("INSERT INTO mentor_agensoal_mapping (user_id, agensoal_identifier) VALUES ($1, 'uji')", [ada]);
    await db.query("INSERT INTO notifikasi_wa_log (user_id, kunci_kejadian, jenis) VALUES ($1, 'uji', 'uji')", [ada]);
    await db.query("INSERT INTO sso_token_eksternal (user_id, token, expired_at) VALUES ($1, 'uji', now())", [ada]);
    await db.query("SELECT akun_hapus_eksekusi($1)", [ada]);
    for (const t of TIGA) {
      assert.equal((await satu<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`)).n, 0, t);
    }

    await db.exec(`DROP TABLE ${TIGA.join(", ")}`);
    const cek = (await db.query<{ tabel: string; kolom: string; status: string }>(baca(`${PATCH}_kolom_cek.sql`))).rows;
    assert.deepEqual(
      cek.filter((r) => TIGA.includes(r.tabel)).map((r) => `${r.tabel}:${r.status}`),
      TIGA.map((t) => `${t}:opsional`),
    );
    await db.exec(baca(DRY));
    const tanpa = await akun("tanpa@contoh.invalid");
    await db.query("SELECT akun_hapus_pratinjau($1)", [tanpa]);
    await db.query("SELECT akun_hapus_eksekusi($1)", [tanpa]);
  });

  it("rollback membuang fungsi, kolom dan log tetap ada", async () => {
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    assert.equal(await adaFungsi(), false);
    assert.equal((await satu<{ n: number }>("SELECT count(*)::int AS n FROM akun_hapus_log")).n, 4);
  });
});
