/**
 * Klik menu: daftar putih dari konfigurasi menu, penampung klien, rute
 * /api/analytics/klik, tampilan admin, dan patch SQL (PGlite).
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { sidebarMenus } from "@/components/dashboard/sidebarMenuConfig";
import { NAV_ITEMS } from "@/components/ui/navbarConfig";
import { DAFTAR_KUNCI, MAKS_KUNCI, kunciNav, kunciSidebar } from "@/lib/analytics/kunciMenu";
import { buatPenampung } from "@/lib/analytics/pencatatKlik";
import { ADA_PGLITE, buatDbSkema, jalankanPatch } from "./helpers/pgliteSkema";

const baca = (rel: string) => readFileSync(rel, "utf8");

describe("daftar kunci", () => {
  it("memuat semua menu siswa dan navbar dari konfigurasi; admin/mentor tidak", () => {
    for (const i of sidebarMenus.siswa.flatMap((g) => g.items)) assert.ok(DAFTAR_KUNCI.has(kunciSidebar(i.href)), i.href);
    for (const i of NAV_ITEMS) assert.ok(DAFTAR_KUNCI.has(kunciNav(i.key)), i.key);
    assert.equal(kunciSidebar("/latihan-soal"), "siswa.latihan-soal");
    assert.ok(!DAFTAR_KUNCI.has("siswa.kelola-konten") && !DAFTAR_KUNCI.has(kunciSidebar("/kelas-saya")));
    for (const k of DAFTAR_KUNCI.keys()) assert.match(k, /^[a-z0-9_.-]{1,80}$/);
    // Unik: jumlah kunci = jumlah sumbernya (tidak ada yang saling menimpa).
    assert.equal(new Set(DAFTAR_KUNCI.values()).size, DAFTAR_KUNCI.size);
  });

  it("dipasang di sidebar siswa, navbar, dan satu pencatat di root layout", () => {
    assert.match(baca("components/dashboard/sidebar.tsx"), /role === "siswa" \? kunciSidebar\(item\.href\) : undefined/);
    assert.match(baca("components/ui/Navbar.tsx"), /data-menu-key=\{menuKey\}/);
    assert.match(baca("app/layout.tsx"), /<PencatatKlik \/>/);
  });
});

describe("penampung klien", () => {
  it("berkelompok, maksimal 5 per kunci dan 30 kunci, kosong tidak dikirim", () => {
    const terkirim: Record<string, number>[] = [];
    const p = buatPenampung((b) => terkirim.push(JSON.parse(b).klik));
    p.kirim();
    for (let i = 0; i < 9; i++) p.catat("a");
    for (let i = 0; i < 40; i++) p.catat(`k${i}`);
    p.kirim();
    p.kirim();
    assert.equal(terkirim.length, 1);
    assert.equal(terkirim[0].a, 5);
    assert.equal(Object.keys(terkirim[0]).length, MAKS_KUNCI);
  });
});

describe("POST /api/analytics/klik", () => {
  let POST: typeof import("@/app/api/analytics/klik/route").POST;
  let cookie: (role: "student" | "admin" | "mentor") => string;
  let simpan: { p_peran: string; p_klik: Record<string, number> }[] = [];
  let lolosLaju = true;

  before(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://supabase.test";
    process.env.SUPABASE_SERVICE_ROLE_KEY ||= "kunci-uji";
    process.env.SESSION_SECRET ||= "rahasia-uji";
    const { supabaseServer } = await import("@/lib/supabase/server");
    (supabaseServer as unknown as { from: unknown }).from = () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    });
    (supabaseServer as unknown as { rpc: unknown }).rpc = async (nama: string, arg: never) => {
      if (nama === "latihan_batas_laju") return { data: lolosLaju, error: null };
      simpan.push(arg);
      return { data: null, error: null };
    };
    (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
    const { createSessionToken, SESSION_COOKIE_NAME } = await import("@/lib/auth/session");
    cookie = (role) => `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: `u-${role}`, role })}`;
    POST = (await import("@/app/api/analytics/klik/route")).POST;
  });
  beforeEach(() => {
    simpan = [];
    lolosLaju = true;
  });

  async function kirim(badan: unknown, header: Record<string, string> = {}) {
    const res = await POST(
      new NextRequest("http://localhost/api/analytics/klik", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "same-origin",
          "user-agent": "Mozilla/5.0 (Android) Chrome",
          ...header,
        },
        body: typeof badan === "string" ? badan : JSON.stringify(badan),
      }),
    );
    assert.equal(res.status, 204);
    return simpan;
  }
  const satu = { klik: { "nav.home": 1 } };

  it("pengunjung; kunci di luar daftar dibuang, jumlah dipotong, yang tidak sah diabaikan", async () => {
    const [s] = await kirim({ klik: { "nav.home": 999, "aksi.login": 2, "siswa.rahasia": 1, "nav.faq": -1, "nav.mentor": "3" } });
    assert.deepEqual(s, { p_peran: "pengunjung", p_klik: { "nav.home": 5, "aksi.login": 2 } });
  });

  it("peran dari sesi server; peran di badan diabaikan; admin dan mentor tidak dihitung", async () => {
    const [s] = await kirim({ ...satu, peran: "pengunjung" }, { cookie: cookie("student") });
    assert.equal(s.p_peran, "siswa");
    simpan = [];
    for (const role of ["admin", "mentor"] as const) assert.equal((await kirim({ ...satu, peran: "siswa" }, { cookie: cookie(role) })).length, 0);
  });

  it("badan besar, terlalu banyak kunci, bukan JSON, lintas situs, bot, atau lewat batas laju: tidak disimpan", async () => {
    const banyak = Object.fromEntries(Array.from({ length: MAKS_KUNCI + 1 }, (_, i) => [`k${i}`, 1]));
    await kirim({ ...satu, isi: "x".repeat(20_000) });
    await kirim({ klik: { ...banyak, "nav.home": 1 } });
    await kirim("bukan json");
    await kirim({ klik: [1] });
    await kirim(satu, { "sec-fetch-site": "cross-site" });
    await kirim(satu, { "user-agent": "Googlebot/2.1" });
    await kirim(satu, { "user-agent": "" });
    lolosLaju = false;
    assert.equal((await kirim(satu)).length, 0);
  });
});

describe("tampilan admin Klik menu", () => {
  it("urut terbanyak, peran dipisah, menu tanpa klik tetap ada; rentang 7/30/90", async () => {
    const { bacaRentang, susunKlik } = await import("@/lib/admin/klikMenu");
    const baris = susunKlik([
      { menu_key: "nav.home", peran: "siswa", jumlah: "2" },
      { menu_key: "nav.faq", peran: "pengunjung", jumlah: 9 },
      { menu_key: "nav.home", peran: "pengunjung", jumlah: 3 },
      { menu_key: "lama.x", peran: "siswa", jumlah: 1 },
    ]);
    assert.deepEqual(baris.slice(0, 3).map((b) => [b.kunci, b.siswa, b.pengunjung, b.total]), [
      ["nav.faq", 0, 9, 9], ["nav.home", 2, 3, 5], ["lama.x", 1, 0, 1],
    ]);
    assert.equal(baris.length, DAFTAR_KUNCI.size + 1);
    assert.deepEqual(["30", "90", "7", "365", undefined].map(bacaRentang), [30, 90, 7, 7, 7]);
  });

  it("non-admin ditolak sebelum data dibaca; catatan tampil", () => {
    const hal = baca("app/(protected)/(admin)/analytics/page.tsx");
    const data = hal.indexOf("getKlikMenu(rentang)");
    assert.ok(data > 0);
    assert.ok(hal.indexOf('session.role !== "admin"') < data && hal.indexOf('hasRoleAktif(session.userId, "admin")') < data);
    assert.match(baca("components/admin/KlikMenuTab.tsx"), /Menghitung jumlah klik, bukan jumlah orang; tidak menyimpan identitas\./);
  });
});

describe("db/klik_menu.sql", { skip: !ADA_PGLITE }, () => {
  it("upsert menumpuk, rekap dan retensi benar, anon/authenticated ditolak, idempoten", async () => {
    const db = await buatDbSkema();
    await jalankanPatch(db, "db/klik_menu_rollback.sql");
    await jalankanPatch(db, "db/klik_menu.sql");
    await jalankanPatch(db, "db/klik_menu.sql");
    const tambah = (klik: object) => db.query("SELECT klik_menu_tambah('siswa', $1::jsonb)", [JSON.stringify(klik)]);
    await tambah({ "nav.home": 2 });
    await tambah({ "nav.home": 99, "Bukan Sah": 1 });
    await db.exec("INSERT INTO klik_menu_harian VALUES (current_date - 500, 'nav.faq', 'siswa', 1)");
    const rekap = await db.query("SELECT menu_key, jumlah::int AS jumlah FROM klik_menu_rekap(7)");
    assert.deepEqual(rekap.rows, [{ menu_key: "nav.home", jumlah: 7 }]);
    assert.deepEqual((await db.query("SELECT klik_menu_bersihkan() AS n")).rows, [{ n: 1 }]);
    const hak = await db.query<{ boleh: boolean }>(
      `SELECT has_function_privilege(r, p.oid, 'EXECUTE') AS boleh
       FROM pg_proc p, unnest(ARRAY['anon','authenticated']) r WHERE p.proname IN ('klik_menu_tambah','klik_menu_rekap','klik_menu_bersihkan')`,
    );
    assert.equal(hak.rows.length, 6);
    assert.ok(hak.rows.every((h) => !h.boleh));
    const rls = await db.query("SELECT 1 FROM pg_tables WHERE tablename = 'klik_menu_harian' AND rowsecurity");
    assert.equal(rls.rows.length, 1);
    await db.close();
  });
});
