/**
 * db/add_latihan_akses.sql diuji di Postgres memori (lihat helpers/pgliteSkema). Skenario hak akses,
 * penjaga harga, bonus kelas, dan log ditulis di db/test_latihan_akses_DRYRUN.sql dan dijalankan utuh di sini.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { isianBerubah, muatIsianKartu, nilaiDariKartu, type IsianProduk } from "@/lib/shared/latihan/paket";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, lepasDaftarPaket, type Pg } from "./helpers/pgliteSkema";

const PATCH = "db/add_latihan_akses";
const SELAMANYA = "db/add_latihan_akses_selamanya";
const DAFTAR = "db/add_latihan_paket_daftar";
const TIGA_A = "db/add_latihan_3a";
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const fungsi = (sql: string, nama = "latihan_mulai") =>
  new RegExp(`CREATE OR REPLACE FUNCTION ${nama}\\([\\s\\S]*?\\nEND \\$\\$;\\n`).exec(sql)?.[0];

describe("akses latihan: statis", () => {
  it("patch, rollback, dan schema.sql selaras; ROLLBACK bawaan; verify hanya baca", () => {
    // latihan_simpan_produk sengaja berbeda dari migrasi PR 2 (diganti daftar paket, lalu 3a) dan latihan_mulai diganti 3a.
    assert.equal(fungsi(baca("db/schema.sql"), "latihan_klaim_anon"), fungsi(baca(`${PATCH}.sql`), "latihan_klaim_anon"));
    assert.equal(fungsi(baca("db/schema.sql")), fungsi(baca("db/fix_latihan_soal_baru_dulu.sql")), "latihan_mulai di schema.sql = migrasi terbaru");
    assert.notEqual(fungsi(baca(`${TIGA_A}.sql`)), fungsi(baca(`${PATCH}.sql`)), "3a benar-benar mengganti latihan_mulai");
    assert.equal(fungsi(baca(`${PATCH}_rollback.sql`)), fungsi(baca("db/add_latihan_pemilihan.sql")));
    assert.equal(baca("db/schema.sql").match(/FUNCTION latihan_mulai\(/g)?.length, 1);
    for (const b of [`${PATCH}.sql`, `${PATCH}_rollback.sql`]) {
      assert.match(baca(b), /^ROLLBACK;/m, b);
      assert.doesNotMatch(baca(b), /^COMMIT;/m, b);
    }
    assert.doesNotMatch(baca(`${PATCH}_verify.sql`).replace(/^--.*$/gm, ""), /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/);
  });

  it("migrasi selamanya: aditif, selaras dengan schema.sql, tidak menyentuh migrasi lama, urutan rilis tertulis", () => {
    const sql = (nama: string, tutup: string) =>
      new RegExp(`CREATE OR REPLACE FUNCTION ${nama}\\([\\s\\S]*?\\n${tutup};\\n`).exec(baca("db/schema.sql"))?.[0];
    for (const [nama, tutup] of [["paket_latihan_jaga_tanggal", "END \\$\\$"], ["latihan_akhir_akses", "\\$\\$"], ["latihan_akses_berlaku", "\\$\\$"]]) {
      const dariMigrasi = new RegExp(`CREATE OR REPLACE FUNCTION ${nama}\\([\\s\\S]*?\\n${tutup};\\n`).exec(baca(`${SELAMANYA}.sql`))?.[0];
      assert.ok(dariMigrasi, nama);
      assert.equal(sql(nama, tutup), dariMigrasi, `${nama} sama di schema.sql dan migrasi`);
    }
    for (const b of [`${SELAMANYA}.sql`, `${SELAMANYA}_rollback.sql`]) {
      assert.match(baca(b), /^ROLLBACK;/m, b);
      assert.doesNotMatch(baca(b), /^COMMIT;/m, b);
    }
    assert.match(baca(`${SELAMANYA}.sql`), /URUTAN RILIS: \(1\) jalankan migrasi SQL ini DULU[\s\S]*\(2\) baru push kode/);
    assert.doesNotMatch(baca(`${SELAMANYA}_verify.sql`).replace(/^--.*$/gm, ""), /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/);
    assert.doesNotMatch(baca("db/schema.sql"), /berlaku_sampai IS NOT NULL\)\)\n/, "schema.sql tanpa aturan wajib tanggal");
  });
});

describe("akses latihan: migrasi daftar paket (statis)", () => {
  const dariSkema = (nama: string) => new RegExp(String.raw`CREATE OR REPLACE FUNCTION ${nama}\([\s\S]*?\n(?:END )?\$\$;\n`).exec(baca("db/schema.sql"))?.[0];
  const dariMigrasi = (nama: string) => new RegExp(String.raw`CREATE OR REPLACE FUNCTION ${nama}\([\s\S]*?\n(?:END )?\$\$;\n`).exec(baca(`${DAFTAR}.sql`))?.[0];

  it("fungsi di schema.sql sama dengan migrasi; ROLLBACK bawaan; verify hanya baca; urutan rilis tertulis", () => {
    // paket_latihan_jaga_harga, latihan_simpan_produk, latihan_hapus_produk sudah diganti db/add_latihan_3a.sql (diuji di bawah).
    for (const nama of [
      "latihan_kunci_paket", "paket_latihan_jaga_himpunan", "latihan_beri_akses_admin", "latihan_cabut_akses", "latihan_produk_dijual",
    ]) {
      assert.ok(dariMigrasi(nama), `${nama} ada di migrasi`);
      assert.equal(dariSkema(nama), dariMigrasi(nama), `${nama} sama di schema.sql dan migrasi`);
    }
    for (const b of [`${DAFTAR}.sql`, `${DAFTAR}_rollback.sql`]) {
      assert.match(baca(b), /^ROLLBACK;/m, b);
      assert.doesNotMatch(baca(b), /^COMMIT;/m, b);
    }
    assert.match(baca(`${DAFTAR}.sql`), /URUTAN RILIS: \(1\) jalankan migrasi SQL ini DULU[\s\S]*\(2\) baru push kode/);
    assert.match(baca(`${DAFTAR}.sql`), /DRY-RUN sebelum COMMIT[\s\S]*test_latihan_paket_daftar_DRYRUN\.sql/);
    assert.doesNotMatch(baca(`${DAFTAR}_verify.sql`).replace(/^--.*$/gm, ""), /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/);
  });

  it("tidak menyentuh migrasi lama; schema.sql tanpa indeks unik lama; hanya service_role boleh menjalankan", () => {
    assert.doesNotMatch(baca(`${DAFTAR}.sql`), /CREATE (OR REPLACE )?FUNCTION latihan_mulai|CREATE TABLE IF NOT EXISTS latihan_akses \(/);
    assert.doesNotMatch(baca("db/schema.sql"), /CREATE UNIQUE INDEX IF NOT EXISTS uq_paket_latihan_aktif_(subtes|semua)/);
    assert.match(baca("db/schema.sql"), /'latihan_kunci_paket', 'paket_latihan_jaga_himpunan', 'latihan_hapus_produk', 'latihan_produk_dijual'/);
    assert.match(baca(`${DAFTAR}.sql`), /REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated/);
    assert.match(baca(`${DAFTAR}.sql`), /REVOKE ALL ON paket_latihan_produk_subtes FROM PUBLIC, anon, authenticated/);
  });
});

describe("akses latihan: migrasi 3a (statis)", () => {
  const dariSkema = (nama: string) => new RegExp(String.raw`CREATE OR REPLACE FUNCTION ${nama}\([\s\S]*?\n(?:END )?\$\$;\n`).exec(baca("db/schema.sql"))?.[0];
  const dariMigrasi = (nama: string) => new RegExp(String.raw`CREATE OR REPLACE FUNCTION ${nama}\([\s\S]*?\n(?:END )?\$\$;\n`).exec(baca(`${TIGA_A}.sql`))?.[0];

  it("fungsi di schema.sql sama dengan migrasi; ROLLBACK bawaan; verify hanya baca; urutan rilis dan DRY-RUN tertulis", () => {
    for (const nama of [
      "paket_latihan_jaga_bentrok", "latihan_simpan_produk", "latihan_hapus_produk", "latihan_anonimkan_akun",
      "latihan_log_anonim", "latihan_bonus_kuota", "latihan_masa_bonus", "latihan_bonus_terpakai", "latihan_bonus_sisa",
      "latihan_bonus_ringkas", "latihan_sumber_akses", "latihan_akhir_bonus_asli", "latihan_bonus_terpakai_sejak",
    ]) {
      assert.ok(dariMigrasi(nama), `${nama} ada di migrasi`);
      assert.equal(dariSkema(nama), dariMigrasi(nama), `${nama} sama di schema.sql dan migrasi`);
    }
    // latihan_mulai sudah diganti db/fix_latihan_soal_baru_dulu.sql (diperiksa di tes statis pertama berkas ini).
    for (const b of [`${TIGA_A}.sql`, `${TIGA_A}_rollback.sql`]) {
      assert.match(baca(b), /^ROLLBACK;/m, b);
      assert.doesNotMatch(baca(b), /^COMMIT;/m, b);
    }
    assert.match(baca(`${TIGA_A}.sql`), /URUTAN RILIS: \(1\) jalankan migrasi SQL ini DULU[\s\S]*\(2\) kode UI\/API SEGERA[\s\S]*kuota_bonus_habis[\s\S]*uji latihan GRATIS di Production[\s\S]*JANGAN jalankan ulang migrasi lama/);
    assert.match(baca(`${TIGA_A}.sql`), /DRY-RUN sebelum COMMIT[\s\S]*test_latihan_3a_DRYRUN\.sql/);
    assert.doesNotMatch(baca(`${TIGA_A}_verify.sql`).replace(/^--.*$/gm, ""), /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/);
  });

  it("penjaga harga hilang dari schema.sql dan migrasi; tidak menyentuh migrasi lama, pembayaran, atau webhook; hanya service_role", () => {
    const aktif = (b: string) => baca(b).replace(/^\s*--.*$/gm, "");
    for (const b of ["db/schema.sql", `${TIGA_A}.sql`]) {
      const kode = aktif(b).replace(/DROP (TRIGGER|FUNCTION) IF EXISTS[^;]*;/g, "").replace(/to_regprocedure\('[^']*'\)/g, "");
      assert.doesNotMatch(kode, /paket_latihan_jaga_harga|harga_melanggar|SQLSTATE 'LP001'/, b);
    }
    assert.doesNotMatch(aktif(`${TIGA_A}.sql`), /CREATE TABLE|fulfill|webhook|payments\s+SET|UPDATE payments/i);
    assert.match(baca(`${TIGA_A}.sql`), /REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated/);
    assert.match(baca(`${TIGA_A}_rollback.sql`), /CREATE TRIGGER trg_paket_latihan_jaga_harga/);
  });
});

describe("akses latihan: patch di database", { skip: ADA_PGLITE ? false : "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  const satu = async <T>(sql: string) => (await db.query<T>(sql)).rows[0];
  const versi = async () =>
    (await db.query<{ f: string }>("SELECT oid::regprocedure::text AS f FROM pg_proc WHERE proname = 'latihan_mulai'")).rows.map((r) => r.f);

  before(async () => {
    db = await buatDbSkema();
    await lepasDaftarPaket(db);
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

  it("migrasi selamanya: dua kali jalan, DRY-RUN lama (A1-A9, A7b/c) tetap lulus, lalu skenario S1-S9", async () => {
    // Skenario selamanya harus gagal di kode lama: produk aktif tanpa tanggal ditolak CHECK lama.
    await assert.rejects(
      db.exec(`INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, aktif)
               SELECT 'tanpa tanggal', 'subtes', id, 'hots', 1000, true FROM subtes LIMIT 1`),
      /paket_latihan_produk_isi_valid/,
    );
    await jalankanPatch(db, `${SELAMANYA}.sql`);
    await jalankanPatch(db, `${SELAMANYA}.sql`);
    await db.exec(`BEGIN; ${baca("db/test_latihan_akses_DRYRUN.sql")} ${baca("db/test_latihan_akses_selamanya_DRYRUN.sql")} ROLLBACK;`);
  });

  it("migrasi selamanya: rollback memulihkan aturan lama dan menolak bila ada data yang melanggar", async () => {
    await db.exec(`INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, aktif)
                   SELECT 'tanpa tanggal', 'subtes', id, 'hots', 1000, true FROM subtes LIMIT 1`);
    await assert.rejects(jalankanPatch(db, `${SELAMANYA}_rollback.sql`), /produk AKTIF tanpa berlaku_sampai/);
    await db.exec("DELETE FROM paket_latihan_produk WHERE nama = 'tanpa tanggal'");
    await jalankanPatch(db, `${SELAMANYA}_rollback.sql`);
    await assert.rejects(
      db.exec(`INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, aktif) SELECT 'x', 'subtes', id, 'hots', 1000, true FROM subtes LIMIT 1`),
      /paket_latihan_produk_isi_valid/,
    );
    await jalankanPatch(db, `${SELAMANYA}.sql`);
    await db.exec(`INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, aktif) SELECT 'ok', 'subtes', id, 'hots', 1000, true FROM subtes LIMIT 1`);
    await db.exec("DELETE FROM paket_latihan_produk WHERE nama = 'ok'");
  });

  it("migrasi daftar paket: dua kali jalan, seed utuh, DRY-RUN lama + selamanya tetap lulus, lalu D1-D10", async () => {
    const hitung = "SELECT count(*)::int AS n, count(*) FILTER (WHERE aktif OR harga_normal IS NOT NULL)::int AS terisi FROM paket_latihan_produk";
    // Aturan lama: paket gabungan ditolak CHECK.
    await assert.rejects(db.exec("INSERT INTO paket_latihan_produk (nama, cakupan, tingkat) VALUES ('g', 'pilihan', 'reguler')"), /paket_latihan_produk_isi_valid/);
    const seed = await satu(hitung);
    await jalankanPatch(db, `${DAFTAR}.sql`);
    await jalankanPatch(db, `${DAFTAR}.sql`);
    assert.deepEqual(await satu(hitung), seed, "delapan produk seed tidak berubah");
    assert.deepEqual(
      await satu("SELECT count(*)::int AS n FROM paket_latihan_produk WHERE diarsipkan_pada IS NOT NULL OR dijual_mulai IS NOT NULL OR cakupan = 'pilihan'"),
      { n: 0 },
    );
    await db.exec(
      `BEGIN; ${baca("db/test_latihan_akses_DRYRUN.sql")} ${baca("db/test_latihan_akses_selamanya_DRYRUN.sql")} ${baca("db/test_latihan_paket_daftar_DRYRUN.sql")} ROLLBACK;`,
    );
  });

  it("migrasi daftar paket: rollback menolak bila ada paket gabungan, lalu memulihkan aturan lama; bisa dipasang lagi", async () => {
    await db.exec(`WITH s AS (SELECT id FROM subtes ORDER BY nama LIMIT 2),
                        p AS (INSERT INTO paket_latihan_produk (nama, cakupan, tingkat) VALUES ('gab uji', 'pilihan', 'reguler') RETURNING id)
                   INSERT INTO paket_latihan_produk_subtes (produk_id, subtes_id) SELECT p.id, s.id FROM p, s`);
    await assert.rejects(jalankanPatch(db, `${DAFTAR}_rollback.sql`), /paket berjenis pilihan/);
    await db.exec("DELETE FROM paket_latihan_produk WHERE nama = 'gab uji'");
    await jalankanPatch(db, `${DAFTAR}_rollback.sql`);
    await jalankanPatch(db, `${DAFTAR}_rollback.sql`);
    await assert.rejects(db.exec("INSERT INTO paket_latihan_produk (nama, cakupan, tingkat) VALUES ('g', 'pilihan', 'reguler')"), /paket_latihan_produk_isi_valid/);
    const dua = `INSERT INTO paket_latihan_produk (nama, cakupan, subtes_id, tingkat, harga_normal, aktif)
                 SELECT 'kembar', 'subtes', id, 'hots', 1000, true FROM subtes ORDER BY nama LIMIT 1`;
    await db.exec(dua);
    await assert.rejects(db.exec(dua), /uq_paket_latihan_aktif_subtes/);
    await db.exec("DELETE FROM paket_latihan_produk WHERE nama = 'kembar'");
    assert.deepEqual(await satu("SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'latihan_akses_payment_id_key'"), { n: 1 });
    assert.deepEqual(await satu("SELECT to_regprocedure('public.latihan_hapus_produk(uuid,uuid)') IS NULL AS lepas"), { lepas: true });
    await db.exec(`BEGIN; ${baca("db/test_latihan_akses_DRYRUN.sql")} ${baca("db/test_latihan_akses_selamanya_DRYRUN.sql")} ROLLBACK;`);
    await jalankanPatch(db, `${DAFTAR}.sql`);
  });

  it("dua Admin, kartu sama: kartu usang tidak menimpa kolom yang tidak ia ubah (RPC asli)", async () => {
    const adm = (await satu<{ id: string }>(
      "INSERT INTO users (nama, email, password_hash) VALUES ('Admin uji', 'admin-uji-kartu@example.invalid', 'x') RETURNING id",
    ))!.id;
    await db.exec(`INSERT INTO user_roles (user_id, role_type, status) VALUES ('${adm}', 'admin', 'active')`);
    const baca = async (id: string) =>
      (await satu<{ harga_normal: number | null; berlaku_sampai: string | null; dijual_sampai: string | null; aktif: boolean }>(
        `SELECT harga_normal, berlaku_sampai::text, dijual_sampai::text, aktif FROM paket_latihan_produk WHERE id = '${id}'`,
      ))!;
    // Sama seperti API: camelCase -> kolom, hanya kunci yang dikirim.
    const kolom: Record<keyof IsianProduk, string> = {
      nama: "nama", hargaNormal: "harga_normal", hargaDiskon: "harga_diskon", berlakuSampai: "berlaku_sampai",
      dijualMulai: "dijual_mulai", dijualSampai: "dijual_sampai", durasiMinimumHari: "durasi_minimum_hari", aktif: "aktif",
    };
    const kirim = async (id: string, isian: Partial<IsianProduk>) =>
      (await satu<{ r: { status: string } }>(
        `SELECT latihan_simpan_produk('${adm}', '${id}', '${JSON.stringify(
          Object.fromEntries(Object.entries(isian).map(([k, v]) => [kolom[k as keyof IsianProduk], v])),
        )}'::jsonb) AS r`,
      ))!.r.status;
    const ids = (await db.query<{ id: string }>("SELECT id FROM paket_latihan_produk WHERE cakupan = 'subtes' ORDER BY nama LIMIT 2")).rows;

    // Kartu Admin 1 dan kartu Admin 2 memuat nilai yang sama (produk baru: kosong, nonaktif, tanpa tanggal berakhir).
    const dimuat: IsianProduk = {
      nama: "Latihan uji", hargaNormal: null, hargaDiskon: null, berlakuSampai: null, dijualMulai: null, dijualSampai: null, durasiMinimumHari: null, aktif: false,
    };
    const kartu = (isi: Partial<ReturnType<typeof muatIsianKartu>>) => ({ ...muatIsianKartu(dimuat), ...isi });
    // Admin 1: harga + aktif TANPA tanggal berakhir. Admin 2 (kartu usang): hanya mengubah "penjualan ditutup".
    const admin1 = nilaiDariKartu(kartu({ hargaNormal: "50000", aktif: true }));
    const admin2 = nilaiDariKartu(kartu({ dijualSampai: "2099-12-31" }));

    // Cara lama (kirim semua isian kartu): Admin 2 menghapus harga dan menonaktifkan produk Admin 1.
    assert.equal(await kirim(ids[1].id, admin1), "ok");
    assert.equal(await kirim(ids[1].id, admin2), "ok");
    assert.deepEqual(await baca(ids[1].id), { harga_normal: null, berlaku_sampai: null, dijual_sampai: "2099-12-31", aktif: false });

    // Cara baru (hanya isian yang berubah dari nilai yang dimuat): perubahan Admin 1 selamat.
    assert.deepEqual(isianBerubah(dimuat, admin2), { dijualSampai: "2099-12-31" });
    assert.equal(await kirim(ids[0].id, isianBerubah(dimuat, admin1)), "ok");
    assert.equal(await kirim(ids[0].id, isianBerubah(dimuat, admin2)), "ok");
    assert.deepEqual(await baca(ids[0].id), { harga_normal: 50000, berlaku_sampai: null, dijual_sampai: "2099-12-31", aktif: true });

    // Produk lama yang masih bertanggal: simpan dari kartu TIDAK menyentuh tanggalnya; hanya null eksplisit yang menghapus.
    await db.exec(`UPDATE paket_latihan_produk SET berlaku_sampai = '2099-12-31' WHERE id = '${ids[0].id}'`);
    const bertanggal: IsianProduk = { ...dimuat, hargaNormal: 50000, dijualSampai: "2099-12-31", berlakuSampai: "2099-12-31", aktif: true };
    const ubahHarga = nilaiDariKartu({ ...muatIsianKartu(bertanggal), hargaNormal: "55000" });
    assert.equal(await kirim(ids[0].id, isianBerubah(bertanggal, ubahHarga)), "ok");
    assert.deepEqual(await baca(ids[0].id), { harga_normal: 55000, berlaku_sampai: "2099-12-31", dijual_sampai: "2099-12-31", aktif: true });
    assert.equal(await kirim(ids[0].id, isianBerubah(bertanggal, { ...ubahHarga, berlakuSampai: null })), "ok");
    assert.equal((await baca(ids[0].id)).berlaku_sampai, null);
  });

  it("migrasi 3a: skenario H1-H11 GAGAL di kode lama, dua kali jalan, semua DRY-RUN lama + baru lulus, rollback pulih, bisa dipasang lagi", async () => {
    const skenario = baca("db/test_latihan_3a_DRYRUN.sql");
    const [pembuka, ...blok] = skenario.split(/^(?=-- =+ H\d+ )/m);
    assert.equal(blok.length, 11, "sebelas skenario H1-H11");
    const lama = ["akses", "akses_selamanya", "paket_daftar"].map((n) => baca(`db/test_latihan_${n}_DRYRUN.sql`));


    // Sebelum 3a: penjaga harga masih ada, seluruh skenario lama lulus, dan SETIAP skenario baru gagal.
    assert.deepEqual(await satu("SELECT to_regprocedure('public.paket_latihan_jaga_harga()') IS NOT NULL AS ada"), { ada: true });
    await db.exec(`BEGIN; ${lama.join("\n")} ROLLBACK;`);
    for (const b of blok) {
      const kode = /H\d/.exec(b)![0];
      await assert.rejects(db.exec(`BEGIN; ${pembuka} ${b} ROLLBACK;`), () => true, `${kode} harus gagal di kode lama`).finally(() => db.exec("ROLLBACK").catch(() => undefined));
    }


    await jalankanPatch(db, `${TIGA_A}.sql`);
    await jalankanPatch(db, `${TIGA_A}.sql`);
    assert.deepEqual(await versi(), ["latihan_mulai(text,uuid,uuid,integer,integer,jsonb,text)"]);
    assert.deepEqual(await satu("SELECT to_regprocedure('public.paket_latihan_jaga_harga()') IS NULL AS hilang"), { hilang: true });
    assert.deepEqual(await satu("SELECT bonus_kuota_soal FROM pengaturan_latihan"), { bonus_kuota_soal: 30 });
    await db.exec(`BEGIN; ${lama.join("\n")} ${skenario} ROLLBACK;`);

    // Rollback: penjaga harga kembali (gabungan >= jumlah satuan ditolak lagi), lalu pasang ulang.
    await jalankanPatch(db, `${TIGA_A}_rollback.sql`);
    await jalankanPatch(db, `${TIGA_A}_rollback.sql`);
    assert.deepEqual(await satu("SELECT to_regprocedure('public.paket_latihan_jaga_harga()') IS NOT NULL AS ada"), { ada: true });
    assert.deepEqual(await satu("SELECT count(*)::int AS n FROM information_schema.columns WHERE column_name IN ('memakai_bonus_kelas', 'bonus_kuota_soal')"), { n: 0 });
    await db.exec(`BEGIN; ${lama.join("\n")} ROLLBACK;`);
    await jalankanPatch(db, `${TIGA_A}.sql`);
  });

  it("rollback mengembalikan versi lama; patch bisa dipasang lagi", async () => {
    await lepasDaftarPaket(db);
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    assert.deepEqual(await versi(), ["latihan_mulai(text,uuid,uuid,integer,integer,jsonb)"]);
    assert.deepEqual(await satu("SELECT to_regclass('public.latihan_akses') AS t"), { t: null });
    await jalankanPatch(db, `${PATCH}.sql`);
  });
});
