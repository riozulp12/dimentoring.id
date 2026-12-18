/** Ganti nama subtes "Literasi (dalam) Bahasa Indonesia" -> "Literasi Ilmu Pengetahuan". */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { getSubtesIconKey } from "@/lib/kelas/subtesIconMap";
import { SUBTES_SNBT, namaSubtesResmi, subtesNamaCandidates } from "@/lib/shared/mapelSubtesOptions";
import { susunImpor } from "@/lib/shared/studio-soal/impor";
import { URUTAN_SUBTES_SNBT, urutkanSubtes } from "@/lib/shared/studio-soal/penugasan";
import { validasiDaftarSubtes } from "@/lib/shared/ubahSubtesMentor";
import { cariSilabusSnbt } from "@/lib/silabus/silabusSnbt";
import { ADA_PGLITE, buatDbSkema, type Pg } from "./helpers/pgliteSkema";

const BARU = "Literasi Ilmu Pengetahuan";
const LAMA = ["Literasi dalam Bahasa Indonesia", "Literasi Bahasa Indonesia"];
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");

describe("pencocokan nama lama dan baru", () => {
  it("kedua nama memetakan ke subtes yang sama; Inggris tidak tersentuh", () => {
    for (const nama of [BARU, ...LAMA]) {
      assert.equal(namaSubtesResmi(nama), BARU, nama);
      assert.equal(cariSilabusSnbt(nama, "snbt")?.kunci, "lbi", nama);
      assert.equal(getSubtesIconKey(nama), "book-2", nama);
      for (const master of [BARU, ...LAMA]) {
        assert.ok(subtesNamaCandidates(nama).includes(master), `${nama} -> ${master}`);
        const r = validasiDaftarSubtes([nama], [{ id: "x", nama: master }]);
        assert.deepEqual(r, { ok: true, subtesIds: ["x"] }, `${nama} -> ${master}`);
      }
    }
    assert.equal(namaSubtesResmi("Literasi dalam Bahasa Inggris"), "Literasi dalam Bahasa Inggris");
    assert.ok(!subtesNamaCandidates(BARU).some((n) => /Inggris/.test(n)));
    assert.equal(validasiDaftarSubtes([BARU, LAMA[0]], [{ id: "x", nama: BARU }]).ok, false, "satu subtes tidak boleh dua kali");
    assert.deepEqual(urutkanSubtes([{ nama: "Penalaran Matematika" }, { nama: LAMA[0] }]).map((x) => x.nama), [LAMA[0], "Penalaran Matematika"]);
  });

  it("impor soal: berkas bernama lama atau baru masuk ke subtes yang sama, apa pun nama di database", () => {
    for (const diDb of [BARU, LAMA[0]]) {
      for (const diBerkas of [BARU, ...LAMA]) {
        const hasil = susunImpor({
          soalCsv: "",
          soalBaris: [["subtes", "tipe", "redaksi", "kunci", "pembahasan"], [diBerkas, "isian", "Berapa 1+1?", "2", "Satu ditambah satu sama dengan dua."]],
          subtes: [{ id: "s-lbi", nama: diDb, kategori: "literasi" }],
          topik: [],
        });
        const galat = hasil.galat.filter((g) => g.kolom === "subtes");
        assert.deepEqual(galat, [], `${diBerkas} dengan database ${diDb}`);
        assert.equal(hasil.soal[0]?.subtes_id, "s-lbi", `${diBerkas} dengan database ${diDb}`);
      }
    }
  });
});

describe("teks tampilan", () => {
  it("daftar resmi memakai nama baru", () => {
    assert.ok((SUBTES_SNBT as readonly string[]).includes(BARU));
    assert.ok((URUTAN_SUBTES_SNBT as readonly string[]).includes(BARU));
  });

  it("tak ada sisa nama lama di app, components, lib selain tabel alias", () => {
    const alias = ["lib/shared/mapelSubtesOptions.ts", "lib/silabus/silabusSnbt.ts"];
    const sisa: string[] = [];
    for (const akar of ["app", "components", "lib"]) {
      for (const f of readdirSync(akar, { recursive: true, encoding: "utf8" })) {
        const berkas = join(akar, f).replace(/\\/g, "/");
        if (!/\.tsx?$/.test(berkas) || alias.includes(berkas)) continue;
        // "Literasi B. Indonesia" di komentar menjelaskan data lama, bukan teks tampilan.
        if (/literasi (dalam )?bahasa indonesia/i.test(baca(berkas))) sisa.push(berkas);
      }
    }
    assert.deepEqual(sisa, []);
  });
});

const SQL = "db/rename_subtes_literasi";
const DRY = "db/test_rename_subtes_literasi_DRYRUN.sql";
const tanpaIndentasi = (s: string) => s.split("\n").map((b) => b.trim()).filter(Boolean).join("\n");

describe("SQL ganti nama: statis", () => {
  it("ROLLBACK bawaan; DRYRUN menjalankan pernyataan yang sama; verify hanya baca; snapshot tidak disentuh", () => {
    for (const b of [`${SQL}.sql`, `${SQL}_rollback.sql`]) {
      assert.match(baca(b), /^ROLLBACK;/m, b);
      assert.doesNotMatch(baca(b), /^COMMIT;/m, b);
    }
    const isi = baca(`${SQL}.sql`).split("BEGIN;\n")[1].split("\nROLLBACK;")[0];
    assert.ok(tanpaIndentasi(baca(DRY)).includes(tanpaIndentasi(isi)));
    assert.match(baca(DRY), /RAISE EXCEPTION USING ERRCODE = 'SIDR2'/);
    const kode = (b: string) => baca(b).replace(/^\s*--.*$/gm, "");
    for (const b of [`${SQL}.sql`, `${SQL}_rollback.sql`]) assert.doesNotMatch(kode(b), /payments|item_snapshot|latihan_sesi|Inggris/, b);
    assert.doesNotMatch(kode(`${SQL}_verify.sql`), /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/);
  });
});

describe("SQL ganti nama: dijalankan di PGlite", { skip: !ADA_PGLITE }, () => {
  let db: Pg;
  const semua = async () => (await db.query<{ t: string }>(
    `SELECT nama AS t FROM subtes UNION ALL SELECT nama FROM paket_latihan_produk UNION ALL SELECT nama FROM kelas
     UNION ALL SELECT x.e->>'nama' FROM snbt_konfigurasi k, jsonb_array_elements(k.subtes) x(e) ORDER BY 1`,
  )).rows.map((r) => r.t);
  const jalankan = async (berkas: string) => db.exec(baca(berkas).replace(/^ROLLBACK;/m, "COMMIT;"));

  before(async () => {
    db = await buatDbSkema();
    await db.exec(baca("db/seed_subtes.sql"));
    await db.exec(`UPDATE subtes SET nama = '${LAMA[0]}' WHERE nama = '${BARU}';
      INSERT INTO paket_latihan_produk (nama, cakupan) VALUES ('Paket ${LAMA[1]} HOTS', 'semua');`);
  });
  after(async () => db?.close());

  it("DRYRUN lulus tanpa mengubah data; migrasi idempotent; rollback mengembalikan", async () => {
    const awal = await semua();
    await db.exec(baca(DRY));
    assert.deepEqual(await semua(), awal);

    await jalankan(`${SQL}.sql`);
    const sesudah = await semua();
    assert.ok(sesudah.includes(BARU) && sesudah.includes(`Paket ${BARU} HOTS`) && sesudah.includes("Literasi dalam Bahasa Inggris"));
    assert.ok(!sesudah.some((n) => /literasi.*indonesia/i.test(n)), sesudah.join(" | "));
    await jalankan(`${SQL}.sql`);
    assert.deepEqual(await semua(), sesudah);

    await jalankan(`${SQL}_rollback.sql`);
    assert.ok((await semua()).includes(LAMA[0]));
  });
});
