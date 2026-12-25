/**
 * Meta Pixel: ID dari env (kosong = mati), halaman privat tidak dilacak,
 * Lead hanya membawa kategori umum, wiring di layout/detail/kebijakan.
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  isPathTrackable,
  kunjungiHalaman,
  parseMetaPixelId,
  trackLead,
  trackPageView,
} from "../lib/analytics/metaPixel";

type G = { window?: { fbq?: (...a: unknown[]) => void; location?: { pathname: string; origin: string } }; document?: unknown };
const g = globalThis as unknown as G;
afterEach(() => {
  delete g.window;
  delete g.document;
});

describe("parseMetaPixelId", () => {
  it("kosong / undefined / bukan angka = null (Pixel mati)", () => {
    for (const v of [undefined, "", "  ", "abc", "123 456", "12'); alert(1);//"]) {
      assert.equal(parseMetaPixelId(v), null, JSON.stringify(v));
    }
  });
  it("ID angka valid dipakai (di-trim)", () => {
    assert.equal(parseMetaPixelId(" 1234567890123456 "), "1234567890123456");
  });
});

describe("isPathTrackable", () => {
  it("halaman publik dilacak", () => {
    for (const p of ["/", "/beasiswa-event", "/beasiswa-event/abc", "/program/x", "/tryout", "/kebijakan", "/assessment", "/leaderboard", "/program/kelas/abc"]) {
      assert.equal(isPathTrackable(p), true, p);
    }
  });
  it("halaman privat/auth/API tidak dilacak", () => {
    for (const p of ["/dashboard/siswa", "/profil", "/checkout/abc", "/payment-status/1", "/siswa-binaan/uuid", "/approval-mentor/uuid", "/manajemen-siswa/uuid/assessment", "/siswa-binaan/uuid/assessment", "/login", "/daftar", "/reset-password", "/api/x", "/r/KODE", "/ruang-mentor", "/ruang-mentor/id/materi/id", "/api/ruang-mentor/pembahasan", "/materi-subtes"]) {
      assert.equal(isPathTrackable(p), false, p);
    }
  });
});

describe("track*", () => {
  it("PageView hanya untuk path publik; tanpa parameter", () => {
    const calls: unknown[][] = [];
    g.window = { fbq: (...a) => calls.push(a) };
    trackPageView("/beasiswa-event");
    trackPageView("/dashboard/siswa");
    assert.deepEqual(calls, [["track", "PageView"]]);
  });
  it("Lead hanya membawa content_category; tanpa fbq tidak error", () => {
    const calls: unknown[][] = [];
    g.window = { fbq: (...a) => calls.push(a), location: { pathname: "/beasiswa-event/abc", origin: "https://x.test" } };
    trackLead({ kategori: "beasiswa" });
    trackLead();
    assert.deepEqual(calls, [["track", "Lead", { content_category: "beasiswa" }], ["track", "Lead"]]);
    delete g.window;
    assert.doesNotThrow(() => trackLead());
    assert.doesNotThrow(() => trackPageView("/"));
  });
});

const ORIGIN = "https://x.test";

/** Semua halaman di app/ sebagai path contoh; segmen dinamis diisi "id-contoh". */
function semuaRute(dir = "app", segmen: string[] = []): { rute: string; privat: boolean }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (d.isDirectory()) return semuaRute(`${dir}/${d.name}`, [...segmen, d.name]);
    if (d.name !== "page.tsx" && d.name !== "route.ts") return [];
    const rute = "/" + segmen.filter((s) => !s.startsWith("(")).map((s) => (s.startsWith("[") ? "id-contoh" : s)).join("/");
    const privat =
      segmen.some((s) => s === "(protected)" || s === "(auth)") ||
      d.name === "route.ts" ||
      /^\/(latihan|assessment\/hasil)(\/|$)/.test(rute);
    return [{ rute, privat }];
  });
}

/** Window & document tiruan; mengembalikan antrean panggilan fbq dan skrip yang dipasang. */
function browser(referrer = "") {
  const skrip: unknown[] = [];
  const location = { pathname: "/", origin: ORIGIN };
  g.window = { location };
  g.document = { referrer, createElement: () => ({}), head: { appendChild: (s: unknown) => skrip.push(s) } };
  const antrean = () => (g.window?.fbq as unknown as { queue: unknown[][] } | undefined)?.queue ?? [];
  const buka = (p: string) => ((location.pathname = p), kunjungiHalaman("123456", p), trackLead({ kategori: "beasiswa" }));
  return { skrip, antrean, buka };
}

describe("rute privat tidak mengirim peristiwa", () => {
  const privat = semuaRute().filter((r) => r.privat);

  it("tiap halaman (protected), (auth), API, latihan, dan hasil Assessment: Pixel tidak dimuat", () => {
    assert.ok(privat.length > 40);
    for (const { rute } of privat) assert.equal(isPathTrackable(rute), false, rute);
    const b = browser();
    for (const { rute } of privat) b.buka(rute);
    assert.equal(b.skrip.length, 0);
    assert.equal(g.window?.fbq, undefined);
  });

  it("navigasi sisi klien publik -> privat tidak menambah peristiwa; otomatis dimatikan", () => {
    const b = browser();
    b.buka("/beasiswa-event");
    const sebelum = b.antrean().length;
    for (const { rute } of privat) b.buka(rute);
    assert.equal(b.antrean().length, sebelum);
    assert.equal(b.skrip.length, 1);
    assert.equal((g.window?.fbq as unknown as { disablePushState: boolean }).disablePushState, true);
    assert.deepEqual(b.antrean().slice(0, 3), [["set", "autoConfig", false, "123456"], ["init", "123456"], ["track", "PageView"]]);
  });

  it("datang dari halaman privat (muat penuh): Pixel tidak dimuat, supaya alamatnya tidak ikut sebagai referrer", () => {
    const b = browser(`${ORIGIN}/assessment/hasil/abc`);
    b.buka("/");
    assert.equal(b.skrip.length, 0);
  });
});

describe("wiring statis", () => {
  const baca = (p: string) => readFileSync(p, "utf8");
  it("root layout memasang <MetaPixel />; komponen pakai env, tanpa ID hardcode / data user", () => {
    assert.match(baca("app/layout.tsx"), /<MetaPixel \/>/);
    const c = baca("components/analytics/MetaPixel.tsx");
    assert.match(c, /kunjungiHalaman/);
    assert.match(c, /getMetaPixelId/);
    assert.doesNotMatch(c, /\b\d{15,16}\b/);
    assert.doesNotMatch(c, /email|nama|telepon|userId|user_id/i);
  });
  it("detail beasiswa-event: tombol daftar memakai DaftarLeadLink (Lead)", () => {
    assert.match(baca("app/beasiswa-event/[id]/page.tsx"), /<TombolDaftarKonten/);
    assert.match(baca("components/beasiswa-event/TombolDaftarKonten.tsx"), /<DaftarLeadLink/);
    assert.match(baca("components/beasiswa-event/DaftarLeadLink.tsx"), /trackLead/);
  });
  it("kebijakan menyebut Meta Pixel", () => {
    assert.match(baca("app/kebijakan/page.tsx"), /Meta Pixel/);
  });
});
