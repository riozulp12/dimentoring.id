/** Catatan personal hasil Assessment: aturan isi (templat dan pemeriksa jawaban AI). */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { angkaCatatan, periksaCatatan, promptCatatan, templatCatatan, type DataCatatan } from "@/lib/shared/catatanPersonal";
import { rapikanCatatan } from "@/lib/shared/catatanAssessment";

const PELUANG = ["Peluang Besar", "Peluang Sedang", "Peluang Kecil"] as const;
const PANJANG = "Pendidikan Jasmani, Kesehatan, dan Rekreasi (Kampus Kabupaten 2)";
const snbp = (peluang: string, lain: Partial<DataCatatan> = {}, jurusan = "Kedokteran"): DataCatatan => ({
  jalur: "snbp",
  rataRataRapor: 86.4,
  nilaiAkhir: 87.9,
  nilaiAkhirLabel: "Tinggi",
  prestasi: null,
  pilihan: [{ jurusan, keketatanLabel: "Ketat", peluangLabel: peluang }],
  ...lain,
});
const dua = (a: string, b: string, nama = PANJANG) => ({
  pilihan: [
    { jurusan: nama, keketatanLabel: "Ketat", peluangLabel: a },
    { jurusan: nama, keketatanLabel: "Sedang", peluangLabel: b },
  ],
});
const snbt = (label: string | null, jumlah: number, jurusan = "Ilmu Hukum"): DataCatatan => ({
  jalur: "snbt",
  pilihan: Array.from({ length: jumlah }, () => ({ jurusan, keketatanLabel: label })),
});

const SEMUA: DataCatatan[] = [
  ...PELUANG.flatMap((p) => [
    snbp(p),
    snbp(p, { prestasi: { tingkat: "nasional", juara: "juara_1" } }),
    snbp(p, { prestasi: { tingkat: "kabupaten_kota", juara: "partisipasi" } }),
    snbp(p, dua(p, "Peluang Kecil")),
    snbp(p, dua(p, p, "Hukum")),
  ]),
  ...["Sangat Ketat", "Ketat", "Sedang", "Sangat Longgar", null].flatMap((l) => [snbt(l, 1), snbt(l, 4, PANJANG)]),
];

// Daftar terpisah dari kode: kalau pemeriksa melonggar, tes ini tetap menangkap.
const FRASA = [
  "pasti", "dijamin", "jaminan", "gagal", "saingan", "kalau tidak ikut", "buruan", "terbatas", "diskon", "promo",
  "kuota", "testimoni", "terbukti", "orang tua", "siswa lain", "orang lain", "rentang", "bonus", "rumus", "bobot",
  "mapel pendukung",
];

describe("templat catatan", () => {
  it("120-180 kata, 3 paragraf, lolos pemeriksaan untuk semua kombinasi", () => {
    for (const data of SEMUA) {
      const t = templatCatatan(data);
      const kata = t.split(/\s+/).length;
      assert.ok(kata >= 120 && kata <= 180, `${kata} kata: ${t}`);
      assert.equal(t.split("\n\n").length, 3);
      assert.deepEqual(periksaCatatan(rapikanCatatan(t), data), [], t);
    }
  });

  it("tanpa frasa terlarang dan tanpa angka selain Nilai Akhir dan rata-rata rapor", () => {
    for (const data of SEMUA) {
      const t = templatCatatan(data).toLowerCase();
      for (const f of FRASA) assert.ok(!new RegExp(`\\b${f}`).test(t), `${f}: ${t}`);
      if (data.jalur === "snbt") assert.doesNotMatch(t, /peluang|lolos|\d/);
      else assert.deepEqual([...new Set(t.match(/\d+(?:[.,]\d+)*/g))].sort(), ["86,40", "87,90"]);
    }
  });

  it("tepat satu ajakan kelas, latihan gratis disebut lebih dulu", () => {
    for (const data of SEMUA) {
      const t = templatCatatan(data);
      assert.equal(t.match(/\bkelas\b/gi)?.length, 1, t);
      assert.ok(t.indexOf("latihan gratis") >= 0 && t.indexOf("latihan gratis") < t.search(/\bkelas\b/));
    }
  });

  it("Peluang Kecil: alternatif dan semangat", () => {
    for (const data of [snbp("Peluang Kecil"), snbp("Peluang Sedang", dua("Peluang Sedang", "Peluang Kecil")), snbt("Sangat Ketat", 2)]) {
      const t = templatCatatan(data);
      assert.match(t, /semangat/i);
      assert.match(t, /cadangan/);
      assert.match(t, /jalur lain/);
    }
    assert.match(templatCatatan(snbp("Peluang Besar")), /jangan kendur/);
  });
});

describe("nama prodi bersih", () => {
  const KASUS: [string, string][] = [
    ["FAKULTAS MATEMATIKA DAN ILMU PENGETAHUAN ALAM - FISIKA", "Fisika"],
    ["FMIPA/SAINS/FISIKA", "Fisika"],
    ["Fakultas Matematika dan Ilmu Pengetahuan Alam Fisika", "Fisika"],
    ["FISIKA (KAMPUS KOTA) - Kampus Kabupaten", "Fisika"],
    ["PENDIDIKAN BAHASA DAN SASTRA DI SEKOLAH", "Pendidikan Bahasa dan Sastra di Sekolah"],
    ["FAKULTAS TEKNIK MESIN DAN DIRGANTARA", "Teknik Mesin dan Dirgantara"],
    ["PGSD", "PGSD"],
  ];
  it("di prompt dan templat hanya nama prodi, Title Case", () => {
    for (const [mentah, bersih] of KASUS) {
      const d = snbt("Ketat", 1, mentah);
      assert.ok(promptCatatan(d).includes(`Pilihan 1: ${bersih}. `), promptCatatan(d));
      const t = templatCatatan(d);
      assert.ok(t.includes(bersih), t);
      assert.doesNotMatch(t, /[Ff]akultas|FMIPA|FISIKA/);
      assert.deepEqual(periksaCatatan(t, d), [], t);
    }
  });

  it("paling banyak dua nama, tanpa pengulangan", () => {
    const pilih = (...n: string[]): DataCatatan => ({ jalur: "snbt", pilihan: n.map((jurusan) => ({ jurusan, keketatanLabel: "Sedang" })) });
    const pembuka = (d: DataCatatan) => templatCatatan(d).split("\n\n")[0];
    assert.doesNotMatch(pembuka(pilih("Fisika", "Kimia", "Biologi")), /Biologi/);
    assert.equal(pembuka(pilih("FISIKA", "FMIPA - FISIKA")).match(/Fisika/g)?.length, 1);
  });
});

describe("variasi templat", () => {
  const data = Array.from({ length: 30 }, (_, i) => snbp("Peluang Sedang", { rataRataRapor: 80 + i / 4, nilaiAkhir: 81 + i / 4 }));
  const bagian = (i: number, potong: (p: string) => string) => new Set(data.map((d) => potong(templatCatatan(d).split("\n\n")[i])));

  it("minimal 3 pembuka dan 3 paragraf penutup, deterministik, semua lolos aturan", () => {
    assert.ok(bagian(0, (p) => p.split(/(?<=\.)\s/)[0]).size >= 3);
    assert.ok(bagian(2, (p) => p).size >= 3);
    for (const d of data) {
      assert.equal(templatCatatan(d), templatCatatan(structuredClone(d)));
      assert.deepEqual(periksaCatatan(templatCatatan(d), d), []);
    }
  });

  it("variasi SNBT juga lolos aturan dan tidak menyebut angka itu", () => {
    for (const label of ["Sangat Ketat", "Ketat", "Sedang", "Longgar", "Sangat Longgar", null]) {
      for (const nama of ["Fisika", "Kimia", "Biologi", "Matematika", "Statistika", "Geofisika"]) {
        const d = snbt(label, 2, nama);
        const t = templatCatatan(d);
        assert.deepEqual(periksaCatatan(t, d), [], t);
        assert.doesNotMatch(t, /\bangka|peluang|lolos/i);
      }
    }
  });
});

describe("pemeriksa jawaban AI", () => {
  const data = snbp("Peluang Kecil");
  const baik = templatCatatan(data);
  const ditolak = (teks: string) => assert.notDeepEqual(periksaCatatan(teks, data), [], teks);

  it("menolak setiap pelanggaran", () => {
    ditolak("Terlalu pendek.");
    ditolak(baik.replace(/\n\n/g, " "));
    for (const f of ["Kamu pasti lolos.", "Dijamin aman banget.", "Saingan sudah belajar.", "Kalau tidak ikut kelas kamu akan gagal.", "Ada diskon hari ini.", "Orang tuamu menunggu.", "Peluangmu di angka 45%.", "Ikut kelas juga, ya."]) {
      ditolak(`${baik} ${f}`);
    }
    ditolak(baik.replace("latihan gratis", "soal"));
    ditolak(baik.replace(angkaCatatan(87.9), "tinggi"));
    ditolak(baik.replace(/semangat/i, "fokus"));
  });

  it("nama prodi tidak dianggap pelanggaran", () => {
    const d = snbp("Peluang Sedang", {}, "Ilmu Keluarga dan Konsumen");
    assert.deepEqual(periksaCatatan(templatCatatan(d), d), []);
  });

  it("prompt hanya berisi data anonim", () => {
    const p = promptCatatan(snbp("Peluang Sedang", { prestasi: { tingkat: "provinsi", juara: "juara_2" } }));
    assert.match(p, /Rata-rata rapor: 86,40/);
    assert.match(p, /tingkat provinsi, juara ke 2/);
  });
});

describe("generateAssessmentNote tanpa AI", () => {
  it("memakai templat personal", async () => {
    const simpan = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { generateAssessmentNote } = await import("@/lib/ai/generateNote");
      const data = snbp("Peluang Besar");
      assert.equal(await generateAssessmentNote(data), templatCatatan(data));
    } finally {
      if (simpan) process.env.GEMINI_API_KEY = simpan;
    }
  });
});
