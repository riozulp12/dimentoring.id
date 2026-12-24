/**
 * Poin referral bertingkat menurut sesi yang dibeli: rumus TS (lib/shared/poinReferral.ts) dan salinannya di SQL
 * (db/ubah_poin_referral_bertingkat.sql). Data uji dibuat sendiri.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";
import {
  ATURAN_POIN_REFERRAL,
  hitungPoinReferral,
  POIN_MAKS_REFEREE,
  POIN_MAKS_REFERRER,
} from "@/lib/shared/poinReferral";

const PATCH = "db/ubah_poin_referral_bertingkat";
const DRY = "db/test_ubah_poin_referral_bertingkat_DRYRUN.sql";
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const fungsi = (sql: string, nama: string) =>
  new RegExp(String.raw`CREATE OR REPLACE FUNCTION ${nama}\([\s\S]*?\n(?:END )?\$\$;\n`).exec(sql)?.[0];
const CONTOH: [number, number, number][] = [
  [1, 50, 20], [3, 150, 60], [5, 250, 100], [9, 450, 180], [10, 500, 200], [11, 500, 200], [15, 500, 200],
];

describe("poin referral bertingkat: rumus", () => {
  it("sebanding dengan sesi sampai 10, lalu tetap 500 dan 200", () => {
    for (const [sesi, referrer, referee] of CONTOH) {
      assert.deepEqual(hitungPoinReferral(sesi), { referrer, referee }, `${sesi} sesi`);
    }
    assert.deepEqual([POIN_MAKS_REFERRER, POIN_MAKS_REFEREE], [500, 200]);
    for (let sesi = 1; sesi <= 200; sesi += 1) {
      const p = hitungPoinReferral(sesi);
      assert.ok(Number.isInteger(p.referrer) && Number.isInteger(p.referee) && p.referrer <= 500 && p.referee <= 200);
    }
  });

  it("nilai tidak valid ditolak, bukan diam-diam 0 atau 500", () => {
    for (const salah of [null, undefined, 0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, "10"]) {
      assert.throws(() => hitungPoinReferral(salah as number), /sesi dibeli tidak valid/, String(salah));
    }
  });

  it("teks aturan memakai 'hingga' dan tampil di ringkasan referral", () => {
    assert.match(ATURAN_POIN_REFERRAL, /hingga 500 poin/);
    assert.match(ATURAN_POIN_REFERRAL, /hingga 200 poin/);
    assert.match(ATURAN_POIN_REFERRAL, /minimal 10 sesi/);
    assert.match(baca("components/shared/ReferralSummary.tsx"), /\{ATURAN_POIN_REFERRAL\}/);
  });
});

describe("poin referral bertingkat: berkas SQL", () => {
  it("schema.sql dan DRY-RUN memuat fungsi yang sama persis dengan migrasi", () => {
    for (const nama of ["hitung_poin_referral", "konversi_referral"]) {
      const dariPatch = fungsi(baca(`${PATCH}.sql`), nama);
      assert.ok(dariPatch, nama);
      // konversi_referral diganti lagi oleh db/hapus_akun_anonimkan.sql.
      const terbaru = nama === "konversi_referral" ? fungsi(baca("db/hapus_akun_anonimkan.sql"), nama) : dariPatch;
      assert.equal(fungsi(baca("db/schema.sql"), nama), terbaru, `${nama} di schema.sql`);
      assert.equal(fungsi(baca(DRY), nama), dariPatch, `${nama} di DRY-RUN`);
    }
  });

  it("migrasi dan rollback: ROLLBACK bawaan, tanpa DROP kolom atau ubah baris lama; verify hanya baca", () => {
    for (const f of [`${PATCH}.sql`, `${PATCH}_rollback.sql`]) {
      assert.match(baca(f), /^ROLLBACK;/m, f);
      const tanpaFungsi = baca(f).replace(/CREATE OR REPLACE FUNCTION[\s\S]*?\n(?:END )?\$\$;\n/g, "");
      assert.doesNotMatch(tanpaFungsi, /DROP COLUMN|^\s*(UPDATE|DELETE|TRUNCATE)\b/im, f);
    }
    assert.doesNotMatch(baca(`${PATCH}_verify.sql`).replace(/--.*$/gm, ""), /\b(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE|GRANT|REVOKE)\b/i);
  });
});

describe("poin referral bertingkat: di database", { skip: ADA_PGLITE ? false : "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  let urut = 0;
  let lama: string;
  const satu = async <T = Record<string, unknown>>(sql: string, p?: unknown[]) => (await db.query<T>(sql, p)).rows[0];
  const id = async (sql: string, p?: unknown[]) => (await satu<{ id: string }>(sql, p)).id;
  const pengguna = () => {
    urut += 1;
    return id("INSERT INTO users (nama, email) VALUES ($1::text, $1::text || '@contoh.id') RETURNING id", [`uji poin ${urut}`]);
  };
  const konversi = async (bayar: string) =>
    (await satu<{ h: Record<string, unknown> }>("SELECT konversi_referral($1) AS h", [bayar])).h;
  const saldo = async (u: string) =>
    (await satu<{ total_poin: number }>("SELECT total_poin FROM gamifikasi_profiles WHERE user_id = $1", [u]))?.total_poin ?? 0;

  /** Pengajak, yang diajak, dan satu pembelian kelas lunas. sesiDibeli null = kelas tanpa sesi pilihan. */
  const siapkan = async (sesiKelas: number, sesiDibeli: number | null, harga = 600_000) => {
    const a = await pengguna();
    const b = await pengguna();
    await db.query("INSERT INTO referrals (referrer_id, referee_id, kode_referral) VALUES ($1, $2, $3)", [a, b, `UJI${urut}`]);
    const kelas = await id(
      `INSERT INTO kelas (nama, program_kategori, tingkat_kelas, kapasitas, jumlah_sesi)
       VALUES ('Kelas uji', (enum_range(NULL::kelas_program))[1], (enum_range(NULL::tingkat_kelas))[1], 20, $1) RETURNING id`,
      [sesiKelas],
    );
    const bayar = await id(
      `INSERT INTO payments (user_id, item_type, item_id, jumlah_sebelum_diskon, jumlah, status, tanggal_lunas, jumlah_sesi_dibeli)
       VALUES ($1, 'kelas', $2, $3, $3, 'berhasil', now(), $4) RETURNING id`,
      [b, kelas, harga, sesiDibeli],
    );
    return { a, b, bayar };
  };
  const barisReward = async () =>
    (await satu<{ s: string }>(
      "SELECT coalesce(string_agg(concat_ws('/', id, nominal_atau_poin, status_pencairan, tanggal, sumber), ',' ORDER BY id), '') AS s FROM referral_rewards",
    )).s;

  before(async () => {
    db = await buatDbSkema();
    // schema.sql sudah memuat hasil akhir: kembali ke rumus lama dulu, lalu buat data "lama".
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    const s = await siapkan(10, null);
    assert.equal((await konversi(s.bayar)).poin_referrer, 300, "rumus lama: 5% dari Rp600.000");
    lama = await barisReward();
    // DRY-RUN berdiri sendiri: lulus sebelum migrasi (kolom pun belum ada) dan tidak meninggalkan apa pun.
    await db.exec("ALTER TABLE referral_rewards DROP COLUMN sesi_dibeli");
    await db.exec(baca(DRY));
    await db.exec("DISCARD TEMP");
    assert.deepEqual(
      await satu(`SELECT to_regprocedure('public.hitung_poin_referral(int)') IS NULL AS tanpa_fungsi,
                    (SELECT count(*)::int FROM information_schema.columns WHERE table_name = 'referral_rewards' AND column_name = 'sesi_dibeli') AS kolom,
                    (SELECT count(*)::int FROM referral_rewards) AS baris`),
      { tanpa_fungsi: true, kolom: 0, baris: 2 },
    );
    await jalankanPatch(db, `${PATCH}.sql`);
    await jalankanPatch(db, `${PATCH}.sql`); // idempoten
    await db.exec(baca(`${PATCH}_verify.sql`));
  });
  after(async () => db?.close());

  it("baris reward lama tidak berubah oleh migrasi maupun konversi baru", async () => {
    assert.equal(await barisReward(), lama);
    const s = await siapkan(10, 3);
    await konversi(s.bayar);
    const sisa = (await barisReward()).split(",").filter((b) => lama.includes(b)).join(",");
    assert.equal(sisa, lama);
    assert.deepEqual(await satu("SELECT count(*)::int AS n FROM referral_rewards WHERE sesi_dibeli IS NULL"), { n: 2 });
  });

  it("SQL identik dengan TS, termasuk penolakan nilai tidak valid", async () => {
    for (let sesi = 1; sesi <= 30; sesi += 1) {
      const r = await satu<{ poin_referrer: number; poin_referee: number }>("SELECT * FROM hitung_poin_referral($1)", [sesi]);
      assert.deepEqual({ referrer: r.poin_referrer, referee: r.poin_referee }, hitungPoinReferral(sesi), `${sesi} sesi`);
    }
    for (const salah of [null, 0, -3]) {
      await assert.rejects(db.query("SELECT * FROM hitung_poin_referral($1)", [salah]), /sesi dibeli tidak valid/);
    }
  });

  it("sesi pilihan siswa menentukan poin, bukan harga; disimpan di baris reward", async () => {
    for (const [sesi, referrer, referee] of CONTOH) {
      const s = await siapkan(10, sesi, 5_000_000);
      const h = await konversi(s.bayar);
      assert.deepEqual([h.status, h.poin_referrer, h.poin_referee], ["dikonversi", referrer, referee], `${sesi} sesi`);
      assert.deepEqual([await saldo(s.a), await saldo(s.b)], [referrer, referee]);
      assert.deepEqual(
        (await db.query("SELECT DISTINCT sesi_dibeli FROM referral_rewards WHERE payment_id = $1", [s.bayar])).rows,
        [{ sesi_dibeli: sesi }],
      );
    }
  });

  it("tanpa sesi pilihan memakai kelas.jumlah_sesi", async () => {
    const s = await siapkan(8, null);
    const h = await konversi(s.bayar);
    assert.deepEqual([h.poin_referrer, h.poin_referee], [400, 160]);
  });

  it("jumlah sesi tidak valid: galat jelas, tidak ada yang tertulis, referral tetap terdaftar", async () => {
    const s = await siapkan(0, null);
    await assert.rejects(konversi(s.bayar), /sesi dibeli tidak valid: 0/);
    assert.deepEqual(await satu("SELECT count(*)::int AS n FROM referral_rewards WHERE payment_id = $1", [s.bayar]), { n: 0 });
    assert.deepEqual(await satu("SELECT status::text AS status FROM referrals WHERE referee_id = $1", [s.b]), { status: "terdaftar" });
    assert.equal(await saldo(s.a), 0);
  });

  it("hanya service_role; rollback mengembalikan rumus lama tanpa menghapus kolom", async () => {
    for (const f of ["hitung_poin_referral(int)", "konversi_referral(uuid)"]) {
      assert.deepEqual(
        await satu("SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon, has_function_privilege('service_role', $1, 'EXECUTE') AS service", [f]),
        { anon: false, service: true },
        f,
      );
    }
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    const s = await siapkan(3, null);
    assert.equal((await konversi(s.bayar)).poin_referrer, 300);
    assert.deepEqual(
      await satu("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'referral_rewards' AND column_name = 'sesi_dibeli'"),
      { n: 1 },
    );
  });
});
