/**
 * Patch SQL referral diuji sungguhan di Postgres memori (lihat helpers/pgliteSkema).
 * PGlite hanya punya satu koneksi: keserentakan dijamin kunci baris (FOR UPDATE),
 * di sini yang diuji dua pemanggilan dari saldo/pembayaran yang sama.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";
import { BATAS_RESPONS_JAM } from "@/lib/shared/statusSesi";

const PENGUATAN = "db/add_referral_penguatan";
const MENTOR = "db/add_referral_poin_mentor";
const lewati = ADA_PGLITE ? false : "PGLITE_DIR belum diisi";

describe("penguatan: kunci baris tertulis di SQL", () => {
  const sql = readFileSync(`${PENGUATAN}.sql`, "utf8");

  it("saldo, reward, dan referral dikunci sebelum diperiksa; EXECUTE hanya service_role", () => {
    assert.match(sql, /FROM gamifikasi_profiles WHERE user_id = p_user_id FOR UPDATE/);
    assert.match(sql, /FROM reward_catalog WHERE id = p_reward_id FOR UPDATE/);
    assert.match(sql, /status = 'terdaftar' FOR UPDATE/);
    assert.match(sql, /FROM reward_redemptions WHERE id = p_redemption_id FOR UPDATE/);
    assert.equal(sql.match(/SECURITY DEFINER/g)?.length, 3);
    assert.equal(sql.match(/REVOKE ALL ON FUNCTION [^;]+FROM PUBLIC, anon, authenticated;/g)?.length, 3);
  });

  it("schema.sql mendefinisikan tiap fungsi referral tepat sekali", () => {
    const skema = readFileSync("db/schema.sql", "utf8");
    for (const f of ["tukar_poin", "konversi_referral", "putuskan_penukaran", "proses_rekrut_mentor"]) {
      assert.equal(skema.match(new RegExp(`CREATE OR REPLACE FUNCTION ${f}\\(`, "g"))?.length, 1, f);
    }
  });
});

describe("penguatan: patch di database", { skip: lewati }, () => {
  let db: Pg;
  const satu = async <T = Record<string, unknown>>(sql: string, p?: unknown[]) => (await db.query<T>(sql, p)).rows[0];
  const id = async (sql: string, p?: unknown[]) => (await satu<{ id: string }>(sql, p)).id;
  const pengguna = (nama: string) =>
    id("INSERT INTO users (nama, email) VALUES ($1::text, $1::text || '@contoh.id') RETURNING id", [nama]);
  const saldo = async (u: string) =>
    (await satu<{ total_poin: number }>("SELECT total_poin FROM gamifikasi_profiles WHERE user_id = $1", [u]))?.total_poin;
  const rpc = async (sql: string, p: unknown[]) => (await satu<{ h: Record<string, unknown> }>(`SELECT ${sql} AS h`, p)).h;

  before(async () => {
    db = await buatDbSkema();
    // schema.sql sudah memuat hasil akhir: batalkan dulu supaya patch diuji dari keadaan lama.
    await jalankanPatch(db, "db/add_referral_anti_curang_rollback.sql");
    if (existsSync(`${MENTOR}_rollback.sql`)) await jalankanPatch(db, `${MENTOR}_rollback.sql`);
    await jalankanPatch(db, `${PENGUATAN}_rollback.sql`);
    await jalankanPatch(db, `${PENGUATAN}.sql`);
    await jalankanPatch(db, `${PENGUATAN}.sql`); // idempoten
  });
  after(async () => db?.close());

  it("dua penukaran dari satu saldo (cukup untuk dua kali stok satu) tidak melampaui saldo maupun stok", async () => {
    const u = await pengguna("tukar");
    await db.query("INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES ($1, 150)", [u]);
    const r = await id(
      "INSERT INTO reward_catalog (nama_reward, biaya_poin, stok_atau_anggaran_tersisa, dikelola_oleh_admin_id) VALUES ('Kaos', 100, 5, $1) RETURNING id",
      [u],
    );
    const hasil = await Promise.all([rpc("tukar_poin($1, $2)", [u, r]), rpc("tukar_poin($1, $2)", [u, r])]);
    assert.deepEqual(hasil.map((h) => h.status).sort(), ["ok", "poin_kurang"]);
    assert.equal(await saldo(u), 50);
    assert.equal((await satu("SELECT count(*)::int AS n FROM reward_redemptions WHERE user_id = $1", [u])).n, 1);
    assert.equal((await satu("SELECT stok_atau_anggaran_tersisa AS s FROM reward_catalog WHERE id = $1", [r])).s, 4);
    await db.query("UPDATE gamifikasi_profiles SET total_poin = 1000 WHERE user_id = $1", [u]);
    await db.query("UPDATE reward_catalog SET stok_atau_anggaran_tersisa = 0 WHERE id = $1", [r]);
    assert.equal((await rpc("tukar_poin($1, $2)", [u, r])).status, "stok_habis");
    assert.equal(await saldo(u), 1000);
  });

  it("konversi dua kali untuk pembayaran yang sama memberi poin sekali; pengulangan belakangan tetap sah", async () => {
    const pemberi = await pengguna("pemberi");
    const diajak = await pengguna("diajak");
    await db.query("INSERT INTO referrals (referrer_id, referee_id, kode_referral) VALUES ($1, $2, 'X')", [pemberi, diajak]);
    const bayar = (jam: number) =>
      id(
        "INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, tanggal_lunas) VALUES ($1, 'kelas', gen_random_uuid(), 600000, 600000, 'berhasil', now() + make_interval(hours => $2)) RETURNING id",
        [diajak, jam],
      );
    const pertama = await bayar(0);
    const kedua = await bayar(1); // sudah lunas juga sebelum konversi pertama sempat jalan
    assert.equal((await rpc("konversi_referral($1)", [kedua])).status, "bukan_pertama");
    assert.equal((await rpc("konversi_referral($1)", [pertama])).status, "dikonversi");
    assert.equal((await rpc("konversi_referral($1)", [pertama])).status, "tidak_ada");
    assert.deepEqual([await saldo(pemberi), await saldo(diajak)], [300, 120]);
    assert.equal((await satu("SELECT count(*)::int AS n FROM referral_rewards")).n, 2);
  });

  it("refund penukaran gagal: sekali saja walau dipanggil dua kali serentak dengan penukaran lain", async () => {
    const u = await pengguna("refund");
    await db.query("INSERT INTO gamifikasi_profiles (user_id, total_poin) VALUES ($1, 500)", [u]);
    const r = await id(
      "INSERT INTO reward_catalog (nama_reward, biaya_poin, stok_atau_anggaran_tersisa, dikelola_oleh_admin_id) VALUES ('Tas', 200, 9, $1) RETURNING id",
      [u],
    );
    await rpc("tukar_poin($1, $2)", [u, r]);
    const pertama = await id("SELECT id FROM reward_redemptions WHERE user_id = $1", [u]);
    const hasil = await Promise.all([
      rpc("putuskan_penukaran($1, 'gagal')", [pertama]),
      rpc("tukar_poin($1, $2)", [u, r]),
      rpc("putuskan_penukaran($1, 'gagal')", [pertama]),
    ]);
    assert.deepEqual(hasil.map((h) => h.status), ["ok", "ok", "sudah_diproses"]);
    assert.equal(await saldo(u), 300); // 500 - 200 + 200 - 200
    const kedua = await id("SELECT id FROM reward_redemptions WHERE user_id = $1 AND status = 'diproses'", [u]);
    assert.equal((await rpc("putuskan_penukaran($1, 'selesai')", [kedua])).status, "ok");
    assert.equal((await rpc("putuskan_penukaran($1, 'gagal')", [kedua])).status, "sudah_diproses");
    assert.equal(await saldo(u), 300);
    await assert.rejects(rpc("putuskan_penukaran($1, 'diproses')", [kedua]), /status/);
  });

  it("anon tidak boleh memanggil; verifikasi jalan; rollback membuang fungsi dan bisa diulang", async () => {
    const hak = await db.query<{ anon: boolean; service_role: boolean }>(
      "SELECT has_function_privilege('anon', oid, 'EXECUTE') AS anon, has_function_privilege('service_role', oid, 'EXECUTE') AS service_role FROM pg_proc WHERE proname IN ('tukar_poin', 'konversi_referral', 'putuskan_penukaran')",
    );
    assert.deepEqual(hak.rows, Array(3).fill({ anon: false, service_role: true }));
    await db.exec(readFileSync(`${PENGUATAN}_verify.sql`, "utf8"));
    await jalankanPatch(db, `${PENGUATAN}_rollback.sql`);
    await jalankanPatch(db, `${PENGUATAN}_rollback.sql`);
    assert.equal((await satu("SELECT count(*)::int AS n FROM pg_proc WHERE proname IN ('tukar_poin', 'konversi_referral', 'putuskan_penukaran')")).n, 0);
    await jalankanPatch(db, `${PENGUATAN}.sql`);
  });
});

describe("poin mentor: selaras dengan aturan aplikasi", () => {
  it("batas konfirmasi otomatis di SQL sama dengan BATAS_RESPONS_JAM; angka poin dari konfigurasi", () => {
    const sql = readFileSync(`${MENTOR}.sql`, "utf8");
    assert.ok(sql.includes(`interval '${BATAS_RESPONS_JAM} hours'`));
    for (const kolom of ["poin_rekrut_mentor", "sesi_minimum_rekrut_mentor", "persen_referrer", "persen_referee", "poin_maksimum_referrer", "poin_maksimum_referee"]) {
      assert.ok(sql.includes(`v_cfg.${kolom}`), kolom);
    }
  });
});

describe("poin mentor: patch di database", { skip: lewati }, () => {
  let db: Pg;
  let nomor = 0;
  const satu = async <T = Record<string, unknown>>(sql: string, p?: unknown[]) => (await db.query<T>(sql, p)).rows[0];
  const id = async (sql: string, p?: unknown[]) => (await satu<{ id: string }>(sql, p)).id;
  const rpc = async (sql: string, p: unknown[]) => (await satu<{ h: Record<string, unknown> }>(`SELECT ${sql} AS h`, p)).h;
  const pengguna = async (peran?: "mentor", status = "active") => {
    const u = await id("INSERT INTO users (nama, email) VALUES ($1::text, $1::text || '@contoh.id') RETURNING id", [`u${(nomor += 1)}`]);
    if (peran) await db.query("INSERT INTO user_roles (user_id, role_type, status) VALUES ($1, $2, $3)", [u, peran, status]);
    return u;
  };
  const rujuk = (a: string, b: string) =>
    db.query("INSERT INTO referrals (referrer_id, referee_id, kode_referral) VALUES ($1, $2, 'X')", [a, b]);
  const bayar = (u: string, jumlah: number, jam = 0, jenis = "kelas") =>
    id(
      "INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, tanggal_lunas) VALUES ($1, $4, gen_random_uuid(), $2, $2, 'berhasil', now() + make_interval(hours => $3)) RETURNING id",
      [u, jumlah, jam, jenis],
    );
  const saldo = async (u: string) =>
    (await satu<{ total_poin: number }>("SELECT total_poin FROM gamifikasi_profiles WHERE user_id = $1", [u]))?.total_poin ?? 0;
  const kelasBaru = () => id("SELECT gen_random_uuid() AS id");
  /** Satu pertemuan: satu baris sesi_kelas per siswa, kelas dan tanggal yang sama. */
  const pertemuan = async (
    mentor: string,
    status: string,
    jamLalu: number,
    { kelas, hari = (nomor += 1), siswa = 1 }: { kelas?: string; hari?: number; siswa?: number } = {},
  ) => {
    const k = kelas ?? (await kelasBaru());
    for (let i = 0; i < siswa; i += 1) {
      const e = await id("INSERT INTO enrollments (user_id, kelas_id) VALUES (gen_random_uuid(), $1) RETURNING id", [k]);
      await db.query(
        "INSERT INTO sesi_kelas (enrollment_id, nomor_sesi, mentor_id, dikonfirmasi_mentor, dikonfirmasi_mentor_pada, status_siswa, tanggal_dilaksanakan) VALUES ($1, 1, $2, true, now() - make_interval(hours => $4), $3, DATE '2026-01-01' + $5::int)",
        [e, mentor, status, jamLalu, hari],
      );
    }
  };
  const longgarkanSesi = async () => {
    // Tes ini tidak butuh siswa/kelas sungguhan: lepas FK/unik supaya baris bisa dibuat langsung.
    const { rows } = await db.query<{ conname: string; tabel: string }>(
      "SELECT conname, conrelid::regclass::text AS tabel FROM pg_constraint WHERE (conrelid = 'sesi_kelas'::regclass AND contype IN ('f', 'u')) OR (conrelid = 'enrollments'::regclass AND contype = 'f')",
    );
    for (const r of rows) await db.exec(`ALTER TABLE ${r.tabel} DROP CONSTRAINT ${r.conname}`);
    await db.exec("DO $x$ DECLARE i record; BEGIN FOR i IN SELECT indexrelid::regclass AS n FROM pg_index WHERE indrelid = 'sesi_kelas'::regclass AND indisunique AND NOT indisprimary LOOP EXECUTE 'DROP INDEX ' || i.n; END LOOP; END $x$;");
  };

  before(async () => {
    db = await buatDbSkema();
    const dariSkema = await satu(
      "SELECT (SELECT count(*)::int FROM pg_proc WHERE proname IN ('tukar_poin', 'konversi_referral', 'putuskan_penukaran', 'proses_rekrut_mentor')) AS f, (SELECT count(*)::int FROM information_schema.columns WHERE table_name IN ('referrals', 'referral_rewards') AND column_name IN ('jenis', 'sumber')) AS k",
    );
    assert.deepEqual([dariSkema.f, dariSkema.k], [4, 2], "db/schema.sql tidak memuat hasil akhir patch");
    await jalankanPatch(db, "db/add_referral_anti_curang_rollback.sql");
    await jalankanPatch(db, `${MENTOR}_rollback.sql`);
    await jalankanPatch(db, `${PENGUATAN}_rollback.sql`);
    await assert.rejects(jalankanPatch(db, `${MENTOR}.sql`), /add_referral_penguatan/);
    await jalankanPatch(db, `${PENGUATAN}.sql`);
    await jalankanPatch(db, `${MENTOR}.sql`);
    await jalankanPatch(db, `${MENTOR}.sql`); // idempoten
    await longgarkanSesi();
  });
  after(async () => db?.close());

  for (const [harga, pemberiPoin, diajakPoin] of [[1_000_000, 500, 200], [2_500_000, 500, 200], [600_000, 300, 120]]) {
    it(`harga ${harga}: pemberi ${pemberiPoin}, yang diajak ${diajakPoin}; sama untuk siswa maupun mentor pemberi`, async () => {
      for (const [peran, sumber] of [[undefined, "siswa_diajak"], ["mentor", "mentor_bawa_siswa"]] as const) {
        const a = await pengguna(peran);
        const b = await pengguna();
        await rujuk(a, b);
        assert.equal((await rpc("konversi_referral($1)", [await bayar(b, harga)])).status, "dikonversi");
        assert.deepEqual([await saldo(a), await saldo(b)], [pemberiPoin, diajakPoin]);
        const r = await db.query<{ sumber: string }>(
          "SELECT sumber FROM referral_rewards rr JOIN referrals r ON r.id = rr.referral_id WHERE r.referee_id = $1 ORDER BY penerima DESC",
          [b],
        );
        assert.deepEqual(r.rows.map((x) => x.sumber), [sumber, "diajak"]);
      }
    });
  }

  it("hanya pembelian KELAS pertama: bukan tryout, dan pembelian kedua tidak memberi poin", async () => {
    const a = await pengguna();
    const b = await pengguna();
    await rujuk(a, b);
    assert.equal((await rpc("konversi_referral($1)", [await bayar(b, 600_000, 0, "tryout")])).status, "bukan_kelas");
    const pertama = await bayar(b, 600_000, 1);
    const kedua = await bayar(b, 600_000, 2);
    assert.equal((await rpc("konversi_referral($1)", [kedua])).status, "bukan_pertama");
    assert.equal((await rpc("konversi_referral($1)", [pertama])).status, "dikonversi");
    assert.equal((await rpc("konversi_referral($1)", [await bayar(b, 600_000, 3)])).status, "tidak_ada");
    assert.equal(await saldo(a), 300);
  });

  it("satu pertemuan grup berisi 10 siswa dihitung SATU; tanggal atau kelas berbeda dihitung terpisah", async () => {
    const a = await pengguna("mentor");
    const b = await pengguna("mentor");
    await rujuk(a, b);
    const kelas = await kelasBaru();
    await pertemuan(b, "dikonfirmasi", 1, { kelas, hari: 1, siswa: 10 });
    const grup = await rpc("proses_rekrut_mentor($1)", [b]);
    assert.deepEqual([grup.status, grup.pertemuan, grup.minimum], ["tertunda", 1, 10]);
    await pertemuan(b, "dikonfirmasi", 1, { kelas, hari: 2, siswa: 3 });
    await pertemuan(b, "dikonfirmasi", 1, { hari: 1 }); // kelas lain, tanggal sama
    assert.equal((await rpc("proses_rekrut_mentor($1)", [b])).pertemuan, 3);
  });

  it("Admin menolak rekrutan: poin tertunda hilang, referral kembali siswa/terdaftar, pembelian kelas memberi poin sekali", async () => {
    const a = await pengguna("mentor");
    const b = await pengguna("mentor", "pending");
    await rujuk(a, b);
    assert.equal((await rpc("proses_rekrut_mentor($1)", [b])).status, "tertunda");
    await db.query("UPDATE user_roles SET status = 'rejected' WHERE user_id = $1", [b]);
    assert.equal((await rpc("proses_rekrut_mentor($1)", [b])).status, "dibatalkan");
    assert.equal((await rpc("proses_rekrut_mentor($1)", [b])).status, "bukan_rekrut");
    assert.deepEqual(await satu("SELECT jenis, status::text AS status FROM referrals WHERE referee_id = $1", [b]), {
      jenis: "siswa",
      status: "terdaftar",
    });
    assert.equal((await satu("SELECT count(*)::int AS n FROM referral_rewards rr JOIN referrals r ON r.id = rr.referral_id WHERE r.referee_id = $1", [b])).n, 0);
    const beli = await bayar(b, 1_000_000);
    assert.equal((await rpc("konversi_referral($1)", [beli])).status, "dikonversi");
    assert.equal((await rpc("konversi_referral($1)", [beli])).status, "tidak_ada");
    assert.deepEqual([await saldo(a), await saldo(b)], [500, 200]);
  });

  it("rollback penguatan ditolak selama patch poin mentor masih terpasang", async () => {
    await assert.rejects(jalankanPatch(db, `${PENGUATAN}_rollback.sql`), /add_referral_poin_mentor_rollback\.sql/);
    assert.equal((await satu("SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'konversi_referral'")).n, 1);
  });

  it("mentor direkrut: 9 pertemuan confirmed masih tertunda; pertemuan ke-10 memberi 500 sekali saja, tanpa poin referee", async () => {
    const a = await pengguna("mentor");
    const b = await pengguna("mentor", "pending");
    await rujuk(a, b);
    assert.equal((await rpc("proses_rekrut_mentor($1)", [b])).status, "tertunda");
    await db.query("UPDATE user_roles SET status = 'active' WHERE user_id = $1", [b]);
    for (let i = 0; i < 5; i += 1) await pertemuan(b, "dikonfirmasi", 1, { siswa: 2 });
    for (let i = 0; i < 4; i += 1) await pertemuan(b, "belum", 25); // terkonfirmasi otomatis
    await pertemuan(b, "belum", 1); // masih menunggu siswa
    await pertemuan(b, "disangkal", 48);
    const sembilan = await rpc("proses_rekrut_mentor($1)", [b]);
    assert.deepEqual([sembilan.status, sembilan.pertemuan, sembilan.minimum], ["tertunda", 9, 10]);
    assert.equal(await saldo(a), 0);
    // Membeli kelas tidak mengubah rekrutan menjadi referral siswa.
    assert.equal((await rpc("konversi_referral($1)", [await bayar(b, 1_000_000)])).status, "tidak_ada");

    await pertemuan(b, "dikonfirmasi", 1, { siswa: 10 });
    const cair =await rpc("proses_rekrut_mentor($1)", [b]);
    assert.deepEqual([cair.status, cair.poin, cair.referrer_id], ["cair", 500, a]);
    assert.equal((await rpc("proses_rekrut_mentor($1)", [b])).status, "tidak_ada");
    assert.deepEqual([await saldo(a), await saldo(b)], [500, 0]);
    const r = await db.query(
      "SELECT penerima, sumber, status_pencairan FROM referral_rewards rr JOIN referrals r ON r.id = rr.referral_id WHERE r.referee_id = $1",
      [b],
    );
    assert.deepEqual(r.rows, [{ penerima: "referrer", sumber: "mentor_direkrut", status_pencairan: "cair" }]);
  });

  it("belum tercatat sebagai rekrutan pun, mentor yang membeli kelas tidak memicu poin siswa", async () => {
    const a = await pengguna("mentor");
    const b = await pengguna("mentor");
    await rujuk(a, b);
    assert.equal((await rpc("konversi_referral($1)", [await bayar(b, 1_000_000)])).status, "rekrut_mentor");
  });

  it("perekrut sama dengan yang direkrut ditolak; perekrut bukan mentor bukan rekrutan", async () => {
    const a = await pengguna("mentor");
    await assert.rejects(rujuk(a, a), /chk_no_self_referral/);
    const siswa = await pengguna();
    const b = await pengguna("mentor");
    await rujuk(siswa, b);
    assert.equal((await rpc("proses_rekrut_mentor($1)", [b])).status, "bukan_rekrut");
  });

  it("EXECUTE hanya service_role; patch penguatan menolak dijalankan ulang; verifikasi & rollback jalan", async () => {
    const hak = await db.query(
      "SELECT has_function_privilege('anon', oid, 'EXECUTE') AS anon FROM pg_proc WHERE proname IN ('konversi_referral', 'proses_rekrut_mentor')",
    );
    assert.deepEqual(hak.rows, [{ anon: false }, { anon: false }]);
    await assert.rejects(jalankanPatch(db, `${PENGUATAN}.sql`), /add_referral_poin_mentor/);
    await db.exec(readFileSync(`${MENTOR}_verify.sql`, "utf8"));
    await jalankanPatch(db, `${MENTOR}_rollback.sql`);
    await jalankanPatch(db, `${MENTOR}_rollback.sql`);
    const sisa = await satu(
      "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name IN ('referrals', 'referral_rewards', 'referral_reward_config') AND column_name IN ('jenis', 'sumber', 'poin_rekrut_mentor', 'sesi_minimum_rekrut_mentor')",
    );
    assert.equal(sisa.n, 0);
    // Fungsi konversi kembali ke versi penguatan dan tetap bekerja.
    const a = await pengguna();
    const b = await pengguna();
    await rujuk(a, b);
    assert.equal((await rpc("konversi_referral($1)", [await bayar(b, 600_000)])).status, "dikonversi");
    await jalankanPatch(db, `${MENTOR}.sql`);
  });
});
