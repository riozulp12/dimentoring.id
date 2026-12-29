/** Posisi bersaing SNBP: fungsi murni, kartu hasil, dan hitung ulang hasil lama. */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { describe, test } from "node:test";
import { buatFakeSupabase } from "./_fakeSupabase";
import {
  KALIMAT_PILIHAN_DUA_SANGAT_KETAT,
  KALIMAT_TANPA_KEKETATAN,
  PERINGKAT_POSISI,
  pitaKeketatan,
  posisiBersaing,
  posisiPilihan,
  type Posisi,
  URUTAN_PITA,
} from "@/lib/assessment/posisiBersaing";
import { calculateKeketatan } from "@/lib/assessment/calculatePeluang";
import { keketatanSnbt } from "@/lib/assessment/snbt/persaingan";
import { tingkatKeketatan } from "@/lib/shared/saranJurusan";

const NILAI = [60, 75.99, 76, 85.99, 86, 100];
const K = [0.5, 4.99, 5, 9.99, 10, 19.99, 20, 150];
const peringkat = (p: Posisi | null) => PERINGKAT_POSISI[p!];

describe("posisiBersaing", () => {
  test("12 sel matriks", () => {
    const sel: [number, Posisi[]][] = [
      [90, ["TANTANGAN", "SEDANG", "SEDANG", "BESAR"]],
      [80, ["KECIL", "KECIL", "SEDANG", "SEDANG"]],
      [70, ["KECIL", "KECIL", "KECIL", "SEDANG"]],
    ];
    for (const [n, harap] of sel) assert.deepEqual([2, 7, 15, 30].map((k) => posisiBersaing(n, k, 1)), harap);
  });

  test("batas tepat masuk pita yang lebih longgar / kelompok nilai lebih tinggi", () => {
    assert.deepEqual([4.99, 5, 9.99, 10, 19.99, 20].map(pitaKeketatan), ["Sangat ketat", "Ketat", "Ketat", "Sedang", "Sedang", "Longgar"]);
    assert.deepEqual([posisiBersaing(75.99, 15, 1), posisiBersaing(76, 15, 1)], ["KECIL", "SEDANG"]);
    assert.deepEqual([posisiBersaing(85.99, 2, 1), posisiBersaing(86, 2, 1)], ["KECIL", "TANTANGAN"]);
    assert.equal(posisiBersaing(100, 0.5, 1), "TANTANGAN");
  });

  test("monoton; BESAR hanya bila N >= 86, K >= 20, pilihan 1; pilihan 2 turun satu tingkat", () => {
    const turun = { BESAR: "SEDANG", SEDANG: "KECIL", TANTANGAN: "KECIL", KECIL: "KECIL" };
    for (const urutan of [1, 2]) {
      for (const [i, n] of NILAI.entries()) {
        for (const [j, k] of K.entries()) {
          const p = posisiBersaing(n, k, urutan)!;
          if (i) assert.ok(peringkat(p) >= peringkat(posisiBersaing(NILAI[i - 1], k, urutan)), `N ${n} K ${k}`);
          if (j) assert.ok(peringkat(p) >= peringkat(posisiBersaing(n, K[j - 1], urutan)), `N ${n} K ${k}`);
          assert.equal(p === "BESAR", urutan === 1 && n >= 86 && k >= 20);
          assert.equal(posisiBersaing(n, k, 2), turun[posisiBersaing(n, k, 1)!]);
        }
      }
    }
  });

  test("K atau N tidak ada -> null", () => {
    for (const k of [null, undefined, 0, -1, NaN, Infinity]) assert.equal(posisiBersaing(90, k, 1), null);
    assert.equal(posisiBersaing(null, 10, 1), null);
  });

  test("hasil lama: dihitung dari nilai dan keketatan tersimpan, label lama diabaikan", () => {
    const lama = { urutan_pilihan: 1, keketatan_score: "2.50", peluang_label: "Peluang Kecil" };
    assert.equal(posisiPilihan(lama, 90), "TANTANGAN");
    assert.equal(posisiPilihan({ ...lama, nilai_akhir: "80" }, 90), "KECIL");
  });

  test("tampilan staf memakai posisi, bukan peluang tersimpan", async () => {
    const fake = buatFakeSupabase({
      users: [{ id: "s", nama: "Siswa Uji" }],
      assessments: [{ id: "a", nilai_akhir: 90, nilai_akhir_label: "Tinggi", rata_rata_rapor: 90, input_data: {} }],
      assessment_pilihan: [{
        assessment_id: "a", is_rekomendasi: false, urutan_pilihan: 1, keketatan_score: 30, keketatan_label: "Longgar",
        peluang_score: 66, peluang_label: "Peluang Sedang",
      }],
    });
    const { supabaseServer } = await import("@/lib/supabase/server");
    Object.assign(supabaseServer as unknown as Record<string, unknown>, { from: (t: string) => fake.from(t) });
    const { depsAksesStaf } = await import("@/lib/assessment/aksesStafData");
    const isi = await depsAksesStaf.muatIsi("s", { id: "a", jalur: "snbp", dibuatPada: "2026-12-01T00:00:00Z" }, "mentor");
    assert.equal(isi!.snbp!.pilihan[0].posisi, "BESAR");
    assert.doesNotMatch(JSON.stringify(isi), /peluang/i);
  });
});

/** react-dom/server menolak kondisi "react-server" runner tes: render di proses terpisah. */
function render(props: object): string {
  const kode = `
    const React = (await import("react")).default;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const modul = await import("./components/assessment/KolomPosisiBersaing.tsx");
    const Komponen = modul.default.default ?? modul.default;
    process.stdout.write(renderToStaticMarkup(React.createElement(Komponen, JSON.parse(process.argv[1]))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, JSON.stringify(props)], {
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

describe("satu skala keketatan", () => {
  test("SNBP, SNBT, dan saran jurusan memakai pitaKeketatan", () => {
    for (const k of [2, 5, 9.99, 10, 19.99, 20, 45]) {
      const pita = pitaKeketatan(k)!;
      assert.equal(calculateKeketatan(k, 100).label, pita);
      assert.equal(keketatanSnbt(10000, k * 100)!.label, pita);
      assert.equal(URUTAN_PITA[tingkatKeketatan(k)], pita);
    }
    assert.equal(calculateKeketatan(10, 0).label, "Belum tersedia");
  });

  test("tidak ada skala kedua di kode", () => {
    const hasil = spawnSync("git", ["grep", "-nE", "getKeketatanLabel|Sangat (Longgar|Ketat)|keketatan_label as", "--", "app", "components", "lib"], { encoding: "utf8" });
    // git grep keluar 1 bila tidak ada yang cocok.
    assert.deepEqual([hasil.status, hasil.stdout], [1, ""]);
  });
});

describe("kolom kartu", () => {
  test("judul, ikon (i), badge, dan fakta", () => {
    const html = render({ posisi: "TANTANGAN", keketatanScore: 2.84, urutanPilihan: 1 });
    assert.match(html, /Posisi bersaing \(perkiraan\)/);
    assert.match(html, /aria-label="Keterangan posisi bersaing"/);
    assert.match(html, />Tantangan</);
    assert.match(html, /Persaingan: sangat ketat, kuota sekitar 2,8 dari 100 peminat tahun lalu\./);
    assert.ok(!html.includes(KALIMAT_PILIHAN_DUA_SANGAT_KETAT));
    assert.doesNotMatch(html, /pasti|aman|dijamin|peluang|%/i);
  });

  test("pilihan 2 sangat ketat diberi catatan; K maksimal 100", () => {
    assert.ok(render({ posisi: "KECIL", keketatanScore: 4, urutanPilihan: 2 }).includes(KALIMAT_PILIHAN_DUA_SANGAT_KETAT));
    assert.match(render({ posisi: "BESAR", keketatanScore: 150, urutanPilihan: 1 }), /sekitar 100 dari 100/);
  });

  test("keketatan tidak ada: keterangan tanpa label", () => {
    const html = render({ posisi: null, keketatanScore: 0, urutanPilihan: 1 });
    assert.ok(html.includes(KALIMAT_TANPA_KEKETATAN));
    assert.doesNotMatch(html, /rounded-full px-4|Persaingan:/);
  });
});
