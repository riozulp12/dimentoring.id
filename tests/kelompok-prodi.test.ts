/**
 * Kelompok prodi SNBP (FR-3.8c): normalisasi, urai mapel, pemetaan otomatis, berkas SQL.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";
import { normalisasiNamaProdi } from "@/lib/shared/kelompokProdi/normalisasi";
import { petakanOtomatis } from "@/lib/shared/kelompokProdi/petakan";
import { uraiMapelKelompok } from "@/lib/shared/kelompokProdi/uraiMapel";
import { BERKAS_SUMBER, sqlDryRun, sqlMigrasi, uraiBaris, type SumberKepmen } from "@/scripts/buat-seed-kelompok-prodi";
import { hitungNama, sqlBenih } from "@/scripts/buat-seed-pemetaan-prodi";

const sumber = JSON.parse(readFileSync(BERKAS_SUMBER, "utf8")) as SumberKepmen;
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r/g, "");

describe("normalisasiNamaProdi", () => {
  const contoh: [string, string][] = [
    ["Pend. Sejarah", "pendidikan sejarah"],
    ["Adm. Negara", "administrasi negara"],
    ["Akuntansi Sektor Publik PSDKU Siak", "akuntansi sektor publik"],
    ["PGSD PSDKU Sawahlunto", "pendidikan guru sekolah dasar"],
    ["Bimb. Konseling", "bimbingan konseling"],
    ["Akutansi", "akuntansi"],
    ["AGRIBISNIS (KAMPUS KABUPATEN SIJUNJUNG)", "agribisnis"],
    ["PSDKU TEKNIK INFORMATIKA KAB. NGANJUK", "teknik informatika"],
    ["D4 Sains Data Terapan", "sains data"],
    ["PEND. GURU PEND ANAK USIA DINI (PG-PAUD)", "pendidikan guru pendidikan anak usia dini"],
  ];
  for (const [asal, hasil] of contoh) it(asal, () => assert.equal(normalisasiNamaProdi(asal), hasil));

  it("idempoten untuk semua nama di CSV (API mensyaratkannya)", () => {
    for (const n of hitungNama().keys()) assert.equal(normalisasiNamaProdi(n), n);
  });
});

describe("uraiMapelKelompok", () => {
  const unik = sumber.meta.mapel_unik;
  const teks = (no: number) => sumber.kelompok_prodi.find((k) => k.no === no)!.kurikulum_merdeka;

  it("baris 17 Komputer", () =>
    assert.deepEqual(uraiMapelKelompok(teks(17), unik), {
      calon: ["Matematika Tingkat Lanjut"], grup: [["Matematika Tingkat Lanjut"]], maks: 2, bebas: false, perluTinjau: false,
    }));
  it("baris 32 Pendidikan: bebas, maks 1", () =>
    assert.deepEqual(uraiMapelKelompok(teks(32), unik), { calon: [], grup: [], maks: 1, bebas: true, perluTinjau: false }));
  it("Fisika/Kimia: eksklusif, maks 1", () =>
    assert.deepEqual(uraiMapelKelompok("Fisika/Kimia", unik), {
      calon: ["Fisika", "Kimia"], grup: [["Fisika", "Kimia"]], maks: 1, bebas: false, perluTinjau: false,
    }));
  it("baris 33: eksklusif bercampur dan/atau ditandai perlu tinjau", () => {
    const h = uraiMapelKelompok(teks(33), unik);
    assert.deepEqual([h.calon, h.maks, h.perluTinjau], [["Fisika", "Kimia", "Matematika Tingkat Lanjut"], 2, true]);
  });
  it("dan/atau: maks 2", () => {
    const h = uraiMapelKelompok(teks(36), unik);
    assert.deepEqual([h.calon, h.maks, h.perluTinjau], [["Biologi", "Kimia"], 2, false]);
  });
  it("nama tak dikenal: perlu tinjau", () => assert.equal(uraiMapelKelompok("Alkimia", unik).perluTinjau, true));
  it("59 x 4 kolom: hanya baris 33 dan 50 yang perlu tinjau", () =>
    assert.deepEqual(uraiBaris(sumber).filter((b) => b.perluTinjau).map((b) => b.id), [33, 50]));
});

describe("petakanOtomatis", () => {
  const otomatis = (kelompokId: number) => ({ status: "otomatis", kelompokId });
  const harapan: [string, ReturnType<typeof otomatis> | "tinjau" | null][] = [
    ["Adm. Negara", otomatis(48)],
    ["Akuntansi Sektor Publik PSDKU Siak", otomatis(26)],
    ["Bisnis Digital", "tinjau"],
    ["Etnomusikologi", otomatis(1)],
    ["Ilmu Biologi", otomatis(13)],
    ["Kajian Film/TV/Media", "tinjau"],
    ["Kosmetik dan Perawatan Kecantikan", null],
    ["Manajemen Rekayasa Konstruksi Gedung", "tinjau"],
    ["Pend Geografi", otomatis(32)],
    ["Pend. Sejarah", otomatis(32)],
    ["PGSD PSDKU Sawahlukto", otomatis(32)],
    ["Pendidikan Teknik Boga", "tinjau"],
    ["Perancangan Bangunan Gedung", "tinjau"],
    ["Produksi Film dan Televisi", "tinjau"],
    ["Sastra Jawa Kuno", otomatis(4)],
    ["Sumberdaya Akuatik", otomatis(22)],
    ["Teknik K3", "tinjau"],
    ["Teknik Perancangan Irigasi dan Pantai", otomatis(33)],
    ["Teknologi Hasil Perkebunan", "tinjau"],
    ["Teknologi Rekayasa Arsitektur Perkapalan", "tinjau"],
  ];
  for (const [nama, h] of harapan) {
    it(nama, () => {
      const p = petakanOtomatis(normalisasiNamaProdi(nama));
      if (h === "tinjau") assert.equal(p?.status, "tinjau");
      else assert.deepEqual(p, h);
    });
  }
  it("prioritas kedokteran gigi/hewan; pendidikan dokter bukan kependidikan", () => {
    assert.deepEqual(petakanOtomatis("kedokteran gigi"), otomatis(37));
    assert.deepEqual(petakanOtomatis("pendidikan dokter hewan"), otomatis(38));
    assert.deepEqual(petakanOtomatis("pendidikan kedokteran"), otomatis(36));
    assert.deepEqual(petakanOtomatis("teknologi kedokteran gigi"), { status: "tinjau", kandidat: [37] });
  });
});

describe("kelompok prodi: berkas SQL", () => {
  it("sama dengan keluaran skrip pembangkit", () => {
    assert.equal(baca("db/kelompok_prodi_snbp.sql"), sqlMigrasi(sumber));
    assert.equal(baca("db/test_kelompok_prodi_snbp_DRYRUN.sql"), sqlDryRun(sumber));
    assert.equal(baca("db/seed_pemetaan_prodi.sql"), sqlBenih(hitungNama()));
  });
});

describe("kelompok prodi: di PGlite", { skip: !ADA_PGLITE && "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  const jumlah = async (sql: string) => Number((await db.query<{ n: number }>(sql)).rows[0].n);
  const lulus = async () => (await db.query<{ lulus: boolean }>(baca("db/kelompok_prodi_snbp_verify.sql"))).rows;

  before(async () => {
    db = await buatDbSkema();
    await db.exec("DROP TABLE IF EXISTS pemetaan_prodi_kelompok; DROP TABLE IF EXISTS ref_kelompok_prodi;");
  });
  after(async () => db?.close());

  it("DRY-RUN lulus dan tidak meninggalkan tabel", async () => {
    await db.exec(baca("db/test_kelompok_prodi_snbp_DRYRUN.sql"));
    assert.equal(await jumlah("SELECT count(*) AS n FROM pg_class WHERE relname = 'ref_kelompok_prodi'"), 0);
  });

  it("migrasi + benih dua kali tidak menimpa suntingan; verify lulus; rollback bersih", async () => {
    await jalankanPatch(db, "db/kelompok_prodi_snbp.sql");
    await db.exec(baca("db/seed_pemetaan_prodi.sql"));
    await db.exec("UPDATE ref_kelompok_prodi SET diverifikasi_manusia = true WHERE id = 1");
    await db.exec("UPDATE pemetaan_prodi_kelompok SET status = 'manual', kelompok_id = 2 WHERE nama_normal = 'sejarah'");
    await jalankanPatch(db, "db/kelompok_prodi_snbp.sql");
    await db.exec(baca("db/seed_pemetaan_prodi.sql"));
    assert.equal(await jumlah("SELECT count(*) AS n FROM ref_kelompok_prodi WHERE diverifikasi_manusia"), 1);
    assert.equal(await jumlah("SELECT count(*) AS n FROM pemetaan_prodi_kelompok WHERE status = 'manual'"), 1);
    const hasil = await lulus();
    assert.equal(hasil.length, 6);
    assert.ok(hasil.every((b) => b.lulus), JSON.stringify(hasil));
    await db.exec(baca("db/kelompok_prodi_snbp_rollback.sql").replace(/^ROLLBACK;/m, "COMMIT;"));
    assert.equal(await jumlah("SELECT count(*) AS n FROM pg_class WHERE relname = 'ref_kelompok_prodi'"), 0);
  });
});
