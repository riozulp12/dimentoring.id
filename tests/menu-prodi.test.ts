/**
 * Menu Admin "Prodi": Kelompok Prodi dan Pemetaan Prodi jadi satu item sidebar
 * dengan dua tab; alamat lama diarahkan ke tabnya.
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { sidebarMenus } from "@/components/dashboard/sidebarMenuConfig";

const baca = (rel: string) => readFileSync(rel, "utf8");

// react-dom/server menolak kondisi "react-server" runner tes: render di proses terpisah.
function renderTab(aktif: string): string {
  const kode = `
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mod = await import("./components/admin/TabProdi.tsx");
    const K = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(React.createElement(K, { aktif: process.argv[1] })));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, aktif], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

describe("menu Prodi", () => {
  it("satu item sidebar 'Prodi'; dua item lama hilang", () => {
    const item = sidebarMenus.admin.flatMap((g) => g.items).filter((i) => i.href.includes("prodi"));
    assert.deepEqual(item.map((i) => [i.label, i.href]), [["Prodi", "/prodi"]]);
  });

  it("kedua tab tampil, hanya tab yang dibuka yang ditandai", () => {
    for (const aktif of ["kelompok", "pemetaan"]) {
      const tautan = [...renderTab(aktif).matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)];
      assert.deepEqual(tautan.map((m) => m[2]), ["Kelompok Prodi", "Pemetaan Prodi"]);
      assert.deepEqual(
        tautan.filter((m) => m[1].includes('aria-current="page"')).map((m) => /href="([^"]*)"/.exec(m[1])?.[1]),
        [`/prodi?tab=${aktif}`],
      );
    }
  });

  it("alamat lama diarahkan ke tab yang sesuai", () => {
    for (const tab of ["kelompok", "pemetaan"]) {
      assert.match(baca(`app/(protected)/(admin)/${tab}-prodi/page.tsx`), new RegExp(`redirect\\("/prodi\\?tab=${tab}"\\)`));
    }
  });

  it("non-admin ditolak sebelum data dibaca", () => {
    const isi = baca("app/(protected)/(admin)/prodi/page.tsx");
    const jaga = isi.indexOf('session.role !== "admin"');
    assert.ok(jaga > 0 && jaga < isi.indexOf("await Promise.all"));
  });
});
