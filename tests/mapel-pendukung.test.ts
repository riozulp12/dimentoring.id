import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ADA_PGLITE, buatDbSkema, jalankanPatch } from "./helpers/pgliteSkema";
import { uraiMapelKelompok } from "@/lib/shared/kelompokProdi/uraiMapel";
import { calculateNilaiAkhir } from "@/lib/assessment/calculatePeluang";
import {
  hitungPilihan,
  mapelPendukungAktif,
  nilaiPendukung,
  uraiMasukanMapel,
  type KelompokMapel,
} from "@/lib/assessment/nilaiMapelPendukung";
import {
  BERKAS_SUMBER,
  sqlGrupDryRun,
  sqlGrupMigrasi,
  sqlGrupVerify,
  uraiBaris,
  type SumberKepmen,
} from "@/scripts/buat-seed-kelompok-prodi";

const sumber = JSON.parse(readFileSync(BERKAS_SUMBER, "utf8")) as SumberKepmen;
const baris = uraiBaris(sumber);
const kelompok = (id: number): KelompokMapel => {
  const b = baris.find((x) => x.id === id)!;
  return {
    maks_mapel: b.maks,
    bebas: b.bebas,
    mapel_grup_merdeka: b.grup[0],
    mapel_grup_k13_ipa: b.grup[1],
    mapel_grup_k13_ips: b.grup[2],
    mapel_grup_k13_bahasa: b.grup[3],
  };
};
const masukan = (body: Record<string, unknown>) => {
  const hasil = uraiMasukanMapel(body);
  assert.ok(hasil.ok, JSON.stringify(hasil));
  return hasil.data;
};
const sma = (nilaiMapel: Record<string, number>) => masukan({ jenisSekolah: "sma", kurikulum: "merdeka", nilaiMapel });
const ASING = "Bahasa Asing lainnya / bahasa asing yang relevan";

test("grup eksklusif baris 33 dan 50", () => {
  assert.deepEqual(baris[32].grup[0], [["Fisika", "Kimia"], ["Matematika Tingkat Lanjut"]]);
  assert.deepEqual(baris[49].grup[0], [["Ekonomi"], ["Bahasa Inggris Tingkat Lanjut", ASING]]);
  assert.deepEqual(uraiMapelKelompok("Fisika/Kimia", sumber.meta.mapel_unik).grup, [["Fisika", "Kimia"]]);
});

test("paling banyak 1 per grup dan maks_mapel", () => {
  const h = nilaiPendukung(80, sma({ Fisika: 90, Kimia: 95, "Matematika Tingkat Lanjut": 85 }), kelompok(33));
  assert.deepEqual(h.pMapel.map((m) => m.mapel), ["Kimia", "Matematika Tingkat Lanjut"]);
  assert.equal(h.p, 90);
});

test("tanpa kelompok, tanpa isian, atau mapel di luar calon: P = R", () => {
  for (const [m, k] of [
    [sma({ Fisika: 90 }), null],
    [sma({}), kelompok(33)],
    [sma({ Sejarah: 100 }), kelompok(33)],
    [masukan({}), kelompok(33)],
  ] as const) {
    assert.deepEqual(nilaiPendukung(80, m, k), { p: 80, pSumber: "asumsi_sama_dengan_rapor", pMapel: [] });
  }
});

test("tanpa field baru sama persis dengan v2", () => {
  const h = hitungPilihan(83.4, 90, masukan({}), kelompok(33));
  const v2 = calculateNilaiAkhir(83.4, 90);
  assert.deepEqual([h.nilaiAkhir, h.nilaiW70, h.label], [v2.nilaiAkhir, v2.nilaiW70, v2.label]);
});

test("sel bebas memakai satu mapel tertinggi", () => {
  const h = nilaiPendukung(80, sma({ Sejarah: 70, Biologi: 92 }), kelompok(32));
  assert.deepEqual(h.pMapel, [{ mapel: "Biologi", nilai: 92 }]);
});

test("SMK: rata-rata yang terisi, sama untuk semua pilihan", () => {
  const m = masukan({ jenisSekolah: "smk", smk: { dasarProgramKeahlian: 80, produkKreatif: 90 } });
  for (const k of [null, kelompok(33)]) assert.deepEqual(nilaiPendukung(70, m, k), { p: 85, pSumber: "smk", pMapel: [] });
  assert.equal(nilaiPendukung(70, masukan({ jenisSekolah: "smk" }), null).pSumber, "asumsi_sama_dengan_rapor");
});

test("masukan tidak sah ditolak", () => {
  for (const body of [
    JSON.parse('{"nilaiMapel":{"__proto__":90}}'),
    { nilaiMapel: { toString: 90 } },
    { nilaiMapel: { Fisika: 101 } },
    { nilaiMapel: { Fisika: "90" } },
    { nilaiMapel: [] },
    { smk: { lain: 1 } },
    { jenisSekolah: "ma" },
    { jenisSekolah: "sma", nilaiMapel: { Fisika: 90 } },
    { jenisSekolah: "sma", kurikulum: "k13", nilaiMapel: { Fisika: 90 } },
  ]) {
    assert.equal(uraiMasukanMapel(body).ok, false, JSON.stringify(body));
  }
});

test("saklar default mati", () => {
  delete process.env.SNBP_MAPEL_PENDUKUNG_AKTIF;
  assert.equal(mapelPendukungAktif(), false);
});

test("berkas SQL di repo sama dengan keluaran skrip", () => {
  const sama = (berkas: string, isi: string) =>
    assert.equal(readFileSync(berkas, "utf8").replace(/\r\n/g, "\n"), isi.replace(/\r\n/g, "\n"), berkas);
  sama("db/mapel_pendukung_pilihan.sql", sqlGrupMigrasi(sumber));
  sama("db/mapel_pendukung_pilihan_verify.sql", sqlGrupVerify(sumber));
  sama("db/test_mapel_pendukung_pilihan_DRYRUN.sql", sqlGrupDryRun(sumber));
});

describe("mapel pendukung: di PGlite", { skip: !ADA_PGLITE && "PGLITE_DIR belum diisi" }, () => {
  test("DRY-RUN, migrasi dua kali, verify semua true, rollback", async () => {
    const db = await buatDbSkema();
    const patch = (berkas: string) => jalankanPatch(db, berkas);
    await patch("db/kelompok_prodi_snbp.sql");
    await patch("db/mapel_pendukung_pilihan_rollback.sql"); // schema.sql sudah memuat kolomnya
    await db.exec(readFileSync("db/test_mapel_pendukung_pilihan_DRYRUN.sql", "utf8"));
    await patch("db/mapel_pendukung_pilihan.sql");
    await patch("db/mapel_pendukung_pilihan.sql");
    const { rows } = await db.query<{ cek: string; lulus: boolean }>(
      readFileSync("db/mapel_pendukung_pilihan_verify.sql", "utf8"),
    );
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.filter((r) => r.lulus !== true), []);
    await patch("db/mapel_pendukung_pilihan_rollback.sql");
    await db.close();
  });
});
