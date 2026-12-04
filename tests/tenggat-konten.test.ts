/**
 * Tenggat konten info (beasiswa/internship/event): tombol daftar tertutup
 * setelah akhir hari tenggat, zona Asia/Jakarta.
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { hariIniWib, sudahLewatTenggat } from "@/lib/shared/kontenInfoTerbuka";

describe("sudahLewatTenggat", () => {
  const TENGGAT = "2026-12-04";

  it("hari tenggat masih terbuka sampai 23.59 WIB", () => {
    assert.equal(sudahLewatTenggat(TENGGAT, hariIniWib(new Date("2026-12-04T23:59:59+07:00"))), false);
  });

  it("hari berikutnya mulai 00.00 WIB tertutup", () => {
    assert.equal(sudahLewatTenggat(TENGGAT, hariIniWib(new Date("2026-12-05T00:00:00+07:00"))), true);
  });

  it("tanpa tenggat tetap terbuka", () => {
    assert.equal(sudahLewatTenggat(null, "2099-01-01"), false);
  });
});

/** react-dom/server menolak kondisi "react-server" runner tes: render di proses terpisah. */
function render(props: unknown, komponen = "TombolDaftarKonten"): string {
  const kode = `
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mod = await import("./components/beasiswa-event/${komponen}.tsx");
    const K = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(React.createElement(K, JSON.parse(process.argv[1]))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, JSON.stringify(props)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

describe("tombol daftar di detail beasiswa/event", () => {
  const LINK = "https://contoh.test/daftar";
  const dasar = { status: "aktif", link: LINK, tipe: "beasiswa" };

  it("tenggat lewat: nonaktif 'Pendaftaran ditutup', tanpa tautan", () => {
    for (const status of ["aktif", "ditutup"]) {
      const html = render({ ...dasar, status, deadline: "2000-01-01" });
      assert.match(html, /<span aria-disabled="true"[^>]*>Pendaftaran ditutup<\/span>/);
      assert.doesNotMatch(html, /<a |href=|contoh\.test|Daftar Sekarang/);
    }
  });

  it("belum lewat atau tanpa tenggat: tautan daftar aktif", () => {
    for (const deadline of ["2999-01-01", null]) {
      const html = render({ ...dasar, deadline });
      assert.match(html, /<a href="https:\/\/contoh\.test\/daftar" target="_blank"[^>]*>Daftar Sekarang<\/a>/);
    }
  });

  it("ditutup manual atau tanpa link: nonaktif seperti sebelumnya", () => {
    assert.match(render({ ...dasar, status: "ditutup", deadline: null }), /aria-disabled="true"[^>]*>Pendaftaran Sudah Ditutup</);
    assert.match(render({ ...dasar, link: null, deadline: null }), /aria-disabled="true"[^>]*>Link Pendaftaran Belum Tersedia</);
  });
});

describe("lencana status konten", () => {
  const item = { id: "k1", tipe: "beasiswa", judul: "Uji", deskripsi: null };
  const kartu = (status: string, deadline: string | null) => render({ item: { ...item, status, deadline } }, "KontenInfoCard");

  it("tenggat lewat: 'Berakhir' abu-abu, apa pun status tersimpannya", () => {
    for (const status of ["aktif", "ditutup"]) {
      const html = kartu(status, "2000-01-01");
      assert.match(html, /<span class="[^"]*bg-gray-100 text-\[#7E7C7C\]">Berakhir<\/span>/);
      assert.doesNotMatch(html, /Masih Buka|Sudah Ditutup/);
    }
  });

  it("tanpa tenggat dan tenggat hari ini tetap berstatus buka", () => {
    for (const deadline of [null, hariIniWib()]) {
      const html = kartu("aktif", deadline);
      assert.match(html, />Masih Buka<\/span>/);
      assert.doesNotMatch(html, /Berakhir/);
    }
    assert.match(kartu("ditutup", null), />Sudah Ditutup<\/span>/);
  });

  it("halaman detail memakai lencana yang sama", () => {
    assert.match(readFileSync("app/beasiswa-event/[id]/page.tsx", "utf8"), /<LencanaStatusKonten/);
  });
});

describe("tombol Simpan dan Tandai Tertarik", () => {
  it("tidak ada lagi di halaman detail, berikut komponen dan API-nya", () => {
    const halaman = readFileSync("app/beasiswa-event/[id]/page.tsx", "utf8");
    assert.doesNotMatch(halaman, /DetailInteractionButtons|Tandai Tertarik|Simpan/);
    assert.equal(existsSync("components/beasiswa-event/DetailInteractionButtons.tsx"), false);
    assert.equal(existsSync("app/api/konten-info/[kontenInfoId]/interaksi/route.ts"), false);
  });
});
