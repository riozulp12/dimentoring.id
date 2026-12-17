/**
 * latihan_gagalkan_tagihan (db/add_latihan_3b2.sql, sudah ada di schema.sql) terhadap Postgres memori: dasar tombol "Batalkan tagihan".
 * Tidak ada SQL baru di PR ini. Dilewati bila PGLITE_DIR tidak diatur (lihat helpers/pgliteSkema).
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, type Pg } from "./helpers/pgliteSkema";

describe("latihan_gagalkan_tagihan (PGlite)", { skip: !ADA_PGLITE }, () => {
  let db: Pg;
  const siswa = "00000000-0000-4000-8000-000000000001";
  before(async () => {
    db = await buatDbSkema();
    await db.exec(`INSERT INTO users (id, nama, email) VALUES ('${siswa}', 'Siswa Uji', 'uji@contoh.id')`);
  });
  after(async () => {
    await db?.close();
  });

  async function tagihan(status: string, order: string): Promise<string> {
    const r = await db.query<{ id: string }>(
      `INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, order_id, tautan_bayar, item_snapshot)
       VALUES ($1, 'paket_latihan', gen_random_uuid(), 80000, 80000, $2::payment_status, $3, 'https://contoh.myr.id/x', '{}'::jsonb) RETURNING id`,
      [siswa, status, order],
    );
    return r.rows[0].id;
  }
  const gagalkan = async (id: string) =>
    (await db.query<{ r: { status: string } }>("SELECT latihan_gagalkan_tagihan($1::uuid, 'dibatalkan_siswa') AS r", [id])).rows[0].r.status;
  const statusDb = async (id: string) => (await db.query<{ status: string }>("SELECT status::text AS status FROM payments WHERE id = $1", [id])).rows[0].status;

  it("menunggu -> gagal; kedua kali 'sudah_gagal' (idempoten); dicatat di log", async () => {
    const id = await tagihan("menunggu", "T-1");
    assert.equal(await gagalkan(id), "ok");
    assert.equal(await statusDb(id), "gagal");
    assert.equal(await gagalkan(id), "sudah_gagal");
    const log = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM log_paket_latihan WHERE aksi = 'tagihan_digagalkan' AND nilai_baru->>'payment_id' = $1", [id]);
    assert.equal(log.rows[0].n, 1);
  });

  it("berhasil dan refunded tidak disentuh ('tidak_diubah')", async () => {
    for (const [status, order] of [["berhasil", "T-2"], ["refunded", "T-3"]]) {
      const id = await tagihan(status, order);
      assert.equal(await gagalkan(id), "tidak_diubah");
      assert.equal(await statusDb(id), status);
    }
  });
});
