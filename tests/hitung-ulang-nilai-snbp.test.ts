/**
 * Hitung ulang hasil SNBP v1 -> v2 (db/hitung_ulang_nilai_snbp.sql). Data uji dibuat sendiri.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";
import { bulatkanNilai, calculatePeluang, getNilaiAkhirLabel, hitungNilaiAkhirV2 } from "@/lib/assessment/calculatePeluang";

const PATCH = "db/hitung_ulang_nilai_snbp";
const DRY = "db/test_hitung_ulang_nilai_snbp_DRYRUN.sql";
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r/g, "");
const isi = (sql: string) => sql.slice(sql.indexOf("\nBEGIN;\n") + 8, sql.indexOf("\nROLLBACK;")).trim();

describe("hitung ulang SNBP: berkas", () => {
  it("DRY-RUN memuat isi migrasi yang sama persis", () => {
    assert.ok(baca(DRY).includes(isi(baca(`${PATCH}.sql`))));
  });
});

describe("hitung ulang SNBP: di PGlite", { skip: !ADA_PGLITE && "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  const prodi = "d1000000-0000-4000-8000-000000000001";
  const rata = (s: number[]) => s.reduce((a, b) => a + b, 0) / s.length;
  const sama = (n: number) => [n, n, n, n, n];
  // [semester, A]; kasus acak memakai 2 desimal.
  const acak = Array.from({ length: 200 }, (_, i): [number[], number | null] => [
    [1, 2, 3, 4, 5].map((s) => ((i * 7919 + s * 104729) % 10001) / 100),
    i % 3 === 0 ? null : 50 + ((i * 5) % 55 > 50 ? 50 : (i * 5) % 55),
  ]);
  const kasus: [number[], number | null][] = [
    [sama(89.73), null],
    [sama(89.73), 70],
    [sama(89.73), 95],
    [sama(89.73), 50],
    [[89.73, 89.73, 89.73, 89.73, 89.71], 70],
    ...acak,
  ];
  const id = (i: number) => `d1000000-0000-4000-8000-${String(100 + i).padStart(12, "0")}`;
  const TANPA_SEMESTER = id(900);
  const SUDAH_V2 = id(901);

  const semua = async () =>
    (
      await db.query<Record<string, unknown>>(
        `SELECT a.id, a.nilai_akhir::float8 AS n, a.nilai_akhir_label AS label, a.input_data AS input,
                p.peluang_score::float8 AS peluang, p.peluang_label AS peluang_label
           FROM assessments a JOIN assessment_pilihan p ON p.assessment_id = a.id ORDER BY a.id`,
      )
    ).rows;
  const cadangan = async () =>
    (await db.query("SELECT * FROM assessment_snbp_cadangan_v1 ORDER BY assessment_id")).rows;

  async function tambah(idBaris: string, input: unknown, a: number | null, r = 89.73) {
    await db.query(
      `INSERT INTO assessments (id, anonymous_trial_id, jalur, input_data, rata_rata_rapor, nilai_prestasi, nilai_akhir, nilai_akhir_label)
       VALUES ($1, 'uji', 'snbp', $2, $4, $3, 1, 'lama')`,
      [idBaris, JSON.stringify(input), a, r],
    );
    await db.query(
      `INSERT INTO assessment_pilihan (assessment_id, urutan_pilihan, ptn_jurusan_id, keketatan_score, keketatan_label, peluang_score, peluang_label)
       VALUES ($1, 1, $2, 17.35, 'Sedang', 1, 'lama')`,
      [idBaris, prodi],
    );
  }
  const input = (s: number[], a: number | null) => ({
    nilaiRapor: Object.fromEntries(s.map((n, i) => [`semester${i + 1}`, n])),
    prestasi: a === null ? null : { tingkatKejuaraan: "nasional" },
  });

  let awal: Record<string, unknown>[];
  before(async () => {
    db = await buatDbSkema();
    await db.exec("DROP TABLE assessment_snbp_cadangan_v1, assessment_pilihan_cadangan_v1");
    await db.exec(`INSERT INTO provinsi (nama) VALUES ('Uji');
      INSERT INTO ptn_jurusan (id, nama_universitas, nama_jurusan, rumpun, jenjang, provinsi_id, kuota_tahun_berjalan,
                               jumlah_peminat_tahun_lalu, jalur, sumber_data, tahun_data)
      SELECT '${prodi}', 'PTN', 'Prodi', 'saintek', 'S1', id, 20, 100, 'snbp', 'uji', 2026 FROM provinsi WHERE nama = 'Uji'`);
    for (const [i, [s, a]] of kasus.entries()) await tambah(id(i), input(s, a), a, bulatkanNilai(rata(s)));
    await tambah(TANPA_SEMESTER, { nilaiRapor: { semester1: 90 }, prestasi: null }, null);
    await tambah(SUDAH_V2, { ...input(sama(80), null), rumus_versi: "v2", nilai_w70: 1 }, null, 80);
    awal = await semua();
  });
  after(async () => db?.close());

  it("DRY-RUN lulus sebelum migrasi dan tidak meninggalkan apa pun", async () => {
    await db.exec(baca(DRY));
    assert.deepEqual(await semua(), awal);
    const t = (await db.query<{ t: string | null }>("SELECT to_regclass('assessment_snbp_cadangan_v1')::text AS t")).rows;
    assert.equal(t[0].t, null);
  });

  it("hasil SQL sama dengan TypeScript; baris dilewati dan baris v2 tetap", async () => {
    await jalankanPatch(db, `${PATCH}.sql`);
    const hasil = new Map((await semua()).map((r) => [r.id as string, r]));
    for (const [i, [s, a]] of kasus.entries()) {
      const r = hasil.get(id(i))!;
      const n = hitungNilaiAkhirV2(rata(s), a, { w: 0.5, u: 0.5 });
      const peluang = calculatePeluang(n, 17.35);
      const d = r.input as Record<string, unknown>;
      assert.deepEqual(
        [r.n, r.label, d.nilai_w70, d.rumus_versi, d.p_sumber, r.peluang, r.peluang_label],
        [n, getNilaiAkhirLabel(n), hitungNilaiAkhirV2(rata(s), a, { w: 0.7, u: 0.5 }), "v2", "asumsi_sama_dengan_rapor", peluang.score, peluang.label],
        `kasus ${i}: ${s.join(",")} A=${a}`,
      );
    }
    assert.equal(hasil.get(id(1))!.n, 89.73);
    assert.equal(hasil.get(id(2))!.n, 91.05);
    assert.equal((hasil.get(id(2))!.input as Record<string, unknown>).nilai_w70, 90.52);
    for (const lewat of [TANPA_SEMESTER, SUDAH_V2]) {
      assert.deepEqual(hasil.get(lewat), awal.find((r) => r.id === lewat));
    }
  });

  it("jalan dua kali: tidak berubah, cadangan tidak tertimpa, verify lulus, DRY-RUN tetap lulus", async () => {
    const [sesudah, simpanan] = [await semua(), await cadangan()];
    assert.equal(simpanan.length, kasus.length);
    await jalankanPatch(db, `${PATCH}.sql`);
    assert.deepEqual(await semua(), sesudah);
    assert.deepEqual(await cadangan(), simpanan);
    const cek = (await db.query<{ cek: string; lulus: boolean }>(baca(`${PATCH}_verify.sql`))).rows;
    assert.equal(cek.length, 7);
    assert.deepEqual(cek.filter((c) => !c.lulus), []);
    await db.exec(baca(DRY));
  });

  it("rollback mengembalikan nilai asli; cadangan ikut terhapus bersama asesmennya", async () => {
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    assert.deepEqual(await semua(), awal);
    await db.query("DELETE FROM assessments WHERE anonymous_trial_id = 'uji'");
    assert.equal((await cadangan()).length, 0);
  });
});
