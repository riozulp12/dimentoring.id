/**
 * Hitung ulang hasil SNBP v1/v2 -> v4 (db/hitung_ulang_bonus_prestasi.sql). Data uji dibuat sendiri.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";
import {
  bonusPrestasi,
  calculatePeluang,
  getNilaiAkhirLabel,
  hitungNilaiAkhirV4,
  JUARA_BERAPA_OPTIONS,
  TINGKAT_KEJUARAAN_OPTIONS,
} from "@/lib/assessment/calculatePeluang";

const PATCH = "db/hitung_ulang_bonus_prestasi";
const DRY = "db/test_hitung_ulang_bonus_prestasi_DRYRUN.sql";
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r/g, "");
const isi = (sql: string) => sql.slice(sql.indexOf("\nBEGIN;\n") + 8, sql.indexOf("\nROLLBACK;")).trim();

describe("hitung ulang bonus prestasi: berkas", () => {
  it("DRY-RUN memuat isi migrasi yang sama persis", () => {
    assert.ok(baca(DRY).includes(isi(baca(`${PATCH}.sql`))));
  });
});

describe("hitung ulang bonus prestasi: di PGlite", { skip: !ADA_PGLITE && "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  const prodi = "d5000000-0000-4000-8000-000000000001";
  const rata = (s: number[]) => s.reduce((a, b) => a + b, 0) / s.length;
  const sama = (n: number) => [n, n, n, n, n];
  type Kasus = { s: number[]; t: string; j: string; versi: "v2" | undefined };
  const kasus: Kasus[] = [
    { s: sama(93.66), t: "kabupaten_kota", j: "juara_2", versi: "v2" },
    { s: [89.73, 89.73, 89.73, 89.73, 89.74], t: "nasional", j: "partisipasi", versi: undefined },
    { s: sama(99), t: "internasional", j: "juara_1", versi: "v2" },
    // 200 kasus acak (semester 2 desimal), semua kombinasi tingkat x juara.
    ...Array.from({ length: 200 }, (_, i): Kasus => ({
      s: [1, 2, 3, 4, 5].map((n) => ((i * 7919 + n * 104729) % 10001) / 100),
      t: TINGKAT_KEJUARAAN_OPTIONS[i % 4].value,
      j: JUARA_BERAPA_OPTIONS[Math.floor(i / 4) % 4].value,
      versi: i % 2 ? "v2" : undefined,
    })),
  ];
  const id = (i: number) => `d5000000-0000-4000-8000-${String(100 + i).padStart(12, "0")}`;
  const input = (s: number[], prestasi: unknown, versi?: string) => ({
    nilaiRapor: Object.fromEntries(s.map((n, i) => [`semester${i + 1}`, n])),
    prestasi,
    ...(versi && { rumus_versi: versi }),
  });
  const sah = { tingkatKejuaraan: "nasional", juaraBerapa: "juara_1" };
  const TIDAK_DISENTUH: [string, unknown, number | null][] = [
    [id(900), input(sama(80), null, "v2"), null],
    [id(901), input(sama(80), null), null],
    [id(902), input(sama(80), sah, "v3"), 90],
    [id(903), input(sama(80), sah, "v4"), 90],
    [id(904), input(sama(80), { ...sah, tingkatKejuaraan: "toString" }, "v2"), 90],
    [id(905), input(sama(80), { ...sah, juaraBerapa: "__proto__" }, "v2"), 90],
    [id(906), input([80], sah, "v2"), 90],
    [id(907), input(sama(80), null), 90],
  ];

  // Ditahan: v4 lebih rendah dari nilai tersimpan.
  const DITAHAN: [string, unknown, number, number][] = [
    [id(910), input(sama(60), { tingkatKejuaraan: "internasional", juaraBerapa: "juara_1" }), 80, 63],
    [id(911), input(sama(80), { tingkatKejuaraan: "internasional", juaraBerapa: "juara_1" }, "v2"), 85, 83],
  ];
  // Diproses: naik, dan sama persis.
  const DIPROSES: [string, unknown, number, number][] = [
    [id(920), input(sama(93.66), { tingkatKejuaraan: "kabupaten_kota", juaraBerapa: "juara_2" }, "v2"), 93.66, 94.41],
    [id(921), input(sama(80), sah, "v2"), 82, 82],
  ];

  const semua = async () =>
    (
      await db.query<Record<string, unknown>>(
        `SELECT a.id, a.nilai_akhir::float8 AS n, a.nilai_akhir_label AS label, a.input_data AS input,
                a.rata_rata_rapor::float8 AS r, a.nilai_prestasi::float8 AS a,
                p.peluang_score::float8 AS peluang, p.peluang_label AS peluang_label, to_jsonb(p) AS pilihan
           FROM assessments a JOIN assessment_pilihan p ON p.assessment_id = a.id ORDER BY a.id`,
      )
    ).rows;
  const cadangan = async () => (await db.query("SELECT * FROM assessment_snbp_cadangan_v2 ORDER BY assessment_id")).rows;
  const verify = async () => (await db.query<{ cek: string; lulus: boolean }>(baca(`${PATCH}_verify.sql`))).rows;

  async function tambah(idBaris: string, data: unknown, a: number | null, perPilihan: number | null, nilai = 1) {
    await db.query(
      `INSERT INTO assessments (id, anonymous_trial_id, jalur, input_data, rata_rata_rapor, nilai_prestasi, nilai_akhir, nilai_akhir_label)
       VALUES ($1, 'uji', 'snbp', $2, 80, $3, $4, 'lama')`,
      [idBaris, JSON.stringify(data), a, nilai],
    );
    await db.query(
      `INSERT INTO assessment_pilihan (assessment_id, urutan_pilihan, ptn_jurusan_id, keketatan_score, keketatan_label,
                                       peluang_score, peluang_label, nilai_akhir, nilai_akhir_w70)
       VALUES ($1, 1, $2, 17.35, 'Sedang', 1, 'lama', $3, $3)`,
      [idBaris, prodi, perPilihan],
    );
  }

  let awal: Record<string, unknown>[];
  before(async () => {
    db = await buatDbSkema();
    await db.exec("DROP TABLE assessment_snbp_cadangan_v2, assessment_pilihan_cadangan_v2");
    await db.exec(`INSERT INTO provinsi (nama) VALUES ('Uji');
      INSERT INTO ptn_jurusan (id, nama_universitas, nama_jurusan, rumpun, jenjang, provinsi_id, kuota_tahun_berjalan,
                               jumlah_peminat_tahun_lalu, jalur, sumber_data, tahun_data)
      SELECT '${prodi}', 'PTN', 'Prodi', 'saintek', 'S1', id, 20, 100, 'snbp', 'uji', 2026 FROM provinsi WHERE nama = 'Uji'`);
    // Sebagian baris punya kolom nilai per pilihan (dibuat saat saklar mapel pendukung menyala).
    for (const [i, k] of kasus.entries()) {
      await tambah(id(i), input(k.s, { tingkatKejuaraan: k.t, juaraBerapa: k.j }, k.versi), 70, i % 2 ? 1 : null);
    }
    for (const [idBaris, data, a] of TIDAK_DISENTUH) await tambah(idBaris, data, a, 1);
    for (const [idBaris, data, nilai] of [...DITAHAN, ...DIPROSES]) await tambah(idBaris, data, 70, nilai, nilai);
    awal = await semua();
  });
  after(async () => db?.close());

  it("DRY-RUN lulus sebelum migrasi dan tidak meninggalkan apa pun", async () => {
    await db.exec(baca(DRY));
    assert.deepEqual(await semua(), awal);
    const t = (await db.query<{ t: string | null }>("SELECT to_regclass('assessment_snbp_cadangan_v2')::text AS t")).rows;
    assert.equal(t[0].t, null);
  });

  it("hasil SQL sama dengan TypeScript v4; yang bukan sasaran tidak berubah", async () => {
    await jalankanPatch(db, `${PATCH}.sql`);
    const hasil = new Map((await semua()).map((r) => [r.id as string, r]));
    for (const [i, k] of kasus.entries()) {
      const r = hasil.get(id(i))!;
      const bonus = bonusPrestasi(k.t, k.j);
      const n = hitungNilaiAkhirV4(rata(k.s), bonus, { w: 0.5 });
      const w70 = hitungNilaiAkhirV4(rata(k.s), bonus, { w: 0.7 });
      const peluang = calculatePeluang(n, 17.35);
      const d = r.input as Record<string, unknown>;
      const p = r.pilihan as Record<string, unknown>;
      assert.deepEqual(
        [r.n, r.label, r.r, r.a, d.nilai_w70, d.rumus_versi, d.bonus_prestasi, d.w, d.p_sumber, r.peluang, r.peluang_label],
        [n, getNilaiAkhirLabel(n), 80, 70, w70, "v4", bonus, 0.5, "asumsi_sama_dengan_rapor", peluang.score, peluang.label],
        `kasus ${i}: ${k.s.join(",")} ${k.t} ${k.j}`,
      );
      assert.deepEqual([p.nilai_akhir, p.nilai_akhir_w70], i % 2 ? [n, w70] : [null, null]);
    }
    assert.deepEqual([0, 1, 2].map((i) => hasil.get(id(i))!.n), [94.41, 90.23, 100]);
    for (const [idBaris] of [...TIDAK_DISENTUH, ...DITAHAN]) {
      assert.deepEqual(hasil.get(idBaris), awal.find((r) => r.id === idBaris), idBaris);
    }
    for (const [idBaris, , , v4] of DIPROSES) {
      const r = hasil.get(idBaris)!;
      assert.deepEqual([r.n, (r.input as Record<string, unknown>).rumus_versi], [v4, "v4"], idBaris);
    }
    const dicadangkan = new Set((await cadangan()).map((c) => (c as { assessment_id: string }).assessment_id));
    for (const [idBaris] of DITAHAN) assert.equal(dicadangkan.has(idBaris), false, idBaris);
    // Kontrol: tanpa penahanan, baris itu memang akan turun.
    for (const [, , lama, v4] of DITAHAN) assert.ok(v4 < lama);
  });

  it("jalan dua kali: tidak berubah, cadangan tidak tertimpa, verify lulus", async () => {
    const [sesudah, simpanan] = [await semua(), await cadangan()];
    assert.equal(simpanan.length, kasus.length + DIPROSES.length);
    await jalankanPatch(db, `${PATCH}.sql`);
    assert.deepEqual(await semua(), sesudah);
    assert.deepEqual(await cadangan(), simpanan);
    const cek = await verify();
    assert.equal(cek.length, 8);
    assert.deepEqual(cek.filter((c) => !c.lulus), []);
    await db.exec(baca(DRY));
  });

  it("query hitung di komentar migrasi bisa dijalankan", async () => {
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    const blok = baca(`${PATCH}.sql`).split("\nBEGIN;")[0];
    const query = (awalan: string) =>
      blok.slice(blok.indexOf(awalan)).split("\n").slice(1).join("\n").split(";")[0].replace(/^--/gm, "");
    const hitung = (await db.query<Record<string, unknown>>(query("-- (a)"))).rows[0];
    assert.deepEqual(
      [hitung.diproses, hitung.ditahan, hitung.dilewati].map(Number),
      [kasus.length + DIPROSES.length, DITAHAN.length, 4],
    );
    const arah = (await db.query<Record<string, unknown>>(query("-- (b)"))).rows[0];
    assert.equal(Number(arah.ditahan), DITAHAN.length);
    assert.equal((await db.query(query("-- (c)"))).rows.length, 1);
  });

  it("rollback mengembalikan nilai asli; tanpa kolom per pilihan tetap jalan; cadangan ikut terhapus", async () => {
    assert.deepEqual(await semua(), awal);
    await db.exec("ALTER TABLE assessment_pilihan DROP COLUMN nilai_akhir, DROP COLUMN nilai_akhir_w70");
    await jalankanPatch(db, `${PATCH}.sql`);
    assert.deepEqual((await verify()).filter((c) => !c.lulus), []);
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    await db.query("DELETE FROM assessments WHERE anonymous_trial_id = 'uji'");
    assert.equal((await cadangan()).length, 0);
  });
});
