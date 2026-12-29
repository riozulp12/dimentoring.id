/** Catatan personal hasil Assessment: aturan isi (templat dan pemeriksa jawaban AI). */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LABEL_POSISI, type Posisi } from "@/lib/assessment/posisiBersaing";
import { angkaCatatan, catatanTampil, KALIMAT_PENDUKUNG, sisipkanNilai, namaPilihan, periksaCatatan, perbaikiCatatan, promptCatatan, templatCatatan, type DataCatatan } from "@/lib/shared/catatanPersonal";
import { rapikanCatatan } from "@/lib/shared/catatanAssessment";

const POSISI = ["BESAR", "SEDANG", "TANTANGAN", "KECIL"] as const;
const PANJANG = "Pendidikan Jasmani, Kesehatan, dan Rekreasi (Kampus Kabupaten 2)";
const snbp = (posisi: Posisi | null, lain: Partial<DataCatatan> = {}, jurusan = "Kedokteran"): DataCatatan => ({
  jalur: "snbp",
  rataRataRapor: 86.4,
  nilaiAkhir: 87.9,
  nilaiAkhirLabel: "Tinggi",
  prestasi: null,
  pilihan: [{ jurusan, ptn: "ITB", keketatanLabel: "Ketat", posisi }],
  ...lain,
});
const dua = (a: Posisi | null, b: Posisi | null, nama = PANJANG) => ({
  pilihan: [
    { jurusan: nama, ptn: "ITB", keketatanLabel: "Ketat", posisi: a },
    { jurusan: nama, ptn: "Universitas Diponegoro", keketatanLabel: "Sedang", posisi: b },
  ],
});
const snbt = (label: string | null, jumlah: number, jurusan = "Ilmu Hukum"): DataCatatan => ({
  jalur: "snbt",
  pilihan: Array.from({ length: jumlah }, () => ({ jurusan, ptn: "Undip", keketatanLabel: label })),
});

const SEMUA: DataCatatan[] = [
  ...[...POSISI, null].flatMap((p) => [
    snbp(p),
    snbp(p, { prestasi: { tingkat: "nasional", juara: "juara_1" } }),
    snbp(p, { prestasi: { tingkat: "kabupaten_kota", juara: "partisipasi" } }),
    snbp(p, dua(p, "KECIL")),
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
      assert.doesNotMatch(t, /peluang|\b(pasti|aman|dijamin)\b/);
      if (data.jalur === "snbt") assert.doesNotMatch(t, /lolos|\d/);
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

  it("Kecil, Tantangan, Sedang, Besar: nada dan saran sesuai", () => {
    const kecil = templatCatatan(snbp("KECIL"));
    assert.match(kecil, /posisi bersaing pilihan pertama termasuk Kecil/);
    assert.match(kecil, /semangat/i);
    assert.match(kecil, /lebih longgar/);
    const tantangan = templatCatatan(snbp("TANTANGAN", dua("TANTANGAN", "KECIL")));
    assert.match(tantangan, /termasuk Tantangan\. Pilihan kedua termasuk Kecil\./);
    assert.match(tantangan, /tidak menghalangi/);
    assert.match(tantangan, /menerima sedikit pendaftar/);
    for (const p of ["SEDANG", "BESAR"] as const) {
      const t = templatCatatan(snbp(p));
      assert.match(t, /perkiraan/);
      assert.match(t, /jangan kendur/);
      assert.doesNotMatch(t, /cadangan/);
    }
    assert.match(templatCatatan(snbt("Sangat Ketat", 2)), /cadangan[\s\S]*jalur lain/);
  });

  it("label catatan harus sama dengan label kartu, urut pilihan; kata terlarang ditolak", () => {
    for (const p of POSISI) {
      const d = snbp(p);
      const baik = templatCatatan(d);
      for (const lain of POSISI.filter((x) => x !== p)) {
        assert.match(periksaCatatan(baik.replace(`termasuk ${LABEL_POSISI[p]}`, `termasuk ${LABEL_POSISI[lain]}`), d).join(), /label posisi/);
      }
      for (const f of ["pasti", "aman", "dijamin", "peluang"]) {
        assert.notDeepEqual(periksaCatatan(baik.replace("termasuk", `${f} termasuk`), d), [], f);
      }
    }
    const d = snbp("SEDANG", dua("SEDANG", "KECIL", "Fisika"));
    const tukar = templatCatatan(d).replace("termasuk Sedang", "termasuk Kecil").replace("kedua termasuk Kecil", "kedua termasuk Sedang");
    assert.match(periksaCatatan(tukar, d).join(), /label posisi/);
  });

  it("catatan lama berkata peluang diganti templat saat tampil; catatan baru dan SNBT utuh", () => {
    const d = snbp("TANTANGAN");
    assert.equal(catatanTampil("Pilihan pertama masuk Peluang Kecil.", d), templatCatatan(d));
    assert.equal(catatanTampil("Catatan baru.", d), "Catatan baru.");
    assert.equal(catatanTampil("Memperbesar peluang.", snbt("Ketat", 1)), "Memperbesar peluang.");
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
    d.pilihan[1].keketatanLabel = "Sedang";
    const t = templatCatatan(d);
    assert.ok(t.includes(`dengan ${FAKULTAS} sebagai yang paling ketat dan Fisika di Undip sebagai yang paling longgar`), t);
    assert.doesNotMatch(t, /ITB,? *, *Fisika|,\s*,/);
    assert.ok(promptCatatan(d).includes(`Paling ketat: ${FAKULTAS} (Ketat)`), promptCatatan(d));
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
    assert.doesNotMatch(templatCatatan(d).split("\n\n")[0], /Kimia|pilihan lainnya/);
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
        for (const p of POSISI) {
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
  const data = Array.from({ length: 30 }, (_, i) => snbp("SEDANG", { rataRataRapor: 80 + i / 4, nilaiAkhir: 81 + i / 4 }));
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
    snbp("SEDANG", { rataRataRapor: 89.12, nilaiAkhir: 88.06, pSumber: "mapel_pendukung", ...lain });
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
      assert.equal(sisipkanNilai(t, d), t);
      assert.doesNotMatch(promptCatatan(d), /sisipan penjelasan/);
    }
  });

  it("jawaban AI: disisipi sistem, tetap lolos tanda baca dan frasa, batas 195 kata", () => {
    for (const [nilaiAkhir, kalimat] of [[88.06, sedikit], [81.12, jauh]] as const) {
    const d = kasus({ nilaiAkhir });
    const ai = templatCatatan(d).replace(`${kalimat} `, "");
    const hasil = sisipkanNilai(perbaikiCatatan(ai, d), d);
    assert.equal(jumlah(hasil), 1);
    assert.equal(sisipkanNilai(hasil, d), hasil);
    assert.deepEqual(periksaCatatan(hasil, d), [], hasil);
    assert.doesNotMatch(kalimat, /[:;…/()"—–]|\d|rumus|bobot|komponen|pasti|dijamin|kelas/i);
    assert.match(promptCatatan(d), /sisipan penjelasan/);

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
  });
});

describe("pemeriksa jawaban AI", () => {
  const data = snbp("KECIL");
  const baik = templatCatatan(data);
  const ditolak = (teks: string) => assert.notDeepEqual(periksaCatatan(teks, data), [], teks);

  it("menolak setiap pelanggaran", () => {
    ditolak("Terlalu pendek.");
    ditolak(baik.replace(/\n\n/g, " "));
    for (const f of ["Kamu pasti lolos.", "Dijamin aman banget.", "Saingan sudah belajar.", "Kalau tidak ikut kelas kamu akan gagal.", "Ada diskon hari ini.", "Orang tuamu menunggu.", "Peluangmu di angka 45%.", "Ikut kelas juga, ya."]) {
      ditolak(`${baik} ${f}`);
    }
    ditolak(baik.replace("latihan gratis", "soal"));
    ditolak(`${baik} Nilaimu 91,00.`);
    ditolak(baik.replace(/semangat/i, "fokus"));
  });

  it("nama prodi tidak dianggap pelanggaran", () => {
    const d = snbp("SEDANG", {}, "Ilmu Keluarga dan Konsumen");
    assert.deepEqual(periksaCatatan(templatCatatan(d), d), []);
  });

  it("prompt hanya berisi data anonim", () => {
    const p = promptCatatan(snbp("SEDANG", { prestasi: { tingkat: "provinsi", juara: "juara_2" } }));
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
      const data = snbp("BESAR");
      assert.equal(await generateAssessmentNote(data), templatCatatan(data));
    } finally {
      if (simpan) process.env.GEMINI_API_KEY = simpan;
    }
  });
});

describe("cakupan pilihan", () => {
  const snbtCampur = (...isi: [string, string | null, number?][]): DataCatatan => ({
    jalur: "snbt",
    pilihan: isi.map(([jurusan, keketatanLabel, keketatanSkor]) => ({ jurusan, ptn: "Undip", keketatanLabel, keketatanSkor })),
  });
  const lolosAturan = (d: DataCatatan) => {
    const t = templatCatatan(d);
    assert.deepEqual(periksaCatatan(t, d), [], `${periksaCatatan(t, d).join("; ")}\n${t}`);
    assert.ok(t.split(/\s+/).length >= 120, t);
    return t.split("\n\n");
  };

  it("SNBP dua pilihan menyebut kedua nama dan kedua label peluang; satu pilihan bekerja", () => {
    for (const [a, b] of [["BESAR", "SEDANG"], ["TANTANGAN", "KECIL"]] as const) {
      const d = snbp(a, { pilihan: [
        { jurusan: "FISIKA", ptn: "Undip", keketatanLabel: "Ketat", posisi: a },
        { jurusan: "KIMIA", ptn: "ITB", keketatanLabel: "Sedang", posisi: b },
      ] });
      const [p1, p2] = lolosAturan(d);
      assert.ok(p1.includes("Fisika di Undip dan Kimia di ITB"), p1);
      assert.ok(p2.includes(LABEL_POSISI[a]) && p2.includes(LABEL_POSISI[b]), p2);
    }
    const [p1, p2] = lolosAturan(snbp("SEDANG", {}, "FISIKA"));
    assert.ok(p1.includes("Fisika di ITB"));
    assert.doesNotMatch(p2, /Pilihan kedua/);
  });

  it("SNBT empat pilihan: jumlah, paling ketat dan longgar dari data, distribusi", () => {
    const d = snbtCampur(["KIMIA", "Sedang"], ["BIOLOGI", "Ketat"], ["FISIKA", "Sangat Ketat", 9], ["STATISTIKA", "Sangat Ketat", 3]);
    const [p1, p2, p3] = lolosAturan(d);
    assert.ok(p1.includes("empat pilihan, dengan Statistika di Undip sebagai yang paling ketat dan Kimia di Undip sebagai yang paling longgar"), p1);
    assert.ok(p2.includes("ada dua pilihan sangat ketat, satu ketat, dan satu sedang."), p2);
    assert.match(p2, /pegangan.*cadangan/);
    assert.doesNotMatch([p1, p2, p3].join(" "), /peluang|lolos|\d/i);
    const prompt = promptCatatan(d);
    assert.match(prompt, /Jumlah pilihan: empat/);
    assert.match(prompt, /dua Sangat Ketat, satu Ketat, satu Sedang/);
    assert.match(prompt, /Paling ketat: Statistika di Undip.*\nPaling longgar: Kimia di Undip/);
    assert.doesNotMatch(prompt, /Biologi|Fisika/);
  });

  it("SNBT satu sampai tiga pilihan; label sama menyebut satu nama", () => {
    lolosAturan(snbtCampur(["FISIKA", "Ketat"]));
    lolosAturan(snbtCampur(["FISIKA", "Sedang"], ["KIMIA", "Longgar"]));
    lolosAturan(snbtCampur(["FISIKA", "Ketat"], ["KIMIA", null], ["BIOLOGI", "Sangat Longgar"]));
    lolosAturan(snbtCampur(["FISIKA", null], ["KIMIA", null]));
    const d = snbtCampur(["FISIKA", "Ketat"], ["KIMIA", "Ketat"], ["BIOLOGI", "Ketat"]);
    const t = lolosAturan(d).join(" ");
    assert.match(t, /tiga pilihan, salah satunya Fisika di Undip/);
    assert.match(t, /tiga pilihanmu sama-sama tergolong ketat/);
    assert.doesNotMatch(t + promptCatatan(d), /Kimia|Biologi/);
  });
});

describe("percobaan ulang, gaya, dan log", () => {
  const data = snbt("Ketat", 2, "FISIKA");
  const baik = templatCatatan(data);
  /** Jawaban yang memenuhi semua aturan selain (mungkin) panjang, tepat n kata. */
  const panjang = (n: number, d = data) => {
    const dasar = [
      "Kamu sudah mulai bersiap dan itu awal yang baik.",
      "Tetap semangat, siapkan prodi cadangan dan jalur lain.",
      "Kerjakan latihan gratis dulu. Kelas bersama mentor bisa jadi pilihan.",
    ];
    if (d.nilaiAkhir !== undefined)
      dasar[1] = `Nilai Akhir kamu ${angkaCatatan(d.nilaiAkhir)}. Posisi bersaing kamu Kecil, lihat yang lebih longgar. ${dasar[1]}`;
    const kurang = n - dasar.join(" ").split(" ").length;
    dasar[0] += " Terus belajar ya.".repeat(Math.floor(kurang / 3)) + " Semoga.".repeat(kurang % 3);
    return dasar.join("\n\n");
  };

  async function jalankan(jawaban: (string | Error)[], opsi: { d?: DataCatatan; lama?: number } = {}) {
    const { generateAssessmentNote } = await import("@/lib/ai/generateNote");
    const log: string[] = [];
    const asli = { info: console.info, warn: console.warn, error: console.error };
    console.info = console.warn = console.error = (...a: unknown[]) => void log.push(a.join(" "));
    let waktu = 0;
    const isi: string[] = [];
    try {
      const teks = await generateAssessmentNote(opsi.d ?? data, {
        sekarang: () => waktu,
        jeda: async (ms) => void (waktu += ms),
        panggil: async (p) => {
          isi.push(p);
          waktu += opsi.lama ?? 1000;
          const j = jawaban[isi.length - 1];
          if (j instanceof Error) throw j;
          return j;
        },
      });
      return { teks, isi, log };
    } finally {
      Object.assign(console, asli);
    }
  }

  it("93 kata diulang tepat sekali; 150 kata diterima", async () => {
    const h = await jalankan([panjang(93), panjang(150)]);
    assert.equal(h.isi.length, 2);
    assert.match(h.isi[1], /terlalu pendek[\s\S]*140 sampai 170/);
    assert.equal(h.teks, panjang(150));
    assert.ok(h.log.some((l) => /ditolak percobaan=1 alasan=terlalu pendek, jumlah kata 93/.test(l)), h.log.join("\n"));
    assert.ok(h.log.includes("[generateAssessmentNote] hasil=ai jalur=snbt pilihan=2 kata=150 percobaan=2"), h.log.join("\n"));
  });

  it("tetap pendek memakai templat tanpa percobaan ketiga", async () => {
    const h = await jalankan([panjang(93), panjang(100), panjang(150)]);
    assert.equal(h.isi.length, 2);
    assert.equal(h.teks, baik);
    assert.match(h.log.at(-1)!, /hasil=templat jalur=snbt pilihan=2 kata=\d+ percobaan=2 alasan=terlalu pendek/);
  });

  it("110 kata diterima langsung; pelanggaran lain tidak diulang", async () => {
    assert.equal((await jalankan([panjang(110)])).isi.length, 1);
    assert.equal((await jalankan([panjang(110)])).teks, panjang(110));
    for (const rusak of [
      panjang(150).replace("Tetap semangat,", "Tetap semangat:"),
      panjang(93).replace("Kerjakan", "- Kerjakan"),
      `Halo kamu. ${panjang(93)}`,
      panjang(150).replace("dulu.", "dulu, yuk."),
      panjang(150).replace("dulu.", "soal yang sering keluar."),
      panjang(150).replace("dulu.", "yang terbukti."),
      "",
    ]) {
      const h = await jalankan([rusak, panjang(150)]);
      assert.equal(h.isi.length, 1, rusak);
      assert.equal(h.teks, baik);
      assert.match(h.log.at(-1)!, /hasil=templat .* percobaan=1 alasan=/);
    }
  });

  it("waktu tidak cukup: langsung templat; galat diulang sekali", async () => {
    const lambat = await jalankan([panjang(93), panjang(150)], { lama: 21000 });
    assert.equal(lambat.isi.length, 1);
    assert.equal(lambat.teks, baik);
    const pulih = await jalankan([new Error("503"), panjang(150)]);
    assert.equal(pulih.teks, panjang(150));
    const mati = await jalankan([new Error("503"), new Error("503"), panjang(150)]);
    assert.equal(mati.isi.length, 2);
    assert.match(mati.log.at(-1)!, /percobaan=2 alasan=galat AI/);
  });

  it("log SNBP untuk ai dan templat", async () => {
    const d = snbp("KECIL");
    const ai = await jalankan([panjang(150, d)], { d });
    assert.match(ai.log.at(-1)!, /hasil=ai jalur=snbp pilihan=1 kata=153 percobaan=1$/);
    const templat = await jalankan(["pendek sekali: ya"], { d });
    assert.match(templat.log.at(-1)!, /hasil=templat jalur=snbp pilihan=1 kata=\d+ percobaan=1 alasan=/);
  });
});

describe("kalimat Nilai Akhir ditulis kode", () => {
  const d = snbp("SEDANG", { rataRataRapor: 89.12, nilaiAkhir: 85.12, pSumber: "mapel_pendukung" });
  const NILAI = "Nilai Akhir kamu 85,12 dan tergolong Tinggi.";
  const { jauh } = KALIMAT_PENDUKUNG;
  const ai = [
    "Kamu sudah mulai bersiap dan itu awal yang baik. Rata-rata rapor 89,12 jadi bekal nyata.",
    "Pilihan pertama ada di posisi bersaing Sedang, jadi masih bisa digarap. Siapkan juga persiapanmu.",
    "Kerjakan latihan gratis dulu. Kelas bersama mentor bisa jadi pilihan.",
  ];
  ai[0] += " Terus belajar dengan tenang.".repeat(20);
  const jadi = (p: string[], data = d) => sisipkanNilai(perbaikiCatatan(p.join("\n\n"), data), data);
  const jumlah = (t: string, k: string) => t.split(k).length - 1;

  it("jawaban tanpa kalimat Nilai Akhir diterima dengan tepat satu kalimat nilai dan penjelasan", () => {
    const t = jadi(ai);
    assert.deepEqual(periksaCatatan(t, d), [], t);
    assert.ok(t.split("\n\n")[1].startsWith(`${NILAI} ${jauh} Pilihan pertama`), t);
    assert.equal(jumlah(t, "Nilai Akhir"), 1);
    assert.equal(jumlah(t, jauh), 1);
    const tanpa = { ...d, pSumber: "asumsi_sama_dengan_rapor" as const };
    assert.equal(jumlah(jadi(ai, tanpa), jauh), 0);
  });

  it("kalimat Nilai Akhir buatan AI diganti, tidak dobel, angka dan label dari data", () => {
    const t = jadi([ai[0], `Nilai akhirmu 89,12 dan tergolong rendah. ${ai[1]}`, `${ai[2]} Nilai Akhir kamu 85,12.`]);
    assert.equal(t, jadi(ai));
    assert.equal(sisipkanNilai(t, d), t);
    const lain = { ...d, nilaiAkhir: 90.5, nilaiAkhirLabel: "Sangat Tinggi" };
    assert.ok(jadi(ai, lain).includes("Nilai Akhir kamu 90,50 dan tergolong Sangat Tinggi."));
  });

  it("rumus, bobot, komponen, dan angka di luar data tetap ditolak", () => {
    for (const f of ["Rumus nilainya beda.", "Nilai Akhir memakai bobot tertentu.", "Ada komponen lain.", "Nilai Akhir kamu 95,00.", "Kejar 90 ya."]) {
      assert.notDeepEqual(periksaCatatan(jadi([ai[0], `${ai[1]} ${f}`, ai[2]]), d), [], f);
    }
  });

  it("batas kata dihitung setelah penyisipan", () => {
    const pendek = ["Awal yang baik.", ai[1], ai[2]];
    const n = (p: string[]) => jadi(p).split(/\s+/).length;
    pendek[0] += " Semoga.".repeat(105 - n(pendek));
    assert.ok(pendek.join(" ").split(/\s+/).length < 105);
    assert.deepEqual(periksaCatatan(jadi(pendek), d), []);
    pendek[0] = pendek[0].replace(" Semoga.", "");
    assert.match(periksaCatatan(jadi(pendek), d).join(), /terlalu pendek, jumlah kata 104/);
  });

  it("prompt SNBP tanpa angka Nilai Akhir; SNBT tidak berubah", () => {
    assert.doesNotMatch(promptCatatan(d), /85,12/);
    assert.match(promptCatatan(d), /Sistem menyisipkan kalimat Nilai Akhir/);
    const s = snbt("Ketat", 2);
    assert.equal(sisipkanNilai(templatCatatan(s), s), templatCatatan(s));
    assert.doesNotMatch(templatCatatan(s) + promptCatatan(s), /Nilai Akhir/);
  });
});

describe("singkatan di dalam kurung", () => {
  it("isi kurung dipertahankan, bagian luar Title Case", () => {
    assert.equal(
      namaPilihan("FAKULTAS MATEMATIKA DAN ILMU PENGETAHUAN ALAM - IPA (FMIPA-IPA)", "ITB"),
      "Fakultas Matematika dan Ilmu Pengetahuan Alam - IPA (FMIPA-IPA) di ITB",
    );
    assert.equal(namaPilihan("FAKULTAS ILMU DAN TEKNOLOGI KEBUMIAN (FITB-C)", "ITB"), "Fakultas Ilmu dan Teknologi Kebumian (FITB-C) di ITB");
    assert.equal(namaPilihan("SEKOLAH ILMU DAN TEKNOLOGI HAYATI (SITH-S)", "ITB"), "Sekolah Ilmu dan Teknologi Hayati (SITH-S) di ITB");
    assert.equal(namaPilihan("TEKNIK FISIKA", "ITB"), "Teknik Fisika di ITB");
  });
});
