/** Kartu rekomendasi kelas bersama dan section "Latihan Lebih Lengkap": bentuk, harga, tempat pemakaian, urutan. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { kartuRekomendasi } from "@/lib/shared/kartuRekomendasi";
import { ringkasanHargaKartu } from "@/lib/shared/kartuHargaMulai";
import type { KelasCardPreview } from "@/lib/dashboard/getProgramData";

const baca = (f: string) => readFileSync(f, "utf8");
const KOMPONEN = "./components/program/RekomendasiKelas.tsx";

/** Render di proses terpisah (tanpa kondisi react-server). */
function render(props: unknown): string {
  const kode = `
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mod = await import(process.argv[1]);
    const K = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(React.createElement(K, JSON.parse(process.argv[2]))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, KOMPONEN, JSON.stringify(props)], {
    cwd: process.cwd(), encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" },
  });
}

const kartu = (id: string) => ({ id, nama: `Kelas ${id}`, deskripsi: "Penalaran Umum, Penalaran Matematika", hargaMulai: "Rp 100.000" });
const preview = (id: string, lain: Partial<KelasCardPreview> = {}) =>
  ({
    id, nama: `Kelas ${id}`, tipeKelas: "private", modePembelajaran: "online", harga: 800000, hargaSetelahDiskon: 600000, jumlahSesi: 8,
    deskripsi: null, subtesNama: "Penalaran Umum", kapasitasInfo: { penuh: false, hampirHabis: false, sisa: null, kapasitas: null, label: null }, ...lain,
  }) as unknown as KelasCardPreview;

describe("kartu rekomendasi kelas", () => {
  it("tanpa thumbnail, 'Mulai dari', deskripsi 2 baris, maksimal 5 + 'Lihat semua'", () => {
    const html = render({ kelas: ["a", "b", "c", "d", "e", "f", "g"].map(kartu) });
    assert.equal(html.match(/<li /g)?.length, 5);
    assert.doesNotMatch(html, /<img|<svg|Daftar Sekarang/);
    assert.match(html, />Mulai dari (<!-- -->)?Rp 100\.000</);
    assert.match(html, /class="line-clamp-2[^"]*">Penalaran Umum, Penalaran Matematika</);
    assert.match(html, /href="\/program\/kelas\/a"[^>]*>Lihat kelas →/);
    assert.match(html, /href="\/program"[^>]*>Lihat semua →/);
    assert.match(html, /grid-cols-1[^"]*sm:grid-cols-2[^"]*lg:grid-cols-3/);
    assert.match(render({ kelas: [kartu("a")] }), /Lihat semua →/);
    assert.equal(render({ kelas: [] }), "");
  });

  it("label 'Menunggu pembayaran' dirender pada kartunya saja", () => {
    const html = render({ kelas: [{ ...kartu("a"), status: "Menunggu pembayaran" }, kartu("b")] });
    assert.equal(html.match(/>Menunggu pembayaran</g)?.length, 1);
    assert.doesNotMatch(render({ kelas: [kartu("b")] }), /Menunggu pembayaran/);
  });

  it("harga memakai helper /program; penuh/ditutup dibuang; maksimal 5; deskripsi kosong memakai subtes", () => {
    const asli = process.env.SESI_PILIHAN_AKTIF;
    try {
      process.env.SESI_PILIHAN_AKTIF = "";
      assert.match(kartuRekomendasi([preview("a")])[0].hargaMulai, /600\.000/);
      process.env.SESI_PILIHAN_AKTIF = "true";
      const dariProgram = ringkasanHargaKartu({ aktif: true, tipeKelas: "private", modeKelas: "online", harga: 800000, hargaSetelahDiskon: 600000, jumlahSesi: 8 });
      assert.ok(dariProgram);
      assert.equal(kartuRekomendasi([preview("a")])[0].hargaMulai, dariProgram.mulaiDari);
    } finally {
      if (asli === undefined) delete process.env.SESI_PILIHAN_AKTIF;
      else process.env.SESI_PILIHAN_AKTIF = asli;
    }
    const penuh = preview("p", { kapasitasInfo: { penuh: true } as KelasCardPreview["kapasitasInfo"] });
    const hasil = kartuRekomendasi([penuh, ...["a", "b", "c", "d", "e", "f"].map((id) => preview(id))]);
    assert.deepEqual(hasil.map((k) => k.id), ["a", "b", "c", "d", "e"]);
    assert.equal(hasil[0].deskripsi, "Penalaran Umum");
  });
});

describe("tempat pemakaian", () => {
  const TEMPAT = [
    "components/latihan/PenawaranLatihan.tsx",
    "components/latihan/KelasCocok.tsx",
    "app/assessment/hasil/[id]/CtaHasil.tsx",
    "components/program/SaranKelasSection.tsx",
    "app/(protected)/(siswa)/kelas/page.tsx",
  ];
  it("semua daftar rekomendasi memakai satu komponen, bukan kartu bergambar", () => {
    for (const f of TEMPAT) {
      assert.match(baca(f), /<RekomendasiKelas /, f);
      assert.doesNotMatch(baca(f), /KelasCardFrame|KelasCardVisual|KelasCardMeta/, f);
    }
  });

  it("hasil Assessment (SNBP & SNBT): section latihan di atas section kelas", () => {
    for (const f of ["app/assessment/hasil/[id]/AssessmentHasilAccordions.tsx", "app/assessment/hasil/[id]/HasilSnbt.tsx"]) {
      const s = baca(f);
      const latihan = s.indexOf("<LatihanLebihLengkap ");
      assert.ok(latihan > 0 && latihan < s.indexOf("<DaftarKelas "), f);
    }
    assert.equal(baca("app/assessment/hasil/[id]/page.tsx").match(/muatLatihanAssessment\(session/g)?.length, 2);
  });
});
