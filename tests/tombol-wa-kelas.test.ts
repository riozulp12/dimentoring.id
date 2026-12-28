/** Tombol "Tanya Admin" (WhatsApp) di halaman detail kelas. Komponen dirender di proses terpisah. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { tautanTanyaKelas } from "@/lib/shared/tautanTanyaKelas";

function render(props: Record<string, unknown>): string {
  const kode = `
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mod = await import("@/components/program/KelasDaftarButton");
    const Komponen = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(React.createElement(Komponen, JSON.parse(process.argv[1]))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, JSON.stringify(props)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "", NEXT_PUBLIC_CHECKOUT_INTERNAL_READY: "true" },
  });
}

const dasar = { kelasId: "kelas-1", penuh: false, sessionRole: null, linkLynkid: null, variant: "detail" };
const pesan = (url: string) => new URL(url).searchParams.get("text");

describe("tautan tanya admin", () => {
  it("nomor internasional, pesan memuat judul dan URL kelas saja", () => {
    const url = tautanTanyaKelas("kelas-1", "Matematika Intensif");
    assert.ok(url.startsWith("https://wa.me/6282225982026?text="), url);
    assert.doesNotMatch(url, /wa\.me\/08/);
    assert.equal(pesan(url), "Halo Dimentoring, saya mau tanya tentang kelas Matematika Intensif. https://dimentoring.id/program/kelas/kelas-1");
  });

  it("karakter khusus di judul terenkode", () => {
    const judul = "TKA & SNBT: Siap? (Batch 2) #1";
    const url = tautanTanyaKelas("kelas-1", judul);
    const mentah = url.split("?text=")[1];
    assert.doesNotMatch(mentah, /[&?#\s]/);
    assert.equal(mentah, encodeURIComponent(pesan(url)!));
    assert.ok(pesan(url)!.includes(`kelas ${judul}. `));
  });
});

describe("tombol di halaman detail (render sungguhan)", () => {
  const TAUTAN = tautanTanyaKelas("kelas-1", "Fisika & Kimia").replaceAll("&", "&amp;");

  it("aktif di samping Daftar Sekarang, juga saat penuh atau ditutup, dan untuk tamu", () => {
    for (const keadaan of [{}, { penuh: true }, { ditutup: true }]) {
      const html = render({ ...dasar, ...keadaan, judulTanyaAdmin: "Fisika & Kimia" });
      const wa = /<a [^>]*wa\.me[^>]*>/.exec(html)?.[0] ?? "";
      assert.ok(wa.includes(`href="${TAUTAN}"`), html);
      assert.ok(wa.includes('target="_blank"') && wa.includes('rel="noopener noreferrer"'), wa);
      assert.ok(wa.includes('aria-label="Tanya admin lewat WhatsApp tentang kelas ini"'), wa);
      assert.doesNotMatch(wa, /disabled=|aria-disabled/);
      assert.match(html, /Tanya Admin<svg[^>]*aria-hidden="true"/);
      if ("penuh" in keadaan || "ditutup" in keadaan) assert.match(html, /<button[^>]*disabled=""/);
      else assert.match(html, /Daftar Sekarang<\/a>/);
    }
  });

  it("atas-bawah di ponsel, berdampingan 2:1 mulai tablet", () => {
    const html = render({ ...dasar, judulTanyaAdmin: "Fisika" });
    assert.match(html, /^<div class="flex flex-col gap-2 md:flex-row"><a /);
    assert.ok(html.indexOf("Daftar Sekarang") < html.indexOf("Tanya Admin"), html);
    const [utama, wa] = [...html.matchAll(/<a [^>]*class="([^"]*)"/g)].map((m) => m[1].split(" "));
    assert.ok(utama.includes("w-full") && utama.includes("md:flex-[2_1_0%]"));
    assert.ok(wa.includes("w-full") && wa.includes("md:flex-[1_1_0%]"));
    assert.doesNotMatch(html, /flex-wrap|min-w-max/);
  });

  it("tanpa judulTanyaAdmin (kartu daftar) tidak ada tombol WA", () => {
    assert.doesNotMatch(render({ ...dasar, variant: "card" }), /wa\.me|Tanya Admin/);
    const halaman = readFileSync("app/program/kelas/[kelasId]/page.tsx", "utf8");
    assert.match(halaman, /judulTanyaAdmin=\{kelas\.nama\}/);
    assert.doesNotMatch(readFileSync("components/program/KelasCardMeta.tsx", "utf8"), /judulTanyaAdmin/);
  });
});
