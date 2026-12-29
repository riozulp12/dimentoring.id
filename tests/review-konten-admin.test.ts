/**
 * Review konten AI versi Admin ada di Kelola Konten: tab dengan lencana jumlah
 * antrean, dibuka langsung lewat ?tab=review.
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const baca = (rel: string) => readFileSync(rel, "utf8");

// react-dom/server menolak kondisi "react-server" runner tes: render di proses terpisah.
function renderTab(antrean: number): string {
  const kode = `
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mod = await import("./components/admin/TabKelolaKonten.tsx");
    const K = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(React.createElement(K, { aktif: "review", antreanReview: Number(process.argv[1]) })));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, String(antrean)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

describe("review konten AI di Kelola Konten", () => {
  it("lencana berisi jumlah antrean; tanpa antrean tanpa lencana", () => {
    assert.match(renderTab(7), /Review Konten AI<span[^>]*>7<\/span>/);
    assert.match(renderTab(0), /Review Konten AI<\/button>/);
  });

  it("tab memakai antrean dan komponen review yang sama; dashboard menautnya", () => {
    const klien = baca("components/admin/KelolaKontenClient.tsx");
    assert.match(klien, /antreanReview=\{initialReview\.length\}/);
    assert.match(klien, /<ReviewKontenList items=\{initialReview\} \/>/);
    const halaman = baca("app/(protected)/(admin)/kelola-konten/page.tsx");
    assert.match(halaman, /getAdminReviewKontenQueue\(\)/);
    assert.match(halaman, /session\.role !== "admin"/);
    assert.match(baca("components/dashboard/AdminDashboardOverview.tsx"), /href="\/kelola-konten\?tab=review"/);
  });
});
