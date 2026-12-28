/** Catatan personal hasil Assessment: aturan isi (templat dan pemeriksa jawaban AI). */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { angkaCatatan, KALIMAT_PENDUKUNG, sisipkanPenjelasan, namaPilihan, periksaCatatan, perbaikiCatatan, promptCatatan, templatCatatan, type DataCatatan } from "@/lib/shared/catatanPersonal";
import { rapikanCatatan } from "@/lib/shared/catatanAssessment";

const PELUANG = ["Peluang Besar", "Peluang Sedang", "Peluang Kecil"] as const;
const PANJANG = "Pendidikan Jasmani, Kesehatan, dan Rekreasi (Kampus Kabupaten 2)";
const snbp = (peluang: string, lain: Partial<DataCatatan> = {}, jurusan = "Kedokteran"): DataCatatan => ({
  jalur: "snbp",
  rataRataRapor: 86.4,
  nilaiAkhir: 87.9,
  nilaiAkhirLabel: "Tinggi",
  prestasi: null,
  pilihan: [{ jurusan, ptn: "ITB", keketatanLabel: "Ketat", peluangLabel: peluang }],
  ...lain,
});
const dua = (a: string, b: string, nama = PANJANG) => ({
  pilihan: [
    { jurusan: nama, ptn: "ITB", keketatanLabel: "Ketat", peluangLabel: a },
    { jurusan: nama, ptn: "Universitas Diponegoro", keketatanLabel: "Sedang", peluangLabel: b },
  ],
});
const snbt = (label: string | null, jumlah: number, jurusan = "Ilmu Hukum"): DataCatatan => ({
  jalur: "snbt",
  pilihan: Array.from({ length: jumlah }, () => ({ jurusan, ptn: "Undip", keketatanLabel: label })),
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
      const t = data.pilihan
        .reduce((s, p) => s.split(namaPilihan(p.jurusan, p.ptn)).join(" "), templatCatatan(data))
        .toLowerCase();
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

const FAKULTAS = "Fakultas Matematika dan Ilmu Pengetahuan Alam (IPA) di ITB";
const duaPtn = (a: [string, string], b: [string, string]): DataCatatan => ({
  jalur: "snbt",
  pilihan: [a, b].map(([jurusan, ptn]) => ({ jurusan, ptn, keketatanLabel: "Ketat" })),
});

describe("format nama pilihan", () => {
  it("fakultas dengan kelompok dan prodi, masing-masing dengan PTN, digabung dengan dan", () => {
    const d = duaPtn(["FAKULTAS MATEMATIKA DAN ILMU PENGETAHUAN ALAM, IPA", "ITB"], ["FISIKA", "Undip"]);
    const t = templatCatatan(d);
    assert.ok(t.includes(`${FAKULTAS} dan Fisika di Undip`), t);
    assert.doesNotMatch(t, /ITB,? *, *Fisika|,\s*,/);
    assert.ok(promptCatatan(d).includes(`Pilihan 1: ${FAKULTAS}. `));
    assert.deepEqual(periksaCatatan(t, d), [], t);
  });

  it("nama tidak dipotong", () => {
    assert.equal(namaPilihan("TEKNIK SIPIL/LINGKUNGAN", "ITB"), "Teknik Sipil/Lingkungan di ITB");
    assert.equal(namaPilihan("PENDIDIKAN BAHASA - INGGRIS", "UNDIP"), "Pendidikan Bahasa - Inggris di Undip");
    assert.equal(namaPilihan("PENDIDIKAN JASMANI, KESEHATAN, DAN REKREASI", "UIN Walisongo"), "Pendidikan Jasmani, Kesehatan, dan Rekreasi di UIN Walisongo");
    assert.equal(namaPilihan("PGSD", "UNIVERSITAS NEGERI SEMARANG"), "PGSD di Unnes");
    for (const jurusan of ["TEKNIK SIPIL/LINGKUNGAN", "PENDIDIKAN BAHASA - INGGRIS"]) {
      const d = snbt("Ketat", 1, jurusan);
      const t = templatCatatan(d);
      assert.ok(t.includes(namaPilihan(jurusan, "Undip")), t);
      assert.equal(perbaikiCatatan(t, d), t);
      assert.deepEqual(periksaCatatan(t, d), [], t);
    }
  });

  it("paling banyak dua pilihan, tanpa pengulangan", () => {
    const d = duaPtn(["FISIKA", "ITB"], ["KIMIA", "ITB"]);
    d.pilihan.push({ jurusan: "BIOLOGI", ptn: "ITB", keketatanLabel: "Sedang" });
    assert.doesNotMatch(templatCatatan(d).split("\n\n")[0], /Biologi|pilihan lainnya/);
    const sama = templatCatatan(duaPtn(["FISIKA", "ITB"], ["Fisika", "ITB"])).split("\n\n")[0];
    assert.equal(sama.match(/Fisika di ITB/g)?.length, 1);
  });
});

describe("tanda baca", () => {
  const TERLARANG = /[:;…/\\()[\]{}"“”‘’'*#_`→<>]|\.\.|[—–]|\s-\s|\p{Extended_Pictographic}/u;
  const NAMA = ["FAKULTAS MATEMATIKA DAN ILMU PENGETAHUAN ALAM, IPA", "TEKNIK SIPIL/LINGKUNGAN", "PENDIDIKAN BAHASA - INGGRIS"];
  const prestasi = [null, { tingkat: "kabupaten_kota", juara: "partisipasi" }, { tingkat: "nasional", juara: "juara_1" }];

  it("semua keluaran templat bersih di luar nama pilihan", () => {
    const semua: DataCatatan[] = [];
    for (const nama of NAMA) {
      for (let i = 0; i < 6; i++) {
        for (const p of PELUANG) {
          for (const pr of prestasi) {
            const lain = { prestasi: pr, rataRataRapor: 80 + i, nilaiAkhir: 81 + i };
            semua.push(snbp(p, lain, nama), snbp(p, { ...lain, ...dua(p, p, nama) }));
          }
        }
        for (const l of ["Sangat Ketat", "Sedang", "Sangat Longgar", null]) semua.push(snbt(l, 1, nama), snbt(l, 2, nama));
      }
    }
    for (const d of semua) {
      const t = templatCatatan(d);
      const sisa = d.pilihan.reduce((s, p) => s.split(namaPilihan(p.jurusan, p.ptn)).join(" "), t);
      assert.doesNotMatch(sisa, TERLARANG, t);
      assert.deepEqual(periksaCatatan(t, d), [], `${periksaCatatan(t, d).join("; ")}\n${t}`);
    }
  });

  const data = snbt("Ketat", 1, "Fisika");
  const baik = templatCatatan(data);

  it("menolak titik dua, titik koma, elipsis, garis miring, dan daftar", () => {
    for (const rusak of [
      baik.replace("Tetap semangat,", "Tetap semangat:"),
      baik.replace("Tetap semangat,", "Tetap semangat;"),
      baik.replace("Tetap semangat,", "Tetap semangat..."),
      baik.replace("Tetap semangat,", "Tetap semangat dan/atau"),
      baik.replace(/\n\n(?=[^\n]*$)/, "\n\n- "),
      baik.replace(/\n\n(?=[^\n]*$)/, "\n\n1. "),
    ]) {
      assert.notDeepEqual(periksaCatatan(perbaikiCatatan(rusak, data), data), [], rusak);
    }
  });

  it("memperbaiki markdown dan tanda pisah", () => {
    const rusak = baik.replace("latihan gratis", "**latihan gratis**").replace("Tetap semangat,", "Tetap semangat —").replace(/^/, "## ");
    const hasil = perbaikiCatatan(rusak, data);
    assert.deepEqual(periksaCatatan(hasil, data), [], hasil);
    assert.equal(hasil, baik);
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

describe("penjelasan Nilai Akhir di bawah rapor", () => {
  const kasus = (lain: Partial<DataCatatan> = {}) =>
    snbp("Peluang Sedang", { rataRataRapor: 89.12, nilaiAkhir: 88.06, pSumber: "mapel_pendukung", ...lain });
  const { sedikit, jauh } = KALIMAT_PENDUKUNG;
  const jumlah = (t: string) => t.split(sedikit).length + t.split(jauh).length - 2;

  it("varian menurut selisih, tepat sekali, sesudah kalimat Nilai Akhir di paragraf 2", () => {
    const KASUS: [number, string][] = [[88.62, sedikit], [88.52, sedikit], [86.22, sedikit], [86.12, jauh], [81.12, jauh]];
    for (const [nilaiAkhir, kalimat] of KASUS) {
      for (const pSumber of ["mapel_pendukung", "smk"] as const) {
        const d = kasus({ nilaiAkhir, pSumber });
        const t = templatCatatan(d);
        assert.equal(jumlah(t), 1, t);
        const p2 = t.split("\n\n")[1];
        assert.ok(p2.includes(`${angkaCatatan(nilaiAkhir)} dan tergolong Tinggi. ${kalimat}`), p2);
        assert.deepEqual(periksaCatatan(t, d), [], t);
      }
    }
  });

  it("tidak muncul bila lebih tinggi, selisih kecil, asumsi rapor, atau SNBT", () => {
    for (const d of [
      kasus({ nilaiAkhir: 90.5 }),
      kasus({ nilaiAkhir: 89.12 }),
      kasus({ nilaiAkhir: 88.82 }),
      kasus({ nilaiAkhir: 88.63 }),
      kasus({ pSumber: "asumsi_sama_dengan_rapor" }),
      kasus({ pSumber: undefined }),
      snbt("Ketat", 1),
    ]) {
      const t = templatCatatan(d);
      assert.equal(jumlah(t), 0, t);
      assert.equal(sisipkanPenjelasan(t, d), t);
      assert.doesNotMatch(promptCatatan(d), /disisipkan/);
    }
  });

  it("jawaban AI: disisipi sistem, tetap lolos tanda baca dan frasa, batas 195 kata", () => {
    for (const [nilaiAkhir, kalimat] of [[88.06, sedikit], [81.12, jauh]] as const) {
    const d = kasus({ nilaiAkhir });
    const ai = templatCatatan(d).replace(`${kalimat} `, "");
    const hasil = sisipkanPenjelasan(perbaikiCatatan(ai, d), d);
    assert.equal(jumlah(hasil), 1);
    assert.equal(sisipkanPenjelasan(hasil, d), hasil);
    assert.deepEqual(periksaCatatan(hasil, d), [], hasil);
    assert.doesNotMatch(kalimat, /[:;…/()"—–]|\d|rumus|bobot|komponen|pasti|dijamin|kelas/i);
    assert.match(promptCatatan(d), /disisipkan oleh sistem/);

    const isi = (n: number) => `${hasil}${" lagi".repeat(n - hasil.split(/\s+/).length)}`;
    assert.deepEqual(periksaCatatan(isi(195), d), []);
    assert.match(periksaCatatan(isi(196), d).join(), /jumlah kata 196/);
    }
  });

  it("jawaban AI yang menjelaskan sendiri ditolak", () => {
    const d = kasus();
    const baik = templatCatatan(d);
    for (const f of ["Itu karena rumus penilaian.", "Bobotnya berbeda.", "Ada komponen lain.", "Nilai mata pelajaran pendukung kamu rendah.", sedikit, jauh]) {
      assert.notDeepEqual(periksaCatatan(`${baik} ${f}`, d), [], f);
    }
    const tanpaAngka = sisipkanPenjelasan(baik.replace(`${sedikit} `, "").replace("88,06", "itu"), d);
    assert.notDeepEqual(periksaCatatan(tanpaAngka, d), []);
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
