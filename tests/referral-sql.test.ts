/**
 * Patch SQL referral diuji sungguhan di Postgres memori (lihat helpers/pgliteSkema).
 * PGlite hanya punya satu koneksi: keserentakan dijamin kunci baris (FOR UPDATE),
 * di sini yang diuji dua pemanggilan dari saldo/pembayaran yang sama.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";

const PENGUATAN = "db/add_referral_penguatan";
const lewati = ADA_PGLITE ? false : "PGLITE_DIR belum diisi";

describe("penguatan: kunci baris tertulis di SQL", () => {
  const sql = readFileSync(`${PENGUATAN}.sql`, "utf8");

  it("saldo, reward, dan referral dikunci sebelum diperiksa; EXECUTE hanya service_role", () => {
    assert.match(sql, /FROM gamifikasi_profiles WHERE user_id = p_user_id FOR UPDATE/);
    assert.match(sql, /FROM reward_catalog WHERE id = p_reward_id FOR UPDATE/);
    assert.match(sql, /status = 'terdaftar' FOR UPDATE/);
    assert.equal(sql.match(/SECURITY DEFINER/g)?.length, 2);
    assert.equal(sql.match(/REVOKE ALL ON FUNCTION [^;]+FROM PUBLIC, anon, authenticated;/g)?.length, 2);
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

  it("anon tidak boleh memanggil; verifikasi jalan; rollback membuang fungsi dan bisa diulang", async () => {
    const hak = await db.query<{ anon: boolean; service_role: boolean }>(
      "SELECT has_function_privilege('anon', oid, 'EXECUTE') AS anon, has_function_privilege('service_role', oid, 'EXECUTE') AS service_role FROM pg_proc WHERE proname IN ('tukar_poin', 'konversi_referral')",
    );
    assert.deepEqual(hak.rows, [{ anon: false, service_role: true }, { anon: false, service_role: true }]);
    await db.exec(readFileSync(`${PENGUATAN}_verify.sql`, "utf8"));
    await jalankanPatch(db, `${PENGUATAN}_rollback.sql`);
    await jalankanPatch(db, `${PENGUATAN}_rollback.sql`);
    assert.equal((await satu("SELECT count(*)::int AS n FROM pg_proc WHERE proname IN ('tukar_poin', 'konversi_referral')")).n, 0);
    await jalankanPatch(db, `${PENGUATAN}.sql`);
  });
});
