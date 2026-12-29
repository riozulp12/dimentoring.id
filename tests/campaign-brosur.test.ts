/**
 * Pop-up brosur campaign: daftar putih tautan, pemeriksaan unggahan, aturan
 * tampil, rute unggah, dan patch SQL (PGlite, dilewati tanpa PGLITE_DIR).
 *
 * Jalankan: npm test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { NextRequest } from "next/server";
import {
  MAKS_BYTE_BROSUR,
  bolehPopup,
  kunciPopup,
  periksaBrosur,
  perluPopup,
  tautanAman,
} from "@/lib/shared/campaignBrosur";
import { TAUTAN_INSTAGRAM, TAUTAN_WA } from "@/lib/email/layoutEmail";
import { validateLandingCampaignInput } from "@/lib/admin/validateLandingCampaignInput";
import { ADA_PGLITE, buatDbSkema, jalankanPatch } from "./helpers/pgliteSkema";

const baca = (rel: string) => readFileSync(rel, "utf8");

describe("tautan tujuan", () => {
  it("menerima jalur internal dan dimentoring.id", () => {
    for (const t of [
      "/", "/program", "/program/kelas/abc?x=1#y",
      "https://dimentoring.id", "https://dimentoring.id/program", "https://tryout.dimentoring.id/a",
    ]) assert.equal(tautanAman(t), t, t);
  });

  it("WhatsApp dan Instagram: hanya nomor/akun resmi, sebagai segmen jalur utuh", () => {
    const nomor = new URL(TAUTAN_WA).pathname.slice(1);
    const akun = new URL(TAUTAN_INSTAGRAM).pathname.slice(1);
    const wa = "https://wa.me/";
    for (const t of [
      TAUTAN_WA, `${wa}${nomor}?text=halo%20kak%2F1`, TAUTAN_INSTAGRAM,
      `https://www.instagram.com/${akun}`, `https://instagram.com/${akun}/`, `https://instagram.com/${akun}?igsh=1`,
    ]) assert.equal(tautanAman(t), t, "resmi");

    const tolakWa = [
      "", "628000000000", `${nomor}9`, nomor.slice(0, -1), `0${nomor}`, `${nomor}/`, `${nomor}/x`, `/${nomor}`,
      `%2F${nomor}`, `${nomor}%2F..%2F628000000000`, `${nomor}/../628000000000`, `x/../${nomor}`, `${nomor} `,
      `${nomor}#x`, `${nomor}?phone=628000000000`, `${nomor}?text=a&phone=628000000000`, "message/ABC",
    ].map((j) => wa + j);
    const tolakIg = [
      "", "akunlain", `${akun}x`, `${akun}.x`, akun.slice(0, -1), akun.toUpperCase(), `${akun}/p/abc`, `${akun}//`,
      `/${akun}`, `%2F${akun}`, `${akun}%2F..%2Fakunlain`, `${akun}/../akunlain`, `x/../${akun}`, `${akun} `,
    ].flatMap((j) => [`https://instagram.com/${j}`, `https://www.instagram.com/${j}`]);
    tolakWa.concat(tolakIg, `https://WA.ME/${nomor}`, `HTTPS://wa.me/${nomor}`, "https://constructor/x")
      .forEach((t, i) => assert.equal(tautanAman(t), null, `kasus ${i}`));
  });

  it("menolak skema lain, //host, userinfo, host mirip/IDN/huruf besar, spasi, kontrol", () => {
    for (const t of [
      "", null, "javascript:alert(1)", "data:text/html,x", "http://dimentoring.id", "//evil.com", "/\\evil.com", "/\t/evil.com",
      "evil.com", "program", "https://evil.com", "https://user:pass@dimentoring.id", "https://dimentoring.id@evil.com",
      "https://evil.com@dimentoring.id", "https://dimentoring.id.evil.com", "https://evildimentoring.id", "https://wa.me.evil.com",
      "https://api.wa.me", "https://wa.me/628000000000", "https://instagram.com/akunlain", "https://dimentorіng.id", "https://xn--dimentorng-ij6e.id", "https://xn--a.dimentoring.id",
      "https://DIMENTORING.ID", "https://dimentoring.id.", "https://.dimentoring.id", "https://dimentoring.id:8443",
      "https://dimentoring.id/a b", " https://dimentoring.id", "https://dimentoring.id/\u0000", "https:/dimentoring.id",
    ]) assert.equal(tautanAman(t), null, String(t));
  });

  it("validasi simpan memakai aturan yang sama; tautan kosong boleh", () => {
    const isi = (linkTujuan: string) => validateLandingCampaignInput({ judul: "J", linkTujuan, status: "aktif" });
    assert.equal(isi("http://dimentoring.id").ok, false);
    assert.equal(isi("https://evil.com").ok, false);
    const kosong = isi("  ");
    assert.ok(kosong.ok && kosong.data.link_tujuan === "" && kosong.data.brosur_alt === null);
    assert.match(baca("lib/landing/getActiveLandingCampaign.ts"), /tautan: tautanAman\(data\.link_tujuan\)/);
    assert.match(baca("components/landing/CampaignPopup.tsx"), /target="_blank" rel="noopener noreferrer"/);
  });
});

const png = () => {
  const b = new Uint8Array(32);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 10, 0, 0, 0, 10]);
  return b;
};
const jpg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 10, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const webp = () => {
  const b = new Uint8Array(30);
  b.set([..."RIFF"].map((c) => c.charCodeAt(0)));
  b.set([..."WEBPVP8X"].map((c) => c.charCodeAt(0)), 8);
  return b;
};
const teks = (s: string) => new TextEncoder().encode(s);

describe("berkas brosur", () => {
  it("menerima JPG, PNG, WebP sah; MIME dari isi", () => {
    for (const [isi, ext] of [[png(), "png"], [jpg(), "jpg"], [webp(), "webp"]] as const) {
      const h = periksaBrosur(isi, "");
      assert.ok(h.ok && h.ext === ext, ext);
    }
  });

  it("menolak SVG, GIF, PDF, isi bukan gambar berlabel JPG, dan >2 MB", () => {
    for (const [isi, mime] of [
      [teks('<svg xmlns="x"></svg>'), "image/svg+xml"], [teks('<svg xmlns="x"></svg>'), "image/png"],
      [teks("GIF89a......"), "image/gif"], [teks("GIF89a......"), "image/jpeg"],
      [teks("%PDF-1.7"), "application/pdf"], [teks("bukan gambar"), "image/jpeg"],
      [png(), "image/gif"],
    ] as const) assert.equal(periksaBrosur(isi, mime).ok, false, mime);
    const besar = new Uint8Array(MAKS_BYTE_BROSUR + 1);
    besar.set(png());
    const h = periksaBrosur(besar, "image/png");
    assert.ok(!h.ok && h.error.includes("2 MB"));
  });
});

describe("pop-up", () => {
  const c = { id: "c1", versi: "a.png", brosurUrl: "https://x/a.png" };

  it("hanya di beranda dan halaman program/kelas", () => {
    for (const p of ["/", "/program", "/program/snbt", "/program/kelas/abc"]) assert.equal(bolehPopup(p), true, p);
    for (const p of [
      "/assessment", "/assessment/hasil/1", "/checkout/1", "/payment-status/1", "/pembayaran", "/masuk", "/daftar",
      "/dashboard/siswa", "/kelola-konten", "/kelas-saya", "/programx",
    ]) assert.equal(bolehPopup(p), false, p);
  });

  it("dipasang hanya di halaman itu", () => {
    const pemakai = readdirSync("app", { recursive: true, encoding: "utf8" })
      .map((f) => f.replaceAll("\\", "/"))
      .filter((f) => f.endsWith(".tsx") && /<(PopupCampaign|CampaignChrome)\b/.test(baca(`app/${f}`)))
      .sort();
    assert.deepEqual(pemakai, ["page.tsx", "program/[kategori]/page.tsx", "program/kelas/[kelasId]/page.tsx", "program/page.tsx"]);
  });

  it("sekali per sesi; brosur versi lain tampil lagi", () => {
    const ditutup = new Set<string>();
    const sudah = (k: string) => ditutup.has(k);
    assert.equal(perluPopup(c, "/", sudah), true);
    ditutup.add(kunciPopup(c.id, c.versi));
    assert.equal(perluPopup(c, "/", sudah), false);
    assert.equal(perluPopup({ ...c, versi: "b.png" }, "/", sudah), true);
  });

  it("tanpa campaign, tanpa brosur, atau gambar gagal dimuat: tidak tampil", () => {
    const belum = () => false;
    assert.equal(perluPopup(null, "/", belum), false);
    assert.equal(perluPopup({ ...c, brosurUrl: null }, "/", belum), false);
    const isi = baca("components/landing/CampaignPopup.tsx");
    assert.match(isi, /gambar\.onload = \(\) => !batal && setTampil\(true\)/);
    assert.match(isi, /gambar\.onerror = \(\) => !batal && selesai\.current\?\.\(\)/);
    assert.match(isi, /if \(!tampil \|\| !brosurUrl\) return null/);
  });
});

describe("rute unggah brosur", () => {
  let rute: typeof import("@/app/api/kelola-konten/campaign/[campaignId]/brosur/route");
  let token: (role: "mentor" | "student") => string;

  before(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://supabase.test";
    process.env.SUPABASE_SERVICE_ROLE_KEY ||= "kunci-uji";
    process.env.SESSION_SECRET ||= "rahasia-uji";
    const { supabaseServer } = await import("@/lib/supabase/server");
    (supabaseServer as unknown as { from: unknown }).from = () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    });
    (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
    const { createSessionToken } = await import("@/lib/auth/session");
    token = (role) => createSessionToken({ userId: `u-${role}`, role: role as never });
    rute = await import("@/app/api/kelola-konten/campaign/[campaignId]/brosur/route");
  });

  it("tanpa sesi 401, bukan Admin 403", async () => {
    const minta = (cookie?: string) =>
      new NextRequest("http://localhost/api/kelola-konten/campaign/c1/brosur", {
        method: "POST",
        headers: cookie ? { cookie } : {},
      });
    const konteks = { params: Promise.resolve({ campaignId: "c1" }) };
    const { SESSION_COOKIE_NAME } = await import("@/lib/auth/session");
    for (const metode of [rute.POST, rute.DELETE]) {
      assert.equal((await metode(minta(), konteks)).status, 401);
      for (const role of ["mentor", "student"] as const) {
        assert.equal((await metode(minta(`${SESSION_COOKIE_NAME}=${token(role)}`), konteks)).status, 403, role);
      }
    }
  });
});

describe("db/campaign_brosur.sql", { skip: !ADA_PGLITE }, () => {
  it("rollback lalu migrasi dua kali jalan; kolom lengkap", async () => {
    const db = await buatDbSkema();
    const kolom = async () =>
      (await db.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'landing_campaign' AND column_name LIKE 'brosur%' ORDER BY 1",
      )).rows.map((r) => r.column_name);
    assert.deepEqual(await kolom(), ["brosur_alt", "brosur_path"]);
    await jalankanPatch(db, "db/campaign_brosur_rollback.sql");
    assert.deepEqual(await kolom(), []);
    await jalankanPatch(db, "db/campaign_brosur.sql");
    await jalankanPatch(db, "db/campaign_brosur.sql");
    assert.deepEqual(await kolom(), ["brosur_alt", "brosur_path"]);
    const bucket = await db.query("SELECT 1 FROM storage.buckets WHERE id = 'campaign-brosur'");
    assert.equal(bucket.rows.length, 1);
    assert.doesNotMatch(baca("db/campaign_brosur.sql"), /CREATE POLICY/i);
    await db.close();
  });
});
