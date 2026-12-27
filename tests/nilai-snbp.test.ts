import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bacaRumus,
  bulatkanNilai,
  calculateNilaiAkhir,
  convertPrestasiToNilai,
  isJuaraBerapa,
  isTingkatKejuaraan,
  JUARA_BERAPA_OPTIONS,
  TINGKAT_KEJUARAAN_OPTIONS,
} from "@/lib/assessment/calculatePeluang";

const R = 89.73;

describe("nilai akhir SNBP v2", () => {
  it("prestasi di bawah rapor tidak menurunkan nilai", () => {
    const h = calculateNilaiAkhir(R, convertPrestasiToNilai("nasional", "partisipasi"));
    assert.equal(h.nilaiAkhir, 89.73);
    assert.equal(h.nilaiW70, 89.73);
    // Label ikut ambang lama: 89,73 >= 86 -> "Tinggi" (dulu 79,87 -> "Sedang").
    assert.equal(h.label, "Tinggi");
  });

  it("tanpa prestasi N = R", () => {
    const h = calculateNilaiAkhir(R, null);
    assert.equal(h.nilaiAkhir, R);
    assert.equal(h.nilaiW70, R);
  });

  it("prestasi 95 menaikkan nilai di kedua bobot", () => {
    const h = calculateNilaiAkhir(R, 95);
    assert.equal(h.nilaiAkhir, 91.05);
    assert.equal(h.nilaiW70, 90.52);
  });

  it("monoton: prestasi tidak pernah menurunkan N", () => {
    for (let r = 0; r <= 100; r += 7.3) {
      for (let p = 0; p <= 100; p += 9.1) {
        const tanpa = calculateNilaiAkhir(r, null, p);
        for (let a = 0; a <= 100; a += 5) {
          const ada = calculateNilaiAkhir(r, a, p);
          assert.ok(ada.nilaiAkhir >= tanpa.nilaiAkhir && ada.nilaiW70 >= tanpa.nilaiW70, `r=${r} p=${p} a=${a}`);
        }
      }
    }
  });

  it("P eksplisit lebih rendah dari R dipakai apa adanya", () => {
    const h = calculateNilaiAkhir(R, null, 80);
    assert.equal(h.nilaiAkhir, bulatkanNilai(0.5 * R + 0.5 * 80));
    assert.equal(h.nilaiW70, bulatkanNilai(0.7 * R + 0.3 * 80));
  });

  it("pembulatan setengah stabil", () => {
    assert.equal(bulatkanNilai(79.865), 79.87);
    assert.equal(bulatkanNilai((89.73 + 70) / 2), 79.87);
    assert.equal(bulatkanNilai(92.365), 92.37);
    assert.equal(bulatkanNilai((89.73 + 95) / 2), 92.37);
    assert.equal(bulatkanNilai(1.005), 1.01);
  });

  it("validasi enum menolak nama bawaan objek dan bukan string", () => {
    for (const nilai of ["toString", "__proto__", "constructor", ["nasional"] as unknown as string]) {
      assert.equal(isTingkatKejuaraan(nilai), false, String(nilai));
      assert.equal(isJuaraBerapa(nilai), false, String(nilai));
    }
  });

  it("tabel prestasi tidak berubah", () => {
    const tabel = TINGKAT_KEJUARAAN_OPTIONS.map((t) => JUARA_BERAPA_OPTIONS.map((j) => convertPrestasiToNilai(t.value, j.value)));
    assert.deepEqual(tabel, [
      [100, 95, 90, 80],
      [90, 85, 80, 70],
      [80, 75, 70, 60],
      [70, 65, 60, 50],
    ]);
  });

  it("rentang hanya untuk hasil v2 yang kedua angkanya berbeda", () => {
    assert.equal(bacaRumus({ prestasi: null }, 79.87), null);
    assert.deepEqual(bacaRumus({ rumus_versi: "v2", nilai_w70: 90.52 }, 91.05), { versi: "v2", rentang: [90.52, 91.05], bonus: 0 });
    assert.deepEqual(bacaRumus({ rumus_versi: "v2", nilai_w70: R }, R), { versi: "v2", rentang: null, bonus: 0 });
  });
});
