import "./helpers/envSupabaseUji";
import { before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db, type Row } from "./_fakeSupabase";
import { TRIAL_COOKIE_NAME } from "@/lib/assessment/trial";
import { bacaNilaiPilihan, bacaRumus } from "@/lib/assessment/calculatePeluang";
import { bolehDiisi, ISIAN_KOSONG, isianSah, payloadMapel, type IsianMapel } from "@/lib/assessment/formMapel";
import { ADA_PGLITE, buatDbSkema, jalankanPatch } from "./helpers/pgliteSkema";
import { uraiMapelKelompok } from "@/lib/shared/kelompokProdi/uraiMapel";
import {
  hitungPilihan,
  mapelPendukungAktif,
  nilaiPendukung,
  pelanggaranBatas,
  selMapel,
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

test("tanpa field baru: P = R, hanya bonus yang menambah", () => {
  const h = hitungPilihan(83.4, 1.5, masukan({}), kelompok(33));
  assert.deepEqual([h.nilaiAkhir, h.nilaiW70, h.pSumber], [84.9, 84.9, "asumsi_sama_dengan_rapor"]);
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

test("Kedokteran: Biologi dan Kimia terisi, dirata-rata", () => {
  const h = hitungPilihan(80, 0, sma({ Biologi: 90, Kimia: 94 }), kelompok(36));
  assert.equal(h.pNilai, 92);
  assert.equal(h.nilaiAkhir, 86); // 0,5 x 80 + 0,5 x 92
  assert.equal(h.pSumber, "mapel_pendukung");
});

test("satu isian dipakai dua pilihan; SMK satu isian", () => {
  const m = sma({ Kimia: 90 });
  for (const id of [36, 33]) assert.deepEqual(nilaiPendukung(80, m, kelompok(id)).pMapel, [{ mapel: "Kimia", nilai: 90 }]);
  const smk = masukan({ jenisSekolah: "smk", smk: { produkKreatif: 88 } });
  assert.equal(nilaiPendukung(70, smk, null).p, 88);
});

test("batas: dua dari satu grup eksklusif dan melebihi maks_mapel ditolak", () => {
  const sel33 = selMapel(kelompok(33), "merdeka", null)!;
  assert.match(pelanggaranBatas(new Set(["Fisika", "Kimia"]), sel33)!, /Fisika atau Kimia/);
  assert.equal(pelanggaranBatas(new Set(["Fisika", "Matematika Tingkat Lanjut"]), sel33), null);
  const tiga = { grup: [["Biologi"], ["Kimia"], ["Fisika"]], maks: 2, bebas: false };
  assert.match(pelanggaranBatas(new Set(["Biologi", "Kimia", "Fisika"]), tiga)!, /paling banyak 2/);
});

test("formulir: isian terlarang dinonaktifkan, mapel dipakai bersama, isian usang tidak dikirim", () => {
  const blok = [
    { namaProdi: "Kedokteran", kelompok: kelompok(36) },
    { namaProdi: "Teknik", kelompok: kelompok(33) },
  ];
  const isian: IsianMapel = { ...ISIAN_KOSONG, jenisSekolah: "sma", nilai: { Kimia: "90", Sejarah: "70" } };
  assert.equal(bolehDiisi(isian, blok, "Fisika"), false);
  assert.equal(bolehDiisi(isian, blok, "Biologi"), true);
  assert.equal(bolehDiisi(isian, blok, "Kimia"), true);
  assert.deepEqual(payloadMapel(isian, blok), { jenisSekolah: "sma", kurikulum: "merdeka", nilaiMapel: { Kimia: 90 } });
  assert.equal(isianSah({ ...isian, nilai: { Kimia: "90", Fisika: "80" } }, blok), false);
  assert.equal(isianSah({ ...isian, nilai: { Kimia: "101" } }, blok), false);
  assert.deepEqual(payloadMapel(ISIAN_KOSONG, blok), {});
});

test("pembaca versi v1/v2/v3 dan pembaca per pilihan", () => {
  assert.equal(bacaRumus({}, 80), null);
  for (const versi of ["v2", "v3", "v4"]) {
    assert.deepEqual(bacaRumus({ rumus_versi: versi, nilai_w70: 82 }, 80), { versi, rentang: [80, 82], bonus: 0 });
  }
  const header = { nilaiAkhir: 77, label: "Sedang" };
  assert.deepEqual(bacaNilaiPilihan({ nilai_akhir: null }, header), { ...header, rentang: null, rinci: null });
  assert.deepEqual(bacaNilaiPilihan({}, header), { ...header, rentang: null, rinci: null });
  const h = bacaNilaiPilihan({ nilai_akhir: 86, nilai_akhir_w70: 83.6, p_nilai: 92, p_sumber: "smk", p_mapel: [] }, header);
  assert.deepEqual([h.nilaiAkhir, h.label, h.rentang], [86, "Tinggi", [83.6, 86]]);
});

describe("rute SNBP", () => {
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  let db: Db;
  let fake: ReturnType<typeof buatFakeSupabase>;
  let rute: typeof import("@/app/api/assessment/snbp/route");

  before(async () => {
    delete process.env.GEMINI_API_KEY;
    const { supabaseServer } = await import("@/lib/supabase/server");
    Object.assign(supabaseServer as unknown as Record<string, unknown>, {
      from: (t: string) => fake.from(t),
      rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
    });
    rute = await import("@/app/api/assessment/snbp/route");
  });

  beforeEach(() => {
    const prodi = (n: number, nama_jurusan: string) => ({
      id: uuid(n), nama_universitas: "Universitas Uji", nama_jurusan, jenjang: "S1", jalur: "snbp",
      provinsi_id: uuid(9), rumpun: "saintek", kuota_tahun_berjalan: 40, jumlah_peminat_tahun_lalu: 400,
    });
    const peta = (nama_normal: string, id: number) => ({
      nama_normal, status: "otomatis", kelompok_id: id, ref_kelompok_prodi: kelompok(id),
    });
    db = {
      ptn_jurusan: [prodi(1, "Kedokteran"), prodi(2, "Teknik Mesin"), prodi(3, "Prodi Tanpa Peta")],
      pemetaan_prodi_kelompok: [peta("kedokteran", 36), peta("teknik mesin", 33)],
      assessments: [],
      assessment_pilihan: [],
    };
    fake = buatFakeSupabase(db);
    fake.rpcHandlers.latihan_batas_laju = () => ({ data: true, error: null });
  });

  const kirim = (ids: number[], tambahan: Record<string, unknown> = {}) =>
    rute.POST(
      new NextRequest("http://localhost/api/assessment/snbp", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `${TRIAL_COOKIE_NAME}=${uuid(500)}` },
        body: JSON.stringify({
          nilaiRapor: { semester1: 80, semester2: 80, semester3: 80, semester4: 80, semester5: 80 },
          pilihan: ids.map((n) => ({ ptnJurusanId: uuid(n) })),
          ...tambahan,
        }),
      }),
    );
  const isiSma = { jenisSekolah: "sma", kurikulum: "merdeka", nilaiMapel: { Biologi: 96, Fisika: 70 } };
  const hasil = () => {
    const a = db.assessments[0] as Row & { input_data: Record<string, unknown> };
    const pilihan = db.assessment_pilihan.filter((p) => p.is_rekomendasi === false);
    return { a, pilihan };
  };
  const nyalakan = async (aksi: () => Promise<void>) => {
    process.env.SNBP_MAPEL_PENDUKUNG_AKTIF = "true";
    try {
      await aksi();
    } finally {
      delete process.env.SNBP_MAPEL_PENDUKUNG_AKTIF;
    }
  };

  test("saklar mati: field baru diabaikan, P = R dan tanpa kolom baru", async () => {
    assert.equal((await kirim([1, 2], { ...isiSma, smk: { toString: 1 } })).status, 201);
    const { a, pilihan } = hasil();
    assert.equal(a.nilai_akhir, 80);
    assert.equal(a.input_data.rumus_versi, "v4");
    assert.ok(!("nilaiMapel" in a.input_data));
    assert.ok(pilihan.every((p) => !("nilai_akhir" in p) && !("p_sumber" in p)));
  });

  test("v4: bonus menambah nilai, nilai_prestasi tetap dari tabel lama", async () => {
    const prestasi = { jenisPrestasi: "Akademik", tingkatKejuaraan: "kabupaten_kota", juaraBerapa: "juara_2" };
    assert.equal((await kirim([1], { prestasi })).status, 201);
    const { a } = hasil();
    assert.deepEqual([a.nilai_akhir, a.nilai_prestasi], [80.75, 65]);
    assert.deepEqual(
      [a.input_data.rumus_versi, a.input_data.bonus_prestasi, a.input_data.nilai_w70, "u" in a.input_data],
      ["v4", 0.75, 80.75, false],
    );
  });

  test("saklar nyala: nilai beda per pilihan, assessments = pilihan pertama", () =>
    nyalakan(async () => {
      assert.equal((await kirim([1, 2], isiSma)).status, 201);
      const { a, pilihan } = hasil();
      assert.deepEqual(pilihan.map((p) => p.nilai_akhir), [88, 75]);
      assert.equal(a.nilai_akhir, 88);
      assert.equal(a.input_data.nilai_w70, pilihan[0].nilai_akhir_w70);
      assert.equal(a.input_data.rumus_versi, "v4");
      assert.ok(Number(pilihan[0].peluang_score) > Number(pilihan[1].peluang_score));
    }));

  test("saklar nyala: tanpa isian atau tanpa kelompok: P = R", () =>
    nyalakan(async () => {
      assert.equal((await kirim([3], isiSma)).status, 201);
      const { a, pilihan } = hasil();
      assert.equal(a.input_data.rumus_versi, "v4");
      assert.deepEqual([pilihan[0].nilai_akhir, pilihan[0].p_sumber], [80, "asumsi_sama_dengan_rapor"]);
    }));

  test("saklar nyala: melanggar grup eksklusif ditolak tanpa menyimpan", () =>
    nyalakan(async () => {
      const res = await kirim([2], { ...isiSma, nilaiMapel: { Fisika: 90, Kimia: 90 } });
      assert.equal(res.status, 400);
      assert.equal(db.assessments.length, 0);
    }));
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
    const grup = await db.query<Record<string, unknown>>(
      "SELECT mapel_grup_merdeka, mapel_grup_k13_ipa, mapel_grup_k13_ips, mapel_grup_k13_bahasa FROM ref_kelompok_prodi ORDER BY id",
    );
    assert.deepEqual(grup.rows.map((r) => Object.values(r)), baris.map((b) => b.grup));
    const tipe = await db.query<{ k: string }>(
      `SELECT column_name || ':' || data_type AS k FROM information_schema.columns
        WHERE table_name = 'assessment_pilihan' AND column_name IN ('nilai_akhir', 'nilai_akhir_w70', 'p_nilai', 'p_sumber', 'p_mapel')
        ORDER BY column_name`,
    );
    assert.deepEqual(tipe.rows.map((r) => r.k), [
      "nilai_akhir:numeric", "nilai_akhir_w70:numeric", "p_mapel:jsonb", "p_nilai:numeric", "p_sumber:text",
    ]);
    await patch("db/mapel_pendukung_pilihan_rollback.sql");
    await db.close();
  });
});
