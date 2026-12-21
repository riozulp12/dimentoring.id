/**
 * Pilihan kembar PEKA huruf besar & tanda baca: hanya spasi yang diabaikan.
 * Soal kaidah huruf kapital (PBM) sah punya lima pilihan yang cuma beda kapital.
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { olahDocx } from "@/lib/admin/docxIsi";
import { buatDocx } from "@/lib/admin/docxZip";
import { susunImpor, type SubtesImpor } from "@/lib/shared/studio-soal/impor";
import { validasiSoal } from "@/lib/shared/studio-soal/validasi";

const KAPITAL = [
  "Kami menunggu Anda di Taman Kenanga pada hari rabu.",
  "Kami menunggu Anda di taman Kenanga pada Hari Rabu.",
  "Kami menunggu Anda di Taman kenanga pada hari Rabu.",
  "Kami menunggu Anda di Taman Kenanga pada hari Rabu.",
  "Kami menunggu anda di Taman Kenanga pada hari Rabu.",
];

const PBM: SubtesImpor = { id: "22222222-2222-4222-8222-222222222222", nama: "Pemahaman Bacaan dan Menulis", kategori: "tps" };

const soal = (teks: string[]) => ({
  subtes_kategori: "tps",
  tipe: "pilihan_ganda",
  redaksi: "Kalimat yang penulisan huruf kapitalnya benar adalah ....",
  pembahasan: "Nama geografi dan nama hari diawali huruf kapital.",
  tingkat_kesulitan: "sedang",
  konten: { v: 1, opsi: teks.map((t, i) => ({ label: "ABCDE"[i], teks: t })) },
  kunci: { v: 1, opsi: "D" },
});

const pesan = (teks: string[]) => validasiSoal(soal(teks), "ajukan").map((e) => e.pesan);
const dengan = (b: string) => [KAPITAL[0], b, "tiga", "empat", "lima"];

describe("pilihan kembar", () => {
  it("lima pilihan yang hanya beda kapitalisasi lolos tanpa galat", () => {
    assert.deepEqual(pesan(KAPITAL), []);
  });

  it("sama persis atau beda spasi saja (ganda, tepi, non-breaking) tetap ditolak", () => {
    const a = KAPITAL[0];
    for (const b of [a, `  ${a}  `, a.replace(" ", "   "), a.replaceAll(" ", "\u00a0"), a.replace(" ", "\t")]) {
      assert.deepEqual(pesan(dengan(b)), ["Pilihan B sama dengan pilihan A."], JSON.stringify(b));
    }
  });

  it("beda tanda baca, jenis kutip, aksen, atau bentuk karakter dianggap berbeda", () => {
    for (const [a, b] of [
      ["Ya, benar.", "Ya benar."],
      ['"Ya"', "“Ya”"],
      ["apel", "apél"],
      ["x²", "x2"],
      ["Rabu", "rabu"],
    ]) {
      assert.deepEqual(pesan([a, b, "tiga", "empat", "lima"]), [], `${a} | ${b}`);
    }
  });

  it("impor DOCX soal kapital lolos (siap disimpan sebagai draf)", async () => {
    const docx = buatDocx([
        "#SOAL",
        "Subtes: Pemahaman Bacaan dan Menulis",
        "Jenis: PG",
        "Soal: Kalimat yang penulisan huruf kapitalnya benar adalah ....",
        ...KAPITAL.map((t, i) => `${"ABCDE"[i]}. ${t}`),
        "Kunci: D",
        "Pembahasan: Nama geografi dan nama hari diawali huruf kapital.",
      ]);
    const isi = await olahDocx(docx);
    assert.ok(isi.ok, JSON.stringify(isi));
    const h = susunImpor({ soalCsv: "", ...isi.masukan, subtes: [PBM], topik: [] });
    assert.deepEqual(h.galat, []);
    assert.deepEqual((h.soal[0].konten.opsi as { teks: string }[]).map((o) => o.teks), KAPITAL);
  });

  it("impor CSV (hasil simpan Excel) soal kapital lolos", () => {
    const judul = "subtes,tipe,redaksi,opsi_a,opsi_b,opsi_c,opsi_d,opsi_e,kunci,pembahasan";
    const baris = [PBM.nama, "pilihan_ganda", "Kalimat yang benar adalah ....", ...KAPITAL, "D", "Huruf kapital dipakai pada nama."];
    const h = susunImpor({ soalCsv: `${judul}\n${baris.join(",")}\n`, subtes: [PBM], topik: [] });
    assert.deepEqual(h.galat, []);
    assert.equal(h.soal.length, 1);
  });
});
