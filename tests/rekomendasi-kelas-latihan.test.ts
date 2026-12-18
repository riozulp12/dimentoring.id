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
function render(props: unknown, komponen = KOMPONEN, ekspor = "default"): string {
  const kode = `
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mod = await import(process.argv[1]);
    const d = typeof mod.default === "function" ? mod : mod.default;
    const K = (d && d[process.argv[3]]) || mod[process.argv[3]];
    process.stdout.write(renderToStaticMarkup(React.createElement(K, JSON.parse(process.argv[2]))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, komponen, JSON.stringify(props), ekspor], {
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
  it("tanpa thumbnail, 'Mulai dari', deskripsi 2 baris, tombol primary, maksimal 5", () => {
    const html = render({ kelas: ["a", "b", "c", "d", "e", "f", "g"].map(kartu) });
    assert.equal(html.match(/<li /g)?.length, 5);
    assert.doesNotMatch(html, /<img|<svg|Daftar Sekarang/);
    assert.match(html, />Mulai dari<\/span><span[^>]*>Rp 100\.000</);
    assert.match(html, /class="line-clamp-2[^"]*">Penalaran Umum, Penalaran Matematika</);
    // Tombol primary selebar kartu di dasarnya; after:inset-0 di <a> (seluruh kartu bisa diklik), filter di span.
    assert.match(html, /<a[^>]*class="mt-auto[^"]*after:inset-0"[^>]*href="\/program\/kelas\/a"[^>]*><span class="[^"]*bg-\[#081EEA\] text-white[^"]*">Lihat kelas →<\/span>|<a[^>]*href="\/program\/kelas\/a"[^>]*><span class="[^"]*bg-\[#081EEA\] text-white[^"]*">Lihat kelas →<\/span>/);
    assert.doesNotMatch(html, /Lihat semua/, "tautannya milik baris judul section");
    assert.match(html, /grid-cols-1[^"]*sm:grid-cols-2[^"]*lg:grid-cols-3/);
    assert.equal(render({ kelas: [] }), "");
  });

  it("gaya harga = kartu /program (HargaMulaiDari compact); tombol sama dengan kartu paket", () => {
    const program = render(
      { ringkasan: { mulaiDari: "Rp 100.000", hargaPaket: "Rp 600.000", jumlahSesi: 8 }, harga: 800000, diskonAktif: false, varian: "kartu", compact: true },
      "./components/program/HargaMulaiDari.tsx",
    );
    const gaya = (h: string) => {
      const m = h.match(/<span class="([^"]*)">Mulai dari<\/span><span class="([^"]*)">/);
      assert.ok(m, h);
      return [m[1].split(" ").sort(), m[2].split(" ").sort()];
    };
    assert.deepEqual(gaya(render({ kelas: [kartu("a")] })), gaya(program));
    const tombol = /buttonClassName\(\{ size: "lg", className: "[^"]*w-full" \}\)/;
    assert.match(baca("components/program/RekomendasiKelas.tsx"), tombol);
    assert.match(baca("components/latihan/LatihanLebihLengkap.tsx"), tombol);
    assert.match(baca("components/latihan/LatihanLebihLengkap.tsx"), /<HargaRingkas /);
  });

  it("baris judul: 'Lihat semua' tautan teks di kanan, boleh turun baris", () => {
    const html = render({ href: "/program", children: "Judul" }, "./components/program/KepalaRekomendasi.tsx");
    assert.match(html, /class="[^"]*flex-wrap[^"]*">Judul<span class="ml-auto"><a[^>]*href="\/program"[^>]*>Lihat semua →<\/a>/);
    assert.doesNotMatch(html, /bg-\[#081EEA\]/);
    assert.doesNotMatch(render({ href: null, children: "Judul" }, "./components/program/KepalaRekomendasi.tsx"), /Lihat semua/);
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

  it("'Lihat semua' ada di baris judul setiap tempat pemakaian", () => {
    for (const f of TEMPAT.filter((t) => !t.endsWith("CtaHasil.tsx"))) assert.match(baca(f), /<KepalaRekomendasi href=/, f);
    assert.match(baca("components/latihan/LatihanLebihLengkap.tsx"), /<KepalaRekomendasi href="\/latihan\/paket">/);
    for (const f of ["app/assessment/hasil/[id]/AssessmentHasilAccordions.tsx", "app/assessment/hasil/[id]/HasilSnbt.tsx"]) {
      assert.match(baca(f), /lihatSemua="\/latihan\/paket" rapat/, f);
      assert.match(baca(f), /kelasRekomendasi\.length > 0 \? "\/program" : null/, f);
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
